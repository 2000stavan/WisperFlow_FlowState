"""Phase 8: data keys per session (8.2), master key rotation, and audio retention with a deletion log (8.1)."""

import base64
import io
import json
import sqlite3
import zipfile
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from lekhak_api import keys as key_commands
from lekhak_api.admin import make_reset_link
from lekhak_api.config import Settings
from lekhak_api.main import create_app
from lekhak_api.security import encrypt_json
from lekhak_api.services.keys import DATA_MAGIC, WRAP_MAGIC, Keyring, key_id
from lekhak_api.services.retention import purge_expired_audio
from tests.conftest import FakeSarvam, make_client, running
from tests.test_exam_flow import ANSWER, document_for, join, open_exam, signup, write_answer


def audio_on_disk(settings: Settings) -> bytes | None:
    """The first audio file's bytes as stored on disk, or None if it is gone."""
    file = Path(db_rows(settings, "select file from audio_clips")[0][0])
    return file.read_bytes() if file.exists() else None


def session_audio_dir(settings: Settings, session_id: str) -> bool:
    return (settings.data_dir / "audio" / session_id).exists()


def db_rows(settings: Settings, sql: str) -> list[tuple]:
    with sqlite3.connect(settings.data_dir / "lekhak.db") as db:
        return db.execute(sql).fetchall()


async def submitted_exam(teacher, student, sarvam, email: str = "teacher@example.com"):
    await signup(teacher, email)
    exam = await open_exam(teacher)
    session_id = (await join(student, exam["joinCode"]))["sessionId"]
    chain, audio_hash = await write_answer(student, session_id, sarvam)
    r = await student.post("/api/candidate/submit", json={"document": document_for(session_id, ANSWER), "chain": chain})
    assert r.status_code == 200, r.text
    return exam, session_id, audio_hash


# ── 8.2: envelope encryption ──────────────────────────────


async def test_each_session_has_its_own_data_key_and_the_master_key_alone_opens_nothing(
    new_client, sarvam: FakeSarvam, settings: Settings
):
    async with new_client() as teacher, new_client() as student:
        _, session_id, audio_hash = await submitted_exam(teacher, student, sarvam)
        async with new_client() as other_student:
            await teacher.post("/api/teacher/students", json={"name": "Ravi", "rollNumber": "13", "language": "en-IN"})
            code = (await teacher.get("/api/teacher/exams")).json()[0]["joinCode"]
            r = await other_student.post("/api/candidate/join", json={"joinCode": code, "rollNumber": "13"})
            assert r.status_code == 200

    keys = db_rows(settings, "select data_key from exam_sessions")
    assert len(keys) == 2 and all(k[0].startswith(WRAP_MAGIC) for k in keys)
    assert keys[0][0] != keys[1][0]
    assert keys[0][0][4:12].decode() == key_id(settings.secret_key)  # wrapped by the current master key

    (snapshot,) = db_rows(settings, f"select snapshot_enc from exam_sessions where id = '{session_id}'")[0]
    transcripts = db_rows(settings, "select text_enc from transcripts")
    for blob in [snapshot, *(t[0] for t in transcripts), audio_on_disk(settings)]:
        assert blob.startswith(DATA_MAGIC)
        with pytest.raises(InvalidTag):  # the master key only wraps data keys; it can't open the data
            AESGCM(settings.secret_key).decrypt(blob[4:16], blob[16:], None)


async def test_data_saved_before_phase_8_still_reads(app, new_client, sarvam: FakeSarvam, settings: Settings):
    async with new_client() as teacher, new_client() as student:
        _, session_id, _ = await submitted_exam(teacher, student, sarvam)
        # Rewrite the saved answer the way the server did before Phase 8: directly with the master key.
        legacy = encrypt_json(settings.secret_key, {**document_for(session_id, ANSWER), "submitted": True})
        with sqlite3.connect(settings.data_dir / "lekhak.db") as db:
            db.execute("update exam_sessions set snapshot_enc = ? where id = ?", (legacy, session_id))
        review = (await teacher.get(f"/api/teacher/sessions/{session_id}")).json()
        assert review["verify"]["ok"] is True
        assert review["document"]["answers"][0]["paragraphs"][0]["sentences"][0]["text"] == ANSWER["q1-s1"]


async def test_rotating_the_master_key_rewraps_data_keys_and_moves_legacy_data(sarvam: FakeSarvam, settings: Settings):
    app = create_app(settings, sarvam=sarvam)
    async with running(app):
        async with make_client(app) as teacher, make_client(app) as student:
            _, session_id, audio_hash = await submitted_exam(teacher, student, sarvam)
    # Make one item look like it was saved before Phase 8.
    legacy = encrypt_json(settings.secret_key, {**document_for(session_id, ANSWER), "submitted": True})
    with sqlite3.connect(settings.data_dir / "lekhak.db") as db:
        db.execute("update exam_sessions set snapshot_enc = ? where id = ?", (legacy, session_id))

    old_id = key_id(settings.secret_key)
    new_id = key_commands.rotate(settings)
    assert new_id != old_id and (settings.retired_keys_dir / f"{old_id}.key").exists()
    done = await key_commands.rewrap(settings)
    assert done["data keys re-wrapped"] == 2  # the session and the student
    assert done["answers re-encrypted"] == 1
    status = await key_commands.status(settings)
    assert status["current"] == new_id
    assert status["data keys by master key"] == {new_id: 2}
    assert status["items still encrypted directly with a master key"] == 0

    # Nothing needs the old key now: without it, everything still opens.
    (settings.retired_keys_dir / f"{old_id}.key").unlink()
    app = create_app(settings, sarvam=sarvam)
    async with running(app):
        async with make_client(app) as teacher:
            await teacher.post("/api/auth/login", json={"email": "teacher@example.com", "password": "correct-horse"})
            review = (await teacher.get(f"/api/teacher/sessions/{session_id}")).json()
            assert review["verify"]["ok"] is True
            audio = await teacher.get(f"/api/teacher/sessions/{session_id}/audio/{audio_hash}")
            assert audio.content == b"RIFF-fake-wav-bytes"


def test_keyring_unwraps_with_retired_keys_and_names_a_missing_one():
    old, new = b"\x01" * 32, b"\x02" * 32
    wrapped = Keyring(old).wrap(b"k" * 32, "session:x")
    assert Keyring(new, [old]).unwrap(wrapped, "session:x") == b"k" * 32
    with pytest.raises(KeyError):
        Keyring(new).unwrap(wrapped, "session:x")
    with pytest.raises(InvalidTag):  # a wrapped key can't be moved to another row
        Keyring(old).unwrap(wrapped, "session:y")


def test_a_malformed_app_secret_stops_the_server(tmp_path):
    with pytest.raises(ValueError, match="64 hexadecimal"):
        _ = Settings(data_dir=tmp_path, _env_file=None, app_secret="not-a-key").secret_key


# ── 8.1: audio retention and the deletion log ─────────────


async def test_audio_is_deleted_after_the_retention_period_and_verification_still_holds(
    app, new_client, sarvam: FakeSarvam, settings: Settings
):
    state = app.state.lekhak
    async with new_client() as teacher, new_client() as student:
        exam, session_id, audio_hash = await submitted_exam(teacher, student, sarvam)
        r = await teacher.put(f"/api/teacher/exams/{exam['id']}/retention", json={"audioRetentionDays": 30})
        assert r.status_code == 200 and r.json()["audioRetentionDays"] == 30 and r.json()["closedAt"] is None

        assert await purge_expired_audio(state) == 0  # still open: nothing happens
        closed = (await teacher.post(f"/api/teacher/exams/{exam['id']}/status", json={"status": "closed"})).json()
        assert closed["closedAt"]
        assert await purge_expired_audio(state) == 0  # closed today; 30 days to go
        later = datetime.now(UTC) + timedelta(days=31)
        assert await purge_expired_audio(state, later) == 1
        assert await purge_expired_audio(state, later) == 0  # deleted once

        assert audio_on_disk(settings) is None
        gone = await teacher.get(f"/api/teacher/sessions/{session_id}/audio/{audio_hash}")
        assert gone.status_code == 410 and "retention" in gone.json()["error"]
        review = (await teacher.get(f"/api/teacher/sessions/{session_id}")).json()
        assert review["audio"][0]["deletedAt"]
        assert review["verify"]["ok"] is True  # verification never needed the audio
        assert [s["origin"] for s in review["verify"]["sentences"]] == ["spoken", "spoken"]

        log = (await teacher.get("/api/teacher/deletions")).json()
        assert len(log) == 1
        assert log[0]["what"] == "audio" and log[0]["reason"] == "retention"
        assert log[0]["items"] == 1 and log[0]["bytes"] == 19 and log[0]["examTitle"] == "Unit test"

        async with new_client() as other:
            await signup(other, "other@example.com")
            assert (await other.get("/api/teacher/deletions")).json() == []


async def test_no_retention_setting_keeps_audio_and_reopening_restarts_the_clock(app, new_client, sarvam: FakeSarvam):
    state = app.state.lekhak
    async with new_client() as teacher, new_client() as student:
        exam, _, _ = await submitted_exam(teacher, student, sarvam)
        await teacher.post(f"/api/teacher/exams/{exam['id']}/status", json={"status": "closed"})
        far = datetime.now(UTC) + timedelta(days=3650)
        assert await purge_expired_audio(state, far) == 0  # no setting: kept
        await teacher.put(f"/api/teacher/exams/{exam['id']}/retention", json={"audioRetentionDays": 0})
        reopened = (await teacher.post(f"/api/teacher/exams/{exam['id']}/status", json={"status": "open"})).json()
        assert reopened["closedAt"] is None
        assert await purge_expired_audio(state, far) == 0  # open again: nothing is deleted
        bad = await teacher.put(f"/api/teacher/exams/{exam['id']}/retention", json={"audioRetentionDays": -1})
        assert bad.status_code == 400


# ── 8.3: the browser's key ────────────────────────────────


async def test_each_session_gets_its_own_stable_browser_key(new_client):
    async with new_client() as teacher, new_client() as a, new_client() as b:
        await signup(teacher)
        exam = await open_exam(teacher)
        await teacher.post("/api/teacher/students", json={"name": "Ravi", "rollNumber": "13", "language": "en-IN"})
        first = (await join(a, exam["joinCode"]))["localKey"]
        again = (await a.get("/api/candidate/session")).json()["localKey"]
        other = (await b.post("/api/candidate/join", json={"joinCode": exam["joinCode"], "rollNumber": "13"})).json()
        assert first == again  # the same key on every reload, so the saved copy opens
        assert other["localKey"] != first
        assert len(base64.urlsafe_b64decode(first + "=")) == 32


# ── 8.4: password reset by an administrator's link ────────


async def test_reset_link_works_once_and_signs_the_teacher_out_everywhere(new_client, settings: Settings):
    async with new_client() as teacher, new_client() as stranger:
        await signup(teacher)
        link = await make_reset_link(settings, "Teacher@Example.com ", "https://lekhak.test/")
        assert link.startswith("https://lekhak.test/teacher/reset#")
        token = link.split("#", 1)[1]

        short = await stranger.post("/api/auth/reset", json={"token": token, "password": "short"})
        assert short.status_code == 400
        r = await stranger.post("/api/auth/reset", json={"token": token, "password": "a-brand-new-pass"})
        assert r.status_code == 200
        assert (await teacher.get("/api/auth/me")).status_code == 401  # the old sign-in ended
        again = await stranger.post("/api/auth/reset", json={"token": token, "password": "another-new-pass"})
        assert again.status_code == 400 and "not valid" in again.json()["error"]

        old = await teacher.post("/api/auth/login", json={"email": "teacher@example.com", "password": "correct-horse"})
        assert old.status_code == 401
        new = await teacher.post(
            "/api/auth/login", json={"email": "teacher@example.com", "password": "a-brand-new-pass"}
        )
        assert new.status_code == 200

        # Only the newest link works, and it can't be used as a sign-in token.
        first = (await make_reset_link(settings, "teacher@example.com", "http://x")).split("#")[1]
        second = (await make_reset_link(settings, "teacher@example.com", "http://x")).split("#")[1]
        assert (
            await stranger.post("/api/auth/reset", json={"token": first, "password": "pass-number-3"})
        ).status_code == 400
        stranger.cookies.set("lekhak_teacher", second)
        assert (await stranger.get("/api/auth/me")).status_code == 401
        with pytest.raises(SystemExit):
            await make_reset_link(settings, "nobody@example.com", "http://x")


async def test_reset_links_expire(new_client, settings: Settings):
    async with new_client() as teacher:
        await signup(teacher)
        token = (await make_reset_link(settings, "teacher@example.com", "http://x")).split("#")[1]
        past = (datetime.now(UTC) - timedelta(minutes=1)).isoformat(timespec="milliseconds").replace("+00:00", "Z")
        with sqlite3.connect(settings.data_dir / "lekhak.db") as db:
            db.execute("update auth_tokens set expires_at = ? where kind = 'reset'", (past,))
        r = await teacher.post("/api/auth/reset", json={"token": token, "password": "a-brand-new-pass"})
        assert r.status_code == 400


# ── 8.5: security headers, CSRF, client address ───────────


async def test_security_headers_on_every_response(client, settings: Settings):
    r = await client.get("/api/health")
    csp = r.headers["content-security-policy"]
    assert "default-src 'self'" in csp and "'wasm-unsafe-eval'" in csp and "frame-ancestors 'none'" in csp
    assert "'unsafe-eval'" not in csp.replace("'wasm-unsafe-eval'", "")
    # The page's fonts (index.html) come from Google Fonts; found blocked in a browser run.
    assert "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com" in csp
    assert "https://fonts.gstatic.com" in csp
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.headers["x-frame-options"] == "DENY"
    assert r.headers["referrer-policy"] == "no-referrer"
    assert "microphone=(self)" in r.headers["permissions-policy"]
    assert "strict-transport-security" not in r.headers  # plain http in tests
    assert "cdn.jsdelivr.net" in (await client.get("/api/docs")).headers["content-security-policy"]


async def test_hsts_when_served_over_https(tmp_path, sarvam: FakeSarvam):
    https = Settings(
        data_dir=tmp_path, _env_file=None, ml_models="", auto_submit_seconds=0, retention_seconds=0, secure_cookies=True
    )
    app = create_app(https, sarvam=sarvam)
    async with running(app), make_client(app) as c:
        r = await c.get("/api/health")
        assert r.headers["strict-transport-security"].startswith("max-age=31536000")
        assert "Secure" in r.headers["set-cookie"]


async def test_changes_need_the_csrf_token_when_signed_in(new_client):
    async with new_client() as teacher:
        await signup(teacher)
        token = teacher.cookies.get("lekhak_csrf")
        assert token
        body = {"name": "Ravi", "rollNumber": "13", "language": "en-IN"}
        # A forged cross-site request: cookies sent by the browser, but no header (the other site can't read it).
        teacher.event_hooks["request"] = []
        forged = await teacher.post("/api/teacher/students", json=body)
        assert forged.status_code == 403 and "security token" in forged.json()["error"]
        wrong = await teacher.post("/api/teacher/students", json=body, headers={"x-csrf-token": "guess"})
        assert wrong.status_code == 403
        assert (await teacher.get("/api/teacher/students")).status_code == 200  # reading needs no token
        ok = await teacher.post("/api/teacher/students", json=body, headers={"x-csrf-token": token})
        assert ok.status_code == 201
        # Signing in creates the session, so it is exempt (there is nothing to forge yet).
        again = await teacher.post(
            "/api/auth/login", json={"email": "teacher@example.com", "password": "correct-horse"}
        )
        assert again.status_code == 200


async def test_an_odd_cookie_does_not_switch_off_the_csrf_check(app, new_client):
    """Review fix: a cookie header with one malformed cookie made the check see "no sign-in" and skip itself,
    while the routes still found the teacher's sign-in (the two used different cookie parsers)."""
    import httpx

    async with new_client() as teacher:
        await signup(teacher)
        sign_in = teacher.cookies.get("lekhak_teacher")
    body = {"name": "Ravi", "rollNumber": "13", "language": "en-IN"}
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as raw:
        for header in (f'bad"name=1; lekhak_teacher={sign_in}', f"x y=1; lekhak_teacher={sign_in}"):
            forged = await raw.post("/api/teacher/students", json=body, headers={"cookie": header})
            assert forged.status_code == 403, header


async def test_requests_without_a_sign_in_need_no_token(client):
    r = await client.post("/api/verify-seal", json={})
    assert r.status_code != 403  # public check: no cookies, no authority to forge


async def test_rate_limits_ignore_a_forged_forwarded_address(client):
    codes = [
        (
            await client.post(
                "/api/auth/login",
                json={"email": "x@example.com", "password": "nope"},
                headers={"x-forwarded-for": f"10.0.0.{i}"},
            )
        ).status_code
        for i in range(35)
    ]
    assert codes.count(429) >= 5  # rotating X-Forwarded-For no longer resets the limit


def test_rate_limiter_forgets_only_finished_windows():
    from lekhak_api.services.live import RateLimiter

    limiter = RateLimiter(1, 60)
    assert limiter.allow("victim") and not limiter.allow("victim")
    for i in range(10_001):  # a flood of new keys must not reset the victim's window
        limiter.allow(f"flood-{i}")
    assert not limiter.allow("victim")


# ── 8.6: a student's data, exported or deleted on request ─


async def test_student_data_export_has_everything_decrypted(app, new_client, sarvam: FakeSarvam):
    async with new_client() as teacher, new_client() as student:
        exam, session_id, audio_hash = await submitted_exam(teacher, student, sarvam)
        student_id = (await teacher.get("/api/teacher/students")).json()[0]["id"]
        r = await teacher.get(f"/api/teacher/students/{student_id}/export")
        assert r.status_code == 200 and r.headers["content-type"] == "application/zip"
        with zipfile.ZipFile(io.BytesIO(r.content)) as z:
            names = z.namelist()
            folder = next(n.rsplit("/", 1)[0] for n in names if n.endswith("session.json"))
            assert {
                "README.txt",
                "student.json",
                f"{folder}/answer.json",
                f"{folder}/log.json",
                f"{folder}/transcripts.json",
                f"{folder}/audio/{audio_hash}.wav",
            } <= set(names)
            profile = json.loads(z.read("student.json"))
            assert profile["rollNumber"] == "12" and profile["voiceProfileWords"] == ["Aarti", "Pune"]
            answer = json.loads(z.read(f"{folder}/answer.json"))
            assert answer["answers"][0]["paragraphs"][0]["sentences"][0]["text"] == ANSWER["q1-s1"]
            heard = json.loads(z.read(f"{folder}/transcripts.json"))
            assert heard[0]["heard"] == " ".join(ANSWER.values())
            assert z.read(f"{folder}/audio/{audio_hash}.wav") == b"RIFF-fake-wav-bytes"
            assert len(json.loads(z.read(f"{folder}/log.json"))) == 3
            assert json.loads(z.read(f"{folder}/session.json"))["seal"]
        async with new_client() as other:
            await signup(other, "other@example.com")
            assert (await other.get(f"/api/teacher/students/{student_id}/export")).status_code == 404


async def test_deleting_a_student_removes_files_and_rows_and_logs_it(
    new_client, sarvam: FakeSarvam, settings: Settings
):
    async with new_client() as teacher, new_client() as student:
        exam, session_id, _ = await submitted_exam(teacher, student, sarvam)
        student_id = (await teacher.get("/api/teacher/students")).json()[0]["id"]
        assert audio_on_disk(settings) is not None
        assert (await teacher.delete(f"/api/teacher/students/{student_id}")).status_code == 200
        assert not session_audio_dir(settings, session_id)
        for table in ("exam_sessions", "log_entries", "transcripts", "audio_clips", "students"):
            assert db_rows(settings, f"select count(*) from {table}") == [(0,)], table
        log = (await teacher.get("/api/teacher/deletions")).json()
        assert log[0]["what"] == "student" and log[0]["reason"] == "request"
        assert log[0]["student"] == "Aarti (12)" and log[0]["items"] == 1 and log[0]["bytes"] == 19
        assert (await teacher.get(f"/api/teacher/sessions/{session_id}")).status_code == 404


async def test_built_web_app_answers_head_requests(tmp_path, sarvam: FakeSarvam):
    dist = tmp_path / "dist"
    dist.mkdir()
    (dist / "index.html").write_text("<!doctype html><title>Lekhak</title>")
    s = Settings(
        data_dir=tmp_path, _env_file=None, ml_models="", auto_submit_seconds=0, retention_seconds=0, web_dist=dist
    )
    app = create_app(s, sarvam=sarvam)
    async with running(app), make_client(app) as c:
        assert (await c.head("/teacher")).status_code == 200  # uptime monitors send HEAD
        page = await c.get("/teacher")
        assert page.status_code == 200 and "Lekhak" in page.text
        assert "frame-ancestors 'none'" in page.headers["content-security-policy"]


# ── Group A fixes ─────────────────────────────────────────


async def test_study_mode_is_closed_during_an_open_exam(new_client, sarvam: FakeSarvam):
    """A4: study mode's AI tidying must not be reachable while a student is sitting an exam."""
    async with new_client() as teacher, new_client() as student, new_client() as visitor:
        await signup(teacher)
        exam = await open_exam(teacher)
        await join(student, exam["joinCode"])
        body = {"text": "um the mughal empire was large", "language": "en-IN"}
        refused = await student.post("/api/study/cleanup", json=body)
        assert refused.status_code == 403 and "taking an exam" in refused.json()["error"]
        heard = await student.post("/api/study/stt", content=b"RIFF", headers={"content-type": "audio/wav"})
        assert heard.status_code == 403
        sarvam.chat_reply = {"text": "The Mughal empire was large."}
        assert (await visitor.post("/api/study/cleanup", json=body)).status_code == 200  # anyone not in an exam
        await teacher.post(f"/api/teacher/exams/{exam['id']}/status", json={"status": "closed"})
        assert (await student.post("/api/study/cleanup", json=body)).status_code == 200  # the exam is over


async def test_consent_wording_version_moved_with_the_new_text(app, new_client):
    """A2: the consent screen now says every spoken answer is recorded; its version changed with it."""
    from lekhak_api.services.voice import CONSENT_VERSION

    assert CONSENT_VERSION == "2026-11-29"

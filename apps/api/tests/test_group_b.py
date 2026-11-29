"""Group B fixes from the audit (improvements.md): integrity, invigilation and robustness."""

from tests.conftest import FakeSarvam
from tests.test_attestation import dictate, sitting, verdicts

# ── B5: each transcript's words count once across the whole answer ──


async def test_the_same_heard_words_cannot_become_two_sentences(new_client, sarvam: FakeSarvam):
    teacher, student, w = await sitting(new_client)
    tid, audio = await dictate(student, sarvam, "The rulers were weak and taxes were high", b"clip-1")
    voice = {"source": "voice", "audioHash": audio, "transcriptId": tid}
    assert (await w.write("insert", "q1-s1", "The rulers were weak.", **voice)).status_code == 201
    # A modified browser inserts the same heard words again as another sentence.
    assert (await w.write("insert", "q1-s2", "The rulers were weak.", **voice)).status_code == 201
    await w.submit()
    ok, sentences = await verdicts(teacher, w.session_id)
    assert ok is False
    assert sentences == [("unattested", "spoken"), ("unattested", "spoken")]


async def test_one_clip_split_into_sentences_still_verifies(new_client, sarvam: FakeSarvam):
    teacher, student, w = await sitting(new_client)
    tid, audio = await dictate(student, sarvam, "The rulers were weak. Taxes were high.", b"clip-1")
    voice = {"source": "voice", "audioHash": audio, "transcriptId": tid}
    assert (await w.write("insert", "q1-s1", "The rulers were weak.", **voice)).status_code == 201
    assert (await w.write("insert", "q1-s2", "Taxes were high.", **voice)).status_code == 201
    await w.submit()
    ok, sentences = await verdicts(teacher, w.session_id)
    assert ok is True and sentences == [("ok", "spoken"), ("ok", "spoken")]


# ── B2: the exam clock starts when the student starts ──


def test_set_up_time_is_given_back_and_capped():
    from datetime import UTC, datetime, timedelta

    from lekhak_api.models import ExamSessionRow
    from lekhak_api.security import parse_iso
    from lekhak_api.services.timing import CLOCK_START_GRACE, iso, start_clock

    joined = datetime(2026, 11, 29, 10, 0, tzinfo=UTC)
    s = ExamSessionRow(started_at=iso(joined), deadline=iso(joined + timedelta(minutes=60)))
    assert start_clock(s, joined + timedelta(minutes=3))  # three minutes of consent, voiceprint, mic
    assert parse_iso(s.deadline) == joined + timedelta(minutes=63)
    assert not start_clock(s, joined + timedelta(minutes=8))  # only once
    late = ExamSessionRow(started_at=iso(joined), deadline=iso(joined + timedelta(minutes=60)))
    start_clock(late, joined + timedelta(minutes=45))  # dawdling isn't free: at most the grace period
    assert parse_iso(late.deadline) == joined + timedelta(minutes=60) + CLOCK_START_GRACE


async def test_start_and_the_first_change_start_the_clock(new_client, sarvam: FakeSarvam):
    teacher, student, w = await sitting(new_client)  # session_start is logged: no clock yet
    session = (await student.get("/api/candidate/session")).json()
    first = (await student.post("/api/candidate/start")).json()
    assert first["clockStartedAt"] and first["deadline"] >= session["deadline"]
    again = (await student.post("/api/candidate/start")).json()
    assert again == first  # pressing Start twice changes nothing

    _, other, w2 = await sitting(new_client, email="second@example.com")
    assert (await w2.write("insert", "q1-s1", "Typed first.", source="keyboard")).status_code == 201
    started = (await other.post("/api/candidate/start")).json()["clockStartedAt"]
    assert started  # the typed change had already started it


# ── B3: the invigilator sees who is offline or not syncing ──


async def test_the_live_view_knows_when_a_page_last_checked_in_and_what_it_hasnt_synced(new_client, sarvam: FakeSarvam):
    teacher, student, w = await sitting(new_client)
    exam_id = (await teacher.get("/api/teacher/exams")).json()[0]["id"]
    before = (await teacher.get(f"/api/teacher/exams/{exam_id}/candidates")).json()[0]
    assert before["lastSeenAt"] is None and before["unsynced"] == 0
    await student.get("/api/candidate/pulse?after=0&unsynced=3")  # three changes stuck on the laptop
    now = (await teacher.get(f"/api/teacher/exams/{exam_id}/candidates")).json()[0]
    assert now["lastSeenAt"] and now["unsynced"] == 3
    await student.get("/api/candidate/pulse?after=0&unsynced=0")
    assert (await teacher.get(f"/api/teacher/exams/{exam_id}/candidates")).json()[0]["unsynced"] == 0
    assert (await student.get("/api/candidate/pulse?unsynced=-1")).status_code == 400


# ── B10: many changes from one student become one live update ──


async def test_live_updates_are_batched_per_student():
    import asyncio

    from lekhak_api.services.live import Coalescer

    sent: list[str] = []
    batch = Coalescer(delay=0.05)
    for _ in range(20):  # twenty sentences in a burst
        batch.schedule("s1", lambda: _record(sent, "s1"))
    batch.schedule("s2", lambda: _record(sent, "s2"))
    await asyncio.sleep(0.2)
    assert sorted(sent) == ["s1", "s2"]  # one update each
    batch.schedule("s1", lambda: _record(sent, "s1"))  # a later change is sent again
    await asyncio.sleep(0.2)
    assert sent.count("s1") == 2


async def _record(sent: list[str], name: str) -> None:
    sent.append(name)


# ── B7: rotating the signing key keeps printed sheets verifiable ──


async def test_sheets_signed_before_a_signing_key_rotation_still_verify(new_client, sarvam: FakeSarvam, settings):
    from lekhak_api.main import create_app
    from lekhak_api.services.signing import rotate_signing_key
    from tests.conftest import make_client, running

    teacher, student, w = await sitting(new_client)
    tid, audio = await dictate(student, sarvam, "The rulers were weak", b"clip-1")
    await w.write("insert", "q1-s1", "The rulers were weak.", source="voice", audioHash=audio, transcriptId=tid)
    await w.submit()
    payload = (await teacher.get(f"/api/teacher/sessions/{w.session_id}")).json()["sealed"]["payload"]

    old, new = rotate_signing_key(settings.data_dir / "signing.key")
    assert old != new
    app = create_app(settings, sarvam=sarvam)  # a restart picks up the new key and the retired one
    async with running(app), make_client(app) as c:
        key = (await c.get("/api/public-key")).json()
        assert key["keyId"] == new and key["previous"] == [{"keyId": old, "publicKey": key["previous"][0]["publicKey"]}]
        check = (await c.post("/api/verify-seal", json={"payload": payload})).json()
        assert check["valid"] is True and check["onRecord"] == "match"
        tampered = payload[:-3] + ("AAA" if not payload.endswith("AAA") else "BBB")
        assert (await c.post("/api/verify-seal", json={"payload": tampered})).json()["valid"] is False


# ── B1: an optional joining PIN per student ──


async def test_a_joining_pin_stops_someone_with_only_the_roll_number(new_client):
    from tests.test_exam_flow import open_exam, signup

    async with new_client() as teacher, new_client() as student, new_client() as classmate:
        await signup(teacher)
        exam = await open_exam(teacher)
        sid = (await teacher.get("/api/teacher/students")).json()[0]["id"]
        body = {"name": "Aarti", "rollNumber": "12", "language": "en-IN", "pin": "4821"}
        updated = await teacher.put(f"/api/teacher/students/{sid}", json=body)
        assert updated.status_code == 200 and updated.json()["hasPin"] is True and "pin" not in updated.json()
        join = {"joinCode": exam["joinCode"], "rollNumber": "12"}
        no_pin = await classmate.post("/api/candidate/join", json=join)
        assert no_pin.status_code == 403 and "PIN" in no_pin.json()["error"]
        wrong = await classmate.post("/api/candidate/join", json={**join, "pin": "1111"})
        assert wrong.status_code == 403
        assert (await student.post("/api/candidate/join", json={**join, "pin": "4821"})).status_code == 200
        # Editing without a pin keeps it; "" removes it; a malformed pin is refused.
        keep = {k: v for k, v in body.items() if k != "pin"}
        assert (await teacher.put(f"/api/teacher/students/{sid}", json=keep)).json()["hasPin"] is True
        assert (await teacher.put(f"/api/teacher/students/{sid}", json={**keep, "pin": "12"})).status_code == 400
        assert (await teacher.put(f"/api/teacher/students/{sid}", json={**keep, "pin": ""})).json()["hasPin"] is False
        assert (await classmate.post("/api/candidate/join", json=join)).status_code == 200

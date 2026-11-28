"""Phase 7: timer control, announcements, server-side submit, roster import, results export, AI marking."""

import csv
import io
import zipfile
from datetime import UTC, datetime, timedelta

from fastapi import FastAPI

from lekhak_api.models import ExamSessionRow
from lekhak_api.security import parse_iso
from lekhak_api.services.submission import submit_overdue
from lekhak_api.services.timing import iso
from tests.conftest import FakeSarvam
from tests.test_attestation import dictate, sitting

TEXT = "The rulers after Aurangzeb were weak."


async def written(new_client, sarvam: FakeSarvam, **rules):
    teacher, student, w = await sitting(new_client, **rules)
    tid, audio = await dictate(student, sarvam, TEXT, b"clip-p7")
    assert (
        await w.write("insert", "q1-s1", TEXT, source="voice", audioHash=audio, transcriptId=tid)
    ).status_code == 201
    return teacher, student, w


async def set_deadline(app: FastAPI, session_id: str, moment: datetime) -> None:
    async with app.state.lekhak.sessions() as db:
        row = await db.get(ExamSessionRow, session_id)
        row.deadline = iso(moment)
        await db.commit()


# ── 7.1 pause, resume, extra time ─────────────────────────


async def test_pause_stops_the_clock_and_writing(new_client, sarvam: FakeSarvam):
    teacher, student, w = await written(new_client, sarvam)
    before = parse_iso((await student.get("/api/candidate/pulse")).json()["deadline"])
    r = await teacher.post(f"/api/teacher/sessions/{w.session_id}/timer", json={"action": "pause"})
    assert r.status_code == 200 and r.json()["paused"] is True
    pulse = (await student.get("/api/candidate/pulse")).json()
    assert pulse["paused"] is True and parse_iso(pulse["deadline"]) >= before
    # Writing and dictating are refused; the browser may still log that it saw the pause.
    refused = await w.write("insert", "q1-s2", "More.", source="keyboard")
    assert refused.status_code == 409 and "paused" in refused.json()["error"]
    assert (await w.send(op="event", source="system", detail="paused")).status_code == 201
    # The invigilator's notices are events in the chain, but not screen exits.
    status = (
        await teacher.get(
            f"/api/teacher/exams/{(await student.get('/api/candidate/session')).json()['exam']['id']}/candidates"
        )
    ).json()[0]
    assert status["integrityEvents"] == 0 and status["paused"] is True
    stt = await student.post("/api/candidate/stt", content=b"x", headers={"content-type": "audio/wav"})
    assert stt.status_code == 409
    assert (
        await teacher.post(f"/api/teacher/sessions/{w.session_id}/timer", json={"action": "pause"})
    ).status_code == 409
    # Resume: the stored deadline moves by the length of the pause.
    assert (
        await teacher.post(f"/api/teacher/sessions/{w.session_id}/timer", json={"action": "resume"})
    ).status_code == 200
    after = parse_iso((await student.get("/api/candidate/pulse")).json()["deadline"])
    assert after >= before
    assert (await w.write("insert", "q1-s2", "More.", source="keyboard")).status_code == 201


async def test_extra_time_is_added_and_recorded(new_client, sarvam: FakeSarvam):
    teacher, student, w = await written(new_client, sarvam)
    before = parse_iso((await student.get("/api/candidate/pulse")).json()["deadline"])
    r = await teacher.post(f"/api/teacher/sessions/{w.session_id}/timer", json={"action": "extend", "minutes": 10})
    assert r.status_code == 200
    after = parse_iso((await student.get("/api/candidate/pulse")).json()["deadline"])
    assert after - before == timedelta(minutes=10)
    assert (
        await teacher.post(f"/api/teacher/sessions/{w.session_id}/timer", json={"action": "extend"})
    ).status_code == 409
    review = (await teacher.get(f"/api/teacher/sessions/{w.session_id}")).json()
    assert [(e["action"], e["minutes"]) for e in review["timerLog"]] == [("extend", 10)]


async def test_another_teacher_cannot_touch_the_timer(new_client, sarvam: FakeSarvam):
    _, _, w = await written(new_client, sarvam)
    other = new_client()
    await other.post("/api/auth/signup", json={"name": "X", "email": "x@example.com", "password": "correct-horse"})
    assert (
        await other.post(f"/api/teacher/sessions/{w.session_id}/timer", json={"action": "pause"})
    ).status_code == 404


# ── 7.2 announcements ─────────────────────────────────────


async def test_announcements_reach_candidates_once(new_client, sarvam: FakeSarvam):
    teacher, student, w = await written(new_client, sarvam)
    exam_id = (await student.get("/api/candidate/session")).json()["exam"]["id"]
    r = await teacher.post(f"/api/teacher/exams/{exam_id}/announcements", json={"text": "Ten minutes left."})
    assert r.status_code == 201
    first = (await student.get("/api/candidate/pulse")).json()["announcements"]
    assert [a["text"] for a in first] == ["Ten minutes left."]
    assert (await student.get(f"/api/candidate/pulse?after={first[0]['id']}")).json()["announcements"] == []
    assert (await teacher.post(f"/api/teacher/exams/{exam_id}/announcements", json={"text": " "})).status_code == 400


# ── 7.5 server submits at the deadline ────────────────────


async def test_the_server_submits_when_time_is_over(app: FastAPI, new_client, sarvam: FakeSarvam):
    teacher, student, w = await written(new_client, sarvam)
    await student.post("/api/candidate/snapshot", json={"document": w.document()})
    # Laptop closed; time ran out well past the grace period.
    await set_deadline(app, w.session_id, datetime.now(UTC) - timedelta(minutes=5))
    assert await submit_overdue(app.state.lekhak) == 1
    review = (await teacher.get(f"/api/teacher/sessions/{w.session_id}")).json()
    assert review["submittedAt"] and review["submittedBy"] == "server"
    assert review["verify"]["ok"] is True and review["sealed"]["seal"]["words"][0] == len(TEXT.split())
    assert await submit_overdue(app.state.lekhak) == 0  # never twice


async def test_paused_or_in_grace_sessions_are_left_alone(app: FastAPI, new_client, sarvam: FakeSarvam):
    teacher, _, w = await written(new_client, sarvam)
    await set_deadline(app, w.session_id, datetime.now(UTC) - timedelta(seconds=30))  # inside the 2-minute grace
    assert await submit_overdue(app.state.lekhak) == 0
    await set_deadline(app, w.session_id, datetime.now(UTC) - timedelta(minutes=5))
    await teacher.post(f"/api/teacher/sessions/{w.session_id}/timer", json={"action": "pause"})
    assert await submit_overdue(app.state.lekhak) == 0


# ── 7.3 roster import ─────────────────────────────────────

ROSTER = """Name,Roll No,Language,Needs
Riya Shah,21,Hindi,low vision
Kabir,22,mr,
,23,en-IN,
Meera,24,Klingon,
Riya Twin,21,en-IN,
Aarti,12,en-IN,already there
"""


async def test_roster_preview_then_import(new_client, sarvam: FakeSarvam):
    teacher, _, _ = await written(new_client, sarvam)  # has student roll 12
    preview = (await teacher.post("/api/teacher/students/import", json={"csv": ROSTER})).json()
    assert [(r["line"], r["status"]) for r in preview["rows"]] == [
        (2, "new"), (3, "new"), (4, "error"), (5, "error"), (6, "error"), (7, "exists"),
    ]  # fmt: skip
    assert preview["rows"][0]["language"] == "hi-IN" and preview["rows"][1]["language"] == "mr-IN"
    assert preview["created"] == 0 and len((await teacher.get("/api/teacher/students")).json()) == 1
    done = (await teacher.post("/api/teacher/students/import", json={"csv": ROSTER, "commit": True})).json()
    assert done["created"] == 2
    rolls = sorted(s["rollNumber"] for s in (await teacher.get("/api/teacher/students")).json())
    assert rolls == ["12", "21", "22"]
    bad = (await teacher.post("/api/teacher/students/import", json={"csv": "a,b\n1,2\n"})).json()
    assert bad["rows"][0]["status"] == "error"


# ── 7.4 results export ────────────────────────────────────


async def test_results_zip(new_client, sarvam: FakeSarvam):
    teacher, student, w = await written(new_client, sarvam)
    await w.submit()
    exam_id = (await student.get("/api/candidate/session")).json()["exam"]["id"]
    r = await teacher.get(f"/api/teacher/exams/{exam_id}/export")
    assert r.status_code == 200 and r.headers["content-type"] == "application/zip"
    z = zipfile.ZipFile(io.BytesIO(r.content))
    assert sorted(z.namelist()) == ["braille/12.brf", "sheets/12.html", "summary.csv"]
    rows = list(csv.DictReader(io.StringIO(z.read("summary.csv").decode("utf-8-sig"))))
    assert (
        rows[0]["roll_number"] == "12" and rows[0]["verified"] == "yes" and rows[0]["words"] == str(len(TEXT.split()))
    )
    sheet = z.read("sheets/12.html").decode()
    assert "Aurangzeb" in sheet and "/verify#" in sheet


# ── 7.6 AI marking assistant ──────────────────────────────


async def test_marking_suggestions_and_saved_marks(new_client, sarvam: FakeSarvam):
    teacher, student, w = await written(new_client, sarvam)
    exam_id = (await student.get("/api/candidate/session")).json()["exam"]["id"]
    paper = (await teacher.get(f"/api/teacher/exams/{exam_id}")).json()["paper"]
    q1 = paper["questions"][0]
    assert (await teacher.post(f"/api/teacher/sessions/{w.session_id}/marking/suggest")).status_code == 409
    await w.submit()
    rubric = {"questions": [{"number": 1, "rubric": "1 mark: weak rulers. 1 mark: size of the empire."}]}
    assert (await teacher.put(f"/api/teacher/exams/{exam_id}/rubric", json=rubric)).json()[0]["number"] == 1
    sarvam.chat_reply = {
        "points": [{"point": "weak rulers", "marks": 3}, {"point": "size", "marks": 9}],
        "reason": "Two points.",
    }
    suggestions = (await teacher.post(f"/api/teacher/sessions/{w.session_id}/marking/suggest")).json()["suggestions"]
    assert suggestions[0]["marks"] == q1["marks"]  # clamped to the maximum
    assert any(c == "chat:suggest_mark" for c in sarvam.calls)
    saved = await teacher.put(
        f"/api/teacher/sessions/{w.session_id}/marks",
        json={
            "marks": [
                {"number": 1, "marks": 1, "reason": "Only one reason given.", "suggested": suggestions[0]["marks"]}
            ]
        },
    )
    assert saved.status_code == 200
    review = (await teacher.get(f"/api/teacher/sessions/{w.session_id}")).json()
    assert review["marks"][0]["marks"] == 1 and review["marks"][0]["outOf"] == q1["marks"]
    assert review["rubric"][0]["rubric"].startswith("1 mark")
    too_many = {"marks": [{"number": 1, "marks": q1["marks"] + 1}]}
    assert (await teacher.put(f"/api/teacher/sessions/{w.session_id}/marks", json=too_many)).status_code == 400
    # Students never see marks or reasons.
    assert "marks" not in (await student.get("/api/candidate/session")).json()

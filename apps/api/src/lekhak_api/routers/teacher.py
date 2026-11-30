"""Teacher console: roster, papers (typed or scanned), rule presets, exams, live view and review."""

import asyncio
import json
import logging
import re
import uuid
from typing import Annotated

from fastapi import APIRouter, Query, Request, Response
from sqlalchemy import select
from sse_starlette.sse import EventSourceResponse

from ..deps import MAX_IMPORT_BYTES, ApiError, State, StoreDep, TeacherDep, rate_limit, read_upload
from ..models import BoxImportRow, DeletionRow, ExamRow, ExamSessionRow
from ..schemas import (
    LANGUAGES,
    Announcement,
    AnnouncementInput,
    AudioInfo,
    BoxImportDetail,
    BoxImportRequest,
    BoxImportSummary,
    BoxResult,
    CandidateStatus,
    DeletionRecord,
    Exam,
    ExamBoxBundle,
    ExamDetail,
    ExamInput,
    Feedback,
    LiveSnapshot,
    MarkingSuggestions,
    MarksInput,
    MarkSuggestion,
    Ok,
    Paper,
    PaperDraft,
    PaperImport,
    PaperInput,
    Question,
    QuestionInput,
    QuestionMark,
    RetentionRequest,
    ReviewExam,
    RosterImport,
    RosterImportRequest,
    RubricInput,
    RubricItem,
    RulesProfile,
    RulesProfileInput,
    SealedSubmission,
    SessionReview,
    StatusRequest,
    Student,
    StudentInput,
    TimerChange,
    TimerEvent,
    VerifyRequest,
)
from ..security import decrypt, new_id, now_iso
from ..services import exambox, student_data, witness
from ..services.ai import suggest_mark
from ..services.braille import to_braille, to_brf
from ..services.files import read_bytes
from ..services.results import answer_lines, build_zip, sheet_html
from ..services.roster import parse_roster
from ..services.sessions import candidate_status, document_of, live_status
from ..services.store import Store, exam_paper, exam_rules, paper_model, record_model, student_model
from ..services.timing import TimerError, change_timer
from ..services.voice import Policy, profile_of

router = APIRouter(prefix="/api/teacher", tags=["teacher"])
log = logging.getLogger("lekhak.teacher")
UPLOAD_TYPES = {"application/pdf", "image/png", "image/jpeg", "image/webp"}


def _uuid(value: str, what: str) -> str:
    try:
        return str(uuid.UUID(value))
    except ValueError as err:
        raise ApiError(404, f"{what} not found.") from err


# ── Students ──────────────────────────────────────────────


@router.get("/students")
async def list_students(teacher: TeacherDep, store: StoreDep) -> list[Student]:
    return [student_model(s) for s in await store.students(teacher.id)]


@router.post("/students", status_code=201)
async def create_student(body: StudentInput, teacher: TeacherDep, store: StoreDep) -> Student:
    if await store.student_by_roll(teacher.id, body.roll_number):
        raise ApiError(409, f"Roll number {body.roll_number} already exists.")
    return student_model(await store.save_student(teacher.id, body))


@router.put("/students/{student_id}")
async def update_student(student_id: str, body: StudentInput, teacher: TeacherDep, store: StoreDep) -> Student:
    student_id = _uuid(student_id, "Student")
    clash = await store.student_by_roll(teacher.id, body.roll_number)
    if clash and clash.id != student_id:
        raise ApiError(409, f"Roll number {body.roll_number} already exists.")
    if not await store.student(teacher.id, student_id):
        raise ApiError(404, "Student not found.")
    return student_model(await store.save_student(teacher.id, body, student_id))


@router.delete("/students/{student_id}")
async def delete_student(student_id: str, teacher: TeacherDep, store: StoreDep, state: State) -> Ok:
    """Deletes the student and all their data, audio files included, and logs it (TASKS 8.6)."""
    student = await store.student(teacher.id, _uuid(student_id, "Student"))
    if not student:
        raise ApiError(404, "Student not found.")
    await student_data.delete_student(store.db, state.settings.data_dir, teacher.id, student)
    return Ok()


@router.get("/students/{student_id}/export")
async def export_student(student_id: str, teacher: TeacherDep, store: StoreDep, state: State) -> Response:
    """Everything held about one student, as a ZIP, for a data request (TASKS 8.6)."""
    student = await store.student(teacher.id, _uuid(student_id, "Student"))
    if not student:
        raise ApiError(404, "Student not found.")
    data = await student_data.export_zip(store.db, state.vault, student)
    await store.commit()  # a data key made on the way is kept
    name = re.sub(r"[^A-Za-z0-9_-]+", "-", student.roll_number) or "student"
    return Response(
        data,
        media_type="application/zip",
        headers={
            "content-disposition": f'attachment; filename="lekhak-student-{name}.zip"',
            "cache-control": "no-store",
        },
    )


# ── Papers ────────────────────────────────────────────────


async def _terms_or_empty(state, text: str, subject: str, lang: str, gate: asyncio.Semaphore) -> list[str]:
    """Vocabulary is a nice-to-have: never fail a save over it, but say why it is missing (in the server log)
    and try once more, since a busy or cut-off AI answer usually works the second time."""
    async with gate:
        for attempt in (1, 2):
            try:
                return await state.ai.terms_for(text, subject, lang)
            except Exception as err:  # noqa: BLE001
                log.warning("Subject vocabulary failed (attempt %d): %s", attempt, err)
    return []


async def _with_terms(state, questions: list[QuestionInput], subject: str, generate: bool) -> list[Question]:
    gate = asyncio.Semaphore(4)  # a long paper must not fire every question at Sarvam at once

    async def one(i: int, q: QuestionInput) -> Question:
        terms = list(q.terms)
        if generate and not terms and state.sarvam.configured:
            terms = await _terms_or_empty(state, q.text, subject, q.lang, gate)
        return Question(
            id=f"q{i + 1}",
            number=i + 1,
            text=q.text,
            marks=q.marks,
            lang=q.lang,
            terms=terms,
            words=q.words,
            options=q.options,
        )

    return list(await asyncio.gather(*(one(i, q) for i, q in enumerate(questions))))


@router.get("/papers")
async def list_papers(teacher: TeacherDep, store: StoreDep) -> list[Paper]:
    return [paper_model(p) for p in await store.papers(teacher.id)]


@router.get("/papers/{paper_id}")
async def get_paper(paper_id: str, teacher: TeacherDep, store: StoreDep) -> Paper:
    row = await store.paper(teacher.id, _uuid(paper_id, "Paper"))
    if not row:
        raise ApiError(404, "Paper not found.")
    return paper_model(row)


@router.post("/papers", status_code=201)
async def create_paper(body: PaperInput, teacher: TeacherDep, store: StoreDep, state: State) -> Paper:
    questions = await _with_terms(state, body.questions, body.subject, body.generate_terms)
    return paper_model(await store.save_paper(teacher.id, body.title, body.subject, questions))


@router.put("/papers/{paper_id}")
async def update_paper(paper_id: str, body: PaperInput, teacher: TeacherDep, store: StoreDep, state: State) -> Paper:
    paper_id = _uuid(paper_id, "Paper")
    if not await store.paper(teacher.id, paper_id):
        raise ApiError(404, "Paper not found.")
    questions = await _with_terms(state, body.questions, body.subject, body.generate_terms)
    return paper_model(await store.save_paper(teacher.id, body.title, body.subject, questions, paper_id))


@router.post("/papers/{paper_id}/terms")
async def regenerate_terms(paper_id: str, teacher: TeacherDep, store: StoreDep, state: State) -> Paper:
    row = await store.paper(teacher.id, _uuid(paper_id, "Paper"))
    if not row:
        raise ApiError(404, "Paper not found.")
    rate_limit(state.ai_limiter, f"teacher:{teacher.id}")
    paper = paper_model(row)
    terms = await asyncio.gather(*(state.ai.terms_for(q.text, paper.subject, q.lang) for q in paper.questions))
    questions = [q.model_copy(update={"terms": t}) for q, t in zip(paper.questions, terms, strict=True)]
    return paper_model(await store.save_paper(teacher.id, paper.title, paper.subject, questions, row.id))


@router.delete("/papers/{paper_id}")
async def delete_paper(paper_id: str, teacher: TeacherDep, store: StoreDep) -> Ok:
    if not await store.delete_paper(teacher.id, _uuid(paper_id, "Paper")):
        raise ApiError(404, "Paper not found.")
    return Ok()


@router.post("/papers/import", status_code=202)
async def import_paper(
    request: Request,
    teacher: TeacherDep,
    store: StoreDep,
    state: State,
    name: Annotated[str, Query(min_length=1, max_length=200)] = "paper",
    language: str | None = None,
) -> PaperImport:
    """Scanned paper → Sarvam Vision (text) → AI (questions). Runs in the background; poll the import."""
    rate_limit(state.ai_limiter, f"teacher:{teacher.id}")
    content_type = request.headers.get("content-type", "").split(";")[0].strip()
    data = await read_upload(request, MAX_IMPORT_BYTES, "file")
    if content_type not in UPLOAD_TYPES or not data:
        raise ApiError(400, "Upload a PDF, PNG, JPEG or WebP file.")
    if language is not None and language not in LANGUAGES:
        raise ApiError(400, "Unknown language.")
    row = await store.create_import(teacher.id, name)

    async def run() -> None:
        async with state.sessions() as session:
            background = Store(session)
            try:
                text = await state.sarvam.parse_document(data, content_type, name, language)
                await background.update_import(row.id, "structuring")
                draft: PaperDraft = await state.ai.structure_paper(text)
                await background.update_import(row.id, "done", draft=draft.wire())
            except Exception as err:  # reported to the teacher on the import
                await background.update_import(row.id, "failed", error=str(err) or type(err).__name__)

    state.spawn(run())
    result = await store.paper_import(teacher.id, row.id)
    assert result is not None
    return result


@router.get("/imports/{import_id}")
async def get_import(import_id: str, teacher: TeacherDep, store: StoreDep) -> PaperImport:
    result = await store.paper_import(teacher.id, _uuid(import_id, "Import"))
    if not result:
        raise ApiError(404, "Import not found.")
    return result


# ── Rule presets ──────────────────────────────────────────


@router.get("/profiles")
async def list_profiles(teacher: TeacherDep, store: StoreDep) -> list[RulesProfile]:
    return await store.profiles(teacher.id)


@router.post("/profiles", status_code=201)
async def create_profile(body: RulesProfileInput, teacher: TeacherDep, store: StoreDep) -> RulesProfile:
    return await store.create_profile(teacher.id, body.name, body.rules)


@router.delete("/profiles/{profile_id}")
async def delete_profile(profile_id: str, teacher: TeacherDep, store: StoreDep) -> Ok:
    if not await store.delete_profile(teacher.id, _uuid(profile_id, "Preset")):
        raise ApiError(404, "Preset not found.")
    return Ok()


# ── Exams ─────────────────────────────────────────────────


async def _owned_exam(store: Store, teacher_id: str, exam_id: str) -> ExamRow:
    row = await store.exam(_uuid(exam_id, "Exam"))
    if not row or row.teacher_id != teacher_id:
        raise ApiError(404, "Exam not found.")
    return row


@router.get("/exams")
async def list_exams(teacher: TeacherDep, store: StoreDep) -> list[Exam]:
    return [await store.exam_summary(e) for e in await store.exams(teacher.id)]


@router.post("/exams", status_code=201)
async def create_exam(body: ExamInput, teacher: TeacherDep, store: StoreDep) -> Exam:
    paper = await store.paper(teacher.id, _uuid(body.paper_id, "Paper"))
    if not paper:
        raise ApiError(404, "Paper not found.")
    return await store.exam_summary(await store.create_exam(teacher.id, body.title, paper, body.rules))


@router.get("/exams/{exam_id}")
async def get_exam(exam_id: str, teacher: TeacherDep, store: StoreDep) -> ExamDetail:
    row = await _owned_exam(store, teacher.id, exam_id)
    summary = await store.exam_summary(row)
    return ExamDetail(**summary.model_dump(), paper=exam_paper(row), rubric=_rubric(row))


def _rubric(exam: ExamRow) -> list[RubricItem]:
    return [
        RubricItem(number=int(n), rubric=text)
        for n, text in sorted((exam.rubric or {}).items(), key=lambda kv: int(kv[0]))
    ]


@router.put("/exams/{exam_id}/rubric")
async def set_rubric(exam_id: str, body: RubricInput, teacher: TeacherDep, store: StoreDep) -> list[RubricItem]:
    """The marking scheme per question, used by the AI marking assistant (TASKS 7.6)."""
    row = await _owned_exam(store, teacher.id, exam_id)
    numbers = {q.number for q in exam_paper(row).questions}
    row.rubric = {str(r.number): r.rubric for r in body.questions if r.number in numbers and r.rubric}
    await store.commit()
    return _rubric(row)


# ── Invigilator tools (Phase 7) ───────────────────────────


@router.post("/exams/{exam_id}/announcements", status_code=201)
async def announce(exam_id: str, body: AnnouncementInput, teacher: TeacherDep, store: StoreDep) -> Announcement:
    """Spoken to every candidate in the exam within a few seconds (TASKS 7.2)."""
    exam = await _owned_exam(store, teacher.id, exam_id)
    row = await store.add_announcement(exam.id, body.text)
    return Announcement(id=row.id, text=row.text, created_at=row.created_at)


@router.get("/exams/{exam_id}/announcements")
async def list_announcements(exam_id: str, teacher: TeacherDep, store: StoreDep) -> list[Announcement]:
    exam = await _owned_exam(store, teacher.id, exam_id)
    return [Announcement(id=a.id, text=a.text, created_at=a.created_at) for a in await store.announcements(exam.id)]


@router.post("/sessions/{session_id}/timer")
async def change_candidate_timer(
    session_id: str, body: TimerChange, teacher: TeacherDep, store: StoreDep, state: State
) -> CandidateStatus:
    """Pause, resume or extend one candidate's time (TASKS 7.1). The candidate's page logs it in the chain."""
    session, _, student = await _review_parts(store, teacher.id, session_id)
    try:
        change_timer(session, body.action, body.minutes)
    except TimerError as err:
        raise ApiError(409, str(err)) from err
    await store.commit()
    policy = Policy.of(state.settings)
    message = await live_status(store, session.id, policy)
    if message:
        state.live.publish(*message)
    return await candidate_status(store, session, student, policy)


@router.post("/students/import")
async def import_students(body: RosterImportRequest, teacher: TeacherDep, store: StoreDep) -> RosterImport:
    """Roster from CSV (TASKS 7.3). Without commit, only a preview; with it, adds the rows marked new."""
    rows, students = parse_roster(body.csv)
    if len(rows) > 2000:
        raise ApiError(400, "At most 2000 students per file.")
    created = 0
    for row, student in zip(rows, students, strict=True):
        if student is None:
            continue
        if await store.student_by_roll(teacher.id, student.roll_number):
            row.status, row.error = "exists", "roll number already in your class"
            continue
        if body.commit:
            await store.save_student(teacher.id, student)
            created += 1
    return RosterImport(rows=rows, created=created)


@router.get("/exams/{exam_id}/box-export")
async def exam_box_export(exam_id: str, teacher: TeacherDep, store: StoreDep, state: State) -> Response:
    """Audit B8: this server as the hall's exam box: every submitted answer with its signed seal, for the school."""
    exam = await _owned_exam(store, teacher.id, exam_id)
    results: list[BoxResult] = []
    for session in await store.sessions_for_exam(exam.id):
        student = await store.student(teacher.id, session.student_id)
        document = document_of(state.vault.session(session), session)
        if not student or not session.sealed or not session.submitted_at or not document:
            continue
        results.append(
            BoxResult(
                name=student.name,
                roll_number=student.roll_number,
                submitted_at=session.submitted_at,
                submitted_by=session.submitted_by,
                verified=(session.verify or {}).get("ok"),
                payload=session.sealed["payload"],
                document=document,
            )
        )
    if not results:
        raise ApiError(409, "No submitted answers to export yet.")
    bundle = ExamBoxBundle(
        format="lekhak-exam-box/1",
        exported_at=now_iso(),
        key_id=state.signer.key_id,
        public_key=state.signer.public_key,
        exam_title=exam.title,
        rules=exam_rules(exam),
        paper=exam_paper(exam),
        results=results,
    )
    name = "".join(c if c.isalnum() else "-" for c in exam.title)[:60] or "exam"
    return Response(
        json.dumps(bundle.wire(), ensure_ascii=False),
        media_type="application/json",
        headers={"content-disposition": f'attachment; filename="{name}.lekhak-box.json"'},
    )


@router.post("/box-imports", status_code=201)
async def exam_box_import(
    body: BoxImportRequest, teacher: TeacherDep, store: StoreDep, state: State
) -> BoxImportSummary:
    """Audit B8: imports an exam box's bundle on the school's server after checking every seal."""
    problems = exambox.check_bundle(body.bundle, body.expected_key_id)
    if problems:
        raise ApiError(400, " ".join(problems[:5]) + (f" (and {len(problems) - 5} more)" if len(problems) > 5 else ""))
    row = BoxImportRow(
        id=new_id(),
        teacher_id=teacher.id,
        key_id=body.bundle.key_id,
        exam_title=body.bundle.exam_title,
        imported_at=now_iso(),
        exported_at=body.bundle.exported_at,
        results=len(body.bundle.results),
        bundle_enc=b"",
    )
    row.bundle_enc = state.vault.box_import(row).encrypt(json.dumps(body.bundle.wire()).encode("utf-8"))
    store.db.add(row)
    await store.commit()
    return _box_summary(row)


def _box_summary(row: BoxImportRow) -> BoxImportSummary:
    return BoxImportSummary(
        id=row.id,
        exam_title=row.exam_title,
        key_id=row.key_id,
        imported_at=row.imported_at,
        exported_at=row.exported_at,
        results=row.results,
    )


@router.get("/box-imports")
async def exam_box_imports(teacher: TeacherDep, store: StoreDep) -> list[BoxImportSummary]:
    rows = (
        await store.db.execute(
            select(BoxImportRow).where(BoxImportRow.teacher_id == teacher.id).order_by(BoxImportRow.imported_at.desc())
        )
    ).scalars()
    return [_box_summary(r) for r in rows]


@router.get("/box-imports/{import_id}")
async def exam_box_import_detail(import_id: str, teacher: TeacherDep, store: StoreDep, state: State) -> BoxImportDetail:
    row = await store.db.get(BoxImportRow, _uuid(import_id, "import"))
    if not row or row.teacher_id != teacher.id:
        raise ApiError(404, "Import not found.")
    bundle = ExamBoxBundle.model_validate(json.loads(state.vault.box_import(row).decrypt(row.bundle_enc)))
    return BoxImportDetail(**_box_summary(row).model_dump(), paper=bundle.paper, rows=bundle.results)


@router.get("/exams/{exam_id}/export")
async def export_results(
    exam_id: str, request: Request, teacher: TeacherDep, store: StoreDep, state: State
) -> Response:
    """Everything for the exam office (TASKS 7.4): answer sheets (HTML, print to PDF), Braille, and a summary CSV."""
    exam = await _owned_exam(store, teacher.id, exam_id)
    paper = exam_paper(exam)
    policy = Policy.of(state.settings)
    origin = f"{request.url.scheme}://{request.url.netloc}"
    summary, sheets = [], []
    for session in await store.sessions_for_exam(exam.id):
        student = await store.student(teacher.id, session.student_id)
        if not student:
            continue
        status = await candidate_status(store, session, student, policy)
        document = document_of(state.vault.session(session), session)
        marks = session.marks or {}
        summary.append({
            "roll_number": student.roll_number, "name": student.name, "state": status.state,
            "submitted_at": session.submitted_at or "", "submitted_by": session.submitted_by or "",
            "questions_answered": status.questions_answered, "words": status.words,
            "verified": "" if status.verified is None else ("yes" if status.verified else "NO"),
            "voice_warnings": status.voice_warnings,
            "marks": f"{sum(m['marks'] for m in marks.values()):g}" if marks else "",
            "out_of": f"{sum(q.marks for q in paper.questions):g}",
        })  # fmt: skip
        link = f"{origin}/verify#{session.sealed['payload']}" if session.sealed else None
        sheets.append((
            student.roll_number,
            sheet_html(exam, student, paper, session, document, link),
            "\n".join(answer_lines(exam.title, student, paper, document)),
        ))  # fmt: skip
    summary.sort(key=lambda r: r["roll_number"])
    data = build_zip(summary, sheets)
    name = "".join(c if c.isalnum() else "-" for c in exam.title).strip("-")[:60] or "exam"
    return Response(
        data,
        media_type="application/zip",
        headers={"content-disposition": f'attachment; filename="{name}-results.zip"'},
    )


@router.post("/sessions/{session_id}/marking/suggest")
async def suggest_marks(session_id: str, teacher: TeacherDep, store: StoreDep, state: State) -> MarkingSuggestions:
    """AI-suggested marks with reasons, from the teacher's scheme (TASKS 7.6). Teacher-only; nothing is saved."""
    rate_limit(state.ai_limiter, f"mark:{teacher.id}")
    session, exam, _ = await _review_parts(store, teacher.id, session_id)
    document = document_of(state.vault.session(session), session)
    if not session.submitted_at or not document:
        raise ApiError(409, "Mark after the exam is submitted.")
    rubric = exam.rubric or {}
    out = []
    for q in exam_paper(exam).questions:
        answer = next((a for a in document.answers if a.number == q.number), None)
        text = "\n".join(" ".join(s.text for s in p.sentences) for p in answer.paragraphs) if answer else ""
        marks, reason = await suggest_mark(state.sarvam, q.text, q.marks, rubric.get(str(q.number), ""), text)
        out.append(MarkSuggestion(number=q.number, marks=marks, out_of=q.marks, reason=reason))
    return MarkingSuggestions(suggestions=out)


@router.put("/sessions/{session_id}/marks")
async def save_marks(session_id: str, body: MarksInput, teacher: TeacherDep, store: StoreDep) -> list[QuestionMark]:
    """The marks the teacher decided (accepted or edited); kept with what the AI had suggested."""
    session, exam, _ = await _review_parts(store, teacher.id, session_id)
    out_of = {q.number: q.marks for q in exam_paper(exam).questions}
    marks = {}
    for m in body.marks:
        if m.number not in out_of:
            raise ApiError(400, f"Question {m.number} isn't in this paper.")
        if m.marks > out_of[m.number]:
            raise ApiError(400, f"Question {m.number} is out of {out_of[m.number]:g}.")
        marks[str(m.number)] = {**m.wire(), "outOf": out_of[m.number]}
    session.marks = marks
    await store.commit()
    return _marks(session)


def _marks(session: ExamSessionRow) -> list[QuestionMark]:
    return [QuestionMark.model_validate(m) for _, m in sorted((session.marks or {}).items(), key=lambda kv: int(kv[0]))]


@router.post("/exams/{exam_id}/status")
async def set_exam_status(exam_id: str, body: StatusRequest, teacher: TeacherDep, store: StoreDep) -> Exam:
    row = await _owned_exam(store, teacher.id, exam_id)
    if body.status == "closed" and row.status != "closed":
        row.closed_at = now_iso()  # the audio retention period counts from here (TASKS 8.1)
    elif body.status != "closed":
        row.closed_at = None
    row.status = body.status
    await store.commit()
    return await store.exam_summary(row)


@router.put("/exams/{exam_id}/retention")
async def set_retention(exam_id: str, body: RetentionRequest, teacher: TeacherDep, store: StoreDep) -> Exam:
    """Delete the candidates' audio this many days after the exam is closed (TASKS 8.1); null keeps it."""
    row = await _owned_exam(store, teacher.id, exam_id)
    row.audio_retention_days = body.audio_retention_days
    await store.commit()
    return await store.exam_summary(row)


@router.get("/deletions")
async def list_deletions(teacher: TeacherDep, store: StoreDep) -> list[DeletionRecord]:
    """Every deletion of this teacher's student data, newest first (TASKS 8.1, 8.6)."""
    rows = await store.db.scalars(
        select(DeletionRow).where(DeletionRow.teacher_id == teacher.id).order_by(DeletionRow.id.desc()).limit(500)
    )
    return [
        DeletionRecord(
            id=r.id,
            exam_id=r.exam_id,
            exam_title=r.exam_title,
            student=r.student,
            what=r.what,  # type: ignore[arg-type]
            reason=r.reason,
            items=r.items,
            bytes=r.bytes,
            at=r.at,  # type: ignore[arg-type]
        )
        for r in rows
    ]


@router.delete("/exams/{exam_id}")
async def delete_exam(exam_id: str, teacher: TeacherDep, store: StoreDep, state: State) -> Ok:
    """Deletes the exam with every candidate's answers, logs and audio files, and logs the deletion.
    Refused while the exam is open and has candidates: close it first, so no one is writing into it."""
    exam = await store.exam(_uuid(exam_id, "Exam"))
    if not exam or exam.teacher_id != teacher.id:
        raise ApiError(404, "Exam not found.")
    if exam.status == "open" and await store.sessions_for_exam(exam.id):
        raise ApiError(409, "Close the exam before deleting it: students are still writing.")
    await student_data.delete_exam(store.db, state.settings.data_dir, teacher.id, exam)
    return Ok()


async def _candidates(store: Store, exam: ExamRow, policy: Policy) -> list[CandidateStatus]:
    out = []
    for session in await store.sessions_for_exam(exam.id):
        student = await store.student(exam.teacher_id, session.student_id)
        if student:
            out.append(await candidate_status(store, session, student, policy))
    return out


@router.get("/exams/{exam_id}/candidates")
async def list_candidates(exam_id: str, teacher: TeacherDep, store: StoreDep, state: State) -> list[CandidateStatus]:
    exam = await _owned_exam(store, teacher.id, exam_id)
    return await _candidates(store, exam, Policy.of(state.settings))


@router.get("/exams/{exam_id}/live")
async def live_feed(
    exam_id: str, request: Request, teacher: TeacherDep, store: StoreDep, state: State
) -> EventSourceResponse:
    """Invigilator feed: a snapshot, then one message per candidate change, and a named ping every 15 s."""
    exam = await _owned_exam(store, teacher.id, exam_id)
    snapshot = LiveSnapshot(candidates=await _candidates(store, exam, Policy.of(state.settings))).wire()
    queue = state.live.subscribe(exam.id)

    async def stream():
        try:
            yield {"data": json.dumps(snapshot, ensure_ascii=False)}
            while not await request.is_disconnected():
                try:
                    message = await asyncio.wait_for(queue.get(), timeout=15)
                except TimeoutError:
                    yield {"event": "ping", "data": "{}"}
                    continue
                yield {"data": json.dumps(message, ensure_ascii=False)}
        finally:
            state.live.unsubscribe(exam.id, queue)

    return EventSourceResponse(stream(), ping=60)


# ── Review ────────────────────────────────────────────────


async def _review_parts(store: Store, teacher_id: str, session_id: str):
    session = await store.session(_uuid(session_id, "Session"))
    exam = await store.exam(session.exam_id) if session else None
    if not session or not exam or exam.teacher_id != teacher_id:
        raise ApiError(404, "Session not found.")
    student = await store.student(teacher_id, session.student_id)
    if not student:
        raise ApiError(404, "Student not found.")
    return session, exam, student


@router.get("/sessions/{session_id}")
async def review_session(session_id: str, teacher: TeacherDep, store: StoreDep, state: State) -> SessionReview:
    """Verification page data: the answer, a fresh check against the witness, the log and the audio list."""
    session, exam, student = await _review_parts(store, teacher.id, session_id)
    document = document_of(state.vault.session(session), session)
    verify = (
        await witness.verify(
            store,
            session.id,
            VerifyRequest(document=document),
            key=state.vault.session(session),
            allow_keyboard=exam_rules(exam).allow_keyboard,
            policy=Policy.of(state.settings),
            options=witness.paper_options(exam_paper(exam)),
            allow_scribe=exam_rules(exam).scribe_assist,
        )
        if document
        else None
    )
    if verify and session.submitted_at:
        session.verify = verify.wire()
        await store.commit()
    return SessionReview(
        session_id=session.id,
        exam=ReviewExam(id=exam.id, title=exam.title, rules=exam_rules(exam)),
        student=student_model(student),
        paper=exam_paper(exam),
        started_at=session.started_at,
        deadline=session.deadline,
        submitted_at=session.submitted_at,
        document=document,
        verify=verify,
        records=[record_model(r, state.signer) for r in await store.records(session.id)],
        audio=[
            AudioInfo(audio_hash=a.audio_hash, bytes=a.bytes, deleted_at=a.deleted_at)
            for a in await store.audio_list(session.id)
        ],
        voice_profile=profile_of(student, await store.transcripts(session.id), Policy.of(state.settings)),
        sealed=SealedSubmission.model_validate(session.sealed) if session.sealed else None,
        paused=bool(session.paused_at),
        submitted_by=session.submitted_by,
        timer_log=[TimerEvent.model_validate(e) for e in session.timer_log or []],
        marks=_marks(session),
        rubric=_rubric(exam),
        feedback=Feedback(
            rating=session.feedback_rating,
            comment=decrypt(state.vault.session(session), session.feedback_enc).decode("utf-8")
            if session.feedback_enc
            else "",
            at=session.feedback_at,
        )
        if session.feedback_at
        else None,
    )


@router.get("/sessions/{session_id}/audio/{audio_hash}")
async def session_audio(
    session_id: str, audio_hash: str, teacher: TeacherDep, store: StoreDep, state: State
) -> Response:
    session, _, _ = await _review_parts(store, teacher.id, session_id)
    if len(audio_hash) != 64 or any(c not in "0123456789abcdef" for c in audio_hash):
        raise ApiError(404, "Audio not found.")
    clip = await store.audio_clip(session.id, audio_hash)
    if clip and clip.deleted_at:
        raise ApiError(410, "This recording was deleted under the exam's audio retention setting.")
    blob = await read_bytes(clip.file) if clip else None
    if blob is None:
        raise ApiError(404, "Audio not found.")
    return Response(
        decrypt(state.vault.session(session), blob),
        media_type="audio/wav",
        headers={"cache-control": "private, max-age=3600"},
    )


@router.get("/sessions/{session_id}/braille")
async def session_braille(session_id: str, teacher: TeacherDep, store: StoreDep, state: State) -> Response:
    session, exam, student = await _review_parts(store, teacher.id, session_id)
    document = document_of(state.vault.session(session), session)
    if not document:
        raise ApiError(404, "No answer saved yet.")
    lines = answer_lines(exam.title, student, exam_paper(exam), document, braille=True)
    return Response(
        to_brf(to_braille("\n".join(lines))),
        media_type="text/plain; charset=utf-8",
        headers={"content-disposition": f'attachment; filename="answer-{student.roll_number}.brf"'},
    )

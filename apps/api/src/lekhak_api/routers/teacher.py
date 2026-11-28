"""Teacher console: roster, papers (typed or scanned), rule presets, exams, live view and review."""

import asyncio
import json
import uuid
from typing import Annotated

from fastapi import APIRouter, Query, Request, Response
from sse_starlette.sse import EventSourceResponse

from ..deps import ApiError, State, StoreDep, TeacherDep, rate_limit
from ..models import ExamRow
from ..schemas import (
    LANGUAGES,
    AudioInfo,
    CandidateStatus,
    Exam,
    ExamDetail,
    ExamInput,
    LiveSnapshot,
    Ok,
    Paper,
    PaperDraft,
    PaperImport,
    PaperInput,
    Question,
    QuestionInput,
    ReviewExam,
    RulesProfile,
    RulesProfileInput,
    SealedSubmission,
    SessionReview,
    StatusRequest,
    Student,
    StudentInput,
    VerifyRequest,
)
from ..security import decrypt
from ..services import witness
from ..services.braille import to_braille, to_brf
from ..services.files import read_bytes
from ..services.sessions import candidate_status, document_of
from ..services.store import Store, exam_paper, exam_rules, paper_model, record_model, student_model
from ..services.voice import Policy, profile_of

router = APIRouter(prefix="/api/teacher", tags=["teacher"])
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
async def delete_student(student_id: str, teacher: TeacherDep, store: StoreDep) -> Ok:
    if not await store.delete_student(teacher.id, _uuid(student_id, "Student")):
        raise ApiError(404, "Student not found.")
    return Ok()


# ── Papers ────────────────────────────────────────────────


async def _with_terms(state, questions: list[QuestionInput], subject: str, generate: bool) -> list[Question]:
    async def one(i: int, q: QuestionInput) -> Question:
        terms = list(q.terms)
        if generate and not terms and state.sarvam.configured:
            try:
                terms = await state.ai.terms_for(q.text, subject, q.lang)
            except Exception:  # vocabulary is a nice-to-have; never fail the save over it
                terms = []
        return Question(id=f"q{i + 1}", number=i + 1, text=q.text, marks=q.marks, lang=q.lang, terms=terms)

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
    data = await request.body()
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
    return ExamDetail(**summary.model_dump(), paper=exam_paper(row))


@router.post("/exams/{exam_id}/status")
async def set_exam_status(exam_id: str, body: StatusRequest, teacher: TeacherDep, store: StoreDep) -> Exam:
    row = await _owned_exam(store, teacher.id, exam_id)
    row.status = body.status
    await store.commit()
    return await store.exam_summary(row)


@router.delete("/exams/{exam_id}")
async def delete_exam(exam_id: str, teacher: TeacherDep, store: StoreDep) -> Ok:
    if not await store.delete_exam(teacher.id, _uuid(exam_id, "Exam")):
        raise ApiError(404, "Exam not found.")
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
    document = document_of(state.settings.secret_key, session)
    verify = (
        await witness.verify(
            store,
            session.id,
            VerifyRequest(document=document),
            key=state.settings.secret_key,
            allow_keyboard=exam_rules(exam).allow_keyboard,
            policy=Policy.of(state.settings),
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
        audio=[AudioInfo(audio_hash=a.audio_hash, bytes=a.bytes) for a in await store.audio_list(session.id)],
        voice_profile=profile_of(student, await store.transcripts(session.id), Policy.of(state.settings)),
        sealed=SealedSubmission.model_validate(session.sealed) if session.sealed else None,
    )


@router.get("/sessions/{session_id}/audio/{audio_hash}")
async def session_audio(
    session_id: str, audio_hash: str, teacher: TeacherDep, store: StoreDep, state: State
) -> Response:
    session, _, _ = await _review_parts(store, teacher.id, session_id)
    if len(audio_hash) != 64 or any(c not in "0123456789abcdef" for c in audio_hash):
        raise ApiError(404, "Audio not found.")
    file = await store.audio_file(session.id, audio_hash)
    blob = await read_bytes(file) if file else None
    if blob is None:
        raise ApiError(404, "Audio not found.")
    return Response(
        decrypt(state.settings.secret_key, blob),
        media_type="audio/wav",
        headers={"cache-control": "private, max-age=3600"},
    )


@router.get("/sessions/{session_id}/braille")
async def session_braille(session_id: str, teacher: TeacherDep, store: StoreDep, state: State) -> Response:
    session, exam, student = await _review_parts(store, teacher.id, session_id)
    document = document_of(state.settings.secret_key, session)
    if not document:
        raise ApiError(404, "No answer saved yet.")
    lines = [exam.title, f"{student.name} ({student.roll_number})", ""]
    for q in exam_paper(exam).questions:
        answer = next((a for a in document.answers if a.number == q.number), None)
        lines.append(f"Q{q.number}. {q.text}")
        for p in answer.paragraphs if answer else []:
            if p.sentences:
                lines.append(" ".join(s.text for s in p.sentences))
        lines.append("")
    return Response(
        to_brf(to_braille("\n".join(lines))),
        media_type="text/plain; charset=utf-8",
        headers={"content-disposition": f'attachment; filename="answer-{student.roll_number}.brf"'},
    )

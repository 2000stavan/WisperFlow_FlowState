"""Lesson mode: teachers share lessons; students open them with a code, listen, and ask about them.

Not an exam: no roll number, no witness log. Like study mode, it is closed to a student who is signed in to an
exam that is still running: a lesson open during an exam would be an open textbook, and asking is AI help. Questions are kept for the teacher without any student, device or
address, so the teacher can see which parts confused the class.
"""

import uuid

from fastapi import APIRouter, Request
from sqlalchemy import delete, func, literal_column, select

from ..deps import ApiError, State, StoreDep, TeacherDep, client_ip, rate_limit
from ..models import ExamRow, LessonQuestionRow, LessonQuizRow, LessonRow
from ..schemas import (
    LANGUAGES,
    Lesson,
    LessonAnswer,
    LessonAskRequest,
    LessonInput,
    LessonQuestion,
    LessonQuiz,
    LessonQuizRequest,
    LessonQuizStat,
    LessonShareRequest,
    Ok,
    PublicLesson,
    QuizCheckRequest,
    QuizVerdict,
)
from ..security import new_id, new_join_code, now_iso
from ..services.ai import _in_lesson
from ..services.lessons import normalize_code, split_sections, translated
from ..services.sarvam import SarvamError
from .public import _not_in_an_exam

router = APIRouter(prefix="/api", tags=["lessons"])


def _uuid(value: str) -> str:
    try:
        return str(uuid.UUID(value))
    except ValueError as err:
        raise ApiError(404, "Lesson not found.") from err


def _lesson(row: LessonRow, questions: int) -> Lesson:
    return Lesson(
        id=row.id,
        title=row.title,
        subject=row.subject,
        language=row.language,  # type: ignore[arg-type]
        text=row.text,
        share_code=row.share_code,
        sections=split_sections(row.text),
        question_count=questions,
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


async def _own(store: StoreDep, teacher_id: str, lesson_id: str) -> LessonRow:
    row = await store.db.scalar(
        select(LessonRow).where(LessonRow.id == _uuid(lesson_id), LessonRow.teacher_id == teacher_id)
    )
    if not row:
        raise ApiError(404, "Lesson not found.")
    return row


async def _count(store: StoreDep, lesson_id: str) -> int:
    return await store.db.scalar(select(func.count()).where(LessonQuestionRow.lesson_id == lesson_id)) or 0


# ── Teacher ──


@router.get("/teacher/lessons")
async def list_lessons(teacher: TeacherDep, store: StoreDep) -> list[Lesson]:
    rows = list(
        await store.db.scalars(
            select(LessonRow).where(LessonRow.teacher_id == teacher.id).order_by(LessonRow.updated_at.desc())
        )
    )
    counts = dict(
        (
            await store.db.execute(
                select(LessonQuestionRow.lesson_id, func.count())
                .where(LessonQuestionRow.lesson_id.in_([r.id for r in rows]))
                .group_by(LessonQuestionRow.lesson_id)
            )
        ).all()
    )
    return [_lesson(r, counts.get(r.id, 0)) for r in rows]


@router.post("/teacher/lessons", status_code=201)
async def create_lesson(body: LessonInput, teacher: TeacherDep, store: StoreDep) -> Lesson:
    if not split_sections(body.text):
        raise ApiError(400, "The lesson has no text.")
    stamp = now_iso()
    row = LessonRow(
        id=new_id(),
        teacher_id=teacher.id,
        title=body.title,
        subject=body.subject,
        language=body.language,
        text=body.text,
        share_code=None,
        created_at=stamp,
        updated_at=stamp,
    )
    store.db.add(row)
    await store.db.commit()
    return _lesson(row, 0)


@router.get("/teacher/lessons/{lesson_id}")
async def get_lesson(lesson_id: str, teacher: TeacherDep, store: StoreDep) -> Lesson:
    row = await _own(store, teacher.id, lesson_id)
    return _lesson(row, await _count(store, row.id))


@router.put("/teacher/lessons/{lesson_id}")
async def update_lesson(lesson_id: str, body: LessonInput, teacher: TeacherDep, store: StoreDep) -> Lesson:
    row = await _own(store, teacher.id, lesson_id)
    if not split_sections(body.text):
        raise ApiError(400, "The lesson has no text.")
    row.title, row.subject, row.language, row.text, row.updated_at = (
        body.title,
        body.subject,
        body.language,
        body.text,
        now_iso(),
    )
    await store.db.commit()
    return _lesson(row, await _count(store, row.id))


@router.delete("/teacher/lessons/{lesson_id}")
async def delete_lesson(lesson_id: str, teacher: TeacherDep, store: StoreDep) -> Ok:
    row = await _own(store, teacher.id, lesson_id)
    await store.db.execute(delete(LessonQuestionRow).where(LessonQuestionRow.lesson_id == row.id))
    await store.db.execute(delete(LessonQuizRow).where(LessonQuizRow.lesson_id == row.id))
    await store.db.delete(row)
    await store.db.commit()
    return Ok()


@router.post("/teacher/lessons/{lesson_id}/share")
async def share_lesson(lesson_id: str, body: LessonShareRequest, teacher: TeacherDep, store: StoreDep) -> Lesson:
    """Sharing gives the lesson a code students type at /lesson; stopping removes it (old codes stop working)."""
    row = await _own(store, teacher.id, lesson_id)
    if body.shared and not row.share_code:
        for _ in range(20):
            code = new_join_code()
            # Never the same as an exam's join code, so a student can't open the wrong thing by mistake.
            taken = await store.db.scalar(
                select(LessonRow.id).where(LessonRow.share_code == code)
            ) or await store.db.scalar(select(ExamRow.id).where(ExamRow.join_code == code))
            if not taken:
                row.share_code = code
                break
        else:
            raise ApiError(503, "Couldn't make a lesson code. Please try again.")
    elif not body.shared:
        row.share_code = None
    await store.db.commit()
    return _lesson(row, await _count(store, row.id))


@router.get("/teacher/lessons/{lesson_id}/questions")
async def lesson_questions(lesson_id: str, teacher: TeacherDep, store: StoreDep) -> list[LessonQuestion]:
    row = await _own(store, teacher.id, lesson_id)
    rows = await store.db.scalars(
        select(LessonQuestionRow)
        .where(LessonQuestionRow.lesson_id == row.id)
        # Newest first; questions saved in the same millisecond keep the order they were asked (SQLite rowid).
        .order_by(LessonQuestionRow.created_at.desc(), literal_column("lesson_questions.rowid").desc())
        .limit(200)
    )
    return [
        LessonQuestion(question=q.question, section=q.section, covered=q.covered, created_at=q.created_at) for q in rows
    ]


@router.get("/teacher/lessons/{lesson_id}/quiz")
async def lesson_quiz_stats(lesson_id: str, teacher: TeacherDep, store: StoreDep) -> list[LessonQuizStat]:
    """How the class did on "quiz me", section by section: where the lesson needs going over again. No names."""
    row = await _own(store, teacher.id, lesson_id)
    counts: dict[int, dict[str, int]] = {}
    for section, verdict, n in (
        await store.db.execute(
            select(LessonQuizRow.section, LessonQuizRow.verdict, func.count())
            .where(LessonQuizRow.lesson_id == row.id)
            .group_by(LessonQuizRow.section, LessonQuizRow.verdict)
        )
    ).all():
        counts.setdefault(section, {})[verdict] = n
    return [
        LessonQuizStat(section=s, answered=sum(c.values()), right=c.get("right", 0), partly=c.get("partly", 0))
        for s, c in sorted(counts.items())
    ]


# ── Student (anyone with the code) ──


async def _shared(store: StoreDep, code: str) -> LessonRow:
    row = await store.db.scalar(select(LessonRow).where(LessonRow.share_code == normalize_code(code)))
    if not row:
        raise ApiError(404, "No lesson with that code. Check it with your teacher.")
    return row


@router.get("/lesson/{code}")
async def open_lesson(
    code: str, request: Request, state: State, store: StoreDep, lang: str | None = None
) -> PublicLesson:
    """The lesson for a student; with `lang`, translated into that language (cached after the first time)."""
    rate_limit(state.public_limiter, f"lesson:{client_ip(request)}")
    await _not_in_an_exam(request, store, "Lesson mode")  # a lesson open during an exam is an open textbook
    row = await _shared(store, code)
    target = _language(lang, row.language)
    return PublicLesson(
        code=row.share_code or "",
        title=row.title,
        subject=row.subject,
        language=target,  # type: ignore[arg-type]
        source_language=row.language,  # type: ignore[arg-type]
        translated=target != row.language,
        sections=await _sections_in(state, row, target),
    )


@router.post("/lesson/{code}/ask")
async def ask_lesson(
    code: str, body: LessonAskRequest, request: Request, state: State, store: StoreDep
) -> LessonAnswer:
    rate_limit(state.public_limiter, f"lesson-ask:{client_ip(request)}")
    await _not_in_an_exam(request, store, "Lesson mode")
    row = await _shared(store, code)
    target = _language(body.language, row.language)
    # Answers come from the lesson as the student hears it (translated when they chose another language), so the
    # quote check compares like with like and the answer is in their language.
    sections = await _sections_in(state, row, target)
    current = min(body.section, max(len(sections) - 1, 0))
    answer = await state.ai.lesson_answer(row.title, sections, current, body.question, target)
    if not answer.covered and target[:2] not in ("en", "hi", "mr"):
        try:  # the fixed "not covered" reply exists in English, Hindi and Marathi; translate it for the others
            answer = LessonAnswer(answer=await state.sarvam.translate(answer.answer, "en-IN", target), covered=False)
        except SarvamError:
            pass
    store.db.add(
        LessonQuestionRow(
            id=new_id(),
            lesson_id=row.id,
            section=current,
            question=body.question,
            covered=answer.covered,
            created_at=now_iso(),
        )
    )
    await store.db.commit()
    return answer


@router.post("/lesson/{code}/quiz")
async def quiz_lesson(
    code: str, body: LessonQuizRequest, request: Request, state: State, store: StoreDep
) -> LessonQuiz:
    """ "Quiz me": a few short questions on a section (or the whole lesson), each from a lesson sentence."""
    rate_limit(state.public_limiter, f"lesson-ask:{client_ip(request)}")
    await _not_in_an_exam(request, store, "Lesson mode")
    row = await _shared(store, code)
    target = _language(body.language, row.language)
    sections = await _sections_in(state, row, target)
    section = None if body.section is None else min(body.section, max(len(sections) - 1, 0))
    questions = await state.ai.lesson_quiz(row.title, sections, section, body.count, target)
    if not questions:
        raise ApiError(400, "This part of the lesson is too short for a quiz. Try the whole lesson.")
    return LessonQuiz(questions=questions)


@router.post("/lesson/{code}/quiz/check")
async def check_quiz_answer(
    code: str, body: QuizCheckRequest, request: Request, state: State, store: StoreDep
) -> QuizVerdict:
    rate_limit(state.public_limiter, f"lesson-ask:{client_ip(request)}")
    await _not_in_an_exam(request, store, "Lesson mode")
    row = await _shared(store, code)
    target = _language(body.language, row.language)
    sections = await _sections_in(state, row, target)
    # Only questions about this lesson: the quote must be one of its sentences (so this isn't a free AI checker).
    if not _in_lesson(body.quote, sections):
        raise ApiError(400, "That question isn't from this lesson.")
    verdict = await state.ai.quiz_check(body.question, body.expected, body.quote, body.said, target)
    store.db.add(
        LessonQuizRow(
            id=new_id(),
            lesson_id=row.id,
            section=min(body.section, max(len(sections) - 1, 0)),
            verdict=verdict.verdict,
            created_at=now_iso(),
        )
    )
    await store.db.commit()
    return verdict


def _language(wanted: str | None, original: str) -> str:
    if wanted is None or wanted == original:
        return original
    if wanted not in LANGUAGES:
        raise ApiError(400, "Unknown language.")
    return wanted


async def _sections_in(state: State, row: LessonRow, language: str):
    sections = split_sections(row.text)
    if language == row.language:
        return sections
    try:
        return await translated(
            state.sarvam, state.settings.data_dir / "lesson-translations", sections, row.language, language
        )
    except SarvamError as err:
        raise ApiError(
            502, "Couldn't translate the lesson just now. Try again, or listen in the teacher's language."
        ) from err

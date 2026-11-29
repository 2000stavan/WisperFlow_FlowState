"""Data access. Every teacher-facing query is scoped to the owning teacher."""

from datetime import UTC, datetime, timedelta
from typing import TYPE_CHECKING, Any

from sqlalchemy import delete, false, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..models import (
    AnnouncementRow,
    AudioClipRow,
    AuthTokenRow,
    DeletionRow,
    ExamRow,
    ExamSessionRow,
    LogEntryRow,
    PaperImportRow,
    PaperRow,
    RulesProfileRow,
    StudentRow,
    TeacherRow,
    TranscriptRow,
)
from ..schemas import (
    Exam,
    ExamRules,
    GuardianConsent,
    Paper,
    PaperImport,
    Question,
    QuestionPaper,
    RulesProfile,
    Student,
    StudentInput,
    Teacher,
    WitnessRecord,
)
from ..security import hash_password, new_id, new_join_code, new_token, now_iso, token_hash

#: Event details the browser logs when the student leaves the exam screen (locked-screen rule).
SCREEN_EXITS = frozenset({"tab_hidden", "focus_lost", "fullscreen_exit"})

if TYPE_CHECKING:
    from .signing import Signer


def teacher_model(row: TeacherRow) -> Teacher:
    return Teacher(id=row.id, name=row.name, email=row.email, school=row.school)


def student_model(row: StudentRow) -> Student:
    return Student(
        id=row.id,
        name=row.name,
        roll_number=row.roll_number,
        language=row.language,  # type: ignore[arg-type]
        needs=row.needs,
        keyterms=list(row.keyterms or []),
        created_at=row.created_at,
        has_pin=bool(row.pin_hash),
        minor=bool(row.minor),
        guardian=GuardianConsent.model_validate(row.guardian_consent) if row.guardian_consent else None,
    )


def paper_model(row: PaperRow) -> Paper:
    return Paper(
        id=row.id,
        title=row.title,
        subject=row.subject,
        questions=[Question.model_validate(q) for q in row.questions],
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


def exam_paper(row: ExamRow) -> QuestionPaper:
    return QuestionPaper.model_validate(row.paper_snapshot)


def exam_rules(row: ExamRow) -> ExamRules:
    return ExamRules.model_validate(row.rules)


def record_model(row: LogEntryRow, signer: "Signer | None" = None) -> WitnessRecord:
    """A witnessed entry with its receipt; signed when a signer is given (TASKS 6.2)."""
    receipt = {"sessionId": row.session_id, "seq": row.seq, "entryHash": row.entry_hash, "receivedAt": row.received_at}
    if signer:
        receipt["signature"] = signer.receipt_signature(row.session_id, row.seq, row.entry_hash, row.received_at)
        receipt["keyId"] = signer.key_id
    return WitnessRecord.model_validate({"entry": row.entry, "receipt": receipt})


class Store:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def commit(self) -> None:
        await self.db.commit()

    async def write_lock(self) -> None:
        """Starts a fresh transaction that holds SQLite's write lock from its first statement.

        In WAL mode a transaction that has already read cannot become a writer once another writer has
        committed: SQLite fails at once with "database is locked" (busy_timeout doesn't help). The
        100-candidate load test hit it (TASKS 10.2). So the busy write paths end any read transaction
        (loaded rows stay usable: expire_on_commit is off) and begin with a write that changes nothing,
        which waits its turn for the lock; everything after it reads current data. Postgres needs none of this.
        """
        if self.db.bind.dialect.name != "sqlite":
            return
        await self.db.commit()
        await self.db.execute(delete(DeletionRow).where(false()))

    # ── Teachers and sign-in tokens ───────────────────────

    async def create_teacher(self, name: str, email: str, school: str | None, password_hash: str) -> TeacherRow:
        row = TeacherRow(
            id=new_id(), name=name, email=email, school=school, password_hash=password_hash, created_at=now_iso()
        )
        self.db.add(row)
        await self.db.commit()
        return row

    async def teacher_by_email(self, email: str) -> TeacherRow | None:
        return await self.db.scalar(select(TeacherRow).where(TeacherRow.email == email))

    async def teacher(self, teacher_id: str) -> TeacherRow | None:
        return await self.db.get(TeacherRow, teacher_id)

    async def create_token(self, kind: str, subject_id: str, ttl_hours: float) -> str:
        token = new_token()
        created = datetime.now(UTC)
        self.db.add(
            AuthTokenRow(
                token_hash=token_hash(token),
                kind=kind,
                subject_id=subject_id,
                created_at=created.isoformat(timespec="milliseconds").replace("+00:00", "Z"),
                expires_at=(created + timedelta(hours=ttl_hours))
                .isoformat(timespec="milliseconds")
                .replace("+00:00", "Z"),
            )
        )
        await self.db.commit()
        return token

    async def resolve_token(self, kind: str, token: str) -> str | None:
        return await self.db.scalar(
            select(AuthTokenRow.subject_id).where(
                AuthTokenRow.token_hash == token_hash(token),
                AuthTokenRow.kind == kind,
                AuthTokenRow.expires_at > now_iso(),
            )
        )

    async def delete_tokens_for(self, subject_id: str, kinds: tuple[str, ...]) -> None:
        await self.db.execute(
            delete(AuthTokenRow).where(AuthTokenRow.subject_id == subject_id, AuthTokenRow.kind.in_(kinds))
        )
        await self.db.commit()

    async def delete_token(self, token: str) -> None:
        await self.db.execute(delete(AuthTokenRow).where(AuthTokenRow.token_hash == token_hash(token)))
        await self.db.commit()

    # ── Students ──────────────────────────────────────────

    async def students(self, teacher_id: str) -> list[StudentRow]:
        return list(
            await self.db.scalars(
                select(StudentRow).where(StudentRow.teacher_id == teacher_id).order_by(StudentRow.roll_number)
            )
        )

    async def student(self, teacher_id: str, student_id: str) -> StudentRow | None:
        return await self.db.scalar(
            select(StudentRow).where(StudentRow.teacher_id == teacher_id, StudentRow.id == student_id)
        )

    async def student_by_roll(self, teacher_id: str, roll_number: str) -> StudentRow | None:
        return await self.db.scalar(
            select(StudentRow).where(
                StudentRow.teacher_id == teacher_id, StudentRow.roll_number_key == roll_number.strip().lower()
            )
        )

    async def save_student(self, teacher_id: str, data: StudentInput, student_id: str | None = None) -> StudentRow:
        row = await self.student(teacher_id, student_id) if student_id else None
        if row is None:
            row = StudentRow(id=new_id(), teacher_id=teacher_id, created_at=now_iso())
            self.db.add(row)
        row.name = data.name
        row.roll_number = data.roll_number
        row.roll_number_key = data.roll_number.lower()
        row.language = data.language
        row.needs = data.needs
        row.keyterms = list(data.keyterms)
        if getattr(data, "pin", None) is not None:  # absent: keep; "": remove; digits: set (audit B1)
            row.pin_hash = hash_password(data.pin) if data.pin else None
        if getattr(data, "minor", None) is not None:  # audit C7: absent keeps
            row.minor = data.minor
        if getattr(data, "remove_guardian", False):
            row.guardian_consent = None
        elif getattr(data, "guardian", None) is not None:
            row.guardian_consent = data.guardian.model_copy(update={"recorded_at": now_iso()}).model_dump(mode="json")
        await self.db.commit()
        return row

    async def delete_student(self, teacher_id: str, student_id: str) -> bool:
        result = await self.db.execute(
            delete(StudentRow).where(StudentRow.teacher_id == teacher_id, StudentRow.id == student_id)
        )
        await self.db.commit()
        return result.rowcount > 0

    # ── Papers ────────────────────────────────────────────

    async def papers(self, teacher_id: str) -> list[PaperRow]:
        return list(
            await self.db.scalars(
                select(PaperRow).where(PaperRow.teacher_id == teacher_id).order_by(PaperRow.updated_at.desc())
            )
        )

    async def paper(self, teacher_id: str, paper_id: str) -> PaperRow | None:
        return await self.db.scalar(select(PaperRow).where(PaperRow.teacher_id == teacher_id, PaperRow.id == paper_id))

    async def save_paper(
        self, teacher_id: str, title: str, subject: str, questions: list[Question], paper_id: str | None = None
    ) -> PaperRow:
        row = await self.paper(teacher_id, paper_id) if paper_id else None
        stamp = now_iso()
        if row is None:
            row = PaperRow(id=new_id(), teacher_id=teacher_id, created_at=stamp)
            self.db.add(row)
        row.title, row.subject, row.updated_at = title, subject, stamp
        row.questions = [q.wire() for q in questions]
        await self.db.commit()
        return row

    async def delete_paper(self, teacher_id: str, paper_id: str) -> bool:
        result = await self.db.execute(
            delete(PaperRow).where(PaperRow.teacher_id == teacher_id, PaperRow.id == paper_id)
        )
        await self.db.commit()
        return result.rowcount > 0

    async def create_import(self, teacher_id: str, file_name: str) -> PaperImportRow:
        row = PaperImportRow(
            id=new_id(), teacher_id=teacher_id, file_name=file_name, status="reading", created_at=now_iso()
        )
        self.db.add(row)
        await self.db.commit()
        return row

    async def update_import(
        self, import_id: str, status: str, error: str | None = None, draft: dict[str, Any] | None = None
    ) -> None:
        row = await self.db.get(PaperImportRow, import_id)
        if row:
            row.status, row.error, row.draft = status, error, draft
            await self.db.commit()

    async def paper_import(self, teacher_id: str, import_id: str) -> PaperImport | None:
        row = await self.db.scalar(
            select(PaperImportRow).where(PaperImportRow.teacher_id == teacher_id, PaperImportRow.id == import_id)
        )
        if not row:
            return None
        return PaperImport.model_validate(
            {
                "id": row.id,
                "status": row.status,
                "fileName": row.file_name,
                "error": row.error,
                "draft": row.draft,
                "createdAt": row.created_at,
            }
        )

    # ── Rule presets ──────────────────────────────────────

    async def profiles(self, teacher_id: str) -> list[RulesProfile]:
        rows = await self.db.scalars(
            select(RulesProfileRow).where(RulesProfileRow.teacher_id == teacher_id).order_by(RulesProfileRow.name)
        )
        return [
            RulesProfile(id=r.id, name=r.name, rules=ExamRules.model_validate(r.rules), created_at=r.created_at)
            for r in rows
        ]

    async def create_profile(self, teacher_id: str, name: str, rules: ExamRules) -> RulesProfile:
        row = RulesProfileRow(id=new_id(), teacher_id=teacher_id, name=name, rules=rules.wire(), created_at=now_iso())
        self.db.add(row)
        await self.db.commit()
        return RulesProfile(id=row.id, name=name, rules=rules, created_at=row.created_at)

    async def delete_profile(self, teacher_id: str, profile_id: str) -> bool:
        result = await self.db.execute(
            delete(RulesProfileRow).where(RulesProfileRow.teacher_id == teacher_id, RulesProfileRow.id == profile_id)
        )
        await self.db.commit()
        return result.rowcount > 0

    # ── Exams ─────────────────────────────────────────────

    async def exam_summary(self, row: ExamRow) -> Exam:
        total, submitted = (
            await self.db.execute(
                select(func.count(ExamSessionRow.id), func.count(ExamSessionRow.submitted_at)).where(
                    ExamSessionRow.exam_id == row.id
                )
            )
        ).one()
        return Exam(
            id=row.id,
            title=row.title,
            paper_id=row.paper_id,
            paper_title=row.paper_snapshot["title"],
            join_code=row.join_code,
            status=row.status,  # type: ignore[arg-type]
            rules=exam_rules(row),
            created_at=row.created_at,
            candidates=total,
            submitted=submitted,
            audio_retention_days=row.audio_retention_days,
            closed_at=row.closed_at,
        )

    async def exams(self, teacher_id: str) -> list[ExamRow]:
        return list(
            await self.db.scalars(
                select(ExamRow).where(ExamRow.teacher_id == teacher_id).order_by(ExamRow.created_at.desc())
            )
        )

    async def exam(self, exam_id: str) -> ExamRow | None:
        return await self.db.get(ExamRow, exam_id)

    async def exam_by_code(self, join_code: str) -> ExamRow | None:
        return await self.db.scalar(select(ExamRow).where(ExamRow.join_code == join_code))

    async def create_exam(self, teacher_id: str, title: str, paper: PaperRow, rules: ExamRules) -> ExamRow:
        code = new_join_code()
        while await self.exam_by_code(code):
            code = new_join_code()
        snapshot = paper_model(paper).wire()
        snapshot.pop("createdAt", None)
        snapshot.pop("updatedAt", None)
        row = ExamRow(
            id=new_id(),
            teacher_id=teacher_id,
            paper_id=paper.id,
            title=title,
            join_code=code,
            status="draft",
            rules=rules.wire(),
            paper_snapshot=snapshot,
            created_at=now_iso(),
        )
        self.db.add(row)
        await self.db.commit()
        return row

    async def delete_exam(self, teacher_id: str, exam_id: str) -> bool:
        result = await self.db.execute(delete(ExamRow).where(ExamRow.teacher_id == teacher_id, ExamRow.id == exam_id))
        await self.db.commit()
        return result.rowcount > 0

    # ── Exam sessions ─────────────────────────────────────

    async def announcements(self, exam_id: str, after: int = 0) -> list[AnnouncementRow]:
        rows = await self.db.scalars(
            select(AnnouncementRow)
            .where(AnnouncementRow.exam_id == exam_id, AnnouncementRow.id > after)
            .order_by(AnnouncementRow.id)
        )
        return list(rows)

    async def add_announcement(self, exam_id: str, text: str) -> AnnouncementRow:
        row = AnnouncementRow(exam_id=exam_id, text=text, created_at=now_iso())
        self.db.add(row)
        await self.db.commit()
        return row

    async def session(self, session_id: str) -> ExamSessionRow | None:
        return await self.db.get(ExamSessionRow, session_id)

    async def session_for(self, exam_id: str, student_id: str) -> ExamSessionRow | None:
        return await self.db.scalar(
            select(ExamSessionRow).where(ExamSessionRow.exam_id == exam_id, ExamSessionRow.student_id == student_id)
        )

    async def sessions_for_exam(self, exam_id: str) -> list[ExamSessionRow]:
        return list(
            await self.db.scalars(
                select(ExamSessionRow).where(ExamSessionRow.exam_id == exam_id).order_by(ExamSessionRow.started_at)
            )
        )

    async def create_session(self, exam_id: str, student_id: str, minutes: int) -> ExamSessionRow:
        started = datetime.now(UTC)
        row = ExamSessionRow(
            id=new_id(),
            exam_id=exam_id,
            student_id=student_id,
            started_at=started.isoformat(timespec="milliseconds").replace("+00:00", "Z"),
            deadline=(started + timedelta(minutes=minutes)).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
            questions_answered=0,
            words=0,
        )
        self.db.add(row)
        await self.db.commit()
        return row

    # ── Witness records and audio ─────────────────────────

    async def records(self, session_id: str) -> list[LogEntryRow]:
        return list(
            await self.db.scalars(
                select(LogEntryRow).where(LogEntryRow.session_id == session_id).order_by(LogEntryRow.seq)
            )
        )

    async def last_record(self, session_id: str) -> LogEntryRow | None:
        return await self.db.scalar(
            select(LogEntryRow).where(LogEntryRow.session_id == session_id).order_by(LogEntryRow.seq.desc()).limit(1)
        )

    async def record_at(self, session_id: str, seq: int) -> LogEntryRow | None:
        return await self.db.get(LogEntryRow, (session_id, seq))

    async def count_entries(self, session_id: str, op: str | None = None) -> int:
        query = select(func.count()).select_from(LogEntryRow).where(LogEntryRow.session_id == session_id)
        if op:
            query = query.where(LogEntryRow.op == op)
        return int(await self.db.scalar(query) or 0)

    async def count_screen_exits(self, session_id: str) -> int:
        """Events that record leaving the exam screen; not the invigilator's notices (paused, announcement...)."""
        rows = await self.db.scalars(
            select(LogEntryRow.entry).where(LogEntryRow.session_id == session_id, LogEntryRow.op == "event")
        )
        return sum(1 for entry in rows if (entry.get("detail") or "") in SCREEN_EXITS)

    async def add_audio(self, session_id: str, audio_hash: str, file: str, size: int) -> None:
        if not await self.db.get(AudioClipRow, (session_id, audio_hash)):
            self.db.add(
                AudioClipRow(session_id=session_id, audio_hash=audio_hash, file=file, bytes=size, created_at=now_iso())
            )
            await self.db.commit()

    async def audio_clip(self, session_id: str, audio_hash: str) -> AudioClipRow | None:
        return await self.db.get(AudioClipRow, (session_id, audio_hash))

    async def audio_file(self, session_id: str, audio_hash: str) -> str | None:
        row = await self.db.get(AudioClipRow, (session_id, audio_hash))
        return row.file if row and not row.deleted_at else None

    async def audio_list(self, session_id: str) -> list[AudioClipRow]:
        return list(
            await self.db.scalars(
                select(AudioClipRow).where(AudioClipRow.session_id == session_id).order_by(AudioClipRow.created_at)
            )
        )

    # ── Attested transcripts ──────────────────────────────

    async def add_transcript(
        self,
        session_id: str,
        *,
        kind: str,
        audio_hash: str | None,
        text_enc: bytes,
        source_transcript_id: str | None = None,
        seconds: float | None = None,
        voice_similarity: float | None = None,
        spoof_score: float | None = None,
        provider: str | None = None,
        second_voice_seconds: float | None = None,
    ) -> TranscriptRow:
        row = TranscriptRow(
            id=new_id(),
            session_id=session_id,
            kind=kind,
            audio_hash=audio_hash,
            text_enc=text_enc,
            source_transcript_id=source_transcript_id,
            created_at=now_iso(),
            seconds=seconds,
            voice_similarity=voice_similarity,
            spoof_score=spoof_score,
            provider=provider,
            second_voice_seconds=second_voice_seconds,
        )
        self.db.add(row)
        await self.db.commit()
        return row

    async def transcript(self, session_id: str, transcript_id: str) -> TranscriptRow | None:
        row = await self.db.get(TranscriptRow, transcript_id)
        return row if row and row.session_id == session_id else None

    async def set_second_opinion(self, transcript_id: str, text_enc: bytes) -> None:
        row = await self.db.get(TranscriptRow, transcript_id)
        if row:
            row.second_text_enc = text_enc
            await self.db.commit()

    async def transcripts(self, session_id: str) -> list[TranscriptRow]:
        return list(
            await self.db.scalars(
                select(TranscriptRow).where(TranscriptRow.session_id == session_id).order_by(TranscriptRow.created_at)
            )
        )

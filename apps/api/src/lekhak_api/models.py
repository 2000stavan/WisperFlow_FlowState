"""SQLAlchemy ORM models. Times are ISO 8601 strings (UTC, milliseconds, Z), as the API sends them."""

from typing import Any

from sqlalchemy import JSON, Boolean, Float, ForeignKey, Integer, LargeBinary, String, Text, UniqueConstraint
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class TeacherRow(Base):
    __tablename__ = "teachers"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    email: Mapped[str] = mapped_column(String(320), unique=True)
    school: Mapped[str | None] = mapped_column(String(200))
    password_hash: Mapped[str] = mapped_column(String(300))
    created_at: Mapped[str] = mapped_column(String(32))


class AuthTokenRow(Base):
    __tablename__ = "auth_tokens"
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    kind: Mapped[str] = mapped_column(String(16))  # teacher | candidate
    subject_id: Mapped[str] = mapped_column(String(36), index=True)
    created_at: Mapped[str] = mapped_column(String(32))
    expires_at: Mapped[str] = mapped_column(String(32))


class StudentRow(Base):
    __tablename__ = "students"
    __table_args__ = (UniqueConstraint("teacher_id", "roll_number_key"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    teacher_id: Mapped[str] = mapped_column(ForeignKey("teachers.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    roll_number: Mapped[str] = mapped_column(String(40))
    #: Lower-cased roll number, so "12A" and "12a" are the same student.
    roll_number_key: Mapped[str] = mapped_column(String(40))
    language: Mapped[str] = mapped_column(String(8))
    needs: Mapped[str] = mapped_column(String(300), default="")
    keyterms: Mapped[list[str]] = mapped_column(JSON, default=list)
    created_at: Mapped[str] = mapped_column(String(32))
    # ── Voice checks (Phase 3) ──
    #: 'accepted' or 'declined' on the consent screen; None until the student has answered.
    voice_consent: Mapped[str | None] = mapped_column(String(16))
    voice_consent_at: Mapped[str | None] = mapped_column(String(32))
    #: Which wording of the consent screen the student answered.
    voice_consent_version: Mapped[str | None] = mapped_column(String(32))
    #: The ECAPA voiceprint (192 floats), AES-256-GCM encrypted. Never the enrolment audio itself.
    voiceprint_enc: Mapped[bytes | None] = mapped_column(LargeBinary)
    voiceprint_at: Mapped[str | None] = mapped_column(String(32))
    voiceprint_seconds: Mapped[float | None] = mapped_column(Float)
    voiceprint_spoof: Mapped[float | None] = mapped_column(Float)
    # ── Speech settings (Phase 4): how the exam speaks to this student ──
    #: Sarvam TTS pace, 0.5 to 2.0. None: normal speed.
    tts_pace: Mapped[float | None] = mapped_column(Float)
    #: A bulbul:v3 voice; None: the server's default.
    tts_speaker: Mapped[str | None] = mapped_column(String(32))
    #: brief / normal / detailed; None: normal.
    verbosity: Mapped[str | None] = mapped_column(String(16))
    #: Under 18, and the parent's or guardian's consent record (audit C7): GuardianConsent as JSON.
    minor: Mapped[bool | None] = mapped_column(Boolean)
    guardian_consent: Mapped[dict[str, Any] | None] = mapped_column(JSON)
    #: Joining PIN, hashed like a password (audit B1). None: the roll number and code are enough.
    pin_hash: Mapped[str | None] = mapped_column(String(300))
    #: This student's data key (encrypts the voiceprint), wrapped by the master key (TASKS 8.2).
    data_key: Mapped[bytes | None] = mapped_column(LargeBinary)


class PaperRow(Base):
    __tablename__ = "papers"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    teacher_id: Mapped[str] = mapped_column(ForeignKey("teachers.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(200))
    subject: Mapped[str] = mapped_column(String(120), default="")
    questions: Mapped[list[dict[str, Any]]] = mapped_column(JSON)
    created_at: Mapped[str] = mapped_column(String(32))
    updated_at: Mapped[str] = mapped_column(String(32))


class LessonRow(Base):
    """A lesson a teacher shares for students to listen to and ask about (lesson mode). Not personal data."""

    __tablename__ = "lessons"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    teacher_id: Mapped[str] = mapped_column(ForeignKey("teachers.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(200))
    subject: Mapped[str] = mapped_column(String(120), default="")
    language: Mapped[str] = mapped_column(String(8))
    text: Mapped[str] = mapped_column(Text)
    #: The code students type to open it; None while it isn't shared.
    share_code: Mapped[str | None] = mapped_column(String(12), unique=True, index=True)
    created_at: Mapped[str] = mapped_column(String(32))
    updated_at: Mapped[str] = mapped_column(String(32))


class LessonQuestionRow(Base):
    """A question asked about a lesson. Anonymous: no student, device or address is stored."""

    __tablename__ = "lesson_questions"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    lesson_id: Mapped[str] = mapped_column(ForeignKey("lessons.id", ondelete="CASCADE"), index=True)
    section: Mapped[int] = mapped_column(Integer)
    question: Mapped[str] = mapped_column(Text)
    covered: Mapped[bool] = mapped_column(Boolean)
    created_at: Mapped[str] = mapped_column(String(32))


class LessonQuizRow(Base):
    """One quiz answer in lesson mode, kept so the teacher sees which sections the class finds hard. Anonymous:
    no student, device, address or the answer itself; only the section and how it went."""

    __tablename__ = "lesson_quiz_answers"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    lesson_id: Mapped[str] = mapped_column(ForeignKey("lessons.id", ondelete="CASCADE"), index=True)
    section: Mapped[int] = mapped_column(Integer)
    verdict: Mapped[str] = mapped_column(String(8))
    created_at: Mapped[str] = mapped_column(String(32))


class PaperImportRow(Base):
    __tablename__ = "paper_imports"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    teacher_id: Mapped[str] = mapped_column(ForeignKey("teachers.id", ondelete="CASCADE"), index=True)
    file_name: Mapped[str] = mapped_column(String(200))
    status: Mapped[str] = mapped_column(String(16))
    error: Mapped[str | None] = mapped_column(Text)
    draft: Mapped[dict[str, Any] | None] = mapped_column(JSON)
    created_at: Mapped[str] = mapped_column(String(32))


class RulesProfileRow(Base):
    __tablename__ = "rule_profiles"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    teacher_id: Mapped[str] = mapped_column(ForeignKey("teachers.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    rules: Mapped[dict[str, Any]] = mapped_column(JSON)
    created_at: Mapped[str] = mapped_column(String(32))


class ExamRow(Base):
    __tablename__ = "exams"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    teacher_id: Mapped[str] = mapped_column(ForeignKey("teachers.id", ondelete="CASCADE"), index=True)
    paper_id: Mapped[str] = mapped_column(String(36))
    title: Mapped[str] = mapped_column(String(200))
    join_code: Mapped[str] = mapped_column(String(12), unique=True)
    status: Mapped[str] = mapped_column(String(8))
    rules: Mapped[dict[str, Any]] = mapped_column(JSON)
    #: A frozen copy of the paper, so later edits to the paper don't change a running exam.
    paper_snapshot: Mapped[dict[str, Any]] = mapped_column(JSON)
    created_at: Mapped[str] = mapped_column(String(32))
    #: The teacher's marking scheme per question number, for the AI marking assistant (TASKS 7.6).
    rubric: Mapped[dict[str, Any] | None] = mapped_column(JSON)
    #: Delete the candidates' audio this many days after the exam is closed (TASKS 8.1). None: keep it.
    audio_retention_days: Mapped[int | None] = mapped_column(Integer)
    #: When the teacher closed the exam (results time); the retention period counts from here.
    closed_at: Mapped[str | None] = mapped_column(String(32))


class ExamSessionRow(Base):
    __tablename__ = "exam_sessions"
    __table_args__ = (UniqueConstraint("exam_id", "student_id"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    exam_id: Mapped[str] = mapped_column(ForeignKey("exams.id", ondelete="CASCADE"), index=True)
    student_id: Mapped[str] = mapped_column(ForeignKey("students.id", ondelete="CASCADE"), index=True)
    started_at: Mapped[str] = mapped_column(String(32))
    deadline: Mapped[str] = mapped_column(String(32))
    submitted_at: Mapped[str | None] = mapped_column(String(32))
    #: The latest answer document, AES-256-GCM encrypted.
    snapshot_enc: Mapped[bytes | None] = mapped_column(LargeBinary)
    questions_answered: Mapped[int] = mapped_column(Integer, default=0)
    words: Mapped[int] = mapped_column(Integer, default=0)
    last_activity_at: Mapped[str | None] = mapped_column(String(32))
    verify: Mapped[dict[str, Any] | None] = mapped_column(JSON)
    #: The signed submission (SealedSubmission), made at submit (TASKS 6.2).
    sealed: Mapped[dict[str, Any] | None] = mapped_column(JSON)
    #: When the exam page last checked in (its 5-second pulse), and how many changes and recordings it
    #: still had waiting for the server then (audit B3): the invigilator sees who is offline or not syncing.
    last_seen_at: Mapped[str | None] = mapped_column(String(32))
    unsynced: Mapped[int | None] = mapped_column(Integer)
    #: When the exam time started for this candidate: Start pressed or the first change (audit B2).
    clock_started_at: Mapped[str | None] = mapped_column(String(32))
    #: After submitting (survey S10): a 1-5 rating, and a complaint or comment encrypted with the session key.
    #: Kept apart from the signed submission, which they never change.
    feedback_rating: Mapped[int | None] = mapped_column(Integer)
    feedback_enc: Mapped[bytes | None] = mapped_column(LargeBinary)
    feedback_at: Mapped[str | None] = mapped_column(String(32))
    #: When the invigilator paused this candidate; the time doesn't count until resumed (TASKS 7.1).
    paused_at: Mapped[str | None] = mapped_column(String(32))
    #: The invigilator's timer changes, in order: [{at, action, minutes}].
    timer_log: Mapped[list[dict[str, Any]] | None] = mapped_column(JSON)
    #: "candidate", or "server" when the server submitted at the deadline (TASKS 7.5).
    submitted_by: Mapped[str | None] = mapped_column(String(16))
    #: How many times this session was joined. Each join signs the previous device out, so more than one
    #: join means the exam was reopened somewhere: a crash and rejoin, or another device. The invigilator sees it.
    joins: Mapped[int] = mapped_column(Integer, default=0)
    last_joined_at: Mapped[str | None] = mapped_column(String(32))
    #: Marks the teacher accepted: {number: {marks, outOf, reason, suggested}} (TASKS 7.6).
    marks: Mapped[dict[str, Any] | None] = mapped_column(JSON)
    #: This session's data key, wrapped by the master key (TASKS 8.2). It encrypts the saved answer,
    #: transcripts and audio; the master key only wraps data keys.
    data_key: Mapped[bytes | None] = mapped_column(LargeBinary)


class AnnouncementRow(Base):
    """An invigilator's announcement, spoken to every candidate in the exam (TASKS 7.2)."""

    __tablename__ = "announcements"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    exam_id: Mapped[str] = mapped_column(ForeignKey("exams.id", ondelete="CASCADE"), index=True)
    text: Mapped[str] = mapped_column(Text)
    created_at: Mapped[str] = mapped_column(String(32))


class LogEntryRow(Base):
    """The witness: an append-only copy of every session's log, timestamped by the server on arrival."""

    __tablename__ = "log_entries"
    session_id: Mapped[str] = mapped_column(ForeignKey("exam_sessions.id", ondelete="CASCADE"), primary_key=True)
    seq: Mapped[int] = mapped_column(Integer, primary_key=True)
    entry: Mapped[dict[str, Any]] = mapped_column(JSON)
    entry_hash: Mapped[str] = mapped_column(String(64))
    op: Mapped[str] = mapped_column(String(16))
    received_at: Mapped[str] = mapped_column(String(32))


class BoxImportRow(Base):
    """Audit B8: results imported from an offline exam box, every seal checked on import. Encrypted at rest."""

    __tablename__ = "box_imports"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    teacher_id: Mapped[str] = mapped_column(ForeignKey("teachers.id", ondelete="CASCADE"), index=True)
    key_id: Mapped[str] = mapped_column(String(64))
    exam_title: Mapped[str] = mapped_column(String(200))
    imported_at: Mapped[str] = mapped_column(String(32))
    exported_at: Mapped[str] = mapped_column(String(32))
    results: Mapped[int] = mapped_column(Integer)
    #: The bundle (paper and answers), encrypted with this row's data key.
    bundle_enc: Mapped[bytes] = mapped_column(LargeBinary)
    data_key: Mapped[bytes | None] = mapped_column(LargeBinary)


class AudioClipRow(Base):
    __tablename__ = "audio_clips"
    session_id: Mapped[str] = mapped_column(ForeignKey("exam_sessions.id", ondelete="CASCADE"), primary_key=True)
    audio_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    file: Mapped[str] = mapped_column(String(500))
    bytes: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[str] = mapped_column(String(32))
    #: When the file was deleted under the exam's retention setting (TASKS 8.1); the row stays as a record.
    deleted_at: Mapped[str | None] = mapped_column(String(32))


class DeletionRow(Base):
    """Every deletion of student data, for the teacher to see (TASKS 8.1, 8.6). No answer content."""

    __tablename__ = "deletion_log"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    teacher_id: Mapped[str] = mapped_column(ForeignKey("teachers.id", ondelete="CASCADE"), index=True)
    exam_id: Mapped[str | None] = mapped_column(String(36))
    exam_title: Mapped[str | None] = mapped_column(String(200))
    session_id: Mapped[str | None] = mapped_column(String(36))
    #: "Name (roll)" of the student concerned, if any.
    student: Mapped[str | None] = mapped_column(String(200))
    #: audio | student | exam
    what: Mapped[str] = mapped_column(String(32))
    #: retention | request
    reason: Mapped[str] = mapped_column(String(32))
    items: Mapped[int] = mapped_column(Integer)
    bytes: Mapped[int] = mapped_column(Integer)
    at: Mapped[str] = mapped_column(String(32))


class TranscriptRow(Base):
    """What the server itself heard (TASKS 2.1): each transcript with the audio it came from.

    kind is 'dictation' or 'command' for speech, or 'formula' for LaTeX the server produced from a
    spoken command (source_transcript_id). Verification checks every spoken sentence against these.
    """

    __tablename__ = "transcripts"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    session_id: Mapped[str] = mapped_column(ForeignKey("exam_sessions.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(16))
    audio_hash: Mapped[str | None] = mapped_column(String(64))
    #: The transcript text (or LaTeX), AES-256-GCM encrypted.
    text_enc: Mapped[bytes] = mapped_column(LargeBinary)
    source_transcript_id: Mapped[str | None] = mapped_column(String(36))
    created_at: Mapped[str] = mapped_column(String(32))
    #: Seconds of audio in the clip.
    seconds: Mapped[float | None] = mapped_column(Float)
    #: Cosine similarity to the student's voiceprint (None: not enrolled, too short, or model not ready).
    voice_similarity: Mapped[float | None] = mapped_column(Float)
    #: AASIST probability that the clip is recorded or synthetic (None: model not ready).
    spoof_score: Mapped[float | None] = mapped_column(Float)
    #: Seconds spoken by a second person in the clip (pyannote; None: model not ready or clip too short).
    second_voice_seconds: Mapped[float | None] = mapped_column(Float)
    #: The engine that heard it, e.g. "sarvam:saaras:v4", or "local:faster-whisper:small" offline (None: before Phase 5).
    provider: Mapped[str | None] = mapped_column(String(48))
    #: What the local engine heard in the same clip, encrypted: its second opinion (TASKS 5.3).
    second_text_enc: Mapped[bytes | None] = mapped_column(LargeBinary)

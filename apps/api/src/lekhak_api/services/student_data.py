"""A student's data, on request (TASKS 8.6): everything Lekhak holds about them, out as one ZIP, or deleted.

The export is what a student (or parent) can ask to see: profile, voice consent, the voiceprint numbers,
speech settings, and for every exam the saved answer, the witness log with its receipts, what the server
heard (transcripts and second opinions), the recordings, marks, verification and the signed seal.
Deletion removes all of it, including the encrypted audio files the database doesn't know how to delete,
and writes one line (no content) to the teacher's deletion log.
"""

import asyncio
import io
import json
import re
import shutil
import zipfile
from pathlib import Path

from sqlalchemy import select

from ..models import AudioClipRow, DeletionRow, ExamRow, ExamSessionRow, LogEntryRow, StudentRow, TranscriptRow
from ..security import decrypt, now_iso
from .keys import Vault
from .sessions import document_of
from .voice import voiceprint_of

README = """Lekhak: everything held about {name} (roll {roll}), exported {at}.

student.json         profile, voice-check consent, voiceprint (192 numbers, no recording), speech settings
exams/<exam>/        one folder per exam taken:
  session.json       times, who submitted, marks, verification result and the signed seal
  answer.json        the submitted (or last saved) answer
  log.json           every change as witnessed by the server, with its receipt
  transcripts.json   what the server heard in each recording (and the local engine's second opinion)
  audio/<hash>.wav   the recordings, decrypted (missing if deleted under the exam's retention setting)
"""


def _slug(text: str) -> str:
    return re.sub(r"[^A-Za-z0-9]+", "-", text).strip("-")[:40] or "exam"


def _json(value) -> str:
    return json.dumps(value, ensure_ascii=False, indent=1)


def _read(path: str) -> bytes | None:
    p = Path(path)
    return p.read_bytes() if p.is_file() else None


async def export_zip(db, vault: Vault, student: StudentRow) -> bytes:
    files: list[tuple[str, str | bytes]] = []
    voiceprint = voiceprint_of(vault.student(student), student) if student.voiceprint_enc else None
    files.append(
        (
            "student.json",
            _json(
                {
                    "name": student.name,
                    "rollNumber": student.roll_number,
                    "language": student.language,
                    "accessNeeds": student.needs,
                    "voiceProfileWords": list(student.keyterms or []),
                    "createdAt": student.created_at,
                    "voiceConsent": {
                        "answer": student.voice_consent,
                        "at": student.voice_consent_at,
                        "wordingVersion": student.voice_consent_version,
                    },
                    "voiceprint": None
                    if voiceprint is None
                    else {
                        "madeAt": student.voiceprint_at,
                        "speechSeconds": student.voiceprint_seconds,
                        "spoofScore": student.voiceprint_spoof,
                        "vector": [round(float(x), 6) for x in voiceprint],
                    },
                    "speechSettings": {
                        "pace": student.tts_pace,
                        "voice": student.tts_speaker,
                        "verbosity": student.verbosity,
                    },
                }
            ),
        )
    )
    sessions = (await db.scalars(select(ExamSessionRow).where(ExamSessionRow.student_id == student.id))).all()
    for session in sessions:
        exam = await db.get(ExamRow, session.exam_id)
        folder = f"exams/{_slug(exam.title if exam else 'exam')}-{session.id[:8]}"
        key = vault.session(session)
        document = document_of(key, session)
        files.append(
            (
                f"{folder}/session.json",
                _json(
                    {
                        "exam": exam.title if exam else None,
                        "startedAt": session.started_at,
                        "deadline": session.deadline,
                        "submittedAt": session.submitted_at,
                        "submittedBy": session.submitted_by,
                        "marks": session.marks,
                        "verification": session.verify,
                        "seal": session.sealed,
                        "timerLog": session.timer_log,
                    }
                ),
            )
        )
        files.append((f"{folder}/answer.json", _json(document.wire() if document else None)))
        entries = (
            await db.scalars(select(LogEntryRow).where(LogEntryRow.session_id == session.id).order_by(LogEntryRow.seq))
        ).all()
        files.append((f"{folder}/log.json", _json([{"entry": e.entry, "receivedAt": e.received_at} for e in entries])))
        transcripts = (
            await db.scalars(
                select(TranscriptRow).where(TranscriptRow.session_id == session.id).order_by(TranscriptRow.created_at)
            )
        ).all()
        files.append(
            (
                f"{folder}/transcripts.json",
                _json(
                    [
                        {
                            "id": t.id,
                            "kind": t.kind,
                            "heard": decrypt(key, t.text_enc).decode("utf-8"),
                            "secondOpinion": decrypt(key, t.second_text_enc).decode("utf-8")
                            if t.second_text_enc
                            else None,
                            "audioHash": t.audio_hash,
                            "seconds": t.seconds,
                            "voiceSimilarity": t.voice_similarity,
                            "spoofScore": t.spoof_score,
                            "engine": t.provider,
                            "at": t.created_at,
                        }
                        for t in transcripts
                    ]
                ),
            )
        )
        clips = (
            await db.scalars(
                select(AudioClipRow).where(AudioClipRow.session_id == session.id, AudioClipRow.deleted_at.is_(None))
            )
        ).all()
        for clip in clips:
            blob = await asyncio.to_thread(_read, clip.file)
            if blob is not None:
                files.append((f"{folder}/audio/{clip.audio_hash}.wav", decrypt(key, blob)))
    files.insert(0, ("README.txt", README.format(name=student.name, roll=student.roll_number, at=now_iso())))

    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as z:
        for name, content in files:
            z.writestr(name, content)
    return buffer.getvalue()


def _remove_dirs(paths: list[Path]) -> None:
    for path in paths:
        shutil.rmtree(path, ignore_errors=True)


async def delete_student(db, data_dir: Path, teacher_id: str, student: StudentRow) -> DeletionRow:
    """Deletes the student and everything about them; returns the line written to the deletion log."""
    session_ids = list(await db.scalars(select(ExamSessionRow.id).where(ExamSessionRow.student_id == student.id)))
    clips = (
        (await db.scalars(select(AudioClipRow).where(AudioClipRow.session_id.in_(session_ids)))).all()
        if session_ids
        else []
    )
    size = sum(c.bytes for c in clips if not c.deleted_at)
    # Audio lives in data/audio/<session>/; the database can't delete files, so do it here.
    await asyncio.to_thread(_remove_dirs, [data_dir / "audio" / sid for sid in session_ids])
    entry = DeletionRow(
        teacher_id=teacher_id,
        student=f"{student.name} ({student.roll_number})",
        what="student",
        reason="request",
        items=len(session_ids),
        bytes=size,
        at=now_iso(),
    )
    db.add(entry)
    await db.delete(student)  # sessions, logs, transcripts and clips go with it (ON DELETE CASCADE)
    await db.commit()
    return entry


async def delete_exam(db, data_dir: Path, teacher_id: str, exam: ExamRow) -> DeletionRow:
    """Deletes an exam and everything written in it, audio files included; returns the deletion-log line."""
    session_ids = list(await db.scalars(select(ExamSessionRow.id).where(ExamSessionRow.exam_id == exam.id)))
    clips = (
        (await db.scalars(select(AudioClipRow).where(AudioClipRow.session_id.in_(session_ids)))).all()
        if session_ids
        else []
    )
    size = sum(c.bytes for c in clips if not c.deleted_at)
    await asyncio.to_thread(_remove_dirs, [data_dir / "audio" / sid for sid in session_ids])
    entry = DeletionRow(
        teacher_id=teacher_id,
        exam_id=exam.id,
        exam_title=exam.title,
        what="exam",
        reason="request",
        items=len(session_ids),
        bytes=size,
        at=now_iso(),
    )
    db.add(entry)
    await db.delete(exam)  # sessions, logs, transcripts and clips go with it (ON DELETE CASCADE)
    await db.commit()
    return entry

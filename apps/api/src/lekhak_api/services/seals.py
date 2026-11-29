"""The signed answer sheet (TASKS 6.2) and the public check of its QR code (TASKS 6.4)."""

from pydantic import ValidationError

from ..models import ExamRow, ExamSessionRow, LogEntryRow, StudentRow
from ..schemas import AnswerDocument, SealCheck, SealedSubmission, SubmissionSeal
from .hashing import canonical_json, sha256_hex
from .signing import PayloadError, Signer, parse_payload, unb64u, verify
from .store import Store


def seal_submission(
    signer: Signer,
    session: ExamSessionRow,
    exam: ExamRow,
    student: StudentRow,
    document: AnswerDocument,
    records: list[LogEntryRow],
) -> SealedSubmission:
    """Signs who submitted what, when: hashes and counts only, so the seal can be printed and shown to anyone."""
    assert session.submitted_at is not None
    words = [
        sum(len(s.text.split()) for p in a.paragraphs for s in p.sentences if s.kind == "text")
        for a in document.answers
    ]
    seal, signature, payload = signer.seal(
        {
            "sessionId": session.id,
            "exam": exam.title,
            "rollNumber": student.roll_number,
            "submittedAt": session.submitted_at,
            "documentHash": sha256_hex(canonical_json(document.wire())),
            "chainHead": records[-1].entry_hash if records else "0" * 64,
            "entries": len(records),
            "words": words,
        }
    )
    return SealedSubmission(seal=SubmissionSeal.model_validate(seal), signature=signature, payload=payload)


async def check_seal(signer: Signer, store: Store, payload: str) -> SealCheck:
    """Is this QR code's seal signed by this server, and does it match the server's own record?

    The answer repeats only what the QR code itself says; it never shows answer text.
    """
    try:
        raw, message, signature = parse_payload(payload)
        seal = SubmissionSeal.model_validate(raw)
    except (PayloadError, ValidationError):
        return SealCheck(valid=False, reason="This isn't a Lekhak answer-sheet code.", seal=None, on_record="unknown")
    public = signer.public_raw_for(seal.key_id)  # the current key, or one retired by a rotation (audit B7)
    if public is None:
        return SealCheck(
            valid=False, reason="Signed with a key this server doesn't use.", seal=seal, on_record="unknown"
        )
    try:
        good = len(unb64u(signature)) == 64 and verify(public, message, signature)
    except ValueError:
        good = False
    if not good:
        return SealCheck(
            valid=False, reason="The signature doesn't match: the code was changed.", seal=seal, on_record="unknown"
        )
    session = await store.session(seal.session_id)
    if not session or not session.sealed:
        on_record = "unknown"
    else:
        on_record = "match" if session.sealed.get("signature") == signature else "mismatch"
    return SealCheck(valid=True, reason=None, seal=seal, on_record=on_record)

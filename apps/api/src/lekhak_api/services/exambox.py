"""The offline exam box (audit B8): a hall server's signed results, carried to the school's server.

In a hall without internet, a laptop runs Lekhak as the "exam box". After the exam its teacher downloads a
bundle: the paper, and for every submitted answer the document and its signed seal (the QR code payload, made
by the box's Ed25519 key). On the school's server a teacher imports the bundle and types the box's key ID, read
off the box's screen: that is the trust anchor. The school server then checks every seal with the box's public
key, and that the answer in the bundle is exactly the one sealed (its hash). One bad sheet rejects the bundle.

The import is a read-only record: the school server can't re-run the box's witness log (that stays on the box,
in its own export); what it can prove is that every answer is the one the box signed at submission.
"""

from pydantic import ValidationError

from ..schemas import ExamBoxBundle, SubmissionSeal
from .hashing import canonical_json, sha256_hex
from .signing import PayloadError, key_id_of, parse_payload, unb64u, verify

FORMAT = "lekhak-exam-box/1"


def normalise_key_id(text: str) -> str:
    return "".join(text.split()).strip().lower()


def check_bundle(bundle: ExamBoxBundle, expected_key_id: str) -> list[str]:
    """Problems with a bundle, in plain words; empty when every sheet checks out."""
    problems: list[str] = []
    try:
        public = unb64u(bundle.public_key)
    except ValueError:
        return ["The exam box's public key is damaged."]
    if len(public) != 32:
        return ["The exam box's public key is damaged."]
    box_id = key_id_of(public)
    if normalise_key_id(bundle.key_id) != normalise_key_id(box_id):
        return ["The bundle's key ID doesn't match its public key: the file was changed."]
    if normalise_key_id(expected_key_id) != normalise_key_id(box_id):
        return [
            f"The key ID you typed doesn't match this bundle (it was signed by {box_id}). Check it on the exam box's screen."
        ]
    if not bundle.results:
        return ["The bundle has no submitted answers."]
    for r in bundle.results:
        who = f"Roll {r.roll_number}"
        try:
            raw, message, signature = parse_payload(r.payload)
            seal = SubmissionSeal.model_validate(raw)
        except (PayloadError, ValidationError):
            problems.append(f"{who}: the signed seal is unreadable.")
            continue
        try:
            good = len(unb64u(signature)) == 64 and verify(public, message, signature)
        except ValueError:
            good = False
        if not good or normalise_key_id(seal.key_id) != normalise_key_id(box_id):
            problems.append(f"{who}: the signature doesn't match the exam box's key.")
        elif seal.roll_number != r.roll_number or seal.exam != bundle.exam_title:
            problems.append(f"{who}: the seal is for a different student or exam.")
        elif seal.document_hash != sha256_hex(canonical_json(r.document.wire())):
            problems.append(f"{who}: the answer in the bundle is not the one the exam box signed.")
    return problems

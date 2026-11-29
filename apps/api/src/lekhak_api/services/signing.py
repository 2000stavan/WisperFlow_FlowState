"""Ed25519 signatures on witness receipts and submissions (TASKS 6.1, 6.2), checkable offline and on paper.

What is signed is always the canonical JSON (services/hashing.canonical_json, the same bytes the
browser makes) of a small object with a "type", a version and the signing key's id:

  receipt     {"type": "lekhak.receipt", "v": 1, "keyId", "sessionId", "seq", "entryHash", "receivedAt"}
  submission  {"type": "lekhak.submission", "v": 1, "keyId", "sessionId", "exam", "rollNumber",
               "submittedAt", "documentHash", "chainHead", "entries", "words"}

The "type" stops a signature for one kind of object being passed off as another. A submission seal
holds no answer text: only hashes, counts and who/when, so it can be printed on the answer sheet as
a QR code and checked by anyone with the server's public key.

Printed form (the QR code): base64url(canonical JSON of the seal) + "." + base64url(signature).
"""

import base64
import hashlib
import json
from pathlib import Path

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey

from ..config import write_private
from .hashing import canonical_json

RECEIPT = "lekhak.receipt"
SUBMISSION = "lekhak.submission"
VERSION = 1


def b64u(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def unb64u(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def key_id_of(public_raw: bytes) -> str:
    """First 16 hex characters of the SHA-256 of the raw public key: names the key in every signature."""
    return hashlib.sha256(public_raw).hexdigest()[:16]


class Signer:
    def __init__(self, private: Ed25519PrivateKey, retired: dict[str, bytes] | None = None):
        self._private = private
        self.public_raw = private.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
        self.key_id = key_id_of(self.public_raw)
        #: Public keys of earlier signing keys (key id → raw key), so sheets printed before a rotation still
        #: verify (audit B7). Only the public half is kept: nothing can be signed with a retired key.
        self.retired: dict[str, bytes] = retired or {}

    def public_raw_for(self, key_id: str) -> bytes | None:
        return self.public_raw if key_id == self.key_id else self.retired.get(key_id)

    @classmethod
    def from_seed(cls, seed: bytes) -> "Signer":
        return cls(Ed25519PrivateKey.from_private_bytes(seed))

    @classmethod
    def load_or_create(cls, path: Path) -> "Signer":
        """The key is made once, on first start, and kept private to the server's user (like secret.key)."""
        if not path.exists():
            seed = Ed25519PrivateKey.generate().private_bytes(
                serialization.Encoding.Raw, serialization.PrivateFormat.Raw, serialization.NoEncryption()
            )
            write_private(path, seed.hex())
        signer = cls.from_seed(bytes.fromhex(path.read_text().strip()))
        signer.retired = load_retired(path.parent / RETIRED_DIR)
        return signer

    @property
    def public_key(self) -> str:
        return b64u(self.public_raw)

    def sign(self, message: bytes) -> str:
        return b64u(self._private.sign(message))

    # ── What gets signed ──────────────────────────────────

    def receipt_signature(self, session_id: str, seq: int, entry_hash: str, received_at: str) -> str:
        return self.sign(receipt_message(self.key_id, session_id, seq, entry_hash, received_at))

    def seal(self, fields: dict) -> tuple[dict, str, str]:
        """(seal, signature, printed payload) for a submission."""
        seal = {"type": SUBMISSION, "v": VERSION, "keyId": self.key_id, **fields}
        message = canonical_json(seal).encode("utf-8")
        signature = self.sign(message)
        return seal, signature, f"{b64u(message)}.{signature}"


RETIRED_DIR = "retired-signing"


def load_retired(folder: Path) -> dict[str, bytes]:
    """data/retired-signing/<key id>.pub: base64url raw public keys of earlier signing keys."""
    keys: dict[str, bytes] = {}
    if folder.is_dir():
        for path in sorted(folder.glob("*.pub")):
            try:
                raw = unb64u(path.read_text().strip())
            except ValueError:
                continue
            if len(raw) == 32:
                keys[key_id_of(raw)] = raw
    return keys


def rotate_signing_key(path: Path) -> tuple[str, str]:
    """Keeps the current key's public half in data/retired-signing/, then makes a new signing key.
    Returns (old key id, new key id). Restart the API afterwards."""
    old = Signer.load_or_create(path)
    folder = path.parent / RETIRED_DIR
    folder.mkdir(parents=True, exist_ok=True)
    (folder / f"{old.key_id}.pub").write_text(old.public_key)
    seed = Ed25519PrivateKey.generate().private_bytes(
        serialization.Encoding.Raw, serialization.PrivateFormat.Raw, serialization.NoEncryption()
    )
    write_private(path, seed.hex())
    return old.key_id, Signer.load_or_create(path).key_id


def receipt_message(key_id: str, session_id: str, seq: int, entry_hash: str, received_at: str) -> bytes:
    return canonical_json(
        {
            "type": RECEIPT,
            "v": VERSION,
            "keyId": key_id,
            "sessionId": session_id,
            "seq": seq,
            "entryHash": entry_hash,
            "receivedAt": received_at,
        }
    ).encode("utf-8")


def verify(public_raw: bytes, message: bytes, signature: str) -> bool:
    try:
        Ed25519PublicKey.from_public_bytes(public_raw).verify(unb64u(signature), message)
        return True
    except (InvalidSignature, ValueError):
        return False


class PayloadError(ValueError):
    pass


def parse_payload(payload: str) -> tuple[dict, bytes, str]:
    """(seal, signed bytes, signature) from a printed payload, or a URL ending in #payload."""
    text = payload.strip()
    if "#" in text:
        text = text.rsplit("#", 1)[1]
    try:
        body, signature = text.split(".")
        message = unb64u(body)
        seal = json.loads(message.decode("utf-8"))
    except (ValueError, UnicodeDecodeError) as err:
        raise PayloadError("This isn't a Lekhak answer-sheet code.") from err
    if not isinstance(seal, dict) or seal.get("type") != SUBMISSION:
        raise PayloadError("This isn't a Lekhak answer-sheet code.")
    return seal, message, signature

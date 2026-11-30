"""Envelope encryption (TASKS 8.2): a data key per exam session and per student, wrapped by the master key.

- The **master key** (APP_SECRET, or data/secret.key) never encrypts answers or audio directly any more.
  It only wraps the small data keys stored next to each session (`exam_sessions.data_key`) and student
  (`students.data_key`, for the voiceprint).
- **Data keys** encrypt everything belonging to that session: the saved answer, transcripts, second
  opinions and audio files. Deleting a session's data key makes every copy of its data unreadable,
  including backups.
- **Rotating the master key** re-wraps the data keys (a few bytes each), not the data itself.

Formats:
- wrapped data key: b"LKW1" | key id (8 bytes, ASCII hex) | nonce (12) | AES-GCM(master, data key, aad=scope)
- data encrypted with a data key: b"LKD2" | nonce (12) | AES-GCM(data key, plaintext)
- legacy (before Phase 8): nonce (12) | AES-GCM(master, plaintext). Still readable with the master key, or a
  retired one, until `python -m lekhak_api.keys rewrap` re-encrypts it under a data key.
"""

import hashlib
import os
from collections.abc import Iterable
from dataclasses import dataclass, field
from pathlib import Path

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

WRAP_MAGIC = b"LKW1"
DATA_MAGIC = b"LKD2"


def key_id(key: bytes) -> str:
    """8 hex characters naming a master key (a hash, so the key itself never appears)."""
    return hashlib.sha256(b"lekhak-master-key-id|" + key).hexdigest()[:8]


@dataclass
class Keyring:
    """The current master key, plus older ones kept only to read what they wrapped or encrypted."""

    current: bytes
    retired: list[bytes] = field(default_factory=list)

    @property
    def current_id(self) -> str:
        return key_id(self.current)

    def all_keys(self) -> list[bytes]:
        seen: set[bytes] = set()
        return [k for k in [self.current, *self.retired] if not (k in seen or seen.add(k))]

    def by_id(self, kid: str) -> bytes | None:
        return next((k for k in self.all_keys() if key_id(k) == kid), None)

    def wrap(self, data_key: bytes, scope: str) -> bytes:
        nonce = os.urandom(12)
        sealed = AESGCM(self.current).encrypt(nonce, data_key, scope.encode("utf-8"))
        return WRAP_MAGIC + self.current_id.encode("ascii") + nonce + sealed

    def unwrap(self, wrapped: bytes, scope: str) -> bytes:
        if not wrapped.startswith(WRAP_MAGIC) or len(wrapped) < 4 + 8 + 12 + 16:
            raise ValueError("not a wrapped data key")
        kid = wrapped[4:12].decode("ascii")
        master = self.by_id(kid)
        if master is None:
            raise KeyError(f"the master key {kid} that wrapped this data key is not available")
        return AESGCM(master).decrypt(wrapped[12:24], wrapped[24:], scope.encode("utf-8"))

    def wrapped_by_current(self, wrapped: bytes) -> bool:
        return wrapped[4:12].decode("ascii", "replace") == self.current_id

    def decrypt_legacy(self, blob: bytes) -> bytes:
        """Data encrypted directly with a master key (before Phase 8)."""
        for key in self.all_keys():
            try:
                return AESGCM(key).decrypt(blob[:12], blob[12:], None)
            except InvalidTag:
                continue
        raise InvalidTag("no master key opens this data")


@dataclass
class DataKey:
    """The key for one session's (or one student's) data. Encrypts in the new format, reads both."""

    key: bytes
    ring: Keyring

    def encrypt(self, data: bytes) -> bytes:
        nonce = os.urandom(12)
        return DATA_MAGIC + nonce + AESGCM(self.key).encrypt(nonce, data, None)

    def decrypt(self, blob: bytes) -> bytes:
        if blob.startswith(DATA_MAGIC):
            try:
                return AESGCM(self.key).decrypt(blob[4:16], blob[16:], None)
            except InvalidTag:
                pass  # a legacy blob whose random nonce happens to start with the marker
        return self.ring.decrypt_legacy(blob)


def is_legacy(blob: bytes | None) -> bool:
    return blob is not None and not blob.startswith(DATA_MAGIC)


class Vault:
    """Hands out data keys for rows, creating (and wrapping) one the first time a row needs it."""

    def __init__(self, ring: Keyring):
        self.ring = ring

    def _key(self, row, scope: str) -> DataKey:
        if row.data_key is None:
            row.data_key = self.ring.wrap(os.urandom(32), scope)  # saved by the caller's next commit
        return DataKey(self.ring.unwrap(row.data_key, scope), self.ring)

    def session(self, row) -> DataKey:
        return self._key(row, f"session:{row.id}")

    def student(self, row) -> DataKey:
        return self._key(row, f"student:{row.id}")

    def box_import(self, row) -> DataKey:
        return self._key(row, f"box:{row.id}")

    def new_wrapped(self, scope: str) -> bytes:
        return self.ring.wrap(os.urandom(32), scope)


def load_keyring(current: bytes, previous: Iterable[str], retired_dir: Path) -> Keyring:
    """Current key, then APP_SECRET_PREVIOUS values, then data/retired-keys/*.key."""
    retired: list[bytes] = []
    for value in previous:
        value = value.strip()
        if len(value) == 64:
            try:
                retired.append(bytes.fromhex(value))
            except ValueError:
                pass
    if retired_dir.is_dir():
        for path in sorted(retired_dir.glob("*.key")):
            try:
                retired.append(bytes.fromhex(path.read_text().strip()))
            except ValueError:
                continue
    return Keyring(current, retired)


async def give_every_row_a_data_key(sessions_factory, vault: Vault) -> int:
    """At start-up: sessions and students made before Phase 8 get their data key now, in one place,
    so two requests can never each make a different key for the same row."""
    from sqlalchemy import select

    from ..models import ExamSessionRow, StudentRow

    made = 0
    async with sessions_factory() as db:
        for model, scope in ((ExamSessionRow, "session"), (StudentRow, "student")):
            for row in (await db.scalars(select(model).where(model.data_key.is_(None)))).all():
                row.data_key = vault.new_wrapped(f"{scope}:{row.id}")
                made += 1
        await db.commit()
    return made

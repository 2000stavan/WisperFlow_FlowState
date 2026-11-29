"""Encryption at rest, password hashing, tokens and join codes."""

import hashlib
import hmac
import json
import os
import secrets
import uuid
from datetime import UTC, datetime
from typing import Any

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from .services.keys import DataKey

_SCRYPT = {"n": 16384, "r": 8, "p": 1, "dklen": 64}


def encrypt(key: bytes | DataKey, plaintext: bytes | str) -> bytes:
    """AES-256-GCM. With a session's or student's DataKey (TASKS 8.2): b"LKD2" | nonce | ciphertext+tag.
    With raw key bytes (before Phase 8): 12-byte nonce | ciphertext+tag."""
    data = plaintext.encode("utf-8") if isinstance(plaintext, str) else plaintext
    if isinstance(key, DataKey):
        return key.encrypt(data)
    nonce = os.urandom(12)
    return nonce + AESGCM(key).encrypt(nonce, data, None)


def decrypt(key: bytes | DataKey, blob: bytes) -> bytes:
    if isinstance(key, DataKey):
        return key.decrypt(blob)
    return AESGCM(key).decrypt(blob[:12], blob[12:], None)


def encrypt_json(key: bytes | DataKey, value: Any) -> bytes:
    return encrypt(key, json.dumps(value, ensure_ascii=False, separators=(",", ":")))


def decrypt_json(key: bytes | DataKey, blob: bytes) -> Any:
    return json.loads(decrypt(key, blob))


def hash_password(password: str) -> str:
    salt = os.urandom(16)
    key = hashlib.scrypt(password.encode("utf-8"), salt=salt, **_SCRYPT)
    return f"scrypt${salt.hex()}${key.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        scheme, salt_hex, hash_hex = stored.split("$")
    except ValueError:
        return False
    if scheme != "scrypt":
        return False
    actual = hashlib.scrypt(password.encode("utf-8"), salt=bytes.fromhex(salt_hex), **_SCRYPT)
    return hmac.compare_digest(actual, bytes.fromhex(hash_hex))


def new_token() -> str:
    return secrets.token_urlsafe(32)


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def new_id() -> str:
    return str(uuid.uuid4())


_JOIN_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"  # no 0/O, 1/I/L


def new_join_code(length: int = 6) -> str:
    return "".join(secrets.choice(_JOIN_ALPHABET) for _ in range(length))


def now_iso() -> str:
    """ISO 8601 with milliseconds and Z, like JavaScript's toISOString()."""
    return datetime.now(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def parse_iso(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00"))

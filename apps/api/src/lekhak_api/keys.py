"""Master key commands (TASKS 8.2). Stop the API first.

    python -m lekhak_api.keys status   # which master key is current, what each key still protects
    python -m lekhak_api.keys rotate   # new master key; the old one moves to data/retired-keys/; then rewrap
    python -m lekhak_api.keys rewrap   # re-wrap every data key with the current master key, and move data
    python -m lekhak_api.keys rotate-signing   # new answer-sheet signing key; old sheets still verify (B7)
                                       # from before Phase 8 under its session's (or student's) data key

Rotation re-wraps the data keys (32 bytes each), not the answers and audio they protect. Data saved before
Phase 8 is encrypted directly with the master key, so `rewrap` re-encrypts that once. After `status` shows
that nothing depends on a retired key any more, its file in data/retired-keys/ can be deleted (keep a backup).

With APP_SECRET set in the environment, rotate by hand: put a new 64-hex value in APP_SECRET, the old one
in APP_SECRET_PREVIOUS, then run `rewrap`.
"""

import asyncio
import os
import secrets
import sys
from collections import Counter
from pathlib import Path

from sqlalchemy import select

from .config import Settings, get_settings, write_private
from .db import create_engine, session_factory, upgrade_database
from .models import AudioClipRow, ExamSessionRow, StudentRow, TranscriptRow
from .services.keys import Vault, is_legacy, key_id
from .services.signing import rotate_signing_key


def _rewrite_file(path: str, transform) -> bool:
    p = Path(path)
    if not p.is_file():
        return False
    blob = p.read_bytes()
    if not is_legacy(blob):
        return False
    tmp = p.with_suffix(p.suffix + ".tmp")
    tmp.write_bytes(transform(blob))
    os.replace(tmp, p)
    return True


async def rewrap(settings: Settings) -> Counter:
    """Every row gets a data key; legacy data moves under it; every data key is wrapped by the current master."""
    await asyncio.to_thread(upgrade_database, settings.resolved_database_url)
    engine = create_engine(settings.resolved_database_url)
    ring = settings.keyring()
    vault = Vault(ring)
    done: Counter = Counter()
    try:
        async with session_factory(engine)() as db:
            sessions = list(await db.scalars(select(ExamSessionRow)))
            students = list(await db.scalars(select(StudentRow)))
            for row, scope in [*((s, "session") for s in sessions), *((s, "student") for s in students)]:
                if row.data_key is None:
                    row.data_key = vault.new_wrapped(f"{scope}:{row.id}")
                    done["data keys made"] += 1
            await db.commit()  # the data keys exist before anything is encrypted with them

            for session in sessions:
                key = vault.session(session)
                if is_legacy(session.snapshot_enc):
                    session.snapshot_enc = key.encrypt(key.decrypt(session.snapshot_enc))
                    done["answers re-encrypted"] += 1
                for t in await db.scalars(select(TranscriptRow).where(TranscriptRow.session_id == session.id)):
                    for field in ("text_enc", "second_text_enc"):
                        blob = getattr(t, field)
                        if is_legacy(blob):
                            setattr(t, field, key.encrypt(key.decrypt(blob)))
                            done["transcripts re-encrypted"] += 1
                clips = await db.scalars(
                    select(AudioClipRow).where(AudioClipRow.session_id == session.id, AudioClipRow.deleted_at.is_(None))
                )
                for clip in clips:
                    if await asyncio.to_thread(_rewrite_file, clip.file, lambda b, k=key: k.encrypt(k.decrypt(b))):
                        done["audio files re-encrypted"] += 1
            for student in students:
                if is_legacy(student.voiceprint_enc):
                    key = vault.student(student)
                    student.voiceprint_enc = key.encrypt(key.decrypt(student.voiceprint_enc))
                    done["voiceprints re-encrypted"] += 1
            await db.commit()

            for row, scope in [*((s, "session") for s in sessions), *((s, "student") for s in students)]:
                if not ring.wrapped_by_current(row.data_key):
                    row.data_key = ring.wrap(ring.unwrap(row.data_key, f"{scope}:{row.id}"), f"{scope}:{row.id}")
                    done["data keys re-wrapped"] += 1
            await db.commit()
    finally:
        await engine.dispose()
    return done


async def status(settings: Settings) -> dict:
    await asyncio.to_thread(upgrade_database, settings.resolved_database_url)
    engine = create_engine(settings.resolved_database_url)
    ring = settings.keyring()
    try:
        async with session_factory(engine)() as db:
            wrapped_by: Counter = Counter()
            for model in (ExamSessionRow, StudentRow):
                for data_key in await db.scalars(select(model.data_key)):
                    wrapped_by[data_key[4:12].decode("ascii") if data_key else "none yet (made when first needed)"] += 1
            legacy = sum(1 for b in await db.scalars(select(ExamSessionRow.snapshot_enc)) if is_legacy(b))
            legacy += sum(1 for b in await db.scalars(select(TranscriptRow.text_enc)) if is_legacy(b))
            legacy += sum(1 for b in await db.scalars(select(StudentRow.voiceprint_enc)) if is_legacy(b))
    finally:
        await engine.dispose()
    return {
        "current": ring.current_id,
        "retired": [key_id(k) for k in ring.retired],
        "data keys by master key": dict(wrapped_by),
        "items still encrypted directly with a master key": legacy,
    }


def rotate(settings: Settings) -> str:
    """Writes a new master key; the old one is kept in data/retired-keys/ until `rewrap` has run."""
    if settings.app_secret:
        raise SystemExit(
            "APP_SECRET is set in the environment: put a new 64-hex value in APP_SECRET, the old one in "
            "APP_SECRET_PREVIOUS, restart nothing yet, and run `python -m lekhak_api.keys rewrap`."
        )
    old = settings.secret_key
    settings.retired_keys_dir.mkdir(parents=True, exist_ok=True)
    write_private(settings.retired_keys_dir / f"{key_id(old)}.key", old.hex())  # kept before anything changes
    new = secrets.token_bytes(32)
    write_private(settings.data_dir / "secret.key", new.hex())
    return key_id(new)


def main(argv: list[str]) -> None:
    command = argv[1] if len(argv) > 1 else "status"
    settings = get_settings()
    if command == "status":
        for k, v in asyncio.run(status(settings)).items():
            print(f"{k}: {v}")
    elif command == "rewrap":
        for k, v in asyncio.run(rewrap(settings)).items():
            print(f"{k}: {v}")
        print("done")
    elif command == "rotate-signing":
        old, new = rotate_signing_key(settings.data_dir / "signing.key")
        print(
            f"signing key {old} retired (its public key kept in data/retired-signing/); new key {new}. Restart the API."
        )
    elif command == "rotate":
        print(f"new master key {rotate(settings)}; old key kept in {settings.retired_keys_dir}")
        for k, v in asyncio.run(rewrap(Settings())).items():
            print(f"{k}: {v}")
        print("done: run `status`; when nothing uses the retired key, its file can be deleted (keep a backup)")
    else:
        raise SystemExit(__doc__)


if __name__ == "__main__":
    main(sys.argv)

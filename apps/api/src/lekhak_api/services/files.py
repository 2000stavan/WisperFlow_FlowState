"""File access off the event loop, so large audio files never stall other requests."""

import asyncio
from pathlib import Path


async def read_bytes(path: Path | str) -> bytes | None:
    def read() -> bytes | None:
        p = Path(path)
        return p.read_bytes() if p.is_file() else None

    return await asyncio.to_thread(read)


async def write_once(path: Path, data: bytes) -> None:
    """Write the file unless it already exists (content-addressed files never change)."""

    def write() -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        if not path.exists():
            path.write_bytes(data)

    await asyncio.to_thread(write)

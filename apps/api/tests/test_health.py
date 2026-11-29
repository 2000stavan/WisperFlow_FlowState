import os
import subprocess
from pathlib import Path

import httpx

from lekhak_api.config import Settings
from lekhak_api.main import create_app
from tests.conftest import make_client, running


async def test_health_reports_backend_and_sarvam(client: httpx.AsyncClient):
    response = await client.get("/api/health")
    assert response.status_code == 200
    body = response.json()
    assert {k: body[k] for k in ("ok", "sarvam", "backend")} == {"ok": True, "sarvam": True, "backend": "fastapi"}
    assert {name: m["status"] for name, m in body["models"].items()} == {
        "vad": "disabled",
        "voiceprint": "disabled",
        "spoof": "disabled",
        "denoise": "disabled",
        "whisper": "disabled",
        "commands": "disabled",
        "diarize": "disabled",
        "indic": "disabled",
    }


async def test_health_without_a_sarvam_key(settings: Settings):
    app = create_app(settings)
    async with running(app), make_client(app) as c:
        assert (await c.get("/api/health")).json()["sarvam"] is False


async def test_openapi_schema_is_served(client: httpx.AsyncClient):
    response = await client.get("/api/openapi.json")
    assert response.json()["info"]["title"] == "Lekhak API"


async def test_encryption_key_is_created_once(settings: Settings):
    first = settings.secret_key
    assert len(first) == 32
    assert settings.secret_key == first
    assert_private(settings.data_dir / "secret.key")


def assert_private(path: Path) -> None:
    """Mode 600 on POSIX; on Windows (no file modes) an ACL naming only the current user, nothing inherited."""
    if os.name == "nt":
        acl = subprocess.run(["icacls", str(path)], capture_output=True, text=True).stdout
        entries = [line.replace(str(path), "").strip() for line in acl.splitlines() if "(" in line]
        assert len(entries) == 1 and "(I)" not in entries[0] and "(F)" in entries[0], acl
    else:
        assert oct(path.stat().st_mode)[-3:] == "600"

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
    assert oct((settings.data_dir / "secret.key").stat().st_mode)[-3:] == "600"

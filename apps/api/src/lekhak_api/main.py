"""FastAPI application factory."""

import asyncio
import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse

from . import __version__
from .config import Settings, get_settings
from .db import create_engine, session_factory, upgrade_database
from .deps import ApiError, AppState
from .middleware import SecurityMiddleware
from .ml import default_manager
from .ml.manager import ModelManager
from .routers import auth, candidate, lessons, public, teacher
from .services.ai import Ai
from .services.keys import Vault, give_every_row_a_data_key
from .services.retention import retention_loop
from .services.sarvam import Sarvam, SarvamClient, SarvamError
from .services.signing import Signer
from .services.submission import auto_submit_loop

log = logging.getLogger("lekhak")


def create_app(
    settings: Settings | None = None, sarvam: Sarvam | None = None, ml: ModelManager | None = None
) -> FastAPI:
    settings = settings or get_settings()
    settings.ensure_dirs()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        url = settings.resolved_database_url
        await asyncio.to_thread(upgrade_database, url)
        engine = create_engine(url)
        client = sarvam or SarvamClient(
            settings.sarvam_api_key,
            llm_model=settings.sarvam_llm_model,
            tts_model=settings.sarvam_tts_model,
            tts_speaker=settings.sarvam_tts_speaker,
            dictation_mode=settings.sarvam_dictation_mode,
        )
        models = ml or default_manager(
            settings.resolved_models_dir,
            settings.enabled_models,
            whisper_model=settings.whisper_model,
            hf_token=settings.hf_token,
            whisper_threads=settings.whisper_threads,
        )
        models.start()  # loads in the background; the API is usable at once
        vault = Vault(settings.keyring())  # makes the master key at start-up, not on the first request
        app.state.lekhak = AppState(
            settings=settings,
            sessions=session_factory(engine),
            sarvam=client,
            ai=Ai(client, models),
            ml=models,
            signer=Signer.load_or_create(settings.data_dir / "signing.key"),
            vault=vault,
        )
        made = await give_every_row_a_data_key(app.state.lekhak.sessions, vault)
        if made:
            log.info("Made data keys for %d sessions and students from before Phase 8", made)
        if settings.auto_submit_seconds > 0:
            app.state.lekhak.spawn(auto_submit_loop(app.state.lekhak, settings.auto_submit_seconds))
        if settings.retention_seconds > 0:
            app.state.lekhak.spawn(retention_loop(app.state.lekhak, settings.retention_seconds))
        if not client.configured:
            log.warning("SARVAM_API_KEY is not set: speech and AI are off; typing still works.")
        try:
            yield
        finally:
            for task in list(app.state.lekhak.background):
                task.cancel()
            models.shutdown()
            if isinstance(client, SarvamClient):
                await client.aclose()
            await engine.dispose()

    app = FastAPI(
        title="Lekhak API",
        version=__version__,
        docs_url="/api/docs",
        redoc_url=None,
        openapi_url="/api/openapi.json",
        lifespan=lifespan,
    )

    # Every error reaches the browser as {"error": "..."}, which the web app shows as is.
    @app.exception_handler(ApiError)
    async def api_error(_: Request, err: ApiError) -> JSONResponse:
        return JSONResponse({"error": err.message}, status_code=err.status)

    @app.exception_handler(SarvamError)
    async def sarvam_error(_: Request, err: SarvamError) -> JSONResponse:
        return JSONResponse({"error": str(err), "code": err.code}, status_code=err.status)

    @app.exception_handler(RequestValidationError)
    async def validation_error(_: Request, err: RequestValidationError) -> JSONResponse:
        first = err.errors()[0] if err.errors() else {}
        where = ".".join(str(p) for p in first.get("loc", ()) if p not in ("body", "query", "path"))
        message = f"{where}: {first.get('msg', 'invalid')}" if where else first.get("msg", "Invalid request.")
        return JSONResponse({"error": message}, status_code=400)

    @app.exception_handler(HTTPException)
    async def http_error(_: Request, err: HTTPException) -> JSONResponse:
        return JSONResponse({"error": str(err.detail)}, status_code=err.status_code)

    @app.exception_handler(Exception)
    async def unexpected(_: Request, err: Exception) -> JSONResponse:
        log.exception("Unhandled error", exc_info=err)
        return JSONResponse({"error": "Something went wrong on the server."}, status_code=500)

    for router in (public.router, auth.router, teacher.router, candidate.router, lessons.router):
        app.include_router(router)
    app.add_middleware(SecurityMiddleware, settings=settings)  # headers and CSRF (TASKS 8.5)

    if settings.web_dist_ready:
        dist = settings.web_dist.resolve()

        # HEAD too: uptime monitors for the live link often send HEAD, which a GET-only route answers with 405.
        @app.api_route("/{path:path}", methods=["GET", "HEAD"], include_in_schema=False)
        async def web_app(path: str):
            if path.startswith("api/"):
                return JSONResponse({"error": "Not found."}, status_code=404)
            file = (dist / path).resolve()
            if path and file.is_file() and Path(dist) in file.parents:
                return FileResponse(file)
            return FileResponse(dist / "index.html")

    return app


app = create_app()

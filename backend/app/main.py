"""FastAPI application entrypoint and lifespan configuration."""

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.openapi.utils import get_openapi
from fastapi.responses import JSONResponse
from sqlalchemy.exc import ProgrammingError, SQLAlchemyError

from app.api.routes.auth import router as auth_router
from app.api.routes.health import router as health_router
from app.api.routes.videos import router as videos_router
from app.core.config import Settings, get_settings
from app.core.database import DatabaseManager
from app.core.logging import configure_logging
from app.core.security import SupabaseJWTVerifier
from app.core.tasks import BackgroundTaskRegistry
from app.services.audio_service import AudioService
from app.services.pipeline_service import PipelineService
from app.services.sarvam_service import SarvamTranscriptionService
from app.services.supabase_storage import SupabaseStorageService

logger = logging.getLogger(__name__)


def create_app(
    settings_override: Settings | None = None,
    *,
    db_override: DatabaseManager | None = None,
) -> FastAPI:
    """Application factory configured with Swagger docs, CORS, and managed worker lifecycle."""
    settings = settings_override or get_settings()
    configure_logging(settings.LOG_LEVEL)

    @asynccontextmanager
    async def lifespan(application: FastAPI):
        db = db_override or DatabaseManager(settings)
        if db_override is None and settings.DATABASE_URL:
            db.init()
        elif db_override is None:
            logger.warning(
                "DATABASE_URL is empty; database-backed endpoints will return 503 until configured."
            )

        task_registry = BackgroundTaskRegistry()
        jwt_verifier = SupabaseJWTVerifier(settings)
        storage_service = SupabaseStorageService(settings)
        audio_service = AudioService(
            ffmpeg_binary=settings.FFMPEG_BINARY,
            ffprobe_binary=settings.FFPROBE_BINARY,
        )
        sarvam_service = SarvamTranscriptionService(settings)
        pipeline_service = PipelineService(
            settings=settings,
            db=db,
            storage=storage_service,
            audio=audio_service,
            sarvam=sarvam_service,
        )

        application.state.settings = settings
        application.state.db = db
        application.state.task_registry = task_registry
        application.state.jwt_verifier = jwt_verifier
        application.state.storage_service = storage_service
        application.state.audio_service = audio_service
        application.state.sarvam_service = sarvam_service
        application.state.pipeline_service = pipeline_service

        try:
            yield
        finally:
            await task_registry.shutdown()
            if db_override is None:
                await db.close()

    application = FastAPI(
        title=settings.APP_NAME,
        version="0.1.0",
        description=(
            "FastAPI worker service for Supabase video-to-MP3 audio extraction (ffmpeg-python) "
            "and lossless 29s batched Sarvam AI speech-to-text transcription.\n\n"
            "### Testing in Swagger UI\n"
            "1. Click **Authorize** at the top right.\n"
            "2. Under **SupabaseEmailLogin**, enter your Supabase **email** (in `username`) and **password** and click **Authorize** — "
            "Swagger will automatically sign in and attach your Bearer token to every protected endpoint (or paste an existing JWT under **BearerJWT**).\n"
            "3. Trigger **POST /api/v1/videos/{video_id}/convert-to-mp3**, poll **/status**, "
            "then trigger **POST /api/v1/videos/{video_id}/speech-to-text** and fetch **/transcript**."
        ),
        docs_url="/docs",
        redoc_url="/redoc",
        openapi_url="/openapi.json",
        swagger_ui_parameters={"persistAuthorization": True},
        lifespan=lifespan,
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.CORS_ORIGINS,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @application.exception_handler(SQLAlchemyError)
    async def sqlalchemy_exception_handler(request: Request, exc: SQLAlchemyError) -> JSONResponse:
        logger.exception("Database error on %s %s", request.method, request.url.path)
        orig_msg = str(getattr(exc, "orig", exc))
        if isinstance(exc, ProgrammingError) or "does not exist" in orig_msg.lower():
            return JSONResponse(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                content={
                    "detail": (
                        "Database schema mismatch. Ensure migrations/001_add_audio_and_transcript.sql "
                        "has been applied on Supabase PostgreSQL."
                    )
                },
            )
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content={
                "detail": (
                    f"Database connection error: {orig_msg}. "
                    "Verify DATABASE_URL in .env and check GET /health."
                )
            },
        )

    @application.exception_handler(Exception)
    async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
        logger.exception("Unhandled server error on %s %s", request.method, request.url.path)
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content={"detail": "Internal server error."},
        )

    application.include_router(health_router)
    application.include_router(auth_router, prefix=settings.API_V1_PREFIX)
    application.include_router(videos_router, prefix=settings.API_V1_PREFIX)

    def custom_openapi():
        if application.openapi_schema:
            return application.openapi_schema
        schema = get_openapi(
            title=application.title,
            version=application.version,
            description=application.description,
            routes=application.routes,
        )
        for path_item in schema.get("paths", {}).values():
            for operation in path_item.values():
                if not isinstance(operation, dict) or "security" not in operation:
                    continue
                sec_list = operation["security"]
                if isinstance(sec_list, list) and len(sec_list) == 1:
                    combined = sec_list[0]
                    if "BearerJWT" in combined and "SupabaseEmailLogin" in combined:
                        operation["security"] = [
                            {"SupabaseEmailLogin": []},
                            {"BearerJWT": []},
                        ]
        application.openapi_schema = schema
        return schema

    application.openapi = custom_openapi

    return application


app = create_app()

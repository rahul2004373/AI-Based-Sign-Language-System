"""Health check endpoint."""

from fastapi import APIRouter, Depends

from app.api.deps import get_audio_service, get_db_manager, get_task_registry
from app.core.database import DatabaseManager
from app.core.tasks import BackgroundTaskRegistry
from app.schemas.common import HealthResponse
from app.services.audio_service import AudioService

router = APIRouter(tags=["Health"])


@router.get(
    "/health",
    response_model=HealthResponse,
    summary="Service health diagnostics",
    description="Checks PostgreSQL connectivity, FFmpeg/FFprobe availability, and active background tasks.",
)
async def health_check(
    db: DatabaseManager = Depends(get_db_manager),
    audio: AudioService = Depends(get_audio_service),
    tasks: BackgroundTaskRegistry = Depends(get_task_registry),
) -> HealthResponse:
    """Return runtime status for database, FFmpeg binaries, and worker queue."""
    if db.engine is None:
        db_status = "unconfigured"
        db_ok = False
    else:
        try:
            await db.check_health()
            db_status = "ok"
            db_ok = True
        except Exception as exc:
            db_status = f"error: {exc}"
            db_ok = False

    ffmpeg_ok, ffmpeg_status = audio.check_available()
    overall = "ok" if (db_ok and ffmpeg_ok) else "degraded"

    return HealthResponse(
        status=overall,
        database=db_status,
        ffmpeg=ffmpeg_status,
        active_background_tasks=tasks.active_count,
    )

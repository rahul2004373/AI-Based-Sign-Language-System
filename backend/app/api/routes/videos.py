"""Protected video processing routes for MP3 extraction, Sarvam STT, status, and transcripts."""

from uuid import UUID

from fastapi import APIRouter, Body, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import (
    get_app_settings,
    get_current_user,
    get_db_session,
    get_pipeline_service,
    get_task_registry,
)
from app.core.config import Settings
from app.core.tasks import BackgroundTaskRegistry
from app.models.db import UploadStageKey, UploadStageStatus, Video
from app.repositories.video_repo import VideoRepository
from app.schemas.auth import AuthenticatedUser
from app.schemas.common import ErrorResponse
from app.schemas.video import (
    ConvertToMp3Request,
    JobAcceptedResponse,
    SpeechToTextRequest,
    TranscriptChunkResponse,
    VideoListItemResponse,
    VideoStageResponse,
    VideoStatusResponse,
    VideoTranscriptResponse,
)
from app.services.pipeline_service import PipelineService

router = APIRouter(prefix="/videos", tags=["Videos"])


def _to_status_response(video: Video) -> VideoStatusResponse:
    sorted_stages = sorted(video.stages, key=lambda s: s.stage_order)
    return VideoStatusResponse(
        id=video.id,
        user_id=video.user_id,
        title=video.title,
        description=video.description,
        original_filename=video.original_filename,
        storage_bucket=video.storage_bucket,
        storage_path=video.storage_path,
        mime_type=video.mime_type,
        size_bytes=video.size_bytes,
        status=video.status,
        audio_storage_bucket=video.audio_storage_bucket,
        audio_storage_path=video.audio_storage_path,
        audio_size_bytes=video.audio_size_bytes,
        duration_seconds=video.duration_seconds,
        has_transcript=bool(video.transcript_text),
        transcript_language=video.transcript_language,
        created_at=video.created_at,
        updated_at=video.updated_at,
        stages=[VideoStageResponse.model_validate(s) for s in sorted_stages],
    )


@router.get(
    "",
    response_model=list[VideoListItemResponse],
    summary="List authenticated user's videos",
    responses={401: {"model": ErrorResponse}},
)
async def list_my_videos(
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    current_user: AuthenticatedUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> list[VideoListItemResponse]:
    """Return videos owned by the authenticated user."""
    repo = VideoRepository(session)
    videos = await repo.list_videos_for_user(current_user.id, limit=limit, offset=offset)
    return [
        VideoListItemResponse(
            id=v.id,
            title=v.title,
            original_filename=v.original_filename,
            status=v.status,
            storage_bucket=v.storage_bucket,
            storage_path=v.storage_path,
            audio_storage_bucket=v.audio_storage_bucket,
            audio_storage_path=v.audio_storage_path,
            duration_seconds=v.duration_seconds,
            has_transcript=bool(v.transcript_text),
            created_at=v.created_at,
            updated_at=v.updated_at,
        )
        for v in videos
    ]


@router.post(
    "/{video_id}/convert-to-mp3",
    response_model=JobAcceptedResponse,
    status_code=status.HTTP_202_ACCEPTED,
    summary="Queue video-to-MP3 extraction",
    description=(
        "Verifies video ownership, downloads the user's video from Supabase Storage, "
        "extracts the complete audio track as MP3 via ffmpeg-python in the background, "
        "uploads it to the dedicated audio bucket, and updates PostgreSQL progress."
    ),
    responses={
        401: {"model": ErrorResponse},
        403: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
        409: {"model": ErrorResponse},
    },
)
async def convert_to_mp3(
    video_id: UUID,
    payload: ConvertToMp3Request | None = Body(default=None),
    current_user: AuthenticatedUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_app_settings),
    pipeline: PipelineService = Depends(get_pipeline_service),
    tasks: BackgroundTaskRegistry = Depends(get_task_registry),
) -> JobAcceptedResponse:
    """Queue asynchronous MP3 extraction for the specified user video."""
    repo = VideoRepository(session)
    video = await repo.start_stage(
        video_id,
        current_user.id,
        UploadStageKey.CONVERTED_TO_MP3,
        message="Queued MP3 extraction",
    )

    target_bucket = (
        payload.target_bucket if payload and payload.target_bucket else settings.SUPABASE_AUDIO_BUCKET
    )
    audio_bitrate = (
        payload.audio_bitrate if payload and payload.audio_bitrate else settings.AUDIO_BITRATE
    )

    tasks.spawn(
        pipeline.run_convert_to_mp3(
            video_id=video.id,
            user_id=current_user.id,
            source_bucket=video.storage_bucket,
            source_path=video.storage_path,
            original_filename=video.original_filename,
            target_bucket=target_bucket,
            audio_bitrate=audio_bitrate,
        ),
        name=f"convert-to-mp3:{video.id}",
    )

    return JobAcceptedResponse(
        video_id=video.id,
        stage_key=UploadStageKey.CONVERTED_TO_MP3,
        status=UploadStageStatus.RUNNING,
        progress=5,
        message="MP3 extraction job accepted and queued for background processing.",
        status_url=f"{settings.API_V1_PREFIX}/videos/{video.id}/status",
    )


@router.post(
    "/{video_id}/speech-to-text",
    response_model=JobAcceptedResponse,
    status_code=status.HTTP_202_ACCEPTED,
    summary="Queue batched Sarvam AI speech-to-text transcription",
    description=(
        "Verifies ownership and prerequisite extracted MP3, downloads the MP3 from Supabase Storage, "
        "splits the full audio losslessly into <=29s chunks, sends batches to Sarvam AI, "
        "and stores the ordered full transcript and chunk metadata in PostgreSQL."
    ),
    responses={
        400: {"model": ErrorResponse},
        401: {"model": ErrorResponse},
        403: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
        409: {"model": ErrorResponse},
    },
)
async def speech_to_text(
    video_id: UUID,
    payload: SpeechToTextRequest | None = Body(default=None),
    current_user: AuthenticatedUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_app_settings),
    pipeline: PipelineService = Depends(get_pipeline_service),
    tasks: BackgroundTaskRegistry = Depends(get_task_registry),
) -> JobAcceptedResponse:
    """Queue asynchronous lossless chunking and Sarvam AI transcription."""
    repo = VideoRepository(session)
    video = await repo.start_stage(
        video_id,
        current_user.id,
        UploadStageKey.SPEECH_TO_TEXT,
        message="Queued Sarvam AI speech-to-text transcription",
        require_audio=True,
    )

    req = payload or SpeechToTextRequest(
        language_code=settings.SARVAM_DEFAULT_LANGUAGE,
        mode=settings.SARVAM_DEFAULT_MODE,  # type: ignore[arg-type]
        chunk_seconds=settings.SARVAM_CHUNK_SECONDS,
    )

    tasks.spawn(
        pipeline.run_speech_to_text(
            video_id=video.id,
            audio_bucket=video.audio_storage_bucket or settings.SUPABASE_AUDIO_BUCKET,
            audio_path=video.audio_storage_path or "",
            language_code=req.language_code,
            mode=req.mode,
            keyterms=req.keyterms,
            chunk_seconds=req.chunk_seconds,
        ),
        name=f"speech-to-text:{video.id}",
    )

    return JobAcceptedResponse(
        video_id=video.id,
        stage_key=UploadStageKey.SPEECH_TO_TEXT,
        status=UploadStageStatus.RUNNING,
        progress=5,
        message="Speech-to-text job accepted and queued for background processing.",
        status_url=f"{settings.API_V1_PREFIX}/videos/{video.id}/status",
    )


@router.get(
    "/{video_id}/status",
    response_model=VideoStatusResponse,
    summary="Poll video pipeline and stage progress",
    responses={
        401: {"model": ErrorResponse},
        403: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
    },
)
async def get_video_status(
    video_id: UUID,
    current_user: AuthenticatedUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> VideoStatusResponse:
    """Return current video metadata, audio output paths, and ordered pipeline stages."""
    repo = VideoRepository(session)
    video = await repo.get_video_for_user(video_id, current_user.id, with_stages=True)
    return _to_status_response(video)


@router.get(
    "/{video_id}/transcript",
    response_model=VideoTranscriptResponse,
    summary="Retrieve stored video transcript and chunk segments",
    responses={
        401: {"model": ErrorResponse},
        403: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
    },
)
async def get_video_transcript(
    video_id: UUID,
    current_user: AuthenticatedUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> VideoTranscriptResponse:
    """Return the full ordered transcript and per-chunk metadata for a video."""
    repo = VideoRepository(session)
    video = await repo.get_video_for_user(video_id, current_user.id, with_stages=True)

    stt_stage = next(
        (s for s in video.stages if s.stage_key == UploadStageKey.SPEECH_TO_TEXT),
        None,
    )
    raw_chunks = video.transcript_chunks or []
    chunks = [TranscriptChunkResponse.model_validate(item) for item in raw_chunks]

    return VideoTranscriptResponse(
        video_id=video.id,
        status=video.status,
        stage_status=stt_stage.status if stt_stage else None,
        transcript_language=video.transcript_language,
        transcript_text=video.transcript_text,
        total_chunks=len(chunks),
        chunks=chunks,
        updated_at=video.updated_at,
    )

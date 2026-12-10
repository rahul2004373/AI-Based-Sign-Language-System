"""PostgreSQL repository for Video and VideoUploadStage operations."""

from datetime import datetime, timezone
from typing import Any
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.db import (
    STAGE_DEFAULTS,
    UploadStageKey,
    UploadStageStatus,
    Video,
    VideoStatus,
    VideoUploadStage,
)

MAX_ERROR_MESSAGE_CHARS = 4000


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class VideoRepository:
    """Encapsulates transactional DB queries and pipeline stage transitions."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def list_videos_for_user(
        self, user_id: UUID, *, limit: int = 50, offset: int = 0
    ) -> list[Video]:
        """List videos belonging to a specific authenticated user."""
        stmt = (
            select(Video)
            .where(Video.user_id == user_id)
            .order_by(Video.created_at.desc())
            .offset(offset)
            .limit(limit)
        )
        result = await self._session.execute(stmt)
        return list(result.scalars().all())

    async def get_video_for_user(
        self,
        video_id: UUID,
        user_id: UUID,
        *,
        with_stages: bool = True,
        for_update: bool = False,
    ) -> Video:
        """Fetch a video and verify it belongs to the requesting user."""
        stmt = select(Video).where(Video.id == video_id)
        if with_stages:
            stmt = stmt.options(selectinload(Video.stages))
        if for_update:
            stmt = stmt.with_for_update()

        result = await self._session.execute(stmt)
        video = result.scalar_one_or_none()
        if video is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Video '{video_id}' was not found.",
            )
        if video.user_id != user_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have permission to access this video.",
            )
        return video

    async def get_video_by_id(self, video_id: UUID, *, with_stages: bool = True) -> Video | None:
        """Internal worker lookup without user check (ownership verified before dispatch)."""
        stmt = select(Video).where(Video.id == video_id)
        if with_stages:
            stmt = stmt.options(selectinload(Video.stages))
        result = await self._session.execute(stmt)
        return result.scalar_one_or_none()

    async def _get_or_create_stage(
        self, video: Video, stage_key: UploadStageKey
    ) -> VideoUploadStage:
        for stage in video.stages:
            if stage.stage_key == stage_key:
                return stage

        default_label, default_order = STAGE_DEFAULTS[stage_key]
        used_orders = {s.stage_order for s in video.stages}
        stage_order = default_order if default_order not in used_orders else (max(used_orders, default=0) + 1)

        stage = VideoUploadStage(
            video_id=video.id,
            stage_key=stage_key,
            label=default_label,
            stage_order=stage_order,
            status=UploadStageStatus.PENDING,
            progress=0,
        )
        self._session.add(stage)
        video.stages.append(stage)
        return stage

    async def start_stage(
        self,
        video_id: UUID,
        user_id: UUID,
        stage_key: UploadStageKey,
        *,
        message: str,
        require_audio: bool = False,
    ) -> Video:
        """Atomically validate ownership/prerequisites and mark a stage RUNNING."""
        video = await self.get_video_for_user(
            video_id, user_id, with_stages=True, for_update=True
        )

        if require_audio and (not video.audio_storage_path or not video.audio_storage_bucket):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Converted MP3 audio is missing for this video. Run convert-to-mp3 first.",
            )

        stage = await self._get_or_create_stage(video, stage_key)
        if stage.status == UploadStageStatus.RUNNING:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Stage '{stage_key.value}' is already running for video '{video_id}'.",
            )

        video.status = VideoStatus.PROCESSING
        stage.status = UploadStageStatus.RUNNING
        stage.progress = 5
        stage.message = message
        stage.error_message = None
        stage.started_at = _utcnow()
        stage.completed_at = None

        await self._session.commit()
        await self._session.refresh(video)
        return video

    async def update_stage_progress(
        self,
        video_id: UUID,
        stage_key: UploadStageKey,
        *,
        progress: int,
        message: str,
    ) -> None:
        """Persist intermediate stage progress (0..100) for polling clients."""
        stmt = select(VideoUploadStage).where(
            VideoUploadStage.video_id == video_id,
            VideoUploadStage.stage_key == stage_key,
        )
        result = await self._session.execute(stmt)
        stage = result.scalar_one_or_none()
        if stage is None:
            return

        stage.progress = max(0, min(100, int(progress)))
        stage.message = message
        await self._session.commit()

    async def complete_mp3_stage(
        self,
        video_id: UUID,
        *,
        audio_bucket: str,
        audio_path: str,
        audio_size_bytes: int,
        duration_seconds: float,
        message: str = "Extracted MP3 audio and uploaded to storage",
    ) -> None:
        """Record extracted MP3 metadata and mark CONVERTED_TO_MP3 completed."""
        video = await self.get_video_by_id(video_id, with_stages=True)
        if video is None:
            return

        video.audio_storage_bucket = audio_bucket
        video.audio_storage_path = audio_path
        video.audio_size_bytes = audio_size_bytes
        video.duration_seconds = duration_seconds

        stage = await self._get_or_create_stage(video, UploadStageKey.CONVERTED_TO_MP3)
        stage.status = UploadStageStatus.COMPLETED
        stage.progress = 100
        stage.message = message
        stage.error_message = None
        stage.completed_at = _utcnow()

        await self._session.commit()

    async def complete_stt_stage(
        self,
        video_id: UUID,
        *,
        transcript_text: str,
        transcript_language: str | None,
        transcript_chunks: list[dict[str, Any]],
        message: str,
    ) -> None:
        """Persist full transcript + ordered chunks and mark SPEECH_TO_TEXT completed."""
        video = await self.get_video_by_id(video_id, with_stages=True)
        if video is None:
            return

        video.transcript_text = transcript_text
        video.transcript_language = transcript_language
        video.transcript_chunks = transcript_chunks

        stt_stage = await self._get_or_create_stage(video, UploadStageKey.SPEECH_TO_TEXT)
        stt_stage.status = UploadStageStatus.COMPLETED
        stt_stage.progress = 100
        stt_stage.message = message
        stt_stage.error_message = None
        stt_stage.completed_at = _utcnow()

        # Keep overall video status PROCESSING if downstream stages (MAPPED_DICTIONARY, GENERATING_VIDEO)
        # exist and are not yet completed; otherwise mark COMPLETED.
        has_unfinished_downstream = any(
            s.stage_order > stt_stage.stage_order and s.status != UploadStageStatus.COMPLETED
            for s in video.stages
        )
        video.status = (
            VideoStatus.PROCESSING if has_unfinished_downstream else VideoStatus.COMPLETED
        )

        await self._session.commit()

    async def fail_stage(
        self,
        video_id: UUID,
        stage_key: UploadStageKey,
        error_message: str,
    ) -> None:
        """Mark stage and parent video FAILED with a concise error description."""
        video = await self.get_video_by_id(video_id, with_stages=True)
        if video is None:
            return

        truncated_error = error_message.strip()[:MAX_ERROR_MESSAGE_CHARS]
        stage = await self._get_or_create_stage(video, stage_key)
        stage.status = UploadStageStatus.FAILED
        stage.message = f"{stage.label} failed"
        stage.error_message = truncated_error
        stage.completed_at = _utcnow()

        video.status = VideoStatus.FAILED
        await self._session.commit()

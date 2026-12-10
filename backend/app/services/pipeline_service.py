"""Background pipeline orchestration for MP3 conversion and Speech-to-Text."""

import logging
import tempfile
from pathlib import Path
from uuid import UUID

from app.core.config import Settings
from app.core.database import DatabaseManager
from app.models.db import UploadStageKey
from app.repositories.video_repo import VideoRepository
from app.services.audio_service import AudioService
from app.services.sarvam_service import SarvamTranscriptionService
from app.services.supabase_storage import SupabaseStorageService

logger = logging.getLogger(__name__)


class PipelineService:
    """Executes heavy video-to-MP3 and batched speech-to-text background jobs."""

    def __init__(
        self,
        *,
        settings: Settings,
        db: DatabaseManager,
        storage: SupabaseStorageService,
        audio: AudioService,
        sarvam: SarvamTranscriptionService,
    ) -> None:
        self._settings = settings
        self._db = db
        self._storage = storage
        self._audio = audio
        self._sarvam = sarvam

    def _temp_root(self) -> str | None:
        return self._settings.TEMP_DIR or None

    async def _update_progress(
        self,
        video_id: UUID,
        stage_key: UploadStageKey,
        progress: int,
        message: str,
    ) -> None:
        async with self._db.session() as session:
            repo = VideoRepository(session)
            await repo.update_stage_progress(
                video_id, stage_key, progress=progress, message=message
            )

    async def _record_failure(
        self,
        video_id: UUID,
        stage_key: UploadStageKey,
        error: Exception,
    ) -> None:
        logger.exception("Pipeline stage %s failed for video %s", stage_key.value, video_id)
        try:
            async with self._db.session() as session:
                repo = VideoRepository(session)
                await repo.fail_stage(video_id, stage_key, str(error))
        except Exception:
            logger.exception(
                "Failed to persist error status for video %s stage %s",
                video_id,
                stage_key.value,
            )

    async def run_convert_to_mp3(
        self,
        *,
        video_id: UUID,
        user_id: UUID,
        source_bucket: str,
        source_path: str,
        original_filename: str,
        target_bucket: str,
        audio_bitrate: str,
    ) -> None:
        """Download user video from Supabase Storage, extract full MP3, and upload back."""
        stage_key = UploadStageKey.CONVERTED_TO_MP3
        try:
            with tempfile.TemporaryDirectory(
                dir=self._temp_root(), prefix=f"mp3_{video_id}_"
            ) as tmp_dir:
                work_dir = Path(tmp_dir)
                ext = Path(original_filename).suffix or Path(source_path).suffix or ".mp4"
                local_video = work_dir / f"source_video{ext}"
                local_mp3 = work_dir / "audio.mp3"
                audio_storage_path = f"{user_id}/{video_id}/audio.mp3"

                await self._update_progress(
                    video_id, stage_key, 15, "Downloading video from Supabase Storage"
                )
                await self._storage.download_to_file(source_bucket, source_path, local_video)

                await self._update_progress(
                    video_id, stage_key, 45, "Extracting full MP3 audio with FFmpeg"
                )
                mp3_info = await self._audio.extract_full_mp3(
                    local_video, local_mp3, bitrate=audio_bitrate
                )

                await self._update_progress(
                    video_id,
                    stage_key,
                    80,
                    f"Uploading extracted MP3 to bucket '{target_bucket}'",
                )
                uploaded_bytes = await self._storage.upload_from_file(
                    target_bucket,
                    audio_storage_path,
                    local_mp3,
                    content_type="audio/mpeg",
                )

                async with self._db.session() as session:
                    repo = VideoRepository(session)
                    await repo.complete_mp3_stage(
                        video_id,
                        audio_bucket=target_bucket,
                        audio_path=audio_storage_path,
                        audio_size_bytes=uploaded_bytes,
                        duration_seconds=round(mp3_info.duration_seconds, 3),
                        message=f"Extracted {mp3_info.duration_seconds:.1f}s MP3 audio successfully",
                    )
        except Exception as exc:
            await self._record_failure(video_id, stage_key, exc)

    async def run_speech_to_text(
        self,
        *,
        video_id: UUID,
        audio_bucket: str,
        audio_path: str,
        language_code: str,
        mode: str,
        keyterms: list[str] | None,
        chunk_seconds: int,
    ) -> None:
        """Download converted MP3, split into <=29s lossless chunks, transcribe via Sarvam, and save."""
        stage_key = UploadStageKey.SPEECH_TO_TEXT
        try:
            with tempfile.TemporaryDirectory(
                dir=self._temp_root(), prefix=f"stt_{video_id}_"
            ) as tmp_dir:
                work_dir = Path(tmp_dir)
                local_mp3 = work_dir / "audio.mp3"
                chunks_dir = work_dir / "chunks"

                await self._update_progress(
                    video_id, stage_key, 15, "Downloading extracted MP3 from Supabase Storage"
                )
                await self._storage.download_to_file(audio_bucket, audio_path, local_mp3)

                await self._update_progress(
                    video_id,
                    stage_key,
                    25,
                    f"Splitting audio losslessly into <= {chunk_seconds}s segments",
                )
                chunks = await self._audio.split_audio_lossless(
                    local_mp3,
                    chunks_dir,
                    segment_seconds=chunk_seconds,
                )

                async def on_chunk_done(completed: int, total: int) -> None:
                    pct = 25 + int(70 * (completed / total))
                    await self._update_progress(
                        video_id,
                        stage_key,
                        pct,
                        f"Transcribed chunk {completed}/{total} via Sarvam AI",
                    )

                result = await self._sarvam.transcribe_chunks(
                    chunks,
                    language_code=language_code,
                    mode=mode,
                    keyterms=keyterms,
                    progress_callback=on_chunk_done,
                )

                async with self._db.session() as session:
                    repo = VideoRepository(session)
                    await repo.complete_stt_stage(
                        video_id,
                        transcript_text=result.full_transcript,
                        transcript_language=result.detected_language,
                        transcript_chunks=[c.to_dict() for c in result.chunks],
                        message=f"Transcribed {len(result.chunks)} audio chunk(s) successfully",
                    )
        except Exception as exc:
            await self._record_failure(video_id, stage_key, exc)

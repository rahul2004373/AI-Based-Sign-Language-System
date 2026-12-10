"""Request and response schemas for video audio extraction and transcription."""

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.models.db import UploadStageKey, UploadStageStatus, VideoStatus


class ConvertToMp3Request(BaseModel):
    """Optional parameters for MP3 extraction."""

    audio_bitrate: str | None = Field(
        default=None,
        description="Target MP3 bitrate (e.g. '192k', '128k'). Defaults to server AUDIO_BITRATE.",
        examples=["192k"],
    )
    target_bucket: str | None = Field(
        default=None,
        description="Optional override for output Supabase Storage bucket. Defaults to SUPABASE_AUDIO_BUCKET.",
        examples=["user-audio"],
    )


class SpeechToTextRequest(BaseModel):
    """Optional parameters for batched Sarvam AI speech-to-text transcription."""

    language_code: str = Field(
        default="unknown",
        description="BCP-47 language code (e.g. 'en-IN', 'hi-IN') or 'unknown' for auto-detection.",
        examples=["unknown"],
    )
    mode: Literal["transcribe", "translate", "verbatim", "translit", "codemix"] = Field(
        default="transcribe",
        description="Sarvam Saaras transcription mode.",
    )
    keyterms: list[str] | None = Field(
        default=None,
        max_length=50,
        description="Optional bias terms (up to 50) supported by saaras:v4.",
    )
    chunk_seconds: int = Field(
        default=29,
        ge=5,
        le=29,
        description="Lossless MP3 chunk duration in seconds (max 29s to stay safely under Sarvam's 30s REST cap).",
    )


class JobAcceptedResponse(BaseModel):
    """Immediate 202 Accepted response when a processing stage is queued."""

    video_id: UUID
    stage_key: UploadStageKey
    status: UploadStageStatus
    progress: int
    message: str
    status_url: str


class VideoStageResponse(BaseModel):
    """Serialized VideoUploadStage row."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    stage_key: UploadStageKey
    label: str
    stage_order: int
    status: UploadStageStatus
    progress: int
    message: str | None = None
    error_message: str | None = None
    started_at: datetime | None = None
    completed_at: datetime | None = None
    updated_at: datetime


class VideoStatusResponse(BaseModel):
    """Detailed video pipeline status including audio metadata and stage progress."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID
    title: str
    description: str | None = None
    original_filename: str
    storage_bucket: str
    storage_path: str
    mime_type: str
    size_bytes: int
    status: VideoStatus
    audio_storage_bucket: str | None = None
    audio_storage_path: str | None = None
    audio_size_bytes: int | None = None
    duration_seconds: float | None = None
    has_transcript: bool = False
    transcript_language: str | None = None
    created_at: datetime
    updated_at: datetime
    stages: list[VideoStageResponse] = Field(default_factory=list)


class VideoListItemResponse(BaseModel):
    """Compact video summary for list endpoints."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    title: str
    original_filename: str
    status: VideoStatus
    storage_bucket: str
    storage_path: str
    audio_storage_bucket: str | None = None
    audio_storage_path: str | None = None
    duration_seconds: float | None = None
    has_transcript: bool = False
    created_at: datetime
    updated_at: datetime


class TranscriptChunkResponse(BaseModel):
    """Single ordered audio chunk transcription."""

    chunk_index: int
    start_seconds: float
    end_seconds: float
    language_code: str | None = None
    transcript: str


class VideoTranscriptResponse(BaseModel):
    """Full assembled transcript and chunk metadata stored in PostgreSQL."""

    video_id: UUID
    status: VideoStatus
    stage_status: UploadStageStatus | None = None
    transcript_language: str | None = None
    transcript_text: str | None = None
    total_chunks: int = 0
    chunks: list[TranscriptChunkResponse] = Field(default_factory=list)
    updated_at: datetime

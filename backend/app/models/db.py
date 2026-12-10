"""SQLAlchemy 2.0 models and PostgreSQL enums aligned with schema.prisma."""

import enum
import uuid
from datetime import datetime
from typing import Any

import sqlalchemy as sa
from sqlalchemy import BigInteger, DateTime, Float, ForeignKey, Index, SmallInteger, String, Text, UniqueConstraint, Uuid, func
from sqlalchemy.dialects import postgresql
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    """Shared declarative base for PostgreSQL public schema models."""


class VideoStatus(str, enum.Enum):
    UPLOADED = "UPLOADED"
    PROCESSING = "PROCESSING"
    COMPLETED = "COMPLETED"
    FAILED = "FAILED"


class UploadStageKey(str, enum.Enum):
    UPLOAD_SUCCESSFUL = "UPLOAD_SUCCESSFUL"
    CONVERTED_TO_MP3 = "CONVERTED_TO_MP3"
    SPEECH_TO_TEXT = "SPEECH_TO_TEXT"
    MAPPED_DICTIONARY = "MAPPED_DICTIONARY"
    GENERATING_VIDEO = "GENERATING_VIDEO"


class UploadStageStatus(str, enum.Enum):
    PENDING = "PENDING"
    RUNNING = "RUNNING"
    COMPLETED = "COMPLETED"
    FAILED = "FAILED"


STAGE_DEFAULTS: dict[UploadStageKey, tuple[str, int]] = {
    UploadStageKey.UPLOAD_SUCCESSFUL: ("Upload successful", 1),
    UploadStageKey.CONVERTED_TO_MP3: ("Converted to MP3", 2),
    UploadStageKey.SPEECH_TO_TEXT: ("Speech to text", 3),
    UploadStageKey.MAPPED_DICTIONARY: ("Mapped dictionary", 4),
    UploadStageKey.GENERATING_VIDEO: ("Generating video", 5),
}


def _enum_values(enum_cls: type[enum.Enum]) -> list[str]:
    return [member.value for member in enum_cls]


JSONB_TYPE = sa.JSON().with_variant(postgresql.JSONB(astext_type=Text()), "postgresql")


class User(Base):
    """Mirrors public.users (linked 1:1 to Supabase auth.users.id)."""

    __tablename__ = "users"
    __table_args__ = {"schema": "public"}

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, nullable=False)
    full_name: Mapped[str | None] = mapped_column(String(120), nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    videos: Mapped[list["Video"]] = relationship(
        back_populates="user",
        cascade="all, delete-orphan",
    )


class Video(Base):
    """Mirrors public.videos with extracted audio and speech-to-text fields."""

    __tablename__ = "videos"
    __table_args__ = (
        Index("videos_user_id_created_at_idx", "user_id", sa.desc("created_at")),
        Index("videos_status_idx", "status"),
        {"schema": "public"},
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("public.users.id", ondelete="CASCADE"),
        nullable=False,
    )

    title: Mapped[str] = mapped_column(String(180), nullable=False)
    description: Mapped[str | None] = mapped_column(String(1000), nullable=True)

    original_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    storage_path: Mapped[str] = mapped_column(Text, unique=True, nullable=False)
    storage_bucket: Mapped[str] = mapped_column(
        String(120), nullable=False, server_default="user-videos", default="user-videos"
    )
    mime_type: Mapped[str] = mapped_column(String(100), nullable=False)
    size_bytes: Mapped[int] = mapped_column(BigInteger, nullable=False)

    status: Mapped[VideoStatus] = mapped_column(
        sa.Enum(
            VideoStatus,
            name="VideoStatus",
            schema="public",
            create_type=False,
            values_callable=_enum_values,
        ),
        nullable=False,
        default=VideoStatus.UPLOADED,
        server_default=VideoStatus.UPLOADED.value,
    )

    # Extracted audio metadata
    audio_storage_bucket: Mapped[str | None] = mapped_column(String(120), nullable=True)
    audio_storage_path: Mapped[str | None] = mapped_column(Text, nullable=True)
    audio_size_bytes: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    duration_seconds: Mapped[float | None] = mapped_column(Float, nullable=True)

    # Speech-to-text output
    transcript_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    transcript_language: Mapped[str | None] = mapped_column(String(32), nullable=True)
    transcript_chunks: Mapped[list[dict[str, Any]] | None] = mapped_column(
        JSONB_TYPE, nullable=True
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    user: Mapped["User"] = relationship(back_populates="videos")
    stages: Mapped[list["VideoUploadStage"]] = relationship(
        back_populates="video",
        cascade="all, delete-orphan",
        order_by="VideoUploadStage.stage_order",
    )


class VideoUploadStage(Base):
    """Mirrors public.video_upload_stages."""

    __tablename__ = "video_upload_stages"
    __table_args__ = (
        UniqueConstraint("video_id", "stage_key", name="video_upload_stages_video_id_stage_key_key"),
        UniqueConstraint("video_id", "stage_order", name="video_upload_stages_video_id_stage_order_key"),
        Index("video_upload_stages_video_id_stage_order_idx", "video_id", "stage_order"),
        {"schema": "public"},
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    video_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("public.videos.id", ondelete="CASCADE"),
        nullable=False,
    )

    stage_key: Mapped[UploadStageKey] = mapped_column(
        sa.Enum(
            UploadStageKey,
            name="UploadStageKey",
            schema="public",
            create_type=False,
            values_callable=_enum_values,
        ),
        nullable=False,
    )
    label: Mapped[str] = mapped_column(String(120), nullable=False)
    stage_order: Mapped[int] = mapped_column(SmallInteger, nullable=False)

    status: Mapped[UploadStageStatus] = mapped_column(
        sa.Enum(
            UploadStageStatus,
            name="UploadStageStatus",
            schema="public",
            create_type=False,
            values_callable=_enum_values,
        ),
        nullable=False,
        default=UploadStageStatus.PENDING,
        server_default=UploadStageStatus.PENDING.value,
    )
    progress: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=0, server_default="0")

    message: Mapped[str | None] = mapped_column(Text, nullable=True)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)

    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    video: Mapped["Video"] = relationship(back_populates="stages")

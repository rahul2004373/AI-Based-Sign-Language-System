"""Shared API response schemas."""

from pydantic import BaseModel


class ErrorResponse(BaseModel):
    """Standardized API error payload."""

    detail: str
    code: str | None = None


class HealthResponse(BaseModel):
    """Service health diagnostics."""

    status: str
    database: str
    ffmpeg: str
    active_background_tasks: int

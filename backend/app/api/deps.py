"""FastAPI dependency providers for auth, database sessions, and services."""

from collections.abc import AsyncIterator

from fastapi import Depends, HTTPException, Request, Security, status
from fastapi.security import (
    HTTPAuthorizationCredentials,
    HTTPBearer,
    OAuth2PasswordBearer,
)
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.database import DatabaseManager
from app.core.security import SupabaseJWTVerifier
from app.core.tasks import BackgroundTaskRegistry
from app.schemas.auth import AuthenticatedUser
from app.services.audio_service import AudioService
from app.services.pipeline_service import PipelineService

oauth2_scheme = OAuth2PasswordBearer(
    tokenUrl=f"{get_settings().API_V1_PREFIX.rstrip('/')}/auth/oauth2-token",
    scheme_name="SupabaseEmailLogin",
    auto_error=False,
    description="Sign in directly using your Supabase email (in username) and password.",
)

bearer_scheme = HTTPBearer(
    scheme_name="BearerJWT",
    auto_error=False,
    description="Or paste an existing Supabase Auth JWT access token.",
)


def get_app_settings(request: Request) -> Settings:
    """Return active application Settings from app state."""
    return request.app.state.settings


def get_db_manager(request: Request) -> DatabaseManager:
    """Return DatabaseManager from app state."""
    return request.app.state.db


async def get_db_session(
    db: DatabaseManager = Depends(get_db_manager),
) -> AsyncIterator[AsyncSession]:
    """Yield a scoped AsyncSession, or 503 if DATABASE_URL is not configured."""
    if db.session_factory is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="PostgreSQL database is not configured. Set DATABASE_URL in .env.",
        )
    async with db.session() as session:
        yield session


def get_task_registry(request: Request) -> BackgroundTaskRegistry:
    """Return tracked background task registry."""
    return request.app.state.task_registry


def get_pipeline_service(request: Request) -> PipelineService:
    """Return pipeline worker service."""
    return request.app.state.pipeline_service


def get_audio_service(request: Request) -> AudioService:
    """Return FFmpeg audio service."""
    return request.app.state.audio_service


async def get_current_user(
    request: Request,
    oauth2_token: str | None = Security(oauth2_scheme),
    bearer_creds: HTTPAuthorizationCredentials | None = Security(bearer_scheme),
) -> AuthenticatedUser:
    """Authenticate the caller using a Supabase Bearer JWT (from Authorize or Authorization header)."""
    token: str | None = None
    if bearer_creds is not None and bearer_creds.scheme.lower() == "bearer":
        token = bearer_creds.credentials
    elif oauth2_token:
        token = oauth2_token

    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or invalid Authorization Bearer token.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    verifier: SupabaseJWTVerifier = request.app.state.jwt_verifier
    return await verifier.verify_token(token)

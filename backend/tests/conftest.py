"""Shared pytest fixtures for async SQLite database, JWT tokens, and FastAPI app."""

from collections.abc import AsyncIterator
from datetime import datetime, timedelta, timezone
from uuid import UUID

import jwt
import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import Settings
from app.core.database import DatabaseManager
from app.models.db import Base

TEST_JWT_SECRET = "test-super-secret-jwt-token-with-at-least-32-characters"


class InMemoryDatabaseManager(DatabaseManager):
    """SQLite-backed DatabaseManager translating PostgreSQL 'public' schema."""

    def __init__(self, settings: Settings) -> None:
        super().__init__(settings)

    async def init_sqlite(self) -> None:
        self.engine = create_async_engine(
            "sqlite+aiosqlite:///:memory:",
            execution_options={"schema_translate_map": {"public": None}},
        )
        self.session_factory = async_sessionmaker(
            bind=self.engine,
            class_=AsyncSession,
            expire_on_commit=False,
            autoflush=False,
        )
        async with self.engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)


def make_hs256_token(
    user_id: UUID,
    *,
    email: str = "user@example.com",
    secret: str = TEST_JWT_SECRET,
    audience: str = "authenticated",
    expires_delta: timedelta = timedelta(hours=1),
) -> str:
    """Create a signed Supabase-compatible HS256 JWT for testing."""
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(user_id),
        "email": email,
        "role": "authenticated",
        "aud": audience,
        "iat": int(now.timestamp()),
        "exp": int((now + expires_delta).timestamp()),
    }
    return jwt.encode(payload, secret, algorithm="HS256")


@pytest.fixture
def test_settings() -> Settings:
    """Isolated test settings without requiring an external .env file."""
    return Settings(
        _env_file=None,
        APP_ENV="test",
        SUPABASE_URL="https://example-project.supabase.co",
        SUPABASE_ANON_KEY="test-anon-key",
        SUPABASE_SERVICE_ROLE_KEY="test-service-role-key",
        SUPABASE_JWT_SECRET=TEST_JWT_SECRET,
        SUPABASE_VIDEO_BUCKET="user-videos",
        SUPABASE_AUDIO_BUCKET="user-audio",
        DATABASE_URL="sqlite+aiosqlite:///:memory:",
        SARVAM_API_KEY="test-sarvam-key",
        SARVAM_CHUNK_SECONDS=29,
        SARVAM_BATCH_CONCURRENCY=2,
        SARVAM_MAX_RETRIES=2,
    )


@pytest.fixture
async def test_db(test_settings: Settings) -> AsyncIterator[InMemoryDatabaseManager]:
    """Create a fresh in-memory SQLite schema per test."""
    db = InMemoryDatabaseManager(test_settings)
    await db.init_sqlite()
    try:
        yield db
    finally:
        await db.close()

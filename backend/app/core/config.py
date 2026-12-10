"""Application settings loaded from environment variables and .env."""

from functools import lru_cache
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

PROJECT_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    """Typed runtime configuration for the FastAPI worker."""

    model_config = SettingsConfigDict(
        env_file=PROJECT_ROOT / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    # Application
    APP_NAME: str = "Video Audio & Speech-to-Text Worker"
    APP_ENV: str = "development"
    API_V1_PREFIX: str = "/api/v1"
    LOG_LEVEL: str = "INFO"
    CORS_ORIGINS: list[str] = Field(
        default_factory=lambda: ["http://localhost:3000", "http://127.0.0.1:3000"]
    )

    # Supabase Auth & Storage
    SUPABASE_URL: str = ""
    SUPABASE_ANON_KEY: str = ""
    SUPABASE_SERVICE_ROLE_KEY: str = ""
    SUPABASE_JWT_SECRET: str = ""
    SUPABASE_VIDEO_BUCKET: str = "user-videos"
    SUPABASE_AUDIO_BUCKET: str = "user-audio"
    SUPABASE_SIGNED_URL_TTL_SECONDS: int = Field(default=600, ge=60, le=3600)

    # PostgreSQL
    DATABASE_URL: str = ""
    DB_ECHO: bool = False
    DB_POOL_SIZE: int = Field(default=10, ge=1, le=50)
    DB_MAX_OVERFLOW: int = Field(default=10, ge=0, le=50)

    # Sarvam AI
    SARVAM_API_KEY: str = ""
    SARVAM_MODEL: str = "saaras:v4"
    SARVAM_DEFAULT_LANGUAGE: str = "unknown"
    SARVAM_DEFAULT_MODE: str = "transcribe"
    SARVAM_CHUNK_SECONDS: int = Field(default=29, ge=5, le=29)
    SARVAM_BATCH_CONCURRENCY: int = Field(default=4, ge=1, le=16)
    SARVAM_MAX_RETRIES: int = Field(default=3, ge=1, le=10)

    # Media / FFmpeg
    FFMPEG_BINARY: str = "ffmpeg"
    FFPROBE_BINARY: str = "ffprobe"
    AUDIO_BITRATE: str = "192k"
    TEMP_DIR: str = ""

    @property
    def supabase_jwks_url(self) -> str:
        """Return the Supabase Auth JWKS URL if SUPABASE_URL is configured."""
        if not self.SUPABASE_URL:
            return ""
        return f"{self.SUPABASE_URL.rstrip('/')}/auth/v1/.well-known/jwks.json"

    @property
    def sqlalchemy_database_url(self) -> str:
        """Normalize DATABASE_URL for async SQLAlchemy (asyncpg or explicit driver)."""
        raw = self.DATABASE_URL.strip()
        if not raw:
            return ""

        parsed = urlparse(raw)
        scheme = parsed.scheme
        if scheme in ("postgres", "postgresql", "postgresql+psycopg2", "postgresql+psycopg"):
            scheme = "postgresql+asyncpg"

        # asyncpg rejects libpq's ?sslmode=... query parameter; strip it and handle via connect_args
        if scheme.startswith("postgresql+asyncpg"):
            query_pairs = [
                (k, v)
                for k, v in parse_qsl(parsed.query, keep_blank_values=True)
                if k.lower() not in {"sslmode", "pgbouncer", "connection_limit"}
            ]
            new_query = urlencode(query_pairs)
            return urlunparse(parsed._replace(scheme=scheme, query=new_query))

        return raw

    @property
    def asyncpg_ssl_mode(self) -> str | bool | None:
        """Determine SSL argument for asyncpg from DATABASE_URL."""
        raw = self.DATABASE_URL.strip()
        if not raw:
            return None
        parsed = urlparse(raw)
        params = {k.lower(): v.lower() for k, v in parse_qsl(parsed.query)}
        sslmode = params.get("sslmode")
        if sslmode == "disable":
            return False
        if sslmode in {"require", "verify-ca", "verify-full", "prefer"}:
            return "require"
        if parsed.hostname and parsed.hostname not in {"localhost", "127.0.0.1", "::1"}:
            return "require"
        return None


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached Settings instance."""
    return Settings()

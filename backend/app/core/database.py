"""Async SQLAlchemy engine and session lifecycle management."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.core.config import Settings


class DatabaseManager:
    """Manages async SQLAlchemy engine and session factory."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self.engine: AsyncEngine | None = None
        self.session_factory: async_sessionmaker[AsyncSession] | None = None

    def init(self) -> None:
        """Create the SQLAlchemy async engine and session factory."""
        db_url = self._settings.sqlalchemy_database_url
        if not db_url:
            raise RuntimeError("DATABASE_URL is not configured.")

        engine_kwargs: dict = {
            "echo": self._settings.DB_ECHO,
            "pool_pre_ping": True,
        }

        if db_url.startswith("postgresql+asyncpg"):
            connect_args: dict = {"statement_cache_size": 0}
            ssl_mode = self._settings.asyncpg_ssl_mode
            if ssl_mode is not None:
                connect_args["ssl"] = ssl_mode
            engine_kwargs["connect_args"] = connect_args
            engine_kwargs["pool_size"] = self._settings.DB_POOL_SIZE
            engine_kwargs["max_overflow"] = self._settings.DB_MAX_OVERFLOW

        self.engine = create_async_engine(db_url, **engine_kwargs)
        self.session_factory = async_sessionmaker(
            bind=self.engine,
            class_=AsyncSession,
            expire_on_commit=False,
            autoflush=False,
        )

    async def close(self) -> None:
        """Dispose the engine connection pool."""
        if self.engine is not None:
            await self.engine.dispose()
            self.engine = None
            self.session_factory = None

    @asynccontextmanager
    async def session(self) -> AsyncIterator[AsyncSession]:
        """Yield an async session with rollback on unhandled exception."""
        if self.session_factory is None:
            raise RuntimeError("DatabaseManager is not initialized.")
        async with self.session_factory() as session:
            try:
                yield session
            except Exception:
                await session.rollback()
                raise

    async def check_health(self) -> bool:
        """Execute a lightweight query to verify DB connectivity."""
        if self.engine is None:
            return False
        async with self.engine.connect() as conn:
            await conn.execute(text("SELECT 1"))
        return True

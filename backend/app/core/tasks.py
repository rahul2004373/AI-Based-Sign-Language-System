"""Tracked asyncio background task registry for safe worker execution and shutdown."""

import asyncio
import logging
from collections.abc import Coroutine
from typing import Any

logger = logging.getLogger(__name__)


class BackgroundTaskRegistry:
    """Tracks in-flight background worker tasks so errors are logged and shutdown is clean."""

    def __init__(self) -> None:
        self._tasks: set[asyncio.Task[Any]] = set()

    @property
    def active_count(self) -> int:
        """Number of currently running background tasks."""
        return len(self._tasks)

    def spawn(self, coro: Coroutine[Any, Any, Any], *, name: str) -> asyncio.Task[Any]:
        """Schedule a background coroutine and track it until completion."""
        task = asyncio.create_task(coro, name=name)
        self._tasks.add(task)
        task.add_done_callback(self._on_done)
        return task

    def _on_done(self, task: asyncio.Task[Any]) -> None:
        self._tasks.discard(task)
        if task.cancelled():
            logger.info("Background task cancelled: %s", task.get_name())
            return
        exc = task.exception()
        if exc is not None:
            logger.exception("Unhandled error in background task %s", task.get_name(), exc_info=exc)

    async def shutdown(self, timeout: float = 10.0) -> None:
        """Cancel and await all remaining background tasks during shutdown."""
        if not self._tasks:
            return
        pending = list(self._tasks)
        logger.info("Shutting down %d active background worker task(s)...", len(pending))
        for task in pending:
            task.cancel()
        try:
            await asyncio.wait_for(
                asyncio.gather(*pending, return_exceptions=True),
                timeout=timeout,
            )
        except TimeoutError:
            logger.warning("Timed out waiting for %d background task(s) to cancel.", len(self._tasks))

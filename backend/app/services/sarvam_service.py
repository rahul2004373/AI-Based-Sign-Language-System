"""Batched Sarvam AI speech-to-text transcription service."""

import asyncio
import logging
from collections import Counter
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any

from sarvamai import AsyncSarvamAI

from app.core.config import Settings
from app.services.audio_service import AudioChunk

logger = logging.getLogger(__name__)

ProgressCallback = Callable[[int, int], Awaitable[None]]


class SarvamTranscriptionError(RuntimeError):
    """Raised when Sarvam AI fails to transcribe one or more audio chunks."""


@dataclass(frozen=True, slots=True)
class ChunkTranscription:
    """Transcription result for a single ordered audio chunk."""

    chunk_index: int
    start_seconds: float
    end_seconds: float
    language_code: str | None
    transcript: str

    def to_dict(self) -> dict[str, Any]:
        return {
            "chunk_index": self.chunk_index,
            "start_seconds": self.start_seconds,
            "end_seconds": self.end_seconds,
            "language_code": self.language_code,
            "transcript": self.transcript,
        }


@dataclass(frozen=True, slots=True)
class BatchTranscriptionResult:
    """Aggregated ordered transcription across all chunks."""

    full_transcript: str
    detected_language: str | None
    chunks: list[ChunkTranscription]


class SarvamTranscriptionService:
    """Sends <=30s audio chunks to Sarvam AI in bounded concurrent batches."""

    def __init__(
        self,
        settings: Settings,
        client_factory: Callable[[], Any] | None = None,
        retry_base_delay: float = 1.5,
    ) -> None:
        self._settings = settings
        self._client_factory = client_factory
        self._retry_base_delay = retry_base_delay

    def _create_client(self) -> Any:
        if self._client_factory is not None:
            return self._client_factory()
        if not self._settings.SARVAM_API_KEY:
            raise SarvamTranscriptionError("SARVAM_API_KEY is not configured in the environment.")
        return AsyncSarvamAI(api_subscription_key=self._settings.SARVAM_API_KEY)

    async def _transcribe_single_chunk(
        self,
        client: Any,
        chunk: AudioChunk,
        *,
        language_code: str,
        mode: str,
        keyterms: list[str] | None,
    ) -> ChunkTranscription:
        last_exc: Exception | None = None
        max_attempts = max(1, self._settings.SARVAM_MAX_RETRIES)

        for attempt in range(1, max_attempts + 1):
            try:
                kwargs: dict[str, Any] = {
                    "model": self._settings.SARVAM_MODEL,
                    "language_code": language_code,
                    "mode": mode,
                }
                if keyterms and self._settings.SARVAM_MODEL.startswith("saaras:v4"):
                    kwargs["keyterms"] = keyterms

                with chunk.path.open("rb") as audio_file:
                    kwargs["file"] = audio_file
                    response = await client.speech_to_text.transcribe(**kwargs)

                transcript_text = (getattr(response, "transcript", None) or "").strip()
                detected_lang = getattr(response, "language_code", None)
                return ChunkTranscription(
                    chunk_index=chunk.index,
                    start_seconds=chunk.start_seconds,
                    end_seconds=chunk.end_seconds,
                    language_code=detected_lang,
                    transcript=transcript_text,
                )
            except Exception as exc:
                last_exc = exc
                if attempt >= max_attempts:
                    break
                delay = self._retry_base_delay * (2 ** (attempt - 1))
                logger.warning(
                    "Sarvam transcribe attempt %d/%d failed for chunk %d (%s); retrying in %.1fs",
                    attempt,
                    max_attempts,
                    chunk.index,
                    exc,
                    delay,
                )
                await asyncio.sleep(delay)

        raise SarvamTranscriptionError(
            f"Sarvam AI transcription failed for chunk {chunk.index} "
            f"({chunk.start_seconds}s-{chunk.end_seconds}s): {last_exc}"
        ) from last_exc

    async def transcribe_chunks(
        self,
        chunks: list[AudioChunk],
        *,
        language_code: str | None = None,
        mode: str | None = None,
        keyterms: list[str] | None = None,
        progress_callback: ProgressCallback | None = None,
    ) -> BatchTranscriptionResult:
        """Transcribe all audio chunks in bounded batches and merge strictly in order."""
        if not chunks:
            raise SarvamTranscriptionError("No audio chunks provided for transcription.")

        resolved_lang = language_code or self._settings.SARVAM_DEFAULT_LANGUAGE
        resolved_mode = mode or self._settings.SARVAM_DEFAULT_MODE
        semaphore = asyncio.Semaphore(self._settings.SARVAM_BATCH_CONCURRENCY)
        client = self._create_client()

        completed_count = 0
        total_count = len(chunks)
        progress_lock = asyncio.Lock()

        async def _worker(chunk: AudioChunk) -> ChunkTranscription:
            nonlocal completed_count
            async with semaphore:
                result = await self._transcribe_single_chunk(
                    client,
                    chunk,
                    language_code=resolved_lang,
                    mode=resolved_mode,
                    keyterms=keyterms,
                )
            if progress_callback is not None:
                async with progress_lock:
                    completed_count += 1
                    await progress_callback(completed_count, total_count)
            return result

        try:
            raw_results = await asyncio.gather(*(_worker(chunk) for chunk in chunks))
        finally:
            close_fn = getattr(client, "close", None)
            if callable(close_fn):
                maybe_coro = close_fn()
                if asyncio.iscoroutine(maybe_coro):
                    await maybe_coro

        ordered = sorted(raw_results, key=lambda item: item.chunk_index)
        full_transcript = " ".join(item.transcript for item in ordered if item.transcript)

        languages = [item.language_code for item in ordered if item.language_code]
        dominant_language = Counter(languages).most_common(1)[0][0] if languages else None

        return BatchTranscriptionResult(
            full_transcript=full_transcript,
            detected_language=dominant_language,
            chunks=ordered,
        )

"""Unit tests for batched Sarvam AI transcription, ordering, and retries."""

import asyncio
from pathlib import Path
from types import SimpleNamespace

import pytest

from app.core.config import Settings
from app.services.audio_service import AudioChunk
from app.services.sarvam_service import SarvamTranscriptionError, SarvamTranscriptionService


class _FakeSpeechToText:
    def __init__(self, handler) -> None:
        self._handler = handler

    async def transcribe(self, **kwargs):
        return await self._handler(**kwargs)


class _FakeSarvamClient:
    def __init__(self, handler) -> None:
        self.speech_to_text = _FakeSpeechToText(handler)
        self.closed = False

    async def close(self) -> None:
        self.closed = True


def _make_chunks(tmp_path: Path, count: int) -> list[AudioChunk]:
    chunks = []
    for idx in range(count):
        p = tmp_path / f"chunk_{idx:04d}.mp3"
        p.write_bytes(f"chunk-{idx}".encode("utf-8"))
        chunks.append(
            AudioChunk(
                index=idx,
                path=p,
                start_seconds=float(idx * 29),
                end_seconds=float((idx + 1) * 29),
                duration_seconds=29.0,
            )
        )
    return chunks


async def test_transcribe_chunks_preserves_order_and_tracks_progress(
    tmp_path: Path, test_settings: Settings
) -> None:
    chunks = _make_chunks(tmp_path, 3)

    async def handler(**kwargs):
        content = kwargs["file"].read().decode("utf-8")
        # Deliberately complete chunk-0 slowest to verify ordering by chunk_index
        if content == "chunk-0":
            await asyncio.sleep(0.05)
            return SimpleNamespace(transcript="First sentence.", language_code="en-IN")
        if content == "chunk-1":
            await asyncio.sleep(0.02)
            return SimpleNamespace(transcript="Second sentence.", language_code="en-IN")
        return SimpleNamespace(transcript="Third sentence.", language_code="hi-IN")

    fake_client = _FakeSarvamClient(handler)
    service = SarvamTranscriptionService(
        test_settings,
        client_factory=lambda: fake_client,
        retry_base_delay=0.01,
    )

    progress_updates: list[tuple[int, int]] = []

    async def on_progress(done: int, total: int) -> None:
        progress_updates.append((done, total))

    result = await service.transcribe_chunks(chunks, progress_callback=on_progress)

    assert result.full_transcript == "First sentence. Second sentence. Third sentence."
    assert result.detected_language == "en-IN"
    assert [c.chunk_index for c in result.chunks] == [0, 1, 2]
    assert len(progress_updates) == 3
    assert progress_updates[-1] == (3, 3)
    assert fake_client.closed is True


async def test_transcribe_chunks_retries_and_recovers(
    tmp_path: Path, test_settings: Settings
) -> None:
    chunks = _make_chunks(tmp_path, 1)
    attempts = 0

    async def handler(**kwargs):
        nonlocal attempts
        attempts += 1
        if attempts == 1:
            raise RuntimeError("429 Too Many Requests")
        return SimpleNamespace(transcript="Recovered chunk.", language_code="en-IN")

    service = SarvamTranscriptionService(
        test_settings,
        client_factory=lambda: _FakeSarvamClient(handler),
        retry_base_delay=0.01,
    )
    result = await service.transcribe_chunks(chunks)

    assert attempts == 2
    assert result.full_transcript == "Recovered chunk."


async def test_transcribe_chunks_raises_when_retries_exhausted(
    tmp_path: Path, test_settings: Settings
) -> None:
    chunks = _make_chunks(tmp_path, 1)

    async def handler(**kwargs):
        raise RuntimeError("Sarvam gateway timeout")

    service = SarvamTranscriptionService(
        test_settings,
        client_factory=lambda: _FakeSarvamClient(handler),
        retry_base_delay=0.01,
    )

    with pytest.raises(SarvamTranscriptionError, match="chunk 0"):
        await service.transcribe_chunks(chunks)

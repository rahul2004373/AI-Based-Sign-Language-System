"""Tests for FFmpeg full MP3 extraction and lossless <=29s audio splitting."""

from pathlib import Path

import ffmpeg
import pytest

from app.services.audio_service import AudioProcessingError, AudioService


def _require_ffmpeg(audio: AudioService) -> None:
    ok, reason = audio.check_available()
    if not ok:
        pytest.skip(f"FFmpeg not available on PATH ({reason})")


def _create_synthetic_video(
    path: Path, duration_sec: float, *, with_audio: bool = True, ffmpeg_bin: str = "ffmpeg"
) -> None:
    video_stream = ffmpeg.input(
        f"color=c=black:s=160x120:r=10:d={duration_sec}",
        f="lavfi",
    )
    if with_audio:
        audio_stream = ffmpeg.input(
            f"sine=frequency=440:sample_rate=44100:duration={duration_sec}",
            f="lavfi",
        )
        out = ffmpeg.output(
            video_stream,
            audio_stream,
            str(path),
            vcodec="mpeg4",
            acodec="aac",
            shortest=None,
        )
    else:
        out = ffmpeg.output(video_stream, str(path), vcodec="mpeg4", an=None)

    out.overwrite_output().run(cmd=ffmpeg_bin, capture_stdout=True, capture_stderr=True)


async def test_extract_full_mp3_and_lossless_split_over_60s(tmp_path: Path) -> None:
    audio = AudioService()
    _require_ffmpeg(audio)

    video_path = tmp_path / "long_video.mp4"
    mp3_path = tmp_path / "full_audio.mp3"
    chunks_dir = tmp_path / "chunks"

    _create_synthetic_video(
        video_path, duration_sec=65.0, with_audio=True, ffmpeg_bin=audio.ffmpeg_binary
    )

    mp3_info = await audio.extract_full_mp3(video_path, mp3_path, bitrate="128k")
    assert mp3_path.exists()
    assert mp3_info.has_audio is True
    # Confirm full video audio was extracted (not truncated to 30s like the notebook)
    assert 64.0 <= mp3_info.duration_seconds <= 66.0

    chunks = await audio.split_audio_lossless(mp3_path, chunks_dir, segment_seconds=29)
    assert len(chunks) == 3
    assert [c.index for c in chunks] == [0, 1, 2]
    for chunk in chunks:
        assert chunk.path.exists()
        assert chunk.duration_seconds <= 29.9

    total_chunk_duration = sum(c.duration_seconds for c in chunks)
    assert abs(total_chunk_duration - mp3_info.duration_seconds) < 0.3
    assert chunks[0].start_seconds == 0.0
    assert chunks[-1].end_seconds > 64.0


async def test_extract_mp3_rejects_video_without_audio(tmp_path: Path) -> None:
    audio = AudioService()
    _require_ffmpeg(audio)

    video_path = tmp_path / "silent_video.mp4"
    mp3_path = tmp_path / "should_fail.mp3"
    _create_synthetic_video(
        video_path, duration_sec=5.0, with_audio=False, ffmpeg_bin=audio.ffmpeg_binary
    )

    with pytest.raises(AudioProcessingError, match="no audio track"):
        await audio.extract_full_mp3(video_path, mp3_path)


async def test_split_audio_short_file_returns_single_chunk(tmp_path: Path) -> None:
    audio = AudioService()
    _require_ffmpeg(audio)

    video_path = tmp_path / "short_video.mp4"
    mp3_path = tmp_path / "short_audio.mp3"
    chunks_dir = tmp_path / "chunks"

    _create_synthetic_video(
        video_path, duration_sec=12.0, with_audio=True, ffmpeg_bin=audio.ffmpeg_binary
    )
    await audio.extract_full_mp3(video_path, mp3_path, bitrate="128k")

    chunks = await audio.split_audio_lossless(mp3_path, chunks_dir, segment_seconds=29)
    assert len(chunks) == 1
    assert chunks[0].path == mp3_path
    assert 11.5 <= chunks[0].duration_seconds <= 12.5


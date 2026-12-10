"""FFmpeg media probing, full MP3 extraction, and lossless <=29s chunking."""

import asyncio
import logging
import os
import shutil
from dataclasses import dataclass
from pathlib import Path

import ffmpeg

logger = logging.getLogger(__name__)


class AudioProcessingError(RuntimeError):
    """Raised when media probing, extraction, or splitting fails."""


@dataclass(frozen=True, slots=True)
class MediaInfo:
    """Probed media stream summary."""

    duration_seconds: float
    has_audio: bool
    audio_codec: str | None = None


@dataclass(frozen=True, slots=True)
class AudioChunk:
    """Single contiguous audio chunk ready for Sarvam AI transcription."""

    index: int
    path: Path
    start_seconds: float
    end_seconds: float
    duration_seconds: float


class AudioService:
    """Wraps ffmpeg-python operations off the asyncio event loop."""

    def __init__(
        self,
        ffmpeg_binary: str = "ffmpeg",
        ffprobe_binary: str = "ffprobe",
    ) -> None:
        self._ffmpeg = self._resolve_binary(ffmpeg_binary)
        self._ffprobe = self._resolve_binary(ffprobe_binary)

    @staticmethod
    def _resolve_binary(binary: str) -> str:
        """Resolve binary via PATH or standard Windows user install folder."""
        found = shutil.which(binary)
        if found:
            return found
        if Path(binary).is_file():
            return binary
        local_appdata = os.environ.get("LOCALAPPDATA")
        if local_appdata and binary in {"ffmpeg", "ffprobe"}:
            candidate = Path(local_appdata) / "Programs" / "ffmpeg" / "bin" / f"{binary}.exe"
            if candidate.is_file():
                return str(candidate)
        return binary

    @property
    def ffmpeg_binary(self) -> str:
        """Resolved ffmpeg executable path or command name."""
        return self._ffmpeg

    def check_available(self) -> tuple[bool, str]:
        """Check whether ffmpeg and ffprobe executables are discoverable."""
        ffmpeg_ok = shutil.which(self._ffmpeg) is not None or Path(self._ffmpeg).is_file()
        ffprobe_ok = shutil.which(self._ffprobe) is not None or Path(self._ffprobe).is_file()
        if ffmpeg_ok and ffprobe_ok:
            return True, "ok"
        missing = []
        if not ffmpeg_ok:
            missing.append(self._ffmpeg)
        if not ffprobe_ok:
            missing.append(self._ffprobe)
        return False, f"missing: {', '.join(missing)}"

    @staticmethod
    def _format_ffmpeg_error(exc: ffmpeg.Error, context: str) -> AudioProcessingError:
        stderr_raw = getattr(exc, "stderr", b"") or b""
        stderr_text = stderr_raw.decode("utf-8", errors="replace").strip()
        tail = stderr_text[-1000:] if stderr_text else str(exc)
        return AudioProcessingError(f"{context}: {tail}")

    def _probe_sync(self, media_path: Path) -> MediaInfo:
        if not media_path.exists():
            raise AudioProcessingError(f"Media file '{media_path}' does not exist.")

        try:
            probe = ffmpeg.probe(str(media_path), cmd=self._ffprobe)
        except ffmpeg.Error as exc:
            raise self._format_ffmpeg_error(exc, "ffprobe failed") from exc

        streams = probe.get("streams", [])
        audio_streams = [s for s in streams if s.get("codec_type") == "audio"]
        has_audio = len(audio_streams) > 0
        audio_codec = audio_streams[0].get("codec_name") if has_audio else None

        duration_raw = (
            probe.get("format", {}).get("duration")
            or (audio_streams[0].get("duration") if has_audio else None)
            or 0.0
        )
        try:
            duration = float(duration_raw)
        except (TypeError, ValueError):
            duration = 0.0

        return MediaInfo(
            duration_seconds=max(0.0, duration),
            has_audio=has_audio,
            audio_codec=audio_codec,
        )

    def _extract_full_mp3_sync(
        self, video_path: Path, output_mp3_path: Path, bitrate: str
    ) -> MediaInfo:
        info = self._probe_sync(video_path)
        if not info.has_audio:
            raise AudioProcessingError("The uploaded video file contains no audio track.")

        output_mp3_path.parent.mkdir(parents=True, exist_ok=True)
        try:
            (
                ffmpeg.input(str(video_path))
                .output(
                    str(output_mp3_path),
                    vn=None,
                    acodec="libmp3lame",
                    audio_bitrate=bitrate,
                )
                .overwrite_output()
                .run(cmd=self._ffmpeg, capture_stdout=True, capture_stderr=True)
            )
        except ffmpeg.Error as exc:
            raise self._format_ffmpeg_error(exc, "FFmpeg MP3 extraction failed") from exc

        if not output_mp3_path.exists() or output_mp3_path.stat().st_size == 0:
            raise AudioProcessingError("FFmpeg produced an empty MP3 output file.")

        return self._probe_sync(output_mp3_path)

    def _run_segment_split_sync(
        self, input_mp3: Path, output_pattern: Path, segment_seconds: int
    ) -> list[Path]:
        output_pattern.parent.mkdir(parents=True, exist_ok=True)
        try:
            (
                ffmpeg.input(str(input_mp3))
                .output(
                    str(output_pattern),
                    f="segment",
                    segment_time=segment_seconds,
                    c="copy",
                    reset_timestamps=1,
                )
                .overwrite_output()
                .run(cmd=self._ffmpeg, capture_stdout=True, capture_stderr=True)
            )
        except ffmpeg.Error as exc:
            raise self._format_ffmpeg_error(exc, "FFmpeg audio segmentation failed") from exc

        stem_prefix = output_pattern.name.split("%")[0]
        parts = sorted(output_pattern.parent.glob(f"{stem_prefix}*.mp3"))
        if not parts:
            raise AudioProcessingError("FFmpeg segmentation produced no audio chunks.")
        return parts

    def _split_audio_lossless_sync(
        self,
        mp3_path: Path,
        chunks_dir: Path,
        segment_seconds: int,
        max_chunk_seconds: float,
    ) -> list[AudioChunk]:
        media_info = self._probe_sync(mp3_path)
        if not media_info.has_audio:
            raise AudioProcessingError("MP3 file contains no audio stream.")

        if media_info.duration_seconds <= max_chunk_seconds:
            return [
                AudioChunk(
                    index=0,
                    path=mp3_path,
                    start_seconds=0.0,
                    end_seconds=round(media_info.duration_seconds, 3),
                    duration_seconds=round(media_info.duration_seconds, 3),
                )
            ]

        chunks_dir.mkdir(parents=True, exist_ok=True)
        raw_parts = self._run_segment_split_sync(
            mp3_path,
            chunks_dir / "chunk_%04d.mp3",
            segment_seconds,
        )

        # Ensure every single chunk is strictly <= max_chunk_seconds (30s REST cap safety).
        verified_paths: list[Path] = []
        for idx, part in enumerate(raw_parts):
            part_info = self._probe_sync(part)
            if part_info.duration_seconds > max_chunk_seconds and segment_seconds > 5:
                sub_dir = chunks_dir / f"sub_{idx:04d}"
                sub_parts = self._run_segment_split_sync(
                    part,
                    sub_dir / "part_%04d.mp3",
                    max(5, segment_seconds // 2),
                )
                verified_paths.extend(sub_parts)
            else:
                verified_paths.append(part)

        chunks: list[AudioChunk] = []
        cursor = 0.0
        for idx, chunk_path in enumerate(verified_paths):
            chunk_info = self._probe_sync(chunk_path)
            dur = chunk_info.duration_seconds
            if dur <= 0.0 and chunk_path.stat().st_size == 0:
                continue
            start_sec = round(cursor, 3)
            end_sec = round(cursor + dur, 3)
            chunks.append(
                AudioChunk(
                    index=len(chunks),
                    path=chunk_path,
                    start_seconds=start_sec,
                    end_seconds=end_sec,
                    duration_seconds=round(dur, 3),
                )
            )
            cursor += dur

        if not chunks:
            raise AudioProcessingError("No valid audio chunks were produced for transcription.")
        return chunks

    async def probe_media(self, media_path: Path) -> MediaInfo:
        """Probe media file duration and audio stream availability."""
        return await asyncio.to_thread(self._probe_sync, media_path)

    async def extract_full_mp3(
        self, video_path: Path, output_mp3_path: Path, *, bitrate: str = "192k"
    ) -> MediaInfo:
        """Extract the full audio stream of a video file as an MP3 without truncation."""
        return await asyncio.to_thread(
            self._extract_full_mp3_sync, video_path, output_mp3_path, bitrate
        )

    async def split_audio_lossless(
        self,
        mp3_path: Path,
        chunks_dir: Path,
        *,
        segment_seconds: int = 29,
        max_chunk_seconds: float = 29.9,
    ) -> list[AudioChunk]:
        """Split an MP3 into contiguous <=29.9s frame-aligned chunks without re-encoding loss."""
        return await asyncio.to_thread(
            self._split_audio_lossless_sync,
            mp3_path,
            chunks_dir,
            segment_seconds,
            max_chunk_seconds,
        )

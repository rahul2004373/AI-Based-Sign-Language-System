"""Tests for configuration URL normalization and Supabase Storage streaming service."""

from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
import respx
from storage3.exceptions import StorageApiError

from app.core.config import Settings
from app.services.supabase_storage import SupabaseStorageError, SupabaseStorageService


def test_database_url_normalization_for_asyncpg_and_supabase() -> None:
    s1 = Settings(
        _env_file=None,
        DATABASE_URL="postgresql://user:pass@aws-0-ap-south-1.pooler.supabase.com:6543/postgres?sslmode=require&pgbouncer=true",
    )
    assert s1.sqlalchemy_database_url == (
        "postgresql+asyncpg://user:pass@aws-0-ap-south-1.pooler.supabase.com:6543/postgres"
    )
    assert s1.asyncpg_ssl_mode == "require"

    s2 = Settings(
        _env_file=None,
        DATABASE_URL="postgres://postgres:secret@localhost:5432/postgres?sslmode=disable",
    )
    assert s2.sqlalchemy_database_url == "postgresql+asyncpg://postgres:secret@localhost:5432/postgres"
    assert s2.asyncpg_ssl_mode is False


@respx.mock
async def test_storage_streaming_download_and_upload(tmp_path: Path) -> None:
    uploaded_calls: list[tuple[str, str, bytes, dict]] = []

    class _FakeBucket:
        def __init__(self, name: str) -> None:
            self._name = name

        def create_signed_url(self, path: str, expires_in: int) -> dict:
            return {"signedURL": f"/object/sign/{self._name}/{path}?token=abc"}

        def upload(self, *, path: str, file, file_options: dict) -> dict:
            uploaded_calls.append((self._name, path, file.read(), file_options))
            return {"Key": f"{self._name}/{path}"}

    fake_client = SimpleNamespace(
        storage=SimpleNamespace(from_=lambda bucket: _FakeBucket(bucket))
    )
    settings = Settings(_env_file=None, SUPABASE_URL="https://demo.supabase.co")
    service = SupabaseStorageService(settings, client=fake_client)  # type: ignore[arg-type]

    respx.get("https://demo.supabase.co/storage/v1/object/sign/user-videos/u1/v1.mp4?token=abc").mock(
        return_value=httpx.Response(200, content=b"streamed-video-bytes")
    )

    dest = tmp_path / "downloaded.mp4"
    byte_count = await service.download_to_file("user-videos", "/u1/v1.mp4", dest)
    assert byte_count == len(b"streamed-video-bytes")
    assert dest.read_bytes() == b"streamed-video-bytes"

    mp3 = tmp_path / "audio.mp3"
    mp3.write_bytes(b"mp3-payload")
    up_bytes = await service.upload_from_file("user-audio", "u1/v1/audio.mp3", mp3)
    assert up_bytes == len(b"mp3-payload")
    assert len(uploaded_calls) == 1
    assert uploaded_calls[0][0] == "user-audio"
    assert uploaded_calls[0][1] == "u1/v1/audio.mp3"
    assert uploaded_calls[0][3]["content-type"] == "audio/mpeg"


@respx.mock
async def test_storage_download_http_error_raises(tmp_path: Path) -> None:
    fake_client = SimpleNamespace(
        storage=SimpleNamespace(
            from_=lambda _b: SimpleNamespace(
                create_signed_url=lambda p, _e: {
                    "signedUrl": "https://demo.supabase.co/storage/v1/object/sign/missing.mp4"
                }
            )
        )
    )
    settings = Settings(_env_file=None, SUPABASE_URL="https://demo.supabase.co")
    service = SupabaseStorageService(settings, client=fake_client)  # type: ignore[arg-type]

    respx.get("https://demo.supabase.co/storage/v1/object/sign/missing.mp4").mock(
        return_value=httpx.Response(404, text="Object not found")
    )

    with pytest.raises(SupabaseStorageError, match="HTTP 404"):
        await service.download_to_file("user-videos", "missing.mp4", tmp_path / "out.mp4")


async def test_storage_upload_auto_creates_missing_bucket(tmp_path: Path) -> None:
    created_buckets: list[tuple[str, dict]] = []
    uploaded_payloads: list[tuple[str, str, bytes]] = []

    class _Bucket:
        def __init__(self, name: str) -> None:
            self._name = name

        def upload(self, *, path: str, file, file_options: dict) -> dict:
            if not any(b == self._name for b, _ in created_buckets):
                raise StorageApiError("Bucket not found", "Bucket not found", 404)
            uploaded_payloads.append((self._name, path, file.read()))
            return {"Key": f"{self._name}/{path}"}

    class _Storage:
        def from_(self, name: str) -> _Bucket:
            return _Bucket(name)

        def create_bucket(self, id: str, options: dict | None = None) -> dict:
            created_buckets.append((id, options or {}))
            return {"name": id}

    fake_client = SimpleNamespace(storage=_Storage())
    settings = Settings(_env_file=None, SUPABASE_URL="https://demo.supabase.co")
    service = SupabaseStorageService(settings, client=fake_client)  # type: ignore[arg-type]

    mp3 = tmp_path / "audio.mp3"
    mp3.write_bytes(b"mp3-audio-bytes")
    size = await service.upload_from_file("user-audio", "u1/v1/audio.mp3", mp3)

    assert size == len(b"mp3-audio-bytes")
    assert created_buckets == [("user-audio", {"public": False})]
    assert uploaded_payloads == [("user-audio", "u1/v1/audio.mp3", b"mp3-audio-bytes")]

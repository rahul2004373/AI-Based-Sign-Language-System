"""Supabase Storage streaming download and upload service."""

import asyncio
import logging
from pathlib import Path

import httpx
from storage3.exceptions import StorageApiError
from supabase import Client, create_client

from app.core.config import Settings

logger = logging.getLogger(__name__)


class SupabaseStorageError(RuntimeError):
    """Raised when a Supabase Storage download or upload operation fails."""


class SupabaseStorageService:
    """Handles streaming media downloads and MP3 uploads with Supabase Storage."""

    def __init__(self, settings: Settings, client: Client | None = None) -> None:
        self._settings = settings
        self._client = client

    def _get_client(self) -> Client:
        if self._client is not None:
            return self._client

        if not self._settings.SUPABASE_URL or not self._settings.SUPABASE_SERVICE_ROLE_KEY:
            raise SupabaseStorageError(
                "SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be configured for storage access."
            )
        self._client = create_client(
            self._settings.SUPABASE_URL,
            self._settings.SUPABASE_SERVICE_ROLE_KEY,
        )
        return self._client

    def _create_signed_url_sync(self, bucket: str, path: str, expires_in: int) -> str | None:
        client = self._get_client()
        result = client.storage.from_(bucket).create_signed_url(path, expires_in)
        if not isinstance(result, dict):
            return None
        signed = result.get("signedURL") or result.get("signedUrl")
        if not signed:
            return None
        if signed.startswith("/"):
            return f"{self._settings.SUPABASE_URL.rstrip('/')}/storage/v1{signed}"
        return signed

    def _download_bytes_sync(self, bucket: str, path: str) -> bytes:
        client = self._get_client()
        return client.storage.from_(bucket).download(path)

    @staticmethod
    def _is_bucket_not_found(exc: Exception) -> bool:
        if isinstance(exc, StorageApiError):
            msg = f"{exc.message} {exc.code}".lower()
            return str(exc.status) == "404" or "bucket not found" in msg
        return "bucket not found" in str(exc).lower()

    def _ensure_private_bucket_sync(self, bucket: str) -> None:
        client = self._get_client()
        try:
            logger.info("Creating missing private Supabase Storage bucket '%s'...", bucket)
            client.storage.create_bucket(bucket, options={"public": False})
        except StorageApiError as exc:
            msg = f"{exc.message} {exc.code}".lower()
            if str(exc.status) == "409" or "already exists" in msg or "duplicate" in msg:
                return
            raise

    def _upload_file_sync(self, bucket: str, path: str, src_path: Path, content_type: str) -> None:
        client = self._get_client()
        file_options = {
            "content-type": content_type,
            "upsert": "true",
        }
        try:
            with src_path.open("rb") as fh:
                client.storage.from_(bucket).upload(
                    path=path,
                    file=fh,
                    file_options=file_options,
                )
        except Exception as exc:
            if not self._is_bucket_not_found(exc):
                raise
            self._ensure_private_bucket_sync(bucket)
            with src_path.open("rb") as fh:
                client.storage.from_(bucket).upload(
                    path=path,
                    file=fh,
                    file_options=file_options,
                )

    async def download_to_file(self, bucket: str, path: str, dest_path: Path) -> int:
        """Stream a Supabase Storage object to a local file path and return size in bytes."""
        dest_path.parent.mkdir(parents=True, exist_ok=True)
        clean_path = path.lstrip("/")

        try:
            signed_url = await asyncio.to_thread(
                self._create_signed_url_sync,
                bucket,
                clean_path,
                self._settings.SUPABASE_SIGNED_URL_TTL_SECONDS,
            )
        except Exception as exc:
            raise SupabaseStorageError(
                f"Failed to generate signed URL for '{bucket}/{clean_path}': {exc}"
            ) from exc

        if signed_url:
            timeout = httpx.Timeout(connect=15.0, read=120.0, write=60.0, pool=15.0)
            try:
                async with httpx.AsyncClient(timeout=timeout, follow_redirects=True) as http:
                    async with http.stream("GET", signed_url) as response:
                        if response.status_code != 200:
                            body = await response.aread()
                            raise SupabaseStorageError(
                                f"Storage download returned HTTP {response.status_code} for "
                                f"'{bucket}/{clean_path}': {body[:300].decode('utf-8', errors='replace')}"
                            )
                        written = 0
                        with dest_path.open("wb") as out:
                            async for chunk in response.aiter_bytes(chunk_size=1024 * 1024):
                                out.write(chunk)
                                written += len(chunk)
                return written
            except httpx.HTTPError as exc:
                raise SupabaseStorageError(
                    f"Network error downloading '{bucket}/{clean_path}': {exc}"
                ) from exc

        # Fallback if storage mock/endpoint returned no signed URL
        try:
            data = await asyncio.to_thread(self._download_bytes_sync, bucket, clean_path)
        except Exception as exc:
            raise SupabaseStorageError(
                f"Failed to download '{bucket}/{clean_path}': {exc}"
            ) from exc

        dest_path.write_bytes(data)
        return len(data)

    async def upload_from_file(
        self,
        bucket: str,
        path: str,
        src_path: Path,
        *,
        content_type: str = "audio/mpeg",
    ) -> int:
        """Upload a local file to Supabase Storage and return uploaded byte count."""
        if not src_path.exists():
            raise SupabaseStorageError(f"Source file '{src_path}' does not exist for upload.")

        clean_path = path.lstrip("/")
        try:
            await asyncio.to_thread(
                self._upload_file_sync,
                bucket,
                clean_path,
                src_path,
                content_type,
            )
        except Exception as exc:
            raise SupabaseStorageError(
                f"Failed to upload '{bucket}/{clean_path}': {exc}"
            ) from exc

        return src_path.stat().st_size

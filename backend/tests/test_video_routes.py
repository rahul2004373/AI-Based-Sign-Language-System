"""Integration tests for FastAPI video routes, authorization, DB state, and Swagger OpenAPI."""

import asyncio
from pathlib import Path
from uuid import UUID, uuid4

import httpx
import pytest
import respx

from app.core.config import Settings
from app.main import create_app
from app.models.db import (
    UploadStageKey,
    UploadStageStatus,
    User,
    Video,
    VideoStatus,
    VideoUploadStage,
)
from app.services.audio_service import AudioChunk, MediaInfo
from app.services.sarvam_service import BatchTranscriptionResult, ChunkTranscription
from tests.conftest import InMemoryDatabaseManager, make_hs256_token


class _StubStorageService:
    def __init__(self) -> None:
        self.uploads: list[tuple[str, str, int]] = []

    async def download_to_file(self, bucket: str, path: str, dest_path: Path) -> int:
        dest_path.parent.mkdir(parents=True, exist_ok=True)
        payload = f"fake-media:{bucket}/{path}".encode("utf-8")
        dest_path.write_bytes(payload)
        return len(payload)

    async def upload_from_file(
        self, bucket: str, path: str, src_path: Path, *, content_type: str = "audio/mpeg"
    ) -> int:
        size = src_path.stat().st_size
        self.uploads.append((bucket, path, size))
        return size


class _StubAudioService:
    def check_available(self) -> tuple[bool, str]:
        return True, "ok"

    async def extract_full_mp3(
        self, video_path: Path, output_mp3_path: Path, *, bitrate: str = "192k"
    ) -> MediaInfo:
        output_mp3_path.write_bytes(b"fake-mp3-data")
        return MediaInfo(duration_seconds=62.5, has_audio=True, audio_codec="mp3")

    async def split_audio_lossless(
        self,
        mp3_path: Path,
        chunks_dir: Path,
        *,
        segment_seconds: int = 29,
        max_chunk_seconds: float = 29.9,
    ) -> list[AudioChunk]:
        chunks_dir.mkdir(parents=True, exist_ok=True)
        c0 = chunks_dir / "chunk_0000.mp3"
        c1 = chunks_dir / "chunk_0001.mp3"
        c0.write_bytes(b"p0")
        c1.write_bytes(b"p1")
        return [
            AudioChunk(index=0, path=c0, start_seconds=0.0, end_seconds=29.0, duration_seconds=29.0),
            AudioChunk(index=1, path=c1, start_seconds=29.0, end_seconds=58.0, duration_seconds=29.0),
        ]


class _StubSarvamService:
    def __init__(self, *, should_fail: bool = False) -> None:
        self._should_fail = should_fail

    async def transcribe_chunks(
        self,
        chunks: list[AudioChunk],
        *,
        language_code: str | None = None,
        mode: str | None = None,
        keyterms: list[str] | None = None,
        progress_callback=None,
    ) -> BatchTranscriptionResult:
        if self._should_fail:
            raise RuntimeError("Simulated Sarvam API failure")

        results = []
        for idx, chunk in enumerate(chunks):
            if progress_callback is not None:
                await progress_callback(idx + 1, len(chunks))
            results.append(
                ChunkTranscription(
                    chunk_index=chunk.index,
                    start_seconds=chunk.start_seconds,
                    end_seconds=chunk.end_seconds,
                    language_code="en-IN",
                    transcript=f"Segment {idx + 1}.",
                )
            )
        return BatchTranscriptionResult(
            full_transcript="Segment 1. Segment 2.",
            detected_language="en-IN",
            chunks=results,
        )


async def _seed_video(
    db: InMemoryDatabaseManager,
    *,
    owner_id: UUID,
    with_downstream_stage: bool = True,
) -> UUID:
    video_id = uuid4()
    async with db.session() as session:
        session.add(User(id=owner_id, email="owner@example.com", full_name="Owner"))
        session.add(
            Video(
                id=video_id,
                user_id=owner_id,
                title="Demo Lecture",
                original_filename="lecture.mp4",
                storage_path=f"{owner_id}/{video_id}/lecture.mp4",
                storage_bucket="user-videos",
                mime_type="video/mp4",
                size_bytes=1024,
                status=VideoStatus.UPLOADED,
            )
        )
        session.add(
            VideoUploadStage(
                video_id=video_id,
                stage_key=UploadStageKey.UPLOAD_SUCCESSFUL,
                label="Upload successful",
                stage_order=1,
                status=UploadStageStatus.COMPLETED,
                progress=100,
            )
        )
        if with_downstream_stage:
            session.add(
                VideoUploadStage(
                    video_id=video_id,
                    stage_key=UploadStageKey.MAPPED_DICTIONARY,
                    label="Mapped dictionary",
                    stage_order=4,
                    status=UploadStageStatus.PENDING,
                    progress=0,
                )
            )
        await session.commit()
    return video_id


async def _wait_for_background_tasks(app) -> None:
    for _ in range(50):
        if app.state.task_registry.active_count == 0:
            return
        await asyncio.sleep(0.02)
    raise AssertionError("Background task did not finish in time")


async def test_end_to_end_pipeline_and_auth_guards(
    test_settings: Settings, test_db: InMemoryDatabaseManager
) -> None:
    owner_id = uuid4()
    other_user_id = uuid4()
    video_id = await _seed_video(test_db, owner_id=owner_id, with_downstream_stage=True)

    app = create_app(test_settings, db_override=test_db)
    async with app.router.lifespan_context(app):
        stub_storage = _StubStorageService()
        stub_audio = _StubAudioService()
        stub_sarvam = _StubSarvamService()
        app.state.storage_service = stub_storage
        app.state.audio_service = stub_audio
        app.state.pipeline_service._storage = stub_storage
        app.state.pipeline_service._audio = stub_audio
        app.state.pipeline_service._sarvam = stub_sarvam

        owner_headers = {"Authorization": f"Bearer {make_hs256_token(owner_id)}"}
        other_headers = {"Authorization": f"Bearer {make_hs256_token(other_user_id)}"}

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://testserver",
        ) as client:
            # 1. Unauthenticated access rejected
            unauth = await client.get(f"/api/v1/videos/{video_id}/status")
            assert unauth.status_code == 401

            # 2. Other user forbidden
            forbidden = await client.get(
                f"/api/v1/videos/{video_id}/status", headers=other_headers
            )
            assert forbidden.status_code == 403

            # 3. Missing video returns 404
            not_found = await client.get(
                f"/api/v1/videos/{uuid4()}/status", headers=owner_headers
            )
            assert not_found.status_code == 404

            # 4. Speech-to-text before convert-to-mp3 returns 400
            premature = await client.post(
                f"/api/v1/videos/{video_id}/speech-to-text", headers=owner_headers
            )
            assert premature.status_code == 400

            # 5. Convert to MP3 returns 202 and completes in background
            mp3_resp = await client.post(
                f"/api/v1/videos/{video_id}/convert-to-mp3", headers=owner_headers
            )
            assert mp3_resp.status_code == 202
            assert mp3_resp.json()["stage_key"] == "CONVERTED_TO_MP3"

            await _wait_for_background_tasks(app)

            status_after_mp3 = await client.get(
                f"/api/v1/videos/{video_id}/status", headers=owner_headers
            )
            assert status_after_mp3.status_code == 200
            mp3_data = status_after_mp3.json()
            assert mp3_data["audio_storage_bucket"] == "user-audio"
            assert mp3_data["audio_storage_path"] == f"{owner_id}/{video_id}/audio.mp3"
            assert mp3_data["duration_seconds"] == 62.5
            assert len(stub_storage.uploads) == 1

            # 6. Speech-to-text returns 202 and stores full ordered transcript
            stt_resp = await client.post(
                f"/api/v1/videos/{video_id}/speech-to-text",
                headers=owner_headers,
                json={"language_code": "unknown", "mode": "transcribe", "chunk_seconds": 29},
            )
            assert stt_resp.status_code == 202
            assert stt_resp.json()["stage_key"] == "SPEECH_TO_TEXT"

            await _wait_for_background_tasks(app)

            transcript_resp = await client.get(
                f"/api/v1/videos/{video_id}/transcript", headers=owner_headers
            )
            assert transcript_resp.status_code == 200
            t_data = transcript_resp.json()
            assert t_data["transcript_text"] == "Segment 1. Segment 2."
            assert t_data["transcript_language"] == "en-IN"
            assert t_data["total_chunks"] == 2
            # Downstream MAPPED_DICTIONARY is still PENDING -> video status stays PROCESSING
            assert t_data["status"] == "PROCESSING"

            # 7. List user's videos and verify /auth/me
            list_resp = await client.get("/api/v1/videos", headers=owner_headers)
            assert list_resp.status_code == 200
            items = list_resp.json()
            assert len(items) == 1
            assert items[0]["id"] == str(video_id)
            assert items[0]["has_transcript"] is True

            me_resp = await client.get("/api/v1/auth/me", headers=owner_headers)
            assert me_resp.status_code == 200
            assert me_resp.json()["id"] == str(owner_id)

            # 8. Swagger OpenAPI schema & docs & health endpoint work
            openapi_resp = await client.get("/openapi.json")
            assert openapi_resp.status_code == 200
            openapi = openapi_resp.json()
            assert "/api/v1/videos/{video_id}/convert-to-mp3" in openapi["paths"]
            assert "/api/v1/videos/{video_id}/speech-to-text" in openapi["paths"]
            sec_schemes = openapi["components"]["securitySchemes"]
            assert "SupabaseEmailLogin" in sec_schemes
            assert "BearerJWT" in sec_schemes
            mp3_security = openapi["paths"]["/api/v1/videos/{video_id}/convert-to-mp3"]["post"]["security"]
            assert mp3_security == [{"SupabaseEmailLogin": []}, {"BearerJWT": []}]

            docs_resp = await client.get("/docs")
            assert docs_resp.status_code == 200

            health_resp = await client.get("/health")
            assert health_resp.status_code == 200
            assert health_resp.json()["ffmpeg"] == "ok"


async def test_conflict_when_stage_already_running_and_failure_persisted(
    test_settings: Settings, test_db: InMemoryDatabaseManager
) -> None:
    owner_id = uuid4()
    video_id = await _seed_video(test_db, owner_id=owner_id, with_downstream_stage=False)

    # Pre-seed audio path and mark CONVERTED_TO_MP3 as RUNNING to verify 409 Conflict
    async with test_db.session() as session:
        video = await session.get(Video, video_id)
        assert video is not None
        video.audio_storage_bucket = "user-audio"
        video.audio_storage_path = f"{owner_id}/{video_id}/audio.mp3"
        session.add(
            VideoUploadStage(
                video_id=video_id,
                stage_key=UploadStageKey.CONVERTED_TO_MP3,
                label="Converted to MP3",
                stage_order=2,
                status=UploadStageStatus.RUNNING,
                progress=30,
            )
        )
        await session.commit()

    app = create_app(test_settings, db_override=test_db)
    async with app.router.lifespan_context(app):
        stub_storage = _StubStorageService()
        stub_audio = _StubAudioService()
        failing_sarvam = _StubSarvamService(should_fail=True)
        app.state.pipeline_service._storage = stub_storage
        app.state.pipeline_service._audio = stub_audio
        app.state.pipeline_service._sarvam = failing_sarvam

        headers = {"Authorization": f"Bearer {make_hs256_token(owner_id)}"}
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://testserver",
        ) as client:
            conflict = await client.post(
                f"/api/v1/videos/{video_id}/convert-to-mp3", headers=headers
            )
            assert conflict.status_code == 409

            # Trigger failing STT job and verify FAILED state + error_message persisted
            stt_resp = await client.post(
                f"/api/v1/videos/{video_id}/speech-to-text", headers=headers
            )
            assert stt_resp.status_code == 202
            await _wait_for_background_tasks(app)

            status_resp = await client.get(
                f"/api/v1/videos/{video_id}/status", headers=headers
            )
            assert status_resp.status_code == 200
            body = status_resp.json()
            assert body["status"] == "FAILED"
            stt_stage = next(s for s in body["stages"] if s["stage_key"] == "SPEECH_TO_TEXT")
            assert stt_stage["status"] == "FAILED"
            assert "Simulated Sarvam API failure" in (stt_stage["error_message"] or "")


@respx.mock
async def test_swagger_oauth2_and_json_login_endpoints(
    test_settings: Settings, test_db: InMemoryDatabaseManager
) -> None:
    user_id = uuid4()
    token = make_hs256_token(user_id, email="login@example.com")

    respx.post("https://example-project.supabase.co/auth/v1/token?grant_type=password").mock(
        return_value=httpx.Response(
            200,
            json={
                "access_token": token,
                "token_type": "bearer",
                "expires_in": 3600,
                "refresh_token": "ref-123",
                "user": {"id": str(user_id), "email": "login@example.com"},
            },
        )
    )

    app = create_app(test_settings, db_override=test_db)
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://testserver",
        ) as client:
            # 1. Swagger OAuth2 password form flow
            oauth_resp = await client.post(
                "/api/v1/auth/oauth2-token",
                data={"username": "login@example.com", "password": "secret-password"},
            )
            assert oauth_resp.status_code == 200
            assert oauth_resp.json()["access_token"] == token

            # 2. JSON login flow
            json_resp = await client.post(
                "/api/v1/auth/token",
                json={"email": "login@example.com", "password": "secret-password"},
            )
            assert json_resp.status_code == 200
            assert json_resp.json()["access_token"] == token


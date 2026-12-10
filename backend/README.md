# Video Audio & Speech-to-Text FastAPI Worker

Modular **FastAPI + Uvicorn** processing worker for extracting complete MP3 audio from Supabase Storage videos (`ffmpeg-python`) and running lossless `<=29s` batched transcription via **Sarvam AI (`saaras:v4`)**, persisted in **Supabase PostgreSQL**.

## Architecture

- **Auth**: Verifies incoming `Authorization: Bearer <supabase_jwt>` tokens via Supabase JWKS (`RS256`/`ES256`/`EdDSA`), optional `SUPABASE_JWT_SECRET` (`HS256`), or `/auth/v1/user` fallback, and enforces `videos.user_id == current_user.id`.
- **MP3 Extraction (`POST /api/v1/videos/{video_id}/convert-to-mp3`)**: Queues a tracked background job (`202 Accepted`) that streams the video from Supabase Storage (`videos.storage_bucket` / `videos.storage_path`), extracts the full audio track as MP3, uploads to `SUPABASE_AUDIO_BUCKET` (`user-audio/{user_id}/{video_id}/audio.mp3`), and updates `videos` + `video_upload_stages`.
- **Speech-to-Text (`POST /api/v1/videos/{video_id}/speech-to-text`)**: Queues a tracked background job (`202 Accepted`) that streams the extracted MP3, slices it losslessly (`-f segment -c copy`) into contiguous `<=29s` chunks (staying under Sarvam's 30s REST limit without truncation), transcribes in bounded concurrent batches via `AsyncSarvamAI`, updates per-chunk progress in `video_upload_stages`, and stores `transcript_text` + ordered `transcript_chunks` in PostgreSQL.

## Prerequisites

1. **Python 3.11+** and **FFmpeg / FFprobe** on `PATH`
2. **Supabase** project with:
   - Storage buckets: `user-videos` and `user-audio`
   - Migration applied from `migrations/001_add_audio_and_transcript.sql`
3. **Sarvam AI** API key (`SARVAM_API_KEY`)

## Setup

```powershell
# 1. Create and activate virtual environment (already created at .venv)
.\.venv\Scripts\Activate.ps1

# 2. Install dependencies
pip install -r requirements.txt

# 3. Configure environment
Copy-Item .env.example .env
# Edit .env with SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, DATABASE_URL, SARVAM_API_KEY
```

Apply `migrations/001_add_audio_and_transcript.sql` in the **Supabase SQL Editor** (or `psql`) so `public.videos` has the audio and transcript columns matching `schema.prisma`.

## Running with Uvicorn

```powershell
.\.venv\Scripts\uvicorn.exe app.main:app --host 0.0.0.0 --port 8000 --reload
```

Open Swagger UI at: `http://localhost:8000/docs`

### Logging In & Testing Routes in Swagger (`/docs`)
1. Click **Authorize** at the top right of Swagger UI.
2. Under **SupabaseEmailLogin**, enter your Supabase **email** (into `username`) and **password** and click **Authorize** — Swagger signs in automatically and sends `Authorization: Bearer <token>` on every protected route (or paste an existing JWT under **BearerJWT**).
3. Test `GET /api/v1/auth/me`, `GET /api/v1/videos`, `POST /api/v1/videos/{video_id}/convert-to-mp3`, `GET /api/v1/videos/{video_id}/status`, `POST /api/v1/videos/{video_id}/speech-to-text`, and `GET /api/v1/videos/{video_id}/transcript`.

## Testing

```powershell
.\.venv\Scripts\python.exe -m pytest -v
```

## Deploying on Render (Docker)

1. Push this repository to GitHub (verify `.env` is ignored and remove/redact any test keys in `voice_to_text.ipynb` before pushing).
2. In Render Dashboard, click **New +** → **Web Service** and connect your GitHub repo.
3. Set **Language / Runtime** to **Docker** (Render detects `Dockerfile` automatically and installs `ffmpeg` + `ffprobe`).
4. Set **Health Check Path** to `/health`.
5. Add the environment variables from `.env.example` under Render **Environment** (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, `SARVAM_API_KEY`, etc.).

To test the container locally:

```powershell
docker build -t video-speech-worker .
docker run --rm -p 8000:8000 --env-file .env video-speech-worker
```

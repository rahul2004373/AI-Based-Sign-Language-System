# Processing pipeline

The pipeline is real: a FastAPI worker in `../backend` extracts MP3 audio with
FFmpeg and transcribes it with Sarvam AI. The Next.js app orchestrates the
worker and renders progress plus the final transcript.

## Active stages

`prisma/schema.prisma` still defines five `UploadStageKey` values, but only three
are created, triggered and displayed:

1. `UPLOAD_SUCCESSFUL` — completed by `finalizeUploadAction`.
2. `CONVERTED_TO_MP3` — `POST /api/v1/videos/{id}/convert-to-mp3`.
3. `SPEECH_TO_TEXT` — `POST /api/v1/videos/{id}/speech-to-text`.

`MAPPED_DICTIONARY` and `GENERATING_VIDEO` remain in the enum for future work.
Legacy rows are deleted on the next poll while a video is processing, and are
filtered out of every DTO in `src/features/videos/lib/dto.ts`.

## Flow

```
Upload (browser → Supabase Storage)
  → finalizeUploadAction (video row + 3 stages, status PROCESSING)
  → after(): warm up worker, POST convert-to-mp3
  → poll GET /videos/{id}/status every ~3 s
      · CONVERTED_TO_MP3 PENDING?      → POST convert-to-mp3
      · MP3 COMPLETED, STT PENDING?    → POST speech-to-text
  → when SPEECH_TO_TEXT COMPLETED:
      · GET /videos/{id}/transcript
      · render the transcript (status becomes COMPLETED)
```

The upload page and the video detail page both mount `ProcessingPanel`, which
owns polling through `usePipelinePolling`. No server timers or cron jobs run.

## Files

| File | Purpose |
| --- | --- |
| `src/features/videos/backend/client.ts` | Typed fetch wrapper for the four worker endpoints, timeouts, `BackendApiError` / `BackendUnavailableError` |
| `src/features/videos/backend/schemas.ts` | Zod contracts mirroring `backend/app/schemas/video.py` |
| `src/features/videos/backend/types.ts` | Inferred response types |
| `src/features/videos/pipeline.ts` | `syncVideoPipeline` (one poll) and `restartVideoPipeline` |
| `src/features/videos/actions.ts` | `tickPipelineAction`, `restartPipelineAction`, post-upload kickoff |
| `src/features/videos/lib/use-pipeline-polling.ts` | Client polling, backoff, retry |
| `src/features/videos/components/processing-panel.tsx` | Stepper + failure notice + transcript |
| `src/features/videos/components/transcript-card.tsx` | shadcn transcript card with copy button |

## Authentication

The worker verifies the caller's Supabase JWT. All worker calls happen in Server
Actions, so the access token never reaches the browser:

- `getSessionAccessToken()` in `src/lib/auth.ts` reads the token from the
  request-scoped Supabase session (the same cached read as `getOptionalUser`).
- Requests send `Authorization: Bearer <access token>`.
- The proxy refreshes cookies before actions run. If the token is missing the
  action returns a non-retryable "session expired" result.

`FASTAPI_BASE_URL` is server-only; it must never use a `NEXT_PUBLIC_` prefix.

## Worker rules the frontend respects

| Worker rule | Frontend behaviour |
| --- | --- |
| Ownership is checked from the JWT | Only the signed-in user's video id is used; `status.user_id` is re-checked |
| `speech-to-text` requires extracted audio | Called only after `CONVERTED_TO_MP3` is `COMPLETED` |
| A stage already `RUNNING` returns `409` | `409` is treated as "already queued", not an error |
| Missing audio returns `400` | Indicates a bug or a lost object; surfaced as a non-retryable error |
| Jobs are asynchronous (`202`) | The UI polls `/status`; a POST never implies completion |
| Transcript may be empty | STT can complete with no speech; the UI shows "No speech detected" |
| Video is `COMPLETED` after STT only if no later stage is unfinished | Legacy stages 4–5 are removed before that point |
| Render free instances sleep | Network failures/timeouts back off 3 s → 6 s → 12 s and retry |

## Transcript reads

Live updates come from `GET /videos/{id}/transcript`. The first paint of the
detail page uses `getTranscriptForUser` in `src/features/videos/queries.ts`,
which:

1. verifies ownership with Prisma,
2. requires the `SPEECH_TO_TEXT` stage to be `COMPLETED` (so a reprocess hides
   the old transcript), and
3. reads `transcript_text`, `transcript_language` and the chunk count with one
   documented raw query, because `prisma/schema.prisma` does not model those
   worker-owned columns.

The transcript is shown as one text block with a language badge and a copy
button. Per-chunk timestamps are not rendered.

## Reprocess

The detail-page action (`restartPipelineAction`) resets the three stages, clears
the worker-owned audio/transcript columns, sets the video back to `PROCESSING`,
and queues MP3 extraction again. The transcript is hidden immediately because its
stage is no longer `COMPLETED`.

## Environment

| Variable | Purpose |
| --- | --- |
| `FASTAPI_BASE_URL` | Deployed worker base URL, e.g. `https://isl-backend-8iua.onrender.com` |
| `FASTAPI_REQUEST_TIMEOUT_MS` | Per-request timeout, default `30000` |
| `SUPABASE_AUDIO_BUCKET` | Bucket the worker writes MP3s into, default `user-audio` |

Removed: `PIPELINE_MOCK_STAGE_SECONDS` (the clock-based mock is gone).

## Backend prerequisites

1. The worker's database migration must be applied. On Supabase, run
   `supabase/sql/005_audio_transcript.sql` (identical to
   `backend/migrations/001_add_audio_and_transcript.sql`).
2. The audio bucket must exist: run `supabase/sql/006_audio_bucket.sql`.
3. The worker needs its own `SUPABASE_*`, `SARVAM_API_KEY` and FFmpeg
   configuration; see `../backend/README.md` and `/docs` on the deployed service.

## Failure handling

- `BackendUnavailableError` (network, timeout, malformed payload) is retryable.
  After five consecutive failures polling pauses and shows a **Retry** button.
- `BackendApiError` `401`/`403`/`404` stops polling with a clear message.
- A `FAILED` stage stops polling, shows the stage's `error_message`, and leaves
  **Reprocess** available.
- A `409` from a concurrent tab is swallowed; the next poll reads the running
  state.

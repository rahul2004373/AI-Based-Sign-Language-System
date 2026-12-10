# Project status

_Last updated: 2026-12-10_

A Next.js App Router frontend for the AI sign-language pipeline. Uploads,
authentication, the video library and the three-stage processing pipeline are all
wired to live services:

1. Upload successful
2. Converted to MP3 (FastAPI + FFmpeg)
3. Speech to text (Sarvam AI)

The finished transcript is rendered on the upload screen and the video detail
page. The dictionary/generated-video stages are not part of the current flow.

> Verified end-to-end against the deployed FastAPI worker on 2026-12-10:
> MP3 conversion → Sarvam transcription → transcript display → reprocess.

## What is real

| Area | State |
| --- | --- |
| Email + password sign-up/sign-in | Real (Supabase Auth, server actions) |
| Google OAuth sign-in | Real (PKCE, `/auth/callback`) — provider currently disabled on the project |
| Password reset | Real (`/forgot-password` → email link → `/reset-password`) |
| Session refresh + route guard | Real (`src/proxy.ts` + `@supabase/ssr`) |
| Video upload (200 MB, mp4/mov/webm) | Real (signed upload URL → browser PUT → finalize action) |
| My Library (list, search, filter) | Real (Prisma, per-user scoping) |
| Edit title/description | Real (video file is never modified) |
| Delete video | Real (DB row + source and audio objects) |
| Dashboard counters | Real (Prisma groupBy) |
| Profile name update | Real (Supabase user metadata + `public.users`) |
| 3-stage processing pipeline | Real — FastAPI worker, polled from Server Actions |
| Transcript display | Real — reads the worker's stored transcript |
| Data Dictionary page | Coming soon |

## Setup checklist

The Supabase project is configured and was verified against the live project
(Auth, Storage, Postgres, the `user-videos`/`user-audio` buckets and the
`agent-smoke-test@example.com` worker token). `.env.local` holds real values;
`.env.example` stays placeholder-only.

1. Fill `.env.local` from `.env.example`: Supabase URL/anon/service-role keys,
   both database URLs, `SUPABASE_AUDIO_BUCKET`, and `FASTAPI_BASE_URL`.
2. Run the Prisma migration: `npm run db:migrate`.
3. Run the SQL files in order in the Supabase SQL editor:
   - `supabase/sql/001_storage_bucket.sql`
   - `supabase/sql/002_storage_policies.sql`
   - `supabase/sql/003_users_sync.sql`
   - `supabase/sql/004_table_rls.sql`
   - `supabase/sql/005_audio_transcript.sql` (worker columns)
   - `supabase/sql/006_audio_bucket.sql` (extracted MP3 bucket)
4. Make sure the worker is deployed and reachable at `FASTAPI_BASE_URL`; check
   `GET /health` (database + ffmpeg must be `ok`).
5. Auth → URL configuration: set Site URL to the app URL and add
   `<app-url>/auth/callback` to the redirect allow list.
6. Auth → Providers: Google is currently **disabled** on the project; enable it
   and paste the OAuth client id/secret if you want Google sign-in.
7. Email confirmation is currently **enabled** (`mailer_autoconfirm: false`).
   Confirm signup emails, or disable "Confirm email" for local development.
8. `npm run dev` and sign up.

Full instructions: `docs/SUPABASE_SETUP.md`; worker contract:
`docs/PIPELINE.md`.

## Known limitations / next steps

- **Worker cold starts.** Render free instances sleep; the UI retries with
  backoff and offers a manual Retry, but the first run after idle is slow.
- **Reprocess re-runs speech-to-text** after re-extracting audio. This costs a
  Sarvam API call; there is no "reuse existing transcript" option.
- **Only three stages are active.** `MAPPED_DICTIONARY` and `GENERATING_VIDEO`
  remain in the Prisma enum for future work and are filtered out of the UI.
- **Transcript columns are read raw.** `prisma/schema.prisma` is the supplied,
  authoritative contract and does not model the worker's `audio_*` /
  `transcript_*` columns, so `getTranscriptForUser` uses one documented raw
  query. Extend the schema if you want typed access.
- **No pagination.** `listVideosForUser` returns every video. Add cursor
  pagination when a library grows beyond a few hundred rows.
- **Delete is best-effort.** Source and audio objects are removed before the
  row delete; a storage failure is logged but does not block the delete.
- **200 MB is also the Supabase plan limit** (free tier). The current flow never
  sends file bytes through Next.js.
- **Re-check `npm audit`** before deploying; the last install reported
  high-severity advisories that were not force-fixed.
- Generated Prisma client lives in `src/generated/prisma` and is gitignored;
  `postinstall` runs `prisma generate`.

## Documentation map

| File | Purpose |
| --- | --- |
| `docs/PROJECT_STATUS.md` | This file — current state and checklist |
| `docs/FEATURES.md` | What every screen and action does |
| `docs/ARCHITECTURE.md` | Folder map, data flow, security boundaries |
| `docs/PIPELINE.md` | Worker API, polling, transcript flow, failure handling |
| `docs/SUPABASE_SETUP.md` | Step-by-step Supabase configuration |

# Supabase setup

The app builds with placeholder credentials but cannot sign users in or upload
until the steps below are done.

## 1. Create the project

1. Create a project at <https://supabase.com/dashboard>.
2. Note the project ref (the `xxxx` in `https://xxxx.supabase.co`).

## 2. Fill `.env.local`

Copy `.env.example` to `.env.local` and replace the placeholders.

| Variable | Where to find it |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Project Settings → API → Project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Project Settings → API → Publishable/anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | Project Settings → API → `service_role` key (server only!) |
| `NEXT_PUBLIC_SUPABASE_STORAGE_BUCKET` | Leave as `user-videos` unless you rename the bucket |
| `SUPABASE_AUDIO_BUCKET` | `user-audio` (bucket the worker writes MP3s into) |
| `DATABASE_URL` | Project Settings → Database → Connection string → Transaction pooler (port 6543) |
| `DIRECT_URL` | Same page → Session pooler or direct connection (port 5432) |
| `NEXT_PUBLIC_MAX_VIDEO_SIZE_MB` | `200` (must match the bucket limit) |
| `FASTAPI_BASE_URL` | Deployed worker origin, e.g. `https://isl-backend-8iua.onrender.com` |
| `FASTAPI_REQUEST_TIMEOUT_MS` | Per-request worker timeout, default `30000` |
| `NEXT_PUBLIC_APP_URL` | `http://localhost:3000` locally; your deployed URL in production |

Replace `YOUR_DB_PASSWORD` in both database URLs with the database password you
chose when creating the project. The username for the pooler is
`postgres.<project-ref>`.

> `SUPABASE_SERVICE_ROLE_KEY` must never be exposed to the browser. Do not give
> it a `NEXT_PUBLIC_` prefix. `FASTAPI_BASE_URL` and `SUPABASE_AUDIO_BUCKET` are
> server-only for the same reason: worker calls carry the user's access token.

## 3. Create the tables

The Prisma migration was generated offline and is committed at
`prisma/migrations/0001_init/migration.sql`.

```bash
npm install          # runs prisma generate via postinstall
npm run db:migrate   # prisma migrate deploy (uses DIRECT_URL)
npm run db:status    # optional: verify
```

If you prefer the SQL editor, paste the contents of
`prisma/migrations/0001_init/migration.sql`.

The FastAPI worker also needs its audio/transcript columns on `public.videos`.
Run `supabase/sql/005_audio_transcript.sql` once (it is a copy of
`backend/migrations/001_add_audio_and_transcript.sql`). Without it, MP3 and
transcript writes fail and the transcript endpoint returns `500`.

## 4. Storage buckets and policies

Run these in the Supabase SQL editor, in order:

1. `supabase/sql/001_storage_bucket.sql` — creates the private `user-videos`
   bucket with a 200 MB limit and the mp4/mov/webm MIME allow-list.
2. `supabase/sql/002_storage_policies.sql` — per-user folder policies
   (`<auth.uid()>/...`) for source videos.
3. `supabase/sql/006_audio_bucket.sql` — creates the private `user-audio`
   bucket and its per-user read/delete policies. The worker writes
   `<user-id>/<video-id>/audio.mp3` here.

The app uploads through a server-generated signed URL, so no public bucket or
anonymous policy is needed.

## 5. User table sync

Run (after step 3):

3. `supabase/sql/003_users_sync.sql` — trigger mirroring `auth.users` into
   `public.users`.

The app also upserts the user on sign-in, so this only matters for users created
outside the app flow.

## 6. Row Level Security

Run (after step 3):

4. `supabase/sql/004_table_rls.sql` — enables RLS with per-user policies on
   `users`, `videos` and `video_upload_stages`.

The Next.js server uses Prisma over the database connection, which bypasses
RLS; these policies protect direct PostgREST/anon access.

## 7. Auth URLs

In _Authentication → URL Configuration_:

- **Site URL**: `http://localhost:3000` locally, your production URL otherwise.
- **Redirect URLs** (add each):
  - `http://localhost:3000/auth/callback`
  - `https://your-domain.com/auth/callback`

The app sends `next` as a query parameter on the callback; only same-origin
paths are honoured.

## 8. Email + password

In _Authentication → Providers → Email_:

- Enabled by default.
- For local development you can turn **Confirm email** off so sign-up returns a
  session immediately. With it on, the UI shows a "check your inbox" state and
  the confirmation link returns to `/auth/callback?next=/upload`.
- Password reset uses `/auth/callback?next=/reset-password`; make sure the
  template's redirect is not overridden in _Authentication → Email Templates_.

## 9. Google OAuth

1. In Google Cloud Console → APIs & Services → Credentials, create an OAuth
   client of type **Web application**.
2. Authorised redirect URI:
   `https://<project-ref>.supabase.co/auth/v1/callback`.
3. Copy the client id/secret into _Authentication → Providers → Google_ and
   enable it.
4. Keep the app's callback URL (`<app>/auth/callback`) in the Supabase redirect
   allow list from step 7.

Google sign-in starts in the browser (`GoogleSignInButton`) so the PKCE verifier
cookie is available to the callback route.

## 10. Verify

```bash
npm run dev
```

1. Sign up (or use Google), confirm the email if required.
2. You should land on `/upload`.
3. Confirm the worker is healthy: `GET <FASTAPI_BASE_URL>/health` should report
   `"database":"ok"` and `"ffmpeg":"ok"`.
4. Upload a small MP4. The progress bar should advance and the three stages
   should move through `RUNNING` → `COMPLETED`.
5. The transcript appears on the upload screen and on
   `/library/[videoId]`. Use **Reprocess** to run it again.
6. Open `/library`, edit the title, delete the video, and confirm both the
   source object and the `user-audio` MP3 are gone in Storage.
7. Check `public.videos` (`audio_*`, `transcript_*`) and
   `public.video_upload_stages` in the SQL editor.

## Troubleshooting

| Symptom | Cause / fix |
| --- | --- |
| `Invalid public environment variables` | `.env.local` missing or a `NEXT_PUBLIC_*` value is empty. Restart `next dev` after editing. |
| `Missing server configuration` | `DATABASE_URL` or `SUPABASE_SERVICE_ROLE_KEY` missing. |
| Sign-in loops back to `/login` | Cookies blocked, or `NEXT_PUBLIC_SUPABASE_URL`/anon key mismatch. Clear site cookies. |
| `new row violates row-level security policy` on upload | Run `001` and `002`; confirm the bucket name matches `NEXT_PUBLIC_SUPABASE_STORAGE_BUCKET`. |
| `mime type ... is not supported` | The file's detected MIME is not in the bucket allow-list. Use a real MP4/MOV/WebM. |
| `Payload too large` from Storage | The file exceeds the bucket limit; the free plan caps uploads at 200 MB. |
| Prisma `P1001` / connection timeout | Wrong pooler host/port or password; use port 6543 for `DATABASE_URL`, 5432 for `DIRECT_URL`. |
| `prisma migrate deploy` finds no migrations | Run from `frontend/`; `prisma.config.ts` sets the migrations path. |
| Google redirects to `localhost` in production | Set `NEXT_PUBLIC_APP_URL` and the Supabase Site URL to the deployed origin. |
| Worker returns `401` | Expired session or a JWT that the worker cannot verify. Sign in again; check the worker's Supabase URL/keys. |
| Worker returns `503` / request times out | The Render instance is asleep or the worker is down. Polling retries automatically; use **Retry** in the UI. |
| Worker returns `400` on speech-to-text | The extracted MP3 is missing (`audio_storage_*` null). Reprocess to re-run conversion. |
| Worker returns `409` | A stage is already running (another tab). The UI treats this as "queued" and keeps polling. |
| `column "audio_storage_path" does not exist` | Run `supabase/sql/005_audio_transcript.sql`. |
| MP3 conversion fails: bucket not found | Run `supabase/sql/006_audio_bucket.sql` and confirm `SUPABASE_AUDIO_BUCKET` matches the worker's config. |
| Transcript missing but STT completed | The video may contain no speech (UI shows "No speech detected"), or `transcript_text` is empty. Check the worker logs. |

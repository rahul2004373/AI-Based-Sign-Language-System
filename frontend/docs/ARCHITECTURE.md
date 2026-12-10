# Architecture

## Stack

- **Next.js 16.5** (App Router, Turbopack, Server Actions, `proxy.ts` guard).
- **React 19.3**, TypeScript, Tailwind CSS v4.
- **shadcn/ui** (radix base, `nova` preset, neutral palette) with `lucide-react`.
- **Supabase**: Auth (email/password + Google OAuth), Storage, Postgres.
- **Prisma 7.10** with `@prisma/adapter-pg` (`pg`) for the runtime connection.
- **FastAPI worker** (`../backend`) for FFmpeg MP3 extraction and Sarvam AI
  speech-to-text, called from Server Actions with the user's Supabase JWT.
- **Zod** for every server action input and every worker response.
- **sonner** for toasts, **next-themes** for light/dark.

## Folder map

```
src/
  app/
    (auth)/                 login, signup, forgot-password, reset-password
    (app)/                  authenticated shell + pages
      dashboard/  upload/  library/  library/[videoId]/
      dictionary/  profile/
    auth/callback/route.ts  OAuth / email-link exchange
    layout.tsx  page.tsx  globals.css
  components/
    app/                    sidebar, header, breadcrumb nav, page header, ...
    providers/              ThemeProvider
    ui/                     shadcn components (generated, style radix-nova)
    brand-mark.tsx
  features/
    auth/                   actions + client forms
    videos/
      actions.ts            server actions (upload, edit, delete, poll, reprocess)
      queries.ts            read queries (library, detail, dashboard, transcript)
      pipeline.ts           worker orchestration (sync / restart)
      backend/              FastAPI client, Zod schemas, response types
      schemas.ts            zod input contracts
      storage.ts            signed URLs + source/audio object removal
      components/           dropzone, processing panel, transcript, cards, dialogs
      lib/                  DTOs, stage definitions, polling hook, XHR upload helper
  lib/
    auth.ts                 session user, access token, requireUser, user mirroring
    db/prisma.ts            Prisma singleton (PrismaPg adapter)
    env/{client,server}.ts  zod-validated env contracts
    supabase/{client,server,admin,session}.ts
    action-result.ts  validation.ts  constants.ts  format.ts  brand.ts
  proxy.ts                  Next 16 route guard (auth redirects)
  generated/prisma/         generated client (gitignored)
prisma/
  schema.prisma             authoritative data model
  migrations/0001_init/     initial SQL migration
supabase/sql/               buckets, storage policies, user sync, RLS, worker columns
docs/                       this documentation set
```

## Runtime boundaries

```
Browser ──► Next.js server ──► Supabase Postgres (Prisma / pooler)
   │              │
   │              ├──► Supabase Storage (service role: signed URLs, info, remove)
   │              └──► FastAPI worker (Bearer Supabase JWT)
   │                       └──► Supabase Storage (audio bucket) + Postgres
   │
   └──► Supabase Storage (direct signed PUT of video bytes)
   └──► Supabase Auth (PKCE, cookies)
```

- **`proxy.ts`** refreshes cookies and redirects unauthenticated users away from
  protected routes. It is a UX layer only.
- **Pages and actions** call `requireUser()` / `getOptionalUser()`, which
  verifies the JWT with Supabase and is deduplicated per request with React
  `cache`. Pipeline actions also read the raw access token server-side.
- **Prisma** uses `DATABASE_URL` (Supavisor transaction pooler, port 6543).
  CLI migrations use `DIRECT_URL` via `prisma.config.ts`.
- **Storage** is private. The service-role client (`SUPABASE_SERVICE_ROLE_KEY`,
  server-only) creates signed upload/download URLs and deletes objects. The
  browser never sees the service key.
- **FastAPI** is only called from Server Actions. The access token and
  `FASTAPI_BASE_URL` stay on the server, which also avoids CORS.

## Data model

`User (id = auth.users.id) 1─* Video 1─* VideoUploadStage`

- `Video.sizeBytes` is `BigInt`; `toVideoDTO` converts it to a string because
  BigInt cannot cross the Server → Client boundary.
- The worker adds `audio_*`, `duration_seconds` and `transcript_*` columns to
  `videos`. They are not in the authoritative Prisma schema; the frontend reads
  the transcript through one documented raw query and calls the worker for live
  status.
- Stages are unique per `(videoId, stageKey)` and `(videoId, stageOrder)`.
- Deleting a video cascades to stages and (in the app) removes the source and
  extracted-audio objects.

## Upload flow (two phases)

1. **Authorise** — `createUploadTargetAction`
   validates filename/mime/size, derives
   `user-videos/<userId>/<videoId>/source.<ext>`, calls
   `storage.createSignedUploadUrl(path, { upsert: false })` with the service
   role, returns `{ videoId, bucket, storagePath, token, signedUrl }`.
2. **Transfer** — the browser XHR-PUTs the file to the signed URL with real
   progress (`src/features/videos/lib/upload.ts`). File bytes never hit the
   Next.js server.
3. **Commit** — `finalizeUploadAction` re-checks that the path belongs to the
   caller, verifies the object with `storage.info(path)`, re-validates the real
   size/MIME, then creates the video + 3 stages in one Prisma transaction.
   On failure the object is removed. After the response is sent, `after()`
   warms the worker and queues MP3 extraction.

## Processing flow

1. `finalizeUploadAction` seeds `UPLOAD_SUCCESSFUL` (completed) plus
   `CONVERTED_TO_MP3` and `SPEECH_TO_TEXT` (pending), and sets the video to
   `PROCESSING`.
2. The client polls `tickPipelineAction` every ~3 s. The action calls
   `syncVideoPipeline`, which reads `GET /videos/{id}/status` from the worker,
   queues the next stage when idle, and returns a snapshot.
3. `SPEECH_TO_TEXT` completed → the worker has stored the transcript; the action
   fetches `GET /videos/{id}/transcript` and the UI renders it.
4. `restartPipelineAction` resets the three stages, clears worker-owned
   audio/transcript columns, and queues MP3 extraction again.

See `docs/PIPELINE.md` for the worker contract, retry rules and failure states.

## Auth flow

- Browser uses `@supabase/ssr` `createBrowserClient` (`src/lib/supabase/client.ts`).
- Server components/actions use `createServerClient` with the Next.js cookie
  store (`src/lib/supabase/server.ts`).
- `proxy.ts` calls `updateSession()` → `getClaims()` to refresh tokens cheaply.
- Email links and OAuth both land on `/auth/callback`, which exchanges the code
  (or verifies the OTP), mirrors the user into `public.users`, and redirects to
  a validated same-origin path.
- Google sign-in must start in the browser so the PKCE verifier is stored in
  cookies the route handler can read.

## Error handling

- Every action returns `ActionResult<T>` (`src/lib/action-result.ts`); the
  pipeline poll returns `PipelineTickResult`, which adds a `retryable` flag.
- Zod failures return the first human-readable issue
  (`src/lib/validation.ts`).
- Worker failures are classified: network/timeout/malformed responses are
  retryable; `401`/`403`/`404` stop polling with a clear message.
- Unexpected errors are logged server-side and surfaced as `GENERIC_ERROR`.
- Toasts confirm success/failure; dialogs additionally show inline errors.
- Env is validated lazily so `next build` can run with placeholders, while
  runtime use throws a message pointing at `docs/SUPABASE_SETUP.md`.

## Theming

`src/app/globals.css` contains the shadcn neutral palette as OKLCH custom
properties and an `@theme inline` mapping. Change the palette there; components
only use semantic tokens (`background`, `primary`, `muted`, `destructive`, …).

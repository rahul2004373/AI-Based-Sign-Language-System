# Features

Everything a signed-in user can do, and the files that implement it.

## Authentication (`src/features/auth`)

- **Sign in** — `/login`. Email + password (`signInAction`) and "Continue with
  Google" (`GoogleSignInButton`, browser PKCE).
  Shows `?error=` messages from the auth callback.
- **Sign up** — `/signup`. Full name, email, password + confirmation.
  If email confirmation is enabled, shows a "check your inbox" state instead of
  redirecting.
- **Forgot password** — `/forgot-password`. Sends a reset email; always reports
  success to avoid account enumeration.
- **Reset password** — `/reset-password`. Reached through the auth callback;
  requires a valid recovery session.
- **Auth shell** — centered card (shadcn login-01/03 style) with the brand mark.
- **Auth callback** — `src/app/auth/callback/route.ts` handles both
  `?code=` (PKCE / OAuth / recovery) and `?token_hash=&type=` (email OTP), then
  redirects to a validated same-origin `next` path.
- **Profile name** — `/profile`. Updates Supabase `user_metadata.full_name` and
  the mirrored `public.users.full_name`.

## App shell (`src/components/app`)

- Collapsible icon sidebar (shadcn `Sidebar`, `collapsible="icon"`), mobile
  sheet, keyboard toggle.
- Nav: Dashboard, Upload Video, My Library, Data Dictionary; account: Profile.
- Footer user menu with avatar, profile link and sign out.
- Sticky header with breadcrumbs derived from the URL, plus a light/dark toggle.
- Active nav item is derived from the pathname (`isActivePath`).

## Dashboard — `/dashboard`

- Greeting with the user's first name.
- Four counters: total videos, completed, in progress (processing + uploaded),
  storage used (sum of `sizeBytes`).
- Five most recent uploads with status badge and links to detail pages.

## Upload — `/upload`

1. Drag-and-drop or browse for a file. Accepts `video/mp4`, `video/quicktime`
   (`.mov`) and `video/webm`, up to `NEXT_PUBLIC_MAX_VIDEO_SIZE_MB` (200).
2. Client-side validation (type + size) with toast errors.
3. Title (prefilled from the filename) and optional description.
4. `createUploadTargetAction` creates a signed upload URL and a server-derived
   path (`<user-id>/<video-id>/source.<ext>`).
5. The browser PUTs the file directly to Supabase Storage over XHR, so a real
   progress bar is shown and the file never passes through Next.js.
6. `finalizeUploadAction` verifies the stored object with `info()`, creates the
   `Video` row and the three active `VideoUploadStage` rows in one transaction,
   then queues MP3 extraction after the response (`after()`).
7. The processing panel polls `tickPipelineAction` every ~3 s until the video is
   completed or failed, then shows the transcript.
8. Uploads can be cancelled mid-flight (AbortController).

Storage failures roll back the DB row; DB failures remove the orphan object.

## My Library — `/library`

- Grid of cards, newest first: status badge, completed-step count, title,
  filename, size, date.
- Client-side search (title or filename) and status filter.
- Empty state with a call to action; "no matches" state with clear filters.
- Card menu: view details, edit details, delete.
- Clicking the card (or "View details") opens `/library/[videoId]`.
- **Edit** (`EditVideoDialog`) only changes title and description. The file,
  storage path and pipeline state are untouched.
- **Delete** (`DeleteVideoDialog`) removes the source video, the extracted MP3
  (best-effort) and the video row (stages cascade).

## Video detail — `/library/[videoId]`

- Back link, title, filename and actions (edit, reprocess, delete).
- Inline video player using a one-hour signed URL.
- Status badge, upload date, description.
- Details card: file, format, size, completed steps, created/updated.
- Storage card: bucket, truncated path, "open original" signed link.
- Live `ProcessingPanel`: per-stage status, progress, worker messages and
  timestamps. It polls the FastAPI worker every ~3 s while processing, backs off
  on cold starts, and refreshes the server data on completion.
- **Transcript card** below the pipeline: full text in a scroll area, language
  badge, chunk count, copy button. Shows a spinner while transcribing and an
  explicit "No speech detected" state when STT finds none.
- **Reprocess** resets the three stages, clears the previous audio/transcript,
  and starts MP3 extraction again. It is disabled while a run is active.

## Data Dictionary — `/dictionary`

Placeholder "coming soon" page describing planned dictionary management.

## Cross-cutting

- Server actions return a discriminated `ActionResult` (`{ ok: true, data }` or
  `{ ok: false, error }`); components show toasts and inline alerts.
- Ownership is enforced in every query and action (`userId` scope), never by
  trusting the client.
- All timestamps are formatted in `src/lib/format.ts`; sizes are handled as
  strings on the client because Prisma uses `BigInt`.

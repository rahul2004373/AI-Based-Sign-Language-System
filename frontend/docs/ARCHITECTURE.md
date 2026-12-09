# Architecture

## Stack

- **Next.js 16.5** (App Router, Turbopack, Server Actions, `proxy.ts` guard).
- **React 19.3**, TypeScript, Tailwind CSS v4.
- **shadcn/ui** (radix base, `nova` preset, neutral palette) with `lucide-react`.
- **Supabase**: Auth (email/password + Google OAuth), Storage, Postgres.
- **Prisma 7.10** with `@prisma/adapter-pg` (`pg`) for the runtime connection.
- **Zod** for every server action input.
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
      actions.ts            server actions (upload, edit, delete, tick)
      queries.ts            read queries (library, detail, dashboard)
      pipeline.ts           mocked worker (advance / restart)
      schemas.ts            zod input contracts
      storage.ts            signed URLs + object removal (service role)
      components/           dropzone, stepper, cards, dialogs
      lib/                  DTOs, stage definitions, XHR upload helper
  lib/
    auth.ts                 session user, requireUser, user mirroring
    db/prisma.ts            Prisma singleton (PrismaPg adapter)
    env/{client,server}.ts  zod-validated env contracts
    supabase/{client,server,admin,session}.ts
    action-result.ts  validation.ts  constants.ts  format.ts  brand.ts
  proxy.ts                  Next 16 route guard (auth redirects)
  generated/prisma/         generated client (gitignored)
prisma/
  schema.prisma             authoritative data model
  migrations/0001_init/     initial SQL migration
supabase/sql/               bucket, storage policies, user sync trigger, RLS
docs/                       this documentation set
```

## Runtime boundaries

```
Browser ──► Next.js server ──► Supabase Postgres (Prisma / pooler)
   │              │
   │              └──► Supabase Storage (service role: signed URLs, info, remove)
   │
   └──► Supabase Storage (direct signed PUT of video bytes)
   └──► Supabase Auth (PKCE, cookies)
```

- **`proxy.ts`** refreshes cookies and redirects unauthenticated users away from
  protected routes. It is a UX layer only.
- **Pages and actions** call `requireUser()` / `getOptionalUser()`, which
  verifies the JWT with Supabase and is deduplicated per request with React
  `cache`.
- **Prisma** uses `DATABASE_URL` (Supavisor transaction pooler, port 6543).
  CLI migrations use `DIRECT_URL` via `prisma.config.ts`.
- **Storage** is private. The service-role client (`SUPABASE_SERVICE_ROLE_KEY`,
  server-only) creates signed upload/download URLs and deletes objects. The
  browser never sees the service key.

## Data model

`User (id = auth.users.id) 1─* Video 1─* VideoUploadStage`

- `Video.sizeBytes` is `BigInt`; `toVideoDTO` converts it to a string because
  BigInt cannot cross the Server → Client boundary.
- Stages are unique per `(videoId, stageKey)` and `(videoId, stageOrder)`.
- Deleting a video cascades to stages and (in the app) removes the object.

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
   size/MIME, then creates the video + 5 stages in one Prisma transaction.
   On failure the object is removed.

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

- Every action returns `ActionResult<T>` (`src/lib/action-result.ts`).
- Zod failures return the first human-readable issue
  (`src/lib/validation.ts`).
- Unexpected errors are logged server-side and surfaced as `GENERIC_ERROR`.
- Toasts confirm success/failure; dialogs additionally show inline errors.
- Env is validated lazily so `next build` can run with placeholders, while
  runtime use throws a message pointing at `docs/SUPABASE_SETUP.md`.

## Theming

`src/app/globals.css` contains the shadcn neutral palette as OKLCH custom
properties and an `@theme inline` mapping. Change the palette there; components
only use semantic tokens (`background`, `primary`, `muted`, `destructive`, …).

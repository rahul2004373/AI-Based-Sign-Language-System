# Project status

_Last updated: 2026-12-07_

A Next.js App Router frontend for the AI sign-language pipeline. Uploads and the
video library are fully wired to Supabase (Auth, Storage, Postgres via Prisma).
The five-step processing pipeline is currently **mocked deterministically**; the
FastAPI worker will replace the mock without changing the UI contract.

## What is real

| Area | State |
| --- | --- |
| Email + password sign-up/sign-in | Real (Supabase Auth, server actions) |
| Google OAuth sign-in | Real (PKCE, `/auth/callback`) |
| Password reset | Real (`/forgot-password` → email link → `/reset-password`) |
| Session refresh + route guard | Real (`src/proxy.ts` + `@supabase/ssr`) |
| Video upload (200 MB, mp4/mov/webm) | Real (signed upload URL → browser PUT → finalize action) |
| My Library (list, search, filter) | Real (Prisma, per-user scoping) |
| Edit title/description | Real (video file is never modified) |
| Delete video | Real (DB row + storage object) |
| Dashboard counters | Real (Prisma groupBy) |
| Profile name update | Real (Supabase user metadata + `public.users`) |
| 5-stage pipeline | **Mocked** — see `docs/PIPELINE_MOCK.md` |
| Data Dictionary page | Coming soon |

## Setup checklist

The Supabase project URL and **publishable** key are already filled in and were
verified against the live project (Auth settings + REST respond). The service
role key, database password and the SQL setup are still missing.

1. ~~Create a Supabase project and copy the values from _Project Settings → API_
   into `.env.local` (see `.env.example`).~~ Partially done: URL + publishable
   key are set; `SUPABASE_SERVICE_ROLE_KEY` is still a placeholder.
2. Paste the database password into `DATABASE_URL` (transaction pooler, port
   6543) and `DIRECT_URL` (session pooler/direct, port 5432). The project ref
   and `aws-0-ap-northeast-1` host were verified.
3. Run the Prisma migration: `npm run db:migrate`.
4. Run the SQL files in order in the Supabase SQL editor (or with
   `npx prisma db execute --file ...`):
   - `supabase/sql/001_storage_bucket.sql`
   - `supabase/sql/002_storage_policies.sql`
   - `supabase/sql/003_users_sync.sql`
   - `supabase/sql/004_table_rls.sql`
5. Auth → URL configuration: set Site URL to the app URL and add
   `<app-url>/auth/callback` to the redirect allow list.
6. Auth → Providers: Google is currently **disabled** on the project; enable it
   and paste the OAuth client id/secret from Google Cloud Console (authorised
   redirect URI: `https://<project-ref>.supabase.co/auth/v1/callback`).
7. Email confirmation is currently **enabled** (`mailer_autoconfirm: false`).
   Confirm signup emails, or disable "Confirm email" for local development.
8. `npm run dev` and sign up.

Full instructions: `docs/SUPABASE_SETUP.md`.

## Known limitations / next steps

- **No live credentials in this repo.** Auth, storage and DB paths are
  untested against a real project; they are type-checked and build-clean only.
- **Pipeline is a clock-based mock.** Stages advance while a client polls
  `tickPipelineAction`; there is no background job. Replace with the FastAPI
  worker (see `docs/PIPELINE_MOCK.md`).
- **No pagination.** `listVideosForUser` returns every video. Add cursor
  pagination when a library grows beyond a few hundred rows.
- **Delete is DB-first-ish.** The storage object is removed best-effort before
  the row delete; a storage failure is logged but does not block the delete.
- **200 MB is also the Supabase plan limit** (free tier). Increase
  `next.config.ts` `serverActions.bodySizeLimit` only if you stop using direct
  signed uploads — the current flow never sends file bytes through Next.js.
- **3 high-severity npm audit findings** were present at install time and were
  not force-fixed. Re-check with `npm audit` before deploying.
- Generated Prisma client lives in `src/generated/prisma` and is gitignored;
  `postinstall` runs `prisma generate`.

## Documentation map

| File | Purpose |
| --- | --- |
| `docs/PROJECT_STATUS.md` | This file — current state and checklist |
| `docs/FEATURES.md` | What every screen and action does |
| `docs/ARCHITECTURE.md` | Folder map, data flow, security boundaries |
| `docs/PIPELINE_MOCK.md` | How the mocked pipeline works and how to replace it |
| `docs/SUPABASE_SETUP.md` | Step-by-step Supabase configuration |

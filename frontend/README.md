# SignFlow — AI sign-language frontend

Web frontend for the AI sign-language pipeline. Users upload a spoken-language
video, the app stores it in Supabase Storage, and a FastAPI worker processes it
through three real stages:

1. Upload successful
2. Converted to MP3 (FFmpeg)
3. Speech to text (Sarvam AI)

The finished transcript is shown on the upload screen and on the video detail
page. Uploads, authentication, the library and processing are all wired to live
services.

## Stack

Next.js 16 (App Router, Server Actions) · React 19 · TypeScript · Tailwind CSS v4
· shadcn/ui · Supabase (Auth, Storage, Postgres) · Prisma 7 · Zod · sonner

## Quick start

```bash
npm install                  # also runs prisma generate
cp .env.example .env.local   # fill in your Supabase + FastAPI values
npm run db:migrate           # create tables (uses DIRECT_URL)
npm run dev                  # http://localhost:3000
```

Then run the SQL files in `supabase/sql/` (buckets, storage policies, user sync
trigger, RLS, worker columns). Full instructions:
[`docs/SUPABASE_SETUP.md`](docs/SUPABASE_SETUP.md).

The app builds with placeholder credentials, but sign-in, uploads and processing
will fail until real values are supplied.

## Scripts

| Script | Description |
| --- | --- |
| `npm run dev` | Start the dev server (Turbopack) |
| `npm run build` | Production build |
| `npm run start` | Serve the production build |
| `npm run lint` | ESLint |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run db:generate` | Regenerate the Prisma client |
| `npm run db:migrate` | Apply committed migrations (`migrate deploy`) |
| `npm run db:status` | Migration status |
| `npm run db:studio` | Prisma Studio |
| `npm run db:validate` | Validate `schema.prisma` |

## What each page does

- `/dashboard` — counters and recent uploads.
- `/upload` — drag-and-drop upload with progress, live pipeline and transcript.
- `/library` — all videos, search/filter, edit details, delete.
- `/library/[videoId]` — player, live pipeline, transcript, metadata, reprocess.
- `/dictionary` — coming soon.
- `/profile` — account details and display name.
- `/login`, `/signup`, `/forgot-password`, `/reset-password` — auth.

See [`docs/FEATURES.md`](docs/FEATURES.md) for detail.

## Project structure

```
src/app          routes (auth group, app group, callback route)
src/components   app shell + shadcn/ui
src/features     auth and video domains (actions, queries, components, worker client)
src/lib          env, supabase clients, prisma, auth helpers, utils
prisma           schema + initial migration
supabase/sql     buckets, storage policies, user sync, RLS, worker columns
docs             project status, features, architecture, pipeline, setup
```

## Documentation

- [`docs/PROJECT_STATUS.md`](docs/PROJECT_STATUS.md) — current state, setup
  checklist, known limitations.
- [`docs/FEATURES.md`](docs/FEATURES.md) — every screen and action.
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — data flow and boundaries.
- [`docs/PIPELINE.md`](docs/PIPELINE.md) — worker API, polling, transcript flow.
- [`docs/SUPABASE_SETUP.md`](docs/SUPABASE_SETUP.md) — step-by-step setup.

## Theming

The palette lives in `src/app/globals.css` as OKLCH custom properties plus an
`@theme inline` mapping (shadcn neutral by default). Components only use
semantic tokens, so changing the palette there re-themes the whole app.

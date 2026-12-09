# SignFlow — AI sign-language frontend

Web frontend for the AI sign-language pipeline. Users upload a spoken-language
video, the app stores it in Supabase Storage, and a five-step pipeline converts
it to a signed video:

1. Upload successful
2. Converted to MP3
3. Speech to text
4. Mapped dictionary
5. Generating video

Uploads, authentication and the video library are real; the pipeline itself is
currently mocked while the FastAPI worker is being built.

## Stack

Next.js 16 (App Router, Server Actions) · React 19 · TypeScript · Tailwind CSS v4
· shadcn/ui · Supabase (Auth, Storage, Postgres) · Prisma 7 · Zod · sonner

## Quick start

```bash
npm install                  # also runs prisma generate
cp .env.example .env.local   # fill in your Supabase project values
npm run db:migrate           # create tables (uses DIRECT_URL)
npm run dev                  # http://localhost:3000
```

Then run the SQL files in `supabase/sql/` (bucket, storage policies, user sync
trigger, RLS). Full instructions: [`docs/SUPABASE_SETUP.md`](docs/SUPABASE_SETUP.md).

The app builds with placeholder credentials, but sign-in and uploads will fail
until real values are supplied.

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
- `/upload` — drag-and-drop upload with progress and the live pipeline stepper.
- `/library` — all videos, search/filter, edit details, delete.
- `/library/[videoId]` — player, pipeline status, metadata, run again.
- `/dictionary` — coming soon.
- `/profile` — account details and display name.
- `/login`, `/signup`, `/forgot-password`, `/reset-password` — auth.

See [`docs/FEATURES.md`](docs/FEATURES.md) for detail.

## Project structure

```
src/app          routes (auth group, app group, callback route)
src/components   app shell + shadcn/ui
src/features     auth and video domains (actions, queries, components)
src/lib          env, supabase clients, prisma, auth helpers, utils
prisma           schema + initial migration
supabase/sql     bucket, storage policies, user sync, RLS
docs             project status, features, architecture, mock pipeline, setup
```

## Documentation

- [`docs/PROJECT_STATUS.md`](docs/PROJECT_STATUS.md) — current state, what is
  mocked, setup checklist, known limitations.
- [`docs/FEATURES.md`](docs/FEATURES.md) — every screen and action.
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — data flow and boundaries.
- [`docs/PIPELINE_MOCK.md`](docs/PIPELINE_MOCK.md) — how the mock works and how
  to swap in the FastAPI worker.
- [`docs/SUPABASE_SETUP.md`](docs/SUPABASE_SETUP.md) — step-by-step setup.

## Theming

The palette lives in `src/app/globals.css` as OKLCH custom properties plus an
`@theme inline` mapping (shadcn neutral by default). Components only use
semantic tokens, so changing the palette there re-themes the whole app.

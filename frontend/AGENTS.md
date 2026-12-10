<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

<!-- BEGIN:project-rules (hand-written; keep this block) -->

## Project context

AI sign-language pipeline frontend. Read `docs/PROJECT_STATUS.md` first, then
`docs/ARCHITECTURE.md`. Do not modify `../ml-backend` or `../notebooks`.

- **Data model**: `prisma/schema.prisma` is authoritative and was supplied by
  the user — do not rename fields, enums or the generator output path. The
  Prisma client is generated to `src/generated/prisma` (gitignored).
- **Supabase**: Auth + Storage + Postgres. Browser uploads go directly to
  Storage through a server-generated signed URL; never send file bytes through
  a Server Action. The service role key is server-only.
- **Ownership**: every query/action must scope by `userId`. `proxy.ts` is only a
  redirect layer, never the security boundary.
- **Pipeline**: real, three active stages (`UPLOAD_SUCCESSFUL`,
  `CONVERTED_TO_MP3`, `SPEECH_TO_TEXT`) driven by the FastAPI worker. Server
  Actions call it with the user's Supabase access token; never mock it or move
  the token to the browser. See `docs/PIPELINE.md` before changing it.
- **Env**: validated lazily so `next build` passes with placeholders. Add new
  variables to `.env.example`, `src/lib/env/{client,server}.ts` and the docs.
- **Theming**: palette lives only in `src/app/globals.css`; use semantic tokens.
- **Server actions** return `ActionResult<T>` from `src/lib/action-result.ts`
  and validate input with Zod from `src/features/*/schemas.ts`.
- **Before finishing**: run `npm run typecheck`, `npm run lint` and
  `npm run build`.

<!-- END:project-rules -->

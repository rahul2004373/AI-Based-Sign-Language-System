-- ---------------------------------------------------------------------------
-- 001 · Storage bucket for uploaded source videos
-- ---------------------------------------------------------------------------
-- Run this in the Supabase SQL Editor (or `supabase db execute`).
-- Safe to re-run: the INSERT is an upsert.
--
-- Keep these values in sync with src/lib/constants.ts and .env.example:
--   bucket name       user-videos
--   max size          200 MB = 200 * 1024 * 1024 = 209715200 bytes
--   MIME types        video/mp4, video/quicktime (MOV), video/webm
-- ---------------------------------------------------------------------------

insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'user-videos',
  'user-videos',
  false,
  209715200,
  array['video/mp4', 'video/quicktime', 'video/webm']
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- The bucket is private: the app reads/writes through the service role on the
-- server and hands the browser short-lived signed URLs. See 002 for the
-- per-user policies that apply if you ever use the anon key directly.

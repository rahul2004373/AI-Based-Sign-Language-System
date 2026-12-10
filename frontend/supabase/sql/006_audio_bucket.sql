-- ---------------------------------------------------------------------------
-- 006 · Storage bucket for extracted MP3 audio
-- ---------------------------------------------------------------------------
-- The FastAPI worker writes `<user-id>/<video-id>/audio.mp3` here after
-- extracting audio from the source video.
--
-- Run this in the Supabase SQL Editor. Safe to re-run: the INSERT is an upsert.
--
-- Keep the bucket name in sync with SUPABASE_AUDIO_BUCKET in .env.example.
-- The worker uses the service role, so the policies below are defence in depth.
-- ---------------------------------------------------------------------------

insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'user-audio',
  'user-audio',
  false,
  null,
  array['audio/mpeg', 'audio/mp3']
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Users can read their own audio" on storage.objects;
create policy "Users can read their own audio"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'user-audio'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

drop policy if exists "Users can delete their own audio" on storage.objects;
create policy "Users can delete their own audio"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'user-audio'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

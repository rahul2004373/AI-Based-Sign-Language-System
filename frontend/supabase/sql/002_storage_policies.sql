-- ---------------------------------------------------------------------------
-- 002 · Storage policies
-- ---------------------------------------------------------------------------
-- Uploads in this app go through a server-generated signed upload URL that is
-- backed by the service role, so these policies are defence in depth rather
-- than the primary mechanism. They guarantee that even a direct anon-key
-- client can only touch objects inside its own `<auth.uid()>/...` folder.
--
-- Object layout (created by src/features/videos/actions.ts):
--   user-videos/<user-id>/<video-id>/source.<ext>
-- ---------------------------------------------------------------------------

drop policy if exists "Users can read their own videos" on storage.objects;
create policy "Users can read their own videos"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'user-videos'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

drop policy if exists "Users can upload their own videos" on storage.objects;
create policy "Users can upload their own videos"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'user-videos'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

drop policy if exists "Users can update their own videos" on storage.objects;
create policy "Users can update their own videos"
on storage.objects
for update
to authenticated
using (
  bucket_id = 'user-videos'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
)
with check (
  bucket_id = 'user-videos'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

drop policy if exists "Users can delete their own videos" on storage.objects;
create policy "Users can delete their own videos"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'user-videos'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

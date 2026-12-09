-- ---------------------------------------------------------------------------
-- 004 · Row Level Security for application tables
-- ---------------------------------------------------------------------------
-- The Next.js server talks to Postgres with Prisma over the pooler using the
-- database password, which bypasses RLS. These policies protect the data if
-- it is ever reached with the anon/authenticated Supabase client instead.
--
-- Run after the Prisma migration (0001_init) has created the tables.
-- ---------------------------------------------------------------------------

alter table public.users enable row level security;
alter table public.videos enable row level security;
alter table public.video_upload_stages enable row level security;

-- ---------------------------------------------------------------------------
-- users: a signed-in user can read and update only their own row.
-- ---------------------------------------------------------------------------
drop policy if exists "Users can read their own profile" on public.users;
create policy "Users can read their own profile"
on public.users
for select
to authenticated
using (id = (select auth.uid()));

drop policy if exists "Users can update their own profile" on public.users;
create policy "Users can update their own profile"
on public.users
for update
to authenticated
using (id = (select auth.uid()))
with check (id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- videos: full CRUD, scoped to the owner.
-- ---------------------------------------------------------------------------
drop policy if exists "Users can read their own videos" on public.videos;
create policy "Users can read their own videos"
on public.videos
for select
to authenticated
using (user_id = (select auth.uid()));

drop policy if exists "Users can insert their own videos" on public.videos;
create policy "Users can insert their own videos"
on public.videos
for insert
to authenticated
with check (user_id = (select auth.uid()));

drop policy if exists "Users can update their own videos" on public.videos;
create policy "Users can update their own videos"
on public.videos
for update
to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

drop policy if exists "Users can delete their own videos" on public.videos;
create policy "Users can delete their own videos"
on public.videos
for delete
to authenticated
using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- video_upload_stages: visible/writable only through a video the user owns.
-- ---------------------------------------------------------------------------
drop policy if exists "Users can read stages of their own videos" on public.video_upload_stages;
create policy "Users can read stages of their own videos"
on public.video_upload_stages
for select
to authenticated
using (
  exists (
    select 1
    from public.videos v
    where v.id = video_upload_stages.video_id
      and v.user_id = (select auth.uid())
  )
);

drop policy if exists "Users can insert stages of their own videos" on public.video_upload_stages;
create policy "Users can insert stages of their own videos"
on public.video_upload_stages
for insert
to authenticated
with check (
  exists (
    select 1
    from public.videos v
    where v.id = video_upload_stages.video_id
      and v.user_id = (select auth.uid())
  )
);

drop policy if exists "Users can update stages of their own videos" on public.video_upload_stages;
create policy "Users can update stages of their own videos"
on public.video_upload_stages
for update
to authenticated
using (
  exists (
    select 1
    from public.videos v
    where v.id = video_upload_stages.video_id
      and v.user_id = (select auth.uid())
  )
)
with check (
  exists (
    select 1
    from public.videos v
    where v.id = video_upload_stages.video_id
      and v.user_id = (select auth.uid())
  )
);

drop policy if exists "Users can delete stages of their own videos" on public.video_upload_stages;
create policy "Users can delete stages of their own videos"
on public.video_upload_stages
for delete
to authenticated
using (
  exists (
    select 1
    from public.videos v
    where v.id = video_upload_stages.video_id
      and v.user_id = (select auth.uid())
  )
);

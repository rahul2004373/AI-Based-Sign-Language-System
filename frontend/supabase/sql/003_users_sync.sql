-- ---------------------------------------------------------------------------
-- 003 · Mirror auth.users -> public.users
-- ---------------------------------------------------------------------------
-- The Prisma schema stores application users in `public.users` with the same
-- UUID as Supabase `auth.users.id`. This trigger keeps the two in sync for
-- every sign-up and email/name change.
--
-- The app also calls `ensureUserRecord()` after sign-in, so the app still
-- works if this trigger has not been installed yet (just less immediately).
--
-- Requires the tables from the Prisma migration to exist first:
--   npm run db:migrate
-- ---------------------------------------------------------------------------

create or replace function public.handle_auth_user_sync()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  derived_email text;
  derived_name text;
begin
  derived_email := coalesce(
    nullif(new.email, ''),
    'user-' || left(new.id::text, 8) || '@users.noreply.local'
  );

  derived_name := coalesce(
    nullif(new.raw_user_meta_data ->> 'full_name', ''),
    nullif(new.raw_user_meta_data ->> 'name', '')
  );

  insert into public.users (id, email, full_name, created_at, updated_at)
  values (new.id, derived_email, derived_name, now(), now())
  on conflict (id) do update
  set
    email = excluded.email,
    full_name = coalesce(excluded.full_name, public.users.full_name),
    updated_at = now();

  return new;
end;
$$;

drop trigger if exists on_auth_user_synced on auth.users;

create trigger on_auth_user_synced
after insert or update of email, raw_user_meta_data on auth.users
for each row
execute function public.handle_auth_user_sync();

-- EngageX — Supabase schema for approval-gated login.
-- Run this in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- Safe to run again: table / policy / trigger creation is idempotent.

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  x_username text not null default '',
  approved boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

-- A user can read only their own profile row.
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
  on public.profiles for select
  using (auth.uid() = id);

-- A user can update only their own profile row
-- (for example to change their X username later).
drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update
  using (auth.uid() = id);

-- The trigger runs as the database owner (security definer) so it can
-- write the profile row right when the auth user is created. The X
-- username comes from the sign-up metadata; approved stays false until
-- the owner turns it on in Table Editor -> profiles.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, x_username)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'x_username', '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

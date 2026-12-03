-- EngageX — cloud sync for per-user app data (free tier).
-- Run this in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- Safe to run again: table / policy creation is idempotent.
-- One row per (user, localStorage key): the app mirrors its local data
-- (groups, analyzer batches, comment queue, schedule checks, plans,
-- providers, language, popup flag, API keys) into this table so the
-- same account on two devices shows the same work. The data is tiny
-- (a few kilobytes per user) — the free tier is plenty.
-- Row Level Security: a user can only read, insert, update and delete
-- rows whose user_id is their own id. The app never touches another
-- user's rows.

create table if not exists public.user_data (
  user_id uuid not null references auth.users (id) on delete cascade,
  data_key text not null,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, data_key)
);

alter table public.user_data enable row level security;

-- A user can read only their own synced rows.
drop policy if exists "user_data_select_own" on public.user_data;
create policy "user_data_select_own"
  on public.user_data for select
  using (auth.uid() = user_id);

-- A user can insert only rows for themself.
drop policy if exists "user_data_insert_own" on public.user_data;
create policy "user_data_insert_own"
  on public.user_data for insert
  with check (auth.uid() = user_id);

-- A user can update only their own rows, and cannot move a row to
-- another user.
drop policy if exists "user_data_update_own" on public.user_data;
create policy "user_data_update_own"
  on public.user_data for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- A user can delete only their own rows.
drop policy if exists "user_data_delete_own" on public.user_data;
create policy "user_data_delete_own"
  on public.user_data for delete
  using (auth.uid() = user_id);

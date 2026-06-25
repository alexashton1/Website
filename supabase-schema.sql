-- ---------------------------------------------------------------
-- Steamer: accounts + horse tracker schema for Supabase
-- ---------------------------------------------------------------
-- Run this once in your Supabase project's SQL editor
-- (Dashboard -> SQL Editor -> New query -> paste -> Run).
--
-- Accounts themselves are handled by Supabase's built-in `auth.users`
-- table — you don't create that, it already exists. This file just
-- adds the one table the horse tracker needs, plus a log of which
-- notifications have already been sent so people don't get emailed
-- twice for the same run.
-- ---------------------------------------------------------------

create extension if not exists pgcrypto; -- for gen_random_uuid()

create table if not exists public.tracked_horses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  horse_name text not null,
  created_at timestamptz not null default now()
);

create index if not exists tracked_horses_user_idx on public.tracked_horses (user_id);
create index if not exists tracked_horses_name_idx on public.tracked_horses (lower(horse_name));

create table if not exists public.notifications_sent (
  id uuid primary key default gen_random_uuid(),
  tracked_horse_id uuid not null references public.tracked_horses(id) on delete cascade,
  race_date date not null,
  course text not null,
  race_time text not null,
  sent_at timestamptz not null default now(),
  unique (tracked_horse_id, race_date, course, race_time)
);

-- ---------------------------------------------------------------
-- Row Level Security: every user can only ever see/edit their own
-- tracked horses. The notification job (scripts/check-tracked-horses.js)
-- uses the service-role key, which bypasses RLS entirely — that's
-- expected and is why that key must NEVER be used in frontend code,
-- only as a GitHub Actions secret.
-- ---------------------------------------------------------------

alter table public.tracked_horses enable row level security;
alter table public.notifications_sent enable row level security;

create policy "Users manage their own tracked horses"
  on public.tracked_horses
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can view their own notification history"
  on public.notifications_sent
  for select
  using (
    exists (
      select 1 from public.tracked_horses th
      where th.id = tracked_horse_id and th.user_id = auth.uid()
    )
  );

-- No insert/update/delete policy is defined for notifications_sent for
-- regular users — only the service role (which bypasses RLS) writes to
-- this table. That's intentional: it's a server-side log, not something
-- the frontend should ever write to directly.

-- Phase 2, migration 1 of 3: shared trigger helper, profiles, new-user bootstrap.
-- Design: docs/05-database.md sections 5.1-5.3.

-- Sets the pull cursor on every insert/update of a synced table. clock_timestamp() (not now()) so two
-- rows written in one transaction still get distinct, increasing cursors.
create or replace function public.tg_set_server_updated_at() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.server_updated_at := clock_timestamp();
  return new;
end
$$;

create table public.profiles (
  id                      uuid primary key references auth.users (id) on delete cascade,
  display_name            text check (char_length(display_name) <= 80),
  avatar_path             text,
  timezone                text not null default 'UTC',
  locale                  text not null default 'en',
  plan                    text not null default 'free' check (plan in ('free', 'pro')),
  onboarding_completed_at timestamptz,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy profiles_select_own on public.profiles
  for select to authenticated using (id = (select auth.uid()));
create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- Clients may read their row and update only these columns. `plan` is server-controlled (doc 05 5.2).
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (display_name, avatar_path, timezone, locale, onboarding_completed_at, updated_at)
  on public.profiles to authenticated;

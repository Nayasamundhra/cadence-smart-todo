-- Phase 2, migration 3 of 3: server-side tables (not mirrored on device) and the new-user bootstrap.
-- Design: docs/05-database.md section 5.2 "Server-side tables" and 5.3.
-- Access model: the owner may select their rows; writes come from the service role or from SECURITY
-- DEFINER functions, except where a table's comment says otherwise. Every table has RLS enabled.

create table public.user_sync_state (                        -- Realtime "pull now" signal
  user_id        uuid primary key references auth.users (id) on delete cascade,
  last_change_at timestamptz not null default now()
);

create table public.processed_mutations (                    -- idempotency for sync_push
  mutation_id  uuid primary key,
  user_id      uuid not null references auth.users (id) on delete cascade,
  processed_at timestamptz not null default now()
);
create index processed_mutations_age_idx on public.processed_mutations (processed_at);

create table public.push_devices (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users (id) on delete cascade,
  expo_push_token text not null unique,
  platform        text not null check (platform in ('ios', 'android')),
  device_name     text,
  app_version     text,
  last_synced_at  timestamptz,
  last_seen_at    timestamptz not null default now(),
  disabled_at     timestamptz
);
create index push_devices_user_idx on public.push_devices (user_id) where disabled_at is null;

create table public.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  type       text not null check (type in ('task_reminder', 'due_soon', 'overdue_digest', 'habit_reminder',
                                           'daily_plan', 'evening_review', 'weekly_report', 'ai_suggestion')),
  title      text not null,
  body       text not null,
  data       jsonb not null default '{}',
  dedupe_key text not null,
  read_at    timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, dedupe_key)
);
create index notifications_feed_idx on public.notifications (user_id, created_at desc);

create table public.ai_models (
  id                   text primary key,
  provider             text not null,
  model_id             text not null,
  tier                 text not null check (tier in ('fast', 'smart')),
  enabled              boolean not null default true,
  priority             int not null default 100,
  supports_tools       boolean not null default true,
  supports_json_schema boolean not null default true,
  input_price_per_mtok  numeric(10, 4),                        -- fill from the provider's pricing page
  output_price_per_mtok numeric(10, 4),
  max_output_tokens    int not null default 4096
);

create table public.ai_conversations (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  title      text,
  summary    text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index ai_conversations_user_idx on public.ai_conversations (user_id, updated_at desc) where deleted_at is null;

create table public.ai_messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.ai_conversations (id) on delete cascade,
  user_id         uuid not null references auth.users (id) on delete cascade,
  role            text not null check (role in ('user', 'assistant', 'tool')),
  content         jsonb not null,
  model           text,
  created_at      timestamptz not null default now()
);
create index ai_messages_conv_idx on public.ai_messages (conversation_id, created_at);

create table public.ai_proposals (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users (id) on delete cascade,
  conversation_id uuid references public.ai_conversations (id) on delete set null,
  capability      text not null,
  title           text not null,
  rationale       text,
  operations      jsonb not null,
  status          text not null default 'pending'
                  check (status in ('pending', 'applied', 'partially_applied', 'dismissed', 'expired', 'undone')),
  resolution      jsonb,
  created_at      timestamptz not null default now(),
  expires_at      timestamptz not null default now() + interval '24 hours',
  resolved_at     timestamptz
);
create index ai_proposals_user_idx on public.ai_proposals (user_id, created_at desc);

create table public.ai_usage_events (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users (id) on delete cascade,
  request_id    uuid not null,
  capability    text not null,
  provider      text not null,
  model         text not null,
  input_tokens  int not null default 0,
  output_tokens int not null default 0,
  cached_tokens int not null default 0,
  cost_usd      numeric(12, 6),
  latency_ms    int,
  status        text not null check (status in ('ok', 'error', 'fallback', 'invalid_output', 'cancelled')),
  error_code    text,
  created_at    timestamptz not null default now()
);
create index ai_usage_user_month_idx on public.ai_usage_events (user_id, created_at);

create table public.ai_memories (
  id                     uuid primary key default gen_random_uuid(),
  user_id                uuid not null references auth.users (id) on delete cascade,
  kind                   text not null check (kind in ('preference', 'fact', 'pattern')),
  content                text not null check (char_length(content) <= 300),
  source_conversation_id uuid references public.ai_conversations (id) on delete set null,
  created_at             timestamptz not null default now(),
  last_used_at           timestamptz
);

create table public.ai_suggestions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  type       text not null,
  payload    jsonb not null,
  dedupe_key text not null,
  status     text not null default 'new' check (status in ('new', 'shown', 'acted', 'dismissed')),
  created_at timestamptz not null default now(),
  unique (user_id, dedupe_key)
);

create table public.daily_stats (
  user_id           uuid not null references auth.users (id) on delete cascade,
  stat_date         date not null,
  tasks_created     int not null default 0,
  tasks_completed   int not null default 0,
  completed_on_time int not null default 0,
  completed_late    int not null default 0,
  overdue_open      int not null default 0,
  planned_count     int not null default 0,
  planned_done      int not null default 0,
  habits_due        int not null default 0,
  habits_done       int not null default 0,
  by_priority       jsonb not null default '{}',
  by_project        jsonb not null default '{}',
  by_hour           jsonb not null default '{}',
  primary key (user_id, stat_date)
);

create table public.weekly_reports (
  user_id        uuid not null references auth.users (id) on delete cascade,
  week_start     date not null,
  data           jsonb not null,
  summary        text,
  summary_source text check (summary_source in ('ai', 'template')),
  generated_at   timestamptz not null default now(),
  primary key (user_id, week_start)
);

create table public.goal_progress_snapshots (
  goal_id       uuid not null references public.goals (id) on delete cascade,
  user_id       uuid not null references auth.users (id) on delete cascade,
  snapshot_date date not null,
  progress      smallint not null check (progress between 0 and 100),
  primary key (goal_id, snapshot_date)
);

create table public.rate_limit_counters (                    -- no client access
  user_id      uuid not null,
  bucket       text not null,
  window_start timestamptz not null,
  count        int not null default 0,
  primary key (user_id, bucket, window_start)
);

-- ---------------------------------------------------------------------------------------------------
-- RLS. Start closed: enable RLS, take every privilege away from the client roles, then give back
-- exactly what the blueprint allows. A table without a policy for an operation denies it.
-- ---------------------------------------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array[
    'user_sync_state', 'processed_mutations', 'push_devices', 'notifications', 'ai_models',
    'ai_conversations', 'ai_messages', 'ai_proposals', 'ai_usage_events', 'ai_memories',
    'ai_suggestions', 'daily_stats', 'weekly_reports', 'goal_progress_snapshots', 'rate_limit_counters'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;

  -- Owner may select their own rows.
  foreach t in array array[
    'user_sync_state', 'processed_mutations', 'push_devices', 'notifications', 'ai_conversations',
    'ai_messages', 'ai_proposals', 'ai_usage_events', 'ai_memories', 'ai_suggestions', 'daily_stats',
    'weekly_reports', 'goal_progress_snapshots'
  ] loop
    execute format('grant select on public.%I to authenticated', t);
    execute format(
      'create policy %I on public.%I for select to authenticated using (user_id = (select auth.uid()))',
      t || '_select_own', t);
  end loop;
end
$$;

-- Config: every signed-in user may read the model list.
grant select on public.ai_models to authenticated;
create policy ai_models_select on public.ai_models for select to authenticated using (true);

-- processed_mutations: owner may also insert (sync_push runs as the user).
grant insert on public.processed_mutations to authenticated;
create policy processed_mutations_insert_own on public.processed_mutations
  for insert to authenticated with check (user_id = (select auth.uid()));

-- notifications: owner may mark read, nothing else.
grant update (read_at) on public.notifications to authenticated;
create policy notifications_update_own on public.notifications
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- ai_memories: owner may delete ("what the assistant remembers").
grant delete on public.ai_memories to authenticated;
create policy ai_memories_delete_own on public.ai_memories
  for delete to authenticated using (user_id = (select auth.uid()));

-- ai_suggestions: owner may change the status (shown / acted / dismissed), nothing else.
grant update (status) on public.ai_suggestions to authenticated;
create policy ai_suggestions_update_own on public.ai_suggestions
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- rate_limit_counters: RLS on, no policy, no grant: only the service role reaches it.

-- Realtime: user_sync_state is the "something changed, pull now" signal (carries no task data).
alter publication supabase_realtime add table public.user_sync_state;

-- ---------------------------------------------------------------------------------------------------
-- New-user bootstrap: profile, default preferences, sync-state row.
-- ---------------------------------------------------------------------------------------------------

create function public.handle_new_user() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, left(nullif(new.raw_user_meta_data ->> 'name', ''), 80));

  insert into public.user_preferences (id, user_id) values (new.id, new.id);
  insert into public.user_sync_state (user_id) values (new.id);
  return new;
end
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Phase 2, migration 2 of 3: every synced (mirrored on device) table, in dependency order.
-- Design: docs/05-database.md sections 5.1-5.2. Each table starts with the SYNC_COLS columns; the
-- SYNC_SETUP block (pull index, cursor trigger, RLS, owner policy) is applied to all of them at the end.
-- Position columns use COLLATE "C" so fractional-index keys sort the same here and in SQLite.

-- ---------------------------------------------------------------------------------------------------
-- Preferences and organisation
-- ---------------------------------------------------------------------------------------------------

create table public.user_preferences (                       -- id = user_id
  id                          uuid primary key,
  user_id                     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at                  timestamptz not null default now(),
  updated_at                  timestamptz not null default now(),
  server_updated_at           timestamptz not null default clock_timestamp(),
  deleted_at                  timestamptz,
  unique (id, user_id),
  theme                       text not null default 'system' check (theme in ('system', 'light', 'dark')),
  reduce_motion               boolean not null default false,
  haptics_enabled             boolean not null default true,
  week_start                  smallint not null default 1 check (week_start in (0, 1, 6)),
  work_start                  time not null default '09:00',
  work_end                    time not null default '18:00',
  work_days                   smallint[] not null default '{1,2,3,4,5}',
  energy_peak                 text not null default 'morning' check (energy_peak in ('morning', 'afternoon', 'evening')),
  default_reminder_offset_min int,
  default_project_id          uuid,
  daily_plan_time             time not null default '08:00',
  evening_review_time         time not null default '20:00',
  weekly_report_dow           smallint not null default 1,
  quiet_start                 time,
  quiet_end                   time,
  notif                       jsonb not null default '{"task_reminder":true,"habit_reminder":true,"daily_plan":true,"weekly_report":true,"due_soon":false,"overdue_digest":false,"evening_review":false,"ai_suggestion":false}',
  ai_enabled                  boolean not null default true,
  ai_context_level            text not null default 'full' check (ai_context_level in ('full', 'titles', 'off')),
  ai_memory_enabled           boolean not null default true,
  ai_model_tier               text not null default 'auto' check (ai_model_tier in ('auto', 'fast', 'smart')),
  ai_muted_suggestions        text[] not null default '{}',
  voice_enabled               boolean not null default true,
  voice_locale                text not null default 'en-US',
  check (id = user_id),
  check (work_end > work_start)
);

create table public.workspaces (
  id                uuid primary key,
  user_id           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  server_updated_at timestamptz not null default clock_timestamp(),
  deleted_at        timestamptz,
  unique (id, user_id),
  name              text not null check (char_length(name) between 1 and 60),
  color             text not null default 'slate',
  icon              text not null default 'layers',
  position          text collate "C" not null,
  archived_at       timestamptz
);
create unique index workspaces_name_uq on public.workspaces (user_id, lower(name)) where deleted_at is null;

create table public.projects (
  id                uuid primary key,
  user_id           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  server_updated_at timestamptz not null default clock_timestamp(),
  deleted_at        timestamptz,
  unique (id, user_id),
  workspace_id      uuid not null,
  name              text not null check (char_length(name) between 1 and 120),
  description       text check (char_length(description) <= 2000),
  color             text not null default 'teal',
  icon              text not null default 'folder',
  default_view      text not null default 'list' check (default_view in ('list', 'board')),
  target_date       date,
  position          text collate "C" not null,
  archived_at       timestamptz,
  foreign key (workspace_id, user_id) references public.workspaces (id, user_id) on delete cascade
);
create index projects_ws_idx on public.projects (user_id, workspace_id) where deleted_at is null;

create table public.sections (
  id                uuid primary key,
  user_id           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  server_updated_at timestamptz not null default clock_timestamp(),
  deleted_at        timestamptz,
  unique (id, user_id),
  project_id        uuid not null,
  name              text not null check (char_length(name) between 1 and 80),
  position          text collate "C" not null,
  is_done_section   boolean not null default false,
  foreign key (project_id, user_id) references public.projects (id, user_id) on delete cascade
);

create table public.categories (
  id                uuid primary key,
  user_id           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  server_updated_at timestamptz not null default clock_timestamp(),
  deleted_at        timestamptz,
  unique (id, user_id),
  name              text not null check (char_length(name) between 1 and 40),
  color             text not null default 'slate',
  icon              text not null default 'tag',
  position          text collate "C" not null
);
create unique index categories_name_uq on public.categories (user_id, lower(name)) where deleted_at is null;

create table public.tags (
  id                uuid primary key,
  user_id           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  server_updated_at timestamptz not null default clock_timestamp(),
  deleted_at        timestamptz,
  unique (id, user_id),
  name              text not null check (char_length(name) between 1 and 40),
  color             text not null default 'slate'
);
create unique index tags_name_uq on public.tags (user_id, lower(name)) where deleted_at is null;

create table public.saved_filters (
  id                uuid primary key,
  user_id           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  server_updated_at timestamptz not null default clock_timestamp(),
  deleted_at        timestamptz,
  unique (id, user_id),
  name              text not null check (char_length(name) between 1 and 60),
  icon              text not null default 'filter',
  definition        jsonb not null,
  position          text collate "C" not null
);

-- ---------------------------------------------------------------------------------------------------
-- Goals (declared before tasks because tasks reference them)
-- ---------------------------------------------------------------------------------------------------

create table public.goals (
  id                uuid primary key,
  user_id           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  server_updated_at timestamptz not null default clock_timestamp(),
  deleted_at        timestamptz,
  unique (id, user_id),
  workspace_id      uuid,
  title             text not null check (char_length(title) between 1 and 200),
  description       text check (char_length(description) <= 4000),
  horizon           text not null default 'short' check (horizon in ('short', 'long')),
  color             text not null default 'indigo',
  target_date       date,
  manual_progress   smallint check (manual_progress between 0 and 100),
  position          text collate "C" not null,
  completed_at      timestamptz,
  archived_at       timestamptz,
  foreign key (workspace_id, user_id) references public.workspaces (id, user_id) on delete set null (workspace_id)
);

create table public.milestones (
  id                uuid primary key,
  user_id           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  server_updated_at timestamptz not null default clock_timestamp(),
  deleted_at        timestamptz,
  unique (id, user_id),
  goal_id           uuid not null,
  title             text not null check (char_length(title) between 1 and 200),
  target_date       date,
  position          text collate "C" not null,
  completed_at      timestamptz,
  foreign key (goal_id, user_id) references public.goals (id, user_id) on delete cascade
);

-- ---------------------------------------------------------------------------------------------------
-- Tasks and their satellites
-- ---------------------------------------------------------------------------------------------------

create table public.tasks (
  id                uuid primary key,
  user_id           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  server_updated_at timestamptz not null default clock_timestamp(),
  deleted_at        timestamptz,
  unique (id, user_id),
  title             text not null check (char_length(title) between 1 and 500),
  notes             text check (char_length(notes) <= 20000),
  priority          smallint not null default 0 check (priority between 0 and 4),
  project_id        uuid,
  section_id        uuid,
  parent_task_id    uuid,
  category_id       uuid,
  goal_id           uuid,
  milestone_id      uuid,
  position          text collate "C" not null,
  due_date          date,
  due_time          time,
  due_at            timestamptz,
  planned_date      date,
  duration_min      int check (duration_min between 1 and 1440),
  rrule             text check (char_length(rrule) <= 500),
  recurrence_mode   text check (recurrence_mode in ('schedule', 'completion')),
  completed_at      timestamptz,
  archived_at       timestamptz,
  source            text not null default 'manual' check (source in ('manual', 'quick_add', 'ai', 'import')),
  check (due_time is null or due_date is not null),
  check (rrule is null or due_date is not null),
  check ((rrule is null) = (recurrence_mode is null)),
  check (parent_task_id is null or parent_task_id <> id),
  foreign key (project_id, user_id)     references public.projects (id, user_id)   on delete set null (project_id),
  foreign key (section_id, user_id)     references public.sections (id, user_id)   on delete set null (section_id),
  foreign key (parent_task_id, user_id) references public.tasks (id, user_id)      on delete cascade,
  foreign key (category_id, user_id)    references public.categories (id, user_id) on delete set null (category_id),
  foreign key (goal_id, user_id)        references public.goals (id, user_id)      on delete set null (goal_id),
  foreign key (milestone_id, user_id)   references public.milestones (id, user_id) on delete set null (milestone_id)
);
create index tasks_due_idx     on public.tasks (user_id, due_date)     where completed_at is null and deleted_at is null;
create index tasks_planned_idx on public.tasks (user_id, planned_date) where completed_at is null and deleted_at is null;
create index tasks_project_idx on public.tasks (user_id, project_id, position) where deleted_at is null;
create index tasks_parent_idx  on public.tasks (parent_task_id) where parent_task_id is not null;
create index tasks_done_idx    on public.tasks (user_id, completed_at desc) where completed_at is not null;
create index tasks_goal_idx    on public.tasks (user_id, goal_id) where goal_id is not null;

-- One level of nesting. A row whose parent itself has a parent is rejected, a task that has children
-- cannot be given a parent, and a subtask always carries its parent's project and section.
create function public.tg_tasks_subtask_rules() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  p record;
begin
  if new.parent_task_id is null then
    return new;
  end if;

  select t.parent_task_id, t.project_id, t.section_id into p
    from public.tasks t
   where t.id = new.parent_task_id and t.user_id = new.user_id;
  if not found then
    return new;   -- the composite foreign key reports the missing parent
  end if;

  if p.parent_task_id is not null then
    raise exception 'subtasks can only be one level deep' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.tasks c where c.parent_task_id = new.id and c.user_id = new.user_id) then
    raise exception 'a task that has subtasks cannot become a subtask' using errcode = 'check_violation';
  end if;

  new.project_id := p.project_id;
  new.section_id := p.section_id;
  return new;
end
$$;

create trigger tasks_subtask_rules before insert or update on public.tasks
  for each row execute function public.tg_tasks_subtask_rules();

-- When a parent moves to another project or section, its subtasks follow.
create function public.tg_tasks_propagate_to_subtasks() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.tasks
     set project_id = new.project_id, section_id = new.section_id
   where parent_task_id = new.id and user_id = new.user_id;
  return null;
end
$$;

create trigger tasks_propagate_to_subtasks after update of project_id, section_id on public.tasks
  for each row
  when (old.project_id is distinct from new.project_id or old.section_id is distinct from new.section_id)
  execute function public.tg_tasks_propagate_to_subtasks();

create table public.task_tags (                               -- id = uuidv5(task_id || tag_id), made on device
  id                uuid primary key,
  user_id           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  server_updated_at timestamptz not null default clock_timestamp(),
  deleted_at        timestamptz,
  unique (id, user_id),
  task_id           uuid not null,
  tag_id            uuid not null,
  unique (user_id, task_id, tag_id),                          -- scoped by user: a clash must not reveal another user's row
  foreign key (task_id, user_id) references public.tasks (id, user_id) on delete cascade,
  foreign key (tag_id, user_id)  references public.tags (id, user_id)  on delete cascade
);
create index task_tags_tag_idx on public.task_tags (tag_id);

create table public.task_completions (                        -- id = uuidv5(task_id || occurrence_date)
  id                uuid primary key,
  user_id           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  server_updated_at timestamptz not null default clock_timestamp(),
  deleted_at        timestamptz,
  unique (id, user_id),
  task_id           uuid not null,
  occurrence_date   date not null,
  completed_at      timestamptz not null,
  was_on_time       boolean,
  priority          smallint not null,
  project_id        uuid,
  category_id       uuid,
  unique (user_id, task_id, occurrence_date),
  foreign key (task_id, user_id) references public.tasks (id, user_id) on delete cascade
);
create index task_completions_time_idx on public.task_completions (user_id, completed_at) where deleted_at is null;

create table public.reminders (
  id                uuid primary key,
  user_id           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  server_updated_at timestamptz not null default clock_timestamp(),
  deleted_at        timestamptz,
  unique (id, user_id),
  task_id           uuid not null,
  kind              text not null check (kind in ('absolute', 'relative')),
  offset_min        int check (offset_min >= 0),
  remind_at         timestamptz not null,
  safety_sent_at    timestamptz,                               -- server-only; not in the sync_push whitelist
  check ((kind = 'relative') = (offset_min is not null)),
  foreign key (task_id, user_id) references public.tasks (id, user_id) on delete cascade
);
create index reminders_due_idx on public.reminders (remind_at) where deleted_at is null and safety_sent_at is null;

create table public.attachments (
  id                uuid primary key,
  user_id           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  server_updated_at timestamptz not null default clock_timestamp(),
  deleted_at        timestamptz,
  unique (id, user_id),
  task_id           uuid not null,
  storage_path      text not null,
  file_name         text not null check (char_length(file_name) <= 255),
  mime_type         text not null,
  size_bytes        bigint not null check (size_bytes between 1 and 26214400),
  width             int,
  height            int,
  uploaded_at       timestamptz,
  foreign key (task_id, user_id) references public.tasks (id, user_id) on delete cascade
);

create table public.task_comments (
  id                uuid primary key,
  user_id           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  server_updated_at timestamptz not null default clock_timestamp(),
  deleted_at        timestamptz,
  unique (id, user_id),
  task_id           uuid not null,
  body              text not null check (char_length(body) between 1 and 5000),
  foreign key (task_id, user_id) references public.tasks (id, user_id) on delete cascade
);

create table public.time_blocks (
  id                uuid primary key,
  user_id           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  server_updated_at timestamptz not null default clock_timestamp(),
  deleted_at        timestamptz,
  unique (id, user_id),
  task_id           uuid,
  title             text check (char_length(title) <= 200),
  start_at          timestamptz not null,
  end_at            timestamptz not null,
  source            text not null default 'manual' check (source in ('manual', 'ai', 'external')),
  external_event_id text,                                      -- R2
  check (end_at > start_at),
  check (task_id is not null or title is not null),
  foreign key (task_id, user_id) references public.tasks (id, user_id) on delete cascade
);
create index time_blocks_range_idx on public.time_blocks (user_id, start_at) where deleted_at is null;

-- ---------------------------------------------------------------------------------------------------
-- Habits
-- ---------------------------------------------------------------------------------------------------

create table public.habits (
  id                uuid primary key,
  user_id           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  server_updated_at timestamptz not null default clock_timestamp(),
  deleted_at        timestamptz,
  unique (id, user_id),
  name              text not null check (char_length(name) between 1 and 80),
  icon              text not null default 'circle-check',
  color             text not null default 'moss',
  schedule_type     text not null check (schedule_type in ('daily', 'weekdays', 'times_per_week', 'interval')),
  weekdays          smallint[],
  times_per_week    smallint check (times_per_week between 1 and 7),
  interval_days     smallint check (interval_days between 2 and 365),
  target_count      int not null default 1 check (target_count between 1 and 1000),
  unit              text check (char_length(unit) <= 20),
  reminder_times    time[] not null default '{}',
  start_date        date not null,
  position          text collate "C" not null,
  paused_at         timestamptz,
  archived_at       timestamptz,
  check (schedule_type <> 'weekdays' or (weekdays is not null and cardinality(weekdays) between 1 and 7)),
  check (schedule_type <> 'times_per_week' or times_per_week is not null),
  check (schedule_type <> 'interval' or interval_days is not null)
);

create table public.habit_logs (                              -- id = uuidv5(habit_id || log_date)
  id                uuid primary key,
  user_id           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  server_updated_at timestamptz not null default clock_timestamp(),
  deleted_at        timestamptz,
  unique (id, user_id),
  habit_id          uuid not null,
  log_date          date not null,
  count             int not null default 1 check (count between 0 and 100000),
  note              text check (char_length(note) <= 500),
  unique (user_id, habit_id, log_date),
  foreign key (habit_id, user_id) references public.habits (id, user_id) on delete cascade
);
create index habit_logs_date_idx on public.habit_logs (user_id, log_date) where deleted_at is null;

-- Paused ranges are excluded from streak maths. end_date null = still paused (the blueprint names the
-- columns but not their nullability; recorded in docs/05-database.md).
create table public.habit_pauses (
  id                uuid primary key,
  user_id           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  server_updated_at timestamptz not null default clock_timestamp(),
  deleted_at        timestamptz,
  unique (id, user_id),
  habit_id          uuid not null,
  start_date        date not null,
  end_date          date,
  check (end_date is null or end_date >= start_date),
  foreign key (habit_id, user_id) references public.habits (id, user_id) on delete cascade
);

-- ---------------------------------------------------------------------------------------------------
-- SYNC_SETUP for every synced table: pull index, cursor trigger, RLS, owner policy, explicit grants.
-- ---------------------------------------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array[
    'user_preferences', 'workspaces', 'projects', 'sections', 'categories', 'tags', 'saved_filters',
    'goals', 'milestones', 'tasks', 'task_tags', 'task_completions', 'reminders', 'attachments',
    'task_comments', 'time_blocks', 'habits', 'habit_logs', 'habit_pauses'
  ] loop
    execute format('create index %I on public.%I (user_id, server_updated_at, id)', t || '_pull_idx', t);
    execute format(
      'create trigger %I before insert or update on public.%I for each row execute function public.tg_set_server_updated_at()',
      t || '_server_ts', t);
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'create policy %I on public.%I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))',
      t || '_owner', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end
$$;

-- reminders.safety_sent_at belongs to the server (doc 05 5.2): clients may not write it.
revoke insert, update on public.reminders from authenticated;
grant insert (id, user_id, created_at, updated_at, deleted_at, task_id, kind, offset_min, remind_at)
  on public.reminders to authenticated;
grant update (updated_at, deleted_at, task_id, kind, offset_min, remind_at)
  on public.reminders to authenticated;

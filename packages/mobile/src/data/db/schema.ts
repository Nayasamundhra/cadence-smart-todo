/**
 * Local SQLite schema (docs/05 5.4). One table per synced table with the same column names; types map as
 * uuid/text/date/time/timestamptz -> TEXT (ISO 8601, instants in UTC with `Z`), boolean -> INTEGER,
 * arrays and jsonb -> TEXT (JSON). Local-only columns start with `_`. Local foreign keys are NOT
 * enforced: rows may arrive in any order and the server enforces integrity (doc 04 4.5).
 *
 * `packages/shared/src/sync/tables.ts` is the registry; `schema.test.ts` fails if this file drifts from it.
 */
import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

// The columns every synced table carries (doc 05 5.1 SYNC_COLS). A function, so each table gets fresh builders.
const sync = () => ({
  id: text('id').primaryKey(),
  user_id: text('user_id').notNull(),
  created_at: text('created_at').notNull(),
  updated_at: text('updated_at').notNull(),
  server_updated_at: text('server_updated_at').notNull(),
  deleted_at: text('deleted_at'),
});

const bool = (name: string) => integer(name, { mode: 'boolean' });
const json = <T>(name: string) => text(name, { mode: 'json' }).$type<T>();

export const userPreferences = sqliteTable('user_preferences', {
  ...sync(),
  theme: text('theme').notNull(),
  reduce_motion: bool('reduce_motion').notNull(),
  haptics_enabled: bool('haptics_enabled').notNull(),
  week_start: integer('week_start').notNull(),
  work_start: text('work_start').notNull(),
  work_end: text('work_end').notNull(),
  work_days: json<number[]>('work_days').notNull(),
  energy_peak: text('energy_peak').notNull(),
  default_reminder_offset_min: integer('default_reminder_offset_min'),
  default_project_id: text('default_project_id'),
  daily_plan_time: text('daily_plan_time').notNull(),
  evening_review_time: text('evening_review_time').notNull(),
  weekly_report_dow: integer('weekly_report_dow').notNull(),
  quiet_start: text('quiet_start'),
  quiet_end: text('quiet_end'),
  notif: json<Record<string, boolean>>('notif').notNull(),
  ai_enabled: bool('ai_enabled').notNull(),
  ai_context_level: text('ai_context_level').notNull(),
  ai_memory_enabled: bool('ai_memory_enabled').notNull(),
  ai_model_tier: text('ai_model_tier').notNull(),
  ai_muted_suggestions: json<string[]>('ai_muted_suggestions').notNull(),
  voice_enabled: bool('voice_enabled').notNull(),
  voice_locale: text('voice_locale').notNull(),
});

export const workspaces = sqliteTable('workspaces', {
  ...sync(),
  name: text('name').notNull(),
  color: text('color').notNull(),
  icon: text('icon').notNull(),
  position: text('position').notNull(),
  archived_at: text('archived_at'),
});

export const projects = sqliteTable('projects', {
  ...sync(),
  workspace_id: text('workspace_id').notNull(),
  name: text('name').notNull(),
  description: text('description'),
  color: text('color').notNull(),
  icon: text('icon').notNull(),
  default_view: text('default_view').notNull(),
  target_date: text('target_date'),
  position: text('position').notNull(),
  archived_at: text('archived_at'),
});

export const sections = sqliteTable('sections', {
  ...sync(),
  project_id: text('project_id').notNull(),
  name: text('name').notNull(),
  position: text('position').notNull(),
  is_done_section: bool('is_done_section').notNull(),
});

export const categories = sqliteTable('categories', {
  ...sync(),
  name: text('name').notNull(),
  color: text('color').notNull(),
  icon: text('icon').notNull(),
  position: text('position').notNull(),
});

export const tags = sqliteTable('tags', {
  ...sync(),
  name: text('name').notNull(),
  color: text('color').notNull(),
});

export const savedFilters = sqliteTable('saved_filters', {
  ...sync(),
  name: text('name').notNull(),
  icon: text('icon').notNull(),
  definition: json<Record<string, unknown>>('definition').notNull(),
  position: text('position').notNull(),
});

export const goals = sqliteTable('goals', {
  ...sync(),
  workspace_id: text('workspace_id'),
  title: text('title').notNull(),
  description: text('description'),
  horizon: text('horizon').notNull(),
  color: text('color').notNull(),
  target_date: text('target_date'),
  manual_progress: integer('manual_progress'),
  position: text('position').notNull(),
  completed_at: text('completed_at'),
  archived_at: text('archived_at'),
});

export const milestones = sqliteTable('milestones', {
  ...sync(),
  goal_id: text('goal_id').notNull(),
  title: text('title').notNull(),
  target_date: text('target_date'),
  position: text('position').notNull(),
  completed_at: text('completed_at'),
});

export const tasks = sqliteTable(
  'tasks',
  {
    ...sync(),
    title: text('title').notNull(),
    notes: text('notes'),
    priority: integer('priority').notNull(),
    project_id: text('project_id'),
    section_id: text('section_id'),
    parent_task_id: text('parent_task_id'),
    category_id: text('category_id'),
    goal_id: text('goal_id'),
    milestone_id: text('milestone_id'),
    position: text('position').notNull(),
    due_date: text('due_date'),
    due_time: text('due_time'),
    due_at: text('due_at'),
    planned_date: text('planned_date'),
    duration_min: integer('duration_min'),
    rrule: text('rrule'),
    recurrence_mode: text('recurrence_mode'),
    completed_at: text('completed_at'),
    archived_at: text('archived_at'),
    source: text('source').notNull(),
  },
  (t) => [
    index('tasks_due_date_idx').on(t.due_date),
    index('tasks_planned_date_idx').on(t.planned_date),
    index('tasks_project_position_idx').on(t.project_id, t.position),
    index('tasks_parent_idx').on(t.parent_task_id),
    index('tasks_completed_at_idx').on(t.completed_at),
  ],
);

export const taskTags = sqliteTable(
  'task_tags',
  { ...sync(), task_id: text('task_id').notNull(), tag_id: text('tag_id').notNull() },
  (t) => [index('task_tags_tag_idx').on(t.tag_id), index('task_tags_task_idx').on(t.task_id)],
);

export const taskCompletions = sqliteTable(
  'task_completions',
  {
    ...sync(),
    task_id: text('task_id').notNull(),
    occurrence_date: text('occurrence_date').notNull(),
    completed_at: text('completed_at').notNull(),
    was_on_time: bool('was_on_time'),
    priority: integer('priority').notNull(),
    project_id: text('project_id'),
    category_id: text('category_id'),
  },
  (t) => [index('task_completions_completed_at_idx').on(t.completed_at)],
);

export const reminders = sqliteTable(
  'reminders',
  {
    ...sync(),
    task_id: text('task_id').notNull(),
    kind: text('kind').notNull(),
    offset_min: integer('offset_min'),
    remind_at: text('remind_at').notNull(),
  },
  (t) => [
    index('reminders_remind_at_idx').on(t.remind_at),
    index('reminders_task_idx').on(t.task_id),
  ],
);

export const attachments = sqliteTable('attachments', {
  ...sync(),
  task_id: text('task_id').notNull(),
  storage_path: text('storage_path').notNull(),
  file_name: text('file_name').notNull(),
  mime_type: text('mime_type').notNull(),
  size_bytes: integer('size_bytes').notNull(),
  width: integer('width'),
  height: integer('height'),
  uploaded_at: text('uploaded_at'),
  _local_uri: text('_local_uri'),
});

export const taskComments = sqliteTable(
  'task_comments',
  { ...sync(), task_id: text('task_id').notNull(), body: text('body').notNull() },
  (t) => [index('task_comments_task_idx').on(t.task_id)],
);

export const timeBlocks = sqliteTable(
  'time_blocks',
  {
    ...sync(),
    task_id: text('task_id'),
    title: text('title'),
    start_at: text('start_at').notNull(),
    end_at: text('end_at').notNull(),
    source: text('source').notNull(),
    external_event_id: text('external_event_id'),
  },
  (t) => [index('time_blocks_start_at_idx').on(t.start_at)],
);

export const habits = sqliteTable('habits', {
  ...sync(),
  name: text('name').notNull(),
  icon: text('icon').notNull(),
  color: text('color').notNull(),
  schedule_type: text('schedule_type').notNull(),
  weekdays: json<number[]>('weekdays'),
  times_per_week: integer('times_per_week'),
  interval_days: integer('interval_days'),
  target_count: integer('target_count').notNull(),
  unit: text('unit'),
  reminder_times: json<string[]>('reminder_times').notNull(),
  start_date: text('start_date').notNull(),
  position: text('position').notNull(),
  paused_at: text('paused_at'),
  archived_at: text('archived_at'),
});

export const habitLogs = sqliteTable(
  'habit_logs',
  {
    ...sync(),
    habit_id: text('habit_id').notNull(),
    log_date: text('log_date').notNull(),
    count: integer('count').notNull(),
    note: text('note'),
  },
  (t) => [index('habit_logs_habit_date_idx').on(t.habit_id, t.log_date)],
);

export const habitPauses = sqliteTable('habit_pauses', {
  ...sync(),
  habit_id: text('habit_id').notNull(),
  start_date: text('start_date').notNull(),
  end_date: text('end_date'),
});

// ---- Local-only bookkeeping (doc 04 4.5) -----------------------------------------------------------

/** Pending changes, pushed in `seq` order. `data`/`guard` are JSON text. */
export const outbox = sqliteTable('_outbox', {
  seq: integer('seq').primaryKey({ autoIncrement: true }),
  mutation_id: text('mutation_id').notNull().unique(),
  table_name: text('table_name').notNull(),
  row_id: text('row_id').notNull(),
  op: text('op').notNull(),
  data: text('data'),
  guard: text('guard'),
  client_ts: text('client_ts').notNull(),
  /** Incremented BEFORE every send: a non-zero value means "may have reached the server" (doc 04 4.14). */
  attempts: integer('attempts').notNull().default(0),
  last_error: text('last_error'),
  /** Server-side failures of this mutation alone; at the quarantine limit it is kept but skipped (doc 08 8.3). */
  failures: integer('failures').notNull().default(0),
  quarantined: integer('quarantined').notNull().default(0),
});

export const syncMeta = sqliteTable('_sync_meta', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

export const attachmentQueue = sqliteTable('_attachment_queue', {
  attachment_id: text('attachment_id').primaryKey(),
  local_uri: text('local_uri').notNull(),
  state: text('state').notNull(),
  attempts: integer('attempts').notNull().default(0),
});

/** Synced tables by name, the same keys as the shared registry. */
export const SYNCED = {
  user_preferences: userPreferences,
  workspaces,
  projects,
  sections,
  categories,
  tags,
  saved_filters: savedFilters,
  goals,
  milestones,
  tasks,
  task_tags: taskTags,
  task_completions: taskCompletions,
  reminders,
  attachments,
  task_comments: taskComments,
  time_blocks: timeBlocks,
  habits,
  habit_logs: habitLogs,
  habit_pauses: habitPauses,
} as const;

/**
 * Table registry (doc 05 5.4): every synced table, its mirrored columns and their types. The Drizzle
 * schema, the `sync_push` whitelist (Phase 3) and the SQL migrations are all checked against it, so the
 * places cannot drift. Add a synced column here, in the migration and in the Drizzle schema in one change.
 *
 * Column spec strings: a type, with a trailing `?` when the column is nullable.
 * Types: uuid text integer boolean date time timestamptz json text[] integer[] time[]
 */

export type ColumnType =
  | 'uuid'
  | 'text'
  | 'integer'
  | 'boolean'
  | 'date'
  | 'time'
  | 'timestamptz'
  | 'json'
  | 'text[]'
  | 'integer[]'
  | 'time[]';

export interface ColumnDef {
  type: ColumnType;
  nullable: boolean;
  /** May a client send this column in a push mutation? False for ids of ownership and server-set columns. */
  push: boolean;
}

const SYNC_SPEC = {
  id: 'uuid',
  user_id: 'uuid',
  created_at: 'timestamptz',
  updated_at: 'timestamptz',
  server_updated_at: 'timestamptz',
  deleted_at: 'timestamptz?',
} as const;

/** Columns the client never writes: ownership and the server's pull cursor. */
const NEVER_PUSHED = new Set(['user_id', 'server_updated_at']);

const SPECS = {
  user_preferences: {
    theme: 'text',
    reduce_motion: 'boolean',
    haptics_enabled: 'boolean',
    week_start: 'integer',
    work_start: 'time',
    work_end: 'time',
    work_days: 'integer[]',
    energy_peak: 'text',
    default_reminder_offset_min: 'integer?',
    default_project_id: 'uuid?',
    daily_plan_time: 'time',
    evening_review_time: 'time',
    weekly_report_dow: 'integer',
    quiet_start: 'time?',
    quiet_end: 'time?',
    notif: 'json',
    ai_enabled: 'boolean',
    ai_context_level: 'text',
    ai_memory_enabled: 'boolean',
    ai_model_tier: 'text',
    ai_muted_suggestions: 'text[]',
    voice_enabled: 'boolean',
    voice_locale: 'text',
  },
  workspaces: {
    name: 'text',
    color: 'text',
    icon: 'text',
    position: 'text',
    archived_at: 'timestamptz?',
  },
  projects: {
    workspace_id: 'uuid',
    name: 'text',
    description: 'text?',
    color: 'text',
    icon: 'text',
    default_view: 'text',
    target_date: 'date?',
    position: 'text',
    archived_at: 'timestamptz?',
  },
  sections: { project_id: 'uuid', name: 'text', position: 'text', is_done_section: 'boolean' },
  categories: { name: 'text', color: 'text', icon: 'text', position: 'text' },
  tags: { name: 'text', color: 'text' },
  saved_filters: { name: 'text', icon: 'text', definition: 'json', position: 'text' },
  goals: {
    workspace_id: 'uuid?',
    title: 'text',
    description: 'text?',
    horizon: 'text',
    color: 'text',
    target_date: 'date?',
    manual_progress: 'integer?',
    position: 'text',
    completed_at: 'timestamptz?',
    archived_at: 'timestamptz?',
  },
  milestones: {
    goal_id: 'uuid',
    title: 'text',
    target_date: 'date?',
    position: 'text',
    completed_at: 'timestamptz?',
  },
  tasks: {
    title: 'text',
    notes: 'text?',
    priority: 'integer',
    project_id: 'uuid?',
    section_id: 'uuid?',
    parent_task_id: 'uuid?',
    category_id: 'uuid?',
    goal_id: 'uuid?',
    milestone_id: 'uuid?',
    position: 'text',
    due_date: 'date?',
    due_time: 'time?',
    due_at: 'timestamptz?',
    planned_date: 'date?',
    duration_min: 'integer?',
    rrule: 'text?',
    recurrence_mode: 'text?',
    completed_at: 'timestamptz?',
    archived_at: 'timestamptz?',
    source: 'text',
  },
  task_tags: { task_id: 'uuid', tag_id: 'uuid' },
  task_completions: {
    task_id: 'uuid',
    occurrence_date: 'date',
    completed_at: 'timestamptz',
    was_on_time: 'boolean?',
    priority: 'integer',
    project_id: 'uuid?',
    category_id: 'uuid?',
  },
  // safety_sent_at is server-only: it is neither mirrored nor pushed (see SERVER_ONLY_COLUMNS).
  reminders: { task_id: 'uuid', kind: 'text', offset_min: 'integer?', remind_at: 'timestamptz' },
  attachments: {
    task_id: 'uuid',
    storage_path: 'text',
    file_name: 'text',
    mime_type: 'text',
    size_bytes: 'integer',
    width: 'integer?',
    height: 'integer?',
    uploaded_at: 'timestamptz?',
  },
  task_comments: { task_id: 'uuid', body: 'text' },
  time_blocks: {
    task_id: 'uuid?',
    title: 'text?',
    start_at: 'timestamptz',
    end_at: 'timestamptz',
    source: 'text',
    external_event_id: 'text?',
  },
  habits: {
    name: 'text',
    icon: 'text',
    color: 'text',
    schedule_type: 'text',
    weekdays: 'integer[]?',
    times_per_week: 'integer?',
    interval_days: 'integer?',
    target_count: 'integer',
    unit: 'text?',
    reminder_times: 'time[]',
    start_date: 'date',
    position: 'text',
    paused_at: 'timestamptz?',
    archived_at: 'timestamptz?',
  },
  habit_logs: { habit_id: 'uuid', log_date: 'date', count: 'integer', note: 'text?' },
  habit_pauses: { habit_id: 'uuid', start_date: 'date', end_date: 'date?' },
} as const;

export type SyncedTable = keyof typeof SPECS;

export interface TableDef {
  columns: Record<string, ColumnDef>;
}

function parse(spec: string, push: boolean): ColumnDef {
  const nullable = spec.endsWith('?');
  return { type: (nullable ? spec.slice(0, -1) : spec) as ColumnType, nullable, push };
}

function build(name: SyncedTable): TableDef {
  const columns: Record<string, ColumnDef> = {};
  for (const [col, spec] of Object.entries(SYNC_SPEC)) {
    columns[col] = parse(spec, !NEVER_PUSHED.has(col));
  }
  for (const [col, spec] of Object.entries(SPECS[name])) columns[col] = parse(spec, true);
  return { columns };
}

export const SYNCED_TABLE_NAMES = Object.keys(SPECS) as SyncedTable[];

export const TABLES: Record<SyncedTable, TableDef> = Object.fromEntries(
  SYNCED_TABLE_NAMES.map((n) => [n, build(n)]),
) as Record<SyncedTable, TableDef>;

/** Columns that exist on the server only: never mirrored, never pushed. */
export const SERVER_ONLY_COLUMNS: Partial<Record<SyncedTable, readonly string[]>> = {
  reminders: ['safety_sent_at'],
};

/** Columns a client may include in a push mutation for `table` (the future `sync_push` whitelist). */
export function pushableColumns(table: SyncedTable): string[] {
  return Object.entries(TABLES[table].columns)
    .filter(([, def]) => def.push)
    .map(([name]) => name);
}

export function isSyncedTable(name: string): name is SyncedTable {
  return Object.hasOwn(SPECS, name);
}

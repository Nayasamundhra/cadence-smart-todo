import { describe, expect, it } from 'vitest';
import { ROW_SCHEMAS } from './rows';
import {
  checkTaskRules,
  createProjectInput,
  createTaskInput,
  reminderInput,
  updateTaskInput,
} from './inputs';
import { SWATCH_KEYS, timeSchema } from './common';
import {
  SYNCED_TABLE_NAMES,
  TABLES,
  isSyncedTable,
  pushableColumns,
  type ColumnType,
  type SyncedTable,
} from '../sync/tables';

const U = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const id = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const NOW = '2026-12-01T10:00:00.000Z';
const base = {
  id: id(1),
  user_id: U,
  created_at: NOW,
  updated_at: NOW,
  server_updated_at: NOW,
  deleted_at: null,
};

/** A valid row for every synced table. */
const FIXTURES: Record<SyncedTable, Record<string, unknown>> = {
  user_preferences: {
    ...base, id: U, theme: 'system', reduce_motion: false, haptics_enabled: true, week_start: 1,
    work_start: '09:00:00', work_end: '18:00:00', work_days: [1, 2, 3, 4, 5], energy_peak: 'morning',
    default_reminder_offset_min: null, default_project_id: null, daily_plan_time: '08:00:00',
    evening_review_time: '20:00:00', weekly_report_dow: 1, quiet_start: null, quiet_end: null,
    notif: { task_reminder: true }, ai_enabled: true, ai_context_level: 'full', ai_memory_enabled: true,
    ai_model_tier: 'auto', ai_muted_suggestions: [], voice_enabled: true, voice_locale: 'en-US',
  },
  workspaces: { ...base, name: 'Work', color: 'slate', icon: 'layers', position: 'a0', archived_at: null },
  projects: {
    ...base, workspace_id: id(2), name: 'P', description: null, color: 'teal', icon: 'folder',
    default_view: 'list', target_date: null, position: 'a0', archived_at: null,
  },
  sections: { ...base, project_id: id(3), name: 'S', position: 'a0', is_done_section: false },
  categories: { ...base, name: 'Deep work', color: 'slate', icon: 'tag', position: 'a0' },
  tags: { ...base, name: 'urgent', color: 'slate' },
  saved_filters: { ...base, name: 'V', icon: 'filter', definition: {}, position: 'a0' },
  goals: {
    ...base, workspace_id: null, title: 'G', description: null, horizon: 'short', color: 'indigo',
    target_date: null, manual_progress: null, position: 'a0', completed_at: null, archived_at: null,
  },
  milestones: { ...base, goal_id: id(4), title: 'M', target_date: null, position: 'a0', completed_at: null },
  tasks: {
    ...base, title: 'T', notes: null, priority: 0, project_id: null, section_id: null, parent_task_id: null,
    category_id: null, goal_id: null, milestone_id: null, position: 'a0', due_date: '2026-12-02',
    due_time: '17:00:00', due_at: '2026-12-02T17:00:00+00:00', planned_date: null, duration_min: 30,
    rrule: 'FREQ=DAILY', recurrence_mode: 'schedule', completed_at: null, archived_at: null, source: 'manual',
  },
  task_tags: { ...base, task_id: id(5), tag_id: id(6) },
  task_completions: {
    ...base, task_id: id(5), occurrence_date: '2026-12-01', completed_at: NOW, was_on_time: true,
    priority: 2, project_id: null, category_id: null,
  },
  reminders: { ...base, task_id: id(5), kind: 'relative', offset_min: 15, remind_at: NOW },
  attachments: {
    ...base, task_id: id(5), storage_path: 'u/t/a.png', file_name: 'a.png', mime_type: 'image/png',
    size_bytes: 1000, width: null, height: null, uploaded_at: null,
  },
  task_comments: { ...base, task_id: id(5), body: 'note' },
  time_blocks: {
    ...base, task_id: id(5), title: null, start_at: NOW, end_at: '2026-12-01T11:00:00.000Z',
    source: 'manual', external_event_id: null,
  },
  habits: {
    ...base, name: 'Read', icon: 'book', color: 'moss', schedule_type: 'weekdays', weekdays: [1, 3],
    times_per_week: null, interval_days: null, target_count: 1, unit: null, reminder_times: ['07:30:00'],
    start_date: '2026-12-01', position: 'a0', paused_at: null, archived_at: null,
  },
  habit_logs: { ...base, habit_id: id(7), log_date: '2026-12-01', count: 1, note: null },
  habit_pauses: { ...base, habit_id: id(7), start_date: '2026-12-01', end_date: null },
}; // prettier-ignore

describe('table registry and row schemas', () => {
  it('cover the same tables', () => {
    expect(Object.keys(ROW_SCHEMAS).sort()).toEqual([...SYNCED_TABLE_NAMES].sort());
    expect(SYNCED_TABLE_NAMES).toHaveLength(19);
  });

  it.each(SYNCED_TABLE_NAMES)('%s: column names match the row schema exactly', (table) => {
    const schemaKeys = Object.keys(ROW_SCHEMAS[table].shape).sort();
    expect(Object.keys(TABLES[table].columns).sort()).toEqual(schemaKeys);
  });

  it.each(SYNCED_TABLE_NAMES)('%s: a valid server row parses', (table) => {
    expect(Object.keys(FIXTURES[table]).sort()).toEqual(Object.keys(TABLES[table].columns).sort());
    const result = ROW_SCHEMAS[table].safeParse(FIXTURES[table]);
    expect(result.error?.issues).toBeUndefined();
  });

  it.each(SYNCED_TABLE_NAMES)(
    '%s: nullable columns in the registry accept null in the schema',
    (table) => {
      for (const [col, def] of Object.entries(TABLES[table].columns)) {
        if (!def.nullable) continue;
        const row = { ...FIXTURES[table], [col]: null };
        // Nulling a column can break a cross-field rule (e.g. due_date with a due_time); only the column's own issue matters.
        const issues = ROW_SCHEMAS[table].safeParse(row).error?.issues ?? [];
        expect(issues.filter((i) => i.path[0] === col && i.code !== 'custom')).toEqual([]);
      }
    },
  );

  it('only known column types appear', () => {
    const allowed: ColumnType[] = [
      'uuid',
      'text',
      'integer',
      'boolean',
      'date',
      'time',
      'timestamptz',
      'json',
      'text[]',
      'integer[]',
      'time[]',
    ];
    for (const t of SYNCED_TABLE_NAMES) {
      for (const def of Object.values(TABLES[t].columns)) expect(allowed).toContain(def.type);
    }
  });

  it('never lets a client push ownership or the server cursor, but lets it push the id', () => {
    for (const t of SYNCED_TABLE_NAMES) {
      const cols = pushableColumns(t);
      expect(cols).not.toContain('user_id');
      expect(cols).not.toContain('server_updated_at');
      expect(cols).toContain('id');
      expect(cols).toContain('deleted_at');
    }
    expect(pushableColumns('reminders')).not.toContain('safety_sent_at');
  });

  it('recognises table names', () => {
    expect(isSyncedTable('tasks')).toBe(true);
    expect(isSyncedTable('profiles')).toBe(false);
    expect(isSyncedTable('constructor')).toBe(false);
  });

  it('keeps the swatch keys in step with the design doc', () => {
    expect(SWATCH_KEYS).toHaveLength(10);
  });
});

describe('row schemas reject what the database rejects', () => {
  const task = FIXTURES.tasks;
  const cases: [string, SyncedTable, Record<string, unknown>][] = [
    ['empty task title', 'tasks', { title: '' }],
    ['task title over 500', 'tasks', { title: 'x'.repeat(501) }],
    ['priority 5', 'tasks', { priority: 5 }],
    [
      'due time without a due date',
      'tasks',
      { due_date: null, due_time: '09:00:00', rrule: null, recurrence_mode: null },
    ],
    ['recurrence without a due date', 'tasks', { due_date: null, due_time: null }],
    ['rrule without a mode', 'tasks', { recurrence_mode: null }],
    ['mode without an rrule', 'tasks', { rrule: null }],
    ['unsupported rrule', 'tasks', { rrule: 'FREQ=HOURLY' }],
    ['task its own parent', 'tasks', { parent_task_id: id(1) }],
    ['duration 0', 'tasks', { duration_min: 0 }],
    ['unknown source', 'tasks', { source: 'robot' }],
    ['bad date', 'tasks', { due_date: '2026-02-30' }],
    ['non-uuid id', 'tasks', { id: 'nope' }],
    ['relative reminder with no offset', 'reminders', { offset_min: null }],
    ['absolute reminder with an offset', 'reminders', { kind: 'absolute' }],
    ['time block ending before it starts', 'time_blocks', { end_at: '2026-12-01T09:00:00.000Z' }],
    ['free-standing block without a title', 'time_blocks', { task_id: null }],
    ['unknown colour', 'tags', { color: 'neon' }],
    ['attachment over 25 MB', 'attachments', { size_bytes: 26_214_401 }],
    ['weekdays habit with day 8', 'habits', { weekdays: [8] }],
    ['empty comment', 'task_comments', { body: '' }],
    ['bad icon name', 'categories', { icon: 'Not Kebab' }],
    ['preferences week start 3', 'user_preferences', { week_start: 3 }],
  ];
  it.each(cases)('%s', (_name, table, patch) => {
    expect(ROW_SCHEMAS[table].safeParse({ ...FIXTURES[table], ...patch }).success).toBe(false);
  });

  it('accepts offset and Z instants and HH:mm or HH:MM:SS times', () => {
    expect(ROW_SCHEMAS.tasks.safeParse({ ...task, due_at: '2026-12-02T17:00:00Z' }).success).toBe(
      true,
    );
    expect(timeSchema.parse('09:30:00')).toBe('09:30');
    expect(timeSchema.parse('09:30')).toBe('09:30');
    expect(timeSchema.safeParse('25:00').success).toBe(false);
  });

  it('rejects unknown row shapes by dropping extras (pulled rows are not trusted to be exact)', () => {
    const parsed = ROW_SCHEMAS.tags.parse({ ...FIXTURES.tags, surprise: 1 });
    expect('surprise' in parsed).toBe(false);
  });
});

describe('repository input schemas', () => {
  it('accepts a title-only task (T-01)', () => {
    expect(createTaskInput.safeParse({ title: '  Buy milk  ' }).data?.title).toBe('Buy milk');
  });

  it.each([
    ['empty title', { title: '   ' }],
    ['title over 500', { title: 'x'.repeat(501) }],
    ['due time without date', { title: 'x', due_time: '09:00' }],
    [
      'recurrence without date',
      { title: 'x', recurrence: { rrule: 'FREQ=DAILY', mode: 'schedule' } },
    ],
    [
      'relative reminder without due time',
      { title: 'x', due_date: '2026-12-02', reminders: [{ kind: 'relative', offset_min: 15 }] },
    ],
    [
      'unsupported recurrence',
      {
        title: 'x',
        due_date: '2026-12-02',
        recurrence: { rrule: 'FREQ=HOURLY', mode: 'schedule' },
      },
    ],
    ['bad priority', { title: 'x', priority: 7 }],
    ['non-uuid project', { title: 'x', project_id: 'inbox' }],
    ['too many tags', { title: 'x', tag_ids: Array.from({ length: 51 }, (_, i) => id(i + 1)) }],
  ])('rejects %s', (_name, input) => {
    expect(createTaskInput.safeParse(input).success).toBe(false);
  });

  it('accepts a full task', () => {
    const r = createTaskInput.safeParse({
      title: 'Submit report', priority: 3, project_id: id(2), due_date: '2026-12-04', due_time: '17:00',
      recurrence: { rrule: 'FREQ=WEEKLY;BYDAY=FR', mode: 'schedule' }, tag_ids: [id(3)],
      reminders: [{ kind: 'relative', offset_min: 15 }, { kind: 'absolute', remind_at: NOW }], source: 'quick_add',
    }); // prettier-ignore
    expect(r.error?.issues).toBeUndefined();
  });

  it('lets an update clear fields with null and rejects bad values', () => {
    expect(updateTaskInput.safeParse({ due_date: null, notes: null }).success).toBe(true);
    expect(updateTaskInput.safeParse({}).success).toBe(true);
    expect(updateTaskInput.safeParse({ priority: 9 }).success).toBe(false);
  });

  it('validates reminders', () => {
    expect(reminderInput.safeParse({ kind: 'relative', offset_min: -1 }).success).toBe(false);
    expect(reminderInput.safeParse({ kind: 'absolute' }).success).toBe(false);
    expect(reminderInput.safeParse({ kind: 'absolute', remind_at: NOW }).success).toBe(true);
  });

  it('checkTaskRules is usable on a merged update', () => {
    const issues: unknown[] = [];
    const ctx = { addIssue: (i: unknown) => issues.push(i) } as never;
    checkTaskRules({ due_date: null, due_time: '09:00', recurrence: null }, ctx);
    expect(issues).toHaveLength(1);
  });

  it('validates projects', () => {
    expect(createProjectInput.safeParse({ workspace_id: id(1), name: 'P' }).success).toBe(true);
    expect(createProjectInput.safeParse({ workspace_id: id(1), name: '' }).success).toBe(false);
    expect(
      createProjectInput.safeParse({ workspace_id: id(1), name: 'P', color: 'neon' }).success,
    ).toBe(false);
  });
});

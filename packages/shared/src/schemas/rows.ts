import { z } from 'zod';
import { isSupportedRRule } from '../domain/recurrence';
import {
  daySchema,
  iconSchema,
  instantSchema,
  positionSchema,
  prioritySchema,
  swatchSchema,
  syncColumns,
  timeSchema,
  uuidSchema,
} from './common';

/**
 * One schema per synced table: the full row as the server returns it on pull (doc 05 5.2). Used to
 * validate every pulled row (bad rows are skipped and reported, doc 08 8.3) and to check repository
 * output. Length limits mirror the SQL check constraints. Column sets are compared with the table
 * registry in tests.
 */

const row = <T extends z.ZodRawShape>(shape: T) => z.object({ ...syncColumns, ...shape });
const str = (max: number, min = 1) => z.string().min(min).max(max);
const int = z.number().int();
const weekday = z.number().int().min(1).max(7);

export const userPreferencesRow = row({
  theme: z.enum(['system', 'light', 'dark']),
  reduce_motion: z.boolean(),
  haptics_enabled: z.boolean(),
  week_start: z.union([z.literal(0), z.literal(1), z.literal(6)]),
  work_start: timeSchema,
  work_end: timeSchema,
  work_days: z.array(weekday),
  energy_peak: z.enum(['morning', 'afternoon', 'evening']),
  default_reminder_offset_min: int.nullable(),
  default_project_id: uuidSchema.nullable(),
  daily_plan_time: timeSchema,
  evening_review_time: timeSchema,
  weekly_report_dow: int,
  quiet_start: timeSchema.nullable(),
  quiet_end: timeSchema.nullable(),
  notif: z.record(z.string(), z.boolean()),
  ai_enabled: z.boolean(),
  ai_context_level: z.enum(['full', 'titles', 'off']),
  ai_memory_enabled: z.boolean(),
  ai_model_tier: z.enum(['auto', 'fast', 'smart']),
  ai_muted_suggestions: z.array(z.string()),
  voice_enabled: z.boolean(),
  voice_locale: z.string(),
});

export const workspaceRow = row({
  name: str(60),
  color: swatchSchema,
  icon: iconSchema,
  position: positionSchema,
  archived_at: instantSchema.nullable(),
});

export const projectRow = row({
  workspace_id: uuidSchema,
  name: str(120),
  description: str(2000, 0).nullable(),
  color: swatchSchema,
  icon: iconSchema,
  default_view: z.enum(['list', 'board']),
  target_date: daySchema.nullable(),
  position: positionSchema,
  archived_at: instantSchema.nullable(),
});

export const sectionRow = row({
  project_id: uuidSchema,
  name: str(80),
  position: positionSchema,
  is_done_section: z.boolean(),
});

export const categoryRow = row({
  name: str(40),
  color: swatchSchema,
  icon: iconSchema,
  position: positionSchema,
});

export const tagRow = row({ name: str(40), color: swatchSchema });

export const savedFilterRow = row({
  name: str(60),
  icon: iconSchema,
  definition: z.record(z.string(), z.unknown()),
  position: positionSchema,
});

export const goalRow = row({
  workspace_id: uuidSchema.nullable(),
  title: str(200),
  description: str(4000, 0).nullable(),
  horizon: z.enum(['short', 'long']),
  color: swatchSchema,
  target_date: daySchema.nullable(),
  manual_progress: int.min(0).max(100).nullable(),
  position: positionSchema,
  completed_at: instantSchema.nullable(),
  archived_at: instantSchema.nullable(),
});

export const milestoneRow = row({
  goal_id: uuidSchema,
  title: str(200),
  target_date: daySchema.nullable(),
  position: positionSchema,
  completed_at: instantSchema.nullable(),
});

export const taskRow = row({
  title: str(500),
  notes: str(20000, 0).nullable(),
  priority: prioritySchema,
  project_id: uuidSchema.nullable(),
  section_id: uuidSchema.nullable(),
  parent_task_id: uuidSchema.nullable(),
  category_id: uuidSchema.nullable(),
  goal_id: uuidSchema.nullable(),
  milestone_id: uuidSchema.nullable(),
  position: positionSchema,
  due_date: daySchema.nullable(),
  due_time: timeSchema.nullable(),
  due_at: instantSchema.nullable(),
  planned_date: daySchema.nullable(),
  duration_min: int.min(1).max(1440).nullable(),
  rrule: z.string().max(500).refine(isSupportedRRule, 'Unsupported recurrence rule').nullable(),
  recurrence_mode: z.enum(['schedule', 'completion']).nullable(),
  completed_at: instantSchema.nullable(),
  archived_at: instantSchema.nullable(),
  source: z.enum(['manual', 'quick_add', 'ai', 'import']),
}).superRefine((t, ctx) => {
  // The same rules as the SQL check constraints (doc 05 5.2).
  const bad = (message: string, path: string) =>
    ctx.addIssue({ code: 'custom', message, path: [path] });
  if (t.due_time !== null && t.due_date === null) bad('A due time needs a due date', 'due_time');
  if (t.rrule !== null && t.due_date === null) bad('A recurrence needs a due date', 'rrule');
  if ((t.rrule === null) !== (t.recurrence_mode === null)) {
    bad('rrule and recurrence_mode go together', 'recurrence_mode');
  }
  if (t.parent_task_id !== null && t.parent_task_id === t.id)
    bad('A task cannot be its own parent', 'parent_task_id');
});

export const taskTagRow = row({ task_id: uuidSchema, tag_id: uuidSchema });

export const taskCompletionRow = row({
  task_id: uuidSchema,
  occurrence_date: daySchema,
  completed_at: instantSchema,
  was_on_time: z.boolean().nullable(),
  priority: prioritySchema,
  project_id: uuidSchema.nullable(),
  category_id: uuidSchema.nullable(),
});

export const reminderRow = row({
  task_id: uuidSchema,
  kind: z.enum(['absolute', 'relative']),
  offset_min: int.min(0).nullable(),
  remind_at: instantSchema,
}).refine((r) => (r.kind === 'relative') === (r.offset_min !== null), {
  message: 'A relative reminder needs an offset and an absolute one must not have one',
  path: ['offset_min'],
});

export const attachmentRow = row({
  task_id: uuidSchema,
  storage_path: z.string().min(1),
  file_name: str(255),
  mime_type: z.string().min(1),
  size_bytes: int.min(1).max(26_214_400),
  width: int.nullable(),
  height: int.nullable(),
  uploaded_at: instantSchema.nullable(),
});

export const taskCommentRow = row({ task_id: uuidSchema, body: str(5000) });

export const timeBlockRow = row({
  task_id: uuidSchema.nullable(),
  title: str(200, 0).nullable(),
  start_at: instantSchema,
  end_at: instantSchema,
  source: z.enum(['manual', 'ai', 'external']),
  external_event_id: z.string().nullable(),
}).superRefine((b, ctx) => {
  if (Date.parse(b.end_at) <= Date.parse(b.start_at)) {
    ctx.addIssue({ code: 'custom', message: 'A block must end after it starts', path: ['end_at'] });
  }
  if (b.task_id === null && b.title === null) {
    ctx.addIssue({
      code: 'custom',
      message: 'A free-standing block needs a title',
      path: ['title'],
    });
  }
});

export const habitRow = row({
  name: str(80),
  icon: iconSchema,
  color: swatchSchema,
  schedule_type: z.enum(['daily', 'weekdays', 'times_per_week', 'interval']),
  weekdays: z.array(weekday).min(1).max(7).nullable(),
  times_per_week: int.min(1).max(7).nullable(),
  interval_days: int.min(2).max(365).nullable(),
  target_count: int.min(1).max(1000),
  unit: str(20, 0).nullable(),
  reminder_times: z.array(timeSchema),
  start_date: daySchema,
  position: positionSchema,
  paused_at: instantSchema.nullable(),
  archived_at: instantSchema.nullable(),
});

export const habitLogRow = row({
  habit_id: uuidSchema,
  log_date: daySchema,
  count: int.min(0).max(100_000),
  note: str(500, 0).nullable(),
});

export const habitPauseRow = row({
  habit_id: uuidSchema,
  start_date: daySchema,
  end_date: daySchema.nullable(),
});

/** Row schema for each synced table, keyed by table name (same keys as the registry). */
export const ROW_SCHEMAS = {
  user_preferences: userPreferencesRow,
  workspaces: workspaceRow,
  projects: projectRow,
  sections: sectionRow,
  categories: categoryRow,
  tags: tagRow,
  saved_filters: savedFilterRow,
  goals: goalRow,
  milestones: milestoneRow,
  tasks: taskRow,
  task_tags: taskTagRow,
  task_completions: taskCompletionRow,
  reminders: reminderRow,
  attachments: attachmentRow,
  task_comments: taskCommentRow,
  time_blocks: timeBlockRow,
  habits: habitRow,
  habit_logs: habitLogRow,
  habit_pauses: habitPauseRow,
} as const;

export type TaskRow = z.infer<typeof taskRow>;
export type ProjectRow = z.infer<typeof projectRow>;
export type SectionRow = z.infer<typeof sectionRow>;
export type WorkspaceRow = z.infer<typeof workspaceRow>;
export type CategoryRow = z.infer<typeof categoryRow>;
export type TagRow = z.infer<typeof tagRow>;
export type SavedFilterRow = z.infer<typeof savedFilterRow>;
export type TaskTagRow = z.infer<typeof taskTagRow>;
export type TaskCompletionRow = z.infer<typeof taskCompletionRow>;
export type ReminderRow = z.infer<typeof reminderRow>;
export type TaskCommentRow = z.infer<typeof taskCommentRow>;

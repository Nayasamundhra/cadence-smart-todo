import { z } from 'zod';
import { isSupportedRRule } from '../domain/recurrence';
import {
  daySchema,
  iconSchema,
  instantSchema,
  prioritySchema,
  swatchSchema,
  text,
  timeSchema,
  uuidSchema,
} from './common';

/**
 * Inputs to the repositories (CLAUDE.md rule 6: validate at every boundary). The repository validates
 * these, fills ids, timestamps and positions, then validates the finished row with the row schema.
 * Cross-field rules from screen 16 live in `checkTaskRules`, which both create and update use.
 */

export const recurrenceInput = z.object({
  rrule: z.string().max(500).refine(isSupportedRRule, 'Unsupported recurrence rule'),
  mode: z.enum(['schedule', 'completion']),
});
export type RecurrenceInput = z.infer<typeof recurrenceInput>;

export const reminderInput = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('absolute'), remind_at: instantSchema }),
  z.object({ kind: z.literal('relative'), offset_min: z.number().int().min(0).max(525_600) }),
]);
export type ReminderInput = z.infer<typeof reminderInput>;

const taskFields = {
  title: text(1, 500),
  notes: z.string().max(20_000).nullable(),
  priority: prioritySchema,
  project_id: uuidSchema.nullable(),
  section_id: uuidSchema.nullable(),
  category_id: uuidSchema.nullable(),
  goal_id: uuidSchema.nullable(),
  milestone_id: uuidSchema.nullable(),
  due_date: daySchema.nullable(),
  due_time: timeSchema.nullable(),
  planned_date: daySchema.nullable(),
  duration_min: z.number().int().min(1).max(1440).nullable(),
  recurrence: recurrenceInput.nullable(),
};

/** Cross-field rules (screen 16). `due`/`recurrence`/`reminders` describe the task as it will be saved. */
export function checkTaskRules(
  t: {
    due_date: string | null;
    due_time: string | null;
    recurrence: unknown;
    reminders?: readonly ReminderInput[];
  },
  ctx: z.RefinementCtx,
): void {
  if (t.due_time !== null && t.due_date === null) {
    ctx.addIssue({ code: 'custom', message: 'A due time needs a due date', path: ['due_time'] });
  }
  if (t.recurrence !== null && t.due_date === null) {
    ctx.addIssue({ code: 'custom', message: 'A repeat needs a due date', path: ['recurrence'] });
  }
  if (t.reminders?.some((r) => r.kind === 'relative') && t.due_time === null) {
    ctx.addIssue({
      code: 'custom',
      message: 'A relative reminder needs a due time',
      path: ['reminders'],
    });
  }
}

export const createTaskInput = z
  .object({
    ...taskFields,
    title: taskFields.title,
    notes: taskFields.notes.optional(),
    priority: taskFields.priority.optional(),
    project_id: taskFields.project_id.optional(),
    section_id: taskFields.section_id.optional(),
    category_id: taskFields.category_id.optional(),
    goal_id: taskFields.goal_id.optional(),
    milestone_id: taskFields.milestone_id.optional(),
    due_date: taskFields.due_date.optional(),
    due_time: taskFields.due_time.optional(),
    planned_date: taskFields.planned_date.optional(),
    duration_min: taskFields.duration_min.optional(),
    recurrence: taskFields.recurrence.optional(),
    parent_task_id: uuidSchema.nullable().optional(),
    tag_ids: z.array(uuidSchema).max(50).optional(),
    reminders: z.array(reminderInput).max(20).optional(),
    source: z.enum(['manual', 'quick_add', 'ai', 'import']).optional(),
  })
  .superRefine((t, ctx) =>
    checkTaskRules(
      {
        due_date: t.due_date ?? null,
        due_time: t.due_time ?? null,
        recurrence: t.recurrence ?? null,
        reminders: t.reminders,
      },
      ctx,
    ),
  );
export type CreateTaskInput = z.input<typeof createTaskInput>;

/** An update names only the fields that change; `null` clears an optional field. */
export const updateTaskInput = z.object({
  title: taskFields.title.optional(),
  notes: taskFields.notes.optional(),
  priority: taskFields.priority.optional(),
  project_id: taskFields.project_id.optional(),
  section_id: taskFields.section_id.optional(),
  category_id: taskFields.category_id.optional(),
  goal_id: taskFields.goal_id.optional(),
  milestone_id: taskFields.milestone_id.optional(),
  due_date: taskFields.due_date.optional(),
  due_time: taskFields.due_time.optional(),
  planned_date: taskFields.planned_date.optional(),
  duration_min: taskFields.duration_min.optional(),
  recurrence: taskFields.recurrence.optional(),
});
export type UpdateTaskInput = z.input<typeof updateTaskInput>;

export const createWorkspaceInput = z.object({
  name: text(1, 60),
  color: swatchSchema.optional(),
  icon: iconSchema.optional(),
});
export const updateWorkspaceInput = createWorkspaceInput.partial();

export const createProjectInput = z.object({
  workspace_id: uuidSchema,
  name: text(1, 120),
  description: z.string().max(2000).nullable().optional(),
  color: swatchSchema.optional(),
  icon: iconSchema.optional(),
  default_view: z.enum(['list', 'board']).optional(),
  target_date: daySchema.nullable().optional(),
});
export const updateProjectInput = createProjectInput.partial();

export const createSectionInput = z.object({
  project_id: uuidSchema,
  name: text(1, 80),
  is_done_section: z.boolean().optional(),
});
export const updateSectionInput = createSectionInput.omit({ project_id: true }).partial();

export const createCategoryInput = z.object({
  name: text(1, 40),
  color: swatchSchema.optional(),
  icon: iconSchema.optional(),
});
export const updateCategoryInput = createCategoryInput.partial();

export const createTagInput = z.object({ name: text(1, 40), color: swatchSchema.optional() });
export const updateTagInput = createTagInput.partial();

export const createCommentInput = z.object({ task_id: uuidSchema, body: text(1, 5000) });
export const updateCommentInput = z.object({ body: text(1, 5000) });

export type CreateProjectInput = z.input<typeof createProjectInput>;
export type CreateSectionInput = z.input<typeof createSectionInput>;
export type CreateWorkspaceInput = z.input<typeof createWorkspaceInput>;
export type CreateCategoryInput = z.input<typeof createCategoryInput>;
export type CreateTagInput = z.input<typeof createTagInput>;
export type CreateCommentInput = z.input<typeof createCommentInput>;

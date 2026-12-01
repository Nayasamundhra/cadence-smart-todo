import {
  createTaskInput,
  type CreateTaskInput,
  type DateString,
  type TaskRow,
  type UpdateTaskInput,
} from '@cadence/shared';
import type { DateTimeValue } from '@/components/domain/DateTimePickerSheet';
import type { FormDraft } from '@/features/quick-add/draftStore';

/**
 * The state of the full task form (doc 03 screens 14 and 16) and the rules around it: what is valid, what
 * changed, and exactly what to send to the repositories. Pure, so it is tested without rendering.
 */

export interface TaskForm {
  title: string;
  notes: string;
  priority: 0 | 1 | 2 | 3 | 4;
  projectId: string | null;
  sectionId: string | null;
  dateTime: DateTimeValue;
  plannedDate: DateString | null;
  durationMin: number | null;
  categoryId: string | null;
  tagIds: string[];
  goalId: string | null;
}

export const EMPTY_DATE_TIME: DateTimeValue = {
  date: null,
  time: null,
  recurrence: null,
  reminderOffsets: [],
};

export const emptyForm = (): TaskForm => ({
  title: '',
  notes: '',
  priority: 0,
  projectId: null,
  sectionId: null,
  dateTime: EMPTY_DATE_TIME,
  plannedDate: null,
  durationMin: null,
  categoryId: null,
  tagIds: [],
  goalId: null,
});

/** A form pre-filled from the quick-add sheet's "expand" (doc 03 screen 14). */
export function formFromDraft(d: FormDraft): TaskForm {
  return {
    ...emptyForm(),
    title: d.title,
    notes: d.notes,
    priority: d.priority,
    projectId: d.projectId,
    sectionId: d.sectionId,
    dateTime: d.dateTime,
    plannedDate: d.plannedDate,
    tagIds: d.tagIds,
    goalId: d.goalId,
  };
}

/** A form for editing an existing task. `reminderOffsets` are its relative reminders. */
export function formFromTask(task: TaskRow, tagIds: string[], reminderOffsets: number[]): TaskForm {
  return {
    title: task.title,
    notes: task.notes ?? '',
    priority: task.priority,
    projectId: task.project_id,
    sectionId: task.section_id,
    dateTime: {
      date: task.due_date,
      time: task.due_time,
      recurrence:
        task.rrule && task.recurrence_mode
          ? { rrule: task.rrule, mode: task.recurrence_mode }
          : null,
      reminderOffsets: [...reminderOffsets].sort((a, b) => a - b),
    },
    plannedDate: task.planned_date,
    durationMin: task.duration_min,
    categoryId: task.category_id,
    tagIds: [...tagIds].sort(),
    goalId: task.goal_id,
  };
}

export function toCreateInput(form: TaskForm): CreateTaskInput {
  const { date, time, recurrence, reminderOffsets } = form.dateTime;
  return {
    title: form.title,
    notes: form.notes.trim() === '' ? undefined : form.notes,
    priority: form.priority,
    project_id: form.projectId,
    section_id: form.sectionId,
    category_id: form.categoryId,
    goal_id: form.goalId,
    due_date: date,
    due_time: date ? time : null,
    planned_date: form.plannedDate,
    duration_min: form.durationMin,
    recurrence: date && recurrence ? recurrence : undefined,
    tag_ids: form.tagIds,
    reminders:
      date && time
        ? reminderOffsets.map((offset_min) => ({ kind: 'relative' as const, offset_min }))
        : undefined,
    source: 'manual',
  };
}

export interface FormErrors {
  title?: string;
  dateTime?: string;
}

/** Validation from screen 16: title 1-500 characters; a due time needs a date; a repeat needs a date; a relative reminder needs a time. */
export function validateForm(form: TaskForm): FormErrors {
  const errors: FormErrors = {};
  const title = form.title.trim();
  if (title.length === 0) errors.title = 'Add a title';
  else if (title.length > 500) errors.title = 'Titles can be up to 500 characters';

  const { date, time, recurrence, reminderOffsets } = form.dateTime;
  if (date === null && time !== null) errors.dateTime = 'A time needs a day';
  else if (date === null && recurrence !== null) errors.dateTime = 'A repeat needs a day';
  else if (time === null && reminderOffsets.length > 0) errors.dateTime = 'Reminders need a time';

  // The shared schema is the final word (CLAUDE.md rule 6).
  if (!errors.title && !errors.dateTime) {
    const result = createTaskInput.safeParse({ ...toCreateInput(form), title: title });
    if (!result.success) errors.title = result.error.issues[0]?.message ?? 'Check this task';
  }
  return errors;
}

export const isValid = (form: TaskForm): boolean => Object.keys(validateForm(form)).length === 0;

export function isDirty(original: TaskForm, current: TaskForm): boolean {
  return JSON.stringify(normalise(original)) !== JSON.stringify(normalise(current));
}

function normalise(f: TaskForm): TaskForm {
  return { ...f, title: f.title.trim(), notes: f.notes.trim(), tagIds: [...f.tagIds].sort() };
}

/** The repository update for what changed, or null when nothing did. Project and section only when not a subtask. */
export function toUpdatePatch(
  original: TaskForm,
  form: TaskForm,
  opts: { isSubtask: boolean },
): UpdateTaskInput | null {
  const patch: UpdateTaskInput = {};
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

  if (form.title.trim() !== original.title.trim()) patch.title = form.title.trim();
  if (form.notes.trim() !== original.notes.trim())
    patch.notes = form.notes.trim() === '' ? null : form.notes;
  if (form.priority !== original.priority) patch.priority = form.priority;
  if (form.plannedDate !== original.plannedDate) patch.planned_date = form.plannedDate;
  if (form.durationMin !== original.durationMin) patch.duration_min = form.durationMin;
  if (form.categoryId !== original.categoryId) patch.category_id = form.categoryId;
  if (
    !opts.isSubtask &&
    (form.projectId !== original.projectId || form.sectionId !== original.sectionId)
  ) {
    patch.project_id = form.projectId;
    patch.section_id = form.sectionId;
  }
  const a = original.dateTime;
  const b = form.dateTime;
  if (a.date !== b.date || a.time !== b.time) {
    patch.due_date = b.date;
    patch.due_time = b.date ? b.time : null;
  }
  if (!same(a.recurrence, b.recurrence) || (a.date !== b.date && b.date === null)) {
    patch.recurrence = b.date ? b.recurrence : null;
  }
  return Object.keys(patch).length > 0 ? patch : null;
}

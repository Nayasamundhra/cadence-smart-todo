import { and, eq, isNull, max } from 'drizzle-orm';
import {
  addDays,
  advanceRecurrence,
  createTaskInput,
  diffDays,
  dueAtFor,
  isOverdue,
  localNowAt,
  positionAfter,
  positionBetween,
  remindAtFor,
  taskCompletionId,
  taskTagId,
  updateTaskInput,
  type CreateTaskInput,
  type ReminderInput,
  type TaskRow,
  type UpdateTaskInput,
} from '@cadence/shared';
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core';
import { tasks } from '../db/schema';
import { invalid, notFound, validate, type RepoContext } from './context';
import { byPosition, moveInList } from './ordering';
import { write, type Recorder, type Row, type Undo } from './recorder';

/**
 * Tasks (T-01 to T-09, T-14, T-17). Every public function is one transaction through the recorder and
 * returns `{ value, undo }`. The internal `*Task` functions take the recorder so bulk operations compose
 * them inside a single transaction and a single undo.
 */

export interface Result<T> {
  value: T;
  undo: Undo;
}

const asTask = (row: Row) => row as unknown as TaskRow;

// ---- helpers ---------------------------------------------------------------------------------------

function liveTask(r: Recorder, id: string): TaskRow {
  const row = r.get('tasks', id);
  if (row.deleted_at !== null) throw notFound('tasks', id);
  return asTask(row);
}

function children(r: Recorder, parentId: string, includeDeleted = false): TaskRow[] {
  return r
    .where('tasks', { parent_task_id: parentId })
    .filter((c) => includeDeleted || c.deleted_at === null)
    .sort((a, b) => byPosition(a, b))
    .map(asTask);
}

/** The highest position among live tasks in one list, or null for an empty list. */
export function lastPosition(
  r: Recorder,
  list: { project_id: string | null; section_id: string | null; parent_task_id: string | null },
): string | null {
  const eqOrNull = (col: SQLiteColumn, v: string | null) => (v === null ? isNull(col) : eq(col, v));
  const row = r.tx
    .select({ m: max(tasks.position) })
    .from(tasks)
    .where(
      and(
        isNull(tasks.deleted_at),
        eqOrNull(tasks.parent_task_id, list.parent_task_id),
        eqOrNull(tasks.project_id, list.project_id),
        eqOrNull(tasks.section_id, list.section_id),
      ),
    )
    .get();
  return row?.m ?? null;
}

function checkSection(r: Recorder, projectId: string | null, sectionId: string | null): void {
  if (sectionId === null) return;
  if (projectId === null) throw invalid('A section needs a project');
  const section = r.find('sections', sectionId);
  if (!section || section.project_id !== projectId) {
    throw invalid('That section does not belong to the project');
  }
}

function reminderRow(r: Recorder, task: TaskRow, input: ReminderInput): Row {
  if (input.kind === 'absolute') {
    return {
      ...r.base(),
      task_id: task.id,
      kind: 'absolute',
      offset_min: null,
      remind_at: input.remind_at,
    };
  }
  if (task.due_at === null || task.due_time === null) {
    throw invalid('A relative reminder needs a due time');
  }
  return {
    ...r.base(),
    task_id: task.id,
    kind: 'relative',
    offset_min: input.offset_min,
    remind_at: remindAtFor(task.due_at, input.offset_min),
  };
}

/** Recompute relative reminders after the due date or time changed; drop them when there is no due time. */
function resyncReminders(r: Recorder, task: TaskRow, opts: { dropAbsolute: boolean }): void {
  for (const rem of r.where('reminders', { task_id: task.id })) {
    if (rem.kind === 'absolute') {
      if (opts.dropAbsolute) r.remove('reminders', rem.id as string);
    } else if (task.due_at === null || task.due_time === null) {
      r.remove('reminders', rem.id as string);
    } else {
      r.update('reminders', rem.id as string, {
        remind_at: remindAtFor(task.due_at, rem.offset_min as number),
      });
    }
  }
}

// ---- create ----------------------------------------------------------------------------------------

export function createTask(r: Recorder, raw: CreateTaskInput): TaskRow {
  const input = validate(createTaskInput, raw, 'Invalid task');
  let project_id = input.project_id ?? null;
  let section_id = input.section_id ?? null;
  const parent_task_id = input.parent_task_id ?? null;

  if (parent_task_id !== null) {
    const parent = liveTask(r, parent_task_id);
    if (parent.parent_task_id !== null) throw invalid('Subtasks can only be one level deep');
    project_id = parent.project_id;
    section_id = parent.section_id;
  } else {
    checkSection(r, project_id, section_id);
  }

  const due_date = input.due_date ?? null;
  const due_time = input.due_time ?? null;
  const row = {
    ...r.base(),
    title: input.title,
    notes: input.notes ?? null,
    priority: input.priority ?? 0,
    project_id,
    section_id,
    parent_task_id,
    category_id: input.category_id ?? null,
    goal_id: input.goal_id ?? null,
    milestone_id: input.milestone_id ?? null,
    position: positionAfter(lastPosition(r, { project_id, section_id, parent_task_id })),
    due_date,
    due_time,
    due_at: dueAtFor(due_date, due_time, r.ctx.timeZone()),
    planned_date: input.planned_date ?? null,
    duration_min: input.duration_min ?? null,
    rrule: input.recurrence?.rrule ?? null,
    recurrence_mode: input.recurrence?.mode ?? null,
    completed_at: null,
    archived_at: null,
    source: input.source ?? 'manual',
  };
  const task = asTask(r.insert('tasks', row));

  for (const tagId of new Set(input.tag_ids ?? [])) {
    r.insert('task_tags', {
      ...r.base(taskTagId(task.id, tagId)),
      task_id: task.id,
      tag_id: tagId,
    });
  }
  for (const reminder of input.reminders ?? [])
    r.insert('reminders', reminderRow(r, task, reminder));
  return task;
}

// ---- update ----------------------------------------------------------------------------------------

export function updateTask(r: Recorder, id: string, raw: UpdateTaskInput): TaskRow {
  const patch = validate(updateTaskInput, raw, 'Invalid task change');
  const existing = liveTask(r, id);
  const changes: Row = {};

  for (const key of ['title', 'notes', 'priority', 'category_id', 'goal_id', 'milestone_id', 'planned_date', 'duration_min'] as const) {
    if (key in patch) changes[key] = patch[key];
  } // prettier-ignore

  // Due date and time. Clearing the date also clears the time and the repeat, which cannot exist without it.
  const dueTouched = 'due_date' in patch || 'due_time' in patch;
  if (dueTouched) {
    const due_date = 'due_date' in patch ? (patch.due_date ?? null) : existing.due_date;
    const due_time =
      due_date === null ? null : 'due_time' in patch ? (patch.due_time ?? null) : existing.due_time;
    changes.due_date = due_date;
    changes.due_time = due_time;
    changes.due_at = dueAtFor(due_date, due_time, r.ctx.timeZone());
    if (due_date === null) {
      changes.rrule = null;
      changes.recurrence_mode = null;
    }
  }
  if ('recurrence' in patch) {
    changes.rrule = patch.recurrence?.rrule ?? null;
    changes.recurrence_mode = patch.recurrence?.mode ?? null;
  }

  // Placement. A subtask always follows its parent.
  const placementTouched = 'project_id' in patch || 'section_id' in patch;
  let placementChanged = false;
  if (placementTouched) {
    if (existing.parent_task_id !== null) throw invalid('A subtask stays with its parent');
    const project_id = 'project_id' in patch ? (patch.project_id ?? null) : existing.project_id;
    const projectChanged = project_id !== existing.project_id;
    const section_id =
      'section_id' in patch
        ? (patch.section_id ?? null)
        : projectChanged
          ? null
          : existing.section_id;
    checkSection(r, project_id, section_id);
    placementChanged = projectChanged || section_id !== existing.section_id;
    if (placementChanged) {
      changes.project_id = project_id;
      changes.section_id = section_id;
      changes.position = positionAfter(
        lastPosition(r, { project_id, section_id, parent_task_id: null }),
      );
    }
  }

  const updated = asTask(r.update('tasks', id, changes));

  if (dueTouched) resyncReminders(r, updated, { dropAbsolute: false });
  if (placementChanged) {
    for (const child of children(r, id)) {
      r.update('tasks', child.id, {
        project_id: updated.project_id,
        section_id: updated.section_id,
      });
    }
  }
  return updated;
}

// ---- complete and reopen ---------------------------------------------------------------------------

export interface CompleteOptions {
  /** What to do with open subtasks when completing their parent (T-09). Default: leave them open. */
  subtasks?: 'complete_all' | 'keep_open';
}

export function completeTask(r: Recorder, id: string, opts: CompleteOptions = {}): TaskRow {
  const task = liveTask(r, id);
  if (task.completed_at !== null) return task;

  const tz = r.ctx.timeZone();
  const now = localNowAt(r.ctx.now(), tz);

  if (opts.subtasks === 'complete_all') {
    for (const child of children(r, id)) {
      if (child.completed_at === null && child.archived_at === null) completeTask(r, child.id);
    }
  }

  const occurrence = task.due_date ?? now.date;
  const wasOnTime =
    task.due_date === null
      ? null
      : !isOverdue({ ...task, completed_at: null, archived_at: null, deleted_at: null }, now);
  r.insert('task_completions', {
    ...r.base(taskCompletionId(id, occurrence)),
    task_id: id,
    occurrence_date: occurrence,
    completed_at: r.nowIso,
    was_on_time: wasOnTime,
    priority: task.priority,
    project_id: task.project_id,
    category_id: task.category_id,
  });

  if (task.rrule === null || task.due_date === null || task.recurrence_mode === null) {
    return asTask(r.update('tasks', id, { completed_at: r.nowIso }));
  }

  // Recurring: advance the same task to its next occurrence (T-08). "Next" is the first occurrence after
  // today, so a task that is days overdue does not advance into the past.
  const next = advanceRecurrence({
    rrule: task.rrule,
    mode: task.recurrence_mode,
    dueDate: task.due_date,
    completedOn: now.date,
    mustBeAfter: now.date,
  });
  if (next.done) return asTask(r.update('tasks', id, { completed_at: r.nowIso }));

  const shift = diffDays(task.due_date, next.dueDate);
  const advanced = asTask(
    r.update(
      'tasks',
      id,
      {
        due_date: next.dueDate,
        due_at: dueAtFor(next.dueDate, task.due_time, tz),
        rrule: next.rrule,
        planned_date: task.planned_date === null ? null : addDays(task.planned_date, shift),
      },
      { due_date: task.due_date },
    ),
  );
  resyncReminders(r, advanced, { dropAbsolute: true });
  for (const child of children(r, id)) {
    if (child.completed_at !== null) r.update('tasks', child.id, { completed_at: null });
  }
  return advanced;
}

export function reopenTask(r: Recorder, id: string): TaskRow {
  const task = liveTask(r, id);
  if (task.completed_at === null) return task;
  const reopened = asTask(r.update('tasks', id, { completed_at: null }));
  const latest = r
    .where('task_completions', { task_id: id })
    .filter((c) => c.deleted_at === null)
    .sort((a, b) => (b.completed_at as string).localeCompare(a.completed_at as string))[0];
  if (latest) r.remove('task_completions', latest.id as string);
  return reopened;
}

// ---- duplicate, archive, delete --------------------------------------------------------------------

export function duplicateTask(r: Recorder, id: string): TaskRow {
  const source = liveTask(r, id);
  const siblings = r
    .where('tasks', {
      parent_task_id: source.parent_task_id,
      project_id: source.project_id,
      section_id: source.section_id,
    })
    .filter((t) => t.deleted_at === null && (t.position as string) > source.position)
    .map((t) => t.position as string)
    .sort();
  const copyRow = (from: TaskRow, over: Row): Row => ({
    ...r.base(),
    title: from.title, notes: from.notes, priority: from.priority, project_id: from.project_id,
    section_id: from.section_id, parent_task_id: from.parent_task_id, category_id: from.category_id,
    goal_id: from.goal_id, milestone_id: from.milestone_id, position: from.position,
    due_date: from.due_date, due_time: from.due_time, due_at: from.due_at, planned_date: from.planned_date,
    duration_min: from.duration_min, rrule: from.rrule, recurrence_mode: from.recurrence_mode,
    completed_at: null, archived_at: null, source: 'manual',
    ...over,
  }); // prettier-ignore

  const copy = asTask(
    r.insert(
      'tasks',
      copyRow(source, { position: positionBetween(source.position, siblings[0] ?? null) }),
    ),
  );
  for (const tag of r.where('task_tags', { task_id: id }).filter((t) => t.deleted_at === null)) {
    const tagId = tag.tag_id as string;
    r.insert('task_tags', {
      ...r.base(taskTagId(copy.id, tagId)),
      task_id: copy.id,
      tag_id: tagId,
    });
  }
  for (const sub of children(r, id)) {
    r.insert('tasks', copyRow(sub, { parent_task_id: copy.id, project_id: copy.project_id, section_id: copy.section_id }));
  } // prettier-ignore
  return copy;
}

export function archiveTask(r: Recorder, id: string): TaskRow {
  const task = liveTask(r, id);
  const archived = asTask(r.update('tasks', id, { archived_at: task.archived_at ?? r.nowIso }));
  for (const child of children(r, id)) {
    if (child.archived_at === null) r.update('tasks', child.id, { archived_at: r.nowIso });
  }
  return archived;
}

export function unarchiveTask(r: Recorder, id: string): TaskRow {
  liveTask(r, id);
  const unarchived = asTask(r.update('tasks', id, { archived_at: null }));
  for (const child of children(r, id)) {
    if (child.archived_at !== null) r.update('tasks', child.id, { archived_at: null });
  }
  return unarchived;
}

/** Soft delete (T-04): the row stays with `deleted_at` so Recently deleted can restore it. */
export function removeTask(r: Recorder, id: string): TaskRow {
  liveTask(r, id);
  const removed = asTask(r.update('tasks', id, { deleted_at: r.nowIso }));
  for (const child of children(r, id)) r.update('tasks', child.id, { deleted_at: r.nowIso });
  return removed;
}

export function restoreTask(r: Recorder, id: string): TaskRow {
  const row = asTask(r.get('tasks', id));
  if (row.deleted_at === null) return row;
  const restored = asTask(r.update('tasks', id, { deleted_at: null }));
  for (const child of children(r, id, true)) {
    if (child.deleted_at !== null) r.update('tasks', child.id, { deleted_at: null });
  }
  return restored;
}

// ---- ordering --------------------------------------------------------------------------------------

export interface ReorderTarget {
  /** The task that will sit directly above the moved task, or null for the top of the list. */
  afterId: string | null;
  /** The task that will sit directly below it, or null for the bottom. */
  beforeId: string | null;
}

export function reorderTask(r: Recorder, id: string, target: ReorderTarget): TaskRow {
  const task = liveTask(r, id);
  for (const neighbour of [target.afterId, target.beforeId]) {
    if (neighbour !== null) liveTask(r, neighbour);
  }
  const list = r
    .where('tasks', {
      parent_task_id: task.parent_task_id,
      project_id: task.project_id,
      section_id: task.section_id,
    })
    .filter((t) => t.deleted_at === null);
  return asTask(moveInList(r, 'tasks', id, target, list));
}

// ---- placing on a board ------------------------------------------------------------------------------

export interface PlaceTarget {
  project_id: string | null;
  section_id: string | null;
  /** The task that will sit directly above the placed task in the destination list, or null for the top. */
  afterId: string | null;
  /** The task that will sit directly below it, or null for the bottom. */
  beforeId: string | null;
}

/**
 * Put a task in a section of a project at an exact place in that list: the Kanban drop (screen 22), the
 * list view's "Move to section..." and Move up / Move down. One transaction. A task that changes list is first
 * appended to the destination (which also moves its subtasks), then positioned between its neighbours.
 */
export function placeTask(r: Recorder, id: string, target: PlaceTarget): TaskRow {
  const task = liveTask(r, id);
  if (task.parent_task_id !== null) throw invalid('A subtask stays with its parent');
  for (const neighbour of [target.afterId, target.beforeId]) {
    if (neighbour === null) continue;
    const n = liveTask(r, neighbour);
    if (
      n.project_id !== target.project_id ||
      n.section_id !== target.section_id ||
      n.parent_task_id !== null
    ) {
      throw invalid('That neighbour is not in the destination list');
    }
  }
  if (task.project_id !== target.project_id || task.section_id !== target.section_id) {
    updateTask(r, id, { project_id: target.project_id, section_id: target.section_id });
  }
  return reorderTask(r, id, { afterId: target.afterId, beforeId: target.beforeId });
}

/**
 * The board drop: place the task, then apply the "done section" rule of screen 22. Dropping into a done section
 * completes the task; dropping a task that is in a done section somewhere else reopens it, so a column named
 * "Done" never holds an open task and no other column holds the tasks that were done.
 * (A recurring task completes by advancing to its next date, so it stays open: see doc 03 3.13.)
 */
export function placeOnBoard(r: Recorder, id: string, target: PlaceTarget): TaskRow {
  const before = liveTask(r, id);
  const wasDone =
    before.section_id !== null && r.get('sections', before.section_id).is_done_section === true;
  let placed = placeTask(r, id, target);
  const isDone =
    target.section_id !== null && r.get('sections', target.section_id).is_done_section === true;
  if (isDone && placed.completed_at === null) placed = completeTask(r, id);
  else if (!isDone && wasDone && placed.completed_at !== null) placed = reopenTask(r, id);
  return placed;
}

// ---- the repository --------------------------------------------------------------------------------

export function createTasksRepo(ctx: RepoContext) {
  const one = <T>(fn: (r: Recorder) => T): Result<T> => write(ctx, fn);
  const many = (ids: readonly string[], fn: (r: Recorder, id: string) => unknown): Result<number> =>
    write(ctx, (r) => {
      for (const id of ids) fn(r, id);
      return ids.length;
    });

  return {
    /** A live (not deleted) task by id. */
    get(id: string): TaskRow | undefined {
      const row = ctx.db
        .select()
        .from(tasks)
        .where(and(eq(tasks.id, id), isNull(tasks.deleted_at)))
        .get();
      return row as unknown as TaskRow | undefined;
    },
    create: (input: CreateTaskInput) => one((r) => createTask(r, input)),
    update: (id: string, patch: UpdateTaskInput) => one((r) => updateTask(r, id, patch)),
    complete: (id: string, opts?: CompleteOptions) => one((r) => completeTask(r, id, opts)),
    reopen: (id: string) => one((r) => reopenTask(r, id)),
    duplicate: (id: string) => one((r) => duplicateTask(r, id)),
    archive: (id: string) => one((r) => archiveTask(r, id)),
    unarchive: (id: string) => one((r) => unarchiveTask(r, id)),
    remove: (id: string) => one((r) => removeTask(r, id)),
    restore: (id: string) => one((r) => restoreTask(r, id)),
    move: (id: string, dest: { project_id: string | null; section_id?: string | null }) =>
      one((r) =>
        updateTask(r, id, { project_id: dest.project_id, section_id: dest.section_id ?? null }),
      ),
    reorder: (id: string, target: ReorderTarget) => one((r) => reorderTask(r, id, target)),
    /** Put a task in a project section at an exact place (list view and board). */
    place: (id: string, target: PlaceTarget) => one((r) => placeTask(r, id, target)),
    /** The board drop: place, then complete or reopen according to the done-section rule. */
    placeOnBoard: (id: string, target: PlaceTarget) => one((r) => placeOnBoard(r, id, target)),

    /** Bulk mode (T-14): each call is one transaction and one undo for the whole selection. */
    bulk: {
      complete: (ids: readonly string[], opts?: CompleteOptions) =>
        many(ids, (r, id) => completeTask(r, id, opts)),
      move: (
        ids: readonly string[],
        dest: { project_id: string | null; section_id?: string | null },
      ) =>
        many(ids, (r, id) =>
          updateTask(r, id, { project_id: dest.project_id, section_id: dest.section_id ?? null }),
        ),
      setDueDate: (ids: readonly string[], due_date: string | null) =>
        many(ids, (r, id) => updateTask(r, id, { due_date })),
      setPriority: (ids: readonly string[], priority: 0 | 1 | 2 | 3 | 4) =>
        many(ids, (r, id) => updateTask(r, id, { priority })),
      addTag: (ids: readonly string[], tagId: string) =>
        many(ids, (r, id) => {
          liveTask(r, id);
          r.insert('task_tags', { ...r.base(taskTagId(id, tagId)), task_id: id, tag_id: tagId });
        }),
      archive: (ids: readonly string[]) => many(ids, (r, id) => archiveTask(r, id)),
      remove: (ids: readonly string[]) => many(ids, (r, id) => removeTask(r, id)),
    },
  };
}

export type TasksRepo = ReturnType<typeof createTasksRepo>;

export { children as liveChildren, liveTask, reminderRow as reminderRowFor };

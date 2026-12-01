import type { TaskRow } from '@cadence/shared';
import type { DateTimeValue } from '@/components/domain/DateTimePickerSheet';
import type { Repositories } from '@/data/repositories';

/** Edits shared by the full form and the inline editing on the details screen. */

/** Make a task's relative reminders exactly `wanted` minutes-before values. Absolute reminders are left alone. */
export function syncRelativeReminders(
  repos: Repositories,
  taskId: string,
  wanted: readonly number[],
): void {
  const existing = repos.reminders
    .list(taskId)
    .filter((r) => r.kind === 'relative' && r.deleted_at === null);
  for (const r of existing)
    if (!wanted.includes(r.offset_min as number)) repos.reminders.remove(r.id);
  const have = new Set(existing.map((r) => r.offset_min));
  for (const offset_min of wanted) {
    if (!have.has(offset_min)) repos.reminders.add(taskId, { kind: 'relative', offset_min });
  }
}

/** Save what the date/time sheet produced: the deadline, its time, the repeat and the reminders. */
export function applyDateTime(
  repos: Repositories,
  task: Pick<TaskRow, 'id'>,
  value: DateTimeValue,
): void {
  repos.tasks.update(task.id, {
    due_date: value.date,
    due_time: value.date ? value.time : null,
    recurrence: value.date && value.recurrence ? value.recurrence : null,
  });
  syncRelativeReminders(repos, task.id, value.date && value.time ? value.reminderOffsets : []);
}

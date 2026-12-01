import type { ReminderInput, ReminderRow } from '@cadence/shared';
import { reminderInput } from '@cadence/shared';
import { validate, type RepoContext } from './context';
import { read, write } from './recorder';
import { liveTask, reminderRowFor } from './tasks';

/**
 * Reminders (T-10): several per task, absolute or relative to the due time. `remind_at` is computed here
 * and recomputed by the task repository when the due date or time changes. Whether a reminder still
 * matters (task open, not deleted) is the scheduler's concern (Phase 6), not stored here.
 */

export function createRemindersRepo(ctx: RepoContext) {
  return {
    list(taskId: string): ReminderRow[] {
      return read(
        ctx,
        (r) => r.where('reminders', { task_id: taskId }) as unknown as ReminderRow[],
      );
    },

    add(taskId: string, input: ReminderInput) {
      return write(ctx, (r) => {
        const data = validate(reminderInput, input, 'Invalid reminder');
        const task = liveTask(r, taskId);
        return r.insert('reminders', reminderRowFor(r, task, data)) as unknown as ReminderRow;
      });
    },

    remove: (id: string) =>
      write(ctx, (r) => {
        r.get('reminders', id);
        r.remove('reminders', id);
      }),
  };
}

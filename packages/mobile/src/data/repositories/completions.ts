import type { TaskCompletionRow } from '@cadence/shared';
import type { RepoContext } from './context';
import { read } from './recorder';

/**
 * Completion history. Rows are written by `tasks.complete` and removed by `tasks.reopen`; this repository
 * only reads them (analytics, the Completed screen and "Done today" are built on top in later phases).
 */

export function createCompletionsRepo(ctx: RepoContext) {
  return {
    /** A task's completions, newest first. Recurring tasks have one per completed occurrence. */
    forTask(taskId: string): TaskCompletionRow[] {
      return (
        read(ctx, (r) =>
          r.where('task_completions', { task_id: taskId }),
        ) as unknown as TaskCompletionRow[]
      )
        .filter((c) => c.deleted_at === null)
        .sort((a, b) =>
          a.completed_at < b.completed_at ? 1 : a.completed_at > b.completed_at ? -1 : 0,
        );
    },

    /** Completions whose `completed_at` falls in [fromIso, toIso), newest first. */
    between(fromIso: string, toIso: string): TaskCompletionRow[] {
      const all = read(ctx, (r) =>
        r.where('task_completions', {}),
      ) as unknown as TaskCompletionRow[];
      return all
        .filter((c) => c.deleted_at === null && c.completed_at >= fromIso && c.completed_at < toIso)
        .sort((a, b) =>
          a.completed_at < b.completed_at ? 1 : a.completed_at > b.completed_at ? -1 : 0,
        );
    },
  };
}

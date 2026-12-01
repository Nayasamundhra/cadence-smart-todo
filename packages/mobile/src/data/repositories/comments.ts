import {
  createCommentInput,
  updateCommentInput,
  type CreateCommentInput,
  type TaskCommentRow,
} from '@cadence/shared';
import { validate, type RepoContext } from './context';
import { read, write } from './recorder';
import { liveTask } from './tasks';

/** Comments (T-12): timestamped notes on a task, editable and deletable. */

export function createCommentsRepo(ctx: RepoContext) {
  return {
    /** Oldest first. */
    list(taskId: string): TaskCommentRow[] {
      return read(ctx, (r) =>
        (r.where('task_comments', { task_id: taskId }) as unknown as TaskCommentRow[]).sort(
          (a, b) =>
            a.created_at === b.created_at
              ? a.id < b.id
                ? -1
                : 1
              : a.created_at < b.created_at
                ? -1
                : 1,
        ),
      );
    },

    add(input: CreateCommentInput) {
      return write(ctx, (r) => {
        const data = validate(createCommentInput, input, 'Invalid comment');
        liveTask(r, data.task_id);
        return r.insert('task_comments', {
          ...r.base(),
          task_id: data.task_id,
          body: data.body,
        }) as unknown as TaskCommentRow;
      });
    },

    edit(id: string, body: string) {
      return write(ctx, (r) => {
        const data = validate(updateCommentInput, { body }, 'Invalid comment');
        return r.update('task_comments', id, { body: data.body }) as unknown as TaskCommentRow;
      });
    },

    remove: (id: string) =>
      write(ctx, (r) => {
        r.get('task_comments', id);
        r.remove('task_comments', id);
      }),
  };
}

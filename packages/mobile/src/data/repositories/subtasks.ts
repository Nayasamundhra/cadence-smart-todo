import type { TaskRow } from '@cadence/shared';
import { invalid, type RepoContext } from './context';
import { appendPosition } from './ordering';
import { read, write } from './recorder';
import { createTask, liveChildren, liveTask, reorderTask, type ReorderTarget } from './tasks';

/**
 * Subtasks (T-09, screen 17): a task whose `parent_task_id` is set, one level deep. A subtask always
 * carries its parent's project and section. A checklist is just subtasks without dates.
 */

const asTask = (row: unknown) => row as TaskRow;

export function createSubtasksRepo(ctx: RepoContext) {
  return {
    /** Live subtasks of a task, in manual order. */
    list(parentId: string): TaskRow[] {
      return read(ctx, (r) => liveChildren(r, parentId));
    },

    add: (parentId: string, title: string) =>
      write(ctx, (r) => createTask(r, { title, parent_task_id: parentId })),

    /** One subtask per non-empty line, in order (pasting multi-line text, screen 17). */
    addMany(parentId: string, text: string) {
      return write(ctx, (r) => {
        const lines = text
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter((l) => l.length > 0);
        return lines.map((title) => createTask(r, { title, parent_task_id: parentId }));
      });
    },

    reorder: (id: string, target: ReorderTarget) => write(ctx, (r) => reorderTask(r, id, target)),

    /** Make a subtask a regular task in the same project, placed at the end of its list. */
    promote(id: string) {
      return write(ctx, (r) => {
        const task = liveTask(r, id);
        if (task.parent_task_id === null) throw invalid('That task is not a subtask');
        const siblings = r
          .where('tasks', {
            parent_task_id: null,
            project_id: task.project_id,
            section_id: task.section_id,
          })
          .filter((t) => t.deleted_at === null);
        return asTask(
          r.update('tasks', id, { parent_task_id: null, position: appendPosition(siblings) }),
        );
      });
    },

    /** Turn a task into a subtask of another (it must have no subtasks, and the parent must not be one). */
    convert(id: string, parentId: string) {
      return write(ctx, (r) => {
        const task = liveTask(r, id);
        const parent = liveTask(r, parentId);
        if (id === parentId) throw invalid('A task cannot be its own subtask');
        if (parent.parent_task_id !== null) throw invalid('Subtasks can only be one level deep');
        if (liveChildren(r, id).length > 0)
          throw invalid('A task that has subtasks cannot become a subtask');
        void task;
        return asTask(
          r.update('tasks', id, {
            parent_task_id: parentId,
            project_id: parent.project_id,
            section_id: parent.section_id,
            position: appendPosition(
              liveChildren(r, parentId) as unknown as Record<string, unknown>[],
            ),
          }),
        );
      });
    },
  };
}

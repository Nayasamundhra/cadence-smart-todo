import {
  AppError,
  createTagInput,
  taskTagId,
  updateTagInput,
  type CreateTagInput,
  type TagRow,
} from '@cadence/shared';
import { type z } from 'zod';
import { validate, type RepoContext } from './context';
import { liveTask } from './tasks';
import { read, write, type Recorder, type Row } from './recorder';

/** Tags (O-07): many per task, unique by name ignoring case, created inline while typing. */

const asTag = (row: Row) => row as unknown as TagRow;
const sameName = (a: unknown, b: string) => String(a).toLowerCase() === b.toLowerCase();

export function attachTag(r: Recorder, taskId: string, tagId: string): void {
  liveTask(r, taskId);
  r.get('tags', tagId);
  r.insert('task_tags', { ...r.base(taskTagId(taskId, tagId)), task_id: taskId, tag_id: tagId });
}

export function detachTag(r: Recorder, taskId: string, tagId: string): void {
  r.remove('task_tags', taskTagId(taskId, tagId));
}

export function createTagsRepo(ctx: RepoContext) {
  return {
    get(id: string): TagRow | undefined {
      return read(ctx, (r) => r.find('tags', id) as TagRow | undefined);
    },

    /** Creates a tag, or returns the existing one with the same name (any case). */
    create(input: CreateTagInput) {
      return write(ctx, (r) => {
        const data = validate(createTagInput, input, 'Invalid tag');
        const existing = r.where('tags', {}).find((t) => sameName(t.name, data.name));
        if (existing) return asTag(existing);
        return asTag(
          r.insert('tags', { ...r.base(), name: data.name, color: data.color ?? 'slate' }),
        );
      });
    },

    update(id: string, patch: z.input<typeof updateTagInput>) {
      return write(ctx, (r) => {
        const data = validate(updateTagInput, patch, 'Invalid tag change');
        if (data.name !== undefined) {
          const clash = r
            .where('tags', {})
            .find((t) => t.id !== id && sameName(t.name, data.name!));
          if (clash) throw new AppError('conflict', `A tag named "${data.name}" already exists`);
        }
        return asTag(r.update('tags', id, data));
      });
    },

    /** The ids of the tags on a task. */
    forTask(taskId: string): string[] {
      return read(ctx, (r) =>
        r.where('task_tags', { task_id: taskId }).map((l) => l.tag_id as string),
      );
    },

    /** How many live tasks carry the tag (shown in the delete confirmation). */
    usage(id: string): number {
      return read(ctx, (r) => r.where('task_tags', { tag_id: id }).length);
    },

    /** Deleting a tag removes it from its tasks; the tasks themselves stay (screen 21). */
    remove(id: string) {
      return write(ctx, (r) => {
        r.get('tags', id);
        for (const link of r.where('task_tags', { tag_id: id }))
          r.remove('task_tags', link.id as string);
        r.remove('tags', id);
      });
    },

    attach: (taskId: string, tagId: string) => write(ctx, (r) => attachTag(r, taskId, tagId)),
    detach: (taskId: string, tagId: string) => write(ctx, (r) => detachTag(r, taskId, tagId)),

    /** Make a task's tags exactly `tagIds`. */
    setForTask(taskId: string, tagIds: readonly string[]) {
      return write(ctx, (r) => {
        liveTask(r, taskId);
        const want = new Set(tagIds);
        const have = new Map(
          r.where('task_tags', { task_id: taskId }).map((l) => [l.tag_id as string, l]),
        );
        for (const [tagId] of have) if (!want.has(tagId)) detachTag(r, taskId, tagId);
        for (const tagId of want) if (!have.has(tagId)) attachTag(r, taskId, tagId);
      });
    },
  };
}

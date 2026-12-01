import {
  AppError,
  createCategoryInput,
  updateCategoryInput,
  type CategoryRow,
  type CreateCategoryInput,
} from '@cadence/shared';
import { type z } from 'zod';
import { validate, type RepoContext } from './context';
import { appendPosition, moveInList, type MoveTarget } from './ordering';
import { read, write, type Row } from './recorder';

/** Categories (O-06): one per task; names unique ignoring case. */

const asCategory = (row: Row) => row as unknown as CategoryRow;
const sameName = (a: unknown, b: string) => String(a).toLowerCase() === b.toLowerCase();

export function createCategoriesRepo(ctx: RepoContext) {
  return {
    get(id: string): CategoryRow | undefined {
      return read(ctx, (r) => r.find('categories', id) as CategoryRow | undefined);
    },

    create(input: CreateCategoryInput) {
      return write(ctx, (r) => {
        const data = validate(createCategoryInput, input, 'Invalid category');
        const all = r.where('categories', {});
        if (all.some((c) => sameName(c.name, data.name))) {
          throw new AppError('conflict', `A category named "${data.name}" already exists`);
        }
        return asCategory(
          r.insert('categories', {
            ...r.base(),
            name: data.name,
            color: data.color ?? 'slate',
            icon: data.icon ?? 'tag',
            position: appendPosition(all),
          }),
        );
      });
    },

    update(id: string, patch: z.input<typeof updateCategoryInput>) {
      return write(ctx, (r) => {
        const data = validate(updateCategoryInput, patch, 'Invalid category change');
        if (data.name !== undefined) {
          const clash = r
            .where('categories', {})
            .find((c) => c.id !== id && sameName(c.name, data.name!));
          if (clash)
            throw new AppError('conflict', `A category named "${data.name}" already exists`);
        }
        return asCategory(r.update('categories', id, data));
      });
    },

    reorder: (id: string, target: MoveTarget) =>
      write(ctx, (r) =>
        asCategory(moveInList(r, 'categories', id, target, r.where('categories', {}))),
      ),

    /** How many live tasks use the category (shown in the delete confirmation). */
    usage(id: string): number {
      return read(
        ctx,
        (r) => r.where('tasks', { category_id: id }).filter((t) => t.deleted_at === null).length,
      );
    },

    /** Tasks keep existing but lose the label (screen 21). */
    remove(id: string) {
      return write(ctx, (r) => {
        r.get('categories', id);
        for (const t of r.where('tasks', { category_id: id }))
          r.update('tasks', t.id as string, { category_id: null });
        r.remove('categories', id);
      });
    },
  };
}

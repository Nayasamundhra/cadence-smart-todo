import {
  createSavedFilterInput,
  updateSavedFilterInput,
  type CreateSavedFilterInput,
  type SavedFilterRow,
} from '@cadence/shared';
import { type z } from 'zod';
import { validate, type RepoContext } from './context';
import { appendPosition, moveInList, type MoveTarget } from './ordering';
import { read, write, type Row } from './recorder';

/** Saved views (O-08): a named filter + sort + grouping pinned in Browse. They sync like any row. */

const asSaved = (row: Row) => row as unknown as SavedFilterRow;

export function createSavedFiltersRepo(ctx: RepoContext) {
  return {
    get(id: string): SavedFilterRow | undefined {
      return read(ctx, (r) => r.find('saved_filters', id) as SavedFilterRow | undefined);
    },

    create(input: CreateSavedFilterInput) {
      return write(ctx, (r) => {
        const data = validate(createSavedFilterInput, input, 'Invalid saved view');
        return asSaved(
          r.insert('saved_filters', {
            ...r.base(),
            name: data.name,
            icon: data.icon ?? 'filter',
            definition: data.definition,
            position: appendPosition(r.where('saved_filters', {})),
          }),
        );
      });
    },

    update(id: string, patch: z.input<typeof updateSavedFilterInput>) {
      return write(ctx, (r) => {
        const data = validate(updateSavedFilterInput, patch, 'Invalid saved view change');
        return asSaved(r.update('saved_filters', id, data));
      });
    },

    reorder: (id: string, target: MoveTarget) =>
      write(ctx, (r) =>
        asSaved(moveInList(r, 'saved_filters', id, target, r.where('saved_filters', {}))),
      ),

    remove: (id: string) =>
      write(ctx, (r) => {
        r.get('saved_filters', id);
        r.remove('saved_filters', id);
      }),
  };
}

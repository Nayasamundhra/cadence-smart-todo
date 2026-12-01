import { normalize, positionAfter, positionBetween, type SyncedTable } from '@cadence/shared';
import { invalid } from './context';
import type { Recorder, Row } from './recorder';

/** Byte-wise by position, then id: the order every list uses (doc 04 4.5 rule 5). */
export function byPosition(a: Row, b: Row): number {
  if (a.position === b.position) return (a.id as string) < (b.id as string) ? -1 : 1;
  return (a.position as string) < (b.position as string) ? -1 : 1;
}

/** The position that appends to a list (the rows given are the whole list). */
export function appendPosition(rows: readonly Row[]): string {
  const last = [...rows].sort(byPosition).at(-1);
  return positionAfter((last?.position as string | undefined) ?? null);
}

export interface MoveTarget {
  /** The row that will sit directly above the moved row, or null for the top. */
  afterId: string | null;
  /** The row that will sit directly below it, or null for the bottom. */
  beforeId: string | null;
}

/**
 * Move one row of a positioned list between two neighbours with a single one-row change. If the neighbours
 * share a key, renumber the whole list (`list` is every row of that list) and keep the new order.
 */
export function moveInList(
  r: Recorder,
  table: SyncedTable,
  id: string,
  target: MoveTarget,
  list: readonly Row[],
): Row {
  const above = target.afterId === null ? null : r.get(table, target.afterId);
  const below = target.beforeId === null ? null : r.get(table, target.beforeId);
  if (target.afterId === id || target.beforeId === id)
    throw invalid('A row cannot be moved relative to itself');

  const lo = (above?.position as string | undefined) ?? null;
  const hi = (below?.position as string | undefined) ?? null;
  if (lo === null || hi === null || lo < hi) {
    return r.update(table, id, { position: positionBetween(lo, hi) });
  }

  const ids = [...list]
    .filter((row) => row.id !== id)
    .sort(byPosition)
    .map((row) => row.id as string);
  const at = above
    ? ids.indexOf(above.id as string) + 1
    : below
      ? Math.max(ids.indexOf(below.id as string), 0)
      : ids.length;
  ids.splice(at, 0, id);
  for (const { id: rowId, position } of normalize(ids)) {
    if (r.get(table, rowId).position !== position) r.update(table, rowId, { position });
  }
  return r.get(table, id);
}

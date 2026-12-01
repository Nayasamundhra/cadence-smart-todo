import { generateKeyBetween, generateNKeysBetween } from 'fractional-indexing';

/**
 * Manual ordering with fractional indexes (doc 04 4.2 "Ordering"): inserting between two items writes one
 * row, so reordering is a single small outbox mutation and merges cleanly across devices. Keys sort with
 * a plain byte-wise comparison (COLLATE "C" in Postgres, BINARY in SQLite), which `comparePositions` mirrors.
 */

/** A key strictly between `before` and `after`. Either may be null for "start" / "end". */
export function positionBetween(before: string | null, after: string | null): string {
  return generateKeyBetween(before, after);
}

/** The key for appending after the current last item. */
export function positionAfter(last: string | null): string {
  return generateKeyBetween(last, null);
}

/** The key for inserting before the current first item. */
export function positionBefore(first: string | null): string {
  return generateKeyBetween(null, first);
}

/** `count` increasing keys strictly between `before` and `after`. */
export function positionsBetween(
  before: string | null,
  after: string | null,
  count: number,
): string[] {
  return generateNKeysBetween(before, after, count);
}

/** Byte-wise comparison, ties broken by id: the order every list uses (doc 04 4.5 rule 5). */
export function comparePositions(
  a: { position: string; id: string },
  b: { position: string; id: string },
): number {
  if (a.position < b.position) return -1;
  if (a.position > b.position) return 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * The key for moving an item to `toIndex` within `ordered` (the list WITHOUT the moving item, already in
 * display order). Returns null when neighbours share a key, which means the list needs `normalize` first.
 */
export function positionForIndex(
  ordered: readonly { position: string }[],
  toIndex: number,
): string | null {
  const i = Math.max(0, Math.min(toIndex, ordered.length));
  const before = ordered[i - 1]?.position ?? null;
  const after = ordered[i]?.position ?? null;
  if (before !== null && after !== null && before >= after) return null;
  return positionBetween(before, after);
}

/** True when two neighbours share a key (two devices inserted at the same spot): doc 04 4.5 rule 5. */
export function hasCollision(ordered: readonly { position: string }[]): boolean {
  for (let i = 1; i < ordered.length; i++) {
    if (ordered[i - 1]!.position >= ordered[i]!.position) return true;
  }
  return false;
}

/** Fresh, evenly spaced keys for a whole list (in the given order). Repositories write only the ones that changed. */
export function normalize(ids: readonly string[]): { id: string; position: string }[] {
  const keys = generateNKeysBetween(null, null, ids.length);
  return ids.map((id, i) => ({ id, position: keys[i]! }));
}

import { eq, like } from 'drizzle-orm';
import type { SyncedTable } from '@cadence/shared';
import { syncMeta } from '../db/schema';
import type { DbOrTx } from '../db/types';

/** `_sync_meta` keys (doc 04 4.5). */
export const META = {
  lastSyncAt: 'last_sync_at',
  /** Rows to bring back from the server after a rejected mutation: JSON `{ table: [ids] }`. */
  refetch: 'refetch',
  /** Set while a full resync runs; if the app dies mid-way the next start begins it again. */
  resync: 'resync_in_progress',
  cursorPrefix: 'cursor:',
} as const;

export const getMeta = (db: DbOrTx, key: string): string | undefined =>
  db.select().from(syncMeta).where(eq(syncMeta.key, key)).get()?.value;

export const setMeta = (db: DbOrTx, key: string, value: string): void => {
  db.insert(syncMeta)
    .values({ key, value })
    .onConflictDoUpdate({ target: syncMeta.key, set: { value } })
    .run();
};

export const deleteMeta = (db: DbOrTx, key: string): void => {
  db.delete(syncMeta).where(eq(syncMeta.key, key)).run();
};

export function readCursors(db: DbOrTx): Record<string, string> {
  const out: Record<string, string> = {};
  for (const row of db
    .select()
    .from(syncMeta)
    .where(like(syncMeta.key, `${META.cursorPrefix}%`))
    .all()) {
    out[row.key.slice(META.cursorPrefix.length)] = row.value;
  }
  return out;
}

export function clearCursors(db: DbOrTx): void {
  db.delete(syncMeta)
    .where(like(syncMeta.key, `${META.cursorPrefix}%`))
    .run();
}

export type RefetchMap = Partial<Record<SyncedTable, string[]>>;

export function readRefetch(db: DbOrTx): RefetchMap {
  const raw = getMeta(db, META.refetch);
  if (!raw) return {};
  try {
    return JSON.parse(raw) as RefetchMap;
  } catch {
    return {};
  }
}

export function writeRefetch(db: DbOrTx, map: RefetchMap): void {
  const compact: RefetchMap = {};
  for (const [t, ids] of Object.entries(map) as [SyncedTable, string[]][]) {
    if (ids.length > 0) compact[t] = [...new Set(ids)];
  }
  if (Object.keys(compact).length === 0) deleteMeta(db, META.refetch);
  else setMeta(db, META.refetch, JSON.stringify(compact));
}

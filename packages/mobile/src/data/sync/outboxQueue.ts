import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { isSyncedTable, pushableColumns, type Mutation, type SyncedTable } from '@cadence/shared';
import { outbox } from '../db/schema';
import type { AppDb, DbOrTx } from '../db/types';

/**
 * The sync side of the outbox (doc 04 4.5, 4.14). Repositories append and coalesce; this module reads
 * batches in `seq` order, bumps `attempts` BEFORE a send (the coalescing and cancel rules depend on it),
 * removes what the server has settled, and quarantines a mutation the server keeps failing on.
 */

export type OutboxRow = typeof outbox.$inferSelect;

/**
 * The outbox keeps full rows (the recorder needs them for undo and for re-applying pending edits after a
 * pull); the wire mutation carries only the columns a client may send. `user_id` and `server_updated_at`
 * belong to the server and `sync_push` rejects a mutation that names them (doc 05 5.3).
 */
export const toMutation = (row: OutboxRow): Mutation => {
  if (!isSyncedTable(row.table_name)) throw new Error(`Unknown table in outbox: ${row.table_name}`);
  const allowed = new Set(pushableColumns(row.table_name));
  const data = row.data
    ? Object.fromEntries(
        Object.entries(JSON.parse(row.data) as Record<string, unknown>).filter(([k]) =>
          allowed.has(k),
        ),
      )
    : undefined;
  return {
    id: row.mutation_id,
    table: row.table_name,
    op: row.op as Mutation['op'],
    rowId: row.row_id,
    ...(data ? { data } : {}),
    ...(row.guard ? { guard: JSON.parse(row.guard) as Record<string, unknown> } : {}),
    clientTs: row.client_ts,
  };
};

export function countPending(db: DbOrTx): { pending: number; quarantined: number } {
  const rows = db
    .select({ quarantined: outbox.quarantined, n: sql<number>`count(*)` })
    .from(outbox)
    .groupBy(outbox.quarantined)
    .all();
  let pending = 0;
  let quarantined = 0;
  for (const r of rows) {
    if (r.quarantined) quarantined += r.n;
    else pending += r.n;
  }
  return { pending, quarantined };
}

/** The next unquarantined mutations in order, with `attempts` already incremented and committed. */
export function takeBatch(db: AppDb, limit: number): OutboxRow[] {
  return db.transaction((tx) => {
    const rows = tx
      .select()
      .from(outbox)
      .where(eq(outbox.quarantined, 0))
      .orderBy(asc(outbox.seq))
      .limit(limit)
      .all();
    if (rows.length > 0) {
      tx.update(outbox)
        .set({ attempts: sql`${outbox.attempts} + 1` })
        .where(
          inArray(
            outbox.seq,
            rows.map((r) => r.seq),
          ),
        )
        .run();
    }
    return rows.map((r) => ({ ...r, attempts: r.attempts + 1 }));
  });
}

export const removeMutations = (tx: DbOrTx, mutationIds: readonly string[]): void => {
  if (mutationIds.length === 0) return;
  tx.delete(outbox)
    .where(inArray(outbox.mutation_id, [...mutationIds]))
    .run();
};

/** The server failed on this mutation on its own. Returns true if it is now quarantined. */
export function recordFailure(
  db: AppDb,
  mutationId: string,
  message: string,
  quarantineAfter: number,
): boolean {
  return db.transaction((tx) => {
    const row = tx.select().from(outbox).where(eq(outbox.mutation_id, mutationId)).get();
    if (!row) return false;
    const failures = row.failures + 1;
    const quarantined = failures >= quarantineAfter;
    tx.update(outbox)
      .set({ failures, last_error: message.slice(0, 200), quarantined: quarantined ? 1 : 0 })
      .where(eq(outbox.mutation_id, mutationId))
      .run();
    return quarantined;
  });
}

export const listQuarantined = (db: DbOrTx): OutboxRow[] =>
  db.select().from(outbox).where(eq(outbox.quarantined, 1)).orderBy(asc(outbox.seq)).all();

/** Rows (by table) that still have a pending mutation, for the pull-apply rules. */
export function pendingByRow(db: DbOrTx): Map<string, OutboxRow[]> {
  const map = new Map<string, OutboxRow[]>();
  for (const row of db.select().from(outbox).orderBy(asc(outbox.seq)).all()) {
    const key = rowKey(row.table_name as SyncedTable, row.row_id);
    const list = map.get(key);
    if (list) list.push(row);
    else map.set(key, [row]);
  }
  return map;
}

export const rowKey = (table: SyncedTable | string, id: string): string => `${table}:${id}`;

export const hasPendingForRow = (db: DbOrTx, table: string, id: string): boolean =>
  db
    .select({ seq: outbox.seq })
    .from(outbox)
    .where(and(eq(outbox.table_name, table), eq(outbox.row_id, id)))
    .limit(1)
    .get() !== undefined;

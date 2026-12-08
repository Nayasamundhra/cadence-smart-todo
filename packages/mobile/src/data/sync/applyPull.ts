import { eq, getTableColumns, inArray, lt, and, isNotNull } from 'drizzle-orm';
import type { SQLiteColumn, SQLiteTable } from 'drizzle-orm/sqlite-core';
import {
  isSyncedTable,
  ROW_SCHEMAS,
  SYNCED_TABLE_NAMES,
  TABLES,
  type PullResponse,
  type SyncedTable,
} from '@cadence/shared';
import { outbox, tasks, SYNCED } from '../db/schema';
import type { AppDb, DbOrTx } from '../db/types';
import { hasPendingForRow, pendingByRow, rowKey, type OutboxRow } from './outboxQueue';
import { readRefetch, setMeta, META, writeRefetch, type RefetchMap } from './meta';
import type { SyncReport } from './types';

/**
 * Applies one pulled page (doc 04 4.5 "Pull"), the whole page and its cursors in ONE SQLite transaction,
 * so a kill mid-apply leaves the page unapplied and the old cursors in place.
 *
 * Per row, after validating it with the shared row schema (a bad row is skipped and reported):
 *  - a pending local DELETE of the row wins: the row stays gone;
 *  - a server tombstone keeps a task row (with `deleted_at`, for Recently deleted) and removes the row
 *    of every other table;
 *  - otherwise the server version is written and the row's pending mutations are re-applied on top, so
 *    local intent wins until it has been pushed.
 */

const columnsOf = (table: SyncedTable) =>
  getTableColumns(SYNCED[table]) as unknown as Record<string, SQLiteColumn>;
const sqlTable = (table: SyncedTable) => SYNCED[table] as unknown as SQLiteTable;

/** Columns a pending mutation must never overwrite on the local row. */
const KEEP_FROM_SERVER = new Set(['id', 'user_id', 'server_updated_at']);

/** Postgres returns `+00:00` offsets and microseconds; the app stores UTC with `Z` and milliseconds. */
function normalizeInstants(table: SyncedTable, row: Record<string, unknown>): void {
  for (const [col, def] of Object.entries(TABLES[table].columns)) {
    const value = row[col];
    if (def.type === 'timestamptz' && typeof value === 'string') {
      const ms = Date.parse(value);
      if (!Number.isNaN(ms)) row[col] = new Date(ms).toISOString();
    }
  }
}

function upsert(tx: DbOrTx, table: SyncedTable, row: Record<string, unknown>): void {
  const { id, ...rest } = row;
  void id;
  tx.insert(sqlTable(table) as never)
    .values(row as never)
    .onConflictDoUpdate({ target: columnsOf(table).id!, set: rest as never })
    .run();
}

function removeRow(tx: DbOrTx, table: SyncedTable, id: string): void {
  tx.delete(sqlTable(table) as never)
    .where(eq(columnsOf(table).id!, id))
    .run();
}

export interface ApplyResult {
  touched: Set<SyncedTable>;
  applied: number;
  skipped: number;
}

export interface ApplyOptions {
  /** Called for every skipped row. */
  report?: (e: SyncReport) => void;
  /** Resync only: the ids seen so far, to sweep rows the server no longer has. */
  seen?: Map<SyncedTable, Set<string>>;
  /** Test hook: runs inside the transaction after the rows are written, before it commits. */
  beforeCommit?: () => void;
}

export function applyPage(
  db: AppDb,
  page: PullResponse,
  requestedRefetch: RefetchMap,
  options: ApplyOptions = {},
): ApplyResult {
  const touched = new Set<SyncedTable>();
  let applied = 0;
  let skipped = 0;

  db.transaction((tx) => {
    const pending = pendingByRow(tx);

    for (const table of SYNCED_TABLE_NAMES) {
      const rows = page.changes[table];
      if (!rows) continue;
      const schema = ROW_SCHEMAS[table];
      for (const raw of rows) {
        const parsed = schema.safeParse(raw);
        if (!parsed.success) {
          skipped++;
          options.report?.({ kind: 'bad_row', table });
          continue;
        }
        const server = parsed.data as Record<string, unknown>;
        normalizeInstants(table, server);
        const id = server.id as string;
        options.seen?.get(table)?.add(id);

        const mine: OutboxRow[] = pending.get(rowKey(table, id)) ?? [];
        if (mine.some((m) => m.op === 'delete')) continue; // local deletion intent wins

        if (server.deleted_at !== null && table !== 'tasks') {
          removeRow(tx, table, id);
        } else {
          let merged = server;
          for (const m of mine) {
            if (!m.data) continue;
            const patch = JSON.parse(m.data) as Record<string, unknown>;
            for (const k of Object.keys(patch)) if (KEEP_FROM_SERVER.has(k)) delete patch[k];
            // A tombstoned task stays deleted: the server will ignore the patch anyway.
            if (server.deleted_at !== null) delete patch.deleted_at;
            merged = { ...merged, ...patch };
          }
          upsert(tx, table, merged);
        }
        touched.add(table);
        applied++;
      }
    }

    // Rows the server says it does not have (refetch): gone, unless a pending change still mentions them.
    for (const [t, ids] of Object.entries(page.missing)) {
      if (!isSyncedTable(t)) continue;
      for (const id of ids) {
        if (hasPendingForRow(tx, t, id)) continue;
        removeRow(tx, t, id);
        touched.add(t);
      }
    }

    // The refetch ids this request carried are settled now, found or missing.
    const left = readRefetch(tx);
    for (const [t, asked] of Object.entries(requestedRefetch) as [SyncedTable, string[]][]) {
      left[t] = (left[t] ?? []).filter((id) => !asked.includes(id));
    }
    writeRefetch(tx, left);

    for (const [table, cursor] of Object.entries(page.cursors)) {
      if (isSyncedTable(table)) setMeta(tx, `${META.cursorPrefix}${table}`, cursor);
    }
    options.beforeCommit?.();
  });

  return { touched, applied, skipped };
}

/**
 * Full resync, last step: delete local rows the server did not return, unless a pending change still
 * needs them. This is what stops rows whose tombstones the server already purged from coming back to
 * life on a device that was offline too long (doc 04 4.5, scenario 14).
 */
export function sweepUnseen(db: AppDb, seen: Map<SyncedTable, Set<string>>): Set<SyncedTable> {
  const touched = new Set<SyncedTable>();
  db.transaction((tx) => {
    const pending = pendingByRow(tx);
    for (const table of SYNCED_TABLE_NAMES) {
      const keep = seen.get(table) ?? new Set<string>();
      const idCol = columnsOf(table).id!;
      const local = tx
        .select({ id: idCol })
        .from(sqlTable(table) as never)
        .all() as { id: string }[];
      const stale = local
        .map((r) => r.id)
        .filter((id) => !keep.has(id) && !pending.has(rowKey(table, id)));
      for (let i = 0; i < stale.length; i += 200) {
        tx.delete(sqlTable(table) as never)
          .where(inArray(idCol, stale.slice(i, i + 200)))
          .run();
      }
      if (stale.length > 0) touched.add(table);
    }
  });
  return touched;
}

/** Tombstoned tasks are kept for "Recently deleted" and removed locally after 30 days (doc 04 4.5). */
export function purgeOldTombstones(db: AppDb, now: Date): number {
  const cutoff = new Date(now.getTime() - 30 * 86_400_000).toISOString();
  return db.transaction((tx) => {
    const old = tx
      .select({ id: tasks.id })
      .from(tasks)
      .where(and(isNotNull(tasks.deleted_at), lt(tasks.deleted_at, cutoff)))
      .all()
      .map((r) => r.id)
      .filter((id) => !hasPendingForRow(tx, 'tasks', id));
    for (let i = 0; i < old.length; i += 200) {
      tx.delete(tasks)
        .where(inArray(tasks.id, old.slice(i, i + 200)))
        .run();
    }
    return old.length;
  });
}

/** Delete everything synced and every cursor (Settings -> Clear local cache and resync). */
export function wipeSyncedData(db: AppDb, options: { discardOutbox: boolean }): void {
  db.transaction((tx) => {
    for (const table of SYNCED_TABLE_NAMES) tx.delete(sqlTable(table) as never).run();
    if (options.discardOutbox) tx.delete(outbox).run();
  });
}

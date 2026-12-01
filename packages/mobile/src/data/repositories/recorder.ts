import { and, eq, getTableColumns, isNull } from 'drizzle-orm';
import type { SQLiteColumn, SQLiteTable } from 'drizzle-orm/sqlite-core';
import { ROW_SCHEMAS, type SyncedTable } from '@cadence/shared';
import { SYNCED } from '../db/schema';
import type { AppDb, DbOrTx } from '../db/types';
import { invalid, notFound, validate, type RepoContext } from './context';
import { enqueue } from './outbox';

/**
 * The one write path (CLAUDE.md rule 1). A repository function runs inside `write()`, which opens a single
 * SQLite transaction and hands it a `Recorder`. Every `insert`, `update` and `remove` on the recorder
 *   1. validates the finished row with the shared Zod row schema (rule 6),
 *   2. writes the local row, and
 *   3. appends the outbox mutation,
 * all in that one transaction, so the local row and its mutation can never disagree. After commit the
 * context's `onCommitted` hook runs (sync engine, notification scheduler).
 *
 * The recorder also remembers the inverse of each step, so any repository function gets `undo()` for free:
 * the inverse of an insert is a delete, of an update the old values, of a delete a re-insert.
 */

export type Row = Record<string, unknown>;
export type Undo = () => void;

const columns = (table: SyncedTable) =>
  getTableColumns(SYNCED[table]) as unknown as Record<string, SQLiteColumn>;
const sqlTable = (table: SyncedTable) => SYNCED[table] as unknown as SQLiteTable;

type Step =
  | { kind: 'insert'; table: SyncedTable; id: string }
  | { kind: 'update'; table: SyncedTable; id: string; before: Row }
  | { kind: 'remove'; table: SyncedTable; row: Row };

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export class Recorder {
  readonly touched = new Set<SyncedTable>();
  private readonly steps: Step[] = [];

  constructor(
    readonly ctx: RepoContext,
    readonly tx: DbOrTx,
  ) {}

  get nowIso(): string {
    return this.ctx.now().toISOString();
  }

  /** A row by id (including soft-deleted tasks), or undefined. */
  find(table: SyncedTable, id: string): Row | undefined {
    return this.tx
      .select()
      .from(sqlTable(table) as never)
      .where(eq(columns(table).id!, id))
      .get() as Row | undefined;
  }

  get(table: SyncedTable, id: string): Row {
    const row = this.find(table, id);
    if (!row) throw notFound(table, id);
    return row;
  }

  /** Columns every new row needs: id, owner and timestamps. */
  base(id = this.ctx.newId()): Row {
    const now = this.nowIso;
    return {
      id,
      user_id: this.ctx.userId,
      created_at: now,
      updated_at: now,
      server_updated_at: now,
      deleted_at: null,
    };
  }

  /** Insert a full row. If a row with this id already exists locally it is replaced by the new values. */
  insert(table: SyncedTable, row: Row): Row {
    const valid = validate(ROW_SCHEMAS[table], row, `Invalid ${table} row`) as Row;
    const existing = this.find(table, valid.id as string);
    if (existing) {
      this.writeUpdate(table, valid.id as string, existing, valid, true);
      return valid;
    }
    this.tx
      .insert(sqlTable(table) as never)
      .values(valid as never)
      .run();
    enqueue(this.tx, this.ctx, { table, rowId: valid.id as string, op: 'insert', data: valid });
    this.steps.push({ kind: 'insert', table, id: valid.id as string });
    this.touched.add(table);
    return valid;
  }

  /**
   * Change some columns of a row. Only columns whose value actually changes are written and pushed.
   * `guard` makes the server apply the change only if those columns still hold these values.
   */
  update(table: SyncedTable, id: string, patch: Row, guard?: Row): Row {
    const existing = this.get(table, id);
    const merged = { ...existing, ...patch, updated_at: this.nowIso };
    const valid = validate(ROW_SCHEMAS[table], merged, `Invalid ${table} change`) as Row;
    return this.writeUpdate(table, id, existing, valid, true, patch, guard);
  }

  private writeUpdate(
    table: SyncedTable,
    id: string,
    existing: Row,
    valid: Row,
    trackStep: boolean,
    requested?: Row,
    guard?: Row,
  ): Row {
    const changedKeys = Object.keys(valid).filter(
      (k) =>
        k !== 'updated_at' &&
        k !== 'created_at' &&
        k !== 'user_id' &&
        k !== 'id' &&
        k !== 'server_updated_at' &&
        (requested === undefined || k in requested) &&
        !same(existing[k], valid[k]),
    );
    if (changedKeys.length === 0) return existing;

    const set: Row = { updated_at: valid.updated_at };
    const before: Row = { updated_at: existing.updated_at };
    for (const k of changedKeys) {
      set[k] = valid[k];
      before[k] = existing[k];
    }
    this.tx
      .update(sqlTable(table) as never)
      .set(set as never)
      .where(eq(columns(table).id!, id))
      .run();
    enqueue(this.tx, this.ctx, { table, rowId: id, op: 'update', data: set, guard });
    if (trackStep) this.steps.push({ kind: 'update', table, id, before });
    this.touched.add(table);
    return { ...existing, ...set };
  }

  /** Delete a row locally and tell the server (it keeps a tombstone). Use `update` with `deleted_at` for tasks. */
  remove(table: SyncedTable, id: string): void {
    const row = this.find(table, id);
    if (!row) return;
    this.tx
      .delete(sqlTable(table) as never)
      .where(eq(columns(table).id!, id))
      .run();
    enqueue(this.tx, this.ctx, { table, rowId: id, op: 'delete' });
    this.steps.push({ kind: 'remove', table, row });
    this.touched.add(table);
  }

  /** Rows of `table` matching simple column equalities. */
  where(table: SyncedTable, match: Record<string, string | number | null>): Row[] {
    const cols = columns(table);
    const conds = Object.entries(match).map(([k, v]) => {
      const col = cols[k];
      if (!col) throw invalid(`Unknown column ${table}.${k}`);
      return v === null ? isNull(col) : eq(col, v);
    });
    return this.tx
      .select()
      .from(sqlTable(table) as never)
      .where(and(...conds))
      .all() as Row[];
  }

  /** The inverse of everything recorded so far, as a function that applies it in its own transaction. */
  undo(): Undo {
    const steps = [...this.steps];
    const ctx = this.ctx;
    return () => {
      write(ctx, (r) => {
        for (const s of [...steps].reverse()) {
          if (s.kind === 'insert') r.remove(s.table, s.id);
          else if (s.kind === 'update') {
            if (r.find(s.table, s.id)) r.update(s.table, s.id, s.before);
          } else r.insert(s.table, s.row);
        }
      });
    };
  }
}

/**
 * Run `fn` in one transaction. Returns what `fn` returns plus an `undo` for everything it did.
 * `onCommitted` runs after the commit, never inside it.
 */
export function write<T>(ctx: RepoContext, fn: (r: Recorder) => T): { value: T; undo: Undo } {
  let recorder!: Recorder;
  const value = (ctx.db as AppDb).transaction((tx) => {
    recorder = new Recorder(ctx, tx);
    return fn(recorder);
  });
  if (recorder.touched.size > 0) ctx.onCommitted?.(recorder.touched);
  return { value, undo: recorder.undo() };
}

/** Run `fn` against the database for reading only: no transaction, nothing recorded, no hooks. */
export function read<T>(ctx: RepoContext, fn: (r: Recorder) => T): T {
  return fn(new Recorder(ctx, ctx.db as AppDb));
}

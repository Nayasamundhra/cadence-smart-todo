import type { SyncedTable } from '@cadence/shared';
import { asc } from 'drizzle-orm';
import { outbox } from '@/data/db/schema';
import { createRepositories, DEV_USER_ID, type RepoContext } from '@/data/repositories';
import { openTestDb } from './memoryDb';

/** The default test clock: Tuesday 1 December 2026, 10:00 UTC. */
export const T0 = '2026-12-01T10:00:00.000Z';

export interface OutboxEntry {
  seq: number;
  table: string;
  rowId: string;
  op: string;
  data: Record<string, unknown> | null;
  guard: Record<string, unknown> | null;
  attempts: number;
}

/**
 * A repository environment for tests: an in-memory database with the real migrations, a movable clock,
 * counter-based ids and a view of the outbox.
 */
export async function createEnv(
  options: { timeZone?: string; now?: string; idPrefix?: string; userId?: string } = {},
) {
  const t = await openTestDb();
  let clock = new Date(options.now ?? T0).getTime();
  let counter = 1000;
  const commits: SyncedTable[][] = [];

  const ctx: RepoContext = {
    db: t.db,
    userId: options.userId ?? DEV_USER_ID,
    now: () => new Date(clock),
    newId: () =>
      `${options.idPrefix ?? '00000000'}-0000-4000-8000-${String(++counter).padStart(12, '0')}`,
    timeZone: () => options.timeZone ?? 'UTC',
    onCommitted: (tables) => commits.push([...tables].sort()),
  };
  const repos = createRepositories(ctx);

  return {
    ctx,
    repos,
    raw: t.raw,
    commits,
    /** Move the clock. Accepts an ISO instant. */
    setNow(iso: string) {
      clock = new Date(iso).getTime();
    },
    advanceMinutes(n: number) {
      clock += n * 60_000;
    },
    /** The pending outbox, oldest first. */
    outbox(): OutboxEntry[] {
      return t.db
        .select()
        .from(outbox)
        .orderBy(asc(outbox.seq))
        .all()
        .map((o) => ({
          seq: o.seq,
          table: o.table_name,
          rowId: o.row_id,
          op: o.op,
          data: o.data ? (JSON.parse(o.data) as Record<string, unknown>) : null,
          guard: o.guard ? (JSON.parse(o.guard) as Record<string, unknown>) : null,
          attempts: o.attempts,
        }));
    },
    clearOutbox() {
      t.raw.exec('delete from _outbox');
    },
    /** Pretend the sync engine tried to send everything. */
    markAttempted() {
      t.raw.exec('update _outbox set attempts = attempts + 1');
    },
    /** A raw row, or undefined. */
    row(table: string, id: string): Record<string, unknown> | undefined {
      return t.raw.prepare(`select * from ${table} where id = ?`).get(id) as
        Record<string, unknown> | undefined;
    },
    rows(table: string): Record<string, unknown>[] {
      return t.raw.prepare(`select * from ${table}`).all() as Record<string, unknown>[];
    },
    close: t.close,
  };
}

export type Env = Awaited<ReturnType<typeof createEnv>>;

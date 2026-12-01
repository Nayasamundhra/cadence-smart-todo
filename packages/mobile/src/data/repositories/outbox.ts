import { and, desc, eq, like, ne, or } from 'drizzle-orm';
import type { SyncedTable } from '@cadence/shared';
import { outbox } from '../db/schema';
import type { DbOrTx } from '../db/types';
import type { RepoContext } from './context';

/**
 * The outbox (doc 04 4.5): every local change appends a mutation, pushed later in `seq` order.
 *
 * Coalescing keeps it small without ever reordering or losing work:
 *  - An `update` merges into the previous mutation only when that one is the LAST entry in the whole outbox,
 *    is for the same row (an insert or an update, neither with a guard) and has never been attempted: a
 *    mutation that may be in flight must not change, or an acknowledged send would drop the merged edit.
 *    Merging into an earlier entry could send a row before a row it points at.
 *  - A `delete` of a row whose insert was never attempted cancels the row's pending mutations entirely,
 *    unless another pending mutation mentions the row (its children). "Never attempted" means
 *    `attempts = 0`: THE SYNC ENGINE MUST INCREMENT `attempts` BEFORE it sends a batch, or a cancel could
 *    drop an insert that already reached the server.
 */

export type Op = 'insert' | 'update' | 'delete';

export interface NewMutation {
  table: SyncedTable;
  rowId: string;
  op: Op;
  /** insert: the full row; update: only the changed columns. */
  data?: Record<string, unknown>;
  /** Apply only if these columns currently equal these values (doc 04 4.5 rule 3). */
  guard?: Record<string, unknown>;
}

export function enqueue(tx: DbOrTx, ctx: RepoContext, m: NewMutation): void {
  const clientTs = ctx.now().toISOString();

  if (m.op === 'update' && m.data && !m.guard) {
    const last = tx.select().from(outbox).orderBy(desc(outbox.seq)).limit(1).get();
    if (
      last &&
      last.table_name === m.table &&
      last.row_id === m.rowId &&
      (last.op === 'insert' || last.op === 'update') &&
      last.guard === null &&
      last.data !== null &&
      last.attempts === 0
    ) {
      const merged = { ...(JSON.parse(last.data) as Record<string, unknown>), ...m.data };
      tx.update(outbox)
        .set({ data: JSON.stringify(merged), client_ts: clientTs })
        .where(eq(outbox.seq, last.seq))
        .run();
      return;
    }
  }

  if (m.op === 'delete') {
    const pending = tx
      .select()
      .from(outbox)
      .where(and(eq(outbox.table_name, m.table), eq(outbox.row_id, m.rowId)))
      .all();
    const hasInsert = pending.some((p) => p.op === 'insert');
    const neverAttempted = pending.every((p) => p.attempts === 0);
    if (hasInsert && neverAttempted) {
      const mentioned = tx
        .select({ seq: outbox.seq })
        .from(outbox)
        .where(
          and(
            ne(outbox.row_id, m.rowId),
            or(like(outbox.data, `%${m.rowId}%`), like(outbox.guard, `%${m.rowId}%`)),
          ),
        )
        .limit(1)
        .get();
      if (!mentioned) {
        for (const p of pending) tx.delete(outbox).where(eq(outbox.seq, p.seq)).run();
        return;
      }
    }
  }

  tx.insert(outbox)
    .values({
      mutation_id: ctx.newId(),
      table_name: m.table,
      row_id: m.rowId,
      op: m.op,
      data: m.data ? JSON.stringify(m.data) : null,
      guard: m.guard ? JSON.stringify(m.guard) : null,
      client_ts: clientTs,
    })
    .run();
}

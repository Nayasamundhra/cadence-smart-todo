import {
  isSyncedTable,
  MAX_PULL_LIMIT,
  pushableColumns,
  SERVER_ONLY_COLUMNS,
  SYNCED_TABLE_NAMES,
  type Mutation,
  type PullRequest,
  type PullResponse,
  type PushResponse,
  type PushResult,
  type SyncedTable,
} from '@cadence/shared';
import { DEV_USER_ID } from '@/data/repositories';
import { SyncTransportError, type SyncTransport } from '@/data/sync/types';

/**
 * An in-process implementation of the sync_push / sync_pull contract (doc 06 6.2), used by the engine
 * tests in CI (doc 08 8.1). It follows the SQL functions' rules (supabase/migrations/20261202000100)
 * step by step; the nightly suite runs the same scenarios against a real local Supabase to catch any
 * difference between the two.
 */

type Row = Record<string, unknown>;

export class FakeServer {
  readonly rows = new Map<SyncedTable, Map<string, Row>>(
    SYNCED_TABLE_NAMES.map((t) => [t, new Map()]),
  );
  readonly processed = new Set<string>();
  /** Extra constraints a test can add: return a SQLSTATE-like code to reject the mutation. */
  rules: ((m: Mutation, current: Row | undefined) => string | null)[] = [
    // The check constraints on tasks (priority 0-4, title 1-500 characters): SQLSTATE 23514.
    (m) => {
      if (m.table !== 'tasks' || !m.data) return null;
      const { priority, title } = m.data as { priority?: unknown; title?: unknown };
      if (typeof priority === 'number' && (priority < 0 || priority > 4)) return '23514';
      if (typeof title === 'string' && (title.length < 1 || title.length > 500)) return '23514';
      return null;
    },
    // The real unique index on tags(user_id, lower(name)) where deleted_at is null.
    (m, current) => {
      if (m.table !== 'tags' || m.op === 'delete') return null;
      const name = (m.data?.name ?? current?.name) as string | undefined;
      if (!name) return null;
      for (const [id, r] of this.rows.get('tags')!) {
        if (
          id !== m.rowId &&
          r.deleted_at === null &&
          String(r.name).toLowerCase() === name.toLowerCase()
        )
          return '23505';
      }
      return null;
    },
  ];
  /** A push containing a mutation this accepts makes the whole call fail with a server error. */
  poison: ((m: Mutation) => boolean) | null = null;

  private clockMs: number;
  private lastMicros = 0;

  constructor(
    now = '2026-12-01T10:00:00.000Z',
    readonly userId = DEV_USER_ID,
  ) {
    this.clockMs = Date.parse(now);
  }

  setNow(iso: string): void {
    this.clockMs = Date.parse(iso);
  }

  now(): number {
    return this.clockMs;
  }

  /** A strictly increasing `server_updated_at`, with microseconds like Postgres' clock_timestamp(). */
  stamp(): string {
    this.lastMicros = Math.max(this.clockMs * 1000, this.lastMicros + 1);
    const ms = Math.floor(this.lastMicros / 1000);
    const micros = this.lastMicros % 1000;
    return new Date(ms).toISOString().replace('Z', `${String(micros).padStart(3, '0')}Z`);
  }

  table(t: SyncedTable): Map<string, Row> {
    return this.rows.get(t)!;
  }

  get(t: SyncedTable, id: string): Row | undefined {
    return this.table(t).get(id);
  }

  live(t: SyncedTable): Row[] {
    return [...this.table(t).values()].filter((r) => r.deleted_at === null);
  }

  /** Put a row in directly, as another client's committed write (for tests). */
  seed(t: SyncedTable, row: Row, stampAt?: string): Row {
    const full: Row = {
      user_id: this.userId,
      deleted_at: null,
      ...row,
      server_updated_at: stampAt ?? this.stamp(),
    };
    this.table(t).set(full.id as string, full);
    return full;
  }

  /** Remove tombstones for good, as the purge job does after 90 days. */
  purgeTombstones(): number {
    let n = 0;
    for (const t of SYNCED_TABLE_NAMES)
      for (const [id, r] of this.table(t)) {
        if (r.deleted_at !== null) {
          this.table(t).delete(id);
          n++;
        }
      }
    return n;
  }

  // ---- sync_push -----------------------------------------------------------------------------------

  push(mutations: Mutation[]): PushResponse {
    if (mutations.length > 100) throw new SyncTransportError('server', 'too many mutations', 400);
    if (this.poison && mutations.some(this.poison)) {
      throw new SyncTransportError('server', 'internal error', 500);
    }
    return { results: mutations.map((m) => this.pushOne(m)) };
  }

  private pushOne(m: Mutation): PushResult {
    const reject = (code: string): PushResult => ({ id: m.id, status: 'rejected', code });
    if (this.processed.has(m.id)) return { id: m.id, status: 'duplicate' };
    if (!isSyncedTable(m.table)) return reject('unknown_table');

    const allowed = new Set(pushableColumns(m.table));
    const data = m.op === 'delete' ? undefined : m.data;
    if (m.op !== 'delete' && !data) return reject('data_required');
    if (data && Object.keys(data).some((k) => !allowed.has(k))) return reject('column_not_allowed');
    if (data && 'id' in data && data.id !== m.rowId) return reject('id_mismatch');
    if (m.guard && Object.keys(m.guard).some((k) => !allowed.has(k)))
      return reject('column_not_allowed');

    const current = this.get(m.table, m.rowId);
    const code = this.rules.map((r) => r(m, current)).find((c) => c !== null && c !== undefined);
    if (code) return reject(code);

    const done = (status: PushResult['status']): PushResult => {
      this.processed.add(m.id);
      return { id: m.id, status };
    };
    const write = (row: Row) =>
      this.table(m.table).set(m.rowId, { ...row, server_updated_at: this.stamp() });

    if (m.op === 'insert' && !current) {
      write({ user_id: this.userId, deleted_at: null, ...data, id: m.rowId });
      return done('applied');
    }
    if (m.op === 'delete') {
      if (!current) return done('missing');
      if (current.deleted_at === null)
        write({ ...current, deleted_at: new Date(this.clockMs).toISOString() });
      return done('applied');
    }
    if (!current) return done('missing');
    if (
      m.op === 'update' &&
      current.deleted_at !== null &&
      !(data && 'deleted_at' in data && data.deleted_at === null)
    ) {
      return done('ignored_deleted');
    }
    if (m.op === 'update' && m.guard) {
      for (const [k, v] of Object.entries(m.guard)) {
        if (JSON.stringify(current[k] ?? null) !== JSON.stringify(v ?? null))
          return done('guard_failed');
      }
    }
    const { id: _id, ...patch } = data!;
    void _id;
    write({ ...current, ...patch });
    return done('applied');
  }

  // ---- sync_pull -----------------------------------------------------------------------------------

  pull(req: PullRequest): PullResponse {
    const overlap = this.clockMs - 2000;
    let remaining = Math.min(Math.max(req.limit ?? MAX_PULL_LIMIT, 1), MAX_PULL_LIMIT);
    const changes: PullResponse['changes'] = {};
    const exact: Record<string, string> = {};
    const maxTs: Record<string, number> = {};
    const missing: PullResponse['missing'] = {};
    let hasMore = false;
    const cursors = req.cursors ?? {};

    for (const t of [...SYNCED_TABLE_NAMES].sort()) {
      const cur = cursors[t];
      if (remaining === 0) {
        hasMore = true;
        if (cur) exact[t] = cur;
        continue;
      }
      const [curTs, curId] = cur ? cur.split('|') : ['', ''];
      const after = [...this.table(t).values()]
        .filter((r) => {
          const ts = r.server_updated_at as string;
          if (!curTs) return true;
          if (ts > curTs) return true;
          return ts === curTs && curId !== undefined && curId !== '' && (r.id as string) > curId;
        })
        .sort(
          (a, b) =>
            (a.server_updated_at as string).localeCompare(b.server_updated_at as string) ||
            (a.id as string).localeCompare(b.id as string),
        );
      const page = after.slice(0, remaining);
      const truncated = after.length > remaining;
      if (page.length > 0) {
        const serverOnly = new Set(SERVER_ONLY_COLUMNS[t] ?? []);
        changes[t] = page.map((r) =>
          Object.fromEntries(Object.entries(r).filter(([k]) => !serverOnly.has(k))),
        );
        const last = page[page.length - 1]!;
        exact[t] = `${last.server_updated_at as string}|${last.id as string}`;
        maxTs[t] = Date.parse(last.server_updated_at as string);
        remaining -= page.length;
        if (truncated) {
          hasMore = true;
          remaining = 0;
        }
      } else if (cur) {
        exact[t] = cur;
        maxTs[t] = Date.parse(curTs!);
      }
    }

    let out = exact;
    if (!hasMore) {
      out = {};
      for (const t of SYNCED_TABLE_NAMES) {
        out[t] = new Date(Math.min(maxTs[t] ?? overlap, overlap)).toISOString();
      }
    }

    for (const [t, ids] of Object.entries(req.refetch ?? {})) {
      if (!isSyncedTable(t)) continue;
      const found = ids.map((id) => this.get(t, id)).filter((r): r is Row => r !== undefined);
      if (found.length > 0) changes[t] = [...(changes[t] ?? []), ...found];
      const foundIds = new Set(found.map((r) => r.id as string));
      const gone = ids.filter((id) => !foundIds.has(id));
      if (gone.length > 0) missing[t] = gone;
    }

    return {
      changes,
      cursors: out,
      hasMore,
      serverTime: new Date(this.clockMs).toISOString(),
      missing,
    };
  }
}

/**
 * One device's connection, with switches for the failures the scenarios need. It wraps any transport:
 * the fake server in CI, the real Supabase transport in the nightly suite.
 */
export class FaultyTransport implements SyncTransport {
  /** Airplane mode. */
  online = true;
  /** Session expired and cannot be refreshed. */
  sessionExpired = false;
  /** The server applies the next push but the response never arrives (scenario 7). */
  loseNextPushResponse = false;
  /** Fail the next push / pull with this error before it reaches the server. */
  failNextPush: SyncTransportError | null = null;
  failNextPull: SyncTransportError | null = null;
  /** Only pushes fail (pull works): "pending edits while a page arrives". */
  pushOffline = false;
  /** Runs after the server has produced a pull reply and before the device receives it (time passing). */
  onPull: (() => void) | null = null;
  /** Every push or pull the device attempted, including ones that failed. */
  calls = 0;
  readonly pushes: Mutation[][] = [];
  readonly pulls: PullRequest[] = [];

  constructor(private readonly inner: SyncTransport) {}

  private gate(): void {
    this.calls++;
    if (!this.online) throw new SyncTransportError('offline', 'No connection');
    if (this.sessionExpired) throw new SyncTransportError('unauthorized', 'Session expired', 401);
  }

  async push(mutations: Mutation[]): Promise<PushResponse> {
    this.gate();
    if (this.pushOffline) throw new SyncTransportError('offline', 'No connection');
    if (this.failNextPush) {
      const e = this.failNextPush;
      this.failNextPush = null;
      throw e;
    }
    this.pushes.push(mutations);
    const response = await this.inner.push(mutations);
    if (this.loseNextPushResponse) {
      this.loseNextPushResponse = false;
      throw new SyncTransportError('offline', 'Connection lost before the reply');
    }
    return response;
  }

  async pull(request: PullRequest): Promise<PullResponse> {
    this.gate();
    if (this.failNextPull) {
      const e = this.failNextPull;
      this.failNextPull = null;
      throw e;
    }
    this.pulls.push(request);
    const response = await this.inner.pull(request);
    this.onPull?.();
    return response;
  }
}

/** A valid `tasks` row as the server would hold it. */
export function taskRow(id: string, title: string) {
  return {
    id,
    created_at: '2026-12-01T09:00:00.000Z',
    updated_at: '2026-12-01T09:00:00.000Z',
    title,
    notes: null,
    priority: 0,
    project_id: null,
    section_id: null,
    parent_task_id: null,
    category_id: null,
    goal_id: null,
    milestone_id: null,
    position: 'a0',
    due_date: null,
    due_time: null,
    due_at: null,
    planned_date: null,
    duration_min: null,
    rrule: null,
    recurrence_mode: null,
    completed_at: null,
    archived_at: null,
    source: 'manual',
  };
}

/** The fake server as a plain transport. */
export class FakeTransport extends FaultyTransport {
  constructor(readonly server: FakeServer) {
    super({
      push: async (m) => server.push(m),
      pull: async (r) => server.pull(r),
    });
  }
}

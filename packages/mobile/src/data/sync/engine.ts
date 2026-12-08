import {
  MAX_PULL_LIMIT,
  MAX_PUSH_BATCH,
  pullResponseSchema,
  SYNCED_TABLE_NAMES,
  type PullResponse,
  type SyncedTable,
} from '@cadence/shared';
import type { ChangeBus } from '../changeBus';
import type { AppDb } from '../db/types';
import { applyPage, purgeOldTombstones, sweepUnseen, wipeSyncedData } from './applyPull';
import {
  clearCursors,
  deleteMeta,
  getMeta,
  META,
  readCursors,
  readRefetch,
  setMeta,
  writeRefetch,
  type RefetchMap,
} from './meta';
import {
  countPending,
  listQuarantined,
  recordFailure,
  removeMutations,
  takeBatch,
  toMutation,
  type OutboxRow,
} from './outboxQueue';
import {
  realTimers,
  SyncTransportError,
  type SyncReason,
  type SyncReport,
  type SyncStatus,
  type SyncTransport,
  type Timers,
} from './types';

/**
 * The sync engine (doc 04 4.5). Push, then pull, one cycle at a time (single-flight): a request that
 * arrives while a cycle runs makes it go round once more instead of overlapping.
 *
 * It knows nothing about React Native: the app wires foreground, connectivity and Realtime events to
 * `requestSync`/`notifyLocalChange`, and tests drive it with a fake transport and manual timers.
 */

export interface SyncEngineOptions {
  db: AppDb;
  transport: SyncTransport;
  /** Told after a pulled page changed these tables, so live queries re-run. */
  bus?: ChangeBus;
  timers?: Timers;
  /** 0..1, for backoff jitter. */
  random?: () => number;
  /** `push_devices.id` of this device, once it has one (Phase 6). */
  deviceId?: () => string | undefined;
  /** One change could not be saved and was reverted (doc 04 4.5). Called once per cycle with the count. */
  onRejected?: (count: number) => void;
  /** Ids and codes for monitoring; never content. */
  report?: (event: SyncReport) => void;
  /** Lets the UI run between batches. Defaults to a macrotask. */
  yieldToUi?: () => Promise<void>;
  debounceMs?: number;
  batchSize?: number;
  pullLimit?: number;
  /** Server-side failures of one mutation before it is quarantined (doc 08 8.3). */
  quarantineAfter?: number;
  /** A device not synced for this long does a full resync (doc 04 4.5). */
  staleAfterMs?: number;
  /** Test hooks. */
  hooks?: {
    /** After `attempts` is bumped, before the request goes out ("killed mid-push"). */
    afterAttempt?: () => void;
    /** Inside the apply transaction ("killed mid-pull-apply"). */
    beforeApplyCommit?: () => void;
  };
}

type Listener = (status: SyncStatus) => void;

const DAY = 86_400_000;
const BACKOFF_BASE_MS = 2_000;
const BACKOFF_CAP_MS = 5 * 60_000;
const INTERVAL_MS = 5 * 60_000;

export class SyncEngine {
  private readonly db: AppDb;
  private readonly transport: SyncTransport;
  private readonly timers: Timers;
  private readonly o: Required<
    Pick<
      SyncEngineOptions,
      'debounceMs' | 'batchSize' | 'pullLimit' | 'quarantineAfter' | 'staleAfterMs'
    >
  >;

  private status: SyncStatus;
  private readonly listeners = new Set<Listener>();

  private started = false;
  private foreground = false;
  /** Stopped by a failure only a person can fix (sign in again, update the app). */
  private halted = false;
  private inFlight: Promise<void> | null = null;
  private again = false;
  private retries = 0;
  private retryTimer: unknown = null;
  private debounceTimer: unknown = null;
  private intervalTimer: unknown = null;
  /** After the server failed a whole batch, send one mutation at a time to find the culprit. */
  private isolate = false;
  private firstPage: { resolve: () => void; reject: (e: unknown) => void } | null = null;

  constructor(private readonly opts: SyncEngineOptions) {
    this.db = opts.db;
    this.transport = opts.transport;
    this.timers = opts.timers ?? realTimers;
    this.o = {
      debounceMs: opts.debounceMs ?? 1_000,
      batchSize: Math.min(opts.batchSize ?? MAX_PUSH_BATCH, MAX_PUSH_BATCH),
      pullLimit: Math.min(opts.pullLimit ?? MAX_PULL_LIMIT, MAX_PULL_LIMIT),
      quarantineAfter: opts.quarantineAfter ?? 10,
      staleAfterMs: opts.staleAfterMs ?? 60 * DAY,
    };
    this.status = this.snapshot('idle');
  }

  // ---- lifecycle -----------------------------------------------------------------------------------

  start(): void {
    this.started = true;
    this.refreshCounts();
  }

  stop(): void {
    this.started = false;
    this.clearTimer('retryTimer');
    this.clearTimer('debounceTimer');
    this.clearTimer('intervalTimer');
  }

  /** The app is in the foreground: sync every 5 minutes (doc 04 4.5). */
  setForeground(foreground: boolean): void {
    this.foreground = foreground;
    this.clearTimer('intervalTimer');
    if (foreground && this.started) {
      const tick = () => {
        void this.requestSync('timer');
        this.intervalTimer = this.timers.setTimeout(tick, INTERVAL_MS);
      };
      this.intervalTimer = this.timers.setTimeout(tick, INTERVAL_MS);
    }
  }

  /** The user signed in again after the session ended: carry on with the outbox intact. */
  resume(): Promise<void> {
    this.halted = false;
    this.retries = 0;
    return this.requestSync('manual');
  }

  // ---- status --------------------------------------------------------------------------------------

  getStatus(): SyncStatus {
    return this.status;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private snapshot(state: SyncStatus['state'], extra: Partial<SyncStatus> = {}): SyncStatus {
    const counts = countPending(this.db);
    const lastSyncAt = getMeta(this.db, META.lastSyncAt);
    return {
      state,
      pending: counts.pending,
      quarantined: counts.quarantined,
      ...(lastSyncAt ? { lastSyncAt } : {}),
      initialSyncing: this.status?.initialSyncing ?? false,
      ...extra,
    };
  }

  private setStatus(state: SyncStatus['state'], extra: Partial<SyncStatus> = {}): void {
    this.status = this.snapshot(state, extra);
    for (const l of [...this.listeners]) l(this.status);
  }

  /** Update the pending counts without changing the state (after a local write). */
  refreshCounts(): void {
    this.setStatus(this.status.state, {
      ...(this.status.error ? { error: this.status.error } : {}),
      initialSyncing: this.status.initialSyncing,
    });
  }

  // ---- triggers ------------------------------------------------------------------------------------

  /** A repository committed a change: sync soon (debounced 1 s). */
  notifyLocalChange(): void {
    this.refreshCounts();
    if (!this.started || this.halted) return;
    this.clearTimer('debounceTimer');
    this.debounceTimer = this.timers.setTimeout(() => {
      this.debounceTimer = null;
      void this.requestSync('local-change');
    }, this.o.debounceMs);
  }

  /**
   * Push then pull. Resolves when the cycle (and one more if requested meanwhile) has finished; it never
   * rejects: failures become the status.
   */
  requestSync(_reason: SyncReason): Promise<void> {
    if (!this.started) return Promise.resolve();
    if (this.halted) return Promise.resolve(); // only resume() lifts a halt
    this.clearTimer('retryTimer');
    if (this.inFlight) {
      this.again = true;
      return this.inFlight;
    }
    this.inFlight = this.loop().finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  /**
   * First sign-in on this device: resolves when the first pulled page is in (so the gate can open) while
   * the rest keeps arriving in the background. Rejects if that first cycle fails.
   */
  runInitialSync(): Promise<void> {
    this.setStatus('syncing', { initialSyncing: true });
    const first = new Promise<void>((resolve, reject) => {
      this.firstPage = { resolve, reject };
    });
    void this.requestSync('initial');
    return first;
  }

  /** Try to send everything now; for sign-out. Returns what is still pending. */
  async flush(): Promise<{ pending: number; quarantined: number }> {
    await this.requestSync('sign-out');
    return countPending(this.db);
  }

  // ---- cycle ---------------------------------------------------------------------------------------

  private async loop(): Promise<void> {
    do {
      this.again = false;
      await this.cycle();
    } while (this.again && !this.halted && this.started);
  }

  private async cycle(): Promise<void> {
    this.setStatus('syncing', {
      ...(this.status.error ? {} : {}),
      initialSyncing: this.status.initialSyncing,
    });
    let rejected = 0;
    try {
      const seen = this.beginResyncIfStale();
      rejected = await this.pushAll();
      await this.pullAll(seen);
      this.retries = 0;
      setMeta(this.db, META.lastSyncAt, new Date(this.timers.now()).toISOString());
      purgeOldTombstones(this.db, new Date(this.timers.now()));
      this.status = { ...this.status, initialSyncing: false };
      this.setStatus('idle', { initialSyncing: false });
      this.firstPage?.resolve();
      this.firstPage = null;
    } catch (e) {
      this.handleFailure(e);
      this.firstPage?.reject(e);
      this.firstPage = null;
    } finally {
      if (rejected > 0) this.opts.onRejected?.(rejected);
    }
  }

  private handleFailure(e: unknown): void {
    const err = e instanceof SyncTransportError ? e : undefined;
    const kind = err?.kind ?? 'internal';
    const message = e instanceof Error ? e.message : 'Sync failed';
    if (kind === 'unauthorized' || kind === 'upgrade_required') {
      this.halted = true;
      this.setStatus('error', { error: { code: kind, message }, initialSyncing: false });
      return;
    }
    if (kind === 'offline' || kind === 'timeout') {
      this.setStatus('offline', { initialSyncing: this.status.initialSyncing });
    } else {
      this.opts.report?.({ kind: kind === 'server' ? 'server_error' : 'apply_failed', code: kind });
      this.setStatus('error', {
        error: { code: kind, message },
        initialSyncing: this.status.initialSyncing,
      });
    }
    this.scheduleRetry();
  }

  private scheduleRetry(): void {
    if (!this.started || this.halted) return;
    const jitter = 0.8 + 0.4 * (this.opts.random?.() ?? Math.random());
    const delay = Math.min(BACKOFF_BASE_MS * 2 ** this.retries, BACKOFF_CAP_MS) * jitter;
    this.retries++;
    this.clearTimer('retryTimer');
    this.retryTimer = this.timers.setTimeout(() => {
      this.retryTimer = null;
      void this.requestSync('retry');
    }, delay);
  }

  // ---- push ----------------------------------------------------------------------------------------

  /** Returns how many mutations the server rejected. */
  private async pushAll(): Promise<number> {
    let rejected = 0;
    let first = true;
    for (;;) {
      const batch = takeBatch(this.db, this.isolate ? 1 : this.o.batchSize);
      if (batch.length === 0) break;
      if (!first) await this.yield();
      first = false;
      this.opts.hooks?.afterAttempt?.();

      let results;
      try {
        results = (await this.transport.push(batch.map(toMutation))).results;
      } catch (e) {
        if (e instanceof SyncTransportError && e.kind === 'server')
          this.blameServerFailure(batch, e);
        throw e;
      }
      this.isolate = false;

      const byId = new Map(results.map((r) => [r.id, r]));
      const refetch: RefetchMap = readRefetch(this.db);
      const settled: string[] = [];
      for (const row of batch) {
        const result = byId.get(row.mutation_id);
        if (!result) continue; // no verdict: keep it, it goes again
        settled.push(row.mutation_id);
        if (result.status === 'rejected') {
          rejected++;
          const t = row.table_name as SyncedTable;
          (refetch[t] ??= []).push(row.row_id);
          this.opts.report?.({
            kind: 'rejected',
            table: row.table_name,
            ...(result.code ? { code: result.code } : {}),
          });
        }
      }
      this.db.transaction((tx) => {
        removeMutations(tx, settled);
        writeRefetch(tx, refetch);
      });
      this.refreshCounts();
    }
    return rejected;
  }

  /** The server errored on a whole batch: narrow it down to one mutation, then count against it. */
  private blameServerFailure(batch: OutboxRow[], e: SyncTransportError): void {
    if (batch.length > 1) {
      this.isolate = true;
      return;
    }
    const row = batch[0]!;
    const quarantined = recordFailure(this.db, row.mutation_id, e.message, this.o.quarantineAfter);
    if (quarantined) {
      this.opts.report?.({ kind: 'quarantined', table: row.table_name });
      this.isolate = false;
    }
    this.refreshCounts();
  }

  /** Mutations the server keeps failing on, for Settings -> Data. */
  quarantinedChanges(): OutboxRow[] {
    return listQuarantined(this.db);
  }

  /** Settings -> Data -> Discard: drop the quarantined changes and bring the server's version of their rows back. */
  async discardQuarantined(): Promise<void> {
    const rows = listQuarantined(this.db);
    const refetch = readRefetch(this.db);
    this.db.transaction((tx) => {
      for (const r of rows) (refetch[r.table_name as SyncedTable] ??= []).push(r.row_id);
      removeMutations(
        tx,
        rows.map((r) => r.mutation_id),
      );
      writeRefetch(tx, refetch);
    });
    this.refreshCounts();
    await this.requestSync('manual');
  }

  // ---- pull ----------------------------------------------------------------------------------------

  /** Decide whether this cycle is a full resync; returns the seen-ids map to sweep with when it is. */
  private beginResyncIfStale(): Map<SyncedTable, Set<string>> | undefined {
    const last = getMeta(this.db, META.lastSyncAt);
    const interrupted = getMeta(this.db, META.resync) === '1';
    const stale = last !== undefined && this.timers.now() - Date.parse(last) > this.o.staleAfterMs;
    if (!interrupted && !stale) return undefined;
    this.db.transaction((tx) => {
      clearCursors(tx);
      setMeta(tx, META.resync, '1');
    });
    return new Map(SYNCED_TABLE_NAMES.map((t) => [t, new Set<string>()]));
  }

  private async pullAll(seen: Map<SyncedTable, Set<string>> | undefined): Promise<void> {
    let previousCursors = '';
    for (let page = 0; ; page++) {
      const cursors = readCursors(this.db);
      const refetch = readRefetch(this.db);
      const deviceId = this.opts.deviceId?.();
      const key = JSON.stringify(cursors);

      const raw = await this.transport.pull({
        cursors,
        limit: this.o.pullLimit,
        ...(deviceId ? { deviceId } : {}),
        ...(Object.keys(refetch).length > 0
          ? { refetch: refetch as Record<string, string[]> }
          : {}),
      });
      const parsed = pullResponseSchema.safeParse(raw);
      if (!parsed.success) {
        throw new SyncTransportError(
          'server',
          'The server sent a reply the app does not understand',
        );
      }
      const response: PullResponse = parsed.data;

      const result = applyPage(this.db, response, refetch, {
        ...(this.opts.report ? { report: this.opts.report } : {}),
        ...(seen ? { seen } : {}),
        ...(this.opts.hooks?.beforeApplyCommit
          ? { beforeCommit: this.opts.hooks.beforeApplyCommit }
          : {}),
      });
      if (result.touched.size > 0) this.opts.bus?.emit(result.touched);
      this.firstPage?.resolve();
      this.firstPage = null;
      this.refreshCounts();

      if (!response.hasMore) break;
      // A server that says "more" but never moves its cursors would loop for ever.
      if (key === previousCursors && result.applied === 0) {
        throw new SyncTransportError('server', 'The server is not advancing the sync cursors');
      }
      previousCursors = key;
      await this.yield();
    }

    if (seen) {
      const touched = sweepUnseen(this.db, seen);
      deleteMeta(this.db, META.resync);
      if (touched.size > 0) this.opts.bus?.emit(touched);
    }
  }

  // ---- reset ---------------------------------------------------------------------------------------

  /**
   * Settings -> Clear local cache and resync: drops the mirrored rows and every cursor, then pulls from
   * scratch. Refuses while changes are pending unless the caller confirmed discarding them.
   */
  async clearLocalAndResync(options: { discardPending?: boolean } = {}): Promise<void> {
    const { pending, quarantined } = countPending(this.db);
    if (pending + quarantined > 0 && !options.discardPending) {
      throw new Error('There are changes that have not synced');
    }
    this.db.transaction((tx) => {
      wipeSyncedData(tx as unknown as AppDb, { discardOutbox: true });
      clearCursors(tx);
      deleteMeta(tx, META.lastSyncAt);
      deleteMeta(tx, META.refetch);
      deleteMeta(tx, META.resync);
    });
    const touched = new Set<SyncedTable>(SYNCED_TABLE_NAMES);
    this.opts.bus?.emit(touched);
    this.refreshCounts();
    await this.requestSync('manual');
  }

  // ---- helpers -------------------------------------------------------------------------------------

  private yield(): Promise<void> {
    return (this.opts.yieldToUi ?? (() => new Promise<void>((r) => setTimeout(r, 0))))();
  }

  private clearTimer(name: 'retryTimer' | 'debounceTimer' | 'intervalTimer'): void {
    if (this[name] !== null) this.timers.clearTimeout(this[name]);
    this[name] = null;
  }
}

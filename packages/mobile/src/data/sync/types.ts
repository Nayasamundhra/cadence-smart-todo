import type { Mutation, PullRequest, PullResponse, PushResponse } from '@cadence/shared';

/**
 * How the sync engine talks to the server (doc 06 6.2). The Supabase implementation lives in
 * `services/syncTransport.ts`; tests use an in-process fake that follows the same contract.
 * An implementation refreshes an expired session once on a 401 (doc 04 4.5) before it gives up.
 */
export interface SyncTransport {
  push(mutations: Mutation[]): Promise<PushResponse>;
  pull(request: PullRequest): Promise<PullResponse>;
}

export type SyncFailureKind =
  /** No connection, DNS failure, connection reset. Retry with backoff; never counts against a mutation. */
  | 'offline'
  | 'timeout'
  /** The session could not be refreshed. Stop until the user signs in again (`resume()`). */
  | 'unauthorized'
  /** The app is too old (426). Stop; show the update screen. */
  | 'upgrade_required'
  /** The server answered with an error for this request (HTTP 4xx/5xx, or a reply that breaks the contract). */
  | 'server';

export class SyncTransportError extends Error {
  constructor(
    readonly kind: SyncFailureKind,
    message: string,
    readonly status?: number,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'SyncTransportError';
  }
}

export type SyncReason =
  | 'initial'
  | 'local-change'
  | 'foreground'
  | 'connectivity'
  | 'realtime'
  | 'pull-to-refresh'
  | 'timer'
  | 'retry'
  | 'manual'
  | 'sign-out';

export type SyncState = 'idle' | 'syncing' | 'offline' | 'error';

export interface SyncStatus {
  state: SyncState;
  /** Changes waiting to be sent (not counting quarantined ones). */
  pending: number;
  /** Changes the server keeps failing on: kept, skipped, shown in Settings -> Data (doc 08 8.3). */
  quarantined: number;
  lastSyncAt?: string;
  error?: { code: SyncFailureKind | 'internal'; message: string };
  /** True from the first sign-in pull until the last page has arrived. */
  initialSyncing: boolean;
}

export interface Timers {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export const realTimers: Timers = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

/** What the engine reports to monitoring. Ids and codes only, never titles or text (doc 08 8.4). */
export interface SyncReport {
  kind: 'rejected' | 'bad_row' | 'quarantined' | 'server_error' | 'apply_failed';
  code?: string;
  table?: string;
  count?: number;
}

import {
  pullResponseSchema,
  pullRpcArgs,
  pushResponseSchema,
  type Mutation,
  type PullRequest,
  type PullResponse,
  type PushResponse,
} from '@cadence/shared';
import { SyncTransportError, type SyncTransport } from '@/data/sync/types';

/**
 * The sync transport over Supabase's two RPCs (doc 06 6.2): `sync_push` and `sync_pull`, called as the
 * signed-in user. It turns what supabase-js returns into the engine's failure kinds:
 *
 *   status 0 (no reply) ............ offline, or timeout when our own 15 s timer fired
 *   401 ........................... refresh the session once and retry; if that fails, unauthorized
 *   426 ........................... upgrade_required
 *   429, 502, 503, 504 ............ offline: the service is busy, nothing is wrong with the mutations
 *   any other error ................ server (the engine isolates and may quarantine the mutation)
 *
 * It takes a minimal client shape so tests can pass a stub and the app passes the real SupabaseClient.
 */

export interface RpcResult {
  data: unknown;
  error: { message: string; code?: string } | null;
  status: number;
}

export interface RpcClient {
  rpc(fn: string, args: Record<string, unknown>, signal?: AbortSignal): PromiseLike<RpcResult>;
  /** Refresh the session; an error with `retryable` means the network failed, not the token. */
  refreshSession(): Promise<{ ok: boolean; offline?: boolean }>;
}

const TIMEOUT_MS = 15_000;
const TRANSIENT = new Set([429, 502, 503, 504]);

async function call(
  client: RpcClient,
  fn: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  for (let attempt = 0; ; attempt++) {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, TIMEOUT_MS);
    let result: RpcResult;
    try {
      result = await client.rpc(fn, args, controller.signal);
    } catch (e) {
      throw new SyncTransportError(
        timedOut ? 'timeout' : 'offline',
        'No reply from the server',
        0,
        {
          cause: e,
        },
      );
    } finally {
      clearTimeout(timer);
    }

    if (!result.error) return result.data;
    const { status, error } = result;

    if (status === 0) {
      throw new SyncTransportError(timedOut ? 'timeout' : 'offline', error.message, 0);
    }
    if (status === 401) {
      if (attempt === 0) {
        const refreshed = await client.refreshSession();
        if (refreshed.ok) continue;
        if (refreshed.offline) throw new SyncTransportError('offline', 'No connection', 0);
      }
      throw new SyncTransportError('unauthorized', 'The session has ended', 401);
    }
    if (status === 426) throw new SyncTransportError('upgrade_required', error.message, 426);
    if (TRANSIENT.has(status)) throw new SyncTransportError('offline', error.message, status);
    throw new SyncTransportError('server', error.message, status);
  }
}

export function createSupabaseTransport(client: RpcClient): SyncTransport {
  return {
    async push(mutations: Mutation[]): Promise<PushResponse> {
      const data = await call(client, 'sync_push', { mutations });
      const parsed = pushResponseSchema.safeParse(data);
      if (!parsed.success) {
        throw new SyncTransportError('server', 'sync_push replied with an unexpected shape');
      }
      return parsed.data;
    },
    async pull(request: PullRequest): Promise<PullResponse> {
      const data = await call(client, 'sync_pull', pullRpcArgs(request));
      const parsed = pullResponseSchema.safeParse(data);
      if (!parsed.success) {
        throw new SyncTransportError('server', 'sync_pull replied with an unexpected shape');
      }
      return parsed.data;
    },
  };
}

import { isAuthRetryableFetchError, type SupabaseClient } from '@supabase/supabase-js';
import type { RpcClient } from './syncTransport';

/**
 * Adapts a real `SupabaseClient` to the minimal shape `createSupabaseTransport` needs. Kept apart from the
 * transport so the transport's tests need no Supabase at all.
 */
export function supabaseRpcClient(client: SupabaseClient): RpcClient {
  return {
    rpc: async (fn, args, signal) => {
      const call = client.rpc(fn, args);
      const { data, error, status } = await (signal ? call.abortSignal(signal) : call);
      return { data, error, status };
    },
    refreshSession: async () => {
      const { error } = await client.auth.refreshSession();
      if (!error) return { ok: true };
      return isAuthRetryableFetchError(error) ? { ok: false, offline: true } : { ok: false };
    },
  };
}

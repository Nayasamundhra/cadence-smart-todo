import type { SyncTransport } from '@/data/sync/types';
import { getSupabase } from './supabase';
import { supabaseRpcClient } from './supabaseRpc';
import { createSupabaseTransport } from './syncTransport';

/** The sync transport the app uses: the user's Supabase client, which refreshes an expired session itself. */
export const createAppTransport = (): SyncTransport =>
  createSupabaseTransport(supabaseRpcClient(getSupabase()));

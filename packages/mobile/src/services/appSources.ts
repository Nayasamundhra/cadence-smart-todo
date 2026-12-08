import { AppState } from 'react-native';
import { addNetworkStateListener, getNetworkStateAsync } from 'expo-network';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { SyncSources } from '@/data/sync/triggers';
import { subscribeToSyncSignal } from './realtimeSignal';
import { getSupabase } from './supabase';

/** A connection is usable when the OS reports one and does not say the internet is unreachable. */
const reachable = (s: { isConnected?: boolean; isInternetReachable?: boolean }): boolean =>
  s.isConnected === true && s.isInternetReachable !== false;

/**
 * The real sources for the sync triggers: the app's foreground state, the OS network state (expo-network) and
 * a Realtime subscription to this account's `user_sync_state` row (doc 04 4.5; the row carries no data, it only
 * says "pull now"). Realtime is best effort: without it the 5-minute timer and the other triggers still sync.
 */
export function createAppSources(userId: string, client?: SupabaseClient): SyncSources {
  return {
    appState: {
      isActive: () => AppState.currentState === 'active',
      subscribe: (listener) => {
        const sub = AppState.addEventListener('change', (s) => listener(s === 'active'));
        return () => sub.remove();
      },
    },
    connectivity: {
      subscribe: (listener) => {
        let live = true;
        void getNetworkStateAsync()
          .then((s) => live && listener(reachable(s)))
          .catch(() => {});
        const sub = addNetworkStateListener((s) => listener(reachable(s)));
        return () => {
          live = false;
          sub.remove();
        };
      },
    },
    realtime: {
      subscribe: (listener) => subscribeToSyncSignal(client ?? getSupabase(), userId, listener),
    },
  };
}

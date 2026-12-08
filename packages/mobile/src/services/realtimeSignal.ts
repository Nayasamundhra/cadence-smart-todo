import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Listens to this account's `user_sync_state` row (doc 04 4.5, doc 05): the row carries no data, a change only
 * means "another device pushed, pull now". Also fires each time the channel (re)joins, since a reconnect may
 * have missed signals. Returns how to stop. Kept free of React Native imports so the real-server suite can run it.
 */
export function subscribeToSyncSignal(
  client: SupabaseClient,
  userId: string,
  listener: () => void,
): () => void {
  const channel = client
    .channel(`sync:${userId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'user_sync_state', filter: `user_id=eq.${userId}` },
      () => listener(),
    )
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') listener();
    });
  return () => {
    void client.removeChannel(channel);
  };
}

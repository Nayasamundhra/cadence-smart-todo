import type { SyncStatus } from '@/data/sync/types';

export type IndicatorState = 'hidden' | 'offline' | 'syncing' | 'error';

/**
 * What the header indicator shows (doc 02 2.7): nothing when synced, a cloud-off icon when offline, turning
 * arrows while a sync has run for more than a second, a warning dot on an error or a stuck change.
 */
export function indicatorState(status: SyncStatus, syncingLongerThan1s: boolean): IndicatorState {
  if (status.state === 'offline') return 'offline';
  if (status.state === 'error' || status.quarantined > 0) return 'error';
  if (status.state === 'syncing' && syncingLongerThan1s) return 'syncing';
  return 'hidden';
}

/** "Just now", "5 min ago", "3 h ago", or the date. */
export function formatLastSynced(iso: string | undefined, now: Date): string {
  if (!iso) return 'Not yet';
  const then = new Date(iso);
  const minutes = Math.floor((now.getTime() - then.getTime()) / 60_000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return then.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

/** The one-line summary of the sync state, for the details sheet and Settings -> Data. */
export function describeStatus(status: SyncStatus): string {
  if (status.state === 'offline')
    return "You're offline. Changes are saved here and will sync when you reconnect.";
  if (status.error?.code === 'unauthorized') return 'Sign in again to keep syncing.';
  if (status.error?.code === 'upgrade_required') return 'Update the app to keep syncing.';
  if (status.state === 'error') return "Syncing hit a problem. We'll keep trying.";
  if (status.quarantined > 0)
    return status.quarantined === 1
      ? "1 change couldn't sync."
      : `${status.quarantined} changes couldn't sync.`;
  if (status.state === 'syncing') return status.initialSyncing ? 'Getting your tasks…' : 'Syncing…';
  if (status.pending > 0)
    return status.pending === 1
      ? '1 change waiting to sync.'
      : `${status.pending} changes waiting to sync.`;
  return 'Everything is synced.';
}

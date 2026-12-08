import type { SyncReason } from './types';

/** Where the triggers come from. The app wires real ones (`services/appSources.ts`); tests pass fakes. */
export interface SyncSources {
  appState: { isActive(): boolean; subscribe(listener: (active: boolean) => void): () => void };
  /** `online` is true when the device can reach the internet. */
  connectivity: { subscribe(listener: (online: boolean) => void): () => void };
  /** Fires when the server says "this account changed, pull now" (and again after a reconnect). */
  realtime: { subscribe(listener: () => void): () => void };
}

/** The slice of the engine the triggers drive. */
export interface TriggerTarget {
  setForeground(foreground: boolean): void;
  requestSync(reason: SyncReason): Promise<void>;
}

/**
 * The events that start a sync besides a local change (doc 04 4.5): the app coming to the foreground, the
 * connection coming back, and the server's Realtime signal. Local changes, the 5-minute timer and retries are
 * inside the engine. Returns a function that stops listening.
 */
export function startSyncTriggers(engine: TriggerTarget, sources: SyncSources): () => void {
  engine.setForeground(sources.appState.isActive());

  const offApp = sources.appState.subscribe((active) => {
    engine.setForeground(active);
    if (active) void engine.requestSync('foreground');
  });

  let online: boolean | undefined;
  const offNet = sources.connectivity.subscribe((now) => {
    const regained = online === false && now;
    online = now;
    if (regained) void engine.requestSync('connectivity');
  });

  const offRealtime = sources.realtime.subscribe(() => void engine.requestSync('realtime'));

  return () => {
    offApp();
    offNet();
    offRealtime();
    engine.setForeground(false);
  };
}

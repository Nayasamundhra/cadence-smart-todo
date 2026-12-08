import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react';
import type { SyncEngine } from './sync/engine';
import type { SyncStatus } from './sync/types';

const SyncContext = createContext<SyncEngine | null>(null);

export function SyncProvider({ engine, children }: { engine: SyncEngine; children: ReactNode }) {
  return <SyncContext.Provider value={engine}>{children}</SyncContext.Provider>;
}

/** The sync engine of the signed-in user (Settings -> Data, sign-out, the indicator). */
export function useSyncEngine(): SyncEngine {
  const engine = useContext(SyncContext);
  if (!engine) throw new Error('useSyncEngine must be used inside <SyncProvider>');
  return engine;
}

/** The engine if there is one (list screens also render in tests and previews without sync). */
export function useOptionalSyncEngine(): SyncEngine | null {
  return useContext(SyncContext);
}

/** Live sync status. */
export function useSyncStatus(): SyncStatus {
  const engine = useSyncEngine();
  return useSyncExternalStore(
    (onChange) => engine.subscribe(() => onChange()),
    () => engine.getStatus(),
  );
}

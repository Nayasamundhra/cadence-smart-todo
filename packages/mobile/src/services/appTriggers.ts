import type { SyncEngine } from '@/data/sync/engine';
import { startSyncTriggers } from '@/data/sync/triggers';
import { createAppSources } from './appSources';

/** Start the app's sync triggers for a signed-in user; returns the function that stops them. */
export const startAppTriggers = (engine: SyncEngine, userId: string): (() => void) =>
  startSyncTriggers(engine, createAppSources(userId));

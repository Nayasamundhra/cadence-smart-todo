/**
 * The same 15 scenarios against a real local Supabase (real Auth, PostgREST and SQL functions), run by
 * Vitest in plain Node. `pnpm test:sync-real` (needs `pnpm db:start`). Nightly in CI (docs/08 8.1).
 */
import { createRealSyncWorld } from '@/test/realWorld';
import { defineSyncScenarios } from './scenarios';

defineSyncScenarios('real local Supabase', createRealSyncWorld);

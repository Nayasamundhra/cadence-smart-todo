/** Saved views against a real local Supabase. `pnpm test:sync-real` (needs `pnpm db:start`). */
import { createRealSyncWorld } from '@/test/realWorld';
import { defineSavedViewSync } from './savedViews';

defineSavedViewSync('real local Supabase', createRealSyncWorld);

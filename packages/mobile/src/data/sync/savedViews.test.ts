import { createFakeSyncWorld } from '@/test/syncWorld';
import { defineSavedViewSync } from './savedViews';

defineSavedViewSync('fake server', async () => createFakeSyncWorld());

import { createFakeSyncWorld } from '@/test/syncWorld';
import { defineSyncScenarios } from './scenarios';

defineSyncScenarios('fake server', async () => createFakeSyncWorld());

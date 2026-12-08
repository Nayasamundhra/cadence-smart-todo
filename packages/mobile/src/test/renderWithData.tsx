import { useState, type ReactElement, type ReactNode } from 'react';
import { SnackbarProvider } from '@/components/ui';
import { SyncProvider } from '@/data/SyncContext';
import { SyncEngine } from '@/data/sync/engine';
import { AuthProvider } from '@/features/auth/AuthProvider';
import { createFakeBackend } from './fakeBackend';
import { createDataContext, DataProvider, type DataContextValue } from '@/data/DataProvider';
import { DEV_USER_ID } from '@/data/repositories';
import type { Scheme } from '@/design';
import { openTestDb, type TestDb } from './memoryDb';
import { T0 } from './repoEnv';
import { renderThemed } from './renderThemed';

export interface DataHarness {
  data: DataContextValue;
  /** A sync engine over the same database whose server never answers; it is never started. */
  engine: SyncEngine;
  testDb: TestDb;
  setNow(iso: string): void;
}

/** A data context over an in-memory database with a movable clock and counter ids. */
export async function createDataHarness(
  options: { now?: string; timeZone?: string } = {},
): Promise<DataHarness> {
  const testDb = await openTestDb();
  let clock = new Date(options.now ?? T0).getTime();
  let counter = 5000;
  const data = createDataContext({
    db: testDb.db,
    userId: DEV_USER_ID,
    now: () => new Date(clock),
    newId: () => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`,
    timeZone: () => options.timeZone ?? 'UTC',
  });
  const engine = new SyncEngine({
    db: testDb.db,
    transport: {
      push: () => new Promise(() => {}),
      pull: () => new Promise(() => {}),
    },
  });
  return {
    data,
    engine,
    testDb,
    setNow: (iso) => {
      clock = new Date(iso).getTime();
    },
  };
}

/** Render a screen or component inside the theme, a snackbar host and the data provider. */
export async function renderWithData(
  ui: ReactElement,
  harness: DataHarness,
  scheme: Scheme = 'light',
) {
  return renderThemed(
    <SnackbarProvider>
      <AuthHarness>
        <DataProvider value={harness.data}>
          <SyncProvider engine={harness.engine}>{ui}</SyncProvider>
        </DataProvider>
      </AuthHarness>
    </SnackbarProvider>,
    scheme,
  );
}

/** Screens read who is signed in; tests get a signed-in fake user. */
function AuthHarness({ children }: { children: ReactNode }) {
  const [fake] = useState(() => {
    const f = createFakeBackend();
    f.storeSession({ id: DEV_USER_ID, email: 'test@example.com', name: 'Test User' });
    return f;
  });
  return (
    <AuthProvider client={fake.client} storage={fake.storage} redirectTo="cadence://auth/callback">
      {children}
    </AuthProvider>
  );
}

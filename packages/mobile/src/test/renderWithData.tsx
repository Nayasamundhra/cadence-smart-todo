import type { ReactElement } from 'react';
import { SnackbarProvider } from '@/components/ui';
import { createDataContext, DataProvider, type DataContextValue } from '@/data/DataProvider';
import { DEV_USER_ID } from '@/data/repositories';
import type { Scheme } from '@/design';
import { openTestDb, type TestDb } from './memoryDb';
import { T0 } from './repoEnv';
import { renderThemed } from './renderThemed';

export interface DataHarness {
  data: DataContextValue;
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
  return {
    data,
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
      <DataProvider value={harness.data}>{ui}</DataProvider>
    </SnackbarProvider>,
    scheme,
  );
}

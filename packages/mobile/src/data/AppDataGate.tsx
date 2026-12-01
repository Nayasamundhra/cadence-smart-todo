import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { useMigrations } from 'drizzle-orm/expo-sqlite/migrator';
import { ErrorState } from '@/components/ui/ErrorState';
import { useTheme } from '@/design';
import { newId } from '@/services/ids';
import { deviceTimeZone } from '@/services/timeZone';
import { createDataContext, DataProvider } from './DataProvider';
import { openAppDb } from './db/open';
import { localMigrations } from './db/migrations.generated';

/**
 * Opens the local database, applies migrations, then renders the app (first-run data is seeded alongside)
 * (doc 03 screen 1: the splash waits for fonts and the local DB, never for the network). A failed migration
 * shows a recovery message; the "reset local data and resync" flow arrives with sync in Phase 3.
 */
export function AppDataGate({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  const [attempt, setAttempt] = useState(0);
  const data = useMemo(
    () => createDataContext({ db: openAppDb(), newId, timeZone: deviceTimeZone }),
    // `attempt` re-opens the database after a failed start.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [attempt],
  );
  const { success, error } = useMigrations(data.db, localMigrations as never);

  // First-run data (a workspace, the six categories, preferences). Idempotent; live queries pick it up.
  useEffect(() => {
    if (success) data.repos.bootstrap.seedDefaults();
  }, [success, data]);

  if (error) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', backgroundColor: colors.bg }}>
        <ErrorState
          message="Couldn't open your data on this device. Try again."
          onRetry={() => setAttempt((n) => n + 1)}
        />
      </View>
    );
  }
  if (!success) return <View style={{ flex: 1, backgroundColor: colors.bg }} />;
  return <DataProvider value={data}>{children}</DataProvider>;
}

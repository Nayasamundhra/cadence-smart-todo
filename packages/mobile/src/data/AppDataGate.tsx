import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { useMigrations } from 'drizzle-orm/expo-sqlite/migrator';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { ErrorState } from '@/components/ui/ErrorState';
import { useSnackbar } from '@/components/ui/Snackbar';
import { useTheme } from '@/design';
import { InitialSyncScreen } from '@/features/sync/InitialSyncScreen';
import { newId } from '@/services/ids';
import { captureError } from '@/services/monitoring';
import { deviceTimeZone } from '@/services/timeZone';
import { createDataContext, DataProvider } from './DataProvider';
import { deleteUserDb, openAppDb } from './db/open';
import { localMigrations } from './db/migrations.generated';
import { createLocalChangeSignal } from './localChangeSignal';
import { exportPendingChanges } from './recovery';
import { SyncProvider } from './SyncContext';
import { SyncEngine } from './sync/engine';
import { getMeta, META } from './sync/meta';
import type { SyncTransport } from './sync/types';

export interface AppDataGateProps {
  /** The signed-in user. Their database is `cadence-<userId>.db`. Mount with `key={userId}`. */
  userId: string;
  /** How the engine reaches the server: Supabase in the app, an in-process fake in tests. */
  createTransport: () => SyncTransport;
  /** Starts the foreground, connectivity and Realtime triggers; returns how to stop them. Omitted in tests. */
  startTriggers?: (engine: SyncEngine, userId: string) => () => void;
  children: ReactNode;
}

/**
 * Opens the signed-in user's local database, applies migrations, starts the sync engine, then renders the app
 * (doc 03 screen 1: the splash waits for the local DB, never for the network). On a device that has never
 * synced this account it waits for the first pulled page behind "Getting your tasks…" (screen 4); every other
 * start opens at once and syncs in the background.
 */
export function AppDataGate({
  userId,
  createTransport,
  startTriggers,
  children,
}: AppDataGateProps) {
  const { colors, space } = useTheme();
  const { show } = useSnackbar();
  const [attempt, setAttempt] = useState(0);
  const [confirmReset, setConfirmReset] = useState(false);
  // `attempt` re-opens the database after a failed start.
  const localChanges = useMemo(
    () => createLocalChangeSignal(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [userId, attempt],
  );
  const data = useMemo(
    () =>
      createDataContext({
        db: openAppDb(userId),
        userId,
        newId,
        timeZone: deviceTimeZone,
        onLocalChange: localChanges.emit,
      }),
    [userId, localChanges],
  );
  const { success, error } = useMigrations(data.db, localMigrations as never);

  const engine = useMemo(
    () =>
      success
        ? new SyncEngine({
            db: data.db,
            bus: data.bus,
            transport: createTransport(),
            onRejected: (count) =>
              show({
                message:
                  count === 1
                    ? "1 change couldn't be saved and was undone."
                    : `${count} changes couldn't be saved and were undone.`,
              }),
            report: (event) =>
              captureError(
                new Error(`sync:${event.kind}:${event.code ?? ''}:${event.table ?? ''}`),
              ),
          })
        : null,
    // The transport factory is stable for the life of the gate.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [success, data],
  );
  // This device has never completed a pull for this account: wait for the first page.
  const needsFirstSync = useMemo(
    () => (engine ? getMeta(data.db, META.lastSyncAt) === undefined : false),
    [engine, data.db],
  );
  const [firstSyncDone, setFirstSyncDone] = useState(false);

  useEffect(() => {
    if (!engine) return;
    engine.start();
    const stopListening = localChanges.subscribe(() => engine.notifyLocalChange());
    const stopTriggers = startTriggers?.(engine, userId);
    let live = true;
    if (needsFirstSync) {
      const finish = () => {
        if (live) setFirstSyncDone(true);
      };
      engine.runInitialSync().then(finish, finish);
    } else {
      void engine.requestSync('foreground');
    }
    return () => {
      live = false;
      stopListening();
      stopTriggers?.();
      engine.stop();
    };
  }, [engine, localChanges, needsFirstSync, startTriggers, userId]);

  if (error) {
    return (
      <View
        style={{ flex: 1, justifyContent: 'center', backgroundColor: colors.bg, gap: space[2] }}
      >
        <ErrorState
          message="Couldn't open your data on this device. Try again."
          onRetry={() => setAttempt((n) => n + 1)}
        />
        <View style={{ alignItems: 'center' }}>
          <Button
            label="Reset local data and resync"
            variant="ghost"
            onPress={() => setConfirmReset(true)}
            testID="reset-local-data"
          />
        </View>
        <Dialog
          visible={confirmReset}
          title="Reset local data?"
          message="Your tasks are downloaded again from your account. Changes that had not synced are saved to a file on this phone first."
          confirmLabel="Reset and resync"
          onCancel={() => setConfirmReset(false)}
          onConfirm={() => {
            setConfirmReset(false);
            exportPendingChanges(data.db);
            deleteUserDb(userId);
            setAttempt((n) => n + 1);
          }}
        />
      </View>
    );
  }
  if (!success || !engine) return <View style={{ flex: 1, backgroundColor: colors.bg }} />;
  if (needsFirstSync && !firstSyncDone) {
    return <InitialSyncScreen engine={engine} onContinue={() => setFirstSyncDone(true)} />;
  }
  return (
    <DataProvider value={data}>
      <SyncProvider engine={engine}>{children}</SyncProvider>
    </DataProvider>
  );
}

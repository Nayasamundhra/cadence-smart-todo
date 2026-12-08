import { useState } from 'react';
import { View } from 'react-native';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { Text } from '@/components/ui/Text';
import { useSyncEngine, useSyncStatus } from '@/data/SyncContext';
import { useTheme } from '@/design/ThemeProvider';
import { describeStatus, formatLastSynced } from '@/features/sync/syncDisplay';

/**
 * Settings -> Data (doc 03 screen 41, doc 08 8.3): sync status and "Sync now", the last sync time, changes
 * that could not sync (with "Discard"), and "Clear local cache and resync".
 */
export function DataSection({ storageUsed }: { storageUsed?: string }) {
  const { space, colors } = useTheme();
  const engine = useSyncEngine();
  const status = useSyncStatus();
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearError, setClearError] = useState<string | null>(null);
  const [showDetails, setShowDetails] = useState(false);

  // Read when asked for, so the list is not computed on every sync tick.
  const stuck = showDetails ? engine.quarantinedChanges() : [];
  const hasUnsynced = status.pending + status.quarantined > 0;

  async function clearAndResync() {
    setConfirmClear(false);
    setClearError(null);
    try {
      await engine.clearLocalAndResync({ discardPending: true });
    } catch {
      setClearError("Couldn't clear the cache. Try again.");
    }
  }

  return (
    <View style={{ gap: space[4] }} testID="settings-data">
      <Text variant="title2" accessibilityRole="header">
        Data
      </Text>
      <View style={{ gap: space[1] }}>
        <Text variant="body" testID="data-status">
          {describeStatus(status)}
        </Text>
        <Text variant="caption" color="textSecondary" testID="data-last-synced">
          Last synced: {formatLastSynced(status.lastSyncAt, new Date())}
        </Text>
        {storageUsed ? (
          <Text variant="caption" color="textSecondary">
            Storage used: {storageUsed}
          </Text>
        ) : null}
      </View>
      <Button
        label="Sync now"
        variant="secondary"
        loading={status.state === 'syncing'}
        onPress={() => void engine.resume()}
        testID="data-sync-now"
      />

      {status.quarantined > 0 ? (
        <View style={{ gap: space[3] }}>
          <Banner
            tone="warning"
            message={
              status.quarantined === 1
                ? "1 change couldn't sync."
                : `${status.quarantined} changes couldn't sync.`
            }
            action={{
              label: showDetails ? 'Hide' : 'Details',
              onPress: () => setShowDetails((v) => !v),
            }}
            testID="data-quarantine"
          />
          {showDetails
            ? stuck.map((c) => (
                <Text
                  key={c.mutation_id}
                  variant="caption"
                  color="textSecondary"
                  testID="data-quarantine-item"
                >
                  {c.op} on {c.table_name}
                  {c.last_error ? `: ${c.last_error}` : ''}
                </Text>
              ))
            : null}
          <Button
            label="Discard these changes"
            variant="danger"
            onPress={() => void engine.discardQuarantined()}
            testID="data-discard"
          />
          <Text variant="caption" style={{ color: colors.textSecondary }}>
            Discarding brings back the server&apos;s version of those items.
          </Text>
        </View>
      ) : null}

      <Button
        label="Clear local cache and resync"
        variant="ghost"
        onPress={() => setConfirmClear(true)}
        testID="data-clear"
      />
      {clearError ? <Banner tone="danger" message={clearError} /> : null}
      <Dialog
        visible={confirmClear}
        title="Clear local cache?"
        message={
          hasUnsynced
            ? `${status.pending + status.quarantined} changes haven't synced and will be lost. Your other data is downloaded again.`
            : 'Your data is downloaded again from your account.'
        }
        confirmLabel="Clear and resync"
        onCancel={() => setConfirmClear(false)}
        onConfirm={() => void clearAndResync()}
      />
    </View>
  );
}

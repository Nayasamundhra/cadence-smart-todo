import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design/ThemeProvider';
import type { SyncEngine } from '@/data/sync/engine';
import type { SyncStatus } from '@/data/sync/types';

/** After this long the screen offers to continue on whatever has arrived. */
export const SLOW_AFTER_MS = 12_000;

/**
 * "Getting your tasks…" (doc 03 screen 4): shown on the first sign-in on a device, until the first page of
 * the pull is in. If it takes long or fails, the person can carry on; the rest keeps arriving in the background.
 */
export function InitialSyncScreen({
  engine,
  onContinue,
}: {
  engine: SyncEngine;
  onContinue: () => void;
}) {
  const { colors, space, layout } = useTheme();
  const [status, setStatus] = useState<SyncStatus>(() => engine.getStatus());
  const [slow, setSlow] = useState(false);

  useEffect(() => engine.subscribe(setStatus), [engine]);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);

  const trouble = slow || status.state === 'offline' || status.state === 'error';
  return (
    <View
      testID="initial-sync"
      style={{
        flex: 1,
        backgroundColor: colors.bg,
        justifyContent: 'center',
        alignItems: 'center',
        padding: layout.screenPadding,
        gap: space[4],
      }}
    >
      <ActivityIndicator color={colors.accent} accessibilityLabel="Loading" />
      <Text variant="title2" accessibilityRole="header">
        Getting your tasks…
      </Text>
      {trouble ? (
        <>
          <Text variant="body" color="textSecondary" style={{ textAlign: 'center' }}>
            {status.state === 'offline'
              ? "You're offline. Your tasks will appear when you reconnect."
              : 'This is taking longer than usual. Your tasks will keep arriving in the background.'}
          </Text>
          <Button
            label="Continue"
            variant="secondary"
            onPress={onContinue}
            testID="initial-sync-continue"
          />
        </>
      ) : null}
    </View>
  );
}

import { useEffect, useState } from 'react';
import { Animated, Easing, View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { Sheet } from '@/components/ui/Sheet';
import { Text } from '@/components/ui/Text';
import { useSyncEngine, useSyncStatus } from '@/data/SyncContext';
import { CloudOff, RefreshCw, TriangleAlert } from '@/design/icons/lucide';
import { useTheme } from '@/design/ThemeProvider';
import { useReduceMotion } from '@/design/useReduceMotion';
import { describeStatus, formatLastSynced, indicatorState } from './syncDisplay';

/** True once `active` has been true for `ms` without a break. */
function useAfterDelay(active: boolean, ms: number): boolean {
  const [elapsed, setElapsed] = useState(false);
  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(() => setElapsed(true), ms);
    return () => {
      clearTimeout(timer);
      setElapsed(false);
    };
  }, [active, ms]);
  return active && elapsed;
}

function Spinning({ children }: { children: React.ReactNode }) {
  const reduceMotion = useReduceMotion();
  const { motion } = useTheme();
  const [turn] = useState(() => new Animated.Value(0));
  const rotate = turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  useEffect(() => {
    if (reduceMotion) return;
    const loop = Animated.loop(
      Animated.timing(turn, {
        toValue: 1,
        duration: motion.duration.slow * 3,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [reduceMotion, turn, motion]);
  return <Animated.View style={{ transform: [{ rotate }] }}>{children}</Animated.View>;
}

/**
 * The header's sync indicator (doc 02 2.7). Hidden when everything is synced; otherwise one small icon, and a tap
 * opens the details (status, last synced, "Sync now").
 */
export function SyncIndicator() {
  const { space, colors } = useTheme();
  const engine = useSyncEngine();
  const status = useSyncStatus();
  const syncingLong = useAfterDelay(status.state === 'syncing', 1_000);
  const [open, setOpen] = useState(false);
  const kind = indicatorState(status, syncingLong);

  if (kind === 'hidden' && !open) return null;
  const icon =
    kind === 'offline' ? (
      <IconButton
        icon={CloudOff}
        accessibilityLabel="Offline. Sync details"
        onPress={() => setOpen(true)}
        testID="sync-indicator"
      />
    ) : kind === 'error' ? (
      <IconButton
        icon={TriangleAlert}
        color="danger"
        badge
        accessibilityLabel="Sync problem. Details"
        onPress={() => setOpen(true)}
        testID="sync-indicator"
      />
    ) : (
      <Spinning>
        <IconButton
          icon={RefreshCw}
          accessibilityLabel="Syncing. Details"
          onPress={() => setOpen(true)}
          testID="sync-indicator"
        />
      </Spinning>
    );

  return (
    <>
      {kind !== 'hidden' ? icon : null}
      <Sheet visible={open} onClose={() => setOpen(false)} title="Sync">
        <View style={{ gap: space[3], paddingBottom: space[6] }} testID="sync-details">
          <Text variant="body" style={{ color: colors.text }}>
            {describeStatus(status)}
          </Text>
          <Text variant="caption" color="textSecondary">
            Last synced: {formatLastSynced(status.lastSyncAt, new Date())}
          </Text>
          <Button
            label="Sync now"
            variant="secondary"
            loading={status.state === 'syncing'}
            onPress={() => void engine.resume()}
            testID="sync-now"
          />
        </View>
      </Sheet>
    </>
  );
}

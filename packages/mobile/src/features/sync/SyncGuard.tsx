import { useEffect, useRef, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import { useSyncEngine, useSyncStatus } from '@/data/SyncContext';
import { useTheme } from '@/design/ThemeProvider';
import { useAuth } from '@/features/auth/AuthProvider';
import { APP_NAME } from '@/lib/appInfo';

/**
 * Shows the sync problems the person has to act on (doc 08 8.3), around the signed-in app:
 *  - the session ended: a banner "Sign in again to keep syncing" that cannot be dismissed, until they do;
 *  - the app is too old (426): a blocking "update" screen, with a way to carry on with local data.
 * When the session is back, a halted engine is resumed so the outbox drains.
 */
export function SyncGuard({ children }: { children: ReactNode }) {
  const { colors, space, layout } = useTheme();
  const router = useRouter();
  const { state } = useAuth();
  const engine = useSyncEngine();
  const status = useSyncStatus();
  const [dismissedUpdate, setDismissedUpdate] = useState(false);
  const expired = state.status === 'signedIn' && state.sessionExpired;

  // Signing back in lifts the halt and sends what is waiting.
  const wasExpired = useRef(false);
  useEffect(() => {
    if (wasExpired.current && !expired) void engine.resume();
    wasExpired.current = expired;
  }, [expired, engine]);

  if (status.error?.code === 'upgrade_required' && !dismissedUpdate) {
    return (
      <View
        testID="update-required"
        style={{
          flex: 1,
          backgroundColor: colors.bg,
          justifyContent: 'center',
          padding: layout.screenPadding,
          gap: space[4],
        }}
      >
        <Text variant="title1" accessibilityRole="header">
          Update {APP_NAME} to keep syncing
        </Text>
        <Text variant="body" color="textSecondary">
          This version is too old to talk to the server. Your tasks are safe on this phone and stay
          readable. Install the latest version from the store, then come back.
        </Text>
        <Button label="Try again" onPress={() => void engine.resume()} testID="update-retry" />
        <Button
          label="Continue with my tasks"
          variant="ghost"
          onPress={() => setDismissedUpdate(true)}
          testID="update-dismiss"
        />
      </View>
    );
  }

  const needsSignIn = expired || status.error?.code === 'unauthorized';
  return (
    <View style={{ flex: 1 }}>
      {needsSignIn ? (
        <Banner
          tone="warning"
          message="Sign in again to keep syncing"
          action={{ label: 'Sign in', onPress: () => router.push('/reauth') }}
          testID="sign-in-again-banner"
        />
      ) : null}
      {children}
    </View>
  );
}

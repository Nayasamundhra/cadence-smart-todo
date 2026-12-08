import { useState } from 'react';
import { View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design/ThemeProvider';
import { useAuth } from './AuthProvider';
import type { OAuthProvider } from './authApi';
import { authFailureMessage } from './authErrors';

/**
 * "Continue with Apple" and "Continue with Google" (doc 03 screens 2 and 4). Both open the provider in the
 * system browser (web OAuth, PKCE) on iOS and Android. A cancelled attempt shows nothing.
 */
export function SocialButtons() {
  const { space } = useTheme();
  const { api } = useAuth();
  const [busy, setBusy] = useState<OAuthProvider | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function go(provider: OAuthProvider) {
    setBusy(provider);
    setError(null);
    const result = await api.signInWithProvider(provider);
    setBusy(null);
    if (!result.ok && result.failure !== 'cancelled') setError(authFailureMessage(result.failure));
  }

  return (
    <View style={{ gap: space[3] }}>
      <Button
        label="Continue with Apple"
        variant="secondary"
        size="lg"
        loading={busy === 'apple'}
        disabled={busy !== null}
        onPress={() => void go('apple')}
        testID="continue-apple"
      />
      <Button
        label="Continue with Google"
        variant="secondary"
        size="lg"
        loading={busy === 'google'}
        disabled={busy !== null}
        onPress={() => void go('google')}
        testID="continue-google"
      />
      {error ? (
        <Text
          variant="caption"
          color="danger"
          accessibilityLiveRegion="polite"
          testID="social-error"
        >
          {error}
        </Text>
      ) : null}
    </View>
  );
}

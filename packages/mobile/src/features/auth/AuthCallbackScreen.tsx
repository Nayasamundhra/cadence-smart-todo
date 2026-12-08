import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useGlobalSearchParams, useRouter } from 'expo-router';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design/ThemeProvider';
import { useAuth } from './AuthProvider';
import { authFailureMessage, type AuthFailure } from './authErrors';

/**
 * The deep link that email confirmation, password reset and the OAuth browser return to
 * (`<scheme>://auth/callback?code=...`). It trades the code for a session; the session change moves the
 * gate on its own (onboarding, or the reset-password screen). Only on failure does the person see this screen.
 */
export function AuthCallbackScreen() {
  const { colors, space, layout } = useTheme();
  const router = useRouter();
  const { api } = useAuth();
  const params = useGlobalSearchParams<{
    code?: string;
    error?: string;
    error_description?: string;
  }>();
  const [failure, setFailure] = useState<AuthFailure | null>(null);

  useEffect(() => {
    const query = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (typeof v === 'string') query.set(k, v);
    let live = true;
    void api.completeFromUrl(`callback?${query.toString()}`).then((result) => {
      if (live && !result.ok) setFailure(result.failure);
    });
    return () => {
      live = false;
    };
    // The params of one link are read once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.code, params.error, params.error_description]);

  return (
    <View
      testID="auth-callback"
      style={{
        flex: 1,
        backgroundColor: colors.bg,
        justifyContent: 'center',
        padding: layout.screenPadding,
        gap: space[4],
      }}
    >
      <Text variant="title2" accessibilityRole="header">
        {failure ? "We couldn't finish that" : 'Signing you in…'}
      </Text>
      {failure ? (
        <>
          <Text variant="body" color="textSecondary">
            {authFailureMessage(failure)}
          </Text>
          <Button label="Back" onPress={() => router.replace('/')} />
        </>
      ) : null}
    </View>
  );
}

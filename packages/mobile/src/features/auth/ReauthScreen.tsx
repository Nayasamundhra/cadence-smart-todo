import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design/ThemeProvider';
import { useAuth } from './AuthProvider';
import { AuthScaffold } from './AuthScaffold';
import { authFailureMessage, type AuthFailure } from './authErrors';
import { PasswordInput } from './PasswordInput';
import { SocialButtons } from './SocialButtons';

/**
 * "Sign in again to keep syncing" (doc 08 8.3). The session ended while the app was in use; local data and the
 * outbox are intact. Signing in as the same account resumes sync; another account opens its own database.
 */
export function ReauthScreen() {
  const { space } = useTheme();
  const router = useRouter();
  const { state, api } = useAuth();
  const email = state.status === 'signedIn' ? state.email : null;
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<AuthFailure | null>(null);

  async function submit() {
    if (!email || password === '') {
      setFailure('invalid_credentials');
      return;
    }
    setBusy(true);
    setFailure(null);
    const result = await api.signIn(email, password);
    setBusy(false);
    if (result.ok) router.back();
    else setFailure(result.failure);
  }

  return (
    <AuthScaffold
      title="Sign in again"
      subtitle="Your tasks are safe on this phone. Sign in to keep them syncing."
      onBack={() => router.back()}
      testID="reauth"
    >
      {email ? (
        <Text variant="body" color="textSecondary">
          {email}
        </Text>
      ) : null}
      <View style={{ gap: space[4] }}>
        <PasswordInput
          label="Password"
          value={password}
          onChangeText={setPassword}
          autoComplete="current-password"
          returnKeyType="done"
          onSubmitEditing={() => void submit()}
        />
      </View>
      {failure ? (
        <Banner tone="danger" message={authFailureMessage(failure)} testID="reauth-error" />
      ) : null}
      <Button
        label="Sign in"
        size="lg"
        loading={busy}
        onPress={() => void submit()}
        testID="reauth-submit"
      />
      <SocialButtons />
    </AuthScaffold>
  );
}

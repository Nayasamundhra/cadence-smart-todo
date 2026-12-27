import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design/ThemeProvider';
import { useAuth } from './AuthProvider';
import { AuthScaffold } from './AuthScaffold';
import { authFailureMessage, type AuthFailure } from './authErrors';
import { CheckEmailPanel } from './CheckEmailPanel';
import { PasswordInput } from './PasswordInput';
import { SocialButtons } from './SocialButtons';

/**
 * Screen 4. Wrong credentials give one generic message; an unverified address returns to the
 * "Check your email" state. Signing in changes the session and the gate does the rest.
 */
export function LoginScreen() {
  const { space } = useTheme();
  const router = useRouter();
  const { api } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<AuthFailure | null>(null);
  const [unverified, setUnverified] = useState<string | null>(null);

  async function submit() {
    if (email.trim() === '' || password === '') {
      setFailure('invalid_credentials');
      return;
    }
    setBusy(true);
    setFailure(null);
    const result = await api.signIn(email, password);
    setBusy(false);
    if (result.ok) return;
    if (result.failure === 'email_not_confirmed') setUnverified(email.trim());
    else setFailure(result.failure);
  }

  if (unverified) {
    return (
      <AuthScaffold
        title="Check your email"
        onBack={() => setUnverified(null)}
        testID="login-unverified"
      >
        <CheckEmailPanel
          email={unverified}
          startCooldown={false}
          onUseDifferentEmail={() => setUnverified(null)}
        />
      </AuthScaffold>
    );
  }

  return (
    <AuthScaffold title="Welcome back" onBack={() => router.back()} testID="login">
      <View style={{ gap: space[4] }}>
        <Input
          label="Email"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          keyboardType="email-address"
          textContentType="emailAddress"
          returnKeyType="next"
          testID="login-email"
        />
        <PasswordInput
          label="Password"
          value={password}
          onChangeText={setPassword}
          autoComplete="current-password"
          returnKeyType="done"
          onSubmitEditing={() => void submit()}
          testID="login-password"
        />
      </View>
      {failure ? (
        <Banner tone="danger" message={authFailureMessage(failure)} testID="login-error" />
      ) : null}
      <Button
        label="Sign in"
        size="lg"
        loading={busy}
        onPress={() => void submit()}
        testID="login-submit"
      />
      <Button
        label="Forgot password?"
        variant="ghost"
        onPress={() => router.push('/forgot-password')}
        testID="forgot-password"
      />
      <Text variant="caption" color="textSecondary" style={{ textAlign: 'center' }}>
        or
      </Text>
      <SocialButtons />
    </AuthScaffold>
  );
}

import { useState } from 'react';
import { useRouter } from 'expo-router';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { useAuth } from './AuthProvider';
import { AuthScaffold } from './AuthScaffold';
import { authFailureMessage } from './authErrors';
import { validateEmail } from './validation';

/** Screen 5 (first half): the answer never says whether the address has an account. */
export function ForgotPasswordScreen() {
  const router = useRouter();
  const { api } = useAuth();
  const [email, setEmail] = useState('');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setTouched(true);
    if (validateEmail(email)) return;
    setBusy(true);
    setError(null);
    const result = await api.requestPasswordReset(email);
    setBusy(false);
    if (result.ok) setSent(true);
    else setError(authFailureMessage(result.failure));
  }

  return (
    <AuthScaffold
      title="Reset your password"
      subtitle="Enter your email and we will send you a link."
      onBack={() => router.back()}
      testID="forgot-password-screen"
    >
      <Input
        label="Email"
        value={email}
        onChangeText={setEmail}
        onBlur={() => setTouched(true)}
        error={touched ? validateEmail(email) : undefined}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        keyboardType="email-address"
        textContentType="emailAddress"
        returnKeyType="done"
        onSubmitEditing={() => void submit()}
      />
      {sent ? (
        <Banner
          tone="info"
          message="If an account exists, we've sent a link."
          testID="forgot-password-sent"
        />
      ) : null}
      {error ? <Banner tone="danger" message={error} testID="forgot-password-error" /> : null}
      <Button
        label={sent ? 'Send again' : 'Send link'}
        size="lg"
        loading={busy}
        onPress={() => void submit()}
        testID="forgot-password-submit"
      />
    </AuthScaffold>
  );
}

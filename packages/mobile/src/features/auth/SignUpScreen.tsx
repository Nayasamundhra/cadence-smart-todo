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
import { validateEmail, validateName, validateNewPassword } from './validation';

type Touched = { name?: boolean; email?: boolean; password?: boolean };

/** Screen 3: name, email, password. Success becomes the "Check your email" state (verification is required). */
export function SignUpScreen() {
  const { space } = useTheme();
  const router = useRouter();
  const { api } = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [touched, setTouched] = useState<Touched>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<AuthFailure | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const errors = {
    name: validateName(name),
    email: validateEmail(email),
    password: validateNewPassword(password),
  };

  async function submit() {
    setTouched({ name: true, email: true, password: true });
    if (errors.name || errors.email || errors.password) return;
    setBusy(true);
    setFailure(null);
    const result = await api.signUp({ name, email, password });
    setBusy(false);
    if (result.ok) setSentTo(email.trim());
    else setFailure(result.failure);
  }

  if (sentTo) {
    return (
      <AuthScaffold title="Check your email" onBack={() => router.back()} testID="sign-up-sent">
        <CheckEmailPanel email={sentTo} onUseDifferentEmail={() => setSentTo(null)} />
      </AuthScaffold>
    );
  }

  return (
    <AuthScaffold title="Create your account" onBack={() => router.back()} testID="sign-up">
      <View style={{ gap: space[4] }}>
        <Input
          label="Name"
          value={name}
          onChangeText={setName}
          onBlur={() => setTouched((t) => ({ ...t, name: true }))}
          error={touched.name ? errors.name : undefined}
          autoCapitalize="words"
          autoComplete="name"
          textContentType="name"
          returnKeyType="next"
        />
        <Input
          label="Email"
          value={email}
          onChangeText={setEmail}
          onBlur={() => setTouched((t) => ({ ...t, email: true }))}
          error={touched.email ? errors.email : undefined}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          keyboardType="email-address"
          textContentType="emailAddress"
          returnKeyType="next"
        />
        <PasswordInput
          label="Password"
          value={password}
          onChangeText={setPassword}
          onBlur={() => setTouched((t) => ({ ...t, password: true }))}
          error={touched.password ? errors.password : undefined}
          showStrength
          autoComplete="new-password"
          returnKeyType="done"
          onSubmitEditing={() => void submit()}
        />
      </View>
      {failure ? (
        <View style={{ gap: space[2] }}>
          <Banner tone="danger" message={authFailureMessage(failure)} testID="sign-up-error" />
          {failure === 'email_taken' ? (
            <Button
              label="Sign in instead"
              variant="ghost"
              onPress={() => router.replace('/login')}
            />
          ) : null}
        </View>
      ) : null}
      <Button
        label="Create account"
        size="lg"
        loading={busy}
        onPress={() => void submit()}
        testID="sign-up-submit"
      />
      <Text variant="caption" color="textSecondary">
        We will email you a link to confirm your address.
      </Text>
    </AuthScaffold>
  );
}

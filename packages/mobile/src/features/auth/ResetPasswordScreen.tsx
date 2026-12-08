import { useState } from 'react';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { useAuth } from './AuthProvider';
import { AuthScaffold } from './AuthScaffold';
import { authFailureMessage } from './authErrors';
import { PasswordInput } from './PasswordInput';
import { validateConfirm, validateNewPassword } from './validation';

/** Screen 5 (second half): reached from the email link. The session already exists; the gate holds it here. */
export function ResetPasswordScreen() {
  const { api, finishRecovery } = useAuth();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const passwordError = validateNewPassword(password);
  const confirmError = validateConfirm(password, confirm);

  async function submit() {
    setTouched(true);
    if (passwordError || confirmError) return;
    setBusy(true);
    setError(null);
    const result = await api.updatePassword(password);
    setBusy(false);
    if (result.ok) finishRecovery();
    else setError(authFailureMessage(result.failure));
  }

  return (
    <AuthScaffold title="Choose a new password" testID="reset-password">
      <PasswordInput
        label="New password"
        value={password}
        onChangeText={setPassword}
        error={touched ? passwordError : undefined}
        showStrength
        autoComplete="new-password"
        returnKeyType="next"
      />
      <PasswordInput
        label="Confirm password"
        value={confirm}
        onChangeText={setConfirm}
        error={touched ? confirmError : undefined}
        autoComplete="new-password"
        returnKeyType="done"
        onSubmitEditing={() => void submit()}
      />
      {error ? <Banner tone="danger" message={error} testID="reset-password-error" /> : null}
      <Button
        label="Save password"
        size="lg"
        loading={busy}
        onPress={() => void submit()}
        testID="reset-password-submit"
      />
    </AuthScaffold>
  );
}

import { useEffect, useState } from 'react';
import { Linking, Platform, View } from 'react-native';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design/ThemeProvider';
import { useAuth } from './AuthProvider';
import { authFailureMessage } from './authErrors';
import { useCountdown } from './useCountdown';

export const RESEND_COOLDOWN_SECONDS = 60;

/** Opens the mail app (best effort; the inbox itself cannot be targeted on every device). */
function openMailApp() {
  Linking.openURL(Platform.OS === 'ios' ? 'message://' : 'mailto:').catch(() => {});
}

/**
 * The "Check your email" state of sign-up, also shown when someone signs in with an unverified address
 * (doc 03 screens 3 and 4). Resend has a 60 s cooldown.
 */
export function CheckEmailPanel({
  email,
  onUseDifferentEmail,
  startCooldown = true,
}: {
  email: string;
  onUseDifferentEmail: () => void;
  /** False when a verification email was not just sent (sign-in with an unverified address). */
  startCooldown?: boolean;
}) {
  const { space } = useTheme();
  const { api } = useAuth();
  const { seconds, start } = useCountdown();
  const [message, setMessage] = useState<{ tone: 'info' | 'danger'; text: string } | null>(null);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (startCooldown) start(RESEND_COOLDOWN_SECONDS);
  }, [startCooldown, start]);

  async function resend() {
    setSending(true);
    setMessage(null);
    const result = await api.resendVerification(email);
    setSending(false);
    if (result.ok) {
      start(RESEND_COOLDOWN_SECONDS);
      setMessage({ tone: 'info', text: 'We sent the email again.' });
    } else {
      setMessage({ tone: 'danger', text: authFailureMessage(result.failure) });
    }
  }

  return (
    <View style={{ gap: space[4] }} testID="check-email">
      <Text variant="body" color="textSecondary">
        We sent a link to {email}. Open it on this phone to confirm your account.
      </Text>
      <Button label="Open mail app" size="lg" onPress={openMailApp} testID="open-mail" />
      <Button
        label={seconds > 0 ? `Resend email in ${seconds} s` : 'Resend email'}
        variant="secondary"
        disabled={seconds > 0}
        loading={sending}
        onPress={() => void resend()}
        testID="resend-email"
      />
      <Button label="Use a different email" variant="ghost" onPress={onUseDifferentEmail} />
      {message ? (
        <Banner tone={message.tone} message={message.text} testID="check-email-message" />
      ) : null}
    </View>
  );
}

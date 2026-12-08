import { useState } from 'react';
import { View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import { Bell } from '@/design/icons/lucide';
import { useTheme } from '@/design/ThemeProvider';
import { APP_NAME } from '@/lib/appInfo';
import { AuthScaffold } from '@/features/auth/AuthScaffold';
import { requestNotificationPermission } from '@/services/notificationPermission';
import { storage } from '@/services/storage';
import { useOnboarding } from './OnboardingProvider';

/** Key of the local record of the answer; never re-prompt automatically (doc 03 screen 8). */
export const NOTIFICATION_ANSWER_KEY = 'notifications.answer';

/**
 * Screen 8: explains the two default notification types, then asks the OS. "Not now" skips. Either way
 * onboarding is marked complete and the gate opens Today.
 */
export function NotificationsScreen() {
  const { colors, space } = useTheme();
  const { complete } = useOnboarding();
  const [busy, setBusy] = useState(false);

  async function finish(ask: boolean) {
    setBusy(true);
    if (ask) {
      const result = await requestNotificationPermission();
      storage.setString(NOTIFICATION_ANSWER_KEY, result);
    } else {
      storage.setString(NOTIFICATION_ANSWER_KEY, 'skipped');
    }
    await complete();
  }

  return (
    <AuthScaffold
      title="Stay on track"
      subtitle="We can remind you about tasks at the time you choose, and send a short plan for your day."
      testID="notifications"
    >
      <Card elevated style={{ flexDirection: 'row', gap: space[3], alignItems: 'center' }}>
        <Bell size={24} color={colors.accent} />
        <View style={{ flex: 1, gap: space[1] }}>
          <Text variant="caption" color="textSecondary">
            {APP_NAME} · now
          </Text>
          <Text variant="bodyStrong">Send the report</Text>
          <Text variant="caption" color="textSecondary">
            Due today at 9:00
          </Text>
        </View>
      </Card>
      <View style={{ gap: space[2] }}>
        <Text variant="body">Task reminders: a nudge when a task is due.</Text>
        <Text variant="body">Daily plan: a morning summary of your day.</Text>
      </View>
      <Button
        label="Turn on notifications"
        size="lg"
        loading={busy}
        onPress={() => void finish(true)}
        testID="notifications-allow"
      />
      <Button
        label="Not now"
        variant="ghost"
        disabled={busy}
        onPress={() => void finish(false)}
        testID="notifications-skip"
      />
    </AuthScaffold>
  );
}

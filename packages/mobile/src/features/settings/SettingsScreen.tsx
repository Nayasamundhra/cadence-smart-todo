import { ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import * as Application from 'expo-application';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design/ThemeProvider';
import { APP_NAME } from '@/lib/appInfo';
import { DataSection } from './DataSection';

/**
 * General settings (screen 41). Phase 3 adds the Data group; the other groups (general, appearance,
 * notifications, assistant) arrive in the phases that own those features.
 */
export function SettingsScreen() {
  const { colors, space, layout } = useTheme();
  const router = useRouter();
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-settings">
      <ScreenHeader title="Settings" onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: layout.screenPadding, gap: space[8] }}>
        <DataSection />
        <View style={{ gap: space[1] }}>
          <Text variant="title2" accessibilityRole="header">
            About
          </Text>
          <Text variant="caption" color="textSecondary">
            {APP_NAME} {Application.nativeApplicationVersion ?? ''}
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}

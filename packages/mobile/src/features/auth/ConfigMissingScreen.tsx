import { View } from 'react-native';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design/ThemeProvider';

/** Shown by a build that has no Supabase URL or anon key, instead of crashing at start-up. */
export function ConfigMissingScreen() {
  const { colors, space, layout } = useTheme();
  return (
    <View
      testID="config-missing"
      style={{
        flex: 1,
        backgroundColor: colors.bg,
        justifyContent: 'center',
        padding: layout.screenPadding,
        gap: space[3],
      }}
    >
      <Text variant="title2" accessibilityRole="header">
        This build is not connected to a server
      </Text>
      <Text variant="body" color="textSecondary">
        Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY and rebuild.
      </Text>
    </View>
  );
}

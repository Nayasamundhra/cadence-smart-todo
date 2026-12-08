import { View } from 'react-native';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design/ThemeProvider';
import { APP_NAME } from '@/lib/appInfo';

/** Screen 1: the wordmark on the background colour while the session and the first answers are read locally. */
export function SplashScreen() {
  const { colors } = useTheme();
  return (
    <View
      testID="splash"
      style={{
        flex: 1,
        backgroundColor: colors.bg,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Text variant="display" color="accent" accessibilityLabel={APP_NAME}>
        {APP_NAME}
      </Text>
    </View>
  );
}

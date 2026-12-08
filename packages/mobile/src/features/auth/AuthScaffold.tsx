import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IconButton } from '@/components/ui/IconButton';
import { Text } from '@/components/ui/Text';
import { ChevronLeft } from '@/design/icons/lucide';
import { useTheme } from '@/design/ThemeProvider';

export interface AuthScaffoldProps {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  children: ReactNode;
  testID?: string;
}

/** The frame of every auth screen: safe areas, a scrolling body that stays above the keyboard, a heading. */
export function AuthScaffold({ title, subtitle, onBack, children, testID }: AuthScaffoldProps) {
  const { colors, space, layout } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View testID={testID} style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top }}>
      <View style={{ paddingHorizontal: layout.screenPadding, paddingTop: space[2] }}>
        {onBack ? (
          <IconButton icon={ChevronLeft} accessibilityLabel="Back" onPress={onBack} />
        ) : (
          <View />
        )}
      </View>
      <ScrollView
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingHorizontal: layout.screenPadding,
          paddingTop: space[4],
          paddingBottom: insets.bottom + space[8],
          gap: space[5],
        }}
      >
        <View style={{ gap: space[2] }}>
          <Text variant="display" accessibilityRole="header">
            {title}
          </Text>
          {subtitle ? (
            <Text variant="body" color="textSecondary">
              {subtitle}
            </Text>
          ) : null}
        </View>
        {children}
      </ScrollView>
    </View>
  );
}

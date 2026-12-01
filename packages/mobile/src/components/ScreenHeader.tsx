import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IconButton } from '@/components/ui/IconButton';
import { Text } from '@/components/ui/Text';
import { ChevronLeft } from '@/design/icons/lucide';
import { useTheme } from '@/design/ThemeProvider';

export interface ScreenHeaderProps {
  title: string;
  /** A caption under the title (a count, a date). */
  subtitle?: string;
  /** Show a back button and call this when it is pressed. */
  onBack?: () => void;
  /** Header actions on the right (icon buttons, a menu). */
  right?: ReactNode;
  /** Use the display serif for the title (the Today date, doc 02 2.3). */
  display?: boolean;
  testID?: string;
}

/** The header every screen uses: back button, title (and optional caption), actions. Respects the top inset. */
export function ScreenHeader({
  title,
  subtitle,
  onBack,
  right,
  display = false,
  testID,
}: ScreenHeaderProps) {
  const { space, layout } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      testID={testID}
      style={{
        paddingTop: insets.top + space[2],
        paddingHorizontal: layout.screenPadding,
        paddingBottom: space[2],
        gap: space[1],
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          minHeight: layout.touchMin,
        }}
      >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            flex: 1,
            marginLeft: onBack ? -space[3] : 0,
          }}
        >
          {onBack && (
            <IconButton
              icon={ChevronLeft}
              accessibilityLabel="Back"
              onPress={onBack}
              testID="header-back"
            />
          )}
          <Text
            variant={display ? 'display' : 'title1'}
            accessibilityRole="header"
            numberOfLines={2}
            style={{ flex: 1 }}
          >
            {title}
          </Text>
        </View>
        {right ? <View style={{ flexDirection: 'row', alignItems: 'center' }}>{right}</View> : null}
      </View>
      {subtitle ? (
        <Text variant="callout" color="textSecondary">
          {subtitle}
        </Text>
      ) : null}
    </View>
  );
}

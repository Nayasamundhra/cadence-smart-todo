import { Pressable } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Plus } from '@/design/icons/lucide';
import { useTheme } from '@/design/ThemeProvider';
import { haptics } from '@/services/haptics';

export interface FabProps {
  onPress: () => void;
  accessibilityLabel?: string;
  /** Lift it above the tab bar (tab screens); stack screens sit at the bottom safe area. */
  aboveTabBar?: boolean;
  testID?: string;
}

/** The floating add button: 56, accent fill, bottom-right, 16 above the tab bar (doc 02 2.7). */
export function Fab({
  onPress,
  accessibilityLabel = 'Add task',
  aboveTabBar = false,
  testID = 'fab',
}: FabProps) {
  const { colors, layout, space, controls, elevation, radius } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={() => {
        haptics.light();
        onPress();
      }}
      style={({ pressed }) => ({
        position: 'absolute',
        right: space[4],
        bottom: space[4] + (aboveTabBar ? layout.tabBarHeight : insets.bottom),
        width: layout.fabSize,
        height: layout.fabSize,
        borderRadius: radius.full,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colors.accent,
        transform: [{ scale: pressed ? 0.94 : 1 }],
        ...elevation.float,
      })}
    >
      <Plus
        size={controls.iconSize.bar}
        color={colors.onAccent}
        strokeWidth={controls.iconStroke}
      />
    </Pressable>
  );
}

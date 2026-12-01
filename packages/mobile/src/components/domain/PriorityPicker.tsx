import { Pressable, View } from 'react-native';
import { Text } from '@/components/ui/Text';
import { Flag } from '@/design/icons/lucide';
import { useTheme } from '@/design/ThemeProvider';
import type { PriorityLevel } from '@/design/tokens';
import { haptics } from '@/services/haptics';

export const PRIORITY_LABELS = ['None', 'Low', 'Medium', 'High', 'Urgent'] as const;
const LEVELS: PriorityLevel[] = [0, 1, 2, 3, 4];

export interface PriorityPickerProps {
  value: PriorityLevel;
  onChange: (value: PriorityLevel) => void;
  testID?: string;
}

/** Five options in a row: a flag in the priority colour plus its label (doc 02 2.6). Never colour alone. */
export function PriorityPicker({ value, onChange, testID }: PriorityPickerProps) {
  const theme = useTheme();
  const { colors, space, radius, layout } = theme;
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel="Priority"
      testID={testID}
      style={{ flexDirection: 'row', gap: space[1] }}
    >
      {LEVELS.map((level) => {
        const selected = level === value;
        return (
          <Pressable
            key={level}
            accessibilityRole="radio"
            accessibilityLabel={`${PRIORITY_LABELS[level]} priority`}
            accessibilityState={{ selected }}
            testID={testID ? `${testID}-${level}` : undefined}
            onPress={() => {
              if (!selected) haptics.light();
              onChange(level);
            }}
            style={{
              flex: 1,
              minHeight: layout.touchMin,
              alignItems: 'center',
              justifyContent: 'center',
              gap: space[1],
              borderRadius: radius.md,
              backgroundColor: selected ? colors.accentSoft : colors.surfaceAlt,
            }}
          >
            <Flag
              size={theme.controls.iconSize.row}
              color={theme.priority(level)}
              strokeWidth={theme.controls.iconStroke}
              fill={selected && level > 0 ? theme.priority(level) : 'none'}
            />
            <Text variant="caption" color={selected ? 'accent' : 'textSecondary'} numberOfLines={1}>
              {PRIORITY_LABELS[level]}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

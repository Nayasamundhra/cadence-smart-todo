import { Pressable, View } from 'react-native';
import { SWATCH_KEYS } from '@cadence/shared';
import { Check } from '@/design/icons/lucide';
import { useTheme } from '@/design/ThemeProvider';
import type { SwatchKey } from '@/design/tokens';

export interface SwatchPickerProps {
  value: string;
  onChange: (key: SwatchKey) => void;
  /** Names the group for screen readers, e.g. "Colour". */
  accessibilityLabel?: string;
  testID?: string;
}

/** The ten colour swatches of doc 02 2.2 in a wrapping row. The key is stored, never the hex. */
export function SwatchPicker({
  value,
  onChange,
  accessibilityLabel = 'Colour',
  testID = 'swatch-picker',
}: SwatchPickerProps) {
  const theme = useTheme();
  const { space, layout, radius, colors } = theme;
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={accessibilityLabel}
      testID={testID}
      style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[1] }}
    >
      {SWATCH_KEYS.map((key) => {
        const selected = key === value;
        return (
          <Pressable
            key={key}
            testID={`${testID}-${key}`}
            accessibilityRole="radio"
            accessibilityLabel={key}
            accessibilityState={{ selected, checked: selected }}
            onPress={() => onChange(key)}
            style={{
              width: layout.touchMin,
              height: layout.touchMin,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <View
              style={{
                width: space[8],
                height: space[8],
                borderRadius: radius.full,
                backgroundColor: theme.swatch(key),
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {selected && (
                <Check
                  size={theme.controls.iconSize.row}
                  color={colors.surface}
                  strokeWidth={theme.controls.iconStroke}
                />
              )}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

import { Pressable, View } from 'react-native';
import { PROJECT_ICON_NAMES, projectIcon } from '@/design/icons/projectIcons';
import { useTheme } from '@/design/ThemeProvider';

export interface IconPickerProps {
  value: string;
  onChange: (name: string) => void;
  /** A swatch colour for the selected icon. */
  tint?: string;
  accessibilityLabel?: string;
  testID?: string;
}

/** The icon grid for projects and saved views (doc 03 screen 20). */
export function IconPicker({
  value,
  onChange,
  tint,
  accessibilityLabel = 'Icon',
  testID = 'icon-picker',
}: IconPickerProps) {
  const theme = useTheme();
  const { colors, space, layout, radius } = theme;
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={accessibilityLabel}
      testID={testID}
      style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[1] }}
    >
      {PROJECT_ICON_NAMES.map((name) => {
        const selected = name === value;
        const Icon = projectIcon(name);
        return (
          <Pressable
            key={name}
            testID={`${testID}-${name}`}
            accessibilityRole="radio"
            accessibilityLabel={name.replace(/-/g, ' ')}
            accessibilityState={{ selected, checked: selected }}
            onPress={() => onChange(name)}
            style={{
              width: layout.touchMin,
              height: layout.touchMin,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: radius.md,
              backgroundColor: selected ? colors.accentSoft : 'transparent',
            }}
          >
            <Icon
              size={theme.controls.iconSize.bar}
              color={selected ? (tint ?? colors.accent) : colors.textSecondary}
              strokeWidth={theme.controls.iconStroke}
            />
          </Pressable>
        );
      })}
    </View>
  );
}

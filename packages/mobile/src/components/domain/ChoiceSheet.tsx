import { Pressable, ScrollView, View } from 'react-native';
import { Sheet } from '@/components/ui/Sheet';
import { Text } from '@/components/ui/Text';
import { Check } from '@/design/icons/lucide';
import { useTheme } from '@/design/ThemeProvider';

export interface Choice {
  id: string;
  label: string;
  /** A resolved colour for a leading dot. */
  dot?: string;
}

export interface ChoiceSheetProps {
  visible: boolean;
  title: string;
  choices: readonly Choice[];
  selectedId: string | null;
  /** When set, a first row with this label chooses "nothing" (calls `onSelect(null)`). */
  noneLabel?: string;
  onSelect: (id: string | null) => void;
  onClose: () => void;
  testID?: string;
}

/** A short single-choice list in a sheet: categories, sections, durations. */
export function ChoiceSheet({
  visible,
  title,
  choices,
  selectedId,
  noneLabel,
  onSelect,
  onClose,
  testID,
}: ChoiceSheetProps) {
  const theme = useTheme();
  const { colors, space, layout } = theme;
  const row = (id: string | null, label: string, dot?: string) => {
    const selected = id === selectedId;
    return (
      <Pressable
        key={id ?? 'none'}
        testID={testID ? `${testID}-${id ?? 'none'}` : undefined}
        accessibilityRole="radio"
        accessibilityLabel={label}
        accessibilityState={{ selected }}
        onPress={() => {
          onSelect(id);
          onClose();
        }}
        style={{
          minHeight: layout.rowMinHeight,
          flexDirection: 'row',
          alignItems: 'center',
          gap: space[3],
          paddingHorizontal: layout.screenPadding,
        }}
      >
        {dot ? (
          <View
            style={{
              width: space[3],
              height: space[3],
              borderRadius: theme.radius.full,
              backgroundColor: dot,
            }}
          />
        ) : null}
        <Text variant="body" style={{ flex: 1 }}>
          {label}
        </Text>
        {selected && (
          <Check
            size={theme.controls.iconSize.row}
            color={colors.accent}
            strokeWidth={theme.controls.iconStroke}
          />
        )}
      </Pressable>
    );
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={title}
      snapPoints={['50%']}
      scrollable
      testID={testID}
    >
      <ScrollView>
        {noneLabel ? row(null, noneLabel) : null}
        {choices.map((c) => row(c.id, c.label, c.dot))}
      </ScrollView>
    </Sheet>
  );
}

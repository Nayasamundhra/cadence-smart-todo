import { Pressable, ScrollView } from 'react-native';
import { Sheet } from '@/components/ui/Sheet';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design/ThemeProvider';

export interface SheetAction {
  id: string;
  label: string;
  destructive?: boolean;
  disabled?: boolean;
}

export interface ActionSheetProps {
  visible: boolean;
  title?: string;
  actions: readonly SheetAction[];
  onSelect: (id: string) => void;
  onClose: () => void;
  testID?: string;
}

/**
 * A short list of actions in a sheet. Used where a long press should open actions (a project card, a board
 * column) and where a native menu cannot wrap a pressable child, so the same actions stay reachable for
 * screen readers (doc 02 2.9: every drag or long press has a plain alternative).
 */
export function ActionSheet({
  visible,
  title,
  actions,
  onSelect,
  onClose,
  testID = 'action-sheet',
}: ActionSheetProps) {
  const { space, layout } = useTheme();
  return (
    <Sheet visible={visible} onClose={onClose} title={title} scrollable testID={testID}>
      <ScrollView style={{ paddingBottom: space[4] }}>
        {actions.map((a) => (
          <Pressable
            key={a.id}
            testID={`${testID}-${a.id}`}
            accessibilityRole="button"
            accessibilityLabel={a.label}
            accessibilityState={{ disabled: !!a.disabled }}
            disabled={a.disabled}
            onPress={() => {
              onClose();
              onSelect(a.id);
            }}
            style={{
              minHeight: layout.rowMinHeight,
              justifyContent: 'center',
              paddingHorizontal: layout.screenPadding,
            }}
          >
            <Text
              variant="body"
              color={a.destructive ? 'danger' : a.disabled ? 'textTertiary' : 'text'}
            >
              {a.label}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
    </Sheet>
  );
}

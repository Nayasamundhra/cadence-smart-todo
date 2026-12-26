import { useState } from 'react';
import { ScrollView } from 'react-native';
import { IconPicker } from '@/components/domain/IconPicker';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Sheet } from '@/components/ui/Sheet';
import { useTheme } from '@/design/ThemeProvider';

export interface SaveViewSheetProps {
  visible: boolean;
  title?: string;
  initialName?: string;
  initialIcon?: string;
  error?: string;
  onSave: (name: string, icon: string) => void;
  onClose: () => void;
}

/** "Save as view" (screen 24) and the rename of a saved view: a name and an icon. */
export function SaveViewSheet({
  visible,
  title = 'Save as view',
  initialName = '',
  initialIcon = 'filter',
  error,
  onSave,
  onClose,
}: SaveViewSheetProps) {
  return (
    <Sheet visible={visible} onClose={onClose} title={title} scrollable testID="save-view-sheet">
      {visible ? (
        <SaveViewForm
          initialName={initialName}
          initialIcon={initialIcon}
          error={error}
          onSave={onSave}
        />
      ) : null}
    </Sheet>
  );
}

function SaveViewForm({
  initialName,
  initialIcon,
  error,
  onSave,
}: Pick<SaveViewSheetProps, 'initialName' | 'initialIcon' | 'error' | 'onSave'>) {
  const { space, layout } = useTheme();
  const [name, setName] = useState(initialName ?? '');
  const [icon, setIcon] = useState(initialIcon ?? 'filter');
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ padding: layout.screenPadding, gap: space[3] }}
    >
      <Input
        label="Name"
        value={name}
        onChangeText={setName}
        maxLength={60}
        autoFocus
        error={error}
        onSubmitEditing={() => name.trim() && onSave(name, icon)}
        testID="save-view-name"
      />
      <IconPicker value={icon} onChange={setIcon} />
      <Button
        label="Save"
        disabled={name.trim() === ''}
        onPress={() => onSave(name, icon)}
        testID="save-view-save"
      />
    </ScrollView>
  );
}

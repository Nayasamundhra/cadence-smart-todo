import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Sheet } from '@/components/ui/Sheet';
import { Text } from '@/components/ui/Text';
import { useRepos } from '@/data/DataProvider';
import { useTags } from '@/data/queries/hooks';
import { Check, Plus } from '@/design/icons/lucide';
import { useTheme } from '@/design/ThemeProvider';
import type { SwatchKey } from '@/design/tokens';

export interface TagPickerProps {
  visible: boolean;
  selectedIds: readonly string[];
  onChange: (ids: string[]) => void;
  onClose: () => void;
}

/** Searchable multi-select with create-on-type (doc 02 2.6 TagPicker). Tags are made as soon as they are typed. */
export function TagPicker({ visible, selectedIds, onChange, onClose }: TagPickerProps) {
  const theme = useTheme();
  const { colors, space, layout } = theme;
  const repos = useRepos();
  const tags = useTags();
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const matches = tags.filter((t) => t.name.toLowerCase().includes(q));
  const exact = tags.some((t) => t.name.toLowerCase() === q);

  const toggle = (id: string) =>
    onChange(selectedIds.includes(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id]);

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Tags"
      snapPoints={['70%']}
      scrollable
      testID="tag-picker"
    >
      <View style={{ paddingHorizontal: layout.screenPadding, paddingBottom: space[2] }}>
        <Input
          label="Search tags"
          value={query}
          onChangeText={setQuery}
          placeholder="Search or create"
          testID="tag-search"
        />
      </View>
      <ScrollView keyboardShouldPersistTaps="handled">
        {matches.map((t) => {
          const selected = selectedIds.includes(t.id);
          return (
            <Pressable
              key={t.id}
              testID={`tag-option-${t.id}`}
              accessibilityRole="checkbox"
              accessibilityLabel={t.name}
              accessibilityState={{ checked: selected }}
              onPress={() => toggle(t.id)}
              style={{
                minHeight: layout.rowMinHeight,
                flexDirection: 'row',
                alignItems: 'center',
                gap: space[3],
                paddingHorizontal: layout.screenPadding,
              }}
            >
              <View
                style={{
                  width: space[3],
                  height: space[3],
                  borderRadius: theme.radius.full,
                  backgroundColor: theme.swatch(t.color as SwatchKey),
                }}
              />
              <Text variant="body" style={{ flex: 1 }}>
                {t.name}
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
        })}
        {q !== '' && !exact && (
          <Pressable
            testID="tag-create"
            accessibilityRole="button"
            accessibilityLabel={`Create tag ${query.trim()}`}
            onPress={() => {
              const created = repos.tags.create({ name: query.trim() }).value;
              if (!selectedIds.includes(created.id)) onChange([...selectedIds, created.id]);
              setQuery('');
            }}
            style={{
              minHeight: layout.rowMinHeight,
              flexDirection: 'row',
              alignItems: 'center',
              gap: space[3],
              paddingHorizontal: layout.screenPadding,
            }}
          >
            <Plus
              size={theme.controls.iconSize.row}
              color={colors.accent}
              strokeWidth={theme.controls.iconStroke}
            />
            <Text variant="bodyStrong" color="accent">{`Create tag "${query.trim()}"`}</Text>
          </Pressable>
        )}
      </ScrollView>
      <View style={{ padding: layout.screenPadding }}>
        <Button label="Done" onPress={onClose} testID="tag-done" />
      </View>
    </Sheet>
  );
}

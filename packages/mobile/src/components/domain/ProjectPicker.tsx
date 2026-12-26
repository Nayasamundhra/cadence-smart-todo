import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { Input } from '@/components/ui/Input';
import { ListHeader } from '@/components/ui/ListHeader';
import { Sheet } from '@/components/ui/Sheet';
import { Text } from '@/components/ui/Text';
import { useRepos } from '@/data/DataProvider';
import { useProjects, useWorkspaces } from '@/data/queries/hooks';
import { Check, Inbox, Plus } from '@/design/icons/lucide';
import { useTheme } from '@/design/ThemeProvider';
import type { SwatchKey } from '@/design/tokens';

export interface ProjectPickerProps {
  visible: boolean;
  /** The chosen project, or null for the Inbox. */
  selectedId: string | null;
  onSelect: (projectId: string | null) => void;
  onClose: () => void;
}

/**
 * Searchable list of projects grouped by workspace, Inbox first, "Create project" at the end
 * (doc 02 2.6 ProjectPicker). A new project goes into the first workspace.
 */
export function ProjectPicker({ visible, selectedId, onSelect, onClose }: ProjectPickerProps) {
  const theme = useTheme();
  const { colors, space, layout } = theme;
  const repos = useRepos();
  const projects = useProjects();
  const workspaces = useWorkspaces();
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();

  const matches = projects.filter((p) => !p.archived_at && p.name.toLowerCase().includes(q));
  const groups = new Map<string, typeof matches>();
  for (const p of matches)
    groups.set(p.workspace_name, [...(groups.get(p.workspace_name) ?? []), p]);
  const exact = projects.some((p) => p.name.toLowerCase() === q);
  const firstWorkspace = workspaces.find((w) => !w.archived_at);

  const choose = (id: string | null) => {
    onSelect(id);
    setQuery('');
    onClose();
  };

  const row = (
    key: string,
    label: string,
    selected: boolean,
    onPress: () => void,
    dot?: string,
    testID?: string,
  ) => (
    <Pressable
      key={key}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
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
      ) : (
        <Inbox
          size={theme.controls.iconSize.row}
          color={colors.textSecondary}
          strokeWidth={theme.controls.iconStroke}
        />
      )}
      <Text variant="body" style={{ flex: 1 }} numberOfLines={1}>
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

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Project"
      snapPoints={['70%']}
      scrollable
      testID="project-picker"
    >
      <View style={{ paddingHorizontal: layout.screenPadding, paddingBottom: space[2] }}>
        <Input
          label="Search projects"
          value={query}
          onChangeText={setQuery}
          placeholder="Search or create"
          testID="project-search"
        />
      </View>
      <ScrollView keyboardShouldPersistTaps="handled">
        {(q === '' || 'inbox'.includes(q)) &&
          row(
            'inbox',
            'Inbox',
            selectedId === null,
            () => choose(null),
            undefined,
            'project-option-inbox',
          )}
        {[...groups.entries()].map(([workspace, items]) => (
          <View key={workspace}>
            <ListHeader title={workspace} />
            {items.map((p) =>
              row(
                p.id,
                p.name,
                p.id === selectedId,
                () => choose(p.id),
                theme.swatch(p.color as SwatchKey),
                `project-option-${p.id}`,
              ),
            )}
          </View>
        ))}
        {q !== '' && !exact && firstWorkspace && (
          <Pressable
            testID="project-create"
            accessibilityRole="button"
            accessibilityLabel={`Create project ${query.trim()}`}
            onPress={() => {
              const created = repos.projects.create({
                workspace_id: firstWorkspace.id,
                name: query.trim(),
              });
              choose(created.value.id);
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
            <Text variant="bodyStrong" color="accent">{`Create project "${query.trim()}"`}</Text>
          </Pressable>
        )}
      </ScrollView>
    </Sheet>
  );
}

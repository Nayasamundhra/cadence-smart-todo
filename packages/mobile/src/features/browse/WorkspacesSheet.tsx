import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { SwatchPicker } from '@/components/domain/SwatchPicker';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { ListHeader } from '@/components/ui/ListHeader';
import { Sheet } from '@/components/ui/Sheet';
import { useSnackbar } from '@/components/ui/Snackbar';
import { Text } from '@/components/ui/Text';
import { useRepos } from '@/data/DataProvider';
import { useWorkspaces } from '@/data/queries/hooks';
import { ArrowDown, ArrowUp, Pencil, Plus } from '@/design/icons/lucide';
import { IconButton } from '@/components/ui/IconButton';
import { useTheme } from '@/design/ThemeProvider';
import type { SwatchKey } from '@/design/tokens';
import { errorMessage } from '@/lib/errorMessage';

type Mode = { kind: 'list' } | { kind: 'edit'; id: string | null };

/**
 * Workspaces (O-01): create, rename, recolour, reorder and archive. Doc 03 gives the switcher but no screen for
 * managing the workspaces, so this sheet opens from the switcher's edit button in Browse.
 */
export function WorkspacesSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const theme = useTheme();
  const { space, layout } = theme;
  const repos = useRepos();
  const snackbar = useSnackbar();
  const workspaces = useWorkspaces();
  const [mode, setMode] = useState<Mode>({ kind: 'list' });
  const [name, setName] = useState('');
  const [color, setColor] = useState<SwatchKey>('slate');
  const [error, setError] = useState<string | undefined>();

  const active = workspaces.filter((w) => !w.archived_at);
  const archived = workspaces.filter((w) => w.archived_at);

  const close = () => {
    setMode({ kind: 'list' });
    setError(undefined);
    onClose();
  };
  const startEdit = (id: string | null) => {
    const w = workspaces.find((x) => x.id === id);
    setName(w?.name ?? '');
    setColor((w?.color as SwatchKey | undefined) ?? 'slate');
    setError(undefined);
    setMode({ kind: 'edit', id });
  };
  const save = () => {
    if (mode.kind !== 'edit') return;
    try {
      if (mode.id) repos.workspaces.update(mode.id, { name, color });
      else repos.workspaces.create({ name, color });
      setMode({ kind: 'list' });
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const move = (id: string, dir: 'up' | 'down') => {
    const i = active.findIndex((w) => w.id === id);
    const list = active.map((w) => w.id);
    if (dir === 'up' && i > 0)
      repos.workspaces.reorder(id, { afterId: list[i - 2] ?? null, beforeId: list[i - 1]! });
    if (dir === 'down' && i < list.length - 1)
      repos.workspaces.reorder(id, { afterId: list[i + 1]!, beforeId: list[i + 2] ?? null });
  };
  const archive = (id: string, on: boolean) => {
    const result = on ? repos.workspaces.archive(id) : repos.workspaces.unarchive(id);
    setMode({ kind: 'list' });
    snackbar.show({
      message: on ? 'Workspace archived' : 'Workspace restored',
      actionLabel: 'Undo',
      onAction: result.undo,
    });
  };

  const editing = mode.kind === 'edit' ? workspaces.find((w) => w.id === mode.id) : undefined;

  return (
    <Sheet
      visible={visible}
      onClose={close}
      title={mode.kind === 'edit' ? (mode.id ? 'Edit workspace' : 'New workspace') : 'Workspaces'}
      snapPoints={['70%']}
      scrollable
      testID="workspaces-sheet"
    >
      {mode.kind === 'list' ? (
        <ScrollView>
          {active.map((w, i) => (
            <View
              key={w.id}
              style={{
                minHeight: layout.rowMinHeight,
                flexDirection: 'row',
                alignItems: 'center',
                gap: space[2],
                paddingLeft: layout.screenPadding,
              }}
            >
              <View
                style={{
                  width: space[3],
                  height: space[3],
                  borderRadius: theme.radius.full,
                  backgroundColor: theme.swatch(w.color as SwatchKey),
                }}
              />
              <Text variant="body" style={{ flex: 1 }} numberOfLines={1}>
                {w.name}
              </Text>
              <IconButton
                icon={ArrowUp}
                accessibilityLabel={`Move ${w.name} up`}
                disabled={i === 0}
                onPress={() => move(w.id, 'up')}
                testID={`ws-up-${w.id}`}
              />
              <IconButton
                icon={ArrowDown}
                accessibilityLabel={`Move ${w.name} down`}
                disabled={i === active.length - 1}
                onPress={() => move(w.id, 'down')}
                testID={`ws-down-${w.id}`}
              />
              <IconButton
                icon={Pencil}
                accessibilityLabel={`Edit ${w.name}`}
                onPress={() => startEdit(w.id)}
                testID={`ws-edit-${w.id}`}
              />
            </View>
          ))}
          <Pressable
            testID="ws-new"
            accessibilityRole="button"
            accessibilityLabel="New workspace"
            onPress={() => startEdit(null)}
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
              color={theme.colors.accent}
              strokeWidth={theme.controls.iconStroke}
            />
            <Text variant="bodyStrong" color="accent">
              New workspace
            </Text>
          </Pressable>
          {archived.length > 0 && <ListHeader title="Archived" />}
          {archived.map((w) => (
            <View
              key={w.id}
              style={{
                minHeight: layout.rowMinHeight,
                flexDirection: 'row',
                alignItems: 'center',
                paddingHorizontal: layout.screenPadding,
                gap: space[3],
              }}
            >
              <Text variant="body" color="textSecondary" style={{ flex: 1 }} numberOfLines={1}>
                {w.name}
              </Text>
              <Button
                label="Restore"
                variant="ghost"
                size="sm"
                accessibilityLabel={`Restore ${w.name}`}
                onPress={() => archive(w.id, false)}
                testID={`ws-restore-${w.id}`}
              />
            </View>
          ))}
        </ScrollView>
      ) : (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: layout.screenPadding, gap: space[4] }}
        >
          <Input
            label="Name"
            value={name}
            onChangeText={setName}
            error={error}
            maxLength={60}
            testID="ws-name"
          />
          <View style={{ gap: space[1] }}>
            <Text variant="caption" color="textSecondary">
              Colour
            </Text>
            <SwatchPicker value={color} onChange={setColor} testID="ws-color" />
          </View>
          <Button label="Save" onPress={save} disabled={name.trim() === ''} testID="ws-save" />
          {editing && active.length > 1 ? (
            <Button
              label="Archive workspace"
              variant="secondary"
              onPress={() => archive(editing.id, true)}
              testID="ws-archive"
            />
          ) : null}
          <Button label="Back" variant="ghost" onPress={() => setMode({ kind: 'list' })} />
        </ScrollView>
      )}
    </Sheet>
  );
}

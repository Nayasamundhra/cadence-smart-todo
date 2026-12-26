import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import Swipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import { IconPicker } from '@/components/domain/IconPicker';
import { ProjectIconView } from '@/components/domain/ProjectIconView';
import { SwatchPicker } from '@/components/domain/SwatchPicker';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconButton } from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import { Menu, type MenuItem } from '@/components/ui/Menu';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Sheet } from '@/components/ui/Sheet';
import { useSnackbar } from '@/components/ui/Snackbar';
import { Text } from '@/components/ui/Text';
import { useRepos } from '@/data/DataProvider';
import { useCategories, useTags } from '@/data/queries/hooks';
import { Ellipsis, Plus, Tag, Trash2 } from '@/design/icons/lucide';
import { useTheme } from '@/design/ThemeProvider';
import { errorMessage } from '@/lib/errorMessage';

type Kind = 'categories' | 'tags';
interface Editing {
  kind: Kind;
  id: string | null;
  name: string;
  color: string;
  icon: string;
}
interface Item {
  id: string;
  name: string;
  color: string;
  icon?: string;
  usage: number;
}

/** Categories and tags (doc 03 screen 21): add, rename, recolour, reorder (categories), delete with a count. */
export function OrganizeScreen() {
  const { colors, space, layout, controls, swatch } = useTheme();
  const router = useRouter();
  const repos = useRepos();
  const snackbar = useSnackbar();
  const categories = useCategories();
  const tags = useTags();
  const [kind, setKind] = useState<Kind>('categories');
  const [editing, setEditing] = useState<Editing | null>(null);
  const [error, setError] = useState<string | undefined>();
  const [deleting, setDeleting] = useState<{ kind: Kind; item: Item } | null>(null);

  const items: Item[] =
    kind === 'categories'
      ? categories
      : [...tags].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));

  const startAdd = () => {
    setError(undefined);
    setEditing({ kind, id: null, name: '', color: 'slate', icon: 'folder' });
  };
  const startEdit = (item: Item) => {
    setError(undefined);
    setEditing({
      kind,
      id: item.id,
      name: item.name,
      color: item.color,
      icon: item.icon ?? 'folder',
    });
  };

  const save = () => {
    if (!editing) return;
    try {
      const { id, name, color, icon } = editing;
      if (editing.kind === 'categories') {
        if (id) repos.categories.update(id, { name, color: color as never, icon });
        else repos.categories.create({ name, color: color as never, icon });
      } else if (id) repos.tags.update(id, { name, color: color as never });
      else repos.tags.create({ name, color: color as never });
      setEditing(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const move = (item: Item, direction: -1 | 1) => {
    const i = categories.findIndex((c) => c.id === item.id);
    const ids = categories.map((c) => c.id);
    if (direction === -1 && i > 0)
      repos.categories.reorder(item.id, { afterId: ids[i - 2] ?? null, beforeId: ids[i - 1]! });
    if (direction === 1 && i < ids.length - 1)
      repos.categories.reorder(item.id, { afterId: ids[i + 1]!, beforeId: ids[i + 2] ?? null });
  };

  const menuFor = (item: Item): MenuItem[] => {
    const i = categories.findIndex((c) => c.id === item.id);
    return [
      { id: 'edit', title: 'Edit' },
      ...(kind === 'categories'
        ? [
            { id: 'up', title: 'Move up', disabled: i <= 0 },
            { id: 'down', title: 'Move down', disabled: i < 0 || i >= categories.length - 1 },
          ]
        : []),
      { id: 'delete', title: 'Delete', destructive: true },
    ];
  };
  const onMenu = (item: Item, action: string) => {
    if (action === 'edit') startEdit(item);
    else if (action === 'up') move(item, -1);
    else if (action === 'down') move(item, 1);
    else if (action === 'delete') setDeleting({ kind, item });
  };

  const confirmDelete = () => {
    if (!deleting) return;
    const { kind: k, item } = deleting;
    setDeleting(null);
    const result =
      k === 'categories' ? repos.categories.remove(item.id) : repos.tags.remove(item.id);
    snackbar.show({ message: `Deleted ${item.name}`, actionLabel: 'Undo', onAction: result.undo });
  };

  const noun = kind === 'categories' ? 'category' : 'tag';
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-organize">
      <ScreenHeader
        title="Categories & tags"
        onBack={() => router.back()}
        right={
          <IconButton
            icon={Plus}
            accessibilityLabel={`New ${noun}`}
            onPress={startAdd}
            testID="organize-add"
          />
        }
      />
      <View style={{ paddingHorizontal: layout.screenPadding, paddingBottom: space[2] }}>
        <SegmentedControl<Kind>
          accessibilityLabel="Categories or tags"
          value={kind}
          onChange={setKind}
          options={[
            { value: 'categories', label: 'Categories' },
            { value: 'tags', label: 'Tags' },
          ]}
          testID="organize-segment"
        />
      </View>
      {items.length === 0 ? (
        <EmptyState
          icon={Tag}
          title={kind === 'categories' ? 'No categories yet.' : 'No tags yet.'}
          message={
            kind === 'categories'
              ? 'Categories label what a task is about, such as Health or Money.'
              : 'Tags mark tasks across projects, such as errand or waiting.'
          }
          action={{ label: `New ${noun}`, onPress: startAdd }}
          testID="organize-empty"
        />
      ) : (
        <ScrollView contentContainerStyle={{ paddingBottom: space[16] }}>
          {items.map((item) => (
            <Swipeable
              key={item.id}
              friction={2}
              overshootRight={false}
              testID={`organize-swipe-${item.id}`}
              renderRightActions={(_progress, _translation, methods) => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Delete ${item.name}`}
                  testID={`organize-swipe-delete-${item.id}`}
                  onPress={() => {
                    methods.close();
                    setDeleting({ kind, item });
                  }}
                  style={{
                    width: layout.touchMin * 1.5,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: colors.danger,
                  }}
                >
                  <Trash2
                    size={controls.iconSize.row}
                    color={colors.surface}
                    strokeWidth={controls.iconStroke}
                  />
                </Pressable>
              )}
            >
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  minHeight: layout.rowMinHeight,
                  backgroundColor: colors.bg,
                  paddingLeft: layout.screenPadding,
                  paddingRight: space[2],
                  gap: space[2],
                }}
                testID={`organize-${item.id}`}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${item.name}, ${item.usage} ${item.usage === 1 ? 'task' : 'tasks'}. Edit`}
                  onPress={() => startEdit(item)}
                  style={{
                    flex: 1,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: space[3],
                    minHeight: layout.touchMin,
                  }}
                  testID={`organize-edit-${item.id}`}
                >
                  {item.icon ? (
                    <ProjectIconView
                      name={item.icon}
                      size={controls.iconSize.row}
                      color={swatch(item.color as never)}
                      strokeWidth={controls.iconStroke}
                    />
                  ) : (
                    <View
                      style={{
                        width: space[3],
                        height: space[3],
                        borderRadius: space[3],
                        backgroundColor: swatch(item.color as never),
                      }}
                    />
                  )}
                  <Text numberOfLines={1} style={{ flexShrink: 1 }}>
                    {item.name}
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Show ${item.usage} ${item.usage === 1 ? 'task' : 'tasks'} with ${item.name}`}
                  onPress={() =>
                    router.push(`/search?${kind === 'categories' ? 'category' : 'tag'}=${item.id}`)
                  }
                  style={{
                    minHeight: layout.touchMin,
                    minWidth: layout.touchMin,
                    justifyContent: 'center',
                    alignItems: 'center',
                  }}
                  testID={`organize-count-${item.id}`}
                >
                  <Text variant="caption" color="textSecondary">
                    {item.usage}
                  </Text>
                </Pressable>
                <Menu
                  items={menuFor(item)}
                  onSelect={(a) => onMenu(item, a)}
                  testID={`organize-menu-${item.id}`}
                >
                  <IconButton icon={Ellipsis} accessibilityLabel={`Actions for ${item.name}`} />
                </Menu>
              </View>
            </Swipeable>
          ))}
        </ScrollView>
      )}
      <Sheet
        visible={editing !== null}
        onClose={() => setEditing(null)}
        title={`${editing?.id ? 'Edit' : 'New'} ${editing?.kind === 'tags' ? 'tag' : 'category'}`}
        scrollable
        testID="organize-sheet"
      >
        {editing ? (
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: layout.screenPadding, gap: space[3] }}
          >
            <Input
              label="Name"
              value={editing.name}
              onChangeText={(name) => {
                setError(undefined);
                setEditing({ ...editing, name });
              }}
              maxLength={40}
              error={error}
              autoFocus
              onSubmitEditing={save}
              testID="organize-name"
            />
            <SwatchPicker
              value={editing.color}
              onChange={(color) => setEditing({ ...editing, color })}
            />
            {editing.kind === 'categories' ? (
              <IconPicker
                value={editing.icon}
                tint={swatch(editing.color as never)}
                onChange={(icon) => setEditing({ ...editing, icon })}
              />
            ) : null}
            <Button
              label="Save"
              onPress={save}
              disabled={editing.name.trim() === ''}
              testID="organize-save"
            />
          </ScrollView>
        ) : null}
      </Sheet>
      <Dialog
        visible={deleting !== null}
        title={`Delete ${deleting?.item.name ?? ''}?`}
        message={
          deleting
            ? deleting.item.usage === 0
              ? `No tasks use this ${deleting.kind === 'tags' ? 'tag' : 'category'}.`
              : `${deleting.item.usage} ${deleting.item.usage === 1 ? 'task loses' : 'tasks lose'} this ${deleting.kind === 'tags' ? 'tag' : 'category'}. The ${deleting.item.usage === 1 ? 'task stays' : 'tasks stay'}.`
            : ''
        }
        confirmLabel="Delete"
        onConfirm={confirmDelete}
        onCancel={() => setDeleting(null)}
      />
    </View>
  );
}

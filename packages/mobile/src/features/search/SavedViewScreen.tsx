import { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  SMART_LISTS,
  isSmartListId,
  smartListDefinition,
  type FilterDefinition,
} from '@cadence/shared';
import { TaskList } from '@/components/domain/TaskList';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Chip } from '@/components/ui/Chip';
import { Dialog } from '@/components/ui/Dialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconButton } from '@/components/ui/IconButton';
import { Menu } from '@/components/ui/Menu';
import { useSnackbar } from '@/components/ui/Snackbar';
import { useLocalNow, useRepos } from '@/data/DataProvider';
import { useFilteredTasks, useSavedViews } from '@/data/queries/hooks';
import { Ellipsis, ListChecks } from '@/design/icons/lucide';
import { useTheme } from '@/design/ThemeProvider';
import { errorMessage } from '@/lib/errorMessage';
import { BulkBar } from '../tasks/BulkBar';
import { useTaskRowHandlers } from '../tasks/useTaskRowHandlers';
import { filterChips } from './filterChips';
import { filterEntries } from './filterEntries';
import { FilterSheet } from './FilterSheet';
import { SaveViewSheet } from './SaveViewSheet';
import { useFilterNames } from './useFilterNames';

/** A saved view or a built-in smart list (screen 24, O-08): its tasks, with the filter that makes them. */
export function SavedViewScreen() {
  const { colors, space, layout } = useTheme();
  const router = useRouter();
  const repos = useRepos();
  const snackbar = useSnackbar();
  const now = useLocalNow();
  const names = useFilterNames();
  const { id: rawId } = useLocalSearchParams<{ id: string }>();
  const id = String(rawId);
  const views = useSavedViews();
  const smart = isSmartListId(id) ? SMART_LISTS.find((s) => s.id === id) : undefined;
  const saved = views.find((v) => v.id === id);

  const [filtering, setFiltering] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | undefined>();
  // Edits to a smart list are kept for this visit only (it is not a stored row).
  const [temp, setTemp] = useState<FilterDefinition | null>(null);

  const def: FilterDefinition | null = useMemo(
    () => temp ?? (smart ? smartListDefinition(smart.id) : (saved?.definition ?? null)),
    [temp, smart, saved],
  );
  const empty = useMemo(() => smartListDefinition('no-date'), []);
  const tasks = useFilteredTasks(def ?? empty, now);
  const entries = useMemo(
    () => (def ? filterEntries(tasks, def.groupBy, now, names.categories) : []),
    [tasks, def, now, names],
  );
  const handlers = useTaskRowHandlers(tasks);
  const title = smart?.title ?? saved?.name ?? 'View';

  if (!smart && !saved) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-view-missing">
        <ScreenHeader title="View" onBack={() => router.back()} />
        <EmptyState
          icon={ListChecks}
          title="This view no longer exists."
          message="It was deleted, here or on another device."
        />
      </View>
    );
  }
  if (!def) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-view-unreadable">
        <ScreenHeader title={title} onBack={() => router.back()} />
        <EmptyState
          icon={ListChecks}
          title="This view cannot be read."
          message="It may have been saved by a newer version of the app."
        />
      </View>
    );
  }

  const apply = (next: FilterDefinition) => {
    if (saved) repos.savedFilters.update(saved.id, { definition: next });
    else setTemp(next);
  };
  const chips = filterChips(def, names);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-view">
      <ScreenHeader
        title={title}
        subtitle={`${tasks.length} ${tasks.length === 1 ? 'task' : 'tasks'}`}
        onBack={() => router.back()}
        right={
          <Menu
            items={[
              { id: 'filters', title: 'Edit filters' },
              ...(saved
                ? [
                    { id: 'rename', title: 'Rename' },
                    { id: 'delete', title: 'Delete view', destructive: true },
                  ]
                : []),
            ]}
            onSelect={(a) =>
              a === 'filters'
                ? setFiltering(true)
                : a === 'rename'
                  ? setRenaming(true)
                  : setDeleting(true)
            }
            testID="view-menu"
          >
            <IconButton icon={Ellipsis} accessibilityLabel="View actions" testID="view-more" />
          </Menu>
        }
      />
      {chips.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ flexGrow: 0 }}
          contentContainerStyle={{
            gap: space[2],
            paddingHorizontal: layout.screenPadding,
            paddingBottom: space[2],
          }}
        >
          {chips.map((c) => (
            <Chip
              key={c.id}
              label={c.label}
              selected
              onRemove={() => apply(c.remove(def))}
              testID={`chip-${c.id}`}
            />
          ))}
        </ScrollView>
      ) : null}
      <TaskList
        testID="view-list"
        entries={entries}
        now={now}
        {...handlers}
        empty={
          <EmptyState
            icon={ListChecks}
            title="Nothing matches this view."
            message="Tasks that fit its filters appear here."
            testID="view-empty"
          />
        }
      />
      <FilterSheet
        visible={filtering}
        value={def}
        onApply={apply}
        onClose={() => setFiltering(false)}
      />
      <BulkBar />
      {saved ? (
        <>
          <SaveViewSheet
            visible={renaming}
            title="Rename view"
            initialName={saved.name}
            initialIcon={saved.icon}
            error={error}
            onSave={(name, icon) => {
              try {
                repos.savedFilters.update(saved.id, { name, icon });
                setRenaming(false);
                setError(undefined);
              } catch (e) {
                setError(errorMessage(e));
              }
            }}
            onClose={() => setRenaming(false)}
          />
          <Dialog
            visible={deleting}
            title="Delete this view?"
            message="Only the saved filter is deleted. No tasks are removed."
            confirmLabel="Delete view"
            onConfirm={() => {
              setDeleting(false);
              const result = repos.savedFilters.remove(saved.id);
              snackbar.show({
                message: `Deleted ${saved.name}`,
                actionLabel: 'Undo',
                onAction: result.undo,
              });
              router.back();
            }}
            onCancel={() => setDeleting(false)}
          />
        </>
      ) : null}
    </View>
  );
}

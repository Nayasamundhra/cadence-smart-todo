import { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Fab } from '@/components/domain/Fab';
import { entriesFromGroups, TaskList } from '@/components/domain/TaskList';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Chip } from '@/components/ui/Chip';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconButton } from '@/components/ui/IconButton';
import { Menu } from '@/components/ui/Menu';
import { useLocalNow } from '@/data/DataProvider';
import { useCategories, useOpenTasks, useWorkspaces } from '@/data/queries/hooks';
import { groupTasks, sortTasks, type GroupBy, type SortBy } from '@/data/queries/views';
import { ArrowUpDown, ListChecks, SlidersHorizontal } from '@/design/icons/lucide';
import { useTheme } from '@/design/ThemeProvider';
import { useQuickAdd } from '@/features/quick-add/QuickAddProvider';
import { useActiveWorkspaceId } from '@/features/browse/workspaceFilter';
import { BulkBar } from '../BulkBar';
import { useTaskRowHandlers } from '../useTaskRowHandlers';

const GROUPS: { id: GroupBy; title: string }[] = [
  { id: 'project', title: 'Group by project' },
  { id: 'due', title: 'Group by due date' },
  { id: 'priority', title: 'Group by priority' },
  { id: 'category', title: 'Group by category' },
];
const SORTS: { id: SortBy; title: string }[] = [
  { id: 'manual', title: 'Sort: manual' },
  { id: 'due', title: 'Sort: due date' },
  { id: 'priority', title: 'Sort: priority' },
  { id: 'created', title: 'Sort: newest' },
  { id: 'title', title: 'Sort: title' },
];

/** All tasks (screen 11): every open task, with a workspace filter, grouping and sorting. */
export function AllTasksScreen() {
  const { colors, space, layout } = useTheme();
  const router = useRouter();
  const now = useLocalNow();
  const quickAdd = useQuickAdd();
  const workspaces = useWorkspaces();
  const categories = useCategories();
  // Starts on the workspace chosen in Browse (O-01); the chips below still change it for this visit.
  const activeWorkspace = useActiveWorkspaceId();
  const [workspaceId, setWorkspaceId] = useState<string | null>(activeWorkspace);
  const [groupBy, setGroupBy] = useState<GroupBy>('project');
  const [sortBy, setSortBy] = useState<SortBy>('manual');
  const open = useOpenTasks(workspaceId);

  const groups = useMemo(() => {
    const names = new Map(categories.map((c) => [c.id, c.name]));
    return groupTasks(sortTasks(open, sortBy), groupBy, now, names);
  }, [open, sortBy, groupBy, now, categories]);
  const entries = useMemo(() => entriesFromGroups(groups), [groups]);
  const shown = useMemo(() => groups.flatMap((g) => g.tasks), [groups]);
  const handlers = useTaskRowHandlers(shown);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-all-tasks">
      <ScreenHeader
        title="All tasks"
        onBack={() => router.back()}
        right={
          <>
            <Menu items={GROUPS} onSelect={(id) => setGroupBy(id as GroupBy)}>
              <IconButton
                icon={SlidersHorizontal}
                accessibilityLabel="Group by"
                testID="all-group"
              />
            </Menu>
            <Menu items={SORTS} onSelect={(id) => setSortBy(id as SortBy)}>
              <IconButton icon={ArrowUpDown} accessibilityLabel="Sort" testID="all-sort" />
            </Menu>
          </>
        }
      />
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
        <Chip
          label="All"
          selected={workspaceId === null}
          onPress={() => setWorkspaceId(null)}
          testID="ws-all"
        />
        {workspaces
          .filter((w) => !w.archived_at)
          .map((w) => (
            <Chip
              key={w.id}
              label={w.name}
              selected={workspaceId === w.id}
              onPress={() => setWorkspaceId(w.id)}
              testID={`ws-${w.id}`}
            />
          ))}
      </ScrollView>
      <TaskList
        testID="all-list"
        entries={entries}
        now={now}
        hideProject={groupBy === 'project'}
        {...handlers}
        empty={
          <EmptyState
            icon={ListChecks}
            title="No open tasks."
            message="Everything is done, or nothing has been added yet."
            testID="all-empty"
          />
        }
      />
      <Fab onPress={() => quickAdd.open()} />
      <BulkBar />
    </View>
  );
}

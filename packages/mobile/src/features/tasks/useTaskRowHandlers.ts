import { useCallback, useEffect, useRef, useState } from 'react';
import { Keyboard } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useRepos } from '@/data/DataProvider';
import { useOptionalSyncEngine } from '@/data/SyncContext';
import type { TaskItem } from '@/data/queries/tasks';
import { haptics } from '@/services/haptics';
import { useBulkStore } from './bulkStore';
import { useTaskActions } from './TaskActionsProvider';

/**
 * The callbacks every task list passes to its rows, kept stable across renders so memoised rows do not
 * re-render (doc 04 4.10). `tasks` is the list as displayed, in order; it is read through a ref so the
 * callbacks never change identity when the data does.
 */
export function useTaskRowHandlers(
  tasks: readonly TaskItem[],
  opts: { reorderable?: boolean } = {},
) {
  const router = useRouter();
  const repos = useRepos();
  const actions = useTaskActions();
  const bulkActive = useBulkStore((s) => s.active);
  const selected = useBulkStore((s) => s.selected);
  const toggle = useBulkStore((s) => s.toggle);
  const start = useBulkStore((s) => s.start);
  // The selection is one store for the whole app: a list that comes into view ends it, or it would offer to delete tasks
  // that are not on it.
  useFocusEffect(
    useCallback(() => {
      const bulk = useBulkStore.getState();
      if (bulk.active) bulk.exit();
    }, []),
  );
  const engine = useOptionalSyncEngine();
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(() => {
    if (!engine) return;
    setRefreshing(true);
    void engine.requestSync('pull-to-refresh').finally(() => setRefreshing(false));
  }, [engine]);

  const ref = useRef(tasks);
  useEffect(() => {
    ref.current = tasks;
  }, [tasks]);
  const byId = (id: string) => ref.current.find((t) => t.id === id);

  const onOpen = useCallback(
    (id: string) => {
      if (useBulkStore.getState().active) toggle(id);
      else router.push(`/task/${id}`);
    },
    [router, toggle],
  );

  const onLongPress = useCallback(
    (id: string) => {
      haptics.medium();
      if (useBulkStore.getState().active) toggle(id);
      else {
        Keyboard.dismiss(); // in Search it would cover the bulk bar
        start(id);
      }
    },
    [start, toggle],
  );

  const onToggleComplete = useCallback(
    (id: string, complete: boolean) => {
      const task = byId(id);
      if (task) actions.toggleComplete(task, complete);
    },
    [actions],
  );

  const onSchedule = useCallback((id: string) => actions.schedule(id), [actions]);

  const onDelete = useCallback(
    (id: string) => {
      const task = byId(id);
      if (task) actions.remove(task);
    },
    [actions],
  );

  const onMove = useCallback(
    (id: string, direction: 'up' | 'down') => {
      const list = ref.current;
      const i = list.findIndex((t) => t.id === id);
      if (i < 0) return;
      const target =
        direction === 'up'
          ? { afterId: list[i - 2]?.id ?? null, beforeId: list[i - 1]?.id ?? null }
          : { afterId: list[i + 1]?.id ?? null, beforeId: list[i + 2]?.id ?? null };
      if (direction === 'up' && i === 0) return;
      if (direction === 'down' && i === list.length - 1) return;
      repos.tasks.reorder(id, target);
    },
    [repos],
  );

  return {
    onOpen,
    onLongPress,
    onToggleComplete,
    onSchedule,
    onDelete,
    onMove: opts.reorderable ? onMove : undefined,
    onRefresh: engine ? onRefresh : undefined,
    refreshing,
    selectionMode: bulkActive,
    selectedIds: selected,
  };
}

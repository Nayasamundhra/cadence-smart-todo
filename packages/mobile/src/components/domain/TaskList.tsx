import { memo, type ReactElement, type Ref } from 'react';
import { View } from 'react-native';
import { FlashList, type FlashListRef } from '@shopify/flash-list';
import type { LocalNow } from '@cadence/shared';
import { ListHeader } from '@/components/ui/ListHeader';
import type { TaskItem } from '@/data/queries/tasks';
import { useTheme } from '@/design/ThemeProvider';
import type { RowDragHandlers } from './DragHandle';
import { TaskRow } from './TaskRow';

/** One line of a task list: a section header, a task row, or a custom element (such as an "Add section" row). */
export type ListEntry =
  | {
      kind: 'header';
      key: string;
      title: string;
      count?: number;
      action?: { label: string; onPress: () => void };
    }
  | { kind: 'task'; key: string; task: TaskItem; virtual?: boolean }
  | { kind: 'custom'; key: string; element: ReactElement };

/** Turn groups of tasks into list entries, headers first. */
export function entriesFromGroups(
  groups: readonly {
    key: string;
    title: string;
    tasks: readonly TaskItem[];
    action?: { label: string; onPress: () => void };
  }[],
  opts: { showHeaders?: boolean } = {},
): ListEntry[] {
  const out: ListEntry[] = [];
  for (const g of groups) {
    if (g.tasks.length === 0) continue;
    if (opts.showHeaders !== false) {
      out.push({
        kind: 'header',
        key: `h:${g.key}`,
        title: g.title,
        count: g.tasks.length,
        action: g.action,
      });
    }
    for (const t of g.tasks) out.push({ kind: 'task', key: `t:${g.key}:${t.id}`, task: t });
  }
  return out;
}

export interface TaskListProps {
  entries: readonly ListEntry[];
  now: LocalNow;
  hideProject?: boolean;
  selectionMode?: boolean;
  selectedIds?: ReadonlySet<string>;
  /** Shown when `entries` is empty. */
  empty?: ReactElement;
  header?: ReactElement;
  /** Extra room at the bottom so the floating button never covers the last row. */
  bottomInset?: number;
  onOpen: (id: string) => void;
  onLongPress?: (id: string) => void;
  onToggleComplete?: (id: string, complete: boolean) => void;
  onSchedule?: (id: string) => void;
  onDelete?: (id: string) => void;
  onMove?: (id: string, direction: 'up' | 'down') => void;
  onMoveToSection?: (id: string) => void;
  /** Rows get a drag handle that reports to these (keep the object stable). */
  drag?: RowDragHandlers;
  /** The row being dragged, shown faded in its old place. */
  draggingId?: string | null;
  scrollEnabled?: boolean;
  /** Pull to refresh: asks the sync engine for a pull. */
  onRefresh?: () => void;
  refreshing?: boolean;
  /** Load the next page (Completed). */
  onEndReached?: () => void;
  /** To scroll to a section from outside (the Upcoming week strip). */
  listRef?: Ref<FlashListRef<ListEntry>>;
  testID?: string;
}

const Header = memo(function Header({ entry }: { entry: Extract<ListEntry, { kind: 'header' }> }) {
  return <ListHeader title={entry.title} count={entry.count} action={entry.action} />;
});

/**
 * A recycling task list (doc 04 4.10): FlashList, memoised rows, one row component for tasks and one for
 * headers. Keep every callback stable (`useCallback`) so rows do not re-render when the list does.
 */
export function TaskList(props: TaskListProps) {
  const { space } = useTheme();
  const {
    entries,
    now,
    hideProject,
    selectionMode,
    selectedIds,
    empty,
    header,
    bottomInset,
    listRef,
    testID,
    onOpen,
    onLongPress,
    onToggleComplete,
    onSchedule,
    onDelete,
    onMove,
    onMoveToSection,
    drag,
    draggingId,
    scrollEnabled,
    onEndReached,
    onRefresh,
    refreshing,
  } = props;

  if (entries.length === 0 && empty) {
    return (
      <View style={{ flex: 1 }} testID={testID}>
        {header}
        {empty}
      </View>
    );
  }

  return (
    <FlashList
      ref={listRef}
      testID={testID}
      data={entries as ListEntry[]}
      keyExtractor={(e) => e.key}
      getItemType={(e) => e.kind}
      extraData={`${selectionMode}:${selectedIds?.size ?? 0}:${now.date}:${now.time}:${draggingId ?? ''}:${drag !== undefined}`}
      scrollEnabled={scrollEnabled}
      ListHeaderComponent={header}
      contentContainerStyle={{ paddingBottom: bottomInset ?? space[16] }}
      keyboardShouldPersistTaps="handled"
      onEndReached={onEndReached}
      onRefresh={onRefresh}
      refreshing={onRefresh ? (refreshing ?? false) : undefined}
      onEndReachedThreshold={0.5}
      renderItem={({ item }) => {
        if (item.kind === 'header') return <Header entry={item} />;
        if (item.kind === 'custom') return item.element;
        return (
          <TaskRow
            task={item.task}
            now={now}
            hideProject={hideProject}
            virtual={item.virtual}
            selectionMode={selectionMode}
            selected={selectedIds?.has(item.task.id) ?? false}
            onPress={onOpen}
            onLongPress={onLongPress}
            onToggleComplete={onToggleComplete}
            onSchedule={onSchedule}
            onDelete={onDelete}
            onMove={onMove}
            onMoveToSection={onMoveToSection}
            drag={drag}
            dimmed={draggingId === item.task.id}
            testID={`task-${item.task.id}`}
          />
        );
      }}
    />
  );
}

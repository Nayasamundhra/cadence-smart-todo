import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { addDays, diffDays, formatDayShort, localNowAt } from '@cadence/shared';
import { entriesFromGroups, TaskList } from '@/components/domain/TaskList';
import { ScreenHeader } from '@/components/ScreenHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconButton } from '@/components/ui/IconButton';
import { Menu } from '@/components/ui/Menu';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { useData, useLocalNow } from '@/data/DataProvider';
import { useCompleted } from '@/data/queries/hooks';
import { completedBefore, type TaskItem } from '@/data/queries/tasks';
import { CircleCheck, Ellipsis } from '@/design/icons/lucide';
import { useTheme } from '@/design/ThemeProvider';
import { useTaskActions } from '../TaskActionsProvider';
import { BulkBar } from '../BulkBar';
import { useTaskRowHandlers } from '../useTaskRowHandlers';

const PAGE = 50;

/** Completed (screen 13): grouped by completion day, newest first, 50 at a time; swipe right reopens. */
export function CompletedScreen() {
  const { colors, space } = useTheme();
  const router = useRouter();
  const { db, timeZone, now: clock } = useData();
  const now = useLocalNow();
  const actions = useTaskActions();
  const [segment, setSegment] = useState<'completed' | 'archived'>('completed');
  const [limit, setLimit] = useState(PAGE);
  const tasks = useCompleted(limit, segment === 'archived');

  const groups = useMemo(() => {
    if (segment === 'archived') return [{ key: 'archived', title: 'Archived', tasks }];
    const byDay = new Map<string, TaskItem[]>();
    for (const t of tasks) {
      const day = localNowAt(new Date(t.completed_at!), timeZone).date;
      byDay.set(day, [...(byDay.get(day) ?? []), t]);
    }
    return [...byDay.entries()].map(([day, items]) => {
      const diff = diffDays(day, now.date);
      return {
        key: day,
        title: diff === 0 ? 'Today' : diff === 1 ? 'Yesterday' : formatDayShort(day, now),
        tasks: items,
      };
    });
  }, [tasks, segment, timeZone, now]);

  const entries = useMemo(
    () => entriesFromGroups(groups, { showHeaders: segment === 'completed' }),
    [groups, segment],
  );
  const handlers = useTaskRowHandlers(tasks);

  const archiveOld = () => {
    const cutoff = localNowAt(new Date(clock().getTime() - 30 * 86_400_000), timeZone);
    const old = completedBefore(
      db,
      new Date(`${addDays(cutoff.date, 0)}T${cutoff.time}:00Z`).toISOString(),
    );
    if (old.length > 0) actions.bulk.archive(old.map((t) => t.id));
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-completed">
      <ScreenHeader
        title="Completed"
        onBack={() => router.back()}
        right={
          <Menu
            items={[{ id: 'archive-old', title: 'Archive completed older than 30 days' }]}
            onSelect={(id) => id === 'archive-old' && archiveOld()}
          >
            <IconButton icon={Ellipsis} accessibilityLabel="More actions" testID="completed-menu" />
          </Menu>
        }
      />
      <View style={{ paddingHorizontal: space[5], paddingBottom: space[2] }}>
        <SegmentedControl
          accessibilityLabel="Show"
          options={[
            { value: 'completed', label: 'Completed' },
            { value: 'archived', label: 'Archived' },
          ]}
          value={segment}
          onChange={(s) => {
            setSegment(s);
            setLimit(PAGE);
          }}
          testID="completed-segment"
        />
      </View>
      <TaskList
        testID="completed-list"
        entries={entries}
        now={now}
        {...handlers}
        onEndReached={() => tasks.length >= limit && setLimit((l) => l + PAGE)}
        empty={
          <EmptyState
            icon={CircleCheck}
            title={segment === 'completed' ? 'Nothing completed yet.' : 'Nothing archived.'}
            message={
              segment === 'completed'
                ? 'Finished tasks show up here.'
                : 'Archived tasks are kept out of your lists but never lost.'
            }
            testID="completed-empty"
          />
        }
      />
      <BulkBar />
    </View>
  );
}

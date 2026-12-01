import { useMemo, useRef } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import type { FlashListRef } from '@shopify/flash-list';
import type { DateString } from '@cadence/shared';
import { Fab } from '@/components/domain/Fab';
import { TaskList, type ListEntry } from '@/components/domain/TaskList';
import { WeekStrip } from '@/components/domain/WeekStrip';
import { ScreenHeader } from '@/components/ScreenHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { useLocalNow } from '@/data/DataProvider';
import { usePreferences, useUpcoming } from '@/data/queries/hooks';
import { CalendarDays } from '@/design/icons/lucide';
import { useTheme } from '@/design/ThemeProvider';
import { useQuickAdd } from '@/features/quick-add/QuickAddProvider';
import { BulkBar } from '../BulkBar';
import { useTaskRowHandlers } from '../useTaskRowHandlers';

/** Upcoming (screen 12): a week strip, then tasks by day for 30 days and by month after that. Later occurrences of recurring tasks are shown. */
export function UpcomingScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const now = useLocalNow();
  const quickAdd = useQuickAdd();
  const { week_start: weekStart } = usePreferences();
  const sections = useUpcoming(now);
  const listRef = useRef<FlashListRef<ListEntry>>(null);

  const { entries, firstIndexOfDay, marked } = useMemo(() => {
    const entries: ListEntry[] = [];
    const firstIndexOfDay = new Map<DateString, number>();
    const marked = new Set<DateString>();
    for (const s of sections) {
      firstIndexOfDay.set(s.date, entries.length);
      entries.push({
        kind: 'header',
        key: `h:${s.key}`,
        title: s.title,
        count: s.entries.length,
        action: { label: '+', onPress: () => quickAdd.open({ dueDate: s.date }) },
      });
      for (const e of s.entries) {
        marked.add(e.date);
        entries.push({
          kind: 'task',
          key: `${e.virtual ? 'v' : 't'}:${e.date}:${e.task.id}`,
          task: e.task,
          virtual: e.virtual,
        });
      }
    }
    return { entries, firstIndexOfDay, marked };
  }, [sections, quickAdd]);

  const handlers = useTaskRowHandlers(
    useMemo(() => sections.flatMap((s) => s.entries.map((e) => e.task)), [sections]),
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-upcoming">
      <ScreenHeader title="Upcoming" onBack={() => router.back()} />
      <WeekStrip
        today={now.date}
        weekStart={weekStart}
        markedDays={marked}
        onSelectDay={(day) => {
          const index = firstIndexOfDay.get(day);
          if (index !== undefined) listRef.current?.scrollToIndex({ index, animated: true });
          else quickAdd.open({ dueDate: day });
        }}
      />
      <TaskList
        listRef={listRef}
        testID="upcoming-list"
        entries={entries}
        now={now}
        {...handlers}
        empty={
          <EmptyState
            icon={CalendarDays}
            title="Nothing coming up."
            message="Tasks with a date after today show up here."
            action={{ label: 'Add a task', onPress: () => quickAdd.open() }}
            testID="upcoming-empty"
          />
        }
      />
      <Fab onPress={() => quickAdd.open()} />
      <BulkBar />
    </View>
  );
}

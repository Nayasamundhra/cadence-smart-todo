import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { addDays, dueAtFor, formatDayHeader } from '@cadence/shared';
import { Fab } from '@/components/domain/Fab';
import { TaskList, type ListEntry } from '@/components/domain/TaskList';
import { useRouter } from 'expo-router';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Avatar } from '@/components/ui/Avatar';
import { useAuth } from '@/features/auth/AuthProvider';
import { SyncIndicator } from '@/features/sync/SyncIndicator';
import { EmptyState } from '@/components/ui/EmptyState';
import { useData, useLocalNow } from '@/data/DataProvider';
import { useDoneToday, useTodayGroups } from '@/data/queries/hooks';
import { CalendarCheck, CircleCheck } from '@/design/icons/lucide';
import { useTheme } from '@/design/ThemeProvider';
import { useQuickAdd } from '@/features/quick-add/QuickAddProvider';
import { BulkBar } from '../BulkBar';
import { useTaskRowHandlers } from '../useTaskRowHandlers';

/** Today (screen 9): Overdue, Today, Done today. Sections with nothing in them are hidden. */
export function TodayScreen() {
  const { colors } = useTheme();
  const { timeZone } = useData();
  const now = useLocalNow();
  const quickAdd = useQuickAdd();
  const router = useRouter();
  const { state: auth } = useAuth();
  const who =
    auth.status === 'signedIn' ? (auth.displayName ?? auth.email ?? 'Account') : 'Account';
  const { overdue, today } = useTodayGroups(now);
  const bounds = useMemo(
    () => ({
      from: dueAtFor(now.date, '00:00', timeZone)!,
      to: dueAtFor(addDays(now.date, 1), '00:00', timeZone)!,
    }),
    [now.date, timeZone],
  );
  const done = useDoneToday(bounds.from, bounds.to);
  const [overdueOpen, setOverdueOpen] = useState(true);
  const [doneOpen, setDoneOpen] = useState(false);

  const shown = [...(overdueOpen ? overdue : []), ...today, ...(doneOpen ? done : [])];
  const handlers = useTaskRowHandlers(shown, { reorderable: true });

  const entries: ListEntry[] = [];
  if (overdue.length > 0) {
    entries.push({
      kind: 'header',
      key: 'h:overdue',
      title: 'Overdue',
      count: overdue.length,
      action: { label: overdueOpen ? 'Hide' : 'Show', onPress: () => setOverdueOpen((o) => !o) },
    });
    if (overdueOpen)
      for (const t of overdue) entries.push({ kind: 'task', key: `o:${t.id}`, task: t });
  }
  if (today.length > 0) {
    entries.push({ kind: 'header', key: 'h:today', title: 'Today', count: today.length });
    for (const t of today) entries.push({ kind: 'task', key: `t:${t.id}`, task: t });
  }
  if (done.length > 0) {
    entries.push({
      kind: 'header',
      key: 'h:done',
      title: 'Done today',
      count: done.length,
      action: { label: doneOpen ? 'Hide' : 'Show', onPress: () => setDoneOpen((o) => !o) },
    });
    if (doneOpen) for (const t of done) entries.push({ kind: 'task', key: `d:${t.id}`, task: t });
  }

  const open = overdue.length + today.length;
  // Everything planned is finished: say so above the Done today section instead of leaving a blank screen.
  if (open === 0 && done.length > 0) {
    entries.unshift({
      kind: 'custom',
      key: 'all-done',
      element: (
        <EmptyState
          icon={CircleCheck}
          title="All done for today."
          message="Nothing left on your list."
          testID="today-all-done"
        />
      ),
    });
  }
  const minutes = [...overdue, ...today].reduce((sum, t) => sum + (t.duration_min ?? 0), 0);
  const subtitle =
    open === 0
      ? undefined
      : `${open} ${open === 1 ? 'task' : 'tasks'}${minutes > 0 ? ` · about ${Math.max(1, Math.round(minutes / 60))} h planned` : ''}`;

  const addForToday = () => quickAdd.open({ plannedDate: now.date });

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }} testID="screen-today">
      <ScreenHeader
        title={formatDayHeader(now.date)}
        subtitle={subtitle}
        right={
          <>
            <SyncIndicator />
            <Pressable
              onPress={() => router.push('/profile')}
              accessibilityRole="button"
              accessibilityLabel="Profile"
              testID="open-profile"
            >
              <Avatar name={who} />
            </Pressable>
          </>
        }
      />
      <TaskList
        testID="today-list"
        entries={entries}
        now={now}
        {...handlers}
        empty={
          <EmptyState
            icon={CalendarCheck}
            title="Nothing planned for today."
            message="Add a task, or plan one from your backlog."
            action={{ label: 'Add a task', onPress: addForToday }}
            testID="today-empty"
          />
        }
      />
      <Fab onPress={addForToday} aboveTabBar />
      <BulkBar />
    </View>
  );
}

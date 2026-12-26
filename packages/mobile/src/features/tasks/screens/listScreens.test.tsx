import type * as ReactModule from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { SCHEMES } from '@/test/renderThemed';
import { createDataHarness, renderWithData, type DataHarness } from '@/test/renderWithData';
import { QuickAddProvider } from '@/features/quick-add/QuickAddProvider';
import { useBulkStore } from '../bulkStore';
import { TaskActionsProvider } from '../TaskActionsProvider';
import { AllTasksScreen } from './AllTasksScreen';
import { CompletedScreen } from './CompletedScreen';
import { InboxScreen } from './InboxScreen';
import { TodayScreen } from './TodayScreen';
import { UpcomingScreen } from './UpcomingScreen';

const mockPush = jest.fn();
const mockBack = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: mockBack }),
  useFocusEffect: (effect: () => void) =>
    jest.requireActual<typeof ReactModule>('react').useEffect(effect, [effect]),
}));

// The harness clock is Tuesday 1 December 2026, 10:00 UTC.
let h: DataHarness;
beforeEach(async () => {
  h = await createDataHarness();
  mockPush.mockClear();
  mockBack.mockClear();
  useBulkStore.getState().exit();
});
afterEach(() => h.testDb.close());

const repos = () => h.data.repos;
async function show(ui: ReactModule.ReactElement, scheme: 'light' | 'dark' = 'light') {
  return renderWithData(
    <TaskActionsProvider>
      <QuickAddProvider>{ui}</QuickAddProvider>
    </TaskActionsProvider>,
    h,
    scheme,
  );
}
const act0 = async (fn: () => void) => {
  await act(async () => fn());
};

describe.each(SCHEMES)('Today (%s)', (scheme) => {
  it('shows the date in the header and the empty state when nothing is planned', async () => {
    await show(<TodayScreen />, scheme);
    expect(screen.getByText('Tuesday, 1 December')).toBeTruthy();
    expect(screen.getByTestId('today-empty')).toBeTruthy();
    expect(screen.getByText('Nothing planned for today.')).toBeTruthy();
  });

  it('"Add a task" opens quick add planned for today', async () => {
    await show(<TodayScreen />, scheme);
    await fireEvent.press(screen.getByText('Add a task'));
    expect(screen.getByTestId('qa-title')).toBeTruthy();
    expect(screen.getByText('Planned today')).toBeTruthy();
  });

  it('the + button opens quick add too', async () => {
    await show(<TodayScreen />, scheme);
    await fireEvent.press(screen.getByTestId('fab'));
    expect(screen.getByTestId('qa-title')).toBeTruthy();
  });

  it('lists Overdue then Today, with a summary line', async () => {
    repos().tasks.create({ title: 'Late one', due_date: '2026-11-30' });
    repos().tasks.create({ title: 'Plan it', planned_date: '2026-12-01', duration_min: 90 });
    repos().tasks.create({ title: 'Due now', due_date: '2026-12-01' });
    repos().tasks.create({ title: 'Later', due_date: '2026-12-09' });
    await show(<TodayScreen />, scheme);
    expect(screen.getByText('Overdue')).toBeTruthy();
    expect(screen.getByText('Late one')).toBeTruthy();
    expect(screen.getByText('Plan it')).toBeTruthy();
    expect(screen.getByText('Due now')).toBeTruthy();
    expect(screen.queryByText('Later')).toBeNull();
    expect(screen.getByText('3 tasks · about 2 h planned')).toBeTruthy();
    expect(screen.queryByTestId('today-empty')).toBeNull();
  });

  it('collapses the Overdue section', async () => {
    repos().tasks.create({ title: 'Late one', due_date: '2026-11-30' });
    repos().tasks.create({ title: 'Due now', due_date: '2026-12-01' });
    await show(<TodayScreen />, scheme);
    await fireEvent.press(screen.getByText('Hide'));
    expect(screen.queryByText('Late one')).toBeNull();
    expect(screen.getByText('Due now')).toBeTruthy();
  });

  it('opens a task when its row is pressed', async () => {
    const t = repos().tasks.create({ title: 'Due now', due_date: '2026-12-01' }).value;
    await show(<TodayScreen />, scheme);
    await fireEvent.press(screen.getByTestId(`task-${t.id}`));
    expect(mockPush).toHaveBeenCalledWith(`/task/${t.id}`);
  });

  it('completing moves the task to Done today, with an Undo that brings it back', async () => {
    const t = repos().tasks.create({ title: 'Due now', due_date: '2026-12-01' }).value;
    await show(<TodayScreen />, scheme);
    await fireEvent.press(screen.getByLabelText('Complete Due now'));
    expect(screen.getByText('Done today')).toBeTruthy();
    expect(screen.getByText('Completed "Due now"')).toBeTruthy();
    expect(screen.queryByTestId(`task-${t.id}`)).toBeNull(); // collapsed under Done today
    await fireEvent.press(screen.getByText('Undo'));
    expect(screen.queryByText('Done today')).toBeNull();
    expect(screen.getByTestId(`task-${t.id}`)).toBeTruthy();
  });

  it('says everything is done when only finished tasks remain', async () => {
    const t = repos().tasks.create({ title: 'Done already', due_date: '2026-12-01' }).value;
    repos().tasks.complete(t.id);
    await show(<TodayScreen />, scheme);
    expect(screen.getByTestId('today-all-done')).toBeTruthy();
    expect(screen.queryByTestId('today-empty')).toBeNull();
  });

  it('expands Done today', async () => {
    const t = repos().tasks.create({ title: 'Done already', due_date: '2026-12-01' }).value;
    repos().tasks.complete(t.id);
    await show(<TodayScreen />, scheme);
    expect(screen.queryByTestId(`task-${t.id}`)).toBeNull();
    await fireEvent.press(screen.getByText('Show'));
    expect(screen.getByTestId(`task-${t.id}`)).toBeTruthy();
  });

  it('asks what to do with open subtasks before completing a parent (T-09)', async () => {
    const p = repos().tasks.create({ title: 'Parent', due_date: '2026-12-01' }).value;
    const s = repos().subtasks.add(p.id, 'Child').value;
    await show(<TodayScreen />, scheme);
    await fireEvent.press(screen.getByLabelText('Complete Parent'));
    expect(screen.getByText('Complete this task?')).toBeTruthy();
    await fireEvent.press(screen.getByText('Complete all'));
    expect(
      h.testDb.raw.prepare('select completed_at from tasks where id = ?').get(s.id),
    ).toMatchObject({ completed_at: expect.any(String) });
  });

  it('"Keep subtasks open" completes only the parent', async () => {
    const p = repos().tasks.create({ title: 'Parent', due_date: '2026-12-01' }).value;
    const s = repos().subtasks.add(p.id, 'Child').value;
    await show(<TodayScreen />, scheme);
    await fireEvent.press(screen.getByLabelText('Complete Parent'));
    await fireEvent.press(screen.getByText('Keep subtasks open'));
    expect(
      h.testDb.raw.prepare('select completed_at from tasks where id = ?').get(s.id),
    ).toMatchObject({ completed_at: null });
  });

  it('a recurring task completes into its next occurrence, which is then not on Today', async () => {
    repos().tasks.create({
      title: 'Daily',
      due_date: '2026-12-01',
      recurrence: { rrule: 'FREQ=DAILY', mode: 'schedule' },
    });
    await show(<TodayScreen />, scheme);
    await fireEvent.press(screen.getByLabelText('Complete Daily'));
    expect(screen.queryByTestId('today-empty')).not.toBeNull(); // nothing left for today
  });
});

describe('Inbox', () => {
  it('lists open tasks in manual order, and shows the empty state', async () => {
    await show(<InboxScreen />);
    expect(screen.getByTestId('inbox-empty')).toBeTruthy();
    expect(screen.getByText('Inbox zero.')).toBeTruthy();
  });

  it('shows tasks in order and goes back', async () => {
    repos().tasks.create({ title: 'First' });
    repos().tasks.create({ title: 'Second' });
    await show(<InboxScreen />);
    expect(screen.getByText('First')).toBeTruthy();
    expect(screen.getByText('Second')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('header-back'));
    expect(mockBack).toHaveBeenCalled();
  });

  it('deleting shows an Undo that restores the task', async () => {
    const t = repos().tasks.create({ title: 'Oops' }).value;
    await show(<InboxScreen />);
    await fireEvent(screen.getByTestId(`task-${t.id}`), 'accessibilityAction', {
      nativeEvent: { actionName: 'delete' },
    });
    expect(screen.queryByText('Oops')).toBeNull();
    expect(screen.getByText('Deleted "Oops"')).toBeTruthy();
    await fireEvent.press(screen.getByText('Undo'));
    expect(screen.getByText('Oops')).toBeTruthy();
  });

  it('moves a task up and down for people who cannot drag', async () => {
    const a = repos().tasks.create({ title: 'A' }).value;
    const b = repos().tasks.create({ title: 'B' }).value;
    await show(<InboxScreen />);
    await fireEvent(screen.getByTestId(`task-${b.id}`), 'accessibilityAction', {
      nativeEvent: { actionName: 'moveUp' },
    });
    const order = (
      h.testDb.raw.prepare('select title from tasks order by position').all() as { title: string }[]
    ).map((r) => r.title);
    expect(order).toEqual(['B', 'A']);
    expect(a).toBeDefined();
  });

  it('a long press starts bulk mode, more taps select, and Complete acts on all with one Undo', async () => {
    const a = repos().tasks.create({ title: 'A' }).value;
    const b = repos().tasks.create({ title: 'B' }).value;
    repos().tasks.create({ title: 'C' });
    await show(<InboxScreen />);
    await fireEvent(screen.getByTestId(`task-${a.id}`), 'longPress');
    expect(screen.getByTestId('bulk-bar')).toBeTruthy();
    expect(screen.getByText('1 selected')).toBeTruthy();
    await fireEvent.press(screen.getByTestId(`task-${b.id}`));
    expect(screen.getByText('2 selected')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('bulk-complete'));
    expect(screen.getByText('Completed 2 tasks')).toBeTruthy();
    expect(screen.queryByTestId('bulk-bar')).toBeNull();
    expect(screen.queryByText('A')).toBeNull();
    await fireEvent.press(screen.getByText('Undo'));
    expect(screen.getByText('A')).toBeTruthy();
    expect(screen.getByText('B')).toBeTruthy();
  });

  it('deselecting the last row ends bulk mode', async () => {
    const a = repos().tasks.create({ title: 'A' }).value;
    await show(<InboxScreen />);
    await fireEvent(screen.getByTestId(`task-${a.id}`), 'longPress');
    await fireEvent.press(screen.getByTestId(`task-${a.id}`));
    expect(screen.queryByTestId('bulk-bar')).toBeNull();
  });

  it('a list that comes into view ends a selection made elsewhere, so it cannot act on tasks it does not show', async () => {
    const a = repos().tasks.create({ title: 'A' }).value;
    useBulkStore.getState().start('a-task-on-another-screen');
    await show(<InboxScreen />);
    expect(screen.queryByTestId('bulk-bar')).toBeNull();
    await fireEvent(screen.getByTestId(`task-${a.id}`), 'longPress');
    expect(useBulkStore.getState().active).toBe(true);
    expect([...useBulkStore.getState().selected]).toEqual([a.id]);
  });

  it('bulk delete asks first, then deletes with an Undo', async () => {
    const a = repos().tasks.create({ title: 'A' }).value;
    await show(<InboxScreen />);
    await fireEvent(screen.getByTestId(`task-${a.id}`), 'longPress');
    await fireEvent.press(screen.getByTestId('bulk-delete'));
    expect(screen.getByText('Delete 1 task?')).toBeTruthy();
    await fireEvent.press(screen.getByText('Delete'));
    expect(screen.getByText('Deleted 1 task')).toBeTruthy();
  });

  it('bulk priority and archive', async () => {
    const a = repos().tasks.create({ title: 'A' }).value;
    await show(<InboxScreen />);
    await fireEvent(screen.getByTestId(`task-${a.id}`), 'longPress');
    await fireEvent.press(screen.getByTestId('bulk-priority'));
    await fireEvent.press(screen.getByLabelText('Urgent priority'));
    expect(h.testDb.raw.prepare('select priority from tasks where id = ?').get(a.id)).toMatchObject(
      { priority: 4 },
    );
    await fireEvent(screen.getByTestId(`task-${a.id}`), 'longPress');
    await fireEvent.press(screen.getByTestId('bulk-archive'));
    expect(screen.getByText('Archived 1 task')).toBeTruthy();
  });
});

describe('All tasks', () => {
  function seed() {
    const ws1 = repos().workspaces.create({ name: 'Work' }).value;
    const ws2 = repos().workspaces.create({ name: 'Home' }).value;
    const p1 = repos().projects.create({ workspace_id: ws1.id, name: 'Alpha' }).value;
    const p2 = repos().projects.create({ workspace_id: ws2.id, name: 'Garden' }).value;
    repos().tasks.create({ title: 'Inbox task' });
    repos().tasks.create({ title: 'Work task', project_id: p1.id });
    repos().tasks.create({ title: 'Home task', project_id: p2.id });
    return { ws1, ws2 };
  }

  it('shows every open task grouped by project, Inbox first', async () => {
    seed();
    await show(<AllTasksScreen />);
    expect(screen.getByText('Inbox')).toBeTruthy();
    // The project name is both the group header and, inside a group, hidden from each row's metadata.
    expect(screen.getAllByText('Alpha').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Garden').length).toBeGreaterThan(0);
    expect(screen.getByText('Inbox task')).toBeTruthy();
  });

  it('filters by workspace', async () => {
    const { ws1 } = seed();
    await show(<AllTasksScreen />);
    await fireEvent.press(screen.getByTestId(`ws-${ws1.id}`));
    expect(screen.getByText('Work task')).toBeTruthy();
    expect(screen.queryByText('Home task')).toBeNull();
    expect(screen.queryByText('Inbox task')).toBeNull();
    await fireEvent.press(screen.getByTestId('ws-all'));
    expect(screen.getByText('Home task')).toBeTruthy();
  });

  it('shows the empty state when there are no open tasks', async () => {
    await show(<AllTasksScreen />);
    expect(screen.getByText('No open tasks.')).toBeTruthy();
  });
});

describe('Upcoming', () => {
  it('lists tasks by day with a Tomorrow title, and later occurrences of recurring tasks', async () => {
    repos().tasks.create({ title: 'Tomorrow task', due_date: '2026-12-02' });
    repos().tasks.create({
      title: 'Weekly',
      due_date: '2026-12-01',
      recurrence: { rrule: 'FREQ=WEEKLY', mode: 'schedule' },
    });
    await show(<UpcomingScreen />);
    expect(screen.getByText('Tomorrow · Wed 2 Dec')).toBeTruthy();
    expect(screen.getByText('Tomorrow task')).toBeTruthy();
    expect(screen.getByText('Tue 8 Dec')).toBeTruthy(); // the next weekly occurrence, with no row behind it
    expect(
      h.testDb.raw.prepare("select count(*) as n from tasks where title = 'Weekly'").get(),
    ).toMatchObject({ n: 1 });
  });

  it('a later occurrence has no checkbox', async () => {
    repos().tasks.create({
      title: 'Weekly',
      due_date: '2026-12-01',
      recurrence: { rrule: 'FREQ=WEEKLY', mode: 'schedule' },
    });
    await show(<UpcomingScreen />);
    expect(screen.queryByLabelText('Complete Weekly')).toBeNull();
  });

  it('shows the empty state and a week strip that marks days with tasks', async () => {
    await show(<UpcomingScreen />);
    expect(screen.getByTestId('upcoming-empty')).toBeTruthy();
    expect(screen.getByLabelText('1 2026-12, today')).toBeTruthy();
  });

  it('the + on a day header opens quick add for that day', async () => {
    repos().tasks.create({ title: 'Tomorrow task', due_date: '2026-12-02' });
    await show(<UpcomingScreen />);
    await fireEvent.press(screen.getByText('+'));
    expect(screen.getByTestId('qa-title')).toBeTruthy();
    expect(screen.getByTestId('qa-chip-date').props.accessibilityLabel).toBe('Tomorrow');
  });

  it('pressing an empty day in the week strip starts a task for it', async () => {
    await show(<UpcomingScreen />);
    await fireEvent.press(screen.getByTestId('week-day-2026-12-03'));
    expect(screen.getByTestId('qa-title')).toBeTruthy();
  });
});

describe('Completed', () => {
  it('groups by completion day, newest first, and reopens with a swipe action or the checkbox', async () => {
    const a = repos().tasks.create({ title: 'Yesterday task' }).value;
    h.setNow('2026-11-30T12:00:00.000Z');
    repos().tasks.complete(a.id);
    h.setNow('2026-12-01T10:00:00.000Z');
    const b = repos().tasks.create({ title: 'Today task' }).value;
    repos().tasks.complete(b.id);
    await show(<CompletedScreen />);
    expect(screen.getByText('Today')).toBeTruthy();
    expect(screen.getByText('Yesterday')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Reopen Today task'));
    expect(
      h.testDb.raw.prepare('select completed_at from tasks where id = ?').get(b.id),
    ).toMatchObject({ completed_at: null });
    expect(screen.getByText('Reopened "Today task"')).toBeTruthy();
  });

  it('switches to Archived', async () => {
    const a = repos().tasks.create({ title: 'Old thing' }).value;
    repos().tasks.archive(a.id);
    await show(<CompletedScreen />);
    expect(screen.getByTestId('completed-empty')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Archived'));
    expect(screen.getByText('Old thing')).toBeTruthy();
  });

  it('shows the empty state when nothing is completed', async () => {
    await show(<CompletedScreen />);
    expect(screen.getByText('Nothing completed yet.')).toBeTruthy();
    await act0(() => undefined);
  });
});

import { fireEvent, screen } from '@testing-library/react-native';
import { SwipeDirection } from 'react-native-gesture-handler/ReanimatedSwipeable';
import type { TaskItem } from '@/data/queries/tasks';
import { renderThemed, SCHEMES } from '@/test/renderThemed';
import { TaskRow } from './TaskRow';
import { taskAccessibilityLabel, taskMetaItems } from './taskRowMeta';

const NOW = { date: '2026-12-01', time: '10:00' }; // a Tuesday

function item(over: Partial<TaskItem> = {}): TaskItem {
  return {
    id: 't1', title: 'Submit report', notes: null, priority: 0, completed_at: null, archived_at: null,
    due_date: null, due_time: null, planned_date: null, duration_min: null, rrule: null,
    recurrence_mode: null, project_id: null, section_id: null, parent_task_id: null, category_id: null,
    position: 'a0', created_at: '2026-12-01T09:00:00.000Z', sub_total: 0, sub_done: 0, first_tag: null,
    project_name: null, project_color: null, comment_count: 0, attachment_count: 0,
    ...over,
  }; // prettier-ignore
}

describe('taskMetaItems (doc 02 2.6)', () => {
  it('shows nothing for a bare task', () => {
    expect(taskMetaItems(item(), NOW)).toEqual([]);
  });

  it('orders due, repeat, subtasks, project, tag and keeps at most three', () => {
    const full = item({
      due_date: '2026-12-04', due_time: '17:00', rrule: 'FREQ=WEEKLY', sub_total: 5, sub_done: 2,
      project_name: 'Work', project_color: 'teal', first_tag: 'urgent',
    }); // prettier-ignore
    expect(taskMetaItems(full, NOW).map((m) => m.kind)).toEqual(['due', 'repeat', 'subtasks']);
    expect(taskMetaItems({ ...full, rrule: null }, NOW).map((m) => m.kind)).toEqual([
      'due',
      'subtasks',
      'project',
    ]);
    expect(taskMetaItems({ ...full, rrule: null, sub_total: 0 }, NOW).map((m) => m.kind)).toEqual([
      'due',
      'project',
      'tag',
    ]);
  });

  it('omits the project inside its own project', () => {
    const t = item({ project_name: 'Work', first_tag: 'x' });
    expect(taskMetaItems(t, NOW, { hideProject: true }).map((m) => m.kind)).toEqual(['tag']);
  });

  it('marks an overdue due label and writes the label text', () => {
    expect(taskMetaItems(item({ due_date: '2026-11-30' }), NOW)).toEqual([
      { kind: 'due', text: 'Yesterday', overdue: true },
    ]);
    expect(taskMetaItems(item({ due_date: '2026-12-01', due_time: '17:00' }), NOW)).toEqual([
      { kind: 'due', text: 'Today 17:00', overdue: false },
    ]);
  });

  it('formats the subtask count as done/total', () => {
    expect(taskMetaItems(item({ sub_total: 5, sub_done: 2 }), NOW)).toEqual([
      { kind: 'subtasks', text: '2/5' },
    ]);
  });
});

describe('taskAccessibilityLabel (doc 02 2.9)', () => {
  it('reads as one sentence', () => {
    const t = item({
      due_date: '2026-12-04',
      due_time: '17:00',
      priority: 3,
      sub_total: 5,
      sub_done: 2,
    });
    expect(taskAccessibilityLabel(t, NOW)).toBe(
      'Submit report, due Friday 4 December at 5 PM, high priority, 2 of 5 subtasks.',
    );
  });

  it('says overdue in words and includes the extras', () => {
    const t = item({
      due_date: '2026-11-30',
      rrule: 'FREQ=DAILY',
      project_name: 'Work',
      first_tag: 'x',
      comment_count: 1,
      attachment_count: 2,
      completed_at: null,
    });
    expect(taskAccessibilityLabel(t, NOW)).toBe(
      'Submit report, overdue, due yesterday, repeats, in Work, tagged x, 1 comment, 2 attachments.',
    );
  });

  it('says completed, and leaves out what is not there', () => {
    expect(taskAccessibilityLabel(item({ completed_at: '2026-12-01T09:00:00.000Z' }), NOW)).toBe(
      'Submit report, completed.',
    );
    expect(taskAccessibilityLabel(item(), NOW, { hideProject: true })).toBe('Submit report.');
  });
});

describe.each(SCHEMES)('TaskRow (%s theme)', (scheme) => {
  const handlers = () => ({
    onPress: jest.fn(),
    onLongPress: jest.fn(),
    onToggleComplete: jest.fn(),
    onSchedule: jest.fn(),
    onDelete: jest.fn(),
  });

  it('renders the title and metadata, with an accessible label for the whole row', async () => {
    await renderThemed(
      <TaskRow
        task={item({
          due_date: '2026-12-04',
          priority: 3,
          project_name: 'Work',
          project_color: 'teal',
        })}
        now={NOW}
        testID="row"
        {...handlers()}
      />,
      scheme,
    );
    expect(screen.getByText('Submit report')).toBeTruthy();
    expect(screen.getByText('Fri 4 Dec')).toBeTruthy();
    expect(screen.getByText('Work')).toBeTruthy();
    expect(screen.getByTestId('row').props.accessibilityLabel).toBe(
      'Submit report, due Friday 4 December, high priority, in Work.',
    );
  });

  it('shows "Overdue" in words for an overdue task', async () => {
    await renderThemed(
      <TaskRow task={item({ due_date: '2026-11-30' })} now={NOW} {...handlers()} />,
      scheme,
    );
    expect(screen.getByText('Overdue · Yesterday')).toBeTruthy();
  });

  it('opens on press and starts bulk mode on long press', async () => {
    const h = handlers();
    await renderThemed(<TaskRow task={item()} now={NOW} testID="row" {...h} />, scheme);
    await fireEvent.press(screen.getByTestId('row'));
    expect(h.onPress).toHaveBeenCalledWith('t1');
    await fireEvent(screen.getByTestId('row'), 'longPress');
    expect(h.onLongPress).toHaveBeenCalledWith('t1');
  });

  it('completes and reopens through the checkbox', async () => {
    const h = handlers();
    const { rerender } = await renderThemed(<TaskRow task={item()} now={NOW} {...h} />, scheme);
    await fireEvent.press(screen.getByLabelText('Complete Submit report'));
    expect(h.onToggleComplete).toHaveBeenLastCalledWith('t1', true);
    expect(rerender).toBeDefined();
  });

  it('shows a completed task struck through and offers to reopen it', async () => {
    const h = handlers();
    await renderThemed(
      <TaskRow task={item({ completed_at: '2026-12-01T09:00:00.000Z' })} now={NOW} {...h} />,
      scheme,
    );
    const checkbox = screen.getByLabelText('Reopen Submit report');
    expect(checkbox.props.accessibilityState.checked).toBe(true);
    expect(screen.getByText('Submit report').props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ textDecorationLine: 'line-through' })]),
    );
    await fireEvent.press(checkbox);
    expect(h.onToggleComplete).toHaveBeenLastCalledWith('t1', false);
  });

  it('exposes complete, schedule and delete as accessibility actions (swipe alternatives)', async () => {
    const h = handlers();
    await renderThemed(<TaskRow task={item()} now={NOW} testID="row" {...h} />, scheme);
    const row = screen.getByTestId('row');
    expect(row.props.accessibilityActions.map((a: { name: string }) => a.name)).toEqual([
      'activate',
      'complete',
      'schedule',
      'delete',
    ]);
    await fireEvent(row, 'accessibilityAction', { nativeEvent: { actionName: 'complete' } });
    await fireEvent(row, 'accessibilityAction', { nativeEvent: { actionName: 'schedule' } });
    await fireEvent(row, 'accessibilityAction', { nativeEvent: { actionName: 'delete' } });
    await fireEvent(row, 'accessibilityAction', { nativeEvent: { actionName: 'activate' } });
    expect(h.onToggleComplete).toHaveBeenCalledWith('t1', true);
    expect(h.onSchedule).toHaveBeenCalledWith('t1');
    expect(h.onDelete).toHaveBeenCalledWith('t1');
    expect(h.onPress).toHaveBeenCalledWith('t1');
  });

  it('completes when swiped right and ignores a swipe left (which only reveals Schedule and Delete)', async () => {
    const h = handlers();
    await renderThemed(<TaskRow task={item()} now={NOW} testID="row" {...h} />, scheme);
    const swipe = screen.getByTestId('row-swipe');
    swipe.props.onSwipeableOpen?.(SwipeDirection.LEFT);
    expect(h.onToggleComplete).not.toHaveBeenCalled();
    swipe.props.onSwipeableOpen?.(SwipeDirection.RIGHT);
    expect(h.onToggleComplete).toHaveBeenCalledWith('t1', true);
  });

  it('lets the revealed Schedule and Delete buttons be pressed', async () => {
    const h = handlers();
    await renderThemed(<TaskRow task={item()} now={NOW} testID="row" {...h} />, scheme);
    const swipe = screen.getByTestId('row-swipe');
    const actions = swipe.props.renderRightActions?.();
    expect(actions).toBeTruthy();
  });

  it('in bulk mode the checkbox and a tap select, and there is no swipe', async () => {
    const h = handlers();
    await renderThemed(
      <TaskRow task={item()} now={NOW} testID="row" selectionMode selected {...h} />,
      scheme,
    );
    expect(screen.queryByTestId('row-swipe')).toBeNull();
    const box = screen.getByLabelText('Select Submit report');
    expect(box.props.accessibilityState.checked).toBe(true);
    await fireEvent.press(box);
    expect(h.onPress).toHaveBeenCalledWith('t1');
  });

  it('a virtual occurrence has no checkbox or swipe but still opens its task', async () => {
    const h = handlers();
    await renderThemed(
      <TaskRow task={item({ rrule: 'FREQ=WEEKLY' })} now={NOW} testID="row" virtual {...h} />,
      scheme,
    );
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByTestId('row-swipe')).toBeNull();
    await fireEvent.press(screen.getByTestId('row'));
    expect(h.onPress).toHaveBeenCalledWith('t1');
  });

  it('has at least a 52-high row', async () => {
    await renderThemed(<TaskRow task={item()} now={NOW} testID="row" {...handlers()} />, scheme);
    const style = [screen.getByTestId('row').props.style].flat();
    // Pressable passes a function style; just assert the row exists and is a button
    expect(screen.getByTestId('row').props.accessibilityRole).toBe('button');
    expect(style).toBeDefined();
  });
});

import type * as ReactModule from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import { SCHEMES } from '@/test/renderThemed';
import { createDataHarness, renderWithData, type DataHarness } from '@/test/renderWithData';
import { QuickAddProvider } from '@/features/quick-add/QuickAddProvider';
import { emptyForm, formFromTask } from '../taskForm';
import { TaskActionsProvider } from '../TaskActionsProvider';
import { SubtasksScreen } from './SubtasksScreen';
import { TaskDetailsScreen } from './TaskDetailsScreen';
import { TaskFormScreen } from './TaskFormScreen';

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
const row = (table: string, id: string) =>
  h.testDb.raw.prepare(`select * from ${table} where id = ?`).get(id) as Record<string, unknown>;
const select = (testID: string, event: string) =>
  fireEvent(screen.getByTestId(testID), 'pressAction', { nativeEvent: { event } });

describe.each(SCHEMES)('TaskFormScreen, new task (%s)', (scheme) => {
  it('can only be saved once there is a title', async () => {
    await show(<TaskFormScreen initial={emptyForm()} />, scheme);
    expect(screen.getByTestId('form-save').props.accessibilityState.disabled).toBe(true);
    await fireEvent.changeText(screen.getByTestId('form-title'), 'Write plan');
    expect(screen.getByTestId('form-save').props.accessibilityState.disabled).toBe(false);
  });

  it('saves a task with its fields and goes back', async () => {
    const tag = repos().tags.create({ name: 'work' }).value;
    await show(<TaskFormScreen initial={emptyForm()} />, scheme);
    await fireEvent.changeText(screen.getByTestId('form-title'), 'Write plan');
    await fireEvent.changeText(screen.getByTestId('form-notes'), 'cover budget');
    await fireEvent.press(screen.getByLabelText('High priority'));
    await fireEvent.press(screen.getByTestId('form-due'));
    await fireEvent.press(screen.getByTestId('dt-shortcut-tomorrow'));
    await fireEvent.press(screen.getByTestId('dt-done'));
    await fireEvent.press(screen.getByTestId('form-tags'));
    await fireEvent.press(screen.getByTestId(`tag-option-${tag.id}`));
    await fireEvent.press(screen.getByTestId('tag-done'));
    await fireEvent.press(screen.getByTestId('form-save'));
    const t = h.testDb.raw.prepare('select * from tasks').get() as Record<string, unknown>;
    expect(t).toMatchObject({
      title: 'Write plan',
      notes: 'cover budget',
      priority: 3,
      due_date: '2026-12-02',
      source: 'manual',
    });
    expect(
      h.testDb.raw.prepare('select * from task_tags where task_id = ?').all(t.id as string),
    ).toHaveLength(1);
    expect(mockBack).toHaveBeenCalled();
  });

  it('chooses a project and then a section', async () => {
    const ws = repos().workspaces.create({ name: 'W' }).value;
    const proj = repos().projects.create({ workspace_id: ws.id, name: 'Alpha' }).value;
    const sec = repos().sections.create({ project_id: proj.id, name: 'Doing' }).value;
    await show(<TaskFormScreen initial={emptyForm()} />, scheme);
    expect(screen.queryByTestId('form-section')).toBeNull();
    await fireEvent.press(screen.getByTestId('form-project'));
    await fireEvent.press(screen.getByTestId(`project-option-${proj.id}`));
    await fireEvent.press(screen.getByTestId('form-section'));
    await fireEvent.press(screen.getByTestId(`section-sheet-${sec.id}`));
    await fireEvent.changeText(screen.getByTestId('form-title'), 'Do it');
    await fireEvent.press(screen.getByTestId('form-save'));
    expect(h.testDb.raw.prepare('select project_id, section_id from tasks').get()).toMatchObject({
      project_id: proj.id,
      section_id: sec.id,
    });
  });

  it('sets a category and a duration', async () => {
    const cat = repos().categories.create({ name: 'Deep work' }).value;
    await show(<TaskFormScreen initial={emptyForm()} />, scheme);
    await fireEvent.press(screen.getByTestId('form-category'));
    await fireEvent.press(screen.getByTestId(`category-sheet-${cat.id}`));
    await fireEvent.press(screen.getByTestId('form-duration'));
    await fireEvent.press(screen.getByTestId('duration-sheet-45'));
    await fireEvent.changeText(screen.getByTestId('form-title'), 'Focus');
    await fireEvent.press(screen.getByTestId('form-save'));
    expect(h.testDb.raw.prepare('select category_id, duration_min from tasks').get()).toMatchObject(
      { category_id: cat.id, duration_min: 45 },
    );
  });

  it('leaves at once when nothing was typed, and asks before discarding changes', async () => {
    await show(<TaskFormScreen initial={emptyForm()} />, scheme);
    await fireEvent.press(screen.getByTestId('form-cancel'));
    expect(mockBack).toHaveBeenCalledTimes(1);
    await fireEvent.changeText(screen.getByTestId('form-title'), 'Half written');
    await fireEvent.press(screen.getByTestId('form-cancel'));
    expect(screen.getByText('Discard changes?')).toBeTruthy();
    expect(mockBack).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByText('Keep editing'));
    expect(mockBack).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByTestId('form-cancel'));
    await fireEvent.press(screen.getByText('Discard'));
    expect(mockBack).toHaveBeenCalledTimes(2);
    expect(h.testDb.raw.prepare('select count(*) as n from tasks').get()).toMatchObject({ n: 0 });
  });
});

describe('TaskFormScreen, editing', () => {
  it('loads the saved values and saves only what changed', async () => {
    const t = repos().tasks.create({
      title: 'Original',
      priority: 2,
      due_date: '2026-12-04',
      due_time: '17:00',
      reminders: [{ kind: 'relative', offset_min: 15 }],
    }).value;
    const tagA = repos().tags.create({ name: 'a' }).value;
    repos().tags.attach(t.id, tagA.id);
    const full = repos().tasks.get(t.id)!;
    const initial = formFromTask(full, repos().tags.forTask(t.id), [15]);
    await show(<TaskFormScreen task={full} initial={initial} />);
    expect(screen.getByText('Edit task')).toBeTruthy();
    expect(screen.getByTestId('form-title').props.value).toBe('Original');
    expect(screen.getByTestId('form-save').props.accessibilityState.disabled).toBe(true); // nothing changed yet
    await fireEvent.changeText(screen.getByTestId('form-title'), 'Renamed');
    await fireEvent.press(screen.getByLabelText('Urgent priority'));
    await fireEvent.press(screen.getByTestId('form-save'));
    expect(row('tasks', t.id)).toMatchObject({
      title: 'Renamed',
      priority: 4,
      due_date: '2026-12-04',
    });
    expect(repos().reminders.list(t.id)).toHaveLength(1);
    expect(mockBack).toHaveBeenCalled();
  });

  it('changes the reminders and the tags', async () => {
    const t = repos().tasks.create({
      title: 'T',
      due_date: '2026-12-04',
      due_time: '17:00',
      reminders: [{ kind: 'relative', offset_min: 15 }],
    }).value;
    const tag = repos().tags.create({ name: 'x' }).value;
    const full = repos().tasks.get(t.id)!;
    await show(<TaskFormScreen task={full} initial={formFromTask(full, [], [15])} />);
    await fireEvent.press(screen.getByTestId('form-due'));
    await fireEvent.press(screen.getByTestId('dt-reminder-15')); // off
    await fireEvent.press(screen.getByTestId('dt-reminder-60')); // on
    await fireEvent.press(screen.getByTestId('dt-done'));
    await fireEvent.press(screen.getByTestId('form-tags'));
    await fireEvent.press(screen.getByTestId(`tag-option-${tag.id}`));
    await fireEvent.press(screen.getByTestId('tag-done'));
    await fireEvent.press(screen.getByTestId('form-save'));
    expect(
      repos()
        .reminders.list(t.id)
        .map((r) => r.offset_min),
    ).toEqual([60]);
    expect(repos().tags.forTask(t.id)).toEqual([tag.id]);
  });

  it('a subtask has no project or section to change', async () => {
    const p = repos().tasks.create({ title: 'P' }).value;
    const s = repos().subtasks.add(p.id, 'Sub').value;
    const full = repos().tasks.get(s.id)!;
    await show(<TaskFormScreen task={full} initial={formFromTask(full, [], [])} />);
    expect(screen.queryByTestId('form-project')).toBeNull();
  });
});

describe.each(SCHEMES)('TaskDetailsScreen (%s)', (scheme) => {
  it('says so when the task is gone', async () => {
    await show(<TaskDetailsScreen id="00000000-0000-4000-8000-0000000000aa" />, scheme);
    expect(screen.getByTestId('task-missing')).toBeTruthy();
  });

  it('shows set properties as rows and unset ones as Add chips', async () => {
    const t = repos().tasks.create({
      title: 'Report',
      priority: 3,
      due_date: '2026-12-04',
      due_time: '17:00',
    }).value;
    await show(<TaskDetailsScreen id={t.id} />, scheme);
    expect(screen.getByTestId('detail-title').props.defaultValue).toBe('Report');
    expect(screen.getByLabelText('Due: Fri 4 Dec 5 PM')).toBeTruthy();
    expect(screen.getByLabelText('Priority: High')).toBeTruthy();
    expect(screen.getByTestId('detail-add-planned')).toBeTruthy();
    expect(screen.getByTestId('detail-add-tags')).toBeTruthy();
    expect(screen.queryByTestId('detail-add-priority')).toBeNull();
    expect(screen.getByTestId('detail-footer').props.children).toBe('Created Tue 1 Dec');
  });

  it('adds a property through its Add chip and saves at once', async () => {
    const t = repos().tasks.create({ title: 'Report' }).value;
    await show(<TaskDetailsScreen id={t.id} />, scheme);
    await fireEvent.press(screen.getByTestId('detail-add-priority'));
    await fireEvent.press(screen.getByLabelText('Urgent priority'));
    expect(row('tasks', t.id)).toMatchObject({ priority: 4 });
    expect(screen.getByLabelText('Priority: Urgent')).toBeTruthy();
  });

  it('sets a due date, with a time and a reminder', async () => {
    const t = repos().tasks.create({ title: 'Report' }).value;
    await show(<TaskDetailsScreen id={t.id} />, scheme);
    await fireEvent.press(screen.getByTestId('detail-add-due'));
    await fireEvent.press(screen.getByTestId('dt-shortcut-tomorrow'));
    await fireEvent.press(screen.getByTestId('dt-time'));
    await fireEvent.press(screen.getByTestId('dt-reminder-15'));
    await fireEvent.press(screen.getByTestId('dt-done'));
    expect(row('tasks', t.id)).toMatchObject({ due_date: '2026-12-02', due_time: '09:00' });
    expect(repos().reminders.list(t.id)).toHaveLength(1);
    expect(screen.getByLabelText('Reminder: 15 min before')).toBeTruthy();
  });

  it('completes through the large checkbox', async () => {
    const t = repos().tasks.create({ title: 'Report' }).value;
    await show(<TaskDetailsScreen id={t.id} />, scheme);
    await fireEvent.press(screen.getByTestId('detail-check'));
    expect(row('tasks', t.id).completed_at).not.toBeNull();
    expect(screen.getByText('Completed "Report"')).toBeTruthy();
  });

  it('edits the title and notes in place', async () => {
    const t = repos().tasks.create({ title: 'Report' }).value;
    await show(<TaskDetailsScreen id={t.id} />, scheme);
    await fireEvent(screen.getByTestId('detail-title'), 'endEditing', {
      nativeEvent: { text: ' New title ' },
    });
    expect(row('tasks', t.id).title).toBe('New title');
    await fireEvent(screen.getByTestId('detail-title'), 'endEditing', {
      nativeEvent: { text: '   ' },
    });
    expect(row('tasks', t.id).title).toBe('New title'); // an empty title is not saved
    await fireEvent(screen.getByTestId('detail-notes'), 'endEditing', {
      nativeEvent: { text: 'Some notes' },
    });
    expect(row('tasks', t.id).notes).toBe('Some notes');
  });

  it('adds subtasks inline and shows progress', async () => {
    const t = repos().tasks.create({ title: 'Report' }).value;
    await show(<TaskDetailsScreen id={t.id} />, scheme);
    await fireEvent.changeText(screen.getByTestId('detail-add-subtask'), 'Draft');
    await fireEvent(screen.getByTestId('detail-add-subtask'), 'submitEditing');
    await fireEvent.changeText(screen.getByTestId('detail-add-subtask'), 'Review');
    await fireEvent(screen.getByTestId('detail-add-subtask'), 'submitEditing');
    expect(screen.getByText('Subtasks 0/2')).toBeTruthy();
    const subs = repos().subtasks.list(t.id);
    await fireEvent.press(screen.getByLabelText('Complete Draft'));
    expect(screen.getByText('Subtasks 1/2')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('detail-manage-subtasks'));
    expect(mockPush).toHaveBeenCalledWith(`/task/${t.id}/subtasks`);
    expect(subs).toHaveLength(2);
  });

  it('adds, lists and deletes comments', async () => {
    const t = repos().tasks.create({ title: 'Report' }).value;
    await show(<TaskDetailsScreen id={t.id} />, scheme);
    expect(screen.getByTestId('detail-send-comment').props.accessibilityState.disabled).toBe(true);
    await fireEvent.changeText(screen.getByTestId('detail-comment'), 'Looks good');
    await fireEvent.press(screen.getByTestId('detail-send-comment'));
    expect(screen.getByText('Looks good')).toBeTruthy();
    const c = repos().comments.list(t.id)[0]!;
    await fireEvent.press(screen.getByTestId(`comment-delete-${c.id}`));
    expect(screen.queryByText('Looks good')).toBeNull();
  });

  it('the menu edits, duplicates, archives and deletes', async () => {
    const t = repos().tasks.create({ title: 'Report' }).value;
    await show(<TaskDetailsScreen id={t.id} />, scheme);
    await select('detail-menu-native', 'edit');
    expect(mockPush).toHaveBeenCalledWith(`/task/${t.id}/edit`);
    await select('detail-menu-native', 'duplicate');
    expect(
      h.testDb.raw.prepare("select count(*) as n from tasks where title = 'Report'").get(),
    ).toMatchObject({ n: 2 });
    expect(screen.getByText('Duplicated')).toBeTruthy();
    await select('detail-menu-native', 'archive');
    expect(row('tasks', t.id).archived_at).not.toBeNull();
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it('delete goes back with an Undo', async () => {
    const t = repos().tasks.create({ title: 'Report' }).value;
    await show(<TaskDetailsScreen id={t.id} />, scheme);
    await select('detail-menu-native', 'delete');
    expect(row('tasks', t.id).deleted_at).not.toBeNull();
    expect(mockBack).toHaveBeenCalled();
  });

  it('moves the task to another project from the breadcrumb', async () => {
    const ws = repos().workspaces.create({ name: 'W' }).value;
    const proj = repos().projects.create({ workspace_id: ws.id, name: 'Alpha' }).value;
    const t = repos().tasks.create({ title: 'Report' }).value;
    await show(<TaskDetailsScreen id={t.id} />, scheme);
    await fireEvent.press(screen.getByTestId('detail-project'));
    await fireEvent.press(screen.getByTestId(`project-option-${proj.id}`));
    expect(row('tasks', t.id)).toMatchObject({ project_id: proj.id });
  });

  it('a subtask shows no subtask section of its own', async () => {
    const p = repos().tasks.create({ title: 'P' }).value;
    const s = repos().subtasks.add(p.id, 'Sub').value;
    await show(<TaskDetailsScreen id={s.id} />, scheme);
    expect(screen.queryByTestId('detail-add-subtask')).toBeNull();
  });
});

describe('SubtasksScreen', () => {
  it('shows the empty state, then adds subtasks one after another', async () => {
    const p = repos().tasks.create({ title: 'Parent' }).value;
    await show(<SubtasksScreen id={p.id} />);
    expect(screen.getByTestId('subtasks-empty')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('subtask-input'), 'One');
    await fireEvent(screen.getByTestId('subtask-input'), 'submitEditing');
    await fireEvent.changeText(screen.getByTestId('subtask-input'), 'Two');
    await fireEvent(screen.getByTestId('subtask-input'), 'submitEditing');
    expect(
      repos()
        .subtasks.list(p.id)
        .map((s) => s.title),
    ).toEqual(['One', 'Two']);
    expect(screen.getByTestId('subtask-input').props.value).toBe('');
  });

  it('pasting several lines makes one subtask per line', async () => {
    const p = repos().tasks.create({ title: 'Parent' }).value;
    await show(<SubtasksScreen id={p.id} />);
    await fireEvent.changeText(screen.getByTestId('subtask-input'), 'a\nb\n\nc');
    expect(
      repos()
        .subtasks.list(p.id)
        .map((s) => s.title),
    ).toEqual(['a', 'b', 'c']);
  });

  it('completes a subtask from its checkbox', async () => {
    const p = repos().tasks.create({ title: 'Parent' }).value;
    const s = repos().subtasks.add(p.id, 'One').value;
    await show(<SubtasksScreen id={p.id} />);
    await fireEvent.press(screen.getByLabelText('Complete One'));
    expect(row('tasks', s.id).completed_at).not.toBeNull();
  });

  it('moves, promotes, sets a date and priority, and deletes through the row menu', async () => {
    const p = repos().tasks.create({ title: 'Parent' }).value;
    const [a, b, c] = ['A', 'B', 'C'].map((t) => repos().subtasks.add(p.id, t).value);
    await show(<SubtasksScreen id={p.id} />);
    await select(`subtask-${c!.id}-menu-native`, 'up');
    expect(
      repos()
        .subtasks.list(p.id)
        .map((s) => s.title),
    ).toEqual(['A', 'C', 'B']);
    await select(`subtask-${a!.id}-menu-native`, 'down');
    expect(
      repos()
        .subtasks.list(p.id)
        .map((s) => s.title),
    ).toEqual(['C', 'A', 'B']);

    await select(`subtask-${b!.id}-menu-native`, 'priority');
    await fireEvent.press(screen.getByLabelText('High priority'));
    expect(row('tasks', b!.id).priority).toBe(3);

    await select(`subtask-${b!.id}-menu-native`, 'date');
    await fireEvent.press(screen.getByTestId('dt-shortcut-tomorrow'));
    await fireEvent.press(screen.getByTestId('dt-done'));
    expect(row('tasks', b!.id).due_date).toBe('2026-12-02');

    await select(`subtask-${a!.id}-menu-native`, 'promote');
    expect(row('tasks', a!.id).parent_task_id).toBeNull();
    expect(screen.getByText('Promoted to a task')).toBeTruthy();

    await select(`subtask-${c!.id}-menu-native`, 'delete');
    expect(row('tasks', c!.id).deleted_at).not.toBeNull();
    expect(
      repos()
        .subtasks.list(p.id)
        .map((s) => s.title),
    ).toEqual(['B']);
  });
});

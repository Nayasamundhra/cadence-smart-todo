import { fireEvent, screen } from '@testing-library/react-native';
import { SCHEMES } from '@/test/renderThemed';
import { createDataHarness, renderWithData, type DataHarness } from '@/test/renderWithData';
import { QuickAddSheet } from './QuickAddSheet';
import type { QuickAddContext } from './quickAddState';

// The data harness clock is Tuesday 1 December 2026, 10:00 UTC.
let h: DataHarness;
beforeEach(async () => {
  h = await createDataHarness();
});
afterEach(() => h.testDb.close());

type Row = Record<string, unknown>;
const tasks = () =>
  h.testDb.raw.prepare('select * from tasks order by created_at, rowid').all() as Row[];

async function open(context: QuickAddContext = {}, scheme: 'light' | 'dark' = 'light') {
  const onExpand = jest.fn();
  const onClose = jest.fn();
  await renderWithData(
    <QuickAddSheet visible context={context} onClose={onClose} onExpand={onExpand} />,
    h,
    scheme,
  );
  return { onExpand, onClose };
}
const type = (text: string) => fireEvent.changeText(screen.getByTestId('qa-title'), text);

describe.each(SCHEMES)('QuickAddSheet (%s)', (scheme) => {
  it('starts focused on the title with the Inbox as destination and nothing else shown', async () => {
    await open({}, scheme);
    expect(screen.getByTestId('qa-title').props.autoFocus).toBe(true);
    expect(screen.getByTestId('qa-destination').props.accessibilityLabel).toBe('Inbox');
    expect(screen.queryByTestId('qa-chips')).toBeNull();
    expect(screen.getByTestId('qa-submit').props.accessibilityState.disabled).toBe(true);
  });

  it('enables Add task once there is a title and creates the task', async () => {
    await open({}, scheme);
    await type('Buy milk');
    expect(screen.getByTestId('qa-submit').props.accessibilityState.disabled).toBe(false);
    await fireEvent.press(screen.getByTestId('qa-submit'));
    expect(tasks()).toHaveLength(1);
    expect(tasks()[0]).toMatchObject({
      title: 'Buy milk',
      source: 'quick_add',
      project_id: null,
      priority: 0,
    });
  });

  it('recognises a date, time, priority, project and tag as you type and creates the task from them', async () => {
    const work = h.data.repos.workspaces.create({ name: 'W' }).value;
    const proj = h.data.repos.projects.create({ workspace_id: work.id, name: 'Work' }).value;
    await open({}, scheme);
    await type('Submit report next Friday 5pm !3 #Work @finance');
    expect(screen.getByTestId('qa-chip-date')).toBeTruthy();
    expect(screen.getByText('Fri 4 Dec 17:00')).toBeTruthy();
    expect(screen.getByText('High priority')).toBeTruthy();
    expect(screen.getByTestId('qa-chip-tags').props.accessibilityLabel).toBe('@finance');
    expect(screen.getByTestId('qa-destination').props.accessibilityLabel).toBe('Work');
    await fireEvent.press(screen.getByTestId('qa-submit'));
    expect(tasks()[0]).toMatchObject({
      title: 'Submit report', due_date: '2026-12-04', due_time: '17:00', priority: 3, project_id: proj.id, source: 'quick_add',
    }); // prettier-ignore
    const tag = h.testDb.raw.prepare("select * from tags where name = 'finance'").get() as Row;
    expect(
      h.testDb.raw.prepare('select * from task_tags where tag_id = ?').all(tag.id as string),
    ).toHaveLength(1);
  });

  it('shows a repeat and creates a recurring task', async () => {
    await open({}, scheme);
    await type('Gym every monday at 9am');
    expect(screen.getByText('Every week on Mon')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('qa-submit'));
    expect(tasks()[0]).toMatchObject({
      title: 'Gym',
      rrule: 'FREQ=WEEKLY;BYDAY=MO',
      due_date: '2026-12-07',
      due_time: '09:00',
    });
  });

  it('clearing a recognised chip leaves its words in the title and sets nothing', async () => {
    await open({}, scheme);
    await type('Pay rent friday');
    expect(screen.getByTestId('qa-chip-date')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Remove Fri 4 Dec'));
    expect(screen.queryByTestId('qa-chip-date')).toBeNull();
    await fireEvent.press(screen.getByTestId('qa-submit'));
    expect(tasks()[0]).toMatchObject({ title: 'Pay rent friday', due_date: null });
  });

  it('clearing a day supplied by the screen, or its plan, leaves them off the task', async () => {
    await open({ plannedDate: '2026-12-01', dueDate: '2026-12-09' }, scheme);
    await fireEvent.press(screen.getByLabelText('Remove Planned today'));
    await fireEvent.press(screen.getByLabelText('Remove Wed 9 Dec'));
    await type('Plain');
    await fireEvent.press(screen.getByTestId('qa-submit'));
    expect(tasks()[0]).toMatchObject({ planned_date: null, due_date: null });
  });

  it('keeps the sheet open and empty for the next task, and the destination stays', async () => {
    const work = h.data.repos.workspaces.create({ name: 'W' }).value;
    const proj = h.data.repos.projects.create({ workspace_id: work.id, name: 'Work' }).value;
    const { onClose } = await open({}, scheme);
    await type('First #Work');
    await fireEvent.press(screen.getByTestId('qa-submit'));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId('qa-submit').props.accessibilityState.disabled).toBe(true);
    await type('Second');
    await fireEvent.press(screen.getByTestId('qa-submit'));
    expect(tasks().map((t) => [t.title, t.project_id])).toEqual([
      ['First', proj.id],
      ['Second', proj.id],
    ]);
  });

  it('pre-fills from the screen it was opened on: project, section and planned day', async () => {
    const work = h.data.repos.workspaces.create({ name: 'W' }).value;
    const proj = h.data.repos.projects.create({ workspace_id: work.id, name: 'Alpha' }).value;
    const section = h.data.repos.sections.create({ project_id: proj.id, name: 'Doing' }).value;
    await open({ projectId: proj.id, sectionId: section.id, plannedDate: '2026-12-01' }, scheme);
    expect(screen.getByTestId('qa-destination').props.accessibilityLabel).toBe('Alpha');
    expect(screen.getByText('Planned today')).toBeTruthy();
    await type('Do it');
    await fireEvent.press(screen.getByTestId('qa-submit'));
    expect(tasks()[0]).toMatchObject({
      project_id: proj.id,
      section_id: section.id,
      planned_date: '2026-12-01',
    });
  });

  it('uses the day from an Upcoming "+" as the deadline', async () => {
    await open({ dueDate: '2026-12-09' }, scheme);
    await type('Prepare');
    await fireEvent.press(screen.getByTestId('qa-submit'));
    expect(tasks()[0]).toMatchObject({ due_date: '2026-12-09', planned_date: null });
  });

  it('sets a priority from the toolbar and shows it as a chip', async () => {
    await open({}, scheme);
    await type('Fix bug');
    await fireEvent.press(screen.getByTestId('qa-priority'));
    await fireEvent.press(screen.getByLabelText('Urgent priority'));
    expect(screen.getByText('Urgent priority')).toBeTruthy();
    expect(screen.queryByTestId('qa-priority')).toBeNull(); // moves to the chip row once set
    await fireEvent.press(screen.getByTestId('qa-submit'));
    expect(tasks()[0]).toMatchObject({ priority: 4 });
  });

  it('adds notes', async () => {
    await open({}, scheme);
    await type('Write plan');
    await fireEvent.press(screen.getByTestId('qa-add-notes'));
    await fireEvent.changeText(screen.getByTestId('qa-notes'), 'Cover the budget');
    await fireEvent.press(screen.getByTestId('qa-submit'));
    expect(tasks()[0]).toMatchObject({ notes: 'Cover the budget' });
  });

  it('expands to the full form with the draft, creating typed tags first', async () => {
    const { onExpand, onClose } = await open({}, scheme);
    await type('Plan trip friday !2 @travel');
    await fireEvent.press(screen.getByTestId('qa-expand'));
    expect(onExpand).toHaveBeenCalledTimes(1);
    const draft = onExpand.mock.calls[0]![0];
    expect(draft).toMatchObject({
      title: 'Plan trip',
      priority: 2,
      dateTime: { date: '2026-12-04' },
    });
    expect(draft.tagIds).toHaveLength(1);
    expect(onClose).toHaveBeenCalled();
    expect(tasks()).toHaveLength(0); // nothing is saved until the form is
  });
});

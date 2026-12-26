import type * as ReactModule from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import type { RowDragHandlers } from '@/components/domain/DragHandle';
import type { TaskListProps } from '@/components/domain/TaskList';
import { TaskActionsProvider } from '@/features/tasks/TaskActionsProvider';
import { QuickAddProvider } from '@/features/quick-add/QuickAddProvider';
import { createDataHarness, renderWithData, type DataHarness } from '@/test/renderWithData';
import { ProjectDetailsScreen } from './ProjectDetailsScreen';

let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useFocusEffect: (effect: () => void) =>
    jest.requireActual<typeof ReactModule>('react').useEffect(effect, [effect]),
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => mockParams,
}));

// The gesture itself needs a device. Here the list is replaced by one with known row positions (60 high each), and
// the handlers it is given are called as the drag handle would.
let mockDrag: RowDragHandlers | undefined;
jest.mock('@/components/domain/TaskList', () => {
  const { useImperativeHandle } = jest.requireActual<typeof ReactModule>('react');
  return {
    ...jest.requireActual('@/components/domain/TaskList'),
    TaskList: (props: TaskListProps) => {
      mockDrag = props.drag;
      useImperativeHandle(
        props.listRef,
        () =>
          ({
            getLayout: (i: number) =>
              i < 0 ? undefined : { x: 0, y: i * 60, width: 400, height: 60 },
            getAbsoluteLastScrollOffset: () => 0,
            getChildContainerDimensions: () => ({ width: 400, height: props.entries.length * 60 }),
            scrollToOffset: () => undefined,
          }) as never,
      );
      return null;
    },
  };
});

let h: DataHarness;
beforeEach(async () => {
  h = await createDataHarness();
});
afterEach(() => h.testDb.close());

async function setup() {
  const r = h.data.repos;
  const ws = r.workspaces.create({ name: 'Home' }).value;
  const p = r.projects.create({ workspace_id: ws.id, name: 'Garden' }).value;
  const todo = r.sections.create({ project_id: p.id, name: 'To do' }).value;
  const done = r.sections.create({ project_id: p.id, name: 'Done', is_done_section: true }).value;
  const task = (title: string) =>
    r.tasks.create({ title, project_id: p.id, section_id: todo.id }).value;
  const [a, b, c] = [task('A'), task('B'), task('C')];
  mockParams = { id: p.id };
  await renderWithData(
    <TaskActionsProvider>
      <QuickAddProvider>
        <ProjectDetailsScreen />
      </QuickAddProvider>
    </TaskActionsProvider>,
    h,
  );
  return { todo, done, a, b, c };
}
const titlesIn = (sectionId: string) =>
  (
    h.testDb.raw
      .prepare('select title from tasks where section_id = ? order by position, id')
      .all(sectionId) as { title: string }[]
  ).map((r) => r.title);
/** Hold a row at `from` and lift at `to`. Rows: To do header 0-60, A 60-120, B 120-180, C 180-240, Done header 240-300. */
const dragRow = async (id: string, from: number, to: number) => {
  await act(async () => mockDrag!.begin(id, from));
  await act(async () => mockDrag!.move(to));
  expect(screen.getByTestId('list-floating-row')).toBeTruthy();
  await act(async () => mockDrag!.end());
  expect(screen.queryByTestId('list-floating-row')).toBeNull();
};

describe('dragging rows in the project list', () => {
  it('reorders within a section, and Undo puts the row back', async () => {
    const s = await setup();
    await dragRow(s.a.id, 90, 230);
    expect(titlesIn(s.todo.id)).toEqual(['B', 'C', 'A']);
    await fireEvent.press(screen.getByText('Undo'));
    expect(titlesIn(s.todo.id)).toEqual(['A', 'B', 'C']);
  });

  it('moves a row into another section; a done section completes it', async () => {
    const s = await setup();
    await dragRow(s.b.id, 150, 290);
    expect(titlesIn(s.todo.id)).toEqual(['A', 'C']);
    expect(h.data.repos.tasks.get(s.b.id)).toMatchObject({ section_id: s.done.id });
    expect(h.data.repos.tasks.get(s.b.id)!.completed_at).not.toBeNull();
  });

  it('writes nothing when the row is dropped where it was, or the gesture is cancelled', async () => {
    const s = await setup();
    const before = h.data.repos.tasks.get(s.b.id);
    await dragRow(s.b.id, 150, 155);
    await act(async () => mockDrag!.begin(s.b.id, 150));
    await act(async () => mockDrag!.move(290));
    await act(async () => mockDrag!.cancel());
    expect(h.data.repos.tasks.get(s.b.id)).toEqual(before);
    expect(screen.queryByText('Moved task')).toBeNull();
  });
});

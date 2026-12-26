import type * as ReactModule from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { QuickAddProvider } from '@/features/quick-add/QuickAddProvider';
import { TaskActionsProvider } from '@/features/tasks/TaskActionsProvider';
import { SCHEMES } from '@/test/renderThemed';
import { createDataHarness, renderWithData, type DataHarness } from '@/test/renderWithData';
import { ProjectDetailsScreen } from './ProjectDetailsScreen';
import { ProjectsScreen } from './ProjectsScreen';

const mockPush = jest.fn();
const mockBack = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: mockBack }),
  useFocusEffect: (effect: () => void) =>
    jest.requireActual<typeof ReactModule>('react').useEffect(effect, [effect]),
  useLocalSearchParams: () => mockParams,
}));

let h: DataHarness;
beforeEach(async () => {
  h = await createDataHarness();
  mockPush.mockClear();
  mockBack.mockClear();
  mockParams = {};
});
afterEach(() => h.testDb.close());
const repos = () => h.data.repos;

async function show(ui: React.ReactElement, scheme: 'light' | 'dark' = 'light') {
  return renderWithData(
    <GestureHandlerRootView>
      <TaskActionsProvider>
        <QuickAddProvider>{ui}</QuickAddProvider>
      </TaskActionsProvider>
    </GestureHandlerRootView>,
    h,
    scheme,
  );
}

/** A project with To do, Doing and Done sections and a few tasks. */
function seed() {
  const ws = repos().workspaces.create({ name: 'Home' }).value;
  const project = repos().projects.create({ workspace_id: ws.id, name: 'Garden' }).value;
  const todo = repos().sections.create({ project_id: project.id, name: 'To do' }).value;
  const doing = repos().sections.create({ project_id: project.id, name: 'Doing' }).value;
  const finished = repos().sections.create({
    project_id: project.id,
    name: 'Done',
    is_done_section: true,
  }).value;
  const task = (title: string, section_id: string | null) =>
    repos().tasks.create({ title, project_id: project.id, section_id }).value;
  return {
    project,
    todo,
    doing,
    finished,
    a: task('Dig beds', todo.id),
    b: task('Buy seeds', todo.id),
    c: task('Water', doing.id),
  };
}

const menu = (testID: string, event: string) =>
  act(async () => {
    fireEvent(screen.getByTestId(testID), 'pressAction', { nativeEvent: { event } });
  });
const titlesIn = (sectionId: string) =>
  (
    h.testDb.raw
      .prepare('select title from tasks where section_id = ? order by position, id')
      .all(sectionId) as { title: string }[]
  ).map((r) => r.title);

describe.each(SCHEMES)('Project details (%s)', (scheme) => {
  it('lists tasks under their sections with a progress count', async () => {
    const s = seed();
    mockParams = { id: s.project.id };
    await show(<ProjectDetailsScreen />, scheme);
    expect(screen.getByText('Garden')).toBeTruthy();
    expect(screen.getByText('0 of 3 done')).toBeTruthy();
    expect(screen.getByLabelText('To do, 2 tasks')).toBeTruthy();
    expect(screen.getByText('Dig beds')).toBeTruthy();
    expect(screen.getByText('Water')).toBeTruthy();
  });

  it('progress follows completed tasks', async () => {
    const s = seed();
    repos().tasks.complete(s.a.id);
    mockParams = { id: s.project.id };
    await show(<ProjectDetailsScreen />, scheme);
    expect(screen.getByText('1 of 3 done')).toBeTruthy();
    expect(screen.getByLabelText('33% complete')).toBeTruthy();
  });

  it('collapses a section', async () => {
    const s = seed();
    mockParams = { id: s.project.id };
    await show(<ProjectDetailsScreen />, scheme);
    await fireEvent.press(screen.getByTestId(`list-section-${s.todo.id}`));
    expect(screen.queryByText('Dig beds')).toBeNull();
    expect(screen.getByText('Water')).toBeTruthy();
  });

  it('shows an empty state with an add button for a project without tasks', async () => {
    const ws = repos().workspaces.create({ name: 'Home' }).value;
    const p = repos().projects.create({ workspace_id: ws.id, name: 'Empty' }).value;
    mockParams = { id: p.id };
    await show(<ProjectDetailsScreen />, scheme);
    expect(screen.getByText('No tasks in this project yet.')).toBeTruthy();
    await fireEvent.press(screen.getByText('Add task'));
    expect(screen.getByTestId('qa-title')).toBeTruthy();
  });

  it('an empty project with sections shows them, and an empty board offers Add section', async () => {
    const ws = repos().workspaces.create({ name: 'Home' }).value;
    const p = repos().projects.create({ workspace_id: ws.id, name: 'Empty' }).value;
    mockParams = { id: p.id };
    const view = await show(<ProjectDetailsScreen />, scheme);
    await fireEvent.press(screen.getByText('Board'));
    expect(screen.getByTestId('board-add-section')).toBeTruthy();
    await view.unmount();
    repos().projects.update(p.id, { default_view: 'list' });
    const s = repos().sections.create({ project_id: p.id, name: 'Later' }).value;
    await show(<ProjectDetailsScreen />, scheme);
    expect(screen.queryByTestId('project-empty')).toBeNull();
    expect(screen.getByTestId(`list-section-${s.id}`)).toBeTruthy();
  });

  it('an archived project offers Restore instead of Archive', async () => {
    const s = seed();
    repos().projects.archive(s.project.id);
    mockParams = { id: s.project.id };
    await show(<ProjectDetailsScreen />, scheme);
    await menu('project-menu', 'restore');
    expect(repos().projects.get(s.project.id)!.archived_at).toBeNull();
  });

  describe('sorted by something else than the manual order', () => {
    const sortByPriority = async () => {
      await menu('project-menu', 'sort');
      await fireEvent.press(screen.getByTestId('project-sort-priority'));
    };

    it('the list has no drag handles or Move up / down, but Move to section still works', async () => {
      const s = seed();
      mockParams = { id: s.project.id };
      await show(<ProjectDetailsScreen />, scheme);
      expect(
        screen.getByTestId(`task-${s.a.id}-drag`, { includeHiddenElements: true }),
      ).toBeTruthy();
      await sortByPriority();
      expect(
        screen.queryByTestId(`task-${s.a.id}-drag`, { includeHiddenElements: true }),
      ).toBeNull();
      const names = screen
        .getByTestId(`task-${s.a.id}`)
        .props.accessibilityActions.map((a: { name: string }) => a.name);
      expect(names).not.toContain('moveUp');
      await act(async () => {
        fireEvent(screen.getByTestId(`task-${s.a.id}`), 'accessibilityAction', {
          nativeEvent: { actionName: 'moveToSection' },
        });
      });
      await fireEvent.press(screen.getByTestId(`project-move-sheet-${s.doing.id}`));
      expect(repos().tasks.get(s.a.id)!.section_id).toBe(s.doing.id);
      expect(titlesIn(s.doing.id)).toEqual(['Water', 'Dig beds']);
    });

    it('the board cards only offer Move to section', async () => {
      const s = seed();
      mockParams = { id: s.project.id, view: 'board' };
      await show(<ProjectDetailsScreen />, scheme);
      await sortByPriority();
      expect(screen.getByTestId(`card-${s.a.id}`).props.accessibilityActions).toEqual([
        { name: 'moveToSection', label: 'Move to section' },
      ]);
    });
  });

  it('says so when the project does not exist', async () => {
    mockParams = { id: '00000000-0000-4000-8000-00000000dead' };
    await show(<ProjectDetailsScreen />, scheme);
    expect(screen.getByText('This project no longer exists.')).toBeTruthy();
  });

  it('switching to Board shows one column per section and remembers the choice on the project', async () => {
    const s = seed();
    mockParams = { id: s.project.id };
    await show(<ProjectDetailsScreen />, scheme);
    await fireEvent.press(screen.getByText('Board'));
    expect(screen.getByTestId(`board-column-${s.todo.id}`)).toBeTruthy();
    expect(screen.getByTestId(`board-column-${s.doing.id}`)).toBeTruthy();
    expect(screen.getByTestId(`board-column-${s.finished.id}`)).toBeTruthy();
    expect(repos().projects.get(s.project.id)!.default_view).toBe('board');
  });

  it('switching to Board ends a selection made in the list', async () => {
    const { project } = seed();
    const t = repos().tasks.create({ title: 'Dig', project_id: project.id }).value;
    mockParams = { id: project.id };
    await show(<ProjectDetailsScreen />, scheme);
    await fireEvent(screen.getByTestId(`task-${t.id}`), 'longPress');
    expect(screen.getByTestId('bulk-bar')).toBeTruthy();
    await fireEvent.press(screen.getByText('Board'));
    expect(screen.queryByTestId('bulk-bar')).toBeNull();
  });

  it('opens a card, and a project opened with ?view=board starts on the board', async () => {
    const s = seed();
    mockParams = { id: s.project.id, view: 'board' };
    await show(<ProjectDetailsScreen />, scheme);
    await fireEvent.press(screen.getByTestId(`card-${s.a.id}`));
    expect(mockPush).toHaveBeenCalledWith(`/task/${s.a.id}`);
  });

  describe('board: the accessible alternative to dragging', () => {
    const cardAction = async (id: string, actionName: string) =>
      act(async () => {
        fireEvent(screen.getByTestId(`card-${id}`), 'accessibilityAction', {
          nativeEvent: { actionName },
        });
      });

    it('exposes Move up, Move down and Move to section on every card', async () => {
      const s = seed();
      mockParams = { id: s.project.id, view: 'board' };
      await show(<ProjectDetailsScreen />, scheme);
      expect(screen.getByTestId(`card-${s.a.id}`).props.accessibilityActions).toEqual([
        { name: 'moveUp', label: 'Move up' },
        { name: 'moveDown', label: 'Move down' },
        { name: 'moveToSection', label: 'Move to section' },
      ]);
    });

    it('Move down reorders within the section', async () => {
      const s = seed();
      mockParams = { id: s.project.id, view: 'board' };
      await show(<ProjectDetailsScreen />, scheme);
      await cardAction(s.a.id, 'moveDown');
      const [first, second] = ['Buy seeds', 'Dig beds'];
      const rows = h.testDb.raw
        .prepare('select title from tasks where section_id = ? order by position, id')
        .all(s.todo.id) as { title: string }[];
      expect(rows.map((r) => r.title)).toEqual([first, second]);
      expect(screen.getByText('Moved task')).toBeTruthy();
    });

    it('Move to section moves the card to the end of another section, and Undo puts it back', async () => {
      const s = seed();
      mockParams = { id: s.project.id, view: 'board' };
      await show(<ProjectDetailsScreen />, scheme);
      await cardAction(s.a.id, 'moveToSection');
      await fireEvent.press(screen.getByTestId(`board-move-sheet-${s.doing.id}`));
      expect(repos().tasks.get(s.a.id)!.section_id).toBe(s.doing.id);
      await fireEvent.press(screen.getByText('Undo'));
      expect(repos().tasks.get(s.a.id)!.section_id).toBe(s.todo.id);
    });

    it('moving a card into the done section completes it, and out of it reopens it', async () => {
      const s = seed();
      mockParams = { id: s.project.id, view: 'board' };
      await show(<ProjectDetailsScreen />, scheme);
      await cardAction(s.a.id, 'moveToSection');
      await fireEvent.press(screen.getByTestId(`board-move-sheet-${s.finished.id}`));
      expect(repos().tasks.get(s.a.id)!.completed_at).not.toBeNull();
      await cardAction(s.a.id, 'moveToSection');
      await fireEvent.press(screen.getByTestId(`board-move-sheet-${s.todo.id}`));
      expect(repos().tasks.get(s.a.id)!.completed_at).toBeNull();
    });
  });
});

describe('Projects dashboard', () => {
  it('groups cards by workspace and opens a project', async () => {
    const s = seed();
    await show(<ProjectsScreen />);
    expect(screen.getByText('Home')).toBeTruthy();
    expect(screen.getByLabelText(/^Garden, 0 of 3 tasks done/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId(`project-${s.project.id}`));
    expect(mockPush).toHaveBeenCalledWith(`/project/${s.project.id}`);
  });

  it('shows the empty state with a create button', async () => {
    await show(<ProjectsScreen />);
    expect(screen.getByTestId('projects-empty')).toBeTruthy();
    await fireEvent.press(screen.getByText('Create project'));
    expect(mockPush).toHaveBeenCalledWith('/project/new');
  });
});

import type * as ReactModule from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { emptyFilter, filterDefinitionSchema, type FilterDefinition } from '@cadence/shared';
import { storage } from '@/services/storage';
import { SCHEMES } from '@/test/renderThemed';
import { createDataHarness, renderWithData, type DataHarness } from '@/test/renderWithData';
import { QuickAddProvider } from '@/features/quick-add/QuickAddProvider';
import { TaskActionsProvider } from '@/features/tasks/TaskActionsProvider';
import { filterChips, type FilterNames } from './filterChips';
import { SavedViewScreen } from './SavedViewScreen';
import { SearchScreen } from './SearchScreen';
import { useWorkspaceFilterStore } from '../browse/workspaceFilter';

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
  storage.remove('search.recent');
  useWorkspaceFilterStore.getState().select(null);
});
afterEach(() => h.testDb.close());
const repos = () => h.data.repos;

async function show(ui: React.ReactElement, scheme: 'light' | 'dark' = 'light') {
  return renderWithData(
    <TaskActionsProvider>
      <QuickAddProvider>{ui}</QuickAddProvider>
    </TaskActionsProvider>,
    h,
    scheme,
  );
}
const type = async (text: string) => {
  await fireEvent.changeText(screen.getByTestId('search-input'), text);
  await act(async () => {
    jest.advanceTimersByTime(200);
  });
};

const P1 = '00000000-0000-4000-8000-0000000000a1';
const P2 = '00000000-0000-4000-8000-0000000000a2';
const T1 = '00000000-0000-4000-8000-0000000000b1';

describe('filterChips', () => {
  const names: FilterNames = {
    projects: new Map([[P1, 'Garden']]),
    categories: new Map(),
    tags: new Map([[T1, 'errand']]),
    workspaces: new Map(),
  };
  it('has one removable chip per condition and none for an empty filter', () => {
    expect(filterChips(emptyFilter(), names)).toEqual([]);
    const def = filterDefinitionSchema.parse({
      where: {
        status: 'completed',
        priorities: [3, 4],
        projectIds: [P1, P2],
        tagIds: [T1],
        hasReminder: true,
        date: { field: 'due', preset: 'next7' },
      },
    });
    const chips = filterChips(def, names);
    expect(chips.map((c) => c.label)).toEqual([
      'Completed',
      'Next 7 days',
      'High, Urgent',
      'Garden',
      'Project',
      '#errand',
      'Has reminder',
    ]);
    const after = chips.find((c) => c.id === `project:${P1}`)!.remove(def);
    expect(after.where.projectIds).toEqual([P2]);
    const none = chips.find((c) => c.id === `tag:${T1}`)!.remove(def);
    expect(none.where.tagIds).toBeUndefined();
  });
});

describe.each(SCHEMES)('Search (%s)', (scheme) => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('starts with a hint, then finds tasks by title, notes and comments, plus projects and tags', async () => {
    const ws = repos().workspaces.create({ name: 'Home' }).value;
    repos().projects.create({ workspace_id: ws.id, name: 'Garden plan' });
    repos().tags.create({ name: 'garden' });
    repos().tasks.create({ title: 'Garden shed' });
    repos().tasks.create({ title: 'Other', notes: 'ask about the garden' });
    const c = repos().tasks.create({ title: 'Third' }).value;
    repos().comments.add({ task_id: c.id, body: 'garden gnome' });
    repos().tasks.create({ title: 'Unrelated' });
    await show(<SearchScreen />, scheme);
    expect(screen.getByTestId('search-hint')).toBeTruthy();
    await type('garden');
    expect(screen.getByText('Garden shed')).toBeTruthy();
    expect(screen.getByText('Other')).toBeTruthy();
    expect(screen.getByText('Third')).toBeTruthy();
    expect(screen.queryByText('Unrelated')).toBeNull();
    expect(screen.getByText('Garden plan')).toBeTruthy();
    expect(screen.getByText('#garden')).toBeTruthy();
  });

  it('a long press on a result starts a selection that can be acted on', async () => {
    const t = repos().tasks.create({ title: 'Dig beds' }).value;
    await show(<SearchScreen />, scheme);
    await type('dig');
    await fireEvent(screen.getByTestId(`task-${t.id}`), 'longPress');
    expect(screen.getByText('1 selected')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('bulk-exit'));
    expect(screen.queryByTestId('bulk-bar')).toBeNull();
  });

  it('says when nothing matches', async () => {
    await show(<SearchScreen />, scheme);
    await type('zzz');
    expect(screen.getByTestId('search-empty')).toBeTruthy();
  });

  it('remembers a submitted search under Recent searches', async () => {
    const view = await show(<SearchScreen />, scheme);
    await type('rent');
    await fireEvent(screen.getByTestId('search-input'), 'submitEditing');
    await view.unmount();
    await show(<SearchScreen />, scheme);
    expect(screen.getByTestId('recent-rent')).toBeTruthy();
  });

  it('a tag from the Categories & tags screen filters the results and shows a removable chip', async () => {
    const tag = repos().tags.create({ name: 'errand' }).value;
    const a = repos().tasks.create({ title: 'Post letter' }).value;
    repos().tasks.create({ title: 'Read' });
    repos().tags.attach(a.id, tag.id);
    mockParams = { tag: tag.id };
    await show(<SearchScreen />, scheme);
    expect(screen.getByText('Post letter')).toBeTruthy();
    expect(screen.queryByText('Read')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Remove #errand'));
    expect(screen.queryByTestId(`chip-tag:${tag.id}`)).toBeNull();
    expect(screen.getByText('Read')).toBeTruthy();
  });

  it('applies a filter from the sheet and saves the result as a view', async () => {
    repos().tasks.create({ title: 'Urgent report', priority: 4 });
    repos().tasks.create({ title: 'Casual report', priority: 1 });
    await show(<SearchScreen />, scheme);
    await type('report');
    await fireEvent.press(screen.getByTestId('search-filter'));
    await fireEvent.press(screen.getByTestId('f-priority-4'));
    await fireEvent.press(screen.getByTestId('filter-apply'));
    expect(screen.getByText('Urgent report')).toBeTruthy();
    expect(screen.queryByText('Casual report')).toBeNull();
    await fireEvent.press(screen.getByTestId('search-save'));
    await fireEvent.changeText(screen.getByTestId('save-view-name'), 'Urgent reports');
    await fireEvent.press(screen.getByTestId('save-view-save'));
    const saved = h.testDb.raw.prepare('select name, definition from saved_filters').all() as {
      name: string;
      definition: string;
    }[];
    expect(saved).toHaveLength(1);
    expect(saved[0]!.name).toBe('Urgent reports');
    const def = filterDefinitionSchema.parse(JSON.parse(saved[0]!.definition));
    expect(def.where).toMatchObject({ text: 'report', priorities: [4] });
  });
});

describe('Search: workspace, dates and grouping', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());
  const savedDefinition = () =>
    filterDefinitionSchema.parse(
      JSON.parse(
        (
          h.testDb.raw.prepare('select definition from saved_filters').get() as {
            definition: string;
          }
        ).definition,
      ),
    );

  it('starts in the workspace chosen in Browse, as a chip that can be removed and is saved with the view', async () => {
    const home = repos().workspaces.create({ name: 'Home' }).value;
    const work = repos().workspaces.create({ name: 'Work' }).value;
    const p = (workspace_id: string, name: string) =>
      repos().projects.create({ workspace_id, name }).value;
    repos().tasks.create({ title: 'Home report', project_id: p(home.id, 'House report').id });
    repos().tasks.create({ title: 'Work report', project_id: p(work.id, 'Client report').id });
    useWorkspaceFilterStore.getState().select(work.id);
    await show(<SearchScreen />);
    expect(screen.getByTestId('search-hint')).toBeTruthy();
    await type('report');
    expect(screen.getByText('Work report')).toBeTruthy();
    expect(screen.queryByText('Home report')).toBeNull();
    expect(screen.queryByText('House report')).toBeNull();
    await fireEvent.press(screen.getByTestId('search-save'));
    await fireEvent.changeText(screen.getByTestId('save-view-name'), 'Work reports');
    await fireEvent.press(screen.getByTestId('save-view-save'));
    expect(savedDefinition().where.workspaceId).toBe(work.id);
    await fireEvent.press(screen.getByLabelText('Remove Work'));
    expect(screen.getByText('Home report')).toBeTruthy();
  });

  it('filters between two days picked in the sheet, in either order', async () => {
    repos().tasks.create({ title: 'Early', due_date: '2026-12-02' });
    repos().tasks.create({ title: 'Middle', due_date: '2026-12-10' });
    repos().tasks.create({ title: 'Late', due_date: '2026-12-28' });
    await show(<SearchScreen />);
    await fireEvent.press(screen.getByTestId('search-filter'));
    await fireEvent.press(screen.getByTestId('f-date-custom'));
    await fireEvent.press(screen.getByTestId('f-date-grid-2026-12-15'));
    await fireEvent.press(screen.getByTestId('f-date-to'));
    await fireEvent.press(screen.getByTestId('f-date-grid-2026-12-05'));
    await fireEvent.press(screen.getByTestId('filter-apply'));
    expect(screen.getByText('Middle')).toBeTruthy();
    expect(screen.queryByText('Early')).toBeNull();
    expect(screen.queryByText('Late')).toBeNull();
  });

  it('groups the results, and the grouping is part of the saved view', async () => {
    repos().tasks.create({ title: 'Big report', priority: 4 });
    repos().tasks.create({ title: 'Small report', priority: 1 });
    await show(<SearchScreen />);
    await type('report');
    await fireEvent.press(screen.getByTestId('search-filter'));
    await fireEvent.press(screen.getByTestId('f-group-priority'));
    await fireEvent.press(screen.getByTestId('filter-apply'));
    expect(screen.getByText('Urgent')).toBeTruthy();
    expect(screen.getByText('Low')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('search-save'));
    await fireEvent.changeText(screen.getByTestId('save-view-name'), 'Reports');
    await fireEvent.press(screen.getByTestId('save-view-save'));
    expect(savedDefinition().groupBy).toBe('priority');
  });
});

describe.each(SCHEMES)('Saved views and smart lists (%s)', (scheme) => {
  it('a saved view with a grouping shows its headers', async () => {
    repos().tasks.create({ title: 'Big one', priority: 4 });
    const definition = filterDefinitionSchema.parse({ where: {}, groupBy: 'priority' });
    mockParams = { id: repos().savedFilters.create({ name: 'All', definition }).value.id };
    await show(<SavedViewScreen />, scheme);
    expect(screen.getByText('Urgent')).toBeTruthy();
    expect(screen.getByText('Big one')).toBeTruthy();
  });

  it('tasks in a saved view can be selected and completed together', async () => {
    const t = repos().tasks.create({ title: 'Big one', priority: 4 }).value;
    const definition = filterDefinitionSchema.parse({ where: {} });
    mockParams = { id: repos().savedFilters.create({ name: 'All', definition }).value.id };
    await show(<SavedViewScreen />, scheme);
    await fireEvent(screen.getByTestId(`task-${t.id}`), 'longPress');
    await fireEvent.press(screen.getByTestId('bulk-complete'));
    expect(screen.queryByText('Big one')).toBeNull();
    expect(screen.queryByTestId('bulk-bar')).toBeNull();
  });

  it('a smart list shows its tasks', async () => {
    repos().tasks.create({ title: 'Late', due_date: '2026-11-30' });
    repos().tasks.create({ title: 'Fine', due_date: '2026-12-20' });
    mockParams = { id: 'overdue' };
    await show(<SavedViewScreen />, scheme);
    expect(screen.getAllByText('Overdue').length).toBeGreaterThan(0);
    expect(screen.getByText('Late')).toBeTruthy();
    expect(screen.queryByText('Fine')).toBeNull();
  });

  it('a saved view shows its tasks, can be renamed and deleted with Undo', async () => {
    repos().tasks.create({ title: 'Big one', priority: 4 });
    repos().tasks.create({ title: 'Small one', priority: 1 });
    const def: FilterDefinition = filterDefinitionSchema.parse({ where: { priorities: [4] } });
    const view = repos().savedFilters.create({ name: 'Big', definition: def }).value;
    mockParams = { id: view.id };
    await show(<SavedViewScreen />, scheme);
    expect(screen.getByText('Big one')).toBeTruthy();
    expect(screen.queryByText('Small one')).toBeNull();
    await act(async () => {
      fireEvent(screen.getByTestId('view-menu'), 'pressAction', {
        nativeEvent: { event: 'rename' },
      });
    });
    await fireEvent.changeText(screen.getByTestId('save-view-name'), 'Huge');
    await fireEvent.press(screen.getByTestId('save-view-save'));
    expect(repos().savedFilters.get(view.id)!.name).toBe('Huge');
    await act(async () => {
      fireEvent(screen.getByTestId('view-menu'), 'pressAction', {
        nativeEvent: { event: 'delete' },
      });
    });
    await fireEvent.press(screen.getByText('Delete view'));
    expect(repos().savedFilters.get(view.id)).toBeUndefined();
    expect(mockBack).toHaveBeenCalled();
    await fireEvent.press(screen.getByText('Undo'));
    expect(repos().savedFilters.get(view.id)).toBeTruthy();
  });

  it('a view that no longer exists says so; one that cannot be read says so too', async () => {
    mockParams = { id: '00000000-0000-4000-8000-00000000dead' };
    const gone = await show(<SavedViewScreen />, scheme);
    expect(screen.getByText('This view no longer exists.')).toBeTruthy();
    await gone.unmount();
    h.testDb.raw
      .prepare(
        `insert into saved_filters (id, user_id, name, icon, definition, position, created_at, updated_at, server_updated_at) values ('00000000-0000-4000-8000-000000000bad','u','Odd','filter','{"where":{"status":"nope"}}','a','2026-12-01T10:00:00.000Z','2026-12-01T10:00:00.000Z','2026-12-01T10:00:00.000Z')`,
      )
      .run();
    mockParams = { id: '00000000-0000-4000-8000-000000000bad' };
    await show(<SavedViewScreen />, scheme);
    expect(screen.getByText('This view cannot be read.')).toBeTruthy();
  });
});

import { fireEvent, screen } from '@testing-library/react-native';
import { filterDefinitionSchema } from '@cadence/shared';
import { QuickAddProvider } from '@/features/quick-add/QuickAddProvider';
import { SCHEMES } from '@/test/renderThemed';
import { createDataHarness, renderWithData, type DataHarness } from '@/test/renderWithData';
import { ProjectFormScreen } from '../projects/ProjectFormScreen';
import { BrowseScreen } from './BrowseScreen';
import { useWorkspaceFilterStore } from './workspaceFilter';

const mockPush = jest.fn();
const mockBack = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: mockBack }),
}));

let h: DataHarness;
beforeEach(async () => {
  h = await createDataHarness();
  mockPush.mockClear();
  mockBack.mockClear();
  useWorkspaceFilterStore.getState().select(null);
});
afterEach(() => h.testDb.close());
const repos = () => h.data.repos;
const show = (ui: React.ReactElement, scheme: 'light' | 'dark' = 'light') =>
  renderWithData(<QuickAddProvider>{ui}</QuickAddProvider>, h, scheme);

describe.each(SCHEMES)('Browse (%s)', (scheme) => {
  it('lists the built-in lists and the smart lists, and opens one', async () => {
    await show(<BrowseScreen />, scheme);
    for (const id of ['inbox', 'today', 'upcoming', 'all', 'completed'])
      expect(screen.getByTestId(`browse-${id}`)).toBeTruthy();
    for (const id of ['overdue', 'high-priority', 'no-date', 'recently-completed'])
      expect(screen.getByTestId(`browse-smart-${id}`)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('browse-smart-high-priority'));
    expect(mockPush).toHaveBeenCalledWith('/view/high-priority');
  });

  it('shows the empty projects prompt, and the search and organise links work', async () => {
    await show(<BrowseScreen />, scheme);
    expect(screen.getByTestId('browse-no-projects')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('browse-create-project'));
    expect(mockPush).toHaveBeenCalledWith('/project/new');
    await fireEvent.press(screen.getByTestId('browse-search'));
    expect(mockPush).toHaveBeenCalledWith('/search');
    await fireEvent.press(screen.getByTestId('browse-organize'));
    expect(mockPush).toHaveBeenCalledWith('/organize');
  });

  it('shows saved views, and opens one', async () => {
    const view = repos().savedFilters.create({
      name: 'Big ones',
      definition: filterDefinitionSchema.parse({ where: { priorities: [4] } }),
    }).value;
    await show(<BrowseScreen />, scheme);
    await fireEvent.press(screen.getByTestId(`saved-view-${view.id}`));
    expect(mockPush).toHaveBeenCalledWith(`/view/${view.id}`);
  });

  it('the workspace chips limit the projects shown', async () => {
    const home = repos().workspaces.create({ name: 'Home' }).value;
    const work = repos().workspaces.create({ name: 'Work' }).value;
    const garden = repos().projects.create({ workspace_id: home.id, name: 'Garden' }).value;
    const report = repos().projects.create({ workspace_id: work.id, name: 'Report' }).value;
    await show(<BrowseScreen />, scheme);
    expect(screen.getByTestId(`project-${garden.id}`)).toBeTruthy();
    expect(screen.getByTestId(`project-${report.id}`)).toBeTruthy();
    await fireEvent.press(screen.getByTestId(`ws-${work.id}`));
    expect(screen.queryByTestId(`project-${garden.id}`)).toBeNull();
    expect(screen.getByTestId(`project-${report.id}`)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('ws-all'));
    expect(screen.getByTestId(`project-${garden.id}`)).toBeTruthy();
  });
});

describe.each(SCHEMES)('Project form (%s)', (scheme) => {
  it('creates a project with a name, colour and icon, in the first workspace', async () => {
    const ws = repos().workspaces.create({ name: 'Home' }).value;
    await show(<ProjectFormScreen />, scheme);
    expect(screen.getByTestId('project-save').props.accessibilityState.disabled).toBe(true);
    await fireEvent.changeText(screen.getByTestId('project-name'), '  Garden  ');
    await fireEvent.press(screen.getByTestId('project-save'));
    const [p] = h.testDb.raw.prepare('select * from projects').all() as Record<string, unknown>[];
    expect(p).toMatchObject({ name: 'Garden', workspace_id: ws.id, default_view: 'list' });
    expect(mockBack).toHaveBeenCalled();
  });

  it('edits a project and offers Archive and Delete only when editing', async () => {
    const ws = repos().workspaces.create({ name: 'Home' }).value;
    const project = repos().projects.create({ workspace_id: ws.id, name: 'Old' }).value;
    const first = await show(<ProjectFormScreen />, scheme);
    expect(screen.queryByTestId('project-delete')).toBeNull();
    await first.unmount();
    await show(<ProjectFormScreen project={project} />, scheme);
    await fireEvent.changeText(screen.getByTestId('project-name'), 'New name');
    await fireEvent.press(screen.getByTestId('project-save'));
    expect(repos().projects.get(project.id)!.name).toBe('New name');
    expect(screen.getByTestId('project-archive')).toBeTruthy();
    expect(screen.getByTestId('project-delete')).toBeTruthy();
  });

  it('deleting asks what happens to the tasks: moving them to the Inbox keeps them', async () => {
    const ws = repos().workspaces.create({ name: 'Home' }).value;
    const project = repos().projects.create({ workspace_id: ws.id, name: 'Old' }).value;
    const t = repos().tasks.create({ title: 'Keep me', project_id: project.id }).value;
    await show(<ProjectFormScreen project={project} />, scheme);
    await fireEvent.press(screen.getByTestId('project-delete'));
    await fireEvent.press(screen.getByTestId('dialog-secondary'));
    expect(repos().projects.get(project.id)).toBeUndefined();
    expect(repos().tasks.get(t.id)).toMatchObject({ project_id: null });
    expect(mockBack).toHaveBeenCalled();
  });

  it('deleting from a form opened on the project screen tells the route to close that screen too', async () => {
    const ws = repos().workspaces.create({ name: 'Home' }).value;
    const project = repos().projects.create({ workspace_id: ws.id, name: 'Old' }).value;
    const onDeleted = jest.fn();
    await show(<ProjectFormScreen project={project} onDeleted={onDeleted} />, scheme);
    await fireEvent.press(screen.getByTestId('project-delete'));
    await fireEvent.press(screen.getByText('Delete tasks too'));
    expect(onDeleted).toHaveBeenCalledTimes(1);
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('asks before discarding unsaved changes', async () => {
    const ws = repos().workspaces.create({ name: 'Home' }).value;
    repos().projects.create({ workspace_id: ws.id, name: 'Old' });
    await show(<ProjectFormScreen />, scheme);
    await fireEvent.changeText(screen.getByTestId('project-name'), 'Half done');
    await fireEvent.press(screen.getByTestId('project-cancel'));
    expect(mockBack).not.toHaveBeenCalled();
    expect(screen.getByText('Discard')).toBeTruthy();
  });
});

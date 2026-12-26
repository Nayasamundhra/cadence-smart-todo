import { act, fireEvent, screen } from '@testing-library/react-native';
import { SCHEMES } from '@/test/renderThemed';
import { createDataHarness, renderWithData, type DataHarness } from '@/test/renderWithData';
import { OrganizeScreen } from './OrganizeScreen';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: jest.fn() }),
}));

let h: DataHarness;
beforeEach(async () => {
  h = await createDataHarness();
  mockPush.mockClear();
});
afterEach(() => h.testDb.close());
const repos = () => h.data.repos;
const menu = (id: string, event: string) =>
  act(async () => {
    fireEvent(screen.getByTestId(`organize-menu-${id}`), 'pressAction', {
      nativeEvent: { event },
    });
  });

describe.each(SCHEMES)('Categories & tags (%s)', (scheme) => {
  it('shows empty states for both segments', async () => {
    await renderWithData(<OrganizeScreen />, h, scheme);
    expect(screen.getByText('No categories yet.')).toBeTruthy();
    await fireEvent.press(screen.getByText('Tags'));
    expect(screen.getByText('No tags yet.')).toBeTruthy();
  });

  it('adds a category with a colour, and refuses a duplicate name', async () => {
    await renderWithData(<OrganizeScreen />, h, scheme);
    await fireEvent.press(screen.getByTestId('organize-add'));
    await fireEvent.changeText(screen.getByTestId('organize-name'), 'Health');
    await fireEvent.press(screen.getByTestId('organize-save'));
    expect(screen.getByText('Health')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('organize-add'));
    await fireEvent.changeText(screen.getByTestId('organize-name'), 'health');
    await fireEvent.press(screen.getByTestId('organize-save'));
    expect(screen.getByText(/already exists/)).toBeTruthy();
  });

  it('renames a tag and lists tags alphabetically', async () => {
    const z = repos().tags.create({ name: 'zeta' }).value;
    repos().tags.create({ name: 'alpha' });
    await renderWithData(<OrganizeScreen />, h, scheme);
    await fireEvent.press(screen.getByText('Tags'));
    const labels = screen.getAllByLabelText(/Edit$/).map((n) => n.props.accessibilityLabel);
    expect(labels[0]).toMatch(/^alpha/);
    await fireEvent.press(screen.getByTestId(`organize-edit-${z.id}`));
    await fireEvent.changeText(screen.getByTestId('organize-name'), 'omega');
    await fireEvent.press(screen.getByTestId('organize-save'));
    expect(repos().tags.get(z.id)!.name).toBe('omega');
  });

  it('reorders categories with Move down', async () => {
    const a = repos().categories.create({ name: 'A' }).value;
    const b = repos().categories.create({ name: 'B' }).value;
    await renderWithData(<OrganizeScreen />, h, scheme);
    await menu(a.id, 'down');
    const order = (
      h.testDb.raw.prepare('select id from categories order by position, id').all() as {
        id: string;
      }[]
    ).map((r) => r.id);
    expect(order).toEqual([b.id, a.id]);
  });

  it('deleting says how many tasks are affected, the tasks stay, and Undo restores the category', async () => {
    const c = repos().categories.create({ name: 'Money' }).value;
    const t = repos().tasks.create({ title: 'Pay rent', category_id: c.id }).value;
    await renderWithData(<OrganizeScreen />, h, scheme);
    await menu(c.id, 'delete');
    expect(screen.getByText('1 task loses this category. The task stays.')).toBeTruthy();
    await fireEvent.press(screen.getByText('Delete'));
    expect(repos().categories.get(c.id)).toBeUndefined();
    expect(repos().tasks.get(t.id)!.category_id).toBeNull();
    await fireEvent.press(screen.getByText('Undo'));
    expect(repos().categories.get(c.id)).toBeTruthy();
    expect(repos().tasks.get(t.id)!.category_id).toBe(c.id);
  });

  it('swiping a row offers Delete, which asks first', async () => {
    const c = repos().categories.create({ name: 'Money' }).value;
    await renderWithData(<OrganizeScreen />, h, scheme);
    const close = jest.fn();
    const actions = screen
      .getByTestId(`organize-swipe-${c.id}`)
      .props.renderRightActions(null, null, { close });
    await act(async () => actions.props.onPress());
    expect(close).toHaveBeenCalled();
    expect(repos().categories.get(c.id)).toBeTruthy();
    await fireEvent.press(screen.getByText('Delete'));
    expect(repos().categories.get(c.id)).toBeUndefined();
  });

  it('a tag count leaves out deleted tasks', async () => {
    const tag = repos().tags.create({ name: 'errand' }).value;
    for (const title of ['One', 'Two']) {
      const t = repos().tasks.create({ title }).value;
      repos().tags.attach(t.id, tag.id);
      if (title === 'Two') repos().tasks.remove(t.id);
    }
    await renderWithData(<OrganizeScreen />, h, scheme);
    await fireEvent.press(screen.getByText('Tags'));
    expect(screen.getByLabelText('errand, 1 task. Edit')).toBeTruthy();
  });

  it('the count opens a search filtered by the tag', async () => {
    const tag = repos().tags.create({ name: 'errand' }).value;
    const t = repos().tasks.create({ title: 'Post letter' }).value;
    repos().tags.attach(t.id, tag.id);
    await renderWithData(<OrganizeScreen />, h, scheme);
    await fireEvent.press(screen.getByText('Tags'));
    await fireEvent.press(screen.getByTestId(`organize-count-${tag.id}`));
    expect(mockPush).toHaveBeenCalledWith(`/search?tag=${tag.id}`);
  });
});

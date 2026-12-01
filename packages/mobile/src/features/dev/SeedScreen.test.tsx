import { fireEvent, screen } from '@testing-library/react-native';
import { createDataHarness, renderWithData, type DataHarness } from '@/test/renderWithData';
import { SeedScreen } from './SeedScreen';

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn() }) }));
jest.setTimeout(60_000);

let h: DataHarness;
beforeEach(async () => {
  h = await createDataHarness();
});
afterEach(() => h.testDb.close());

const count = () =>
  (
    h.testDb.raw.prepare('select count(*) as n from tasks where parent_task_id is null').get() as {
      n: number;
    }
  ).n;

describe('SeedScreen', () => {
  it('seeds 5,000 tasks and clears them again', async () => {
    await renderWithData(<SeedScreen />, h);
    await fireEvent.press(screen.getByTestId('seed-run'));
    expect(count()).toBe(5000);
    expect(screen.getByTestId('seed-message').props.children).toMatch(
      /^Added 5000 tasks, \d+ subtasks and 10 projects in \d+ ms\.$/,
    );
    await fireEvent.press(screen.getByTestId('seed-clear'));
    expect(count()).toBe(0);
    expect(screen.getByTestId('seed-message').props.children).toBe('Seed data cleared.');
  });
});

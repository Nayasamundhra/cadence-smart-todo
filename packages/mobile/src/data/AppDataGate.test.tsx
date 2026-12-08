import { Pressable, Text } from 'react-native';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { SnackbarProvider } from '@/components/ui';
import { DEV_USER_ID } from '@/data/repositories';
import { FakeServer, FakeTransport } from '@/test/fakeServer';
import { renderThemed } from '@/test/renderThemed';
import { AppDataGate } from './AppDataGate';
import { useRepos } from './DataProvider';
import { useSyncEngine } from './SyncContext';
import type { SyncTransport } from './sync/types';

jest.setTimeout(60_000);

function AddTask() {
  const repos = useRepos();
  return (
    <Pressable testID="add" onPress={() => repos.tasks.create({ title: 'From the gate test' })}>
      <Text testID="ready">ready</Text>
    </Pressable>
  );
}

function Engine({ onEngine }: { onEngine: (e: ReturnType<typeof useSyncEngine>) => void }) {
  onEngine(useSyncEngine());
  return null;
}

const show = (
  props: Partial<React.ComponentProps<typeof AppDataGate>> & { transport: SyncTransport },
) =>
  renderThemed(
    <SnackbarProvider>
      <AppDataGate
        userId={DEV_USER_ID}
        createTransport={() => props.transport}
        startTriggers={props.startTriggers}
      >
        <AddTask />
        <Engine onEngine={() => {}} />
      </AppDataGate>
    </SnackbarProvider>,
  );

describe('AppDataGate', () => {
  it('on a first start waits for the first pull behind "Getting your tasks…", then opens', async () => {
    const server = new FakeServer();
    const inner = new FakeTransport(server);
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const transport: SyncTransport = {
      push: (m) => inner.push(m),
      pull: async (r) => {
        await gate;
        return inner.pull(r);
      },
    };
    await show({ transport });
    expect(await screen.findByTestId('initial-sync')).toBeTruthy();
    expect(screen.queryByTestId('ready')).toBeNull();
    await act(async () => release());
    expect(await screen.findByTestId('ready')).toBeTruthy();
    expect(screen.queryByTestId('initial-sync')).toBeNull();
  });

  it('offers to carry on when the first pull cannot be made', async () => {
    const transport: SyncTransport = {
      push: async () => ({ results: [] }),
      pull: () => new Promise(() => {}),
    };
    await show({ transport });
    await screen.findByTestId('initial-sync');
    await fireEvent.press(
      await screen.findByTestId('initial-sync-continue', undefined, { timeout: 20_000 }),
    );
    expect(await screen.findByTestId('ready')).toBeTruthy();
  });

  it('a local change is pushed by the engine without anyone asking', async () => {
    const server = new FakeServer();
    const transport = new FakeTransport(server);
    await show({ transport });
    await fireEvent.press(await screen.findByTestId('add'));
    await waitFor(() => expect(transport.pushes.flat().length).toBeGreaterThan(0), {
      timeout: 5_000,
    });
    expect(transport.pushes.flat().some((m) => m.table === 'tasks' && m.op === 'insert')).toBe(
      true,
    );
  });

  it('starts the triggers for this user and stops them on unmount', async () => {
    const stop = jest.fn();
    const start = jest.fn(() => stop);
    const view = await show({
      transport: new FakeTransport(new FakeServer()),
      startTriggers: start,
    });
    await screen.findByTestId('ready');
    expect(start).toHaveBeenCalledWith(expect.anything(), DEV_USER_ID);
    await view.unmount();
    expect(stop).toHaveBeenCalled();
  });
});

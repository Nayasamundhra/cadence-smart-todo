import { act, renderHook } from '@testing-library/react-native';
import type { BoardGeometry } from './boardDrag';
import { useBoardDrag, type BoardDropEvent } from './useBoardDrag';

// The library's Jest mock needs the native worklets runtime, which this hook test does not use: a plain box
// with the two members the hook touches is enough.
jest.mock('react-native-reanimated', () => {
  const { useRef } = jest.requireActual('react') as { useRef: <V>(initial: V) => { current: V } };
  return {
    useSharedValue: <T,>(initial: T) =>
      useRef({
        value: initial,
        set(next: T) {
          this.value = next;
        },
      }).current,
  };
});

const card = (id: string, i: number) => ({ id, y: i * 88, height: 80 });
const geometry: BoardGeometry = {
  pitch: 312,
  columnWidth: 300,
  leftPad: 20,
  headerHeight: 48,
  scrollX: 0,
  columns: [
    { id: null, cards: [card('a', 0), card('b', 1), card('c', 2)], scrollY: 0 },
    { id: 's1', cards: [card('d', 0)], scrollY: 0 },
    { id: 's2', cards: [], scrollY: 0 },
  ],
};

async function setup(geo: BoardGeometry | null = geometry) {
  const drops: BoardDropEvent[] = [];
  const hook = await renderHook(() =>
    useBoardDrag({ getGeometry: () => geo, onDrop: (e) => drops.push(e) }),
  );
  return { drops, hook };
}

describe('useBoardDrag', () => {
  it('picks up the card under the finger and does nothing over empty space', async () => {
    const { hook } = await setup();
    await act(async () => void hook.result.current.begin(100, 20));
    expect(hook.result.current.drag).toBeNull();
    let started = false;
    await act(async () => {
      started = hook.result.current.begin(100, 150);
    });
    expect(started).toBe(true);
    expect(hook.result.current.drag).toMatchObject({ taskId: 'b', fromColumn: 0, fromIndex: 1 });
    expect(hook.result.current.floatingX.value).toBe(20);
    expect(hook.result.current.floatingY.value).toBe(136);
  });

  it('drops into another column between its neighbours', async () => {
    const { hook, drops } = await setup();
    await act(async () => void hook.result.current.begin(100, 150)); // card b
    await act(async () => hook.result.current.move(400, 60)); // over card d's top half
    expect(hook.result.current.target).toEqual({ columnIndex: 1, index: 0 });
    expect(hook.result.current.floatingX.value).toBe(400 - 80); // follows the finger, keeping the grab point
    await act(async () => hook.result.current.end());
    expect(drops).toEqual([{ taskId: 'b', sectionId: 's1', afterId: null, beforeId: 'd' }]);
    expect(hook.result.current.drag).toBeNull();
    expect(hook.result.current.target).toBeNull();
  });

  it('drops into an empty column, and below the last card of a column', async () => {
    const { hook, drops } = await setup();
    await act(async () => void hook.result.current.begin(100, 90)); // card a
    await act(async () => hook.result.current.move(650, 300));
    await act(async () => hook.result.current.end());
    await act(async () => void hook.result.current.begin(100, 150)); // card b
    await act(async () => hook.result.current.move(100, 900));
    await act(async () => hook.result.current.end());
    expect(drops).toEqual([
      { taskId: 'a', sectionId: 's2', afterId: null, beforeId: null },
      { taskId: 'b', sectionId: null, afterId: 'c', beforeId: null },
    ]);
  });

  it('reorders within a column (the dragged card is not its own neighbour)', async () => {
    const { hook, drops } = await setup();
    await act(async () => void hook.result.current.begin(100, 90)); // a
    await act(async () => hook.result.current.move(100, 230)); // below b's middle, above c's
    await act(async () => hook.result.current.end());
    expect(drops).toEqual([{ taskId: 'a', sectionId: null, afterId: 'b', beforeId: 'c' }]);
  });

  it('a drop where the card started changes nothing', async () => {
    const { hook, drops } = await setup();
    await act(async () => void hook.result.current.begin(100, 150));
    await act(async () => hook.result.current.move(104, 152));
    await act(async () => hook.result.current.end());
    expect(drops).toEqual([]);
  });

  it('cancel puts everything back without a drop', async () => {
    const { hook, drops } = await setup();
    await act(async () => void hook.result.current.begin(100, 150));
    await act(async () => hook.result.current.move(650, 300));
    await act(async () => hook.result.current.cancel());
    await act(async () => hook.result.current.end());
    expect(drops).toEqual([]);
    expect(hook.result.current.drag).toBeNull();
  });

  it('ignores moves and an end with no drag in progress, and a board with no geometry', async () => {
    const { hook, drops } = await setup(null);
    await act(async () => hook.result.current.move(10, 10));
    await act(async () => hook.result.current.end());
    let started = true;
    await act(async () => {
      started = hook.result.current.begin(100, 150);
    });
    expect(started).toBe(false);
    expect(drops).toEqual([]);
  });
});

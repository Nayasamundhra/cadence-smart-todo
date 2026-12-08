import { startSyncTriggers, type SyncSources, type TriggerTarget } from './triggers';

function setup(active = true) {
  const handlers = {
    app: undefined as ((a: boolean) => void) | undefined,
    net: undefined as ((o: boolean) => void) | undefined,
    rt: undefined as (() => void) | undefined,
  };
  const unsub = { app: jest.fn(), net: jest.fn(), rt: jest.fn() };
  const sources: SyncSources = {
    appState: {
      isActive: () => active,
      subscribe: (l) => {
        handlers.app = l;
        return unsub.app;
      },
    },
    connectivity: {
      subscribe: (l) => {
        handlers.net = l;
        return unsub.net;
      },
    },
    realtime: {
      subscribe: (l) => {
        handlers.rt = l;
        return unsub.rt;
      },
    },
  };
  const engine: TriggerTarget & { reasons: string[]; fg: boolean[] } = {
    reasons: [],
    fg: [],
    setForeground(f) {
      this.fg.push(f);
    },
    requestSync(r) {
      this.reasons.push(r);
      return Promise.resolve();
    },
  };
  const stop = startSyncTriggers(engine, sources);
  return { engine, handlers, unsub, stop };
}

describe('sync triggers', () => {
  it('sets the foreground state at start, and syncs when the app comes back', () => {
    const { engine, handlers } = setup(false);
    expect(engine.fg).toEqual([false]);
    handlers.app!(true);
    expect(engine.fg).toEqual([false, true]);
    expect(engine.reasons).toEqual(['foreground']);
    handlers.app!(false);
    expect(engine.fg.at(-1)).toBe(false);
    expect(engine.reasons).toEqual(['foreground']);
  });

  it('syncs when the connection returns, not on the first report or while it stays up', () => {
    const { engine, handlers } = setup();
    handlers.net!(true);
    handlers.net!(true);
    expect(engine.reasons).toEqual([]);
    handlers.net!(false);
    expect(engine.reasons).toEqual([]);
    handlers.net!(true);
    expect(engine.reasons).toEqual(['connectivity']);
  });

  it('a first report of "offline" then "online" counts as regained', () => {
    const { engine, handlers } = setup();
    handlers.net!(false);
    handlers.net!(true);
    expect(engine.reasons).toEqual(['connectivity']);
  });

  it('syncs on the Realtime signal', () => {
    const { engine, handlers } = setup();
    handlers.rt!();
    expect(engine.reasons).toEqual(['realtime']);
  });

  it('stopping unsubscribes everything and ends the foreground timer', () => {
    const { engine, unsub, stop } = setup();
    stop();
    expect(unsub.app).toHaveBeenCalled();
    expect(unsub.net).toHaveBeenCalled();
    expect(unsub.rt).toHaveBeenCalled();
    expect(engine.fg.at(-1)).toBe(false);
  });
});

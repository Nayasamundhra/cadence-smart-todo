import { randomUUID } from 'node:crypto';
import type { SyncedTable } from '@cadence/shared';
import type { SyncEngineOptions } from '@/data/sync';
import { createWorld, type Device } from './syncHarness';

type Row = Record<string, unknown>;

/** What the scenarios need to see of the server, whether it is the fake or a real local Supabase. */
export interface ServerView {
  /** Rows in the table for the test user, tombstones included. */
  count(table: SyncedTable): Promise<number>;
  get(table: SyncedTable, id: string): Promise<Row | undefined>;
  /** Rows that are not tombstoned. */
  live(table: SyncedTable): Promise<Row[]>;
  /** A task row as another client's committed write; `stampMsAgo` backdates its `server_updated_at`. */
  seedTask(row: Row, options?: { stampMsAgo?: number }): Promise<void>;
  /** Remove tombstones for good, as the 90-day purge job does. */
  purgeTombstones(): Promise<void>;
}

export interface SyncWorld {
  readonly kind: 'fake' | 'real';
  server: ServerView;
  device(name: string, options?: { engine?: Partial<SyncEngineOptions> }): Promise<Device>;
  /** Make sure the next write reaches the server after everything written so far. */
  later(): Promise<void>;
  /** Set the clock of every device (repositories and engine timers). The server's clock is not touched. */
  setDeviceClocks(iso: string): void;
  /** A fresh uuid for rows the scenario seeds on the server. */
  newId(): string;
  closeAll(): Promise<void>;
}

/** The fake-server world used in CI. */
export function createFakeSyncWorld(): SyncWorld {
  const world = createWorld();
  const server = world.server;
  const devices: Device[] = [];
  let counter = 0;

  return {
    kind: 'fake',
    server: {
      count: async (t) => server.table(t).size,
      get: async (t, id) => server.get(t, id),
      live: async (t) => server.live(t),
      seedTask: async (row, options) => {
        server.seed(
          'tasks',
          row,
          options?.stampMsAgo === undefined
            ? undefined
            : new Date(server.now() - options.stampMsAgo).toISOString(),
        );
      },
      purgeTombstones: async () => {
        server.purgeTombstones();
      },
    },
    async device(name, options) {
      const d = await world.device(name, options);
      devices.push(d);
      return d;
    },
    later: () => world.advance(5_000),
    setDeviceClocks(iso) {
      for (const d of devices) d.setNow(iso);
    },
    newId: () => `10000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`,
    closeAll: async () => world.closeAll(),
  };
}

export const randomId = (): string => randomUUID();

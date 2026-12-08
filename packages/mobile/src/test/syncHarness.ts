import { ChangeBus } from '@/data/changeBus';
import { SyncEngine, type SyncEngineOptions } from '@/data/sync';
import type { SyncReport, Timers } from '@/data/sync/types';
import { createEnv, T0, type Env } from './repoEnv';
import { FakeServer, FakeTransport, type FaultyTransport } from './fakeServer';

/** Timers the test moves by hand, so debounce, backoff and the 5-minute interval are deterministic. */
export class ManualTimers implements Timers {
  private t: number;
  private nextId = 1;
  private readonly pending = new Map<number, { at: number; fn: () => void }>();

  constructor(start: number) {
    this.t = start;
  }

  now(): number {
    return this.t;
  }

  setTimeout(fn: () => void, ms: number): unknown {
    const id = this.nextId++;
    this.pending.set(id, { at: this.t + ms, fn });
    return id;
  }

  clearTimeout(handle: unknown): void {
    this.pending.delete(handle as number);
  }

  get pendingCount(): number {
    return this.pending.size;
  }

  /** Move the clock forward, running every timer that comes due (and any it schedules). */
  async advance(ms: number): Promise<void> {
    const target = this.t + ms;
    for (;;) {
      const due = [...this.pending.entries()]
        .filter(([, p]) => p.at <= target)
        .sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      this.pending.delete(due[0]);
      this.t = Math.max(this.t, due[1].at);
      due[1].fn();
      await flush();
    }
    this.t = target;
  }

  set(ms: number): void {
    this.t = ms;
  }
}

/** Let queued promise callbacks run. */
export const flush = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
  await new Promise<void>((r) => setImmediate(r));
};

export interface Device {
  name: string;
  env: Env;
  transport: FaultyTransport;
  timers: ManualTimers;
  engine: SyncEngine;
  bus: ChangeBus;
  rejected: number[];
  reports: SyncReport[];
  /** Run one full sync cycle now. */
  sync(): Promise<void>;
  /** Build a new engine on the same database, as after the app was killed and restarted. */
  restart(options?: Partial<SyncEngineOptions>): SyncEngine;
  /** Set this device's clock (its repositories and its engine timers). */
  setNow(iso: string): void;
  close(): void;
}

/** A device: its own database, repositories, engine and manual timers, over `transport`. */
export async function buildDevice(options: {
  name: string;
  transport: FaultyTransport;
  now?: string;
  idPrefix: string;
  userId?: string;
  engine?: Partial<SyncEngineOptions>;
}): Promise<Device> {
  const now = options.now ?? T0;
  const env = await createEnv({
    now,
    idPrefix: options.idPrefix,
    ...(options.userId ? { userId: options.userId } : {}),
  });
  const timers = new ManualTimers(Date.parse(now));
  const bus = new ChangeBus();
  const rejected: number[] = [];
  const reports: SyncReport[] = [];

  const build = (extra: Partial<SyncEngineOptions> = {}) => {
    const created = new SyncEngine({
      db: env.ctx.db,
      transport: options.transport,
      bus,
      timers,
      random: () => 0.5,
      yieldToUi: async () => {},
      onRejected: (n) => rejected.push(n),
      report: (e) => reports.push(e),
      ...options.engine,
      ...extra,
    });
    created.start();
    return created;
  };

  let engine = build();
  const previous = env.ctx.onCommitted;
  env.ctx.onCommitted = (tables) => {
    previous?.(tables);
    engine.notifyLocalChange();
  };

  return {
    name: options.name,
    env,
    transport: options.transport,
    timers,
    bus,
    rejected,
    reports,
    get engine() {
      return engine;
    },
    sync: () => engine.requestSync('manual'),
    restart(extra) {
      engine.stop();
      engine = build(extra);
      return engine;
    },
    setNow(iso) {
      env.setNow(iso);
      timers.set(Date.parse(iso));
    },
    close() {
      engine.stop();
      env.close();
    },
  };
}

export interface World {
  server: FakeServer;
  device(name: string, options?: { engine?: Partial<SyncEngineOptions> }): Promise<Device>;
  /** Set the shared clock (server, every device and its timers). */
  setNow(iso: string): void;
  advance(ms: number): Promise<void>;
  closeAll(): void;
}

/** Devices sharing one in-process fake server and one clock. */
export function createWorld(now = T0): World {
  const server = new FakeServer(now);
  const devices: Device[] = [];

  return {
    server,

    async device(name, options = {}) {
      const device = await buildDevice({
        name,
        transport: new FakeTransport(server),
        now,
        idPrefix: `d${String(devices.length + 1).padStart(7, '0')}`,
        ...(options.engine ? { engine: options.engine } : {}),
      });
      devices.push(device);
      return device;
    },

    setNow(iso) {
      server.setNow(iso);
      for (const d of devices) d.setNow(iso);
    },

    async advance(ms) {
      server.setNow(new Date(server.now() + ms).toISOString());
      for (const d of devices) {
        d.env.setNow(new Date(d.env.ctx.now().getTime() + ms).toISOString());
        await d.timers.advance(ms);
      }
    },

    closeAll() {
      for (const d of devices) d.close();
    },
  };
}

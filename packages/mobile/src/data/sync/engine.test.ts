import { applyPage, purgeOldTombstones } from '@/data/sync/applyPull';
import { SyncTransportError } from '@/data/sync/types';
import { META, getMeta } from '@/data/sync/meta';
import { taskRow } from '@/test/fakeServer';
import { createWorld, type Device, type World } from '@/test/syncHarness';

let world: World;
beforeEach(() => {
  world = createWorld();
});
afterEach(() => world.closeAll());

const id = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe('triggers', () => {
  it('syncs one second after a local change, once for a burst of changes', async () => {
    const a = await world.device('A');
    a.env.repos.tasks.create({ title: 'One' });
    a.env.repos.tasks.create({ title: 'Two' });
    await a.timers.advance(999);
    expect(a.transport.pushes).toHaveLength(0);
    await a.timers.advance(2);
    expect(a.transport.pushes).toHaveLength(1);
    expect(a.transport.pushes[0]).toHaveLength(2);
    expect(world.server.table('tasks').size).toBe(2);
  });

  it('shows the pending count as soon as a change is made, before any sync', async () => {
    const a = await world.device('A');
    const seen: number[] = [];
    a.engine.subscribe((s) => seen.push(s.pending));
    a.env.repos.tasks.create({ title: 'One' });
    expect(a.engine.getStatus().pending).toBe(1);
    expect(seen).toContain(1);
  });

  it('syncs every 5 minutes while in the foreground, and not otherwise', async () => {
    const a = await world.device('A');
    await a.timers.advance(20 * 60_000);
    expect(a.transport.pulls).toHaveLength(0);

    a.engine.setForeground(true);
    await a.timers.advance(5 * 60_000 + 1);
    expect(a.transport.pulls).toHaveLength(1);
    await a.timers.advance(5 * 60_000);
    expect(a.transport.pulls).toHaveLength(2);

    a.engine.setForeground(false);
    await a.timers.advance(30 * 60_000);
    expect(a.transport.pulls).toHaveLength(2);
  });

  it('never runs two cycles at once, and a request during a cycle runs one more afterwards', async () => {
    const a = await world.device('A');
    let running = 0;
    let peak = 0;
    const pull = a.transport.pull.bind(a.transport);
    a.transport.pull = async (r) => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((res) => setTimeout(res, 5));
      running--;
      return pull(r);
    };
    const first = a.engine.requestSync('manual');
    const second = a.engine.requestSync('foreground');
    const third = a.engine.requestSync('realtime');
    await Promise.all([first, second, third]);
    expect(peak).toBe(1);
    expect(a.transport.pulls).toHaveLength(2); // the cycle, and one more for the requests made during it
  });

  it('does nothing before start() and after stop()', async () => {
    const a = await world.device('A');
    a.engine.stop();
    await a.engine.requestSync('manual');
    expect(a.transport.pulls).toHaveLength(0);
    a.engine.start();
    await a.engine.requestSync('manual');
    expect(a.transport.pulls).toHaveLength(1);
  });
});

describe('retry and failure handling', () => {
  it('retries with exponential backoff from 2 s up to a 5-minute cap, and resets after success', async () => {
    const a = await world.device('A');
    a.transport.online = false;
    await a.sync();
    expect(a.engine.getStatus().state).toBe('offline');
    const calls = () => a.transport.calls;
    expect(calls()).toBe(1);

    await a.timers.advance(1_999); // jitter is fixed at 1.0 in tests
    expect(calls()).toBe(1);
    await a.timers.advance(2);
    expect(calls()).toBe(2);
    await a.timers.advance(4_001);
    expect(calls()).toBe(3);
    await a.timers.advance(8_001);
    expect(calls()).toBe(4);

    // 16, 32, 64, 128, 256 s, then capped at 300 s
    await a.timers.advance((16 + 32 + 64 + 128) * 1000 + 10);
    expect(calls()).toBe(8);
    await a.timers.advance(255_000);
    expect(calls()).toBe(8);
    await a.timers.advance(2_000);
    expect(calls()).toBe(9);
    await a.timers.advance(298_000); // capped: 300 s, not 512
    expect(calls()).toBe(9);
    await a.timers.advance(2_000);
    expect(calls()).toBe(10);

    a.transport.online = true;
    await a.timers.advance(300_001);
    expect(a.engine.getStatus().state).toBe('idle');
    a.transport.online = false;
    await a.sync();
    const before = calls();
    await a.timers.advance(2_001); // back to 2 s
    expect(calls()).toBe(before + 1);
  });

  it('a manual sync cancels the waiting retry', async () => {
    const a = await world.device('A');
    a.transport.online = false;
    await a.sync();
    a.transport.online = true;
    await a.sync();
    const calls = a.transport.calls;
    await a.timers.advance(60_000);
    expect(a.transport.calls).toBe(calls);
  });

  it('stops for good on 426 until resume()', async () => {
    const a = await world.device('A');
    a.transport.failNextPull = new SyncTransportError('upgrade_required', 'old', 426);
    await a.sync();
    expect(a.engine.getStatus()).toMatchObject({
      state: 'error',
      error: { code: 'upgrade_required' },
    });
    await a.timers.advance(10 * 60_000);
    expect(a.transport.calls).toBe(1);
  });

  it('reports a server error and keeps retrying', async () => {
    const a = await world.device('A');
    a.transport.failNextPull = new SyncTransportError('server', 'boom', 500);
    await a.sync();
    expect(a.engine.getStatus()).toMatchObject({ state: 'error', error: { code: 'server' } });
    expect(a.reports).toContainEqual(expect.objectContaining({ kind: 'server_error' }));
    await a.timers.advance(2_001);
    expect(a.engine.getStatus().state).toBe('idle');
  });

  it('survives a reply that breaks the contract', async () => {
    const a = await world.device('A');
    a.transport.pull = async () => ({ nope: true }) as never;
    await a.sync();
    expect(a.engine.getStatus()).toMatchObject({ state: 'error', error: { code: 'server' } });
  });

  it('gives up on a server that says "more" but does not move its cursors', async () => {
    const a = await world.device('A');
    a.transport.pull = async () => ({
      changes: {},
      cursors: {},
      hasMore: true,
      serverTime: 't',
      missing: {},
    });
    await a.sync();
    expect(a.engine.getStatus()).toMatchObject({ state: 'error', error: { code: 'server' } });
  });
});

describe('quarantine (doc 08 8.3: the same mutation fails 10 times)', () => {
  async function withPoison(): Promise<{ a: Device; poisoned: string }> {
    const a = await world.device('A');
    a.env.repos.tasks.create({ title: 'fine 1' });
    const bad = a.env.repos.tasks.create({ title: 'poison' }).value;
    a.env.repos.tasks.create({ title: 'fine 2' });
    world.server.poison = (m) => m.rowId === bad.id;
    return { a, poisoned: bad.id };
  }

  it('narrows a failing batch to one mutation, quarantines it after 10 failures and lets the rest flow', async () => {
    const { a, poisoned } = await withPoison();
    await a.sync();
    for (let i = 0; i < 14 && a.engine.getStatus().quarantined === 0; i++) {
      await a.timers.advance(5 * 60_000);
    }
    await a.timers.advance(5 * 60_000);

    expect(a.engine.getStatus()).toMatchObject({ quarantined: 1, pending: 0, state: 'idle' });
    expect(world.server.table('tasks').size).toBe(2);
    expect(world.server.get('tasks', poisoned)).toBeUndefined();
    expect(a.reports).toContainEqual(
      expect.objectContaining({ kind: 'quarantined', table: 'tasks' }),
    );
    expect(a.engine.quarantinedChanges()).toHaveLength(1);
    expect(a.engine.quarantinedChanges()[0]).toMatchObject({ row_id: poisoned, failures: 10 });
  });

  it('Discard drops the quarantined change and removes its row locally (the server never had it)', async () => {
    const { a, poisoned } = await withPoison();
    for (let i = 0; i < 16; i++) await a.timers.advance(5 * 60_000).then(() => a.sync());
    expect(a.engine.getStatus().quarantined).toBe(1);

    await a.engine.discardQuarantined();
    expect(a.engine.getStatus()).toMatchObject({ quarantined: 0, pending: 0 });
    expect(a.env.row('tasks', poisoned)).toBeUndefined();
  });

  it('a transient failure is not blamed on a mutation', async () => {
    const a = await world.device('A');
    const t = a.env.repos.tasks.create({ title: 'ok' }).value;
    for (let i = 0; i < 12; i++) {
      a.transport.failNextPush = new SyncTransportError('offline', 'x');
      await a.sync();
      await a.timers.advance(5 * 60_000);
    }
    expect(a.engine.getStatus().quarantined).toBe(0);
    expect(world.server.get('tasks', t.id)).toBeDefined();
  });
});

describe('initial sync', () => {
  it('opens after the first page while the rest keeps arriving', async () => {
    for (let i = 1; i <= 250; i++) world.server.seed('tasks', taskRow(id(i), `Task ${i}`));
    const a = await world.device('A', { engine: { pullLimit: 100 } });
    await a.engine.runInitialSync();
    expect(a.env.rows('tasks').length).toBeGreaterThanOrEqual(100);
    await a.engine.requestSync('manual'); // waits for the in-flight cycle
    expect(a.env.rows('tasks')).toHaveLength(250);
    expect(a.engine.getStatus()).toMatchObject({ state: 'idle', initialSyncing: false });
    expect(a.transport.pulls.length).toBeGreaterThanOrEqual(3);
  });

  it('rejects when the first cycle fails, so the gate can show an error', async () => {
    const a = await world.device('A');
    a.transport.online = false;
    await expect(a.engine.runInitialSync()).rejects.toMatchObject({ kind: 'offline' });
  });
});

describe('applying a pulled page', () => {
  it('skips a row that fails validation, reports it, and still applies the rest', async () => {
    world.server.seed('tasks', taskRow(id(1), 'Good'));
    world.server.seed('tasks', { ...taskRow(id(2), 'Bad'), priority: 9 });
    const a = await world.device('A');
    await a.sync();
    expect(a.env.rows('tasks').map((r) => r.title)).toEqual(['Good']);
    expect(a.reports).toContainEqual({ kind: 'bad_row', table: 'tasks' });
    expect(a.engine.getStatus().state).toBe('idle');
  });

  it('stores instants as UTC with Z and times as HH:mm, whatever the server sent', async () => {
    world.server.seed('tasks', {
      ...taskRow(id(1), 'Timed'),
      due_date: '2026-12-04',
      due_time: '17:00:00',
      due_at: '2026-12-04T17:00:00.123456+00:00',
    });
    const a = await world.device('A');
    await a.sync();
    expect(a.env.row('tasks', id(1))).toMatchObject({
      due_time: '17:00',
      due_at: '2026-12-04T17:00:00.123Z',
      created_at: '2026-12-01T09:00:00.000Z',
    });
  });

  it('removes the local row of a non-task tombstone but keeps a tombstoned task for Recently deleted', async () => {
    const a = await world.device('A');
    const tag = a.env.repos.tags.create({ name: 'Home' }).value;
    const task = a.env.repos.tasks.create({ title: 'Doomed' }).value;
    await a.sync();
    const b = await world.device('B');
    await b.sync();
    expect(b.env.row('tags', tag.id)).toBeDefined();

    a.env.repos.tags.remove(tag.id);
    a.env.repos.tasks.remove(task.id);
    await a.sync();
    await b.sync();

    expect(b.env.row('tags', tag.id)).toBeUndefined();
    expect(b.env.row('tasks', task.id)).toMatchObject({ deleted_at: expect.any(String) });
  });

  it('a pending local delete wins: the row does not come back', async () => {
    const a = await world.device('A');
    const tag = a.env.repos.tags.create({ name: 'Home' }).value;
    await a.sync();

    a.env.repos.tags.remove(tag.id);
    a.transport.pushOffline = true;
    await a.sync(); // push fails, so this never reaches the pull
    a.transport.pushOffline = false;
    // Re-apply the server's (not yet tombstoned) copy by pulling while the delete is still queued.
    const page = world.server.pull({ cursors: {} });
    expect(page.changes.tags).toHaveLength(1);
    applyPage(a.env.ctx.db, page, {});
    expect(a.env.row('tags', tag.id)).toBeUndefined();
  });

  it('tells live queries which tables changed', async () => {
    world.server.seed('tasks', taskRow(id(1), 'New'));
    const a = await world.device('A');
    const seen: string[][] = [];
    a.bus.subscribe((t) => seen.push([...t]));
    await a.sync();
    expect(seen.flat()).toContain('tasks');
  });

  it('purges tombstoned tasks older than 30 days after a sync, but not ones with pending changes', async () => {
    const a = await world.device('A');
    const old = a.env.repos.tasks.create({ title: 'Old' }).value;
    const kept = a.env.repos.tasks.create({ title: 'Kept' }).value;
    await a.sync();
    a.env.repos.tasks.remove(old.id);
    await a.sync();
    a.transport.online = false;
    a.env.repos.tasks.remove(kept.id); // tombstoned locally, change still queued
    world.setNow('2027-01-15T10:00:00.000Z'); // 45 days on

    expect(purgeOldTombstones(a.env.ctx.db, new Date('2027-01-15T10:00:00.000Z'))).toBe(1);
    expect(a.env.row('tasks', old.id)).toBeUndefined();
    expect(a.env.row('tasks', kept.id)).toBeDefined();
  });

  it('runs the purge at the end of a successful cycle', async () => {
    const a = await world.device('A');
    const old = a.env.repos.tasks.create({ title: 'Old' }).value;
    await a.sync();
    a.env.repos.tasks.remove(old.id);
    await a.sync();
    expect(a.env.row('tasks', old.id)).toBeDefined(); // fresh tombstone stays for Recently deleted
    world.setNow('2027-01-15T10:00:00.000Z');
    await a.sync();
    expect(a.env.row('tasks', old.id)).toBeUndefined();
  });
});

describe('maintenance operations', () => {
  it('Clear local cache refuses while changes are pending, then wipes and repulls on request', async () => {
    const a = await world.device('A');
    const t = a.env.repos.tasks.create({ title: 'Kept on the server' }).value;
    await a.sync();
    a.env.repos.tasks.create({ title: 'Unsent' });
    a.transport.online = false;
    await a.sync();
    await expect(a.engine.clearLocalAndResync()).rejects.toThrow('not synced');

    a.transport.online = true;
    await a.engine.clearLocalAndResync({ discardPending: true });
    expect(a.env.rows('tasks').map((r) => r.id)).toEqual([t.id]);
    expect(getMeta(a.env.ctx.db, META.lastSyncAt)).toBeDefined();
  });

  it('keeps the interrupted-resync flag so the next start begins the resync again', async () => {
    const a = await world.device('A');
    a.env.raw.exec(`insert into _sync_meta (key, value) values ('resync_in_progress', '1')`);
    a.restart();
    await a.sync();
    expect(a.transport.pulls[0]!.cursors).toEqual({});
    expect(getMeta(a.env.ctx.db, META.resync)).toBeUndefined();
  });

  it('sends the device id with a pull when it has one', async () => {
    const a = await world.device('A', {
      engine: { deviceId: () => '30000000-0000-4000-8000-00000000000a' },
    });
    await a.sync();
    expect(a.transport.pulls[0]).toMatchObject({
      deviceId: '30000000-0000-4000-8000-00000000000a',
    });
  });
});

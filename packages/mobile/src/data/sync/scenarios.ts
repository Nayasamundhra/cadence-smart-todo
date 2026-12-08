/**
 * The 15 sync scenarios of docs/08 section 8.2, each a named test. `defineSyncScenarios` is run twice:
 * against the in-process fake server in CI (syncScenarios.test.ts) and against a real local Supabase in
 * the nightly suite (syncScenarios.real.test.ts), so a difference between the fake and the SQL functions
 * shows up as a failure. Scenario 15 needs the per-user database files and lives in
 * src/features/auth/signOut.test.ts; here only its engine part (flush) is checked.
 */
import { habitLogId, taskCompletionId } from '@cadence/shared';
import { write } from '@/data/repositories/recorder';
import { readRefetch } from '@/data/sync/meta';
import { taskRow } from '@/test/fakeServer';
import type { Device } from '@/test/syncHarness';
import type { SyncWorld } from '@/test/syncWorld';

export function defineSyncScenarios(label: string, makeWorld: () => Promise<SyncWorld>): void {
  let world: SyncWorld;
  beforeEach(async () => {
    world = await makeWorld();
  });
  afterEach(async () => {
    await world.closeAll();
  });

  const localTask = (d: Device, id: string) => d.env.row('tasks', id);
  const serverTask = (id: string) => world.server.get('tasks', id);
  const outboxLeft = (d: Device) => d.env.outbox().length;

  /** Create a task on `d` and get it onto the server and onto `others`. */
  async function sharedTask(
    d: Device,
    others: Device[],
    input: Parameters<Device['env']['repos']['tasks']['create']>[0] = { title: 'Shared task' },
  ) {
    const t = d.env.repos.tasks.create(input).value;
    await d.sync();
    for (const o of others) await o.sync();
    return t;
  }

  describe(`sync scenarios, ${label} (docs/08 8.2)`, () => {
    it('1. offline create, edit, complete, reconnect: one row on the server with the final state', async () => {
      const a = await world.device('A');
      a.transport.online = false;

      const t = a.env.repos.tasks.create({ title: 'Buy milk' }).value;
      a.env.repos.tasks.update(t.id, { title: 'Buy oat milk', priority: 2 });
      a.env.repos.tasks.complete(t.id);
      await a.sync();
      expect(a.engine.getStatus()).toMatchObject({ state: 'offline' });
      expect(a.engine.getStatus().pending).toBeGreaterThan(0);

      a.transport.online = true;
      await a.sync();

      expect(await world.server.count('tasks')).toBe(1);
      expect(await serverTask(t.id)).toMatchObject({
        title: 'Buy oat milk',
        priority: 2,
        completed_at: expect.any(String),
      });
      expect(outboxLeft(a)).toBe(0);
      expect(a.engine.getStatus()).toMatchObject({ state: 'idle', pending: 0 });
    });

    it('2. two devices edit different fields of one task offline: both edits survive', async () => {
      const a = await world.device('A');
      const b = await world.device('B');
      const t = await sharedTask(a, [b]);

      a.transport.online = false;
      b.transport.online = false;
      a.env.repos.tasks.update(t.id, { title: 'Title from A' });
      b.env.repos.tasks.update(t.id, { priority: 4 });
      a.transport.online = true;
      b.transport.online = true;
      await a.sync();
      await b.sync();
      await a.sync();

      for (const row of [await serverTask(t.id), localTask(a, t.id), localTask(b, t.id)]) {
        expect(row).toMatchObject({ title: 'Title from A', priority: 4 });
      }
    });

    it('3. two devices edit the same field: the later arrival wins on both', async () => {
      const a = await world.device('A');
      const b = await world.device('B');
      const t = await sharedTask(a, [b]);

      a.env.repos.tasks.update(t.id, { title: 'From A' });
      b.env.repos.tasks.update(t.id, { title: 'From B' });
      await a.sync(); // arrives first
      await world.later();
      await b.sync(); // arrives later and wins
      await a.sync();

      expect(await serverTask(t.id)).toMatchObject({ title: 'From B' });
      expect(localTask(a, t.id)).toMatchObject({ title: 'From B' });
      expect(localTask(b, t.id)).toMatchObject({ title: 'From B' });
    });

    it('4. device A deletes, device B edits offline: the task stays deleted on both', async () => {
      const a = await world.device('A');
      const b = await world.device('B');
      const t = await sharedTask(a, [b]);

      b.transport.online = false;
      a.env.repos.tasks.remove(t.id);
      b.env.repos.tasks.update(t.id, { title: 'Edited while deleted elsewhere' });
      await a.sync();
      b.transport.online = true;
      await b.sync();
      await a.sync();

      expect((await serverTask(t.id))?.deleted_at).not.toBeNull();
      expect((await serverTask(t.id))?.title).toBe('Shared task');
      expect(localTask(a, t.id)?.deleted_at).not.toBeNull();
      expect(localTask(b, t.id)?.deleted_at).not.toBeNull();
      expect(b.env.repos.tasks.get(t.id)).toBeUndefined();
    });

    it('5. both devices complete the same recurring occurrence offline: one advance, one completion row', async () => {
      const a = await world.device('A');
      const b = await world.device('B');
      const t = await sharedTask(a, [b], {
        title: 'Water plants',
        due_date: '2026-12-01',
        recurrence: { rrule: 'FREQ=WEEKLY;BYDAY=TU', mode: 'schedule' },
      });

      a.transport.online = false;
      b.transport.online = false;
      a.env.repos.tasks.complete(t.id);
      b.env.repos.tasks.complete(t.id);
      a.transport.online = true;
      b.transport.online = true;
      await a.sync();
      await b.sync();
      await a.sync();

      expect(await serverTask(t.id)).toMatchObject({ due_date: '2026-12-08', completed_at: null });
      expect(localTask(a, t.id)).toMatchObject({ due_date: '2026-12-08' });
      expect(localTask(b, t.id)).toMatchObject({ due_date: '2026-12-08' });
      const completions = await world.server.live('task_completions');
      expect(completions).toHaveLength(1);
      expect(completions[0]!.id).toBe(taskCompletionId(t.id, '2026-12-01'));
      expect(a.env.rows('task_completions')).toHaveLength(1);
      expect(b.env.rows('task_completions')).toHaveLength(1);
    });

    it('6. both devices log the same habit on the same day offline: one log row', async () => {
      const a = await world.device('A');
      const b = await world.device('B');
      const habitId = write(a.env.ctx, (r) =>
        r.insert('habits', {
          ...r.base(),
          name: 'Read',
          icon: 'circle-check',
          color: 'moss',
          schedule_type: 'daily',
          weekdays: null,
          times_per_week: null,
          interval_days: null,
          target_count: 1,
          unit: null,
          reminder_times: [],
          start_date: '2026-12-01',
          position: 'a0',
          paused_at: null,
          archived_at: null,
        }),
      ).value.id as string;
      await a.sync();
      await b.sync();

      const log = (d: Device, count: number) =>
        write(d.env.ctx, (r) =>
          r.insert('habit_logs', {
            ...r.base(habitLogId(habitId, '2026-12-01')),
            habit_id: habitId,
            log_date: '2026-12-01',
            count,
            note: null,
          }),
        );
      a.transport.online = false;
      b.transport.online = false;
      log(a, 1);
      log(b, 3);
      a.transport.online = true;
      b.transport.online = true;
      await a.sync();
      await world.later();
      await b.sync();
      await a.sync();

      expect(await world.server.live('habit_logs')).toHaveLength(1);
      expect(a.env.rows('habit_logs')).toHaveLength(1);
      expect(b.env.rows('habit_logs')).toHaveLength(1);
      expect(a.env.rows('habit_logs')[0]).toMatchObject({ count: 3 }); // last write wins on the single row
    });

    it('7. push succeeds but the response is lost; retry: no duplicates', async () => {
      const a = await world.device('A');
      const t = a.env.repos.tasks.create({ title: 'Once only' }).value;

      a.transport.loseNextPushResponse = true;
      await a.sync();
      expect(a.engine.getStatus().state).toBe('offline');
      expect(await world.server.count('tasks')).toBe(1); // it did arrive
      expect(outboxLeft(a)).toBe(1); // but the device does not know

      await a.sync();
      expect(outboxLeft(a)).toBe(0);
      expect(await world.server.count('tasks')).toBe(1);
      expect(a.transport.pushes.at(-1)![0]!.id).toBe(a.transport.pushes[0]![0]!.id); // same mutation id
      expect(await serverTask(t.id)).toMatchObject({ title: 'Once only' });
    });

    it('8. app killed mid-push and mid-pull-apply: restart resumes, nothing lost or doubled', async () => {
      const a = await world.device('A');
      const b = await world.device('B');

      // Killed after `attempts` was bumped, before the request left the phone.
      const t1 = a.env.repos.tasks.create({ title: 'Survives a kill before send' }).value;
      a.restart({
        hooks: {
          afterAttempt: () => {
            throw new Error('killed');
          },
        },
      });
      await a.sync();
      expect(await world.server.count('tasks')).toBe(0);
      expect(a.env.outbox()).toHaveLength(1);
      expect(a.env.outbox()[0]!.attempts).toBeGreaterThan(0);

      // Restart: the mutation goes out once.
      a.restart();
      // Killed after the server applied the push but before the device recorded the answer.
      a.transport.loseNextPushResponse = true;
      await a.sync();
      a.restart();
      await a.sync();
      expect(await world.server.count('tasks')).toBe(1);
      expect(await serverTask(t1.id)).toBeDefined();
      expect(outboxLeft(a)).toBe(0);

      // Killed in the middle of applying a pulled page: the page is not applied, the cursors do not move.
      b.restart({
        hooks: {
          beforeApplyCommit: () => {
            throw new Error('killed');
          },
        },
      });
      await b.sync();
      expect(b.env.rows('tasks')).toHaveLength(0);
      expect(
        b.env.rows('_sync_meta').filter((m) => String(m.key).startsWith('cursor:')),
      ).toHaveLength(0);

      b.restart();
      await b.sync();
      expect(b.env.rows('tasks')).toHaveLength(1);
      expect(localTask(b, t1.id)).toMatchObject({ title: 'Survives a kill before send' });
    });

    describe('9. the server rejects a mutation: the local row reverts and the user is told once', () => {
      it('an insert that breaks a constraint is removed locally', async () => {
        const a = await world.device('A');
        const b = await world.device('B');
        a.env.repos.tags.create({ name: 'Work' });
        await a.sync();

        b.transport.online = false;
        const tag = b.env.repos.tags.create({ name: 'work' }).value; // same name, other device, other id
        b.transport.online = true;
        await b.sync();

        expect(b.rejected).toEqual([1]);
        expect(b.reports).toContainEqual(
          expect.objectContaining({ kind: 'rejected', code: '23505' }),
        );
        expect(b.env.row('tags', tag.id)).toBeUndefined();
        expect(b.env.rows('tags')).toHaveLength(1); // only A's tag, pulled
        expect(outboxLeft(b)).toBe(0);

        await b.sync();
        expect(b.rejected).toEqual([1]); // not told again
      });

      it('an update that the server refuses is replaced by the server version', async () => {
        const a = await world.device('A');
        const t = await sharedTask(a, []);

        // A value the app's own validation would never send: priority 9 breaks the check constraint.
        a.env.raw.exec(`update tasks set priority = 9 where id = '${t.id}'`);
        a.env.raw.exec(
          `insert into _outbox (mutation_id, table_name, row_id, op, data, client_ts)
           values ('${world.newId()}', 'tasks', '${t.id}', 'update', '{"priority":9}', '2026-12-01T10:00:00.000Z')`,
        );
        await a.sync();

        expect(a.rejected).toEqual([1]);
        expect(a.reports).toContainEqual(
          expect.objectContaining({ kind: 'rejected', code: '23514' }),
        );
        expect(localTask(a, t.id)).toMatchObject({ title: 'Shared task', priority: 0 });
        expect(readRefetch(a.env.ctx.db)).toEqual({});
      });
    });

    it('10. a pulled page for a row with pending local edits: local intent is kept until pushed', async () => {
      const a = await world.device('A');
      const b = await world.device('B');
      const t = await sharedTask(a, [b]);

      a.env.repos.tasks.update(t.id, { title: 'Server title', priority: 1 });
      await a.sync();

      // B edits priority while its pull is in flight (so the edit is pending when the page arrives).
      b.transport.onPull = () => {
        b.transport.onPull = null;
        b.env.repos.tasks.update(t.id, { priority: 4 });
      };
      await b.sync();

      expect(localTask(b, t.id)).toMatchObject({ title: 'Server title', priority: 4 });
      expect(outboxLeft(b)).toBeGreaterThan(0);

      await b.sync();
      expect(await serverTask(t.id)).toMatchObject({ title: 'Server title', priority: 4 });
      expect(outboxLeft(b)).toBe(0);
    });

    it('11. the session expires offline with a non-empty outbox: after re-auth the outbox drains', async () => {
      const a = await world.device('A');
      a.env.repos.tasks.create({ title: 'One' });
      a.env.repos.tasks.create({ title: 'Two' });
      a.transport.sessionExpired = true;

      await a.sync();
      expect(a.engine.getStatus()).toMatchObject({
        state: 'error',
        error: { code: 'unauthorized' },
      });
      expect(a.engine.getStatus().pending).toBe(2);
      const calls = a.transport.calls;
      await a.sync(); // ignored until the user signs in again
      await a.timers.advance(10 * 60_000); // and no retry loop runs on a dead session
      expect(a.transport.calls).toBe(calls);

      a.transport.sessionExpired = false;
      await a.engine.resume();
      expect(a.engine.getStatus()).toMatchObject({ state: 'idle', pending: 0 });
      expect(await world.server.count('tasks')).toBe(2);
    });

    it('12. 1,000 queued mutations drain in batches of at most 100 and the UI gets turns in between', async () => {
      let yields = 0;
      const a = await world.device('A', {
        engine: {
          yieldToUi: async () => {
            yields++;
          },
        },
      });
      for (let i = 0; i < 1000; i++) a.env.repos.tasks.create({ title: `Task ${i}` });
      expect(outboxLeft(a)).toBe(1000);

      await a.sync();

      expect(a.transport.pushes).toHaveLength(10);
      expect(Math.max(...a.transport.pushes.map((p) => p.length))).toBe(100);
      expect(await world.server.count('tasks')).toBe(1000);
      expect(outboxLeft(a)).toBe(0);
      expect(yields).toBeGreaterThanOrEqual(9);

      const b = await world.device('B');
      await b.sync();
      expect(b.env.rows('tasks')).toHaveLength(1000);
      expect(b.transport.pulls.length).toBeGreaterThanOrEqual(2); // 500 rows a page
    }, 120_000);

    it('13. a row committed inside the 2-second cursor overlap window is not missed', async () => {
      const a = await world.device('A');
      await world.server.seedTask(taskRow(world.newId(), 'Seen'));
      await a.sync();
      expect(a.env.rows('tasks')).toHaveLength(1);

      // Its trigger timestamp is older than what A has already read, but it only committed now.
      await world.server.seedTask(taskRow(world.newId(), 'Late'), { stampMsAgo: 1_000 });
      await a.sync();

      expect(
        a.env
          .rows('tasks')
          .map((r) => r.title)
          .sort(),
      ).toEqual(['Late', 'Seen']);
    });

    it('14. offline for more than 60 days: full resync, purged tombstones do not resurrect rows', async () => {
      const a = await world.device('A');
      const b = await world.device('B');
      const keep = await sharedTask(a, [b], { title: 'Still here' });
      const doomed = a.env.repos.tasks.create({ title: 'Deleted long ago' }).value;
      await a.sync();
      await b.sync();
      expect(b.env.rows('tasks')).toHaveLength(2);

      a.env.repos.tasks.remove(doomed.id);
      await a.sync();
      await world.server.purgeTombstones(); // the 90-day purge job; B never saw the tombstone

      b.transport.online = false;
      const local = b.env.repos.tasks.create({ title: 'Made offline' }).value;
      world.setDeviceClocks('2027-01-31T10:00:00.000Z'); // 61 days after the start of the test
      b.transport.online = true;
      await b.sync();

      expect(b.transport.pulls[0]!.cursors).toEqual({}); // started from scratch
      expect(b.env.row('tasks', doomed.id)).toBeUndefined(); // not resurrected
      expect(localTask(b, keep.id)).toBeDefined();
      expect(await serverTask(local.id)).toBeDefined(); // pending insert was pushed, not swept
      expect(localTask(b, local.id)).toBeDefined();
    });

    it('15 (engine part). sign-out flush reports what could not be sent', async () => {
      const a = await world.device('A');
      a.env.repos.tasks.create({ title: 'Unsent' });
      a.transport.online = false;
      expect(await a.engine.flush()).toEqual({ pending: 1, quarantined: 0 });
      a.transport.online = true;
      expect(await a.engine.flush()).toEqual({ pending: 0, quarantined: 0 });
    });
  });
}

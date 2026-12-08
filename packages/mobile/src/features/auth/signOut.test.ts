import { createDataHarness } from '@/test/renderWithData';
import { userDatabaseName } from '@/data/db/open';
import { SyncEngine } from '@/data/sync/engine';
import { FakeServer, FakeTransport } from '@/test/fakeServer';
import { ManualTimers } from '@/test/syncHarness';
import { checkBeforeSignOut, signOutUser, type SignOutDeps } from './signOut';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

/** Two users on one phone: a file per user, and a log of what happened to them. */
function phone() {
  const files = new Map<string, string>([
    [userDatabaseName(A), 'A data'],
    [userDatabaseName(B), 'B data'],
  ]);
  const log: string[] = [];
  const calls = { signOut: 0 };
  const deps = (engine: SignOutDeps['engine']): SignOutDeps => ({
    engine,
    api: {
      signOut: async () => {
        calls.signOut += 1;
        log.push('session removed');
        return { ok: true };
      },
    },
    closeDb: (id) => log.push(`close ${userDatabaseName(id)}`),
    deleteDb: (id) => {
      log.push(`delete ${userDatabaseName(id)}`);
      files.delete(userDatabaseName(id));
    },
    forget: (id) => log.push(`forget ${id}`),
    settle: async () => {},
  });
  return { files, log, calls, deps };
}

async function engineWithPending(online: boolean) {
  const h = await createDataHarness();
  h.data.repos.tasks.create({ title: 'Not yet synced' });
  const server = new FakeServer();
  const transport = new FakeTransport(server);
  transport.online = online;
  const engine = new SyncEngine({
    db: h.data.db,
    transport,
    timers: new ManualTimers(Date.parse('2026-12-01T10:00:00.000Z')),
  });
  engine.start();
  return { engine, h, transport };
}

describe('doc 08 scenario 15: sign out with pending changes', () => {
  it('online: the flush sends everything, so there is nothing to warn about', async () => {
    const { engine } = await engineWithPending(true);
    expect(await checkBeforeSignOut(engine)).toEqual({ unsynced: 0 });
  });

  it('offline: the warning counts the changes that could not be sent', async () => {
    const { engine } = await engineWithPending(false);
    expect(await checkBeforeSignOut(engine)).toEqual({ unsynced: 1 });
  });

  it('a flush that throws is treated as "nothing was sent"', async () => {
    const check = await checkBeforeSignOut({
      flush: async () => {
        throw new Error('boom');
      },
      stop: () => {},
    });
    expect(check.unsynced).toBeGreaterThan(0);
  });

  it('"Sign out anyway" deletes only this user’s file; the other account’s file is untouched', async () => {
    const { engine } = await engineWithPending(false);
    const p = phone();
    await signOutUser(p.deps(engine), A, { wipe: true });
    expect(p.log).toEqual(['session removed', `delete ${userDatabaseName(A)}`, `forget ${A}`]);
    expect([...p.files.keys()]).toEqual([userDatabaseName(B)]);
    expect(userDatabaseName(A)).not.toBe(userDatabaseName(B));
  });

  it('a normal sign-out only closes the file, so signing back in finds the data', async () => {
    const { engine } = await engineWithPending(true);
    const p = phone();
    await signOutUser(p.deps(engine), A, { wipe: false });
    expect(p.log).toEqual(['session removed', `close ${userDatabaseName(A)}`]);
    expect(p.files.size).toBe(2);
  });

  it('stops the engine before the session goes, so nothing syncs as a signed-out user', async () => {
    const { engine, transport } = await engineWithPending(true);
    const p = phone();
    await signOutUser(p.deps(engine), A, { wipe: false });
    const before = transport.calls;
    engine.notifyLocalChange();
    await engine.requestSync('manual');
    expect(transport.calls).toBe(before);
    expect(p.calls.signOut).toBe(1);
  });
});

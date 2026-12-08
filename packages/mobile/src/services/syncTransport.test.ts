import { SyncTransportError } from '@/data/sync/types';
import { createSupabaseTransport, type RpcClient, type RpcResult } from './syncTransport';

const id = '10000000-0000-4000-8000-000000000001';
const mutation = {
  id,
  table: 'tasks' as const,
  op: 'delete' as const,
  rowId: id,
  clientTs: '2026-12-01T10:00:00.000Z',
};

function client(
  replies: (RpcResult | Error)[],
  refresh: { ok: boolean; offline?: boolean } = { ok: true },
) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  let refreshed = 0;
  const c: RpcClient = {
    rpc: async (fn, args) => {
      calls.push({ fn, args });
      const next = replies.shift();
      if (!next) throw new Error('no reply scripted');
      if (next instanceof Error) throw next;
      return next;
    },
    refreshSession: async () => {
      refreshed++;
      return refresh;
    },
  };
  return { c, calls, refreshed: () => refreshed };
}

const ok = (data: unknown): RpcResult => ({ data, error: null, status: 200 });
const fail = (status: number, message = 'boom'): RpcResult => ({
  data: null,
  error: { message },
  status,
});
const kind = async (p: Promise<unknown>) =>
  p.then(
    () => 'ok',
    (e: unknown) => (e instanceof SyncTransportError ? e.kind : 'other'),
  );

describe('createSupabaseTransport', () => {
  it('calls sync_push with the mutations and parses the results', async () => {
    const { c, calls } = client([ok({ results: [{ id, status: 'applied' }] })]);
    const res = await createSupabaseTransport(c).push([mutation]);
    expect(res.results).toEqual([{ id, status: 'applied' }]);
    expect(calls).toEqual([{ fn: 'sync_push', args: { mutations: [mutation] } }]);
  });

  it('calls sync_pull with the SQL argument names', async () => {
    const { c, calls } = client([
      ok({ changes: {}, cursors: { tasks: 'x' }, hasMore: false, serverTime: 't' }),
    ]);
    const res = await createSupabaseTransport(c).pull({ cursors: { tasks: 'a' }, limit: 50 });
    expect(res.cursors).toEqual({ tasks: 'x' });
    expect(res.missing).toEqual({});
    expect(calls[0]).toEqual({
      fn: 'sync_pull',
      args: { cursors: { tasks: 'a' }, lim: 50, device_id: null, refetch: null },
    });
  });

  it('treats status 0 and a thrown fetch as offline', async () => {
    expect(await kind(createSupabaseTransport(client([fail(0)]).c).push([mutation]))).toBe(
      'offline',
    );
    expect(await kind(createSupabaseTransport(client([new Error('x')]).c).pull({}))).toBe(
      'offline',
    );
  });

  it('refreshes the session once on 401 and retries', async () => {
    const { c, calls, refreshed } = client([fail(401, 'JWT expired'), ok({ results: [] })]);
    await createSupabaseTransport(c).push([mutation]);
    expect(refreshed()).toBe(1);
    expect(calls).toHaveLength(2);
  });

  it('is unauthorized when the refresh fails, or when the retry is refused again', async () => {
    expect(await kind(createSupabaseTransport(client([fail(401)], { ok: false }).c).push([]))).toBe(
      'unauthorized',
    );
    expect(await kind(createSupabaseTransport(client([fail(401), fail(401)]).c).push([]))).toBe(
      'unauthorized',
    );
  });

  it('is offline, not unauthorized, when the refresh failed for lack of a network', async () => {
    expect(
      await kind(
        createSupabaseTransport(client([fail(401)], { ok: false, offline: true }).c).push([]),
      ),
    ).toBe('offline');
  });

  it('maps 426, busy statuses and other errors', async () => {
    expect(await kind(createSupabaseTransport(client([fail(426)]).c).pull({}))).toBe(
      'upgrade_required',
    );
    for (const s of [429, 502, 503, 504]) {
      expect(await kind(createSupabaseTransport(client([fail(s)]).c).pull({}))).toBe('offline');
    }
    expect(await kind(createSupabaseTransport(client([fail(500)]).c).push([]))).toBe('server');
    expect(await kind(createSupabaseTransport(client([fail(400)]).c).push([]))).toBe('server');
  });

  it('refuses a reply that breaks the contract', async () => {
    expect(
      await kind(
        createSupabaseTransport(client([ok({ results: [{ id, status: 'weird' }] })]).c).push([]),
      ),
    ).toBe('server');
    expect(await kind(createSupabaseTransport(client([ok({ nope: 1 })]).c).pull({}))).toBe(
      'server',
    );
  });

  it('turns its own 15 s timeout into a timeout error', async () => {
    jest.useFakeTimers();
    try {
      const stuck: RpcClient = {
        rpc: (_fn, _args, signal) =>
          new Promise<RpcResult>((_, reject) =>
            signal?.addEventListener('abort', () => reject(new Error('aborted'))),
          ),
        refreshSession: async () => ({ ok: true }),
      };
      const pending = kind(createSupabaseTransport(stuck).pull({}));
      await jest.advanceTimersByTimeAsync(15_001);
      expect(await pending).toBe('timeout');
    } finally {
      jest.useRealTimers();
    }
  });
});

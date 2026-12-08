import { describe, expect, it } from 'vitest';
import {
  MAX_PUSH_BATCH,
  mutationSchema,
  pullResponseSchema,
  pullRpcArgs,
  pushRequestSchema,
  pushResponseSchema,
} from './sync';

const id = '10000000-0000-4000-8000-000000000001';
const base = { id, table: 'tasks', op: 'update', rowId: id, clientTs: '2026-12-01T10:00:00.000Z' };

describe('sync wire contract', () => {
  it('accepts a well-formed mutation and rejects unknown tables and ops', () => {
    expect(mutationSchema.safeParse({ ...base, data: { title: 'x' } }).success).toBe(true);
    expect(mutationSchema.safeParse({ ...base, table: 'profiles' }).success).toBe(false);
    expect(mutationSchema.safeParse({ ...base, op: 'upsert' }).success).toBe(false);
    expect(mutationSchema.safeParse({ ...base, rowId: 'nope' }).success).toBe(false);
  });

  it('caps a push at 100 mutations', () => {
    const many = Array.from({ length: MAX_PUSH_BATCH + 1 }, () => base);
    expect(pushRequestSchema.safeParse({ mutations: many }).success).toBe(false);
    expect(pushRequestSchema.safeParse({ mutations: many.slice(0, MAX_PUSH_BATCH) }).success).toBe(
      true,
    );
  });

  it('parses every push status and refuses an unknown one', () => {
    const ok = pushResponseSchema.safeParse({
      results: [
        { id, status: 'applied' },
        { id, status: 'rejected', code: '23514' },
      ],
    });
    expect(ok.success).toBe(true);
    expect(pushResponseSchema.safeParse({ results: [{ id, status: 'done' }] }).success).toBe(false);
  });

  it('fills defaults on a pull response', () => {
    const parsed = pullResponseSchema.parse({ cursors: {}, hasMore: false, serverTime: 'x' });
    expect(parsed.changes).toEqual({});
    expect(parsed.missing).toEqual({});
  });

  it('maps a pull request to the SQL function arguments', () => {
    expect(pullRpcArgs({ cursors: { tasks: 'c' }, limit: 50, deviceId: id })).toEqual({
      cursors: { tasks: 'c' },
      lim: 50,
      device_id: id,
      refetch: null,
    });
    expect(pullRpcArgs({}).lim).toBe(500);
    expect(pullRpcArgs({ refetch: { tasks: [id] } }).refetch).toEqual({ tasks: [id] });
    expect(pullRpcArgs({ refetch: {} }).refetch).toBeNull();
  });
});

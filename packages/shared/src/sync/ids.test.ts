import { describe, expect, it } from 'vitest';
import { ID_NAMESPACE, habitLogId, taskCompletionId, taskTagId, uuidV5 } from './ids';

const DNS_NAMESPACE = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';

// Expected values were produced with Node's crypto (SHA-1 over namespace bytes + UTF-8 name, version and
// variant bits set), and the first one is the widely published UUIDv5 of "python.org" in the DNS namespace.
describe('uuidV5', () => {
  it('matches the published reference value', () => {
    expect(uuidV5('python.org', DNS_NAMESPACE)).toBe('886313e1-3b8a-5372-9b90-0c9aee199e5d');
  });

  it('matches Node crypto for the project namespace', () => {
    expect(ID_NAMESPACE).toBe('955dcd61-54f3-4d34-b82b-5985cb6a599c');
    expect(
      uuidV5('task_tag:10000000-0000-4000-8000-000000000009:10000000-0000-4000-8000-000000000005'),
    ).toBe('ff41d8b6-ccb7-5271-a129-b52042c8004f');
    expect(uuidV5('')).toBe('af73994b-1e7e-52c5-a9f0-d02c9f651ede');
  });

  it('handles multi-byte characters and inputs longer than one SHA-1 block', () => {
    expect(uuidV5('héllo ✓ ' + 'x'.repeat(200))).toBe('d2419234-0763-5a9c-b388-d8dfac6f4690');
  });

  it('sets the version and variant bits', () => {
    const id = uuidV5('anything');
    expect(id[14]).toBe('5');
    expect('89ab').toContain(id[19]!);
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('rejects a malformed namespace', () => {
    expect(() => uuidV5('x', 'not-a-uuid')).toThrow(RangeError);
  });
});

describe('natural-key ids', () => {
  const task = '10000000-0000-4000-8000-000000000009';
  const other = '10000000-0000-4000-8000-00000000000a';

  it('are stable: two devices compute the same id', () => {
    expect(taskTagId(task, other)).toBe(taskTagId(task, other));
    expect(taskCompletionId(task, '2026-12-01')).toBe(taskCompletionId(task, '2026-12-01'));
    expect(habitLogId(task, '2026-12-01')).toBe(habitLogId(task, '2026-12-01'));
  });

  it('differ by key and by kind', () => {
    expect(taskTagId(task, other)).not.toBe(taskTagId(other, task));
    expect(taskCompletionId(task, '2026-12-01')).not.toBe(taskCompletionId(task, '2026-12-02'));
    expect(habitLogId(task, '2026-12-01')).not.toBe(taskCompletionId(task, '2026-12-01'));
  });

  it('pin the exact id for the first fixture, so a format change is noticed', () => {
    expect(taskTagId(task, '10000000-0000-4000-8000-000000000005')).toBe(
      'ff41d8b6-ccb7-5271-a129-b52042c8004f',
    );
  });
});

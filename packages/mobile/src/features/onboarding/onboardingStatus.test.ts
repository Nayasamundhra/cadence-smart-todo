import type { KeyValueStore } from '@/services/storage';
import {
  completeOnboarding,
  flushPendingOnboarding,
  forgetOnboarding,
  resolveOnboarding,
  type ProfileRemote,
} from './onboardingStatus';

function kvStore(): KeyValueStore {
  const m = new Map<string, string | boolean>();
  return {
    getString: (k) => (typeof m.get(k) === 'string' ? (m.get(k) as string) : undefined),
    setString: (k, v) => void m.set(k, v),
    getBoolean: (k) => (typeof m.get(k) === 'boolean' ? (m.get(k) as boolean) : undefined),
    setBoolean: (k, v) => void m.set(k, v),
    remove: (k) => void m.delete(k),
  };
}
const remote = (over: Partial<ProfileRemote> = {}): ProfileRemote => ({
  fetchCompletedAt: jest.fn().mockResolvedValue(null),
  setCompletedAt: jest.fn().mockResolvedValue(true),
  ...over,
});

describe('onboarding status', () => {
  it('a local flag answers without touching the network', async () => {
    const kv = kvStore();
    kv.setBoolean('onboarded.u1', true);
    const r = remote();
    expect(await resolveOnboarding('u1', kv, r)).toBe('complete');
    expect(r.fetchCompletedAt).not.toHaveBeenCalled();
  });

  it('flags are per user', async () => {
    const kv = kvStore();
    kv.setBoolean('onboarded.u1', true);
    expect(await resolveOnboarding('u2', kv, remote())).toBe('incomplete');
  });

  it('a new user is incomplete; a user done on another device is complete and remembered', async () => {
    const kv = kvStore();
    expect(await resolveOnboarding('u1', kv, remote())).toBe('incomplete');
    const done = remote({ fetchCompletedAt: jest.fn().mockResolvedValue('2026-12-01T00:00:00Z') });
    expect(await resolveOnboarding('u1', kv, done)).toBe('complete');
    expect(kv.getBoolean('onboarded.u1')).toBe(true);
  });

  it('offline with no answer opens the app but asks again next time', async () => {
    const kv = kvStore();
    expect(
      await resolveOnboarding(
        'u1',
        kv,
        remote({ fetchCompletedAt: jest.fn().mockResolvedValue('error') }),
      ),
    ).toBe('complete');
    expect(kv.getBoolean('onboarded.u1')).toBeUndefined();
  });

  it('completing offline keeps a pending write that is sent later', async () => {
    const kv = kvStore();
    const down = remote({ setCompletedAt: jest.fn().mockResolvedValue(false) });
    await completeOnboarding('u1', new Date('2026-12-04T10:00:00Z'), kv, down);
    expect(kv.getBoolean('onboarded.u1')).toBe(true);
    expect(kv.getString('onboarded.pending.u1')).toBe('2026-12-04T10:00:00.000Z');

    const up = remote();
    await flushPendingOnboarding('u1', kv, up);
    expect(up.setCompletedAt).toHaveBeenCalledWith('u1', '2026-12-04T10:00:00.000Z');
    expect(kv.getString('onboarded.pending.u1')).toBeUndefined();
    await flushPendingOnboarding('u1', kv, up);
    expect(up.setCompletedAt).toHaveBeenCalledTimes(1);
  });

  it('completing online leaves nothing pending, and forget clears both keys', async () => {
    const kv = kvStore();
    await completeOnboarding('u1', new Date(), kv, remote());
    expect(kv.getString('onboarded.pending.u1')).toBeUndefined();
    forgetOnboarding('u1', kv);
    expect(kv.getBoolean('onboarded.u1')).toBeUndefined();
  });
});

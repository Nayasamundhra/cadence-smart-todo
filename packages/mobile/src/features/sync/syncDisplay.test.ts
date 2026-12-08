import type { SyncStatus } from '@/data/sync/types';
import { describeStatus, formatLastSynced, indicatorState } from './syncDisplay';

const status = (over: Partial<SyncStatus> = {}): SyncStatus => ({
  state: 'idle',
  pending: 0,
  quarantined: 0,
  initialSyncing: false,
  ...over,
});

describe('indicatorState', () => {
  it('is hidden when synced, even with a short sync running', () => {
    expect(indicatorState(status(), false)).toBe('hidden');
    expect(indicatorState(status({ state: 'syncing' }), false)).toBe('hidden');
    expect(indicatorState(status({ pending: 3 }), false)).toBe('hidden');
  });
  it('shows syncing only after a second', () => {
    expect(indicatorState(status({ state: 'syncing' }), true)).toBe('syncing');
  });
  it('shows offline, and errors including stuck changes', () => {
    expect(indicatorState(status({ state: 'offline' }), false)).toBe('offline');
    expect(indicatorState(status({ state: 'error' }), false)).toBe('error');
    expect(indicatorState(status({ quarantined: 1 }), false)).toBe('error');
  });
  it('offline beats syncing', () => {
    expect(indicatorState(status({ state: 'offline', quarantined: 0 }), true)).toBe('offline');
  });
});

describe('formatLastSynced', () => {
  const now = new Date('2026-12-04T12:00:00Z');
  it.each([
    [undefined, 'Not yet'],
    ['2026-12-04T11:59:40Z', 'Just now'],
    ['2026-12-04T11:55:00Z', '5 min ago'],
    ['2026-12-04T09:00:00Z', '3 h ago'],
  ])('%s -> %s', (iso, text) => expect(formatLastSynced(iso, now)).toBe(text));
  it('older than a day shows a date', () => {
    expect(formatLastSynced('2026-11-01T10:00:00Z', now)).toMatch(/2026/);
  });
});

describe('describeStatus', () => {
  it('says what is going on in plain words', () => {
    expect(describeStatus(status())).toBe('Everything is synced.');
    expect(describeStatus(status({ pending: 2 }))).toBe('2 changes waiting to sync.');
    expect(describeStatus(status({ quarantined: 1 }))).toBe("1 change couldn't sync.");
    expect(describeStatus(status({ state: 'offline' }))).toMatch(/offline/);
    expect(
      describeStatus(status({ state: 'error', error: { code: 'unauthorized', message: 'x' } })),
    ).toBe('Sign in again to keep syncing.');
    expect(describeStatus(status({ state: 'syncing', initialSyncing: true }))).toBe(
      'Getting your tasks…',
    );
  });
});

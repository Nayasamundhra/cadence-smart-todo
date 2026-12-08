import type { ReactElement, ReactNode } from 'react';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { SyncProvider } from '@/data/SyncContext';
import { deleteUserDb } from '@/data/db/open';
import type { SyncEngine } from '@/data/sync/engine';
import type { SyncStatus } from '@/data/sync/types';
import { ProfileScreen } from '@/features/profile/ProfileScreen';
import { DataSection } from '@/features/settings/DataSection';
import { DEV_USER_ID } from '@/data/repositories';
import { AuthProvider, useAuth } from '@/features/auth/AuthProvider';
import { createFakeBackend, type FakeBackend } from '@/test/fakeBackend';
import { renderThemed } from '@/test/renderThemed';
import { SyncGuard } from './SyncGuard';
import { SyncIndicator } from './SyncIndicator';
import { Text } from 'react-native';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: jest.fn(), replace: jest.fn() }),
}));
jest.setTimeout(60_000);

type Listener = (s: SyncStatus) => void;
/** A stand-in engine whose status a test sets; everything the UI calls is a jest mock. */
function fakeEngine(initial: Partial<SyncStatus> = {}) {
  let status: SyncStatus = {
    state: 'idle',
    pending: 0,
    quarantined: 0,
    initialSyncing: false,
    ...initial,
  };
  const listeners = new Set<Listener>();
  const stuck = [
    { mutation_id: 'm1', table_name: 'tasks', row_id: 't1', op: 'update', last_error: '23514' },
  ];
  const engine = {
    getStatus: () => status,
    subscribe: (l: Listener) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    resume: jest.fn().mockResolvedValue(undefined),
    flush: jest.fn(async () => ({ pending: status.pending, quarantined: status.quarantined })),
    stop: jest.fn(),
    quarantinedChanges: jest.fn(() => stuck),
    discardQuarantined: jest.fn().mockResolvedValue(undefined),
    clearLocalAndResync: jest.fn().mockResolvedValue(undefined),
  };
  return {
    engine,
    as: engine as unknown as SyncEngine,
    set(next: Partial<SyncStatus>) {
      status = { ...status, ...next };
      for (const l of [...listeners]) l(status);
    },
  };
}

let backend: FakeBackend;
beforeEach(() => {
  backend = createFakeBackend();
  backend.storeSession({ id: DEV_USER_ID, email: 'ada@example.com', name: 'Ada' });
  mockPush.mockClear();
  jest.mocked(deleteUserDb).mockClear();
});

/** Screens below the gate only exist once the stored session has been read. */
function Ready({ children }: { children: ReactNode }) {
  const { state } = useAuth();
  return state.status === 'signedIn' ? <>{children}</> : null;
}

const show = (ui: ReactElement, e: ReturnType<typeof fakeEngine>) =>
  renderThemed(
    <AuthProvider
      client={backend.client}
      storage={backend.storage}
      redirectTo="cadence://auth/callback"
    >
      <Ready>
        <SyncProvider engine={e.as}>{ui}</SyncProvider>
      </Ready>
    </AuthProvider>,
  );

describe('SyncIndicator', () => {
  it('is hidden when everything is synced', async () => {
    await show(<SyncIndicator />, fakeEngine());
    expect(screen.queryByTestId('sync-indicator')).toBeNull();
  });

  it('shows offline, and opens details with a Sync now', async () => {
    const e = fakeEngine({ state: 'offline', pending: 2 });
    await show(<SyncIndicator />, e);
    await fireEvent.press(screen.getByTestId('sync-indicator'));
    expect(await screen.findByText(/You're offline/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('sync-now'));
    expect(e.engine.resume).toHaveBeenCalled();
  });

  it('shows a warning for a stuck change', async () => {
    await show(<SyncIndicator />, fakeEngine({ quarantined: 1 }));
    expect(screen.getByLabelText('Sync problem. Details')).toBeTruthy();
  });

  it('shows the spinner only after a sync has run for more than a second', async () => {
    jest.useFakeTimers();
    try {
      const e = fakeEngine();
      await show(<SyncIndicator />, e);
      await act(async () => e.set({ state: 'syncing' }));
      expect(screen.queryByTestId('sync-indicator')).toBeNull();
      await act(async () => {
        jest.advanceTimersByTime(1_100);
      });
      expect(screen.getByLabelText('Syncing. Details')).toBeTruthy();
      await act(async () => e.set({ state: 'idle' }));
      expect(screen.queryByTestId('sync-indicator')).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('SyncGuard', () => {
  const child = <Text testID="app-child">app</Text>;

  it('passes through when nothing is wrong', async () => {
    await show(<SyncGuard>{child}</SyncGuard>, fakeEngine());
    expect(screen.getByTestId('app-child')).toBeTruthy();
    expect(screen.queryByTestId('sign-in-again-banner')).toBeNull();
  });

  it('an app that is too old gets a blocking update screen, which can be set aside', async () => {
    const e = fakeEngine({ state: 'error', error: { code: 'upgrade_required', message: '426' } });
    await show(<SyncGuard>{child}</SyncGuard>, e);
    expect(screen.getByTestId('update-required')).toBeTruthy();
    expect(screen.queryByTestId('app-child')).toBeNull();
    await fireEvent.press(screen.getByTestId('update-retry'));
    expect(e.engine.resume).toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('update-dismiss'));
    expect(screen.getByTestId('app-child')).toBeTruthy();
  });

  it('an unauthorized sync shows the "sign in again" banner, which opens re-sign-in', async () => {
    await show(
      <SyncGuard>{child}</SyncGuard>,
      fakeEngine({ state: 'error', error: { code: 'unauthorized', message: '401' } }),
    );
    expect(screen.getByText('Sign in again to keep syncing')).toBeTruthy();
    await fireEvent.press(screen.getByText('Sign in'));
    expect(mockPush).toHaveBeenCalledWith('/reauth');
  });

  it('a rejected session shows the banner, and signing back in resumes the engine', async () => {
    const e = fakeEngine();
    await show(<SyncGuard>{child}</SyncGuard>, e);
    await waitFor(() => expect(screen.queryByTestId('sign-in-again-banner')).toBeNull());
    await act(async () => backend.emit('SIGNED_OUT'));
    expect(await screen.findByTestId('sign-in-again-banner')).toBeTruthy();
    expect(e.engine.resume).not.toHaveBeenCalled();
    await act(async () => backend.emit('SIGNED_IN', { id: DEV_USER_ID, email: 'ada@example.com' }));
    await waitFor(() => expect(e.engine.resume).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('sign-in-again-banner')).toBeNull();
  });
});

describe('Settings -> Data', () => {
  it('shows the status, syncs on request, and says when it last synced', async () => {
    const e = fakeEngine({ lastSyncAt: new Date().toISOString(), pending: 1 });
    await show(<DataSection />, e);
    expect(screen.getByTestId('data-status').props.children).toBe('1 change waiting to sync.');
    expect(screen.getByTestId('data-last-synced').props.children.join('')).toContain('Just now');
    await fireEvent.press(screen.getByTestId('data-sync-now'));
    expect(e.engine.resume).toHaveBeenCalled();
  });

  it('lists a change that could not sync and discards it on request', async () => {
    const e = fakeEngine({ quarantined: 1 });
    await show(<DataSection />, e);
    expect(screen.getByTestId('data-quarantine')).toBeTruthy();
    await fireEvent.press(screen.getByText('Details'));
    expect(screen.getByTestId('data-quarantine-item').props.children.join('')).toContain(
      'update on tasks',
    );
    await fireEvent.press(screen.getByTestId('data-discard'));
    expect(e.engine.discardQuarantined).toHaveBeenCalled();
  });

  it('clearing the cache asks first, warns about unsynced changes, then resyncs', async () => {
    const e = fakeEngine({ pending: 3 });
    await show(<DataSection />, e);
    await fireEvent.press(screen.getByTestId('data-clear'));
    expect(await screen.findByText(/3 changes haven't synced/)).toBeTruthy();
    expect(e.engine.clearLocalAndResync).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText('Clear and resync'));
    await waitFor(() =>
      expect(e.engine.clearLocalAndResync).toHaveBeenCalledWith({ discardPending: true }),
    );
  });
});

describe('Sign out (Profile)', () => {
  it('with nothing unsynced it signs out at once and keeps the data file', async () => {
    const e = fakeEngine();
    await show(<ProfileScreen />, e);
    await fireEvent.press(await screen.findByTestId('sign-out'));
    await waitFor(() => expect(backend.auth.signOut).toHaveBeenCalledWith({ scope: 'local' }));
    expect(e.engine.flush).toHaveBeenCalled();
    expect(deleteUserDb).not.toHaveBeenCalled();
  });

  it('with unsynced changes it warns; Cancel stays signed in', async () => {
    const e = fakeEngine({ pending: 2 });
    await show(<ProfileScreen />, e);
    await fireEvent.press(await screen.findByTestId('sign-out'));
    expect(await screen.findByText("2 changes haven't synced")).toBeTruthy();
    await fireEvent.press(screen.getByText('Cancel'));
    expect(backend.auth.signOut).not.toHaveBeenCalled();
    expect(deleteUserDb).not.toHaveBeenCalled();
  });

  it('"Sign out anyway" signs out and deletes this account’s file on the phone', async () => {
    const e = fakeEngine({ pending: 2 });
    await show(<ProfileScreen />, e);
    await fireEvent.press(await screen.findByTestId('sign-out'));
    await fireEvent.press(await screen.findByText('Sign out anyway'));
    await waitFor(() => expect(deleteUserDb).toHaveBeenCalledWith(DEV_USER_ID));
    expect(backend.auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(e.engine.stop).toHaveBeenCalled();
  });

  it('shows who is signed in and links to Settings', async () => {
    await show(<ProfileScreen />, fakeEngine());
    expect(await screen.findByText('ada@example.com')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('profile-settings'));
    expect(mockPush).toHaveBeenCalledWith('/settings');
  });
});

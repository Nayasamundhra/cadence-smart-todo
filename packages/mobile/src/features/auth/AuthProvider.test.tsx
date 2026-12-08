import { useEffect } from 'react';
import { Text } from 'react-native';
import { act, screen, waitFor } from '@testing-library/react-native';
import { createFakeBackend, type FakeBackend } from '@/test/fakeBackend';
import { renderThemed } from '@/test/renderThemed';
import { AuthProvider, useAuth } from './AuthProvider';

const ADA = { id: 'u-ada', email: 'ada@example.com', name: 'Ada' };

function Probe() {
  const { state } = useAuth();
  return (
    <Text testID="state">
      {state.status === 'signedIn'
        ? `in:${state.userId}:${state.recovery}${state.sessionExpired ? ':expired' : ''}`
        : state.status}
    </Text>
  );
}

let fake: FakeBackend;
beforeEach(() => {
  fake = createFakeBackend();
});

const mount = () =>
  renderThemed(
    <AuthProvider client={fake.client} storage={fake.storage} redirectTo="cadence://auth/callback">
      <Probe />
    </AuthProvider>,
  );
const state = () => screen.getByTestId('state').props.children as string;

describe('AuthProvider', () => {
  it('starts signed out when nothing is stored', async () => {
    await mount();
    await waitFor(() => expect(state()).toBe('signedOut'));
  });

  it('opens signed in from the stored session without any network call', async () => {
    fake.storeSession(ADA);
    await mount();
    await waitFor(() => expect(state()).toBe('in:u-ada:false'));
    for (const fn of [
      fake.auth.signInWithPassword,
      fake.auth.exchangeCodeForSession,
      fake.auth.signOut,
    ]) {
      expect(fn).not.toHaveBeenCalled();
    }
  });

  it('an offline refresh failure (INITIAL_SESSION with no session) keeps the stored user', async () => {
    fake.storeSession(ADA);
    await mount();
    await waitFor(() => expect(state()).toBe('in:u-ada:false'));
    await act(async () => fake.emit('INITIAL_SESSION'));
    expect(state()).toBe('in:u-ada:false');
  });

  it('a session the server rejected keeps the user in the app, flagged as expired', async () => {
    fake.storeSession(ADA);
    await mount();
    await waitFor(() => expect(state()).toBe('in:u-ada:false'));
    await act(async () => fake.emit('SIGNED_OUT'));
    expect(state()).toBe('in:u-ada:false:expired');
    // Signing in again clears it.
    await act(async () => fake.emit('SIGNED_IN', ADA));
    expect(state()).toBe('in:u-ada:false');
  });

  it('the person’s own sign-out goes to signed out', async () => {
    fake.storeSession(ADA);
    fake.auth.signOut.mockImplementation(async () => {
      fake.emit('SIGNED_OUT');
      return { error: null };
    });
    let out: () => Promise<unknown> = async () => {};
    const grab: { current: () => Promise<unknown> } = { current: out };
    function Grab() {
      const { signOut } = useAuth();
      useEffect(() => {
        grab.current = signOut;
      }, [signOut]);
      return null;
    }
    await renderThemed(
      <AuthProvider
        client={fake.client}
        storage={fake.storage}
        redirectTo="cadence://auth/callback"
      >
        <Probe />
        <Grab />
      </AuthProvider>,
    );
    await waitFor(() => expect(state()).toBe('in:u-ada:false'));
    await act(async () => void (await grab.current()));
    expect(state()).toBe('signedOut');
    out = grab.current;
  });

  it('signing in moves to signed in', async () => {
    await mount();
    await waitFor(() => expect(state()).toBe('signedOut'));
    await act(async () => fake.emit('SIGNED_IN', ADA));
    expect(state()).toBe('in:u-ada:false');
  });

  it('an auth event beats the slower stored read', async () => {
    fake.storeSession({ id: 'u-old', email: 'old@example.com' });
    await mount();
    await act(async () => fake.emit('SIGNED_IN', ADA));
    await waitFor(() => expect(state()).toBe('in:u-ada:false'));
  });

  it('a password recovery link holds the session in recovery until the new password is saved', async () => {
    const finisher: { current: () => void } = { current: () => {} };
    function Finisher() {
      const { finishRecovery } = useAuth();
      useEffect(() => {
        finisher.current = finishRecovery;
      }, [finishRecovery]);
      return null;
    }
    await renderThemed(
      <AuthProvider
        client={fake.client}
        storage={fake.storage}
        redirectTo="cadence://auth/callback"
      >
        <Probe />
        <Finisher />
      </AuthProvider>,
    );
    await act(async () => fake.emit('PASSWORD_RECOVERY', ADA));
    expect(state()).toBe('in:u-ada:true');
    await act(async () => fake.emit('TOKEN_REFRESHED', ADA));
    expect(state()).toBe('in:u-ada:true');
    await act(async () => finisher.current());
    expect(state()).toBe('in:u-ada:false');
  });

  it('starts the refresh timer while foregrounded and unsubscribes on unmount', async () => {
    const view = await mount();
    expect(fake.auth.startAutoRefresh).toHaveBeenCalled();
    expect(fake.listenerCount()).toBe(1);
    await view.unmount();
    expect(fake.listenerCount()).toBe(0);
  });
});

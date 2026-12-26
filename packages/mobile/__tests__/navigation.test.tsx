/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock factories run before imports and cannot use them */
import { act, fireEvent, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { renderRouter, screen, testRouter } from 'expo-router/testing-library';
import { resetSharedBackend, sharedBackend, type FakeBackend } from '@/test/fakeBackend';
import { storage } from '@/services/storage';

jest.mock('@/services/supabase', () => ({
  isBackendConfigured: true,
  AUTH_STORAGE_KEY: 'cadence-auth',
  getSupabase: () => require('@/test/fakeBackend').sharedBackend.current.supabase,
}));
jest.mock('@/services/secureStorage', () => ({
  secureStorage: {
    getItem: (k: string) => require('@/test/fakeBackend').sharedBackend.current.storage.getItem(k),
    setItem: (k: string, v: string) =>
      require('@/test/fakeBackend').sharedBackend.current.storage.setItem(k, v),
    removeItem: (k: string) =>
      require('@/test/fakeBackend').sharedBackend.current.storage.removeItem(k),
  },
}));
jest.mock('@/services/appTriggers', () => ({ startAppTriggers: () => () => {} }));
jest.mock('@/services/appTransport', () => ({
  createAppTransport: () => {
    const { FakeServer, FakeTransport } = require('@/test/fakeServer');
    return new FakeTransport(new FakeServer());
  },
}));

/**
 * Renders the real ./app route tree behind a fake Supabase and checks the gate (doc 03 screen 1): each
 * state of the session lands on its own screens and cannot reach the others.
 */
const TABS = [
  { label: 'Today', path: '/today', testId: 'screen-today' },
  { label: 'Browse', path: '/browse', testId: 'screen-browse' },
  { label: 'Calendar', path: '/calendar', testId: 'screen-calendar' },
  { label: 'Progress', path: '/progress', testId: 'screen-progress' },
  { label: 'Assistant', path: '/assistant', testId: 'screen-assistant' },
] as const;

// The first renderRouter call imports the whole route tree (design system, sheets, icons), which takes
// several seconds on a cold Jest cache, e.g. on a fresh CI runner. The default 5 s is too tight.
jest.setTimeout(60_000);

const ADA = { id: 'u-nav', email: 'ada@example.com', name: 'Ada' };
let fake: FakeBackend;
beforeEach(() => {
  fake = resetSharedBackend();
  storage.remove(`onboarded.${ADA.id}`);
  storage.remove(`onboarded.pending.${ADA.id}`);
});

const signedInAndOnboarded = () => {
  fake.storeSession(ADA);
  storage.setBoolean(`onboarded.${ADA.id}`, true);
};

describe('the gate', () => {
  it('sends a signed-out visitor to Welcome', async () => {
    await renderRouter('./app');
    expect(await screen.findByTestId('welcome', undefined, { timeout: 20_000 })).toBeTruthy();
    expect(screen).toHavePathname('/welcome');
  });

  it('a signed-out visitor cannot open the app by URL', async () => {
    await renderRouter('./app', { initialUrl: '/today' });
    expect(await screen.findByTestId('welcome', undefined, { timeout: 20_000 })).toBeTruthy();
    expect(screen.queryByTestId('screen-today')).toBeNull();
  });

  it('opens on Today for a signed-in, onboarded user', async () => {
    signedInAndOnboarded();
    await renderRouter('./app');
    expect(await screen.findByTestId('screen-today', undefined, { timeout: 20_000 })).toBeTruthy();
    expect(screen).toHavePathname('/today');
  });

  it('keeps a deep link for a signed-in user', async () => {
    signedInAndOnboarded();
    await renderRouter('./app', { initialUrl: '/browse' });
    expect(await screen.findByTestId('screen-browse', undefined, { timeout: 20_000 })).toBeTruthy();
  });

  // Phase 4 routes: each opens on its own screen (a project that does not exist shows its own message).
  it.each([
    { path: '/projects', testId: 'screen-projects' },
    { path: '/project/new', testId: 'screen-project-form' },
    { path: '/organize', testId: 'screen-organize' },
    { path: '/search', testId: 'screen-search' },
    { path: '/view/overdue', testId: 'screen-view' },
    { path: '/project/00000000-0000-4000-8000-00000000dead', testId: 'screen-project-missing' },
  ])('opens $path for a signed-in user', async ({ path, testId }) => {
    signedInAndOnboarded();
    await renderRouter('./app', { initialUrl: path });
    expect(await screen.findByTestId(testId, undefined, { timeout: 20_000 })).toBeTruthy();
  });

  it.each(TABS)('reaches $label once signed in', async ({ path, testId }) => {
    signedInAndOnboarded();
    await renderRouter('./app');
    await screen.findByTestId('screen-today', undefined, { timeout: 20_000 });
    await testRouter.navigate(path);
    expect(screen).toHavePathname(path);
    expect(await screen.findByTestId(testId)).toBeTruthy();
  });

  it('a new user who has not finished onboarding goes to the intro, and cannot skip to Today', async () => {
    fake.storeSession(ADA);
    await renderRouter('./app');
    expect(await screen.findByTestId('intro', undefined, { timeout: 20_000 })).toBeTruthy();
    expect(screen).toHavePathname('/intro');
    // A guarded route cannot be reached: the navigation is refused and the intro stays.
    await act(async () => router.navigate('/today'));
    expect(screen.queryByTestId('screen-today')).toBeNull();
    expect(screen).toHavePathname('/intro');
  });

  it('a user who finished onboarding on another device goes straight to Today', async () => {
    fake.storeSession(ADA);
    fake.profile.completedAt = '2026-12-01T00:00:00Z';
    await renderRouter('./app');
    expect(await screen.findByTestId('screen-today', undefined, { timeout: 20_000 })).toBeTruthy();
  });

  it('offline with no answer about onboarding still opens the app (never blocks on the network)', async () => {
    fake.storeSession(ADA);
    fake.profile.failReads = true;
    await renderRouter('./app');
    expect(await screen.findByTestId('screen-today', undefined, { timeout: 20_000 })).toBeTruthy();
  });

  it('signing in from Welcome moves into onboarding', async () => {
    await renderRouter('./app');
    await screen.findByTestId('welcome', undefined, { timeout: 20_000 });
    await act(async () => fake.emit('SIGNED_IN', ADA));
    expect(await screen.findByTestId('intro', undefined, { timeout: 20_000 })).toBeTruthy();
  });

  it('signing out from Profile returns to Welcome', async () => {
    signedInAndOnboarded();
    await renderRouter('./app');
    await screen.findByTestId('screen-today', undefined, { timeout: 20_000 });
    await act(async () => router.navigate('/profile'));
    await fireEvent.press(await screen.findByTestId('sign-out'));
    expect(await screen.findByTestId('welcome', undefined, { timeout: 20_000 })).toBeTruthy();
    expect(screen).toHavePathname('/welcome');
    expect(fake.auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  it('a session the server rejects keeps the person in the app with a "sign in again" banner', async () => {
    signedInAndOnboarded();
    await renderRouter('./app');
    await screen.findByTestId('screen-today', undefined, { timeout: 20_000 });
    await act(async () => fake.emit('SIGNED_OUT'));
    expect(await screen.findByTestId('sign-in-again-banner')).toBeTruthy();
    expect(screen.getByTestId('screen-today')).toBeTruthy();
    // Signing in again clears the banner.
    await act(async () => fake.emit('SIGNED_IN', ADA));
    await waitFor(() => expect(screen.queryByTestId('sign-in-again-banner')).toBeNull());
  });

  it('a password-reset link opens the reset screen and holds the user there', async () => {
    signedInAndOnboarded();
    await renderRouter('./app');
    await screen.findByTestId('screen-today', undefined, { timeout: 20_000 });
    await act(async () => fake.emit('PASSWORD_RECOVERY', ADA));
    expect(
      await screen.findByTestId('reset-password', undefined, { timeout: 20_000 }),
    ).toBeTruthy();
    expect(screen).toHavePathname('/reset-password');
  });

  it('the auth callback link trades its code for a session', async () => {
    await renderRouter('./app', { initialUrl: '/auth/callback?code=abc123' });
    await waitFor(() => expect(fake.auth.exchangeCodeForSession).toHaveBeenCalledWith('abc123'));
  });
});

// Keep the shared object referenced so the module mock factories above resolve it lazily.
void sharedBackend;

import type { AsyncKeyValueStorage } from '@/services/secureStorage';
import type { FullAuthClient } from '@/services/authClient';

type Listener = (event: string, session: unknown) => void;

export interface FakeUser {
  id: string;
  email: string;
  name?: string;
}

export const sessionFor = (user: FakeUser) => ({
  access_token: 'access',
  refresh_token: 'refresh',
  expires_at: 1,
  user: { id: user.id, email: user.email, user_metadata: { display_name: user.name ?? null } },
});

/**
 * A scriptable stand-in for `supabase.auth` and for secure storage, for screen and navigation tests.
 * Every auth call is a jest mock whose result a test can set; `emit` plays a Supabase auth event.
 */
export function createFakeBackend() {
  const listeners = new Set<Listener>();
  const store = new Map<string, string>();
  const emitEvent = (event: string) => {
    for (const l of [...listeners]) l(event, null);
  };
  const ok = () => jest.fn().mockResolvedValue({ data: {}, error: null });

  const auth = {
    signUp: jest.fn().mockResolvedValue({ data: { user: { identities: [{}] } }, error: null }),
    signInWithPassword: ok(),
    signInWithOAuth: jest
      .fn()
      .mockResolvedValue({ data: { url: 'https://idp.example/auth' }, error: null }),
    resend: ok(),
    resetPasswordForEmail: ok(),
    updateUser: ok(),
    exchangeCodeForSession: ok(),
    // Like the real client, signing out tells the listeners.
    signOut: jest.fn(async () => {
      emitEvent('SIGNED_OUT');
      return { error: null };
    }),
    startAutoRefresh: jest.fn().mockResolvedValue(undefined),
    stopAutoRefresh: jest.fn().mockResolvedValue(undefined),
    onAuthStateChange: jest.fn((cb: Listener) => {
      listeners.add(cb);
      return { data: { subscription: { unsubscribe: () => listeners.delete(cb) } } };
    }),
  };

  // `profiles`, the one table the app reads and updates directly (onboarding_completed_at).
  const profile: { completedAt: string | null; failReads: boolean } = {
    completedAt: null,
    failReads: false,
  };
  const from = jest.fn(() => ({
    select: () => ({
      eq: () => ({
        abortSignal: () => ({
          maybeSingle: async () =>
            profile.failReads
              ? { data: null, error: { message: 'offline' } }
              : { data: { onboarding_completed_at: profile.completedAt }, error: null },
        }),
      }),
    }),
    update: (patch: { onboarding_completed_at: string }) => ({
      eq: () => ({
        abortSignal: async () => {
          profile.completedAt = patch.onboarding_completed_at;
          return { error: null };
        },
      }),
    }),
  }));

  const storage: AsyncKeyValueStorage = {
    getItem: async (k) => store.get(k) ?? null,
    setItem: async (k, v) => void store.set(k, v),
    removeItem: async (k) => void store.delete(k),
  };

  return {
    auth,
    client: auth as unknown as FullAuthClient,
    /** What `getSupabase()` returns in tests that mock the Supabase module. */
    supabase: { auth, from },
    profile,
    storage,
    /** Put a session in secure storage, as if the person signed in on an earlier run. */
    storeSession(user: FakeUser, key = 'cadence-auth') {
      store.set(key, JSON.stringify(sessionFor(user)));
    },
    emit(event: string, user?: FakeUser) {
      for (const l of [...listeners]) l(event, user ? sessionFor(user) : null);
    },
    listenerCount: () => listeners.size,
  };
}

export type FakeBackend = ReturnType<typeof createFakeBackend>;

/** One shared fake for tests that mock `@/services/supabase` (its factory cannot close over a local). */
export const sharedBackend: { current: FakeBackend } = { current: createFakeBackend() };
export const resetSharedBackend = (): FakeBackend => (sharedBackend.current = createFakeBackend());

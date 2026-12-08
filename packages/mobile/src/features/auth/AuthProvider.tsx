import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { secureStorage, type AsyncKeyValueStorage } from '@/services/secureStorage';
import { AUTH_STORAGE_KEY, getSupabase } from '@/services/supabase';
import type { AuthSession, FullAuthClient } from '@/services/authClient';
import { createAuthApi, type AuthApi, type OpenAuthSession } from './authApi';
import type { AuthState } from './gate';
import { readStoredUser } from './storedSession';

export type { FullAuthClient };

interface AuthContextValue {
  state: AuthState;
  api: AuthApi;
  /** Call after the new password was saved. */
  finishRecovery(): void;
  /** The person chose to sign out. Unlike a rejected session, this leaves the app for Welcome. */
  signOut(): ReturnType<AuthApi['signOut']>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/** The deep link emails and the browser return to. Registered in Supabase's redirect allow-list (config.toml). */
export const authRedirectUrl = (): string => Linking.createURL('auth/callback');

const openInBrowser: OpenAuthSession = async (url, redirectTo) => {
  const result = await WebBrowser.openAuthSessionAsync(url, redirectTo);
  return result.type === 'success' ? result.url : null;
};

function toSignedIn(session: AuthSession, recovery: boolean): AuthState {
  const meta = session.user.user_metadata as Record<string, unknown> | undefined;
  const name = [meta?.display_name, meta?.full_name, meta?.name].find((v) => typeof v === 'string');
  return {
    status: 'signedIn',
    userId: session.user.id,
    email: session.user.email ?? null,
    displayName: typeof name === 'string' ? name : null,
    recovery,
    sessionExpired: false,
  };
}

export interface AuthProviderProps {
  children: ReactNode;
  /** Defaults to the app's Supabase client; tests pass a fake. */
  client?: FullAuthClient;
  storage?: AsyncKeyValueStorage;
  openAuthSession?: OpenAuthSession;
  redirectTo?: string;
}

/**
 * Who is signed in. The first answer comes from the session in secure storage, with no network (doc 03
 * screen 1), so an expired session opens the app on local data when offline. Supabase's own events then
 * confirm it: only a real sign-out or a refresh token the server rejects signs the user out; a failed
 * refresh because the phone is offline does not.
 */
export function AuthProvider({
  children,
  client,
  storage = secureStorage,
  openAuthSession = openInBrowser,
  redirectTo,
}: AuthProviderProps) {
  const [state, setState] = useState<AuthState>({ status: 'loading' });
  // Once an auth event has decided the state, the slower stored-session read must not overwrite it.
  const decided = useRef(false);
  // Set while the person's own sign-out runs, to tell it from a session the server rejected.
  const explicitSignOut = useRef(false);
  const authClient = useMemo<FullAuthClient>(
    () => client ?? (getSupabase().auth as FullAuthClient),
    [client],
  );
  const redirect = useMemo(() => redirectTo ?? authRedirectUrl(), [redirectTo]);

  const api = useMemo(
    () => createAuthApi({ client: authClient, redirectTo: redirect, openAuthSession }),
    [authClient, redirect, openAuthSession],
  );

  useEffect(() => {
    let cancelled = false;
    void readStoredUser(storage, AUTH_STORAGE_KEY).then((user) => {
      if (cancelled || decided.current) return;
      setState(
        user
          ? {
              status: 'signedIn',
              userId: user.userId,
              email: user.email,
              displayName: user.displayName,
              recovery: false,
              sessionExpired: false,
            }
          : { status: 'signedOut' },
      );
    });

    const { data } = authClient.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        decided.current = true;
        // A sign-out nobody asked for (the refresh token was revoked or rejected) keeps the person in the app on
        // local data with a "sign in again" banner, so nothing is lost; signing back in resumes the outbox.
        const chosen = explicitSignOut.current;
        setState((prev) =>
          !chosen && prev.status === 'signedIn'
            ? { ...prev, sessionExpired: true }
            : { status: 'signedOut' },
        );
      } else if (event === 'PASSWORD_RECOVERY' && session) {
        decided.current = true;
        setState(toSignedIn(session, true));
      } else if (session) {
        decided.current = true;
        // A refresh or profile update must not cancel a reset the user is in the middle of.
        setState((prev) =>
          toSignedIn(session, prev.status === 'signedIn' && prev.recovery && event !== 'SIGNED_IN'),
        );
      } else if (event === 'INITIAL_SESSION') {
        // No usable session was returned. If the stored read found a user, keep them (offline refresh failure);
        // otherwise they are signed out.
        setState((prev) => (prev.status === 'loading' ? { status: 'signedOut' } : prev));
      }
    });

    // supabase-js asks React Native apps to run the refresh timer only while the app is in the foreground.
    const apply = (s: string) => {
      if (s === 'background' || s === 'inactive') void authClient.stopAutoRefresh();
      else void authClient.startAutoRefresh();
    };
    apply(AppState.currentState ?? 'active');
    const appSub = AppState.addEventListener('change', apply);

    return () => {
      cancelled = true;
      data.subscription.unsubscribe();
      appSub.remove();
    };
  }, [authClient, storage]);

  const finishRecovery = useCallback(
    () => setState((prev) => (prev.status === 'signedIn' ? { ...prev, recovery: false } : prev)),
    [],
  );

  const signOut = useCallback(async () => {
    explicitSignOut.current = true;
    try {
      return await api.signOut();
    } finally {
      explicitSignOut.current = false;
    }
  }, [api]);

  const value = useMemo(
    () => ({ state, api, finishRecovery, signOut }),
    [state, api, finishRecovery, signOut],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>');
  return value;
}

/** The signed-in user. Only call below the app gate. */
export function useSignedInUser() {
  const { state } = useAuth();
  if (state.status !== 'signedIn') throw new Error('useSignedInUser used while signed out');
  return state;
}

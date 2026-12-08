import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { createProfileRemote } from '@/services/profileRemote';
import { storage as defaultStorage, type KeyValueStore } from '@/services/storage';
import { getSupabase } from '@/services/supabase';
import { useAuth } from '@/features/auth/AuthProvider';
import type { OnboardingStatus } from '@/features/auth/gate';
import {
  completeOnboarding,
  flushPendingOnboarding,
  resolveOnboarding,
  type ProfileRemote,
} from './onboardingStatus';

interface OnboardingContextValue {
  status: OnboardingStatus;
  /** Mark onboarding done (screen 8) and let the gate open the app. */
  complete(): Promise<void>;
}

const OnboardingContext = createContext<OnboardingContextValue | null>(null);

export function OnboardingProvider({
  children,
  remote,
  kv = defaultStorage,
}: {
  children: ReactNode;
  /** Defaults to the user's profile row on Supabase; tests pass a fake. */
  remote?: ProfileRemote;
  kv?: KeyValueStore;
}) {
  const { state } = useAuth();
  const userId = state.status === 'signedIn' ? state.userId : null;
  const profile = useMemo(() => remote ?? createProfileRemote(getSupabase()), [remote]);
  const [answer, setAnswer] = useState<{ userId: string; status: OnboardingStatus } | null>(null);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    void resolveOnboarding(userId, kv, profile).then((status) => {
      if (!cancelled) setAnswer({ userId, status });
    });
    // A completion that could not be sent last time (offline) is sent now.
    void flushPendingOnboarding(userId, kv, profile);
    return () => {
      cancelled = true;
    };
  }, [userId, kv, profile]);

  const complete = useCallback(async () => {
    if (!userId) return;
    await completeOnboarding(userId, new Date(), kv, profile);
    setAnswer({ userId, status: 'complete' });
  }, [userId, kv, profile]);

  // An answer belongs to one user: after a switch of account the new user starts as unknown.
  const status: OnboardingStatus = userId && answer?.userId === userId ? answer.status : 'unknown';
  const value = useMemo(() => ({ status, complete }), [status, complete]);
  return <OnboardingContext.Provider value={value}>{children}</OnboardingContext.Provider>;
}

export function useOnboarding(): OnboardingContextValue {
  const value = useContext(OnboardingContext);
  if (!value) throw new Error('useOnboarding must be used inside <OnboardingProvider>');
  return value;
}

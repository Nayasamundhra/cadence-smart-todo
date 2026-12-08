/** Where the app should be, from who is signed in and whether onboarding is done (doc 03 screen 1). */
export type AuthState =
  | { status: 'loading' }
  | { status: 'signedOut' }
  | {
      status: 'signedIn';
      userId: string;
      email: string | null;
      displayName: string | null;
      /** True after the user opened a password-reset link: they must choose a new password first. */
      recovery: boolean;
      /** The server rejected the refresh token: the app keeps working on local data and asks to sign in again. */
      sessionExpired: boolean;
    };

export type OnboardingStatus = 'unknown' | 'incomplete' | 'complete';

export type Gate = 'splash' | 'auth' | 'recovery' | 'onboarding' | 'app';

export function resolveGate(auth: AuthState, onboarding: OnboardingStatus): Gate {
  if (auth.status === 'loading') return 'splash';
  if (auth.status === 'signedOut') return 'auth';
  if (auth.recovery) return 'recovery';
  if (onboarding === 'unknown') return 'splash';
  return onboarding === 'complete' ? 'app' : 'onboarding';
}

export const gateHref: Record<Gate, string> = {
  splash: '/',
  auth: '/welcome',
  recovery: '/reset-password',
  onboarding: '/intro',
  app: '/today',
};

import { useOnboarding } from '@/features/onboarding/OnboardingProvider';
import { useAuth } from './AuthProvider';
import { resolveGate, type Gate } from './gate';

/** Which part of the app the person may be in right now. */
export function useGate(): Gate {
  const { state } = useAuth();
  const { status } = useOnboarding();
  return resolveGate(state, status);
}

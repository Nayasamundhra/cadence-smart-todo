import { Redirect } from 'expo-router';
import { gateHref } from '@/features/auth/gate';
import { SplashScreen } from '@/features/auth/SplashScreen';
import { useGate } from '@/features/auth/useGate';

/** The gate (doc 03 screen 1): sends the person to sign-in, the password reset, onboarding or Today. */
export default function Index() {
  const gate = useGate();
  if (gate === 'splash') return <SplashScreen />;
  return <Redirect href={gateHref[gate] as never} />;
}

import { useEffect, useState, type ReactNode } from 'react';
import { Stack, useRootNavigationState, useRouter } from 'expo-router';
import { AppDataGate } from '@/data/AppDataGate';
import { startAppTriggers } from '@/services/appTriggers';
import { createAppTransport } from '@/services/appTransport';
import { useAuth } from './AuthProvider';
import { gateHref, type Gate } from './gate';
import { SplashScreen } from './SplashScreen';
import { useGate } from './useGate';

/**
 * The route tree, guarded by the gate (doc 03 screen 1). Each group is reachable only in its own state; the
 * data layer (the user's database and the sync engine) is open for onboarding and the app, so the preferences
 * screen writes through the repositories like any other.
 */
/** Remembers the last state so a change can be told from the first answer. */
class GateTracker {
  private resolved = false;
  private last: Gate;
  constructor(initial: Gate) {
    this.last = initial;
  }
  /** True when the state changed since the last call (never for the very first answer). */
  changed(gate: Gate): boolean {
    if (!this.resolved) {
      this.resolved = true;
      this.last = gate;
      return false;
    }
    const moved = this.last !== gate;
    this.last = gate;
    return moved;
  }
}

/**
 * Moves to the new state's home when the state changes. It lives inside the tree that holds the navigator, so
 * it also runs after the data gate ("Getting your tasks…") finishes and the navigator first appears. The very
 * first answer keeps whatever URL the app was opened with (a deep link).
 */
function GateNavigator({ gate, tracker }: { gate: Gate; tracker: GateTracker }) {
  const router = useRouter();
  const navReady = Boolean(useRootNavigationState()?.key);
  useEffect(() => {
    if (!navReady) return;
    if (tracker.changed(gate)) router.replace(gateHref[gate] as never);
  }, [gate, navReady, router, tracker]);
  return null;
}

export function GatedStack({ gate, tracker }: { gate: Gate; tracker: GateTracker }) {
  return (
    <>
      <GateNavigator gate={gate} tracker={tracker} />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="auth/callback" />
        <Stack.Protected guard={gate === 'auth'}>
          <Stack.Screen name="(auth)" />
        </Stack.Protected>
        <Stack.Protected guard={gate === 'recovery'}>
          <Stack.Screen name="reset-password" />
        </Stack.Protected>
        <Stack.Protected guard={gate === 'onboarding'}>
          <Stack.Screen name="(onboarding)" />
        </Stack.Protected>
        <Stack.Protected guard={gate === 'app'}>
          <Stack.Screen name="(app)" />
        </Stack.Protected>
      </Stack>
    </>
  );
}

function withData(userId: string, children: ReactNode) {
  return (
    <AppDataGate
      key={userId}
      userId={userId}
      createTransport={createAppTransport}
      startTriggers={startAppTriggers}
    >
      {children}
    </AppDataGate>
  );
}

export function SessionShell() {
  const gate = useGate();
  const { state } = useAuth();
  const [tracker] = useState(() => new GateTracker(gate));

  if (gate === 'splash') return <SplashScreen />;
  const stack = <GatedStack gate={gate} tracker={tracker} />;
  if ((gate === 'onboarding' || gate === 'app') && state.status === 'signedIn') {
    return withData(state.userId, stack);
  }
  return stack;
}

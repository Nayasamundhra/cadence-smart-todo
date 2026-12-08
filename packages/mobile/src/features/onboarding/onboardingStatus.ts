import type { KeyValueStore } from '@/services/storage';
import type { OnboardingStatus } from '@/features/auth/gate';
import type { ProfileRemote } from '@/services/profileRemote';

export type { ProfileRemote };

const doneKey = (userId: string) => `onboarded.${userId}`;
const pendingKey = (userId: string) => `onboarded.pending.${userId}`;

/**
 * Answers the gate's question without waiting on the network when it can: a flag on this device (per user)
 * means done. With no flag the profile is read once. If that read fails the app opens (doc 03 screen 1: never
 * block on the network) and the flag stays unset, so the next start asks again.
 */
export async function resolveOnboarding(
  userId: string,
  kv: KeyValueStore,
  remote: ProfileRemote,
): Promise<OnboardingStatus> {
  if (kv.getBoolean(doneKey(userId))) return 'complete';
  const at = await remote.fetchCompletedAt(userId);
  if (at === 'error') return 'complete';
  if (at === null) return 'incomplete';
  kv.setBoolean(doneKey(userId), true);
  return 'complete';
}

/** Records completion on this device first, then on the server; if the server is unreachable it is retried later. */
export async function completeOnboarding(
  userId: string,
  now: Date,
  kv: KeyValueStore,
  remote: ProfileRemote,
): Promise<void> {
  kv.setBoolean(doneKey(userId), true);
  const iso = now.toISOString();
  kv.setString(pendingKey(userId), iso);
  if (await remote.setCompletedAt(userId, iso)) kv.remove(pendingKey(userId));
}

/** Sends a completion that could not be sent earlier. Safe to call on every start. */
export async function flushPendingOnboarding(
  userId: string,
  kv: KeyValueStore,
  remote: ProfileRemote,
): Promise<void> {
  const iso = kv.getString(pendingKey(userId));
  if (!iso) return;
  if (await remote.setCompletedAt(userId, iso)) kv.remove(pendingKey(userId));
}

/** Forget this device's answer for a user (sign-out with "remove data from this device"). */
export function forgetOnboarding(userId: string, kv: KeyValueStore): void {
  kv.remove(doneKey(userId));
  kv.remove(pendingKey(userId));
}

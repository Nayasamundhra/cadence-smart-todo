import type { SupabaseClient } from '@supabase/supabase-js';

/** The server side of "has this user finished onboarding": `profiles.onboarding_completed_at` (doc 05, doc 06). */
export interface ProfileRemote {
  /** The timestamp, `null` if not completed, or `'error'` if it could not be read (offline, timeout). */
  fetchCompletedAt(userId: string): Promise<string | null | 'error'>;
  /** True if the server accepted the update. */
  setCompletedAt(userId: string, iso: string): Promise<boolean>;
}

const TIMEOUT_MS = 4_000;

/**
 * `profiles` is one of the few tables the app reads and updates directly (doc 06 6.1): it is not a synced table.
 * Only `onboarding_completed_at` is touched here.
 */
export function createProfileRemote(
  client: SupabaseClient,
  timeoutMs: number = TIMEOUT_MS,
): ProfileRemote {
  const withTimeout = <T>(run: (signal: AbortSignal) => PromiseLike<T>): Promise<T> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    return Promise.resolve(run(controller.signal)).finally(() => clearTimeout(timer));
  };
  return {
    async fetchCompletedAt(userId) {
      try {
        const { data, error } = await withTimeout((signal) =>
          client
            .from('profiles')
            .select('onboarding_completed_at')
            .eq('id', userId)
            .abortSignal(signal)
            .maybeSingle(),
        );
        if (error) return 'error';
        // No profile row (the trigger has not run yet) counts as not completed.
        return (
          (data as { onboarding_completed_at: string | null } | null)?.onboarding_completed_at ??
          null
        );
      } catch {
        return 'error';
      }
    },
    async setCompletedAt(userId, iso) {
      try {
        const { error } = await withTimeout((signal) =>
          client
            .from('profiles')
            .update({ onboarding_completed_at: iso })
            .eq('id', userId)
            .abortSignal(signal),
        );
        return !error;
      } catch {
        return false;
      }
    },
  };
}

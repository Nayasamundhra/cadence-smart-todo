import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { env } from '@/lib/env';
import { secureStorage } from './secureStorage';
import { installWebCrypto } from './webCrypto';

/** The key the session is stored under. Fixed so the app can read the stored user offline (see features/auth/storedSession). */
export const AUTH_STORAGE_KEY = 'cadence-auth';

let client: SupabaseClient | null = null;

/** True when the build has the Supabase URL and anon key. Without them the app shows a configuration message. */
export const isBackendConfigured: boolean = Boolean(
  env.EXPO_PUBLIC_SUPABASE_URL && env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
);

/**
 * The one Supabase client. Only the URL and the anon key are used (CLAUDE.md rule 3). Sessions are kept in
 * secure storage and refreshed by the client; the auth provider starts and stops the refresh timer with the
 * app's foreground state, as supabase-js recommends for React Native.
 */
export function getSupabase(): SupabaseClient {
  if (client) return client;
  const url = env.EXPO_PUBLIC_SUPABASE_URL;
  const anonKey = env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error(
      'Supabase is not configured (EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_ANON_KEY).',
    );
  }
  // PKCE needs WebCrypto, which Hermes lacks (see webCrypto.ts); install it before the first client exists.
  installWebCrypto();
  client = createClient(url, anonKey, {
    auth: {
      storage: secureStorage,
      storageKey: AUTH_STORAGE_KEY,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      flowType: 'pkce',
    },
  });
  return client;
}

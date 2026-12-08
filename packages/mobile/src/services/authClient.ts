import type { Session, SupabaseClient } from '@supabase/supabase-js';

/**
 * Supabase's types for the auth screens and providers. Features never import `@supabase/supabase-js`
 * themselves (CLAUDE.md rule 1); anything that must name its types goes through this file.
 */
export type AuthSession = Session;

/** The slice of `supabase.auth` the sign-in, sign-up and reset flows call. */
export type AuthClient = Pick<
  SupabaseClient['auth'],
  | 'signUp'
  | 'signInWithPassword'
  | 'signInWithOAuth'
  | 'resend'
  | 'resetPasswordForEmail'
  | 'updateUser'
  | 'exchangeCodeForSession'
  | 'signOut'
>;

/** Everything the auth provider needs: those calls plus session events and the refresh timer. */
export type FullAuthClient = AuthClient &
  Pick<SupabaseClient['auth'], 'onAuthStateChange' | 'startAutoRefresh' | 'stopAutoRefresh'>;

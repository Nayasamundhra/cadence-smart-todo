import type { AuthClient } from '@/services/authClient';
import { mapAuthError, type AuthFailure } from './authErrors';
import { parseAuthUrl } from './authUrl';

export type Result<T = void> =
  ({ ok: true } & (T extends void ? object : { value: T })) | { ok: false; failure: AuthFailure };
export type OAuthProvider = 'apple' | 'google';

export type { AuthClient };

/** Opens the system browser for a provider and resolves with the redirect URL, or null if the user closed it. */
export type OpenAuthSession = (url: string, redirectTo: string) => Promise<string | null>;

export interface AuthApiOptions {
  client: AuthClient;
  /** Deep link the browser and the emails return to, for example `cadence://auth/callback`. */
  redirectTo: string;
  openAuthSession: OpenAuthSession;
}

const fail = (failure: AuthFailure): { ok: false; failure: AuthFailure } => ({
  ok: false,
  failure,
});
const ok = { ok: true } as const;

export function createAuthApi({ client, redirectTo, openAuthSession }: AuthApiOptions) {
  /** Redirect codes are single-use; the same URL can arrive twice (browser result and deep link on Android). */
  const handledCodes = new Set<string>();

  async function completeFromUrl(url: string): Promise<Result> {
    const parsed = parseAuthUrl(url);
    if (parsed.kind === 'none') return fail('unknown');
    if (parsed.kind === 'error') {
      return fail(/expired|invalid/i.test(parsed.description ?? '') ? 'link_expired' : 'unknown');
    }
    if (handledCodes.has(parsed.code)) return ok;
    handledCodes.add(parsed.code);
    try {
      const { error } = await client.exchangeCodeForSession(parsed.code);
      if (error) {
        handledCodes.delete(parsed.code);
        return fail(mapAuthError(error));
      }
      return ok;
    } catch (error) {
      handledCodes.delete(parsed.code);
      return fail(mapAuthError(error));
    }
  }

  return {
    completeFromUrl,

    /** Creates the account. Email confirmation is required (doc 03 screen 3), so success means "check your email". */
    async signUp(input: { name: string; email: string; password: string }): Promise<Result> {
      try {
        const { data, error } = await client.signUp({
          email: input.email.trim(),
          password: input.password,
          options: { data: { name: input.name.trim() }, emailRedirectTo: redirectTo },
        });
        if (error) return fail(mapAuthError(error));
        // With confirmations on, signing up an address that already has an account is not an error (so
        // addresses cannot be probed); the user comes back with no identities.
        if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
          return fail('email_taken');
        }
        return ok;
      } catch (error) {
        return fail(mapAuthError(error));
      }
    },

    async signIn(email: string, password: string): Promise<Result> {
      try {
        const { error } = await client.signInWithPassword({ email: email.trim(), password });
        return error ? fail(mapAuthError(error)) : ok;
      } catch (error) {
        return fail(mapAuthError(error));
      }
    },

    async resendVerification(email: string): Promise<Result> {
      try {
        const { error } = await client.resend({
          type: 'signup',
          email: email.trim(),
          options: { emailRedirectTo: redirectTo },
        });
        return error ? fail(mapAuthError(error)) : ok;
      } catch (error) {
        return fail(mapAuthError(error));
      }
    },

    /** Always "ok" unless the request could not be made, so the screen never reveals whether an account exists. */
    async requestPasswordReset(email: string): Promise<Result> {
      try {
        const { error } = await client.resetPasswordForEmail(email.trim(), { redirectTo });
        if (!error) return ok;
        const failure = mapAuthError(error);
        return failure === 'offline' || failure === 'rate_limited' ? fail(failure) : ok;
      } catch (error) {
        return fail(mapAuthError(error));
      }
    },

    async updatePassword(password: string): Promise<Result> {
      try {
        const { error } = await client.updateUser({ password });
        return error ? fail(mapAuthError(error)) : ok;
      } catch (error) {
        return fail(mapAuthError(error));
      }
    },

    /** Apple and Google through the browser (web OAuth flow, PKCE), on both platforms. */
    async signInWithProvider(provider: OAuthProvider): Promise<Result> {
      try {
        const { data, error } = await client.signInWithOAuth({
          provider,
          options: { redirectTo, skipBrowserRedirect: true },
        });
        if (error) return fail(mapAuthError(error));
        if (!data?.url) return fail('provider_unavailable');
        const returned = await openAuthSession(data.url, redirectTo);
        if (returned === null) return fail('cancelled');
        return completeFromUrl(returned);
      } catch (error) {
        return fail(mapAuthError(error));
      }
    },

    async signOut(): Promise<Result> {
      try {
        // `local` ends this device's session only; other devices stay signed in.
        const { error } = await client.signOut({ scope: 'local' });
        return error ? fail(mapAuthError(error)) : ok;
      } catch (error) {
        return fail(mapAuthError(error));
      }
    },
  };
}

export type AuthApi = ReturnType<typeof createAuthApi>;

import { createAuthApi, type AuthClient } from './authApi';

const REDIRECT = 'cadence://auth/callback';
const authError = (code: string, status = 400) => ({
  code,
  status,
  name: 'AuthApiError',
  message: code,
});

function setup(overrides: Partial<Record<keyof AuthClient, jest.Mock>> = {}) {
  const client = {
    signUp: jest.fn().mockResolvedValue({ data: { user: { identities: [{}] } }, error: null }),
    signInWithPassword: jest.fn().mockResolvedValue({ data: {}, error: null }),
    signInWithOAuth: jest
      .fn()
      .mockResolvedValue({ data: { url: 'https://idp/auth' }, error: null }),
    resend: jest.fn().mockResolvedValue({ error: null }),
    resetPasswordForEmail: jest.fn().mockResolvedValue({ error: null }),
    updateUser: jest.fn().mockResolvedValue({ error: null }),
    exchangeCodeForSession: jest.fn().mockResolvedValue({ error: null }),
    signOut: jest.fn().mockResolvedValue({ error: null }),
    ...overrides,
  };
  const openAuthSession = jest.fn().mockResolvedValue(`${REDIRECT}?code=c1`);
  const api = createAuthApi({
    client: client as unknown as AuthClient,
    redirectTo: REDIRECT,
    openAuthSession,
  });
  return { api, client, openAuthSession };
}

describe('auth api', () => {
  it('sign up sends the name as metadata, the redirect, and a trimmed email', async () => {
    const { api, client } = setup();
    expect(
      await api.signUp({ name: ' Ada ', email: ' a@b.co ', password: 'longenoughpw' }),
    ).toEqual({ ok: true });
    expect(client.signUp).toHaveBeenCalledWith({
      email: 'a@b.co',
      password: 'longenoughpw',
      options: { data: { name: 'Ada' }, emailRedirectTo: REDIRECT },
    });
  });

  it('sign up reports an existing account, whether the server errors or hides it', async () => {
    const hidden = setup({
      signUp: jest.fn().mockResolvedValue({ data: { user: { identities: [] } }, error: null }),
    });
    expect(
      await hidden.api.signUp({ name: 'A', email: 'a@b.co', password: 'longenoughpw' }),
    ).toEqual({ ok: false, failure: 'email_taken' });
    const loud = setup({
      signUp: jest
        .fn()
        .mockResolvedValue({ data: {}, error: authError('user_already_exists', 422) }),
    });
    expect(await loud.api.signUp({ name: 'A', email: 'a@b.co', password: 'longenoughpw' })).toEqual(
      { ok: false, failure: 'email_taken' },
    );
  });

  it('sign in maps wrong password, unverified email and offline', async () => {
    for (const [error, failure] of [
      [authError('invalid_credentials'), 'invalid_credentials'],
      [authError('email_not_confirmed'), 'email_not_confirmed'],
      [{ name: 'AuthRetryableFetchError', status: 0, message: 'fetch failed' }, 'offline'],
    ] as const) {
      const { api } = setup({
        signInWithPassword: jest.fn().mockResolvedValue({ data: {}, error }),
      });
      expect(await api.signIn('a@b.co', 'x')).toEqual({ ok: false, failure });
    }
    const thrown = setup({
      signInWithPassword: jest.fn().mockRejectedValue(new TypeError('Network request failed')),
    });
    expect(await thrown.api.signIn('a@b.co', 'x')).toEqual({ ok: false, failure: 'unknown' });
  });

  it('password reset hides whether the account exists, but reports offline and rate limits', async () => {
    const missing = setup({
      resetPasswordForEmail: jest
        .fn()
        .mockResolvedValue({ error: authError('user_not_found', 404) }),
    });
    expect(await missing.api.requestPasswordReset('a@b.co')).toEqual({ ok: true });
    const offline = setup({
      resetPasswordForEmail: jest
        .fn()
        .mockResolvedValue({ error: { status: 0, name: 'AuthRetryableFetchError' } }),
    });
    expect(await offline.api.requestPasswordReset('a@b.co')).toEqual({
      ok: false,
      failure: 'offline',
    });
    const limited = setup({
      resetPasswordForEmail: jest
        .fn()
        .mockResolvedValue({ error: authError('over_email_send_rate_limit', 429) }),
    });
    expect(await limited.api.requestPasswordReset('a@b.co')).toEqual({
      ok: false,
      failure: 'rate_limited',
    });
  });

  it('provider sign-in opens the browser then exchanges the code once', async () => {
    const { api, client, openAuthSession } = setup();
    expect(await api.signInWithProvider('google')).toEqual({ ok: true });
    expect(client.signInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: { redirectTo: REDIRECT, skipBrowserRedirect: true },
    });
    expect(openAuthSession).toHaveBeenCalledWith('https://idp/auth', REDIRECT);
    expect(client.exchangeCodeForSession).toHaveBeenCalledWith('c1');
    // The same redirect arriving again as a deep link (Android) must not exchange a second time.
    expect(await api.completeFromUrl(`${REDIRECT}?code=c1`)).toEqual({ ok: true });
    expect(client.exchangeCodeForSession).toHaveBeenCalledTimes(1);
  });

  it('provider sign-in: closing the browser is a cancel, a missing provider is unavailable', async () => {
    const closed = setup();
    closed.openAuthSession.mockResolvedValue(null);
    expect(await closed.api.signInWithProvider('apple')).toEqual({
      ok: false,
      failure: 'cancelled',
    });
    expect(closed.client.exchangeCodeForSession).not.toHaveBeenCalled();
    const off = setup({
      signInWithOAuth: jest
        .fn()
        .mockResolvedValue({ data: {}, error: authError('provider_disabled') }),
    });
    expect(await off.api.signInWithProvider('google')).toEqual({
      ok: false,
      failure: 'provider_unavailable',
    });
  });

  it('a failed exchange can be retried with the same code', async () => {
    const exchange = jest
      .fn()
      .mockResolvedValueOnce({ error: { status: 0, name: 'AuthRetryableFetchError' } })
      .mockResolvedValue({ error: null });
    const { api } = setup({ exchangeCodeForSession: exchange });
    expect(await api.completeFromUrl(`${REDIRECT}?code=c2`)).toEqual({
      ok: false,
      failure: 'offline',
    });
    expect(await api.completeFromUrl(`${REDIRECT}?code=c2`)).toEqual({ ok: true });
    expect(exchange).toHaveBeenCalledTimes(2);
  });

  it('an expired email link reports link_expired and a bare URL is unknown', async () => {
    const { api } = setup();
    expect(
      await api.completeFromUrl(
        `${REDIRECT}?error=access_denied&error_description=Email+link+is+invalid+or+has+expired`,
      ),
    ).toEqual({ ok: false, failure: 'link_expired' });
    expect(await api.completeFromUrl(REDIRECT)).toEqual({ ok: false, failure: 'unknown' });
  });

  it('sign out ends only this device', async () => {
    const { api, client } = setup();
    await api.signOut();
    expect(client.signOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  it('resend uses the signup type and the redirect', async () => {
    const { api, client } = setup();
    await api.resendVerification(' a@b.co ');
    expect(client.resend).toHaveBeenCalledWith({
      type: 'signup',
      email: 'a@b.co',
      options: { emailRedirectTo: REDIRECT },
    });
  });
});

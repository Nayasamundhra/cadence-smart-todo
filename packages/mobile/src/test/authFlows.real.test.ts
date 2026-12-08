import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, describe, expect, it } from 'vitest';
import { createAuthApi } from '@/features/auth/authApi';
import { randomId } from './syncWorld';

/**
 * The auth flows against a real local Supabase (`pnpm db:start`), driven through the same `createAuthApi` the
 * app uses: sign-up with required verification, the confirmation and reset links (PKCE), wrong password,
 * unverified email, an unreachable server. Emails are read from the local Mailpit inbox.
 * Run with `pnpm test:sync-real`.
 */

const REDIRECT = 'cadence://auth/callback';
const need = (n: string, v: string | undefined) => {
  if (!v) throw new Error(`${n} is not set; run this suite with pnpm test:sync-real`);
  return v;
};
const url = need('SUPABASE_URL', process.env.SUPABASE_URL);
const anonKey = need('SUPABASE_ANON_KEY', process.env.SUPABASE_ANON_KEY);
const admin = createClient(
  url,
  need('SUPABASE_SERVICE_ROLE_KEY', process.env.SUPABASE_SERVICE_ROLE_KEY),
  {
    auth: { persistSession: false, autoRefreshToken: false },
  },
);
const mailpit = process.env.MAILPIT_URL ?? 'http://127.0.0.1:54324';

function memoryStorage() {
  const m = new Map<string, string>();
  return {
    getItem: async (k: string) => m.get(k) ?? null,
    setItem: async (k: string, v: string) => void m.set(k, v),
    removeItem: async (k: string) => void m.delete(k),
  };
}

/** A fresh client with its own storage, as one phone has (the PKCE verifier lives in it). */
function phone(serverUrl = url) {
  const client: SupabaseClient = createClient(serverUrl, anonKey, {
    auth: {
      storage: memoryStorage(),
      flowType: 'pkce',
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  const api = createAuthApi({
    client: client.auth,
    redirectTo: REDIRECT,
    openAuthSession: async () => null,
  });
  return { client, api };
}

const createdEmails: string[] = [];
const newEmail = () => {
  const email = `auth-${randomId().slice(0, 8)}@example.test`;
  createdEmails.push(email);
  return email;
};
const PASSWORD = 'a-long-password-1';

/** The newest message to an address, with the first link in its body. */
async function latestLink(email: string, matching: RegExp): Promise<string> {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const list = (await (await fetch(`${mailpit}/api/v1/messages`)).json()) as {
      messages: { ID: string; To: { Address: string }[] }[];
    };
    for (const m of list.messages) {
      if (!m.To.some((t) => t.Address.toLowerCase() === email.toLowerCase())) continue;
      const full = (await (await fetch(`${mailpit}/api/v1/message/${m.ID}`)).json()) as {
        HTML: string;
        Text: string;
      };
      const body = `${full.HTML}\n${full.Text}`;
      const found = [...body.matchAll(/https?:\/\/[^\s"'<>]+/g)]
        .map((x) => x[0].replaceAll('&amp;', '&'))
        .find((l) => matching.test(l));
      if (found) return found;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`no email with a matching link for ${email}`);
}

/** Follow an email link the way the phone's browser does, stopping at the redirect into the app. */
async function followToApp(link: string): Promise<string> {
  const res = await fetch(link, { redirect: 'manual' });
  const location = res.headers.get('location');
  if (!location) throw new Error(`no redirect from ${link} (status ${res.status})`);
  return location;
}

afterAll(async () => {
  const { data } = await admin.auth.admin.listUsers({ perPage: 200 });
  for (const u of data?.users ?? []) {
    if (u.email && createdEmails.includes(u.email)) await admin.auth.admin.deleteUser(u.id);
  }
});

describe('auth against a real Supabase', () => {
  it('sign-up requires verification; the emailed link signs the person in and a profile with their name exists', async () => {
    const email = newEmail();
    const a = phone();
    expect(await a.api.signUp({ name: 'Ada Lovelace', email, password: PASSWORD })).toEqual({
      ok: true,
    });

    // Not verified yet: signing in is refused with the unverified-email failure.
    expect(await a.api.signIn(email, PASSWORD)).toEqual({
      ok: false,
      failure: 'email_not_confirmed',
    });
    expect((await a.client.auth.getSession()).data.session).toBeNull();

    const link = await latestLink(email, /\/auth\/v1\/verify/);
    const appUrl = await followToApp(link);
    expect(appUrl.startsWith(`${REDIRECT}?code=`)).toBe(true); // the redirect allow-list accepted the app scheme
    expect(await a.api.completeFromUrl(appUrl)).toEqual({ ok: true });

    const { data } = await a.client.auth.getSession();
    expect(data.session?.user.email).toBe(email);
    const profile = await admin
      .from('profiles')
      .select('display_name, onboarding_completed_at')
      .eq('id', data.session!.user.id)
      .single();
    expect(profile.data).toEqual({ display_name: 'Ada Lovelace', onboarding_completed_at: null });
  });

  it('the profile row can be read and its onboarding flag set by its owner, and only its owner', async () => {
    const email = newEmail();
    const a = phone();
    await a.api.signUp({ name: 'Grace', email, password: PASSWORD });
    await a.api.completeFromUrl(await followToApp(await latestLink(email, /\/auth\/v1\/verify/)));
    const id = (await a.client.auth.getSession()).data.session!.user.id;

    const now = new Date().toISOString();
    const own = await a.client
      .from('profiles')
      .update({ onboarding_completed_at: now })
      .eq('id', id)
      .select('onboarding_completed_at')
      .single();
    expect(own.error).toBeNull();
    expect(new Date(own.data!.onboarding_completed_at as string).toISOString()).toBe(now);

    // A second account sees nothing of the first one's profile.
    const other = newEmail();
    const b = phone();
    await b.api.signUp({ name: 'Other', email: other, password: PASSWORD });
    await b.api.completeFromUrl(await followToApp(await latestLink(other, /\/auth\/v1\/verify/)));
    const peek = await b.client.from('profiles').select('id').eq('id', id);
    expect(peek.data).toEqual([]);
    const poke = await b.client
      .from('profiles')
      .update({ onboarding_completed_at: null })
      .eq('id', id)
      .select();
    expect(poke.data).toEqual([]);
  });

  it('signing up an address that already has an account reports email_taken', async () => {
    const email = newEmail();
    const a = phone();
    await a.api.signUp({ name: 'First', email, password: PASSWORD });
    await a.api.completeFromUrl(await followToApp(await latestLink(email, /\/auth\/v1\/verify/)));
    expect(await phone().api.signUp({ name: 'Second', email, password: PASSWORD })).toEqual({
      ok: false,
      failure: 'email_taken',
    });
  });

  it('a wrong password and an unknown account look the same', async () => {
    const email = newEmail();
    const a = phone();
    await a.api.signUp({ name: 'Pw', email, password: PASSWORD });
    await a.api.completeFromUrl(await followToApp(await latestLink(email, /\/auth\/v1\/verify/)));
    await a.client.auth.signOut();
    expect(await a.api.signIn(email, 'not-the-password')).toEqual({
      ok: false,
      failure: 'invalid_credentials',
    });
    expect(await a.api.signIn(newEmail(), PASSWORD)).toEqual({
      ok: false,
      failure: 'invalid_credentials',
    });
    expect(await a.api.signIn(email, PASSWORD)).toEqual({ ok: true });
  });

  it('password reset: the link opens a recovery session, the new password works, the old one does not', async () => {
    const email = newEmail();
    const a = phone();
    await a.api.signUp({ name: 'Reset', email, password: PASSWORD });
    await a.api.completeFromUrl(await followToApp(await latestLink(email, /\/auth\/v1\/verify/)));
    await a.client.auth.signOut();

    const events: string[] = [];
    a.client.auth.onAuthStateChange((e) => void events.push(e));
    expect(await a.api.requestPasswordReset(email)).toEqual({ ok: true });
    const link = await latestLink(email, /\/auth\/v1\/verify.*type=recovery|type=recovery/);
    expect(await a.api.completeFromUrl(await followToApp(link))).toEqual({ ok: true });
    expect(events).toContain('PASSWORD_RECOVERY');

    expect(await a.api.updatePassword('another-long-password-2')).toEqual({ ok: true });
    await a.client.auth.signOut();
    expect(await a.api.signIn(email, PASSWORD)).toEqual({
      ok: false,
      failure: 'invalid_credentials',
    });
    expect(await a.api.signIn(email, 'another-long-password-2')).toEqual({ ok: true });
  });

  it('asking for a reset for an unknown address looks the same as for a real one', async () => {
    expect(await phone().api.requestPasswordReset(newEmail())).toEqual({ ok: true });
  });

  it('a link used twice, or opened on a phone that did not ask for it, is reported as expired', async () => {
    const email = newEmail();
    const a = phone();
    await a.api.signUp({ name: 'Twice', email, password: PASSWORD });
    const appUrl = await followToApp(await latestLink(email, /\/auth\/v1\/verify/));
    // Another phone has no PKCE verifier for this code.
    const stranger = await phone().api.completeFromUrl(appUrl);
    expect(stranger.ok).toBe(false);
    expect(await a.api.completeFromUrl(appUrl)).toEqual({ ok: true });
    // A fresh api object (a restarted app) trying the spent code again fails cleanly.
    const again = await createAuthApi({
      client: a.client.auth,
      redirectTo: REDIRECT,
      openAuthSession: async () => null,
    }).completeFromUrl(appUrl);
    expect(again.ok).toBe(false);
  });

  it('an unreachable server is reported as offline', async () => {
    const dead = phone('http://127.0.0.1:1');
    expect(await dead.api.signIn('a@b.co', 'x')).toEqual({ ok: false, failure: 'offline' });
    expect(await dead.api.requestPasswordReset('a@b.co')).toEqual({
      ok: false,
      failure: 'offline',
    });
    expect(await dead.api.signUp({ name: 'A', email: 'a@b.co', password: PASSWORD })).toEqual({
      ok: false,
      failure: 'offline',
    });
  });

  it('a provider that is not enabled: the browser page shows the server error, and closing it is a cancel', async () => {
    // signInWithOAuth only builds the authorize URL; the provider check happens when the browser opens it.
    const opened: string[] = [];
    const a = phone();
    const api = createAuthApi({
      client: a.client.auth,
      redirectTo: REDIRECT,
      openAuthSession: async (u) => {
        opened.push(u);
        return null;
      },
    });
    expect(await api.signInWithProvider('google')).toEqual({ ok: false, failure: 'cancelled' });
    const res = await fetch(opened[0]!, { redirect: 'manual' });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error_code: string }).error_code).toBe('validation_failed');
  });
});

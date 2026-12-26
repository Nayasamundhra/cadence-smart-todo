/**
 * Empties the end-to-end test account before a Maestro run, so data from an earlier run cannot confuse the next one.
 * It signs in as that account with the public key, so row-level security limits it to that account's own rows. The
 * workspace and the onboarding flag are kept. As a safeguard it refuses any address that is not at example.com.
 */
const url = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim().replace(/\/+$/, '');
const key = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim();
const email = process.env.E2E_EMAIL?.trim();
const password = process.env.E2E_PASSWORD;

function fail(message) {
  console.error(message);
  process.exit(1);
}

const missing = Object.entries({
  EXPO_PUBLIC_SUPABASE_URL: url,
  EXPO_PUBLIC_SUPABASE_ANON_KEY: key,
  E2E_EMAIL: email,
  E2E_PASSWORD: password,
})
  .filter(([, value]) => !value)
  .map(([name]) => name);
if (missing.length > 0) fail(`Missing: ${missing.join(', ')} (GitHub repository secrets).`);
if (!email.endsWith('@example.com')) fail('E2E_EMAIL must be a test address at example.com.');

const signIn = await fetch(`${url}/auth/v1/token?grant_type=password`, {
  method: 'POST',
  headers: { apikey: key, 'content-type': 'application/json' },
  body: JSON.stringify({ email, password }),
});
if (!signIn.ok) {
  const body = await signIn.json().catch(() => ({}));
  fail(`Could not sign in as the test account: HTTP ${signIn.status} ${body.error_code ?? ''}`);
}
const { access_token: token } = await signIn.json();
const headers = { apikey: key, authorization: `Bearer ${token}` };

const profile = await fetch(`${url}/rest/v1/profiles?select=onboarding_completed_at`, { headers });
if (!profile.ok) fail(`Could not read the profile: HTTP ${profile.status}`);
const [row] = await profile.json();
if (!row?.onboarding_completed_at) fail('The test account has not finished onboarding.');

for (const table of ['tasks', 'saved_filters', 'projects', 'tags']) {
  const res = await fetch(`${url}/rest/v1/${table}?id=not.is.null`, { method: 'DELETE', headers });
  if (!res.ok) fail(`Could not empty ${table}: HTTP ${res.status}`);
}
console.log('The test account is ready.');

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { subscribeToSyncSignal } from '@/services/realtimeSignal';
import { randomId } from './syncWorld';

/**
 * The Realtime "pull now" signal against a real local Supabase: when one device pushes, another device of the
 * same account hears about it; a different account hears nothing. Run with `pnpm test:sync-real`.
 */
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
const noPersist = { auth: { persistSession: false, autoRefreshToken: false } };

const made: string[] = [];
async function account() {
  const email = `rt-${randomId().slice(0, 8)}@example.test`;
  const password = 'a-long-password-1';
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error) throw error;
  made.push(data.user.id);
  const device = async (): Promise<SupabaseClient> => {
    const c = createClient(url, anonKey, noPersist);
    const { error: e } = await c.auth.signInWithPassword({ email, password });
    if (e) throw e;
    return c;
  };
  return { userId: data.user.id, device };
}

const insertWorkspace = (name: string) => {
  const id = randomId();
  const now = new Date().toISOString();
  return {
    mutations: [
      {
        id: randomId(),
        table: 'workspaces',
        op: 'insert',
        rowId: id,
        data: {
          id,
          name,
          color: 'teal',
          icon: 'user',
          position: 'a0',
          archived_at: null,
          created_at: now,
          updated_at: now,
        },
        clientTs: now,
      },
    ],
  };
};

const waitFor = async (cond: () => boolean, ms = 8000) => {
  const end = Date.now() + ms;
  while (!cond() && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
  return cond();
};

afterAll(async () => {
  for (const id of made) await admin.auth.admin.deleteUser(id);
});

describe('Realtime signal', () => {
  let ada: Awaited<ReturnType<typeof account>>;
  let bob: Awaited<ReturnType<typeof account>>;
  beforeAll(async () => {
    ada = await account();
    bob = await account();
  });

  it("another device of the account is told to pull when a device pushes; someone else's device is not", async () => {
    const [phoneA, phoneB, strangerPhone] = [
      await ada.device(),
      await ada.device(),
      await bob.device(),
    ];
    let heardB = 0;
    let heardStranger = 0;
    const offB = subscribeToSyncSignal(phoneB, ada.userId, () => void heardB++);
    const offStranger = subscribeToSyncSignal(
      strangerPhone,
      bob.userId,
      () => void heardStranger++,
    );
    // Each subscription pulls once when it joins; wait for that, then count only what a push adds.
    expect(await waitFor(() => heardB >= 1 && heardStranger >= 1)).toBe(true);
    // A channel can re-join right after it first joins (each join pulls once, by design), so let the counts
    // stop changing before taking the baseline.
    let seen = `${heardB}:${heardStranger}`;
    for (let quiet = 0; quiet < 10;) {
      await new Promise((r) => setTimeout(r, 200));
      const now = `${heardB}:${heardStranger}`;
      quiet = now === seen ? quiet + 1 : 0;
      seen = now;
    }
    const baseB = heardB;
    const baseStranger = heardStranger;

    const push = await phoneA.rpc('sync_push', insertWorkspace('Realtime test'));
    expect(push.error).toBeNull();
    expect(await waitFor(() => heardB > baseB)).toBe(true);
    await new Promise((r) => setTimeout(r, 500));
    expect(heardStranger).toBe(baseStranger);

    offB();
    offStranger();
  });
});

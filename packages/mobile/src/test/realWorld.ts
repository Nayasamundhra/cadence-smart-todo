import { execFileSync } from 'node:child_process';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { SyncedTable } from '@cadence/shared';
import { createSupabaseTransport } from '@/services/syncTransport';
import { supabaseRpcClient } from '@/services/supabaseRpc';
import { FaultyTransport } from './fakeServer';
import { buildDevice, type Device } from './syncHarness';
import { randomId, type SyncWorld } from './syncWorld';

/**
 * A world backed by a real local Supabase (`pnpm db:start`): real Auth, real PostgREST, the real
 * `sync_push` / `sync_pull`. Each world creates a fresh confirmed user, signs one client in per device
 * (separate sessions, one account) and deletes the user at the end (their rows cascade away).
 * Needs SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY (see scripts/test-sync-real.mjs).
 */

type Row = Record<string, unknown>;

const required = (name: string, value: string | undefined): string => {
  if (!value) throw new Error(`${name} is not set; run this suite with pnpm test:sync-real`);
  return value;
};

const sqlQuote = (s: string) => `'${s.replaceAll("'", "''")}'`;

function psql(sql: string): void {
  execFileSync(
    'docker',
    [
      'exec',
      process.env.SUPABASE_DB_CONTAINER ?? 'supabase_db_cadence',
      'psql',
      '-U',
      'postgres',
      '-v',
      'ON_ERROR_STOP=1',
      '-c',
      sql,
    ],
    { encoding: 'utf8' },
  );
}

export async function createRealSyncWorld(): Promise<SyncWorld> {
  const url = required('SUPABASE_URL', process.env.SUPABASE_URL);
  const anonKey = required('SUPABASE_ANON_KEY', process.env.SUPABASE_ANON_KEY);
  const admin = createClient(
    url,
    required('SUPABASE_SERVICE_ROLE_KEY', process.env.SUPABASE_SERVICE_ROLE_KEY),
    {
      auth: { persistSession: false, autoRefreshToken: false },
    },
  );

  const email = `sync-${randomId()}@example.test`;
  const password = 'correct horse battery staple 1';
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error || !created.data.user) throw created.error ?? new Error('no user');
  const userId = created.data.user.id;

  const devices: Device[] = [];
  const clients: SupabaseClient[] = [];

  return {
    kind: 'real',
    server: {
      count: async (t: SyncedTable) => {
        const { count, error } = await admin
          .from(t)
          .select('id', { count: 'exact', head: true })
          .eq('user_id', userId);
        if (error) throw error;
        return count ?? 0;
      },
      get: async (t, id) => {
        const { data, error } = await admin.from(t).select('*').eq('id', id).maybeSingle();
        if (error) throw error;
        return (data ?? undefined) as Row | undefined;
      },
      live: async (t) => {
        const { data, error } = await admin
          .from(t)
          .select('*')
          .eq('user_id', userId)
          .is('deleted_at', null);
        if (error) throw error;
        return (data ?? []) as Row[];
      },
      seedTask: async (row, options) => {
        if (options?.stampMsAgo === undefined) {
          const { error } = await admin.from('tasks').insert({ ...row, user_id: userId });
          if (error) throw error;
          return;
        }
        // The trigger always stamps "now"; to backdate a row (a late commit) switch it off for one insert.
        const json = JSON.stringify({ ...row, user_id: userId });
        psql(
          `begin; alter table public.tasks disable trigger tasks_server_ts;
           insert into public.tasks select * from jsonb_populate_record(null::public.tasks,
             ${sqlQuote(json)}::jsonb || jsonb_build_object('server_updated_at', clock_timestamp() - interval '${options.stampMsAgo} milliseconds'));
           alter table public.tasks enable trigger tasks_server_ts; commit;`,
        );
      },
      purgeTombstones: async () => {
        psql(
          `delete from public.tasks where user_id = ${sqlQuote(userId)} and deleted_at is not null`,
        );
      },
    },

    async device(name, options) {
      const client = createClient(url, anonKey, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      });
      const signedIn = await client.auth.signInWithPassword({ email, password });
      if (signedIn.error) throw signedIn.error;
      clients.push(client);
      const transport = new FaultyTransport(createSupabaseTransport(supabaseRpcClient(client)));
      const device = await buildDevice({
        name,
        transport,
        userId,
        idPrefix: randomId().slice(0, 8),
        ...(options?.engine ? { engine: options.engine } : {}),
      });
      devices.push(device);
      return device;
    },

    later: async () => {
      await new Promise((r) => setTimeout(r, 25));
    },
    setDeviceClocks(iso) {
      for (const d of devices) d.setNow(iso);
    },
    newId: randomId,
    async closeAll() {
      for (const d of devices) d.close();
      await admin.auth.admin.deleteUser(userId);
    },
  };
}

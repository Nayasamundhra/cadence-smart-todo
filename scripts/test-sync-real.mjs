// Runs the real-server sync scenarios against the local Supabase stack (pnpm db:start must be running).
// Reads the local URL and keys from `supabase status` (they are the CLI's well-known local demo keys, not
// secrets) and passes them to Jest through the environment.
import { execFileSync, spawnSync } from 'node:child_process';

const status = JSON.parse(
  execFileSync('pnpm', ['exec', 'supabase', 'status', '-o', 'json'], {
    encoding: 'utf8',
    shell: true,
  })
    .split('\n')
    .filter((l) => l.trim().startsWith('{') || l.trim().startsWith('"') || l.trim().startsWith('}'))
    .join('\n'),
);

const env = {
  ...process.env,
  SUPABASE_URL: status.API_URL,
  SUPABASE_ANON_KEY: status.ANON_KEY,
  SUPABASE_SERVICE_ROLE_KEY: status.SERVICE_ROLE_KEY,
  MAILPIT_URL: status.MAILPIT_URL ?? process.env.MAILPIT_URL ?? 'http://127.0.0.1:54324',
};
const result = spawnSync(
  'pnpm',
  [
    '--filter',
    '@cadence/mobile',
    'exec',
    'vitest',
    'run',
    '--config',
    'vitest.real.config.mts',
    ...process.argv.slice(2),
  ],
  { stdio: 'inherit', env, shell: true },
);
process.exit(result.status ?? 1);

/**
 * Compares the synced-table registry (packages/shared/src/sync/tables.ts) with the columns of the local
 * Supabase database, so the SQL migrations and the registry cannot drift (doc 05 5.4).
 * Run after `pnpm db:start`:  pnpm db:check-registry
 */
import { execFileSync } from 'node:child_process';
import {
  pushableColumns,
  SERVER_ONLY_COLUMNS,
  SYNCED_TABLE_NAMES,
  TABLES,
} from '../packages/shared/src/sync/tables.ts';

const container = process.env.SUPABASE_DB_CONTAINER ?? 'supabase_db_cadence';
const sql = `select table_name, column_name, data_type, udt_name, is_nullable
  from information_schema.columns where table_schema = 'public' order by 1, ordinal_position`;
const out = execFileSync(
  'docker',
  ['exec', container, 'psql', '-U', 'postgres', '-At', '-F', '|', '-c', sql],
  {
    encoding: 'utf8',
  },
);

const toType = (dataType: string, udt: string): string => {
  if (dataType === 'ARRAY')
    return (
      { _text: 'text[]', _int2: 'integer[]', _int4: 'integer[]', _time: 'time[]' }[udt] ??
      `${udt}[]`
    );
  const map: Record<string, string> = {
    uuid: 'uuid',
    text: 'text',
    integer: 'integer',
    smallint: 'integer',
    bigint: 'integer',
    boolean: 'boolean',
    date: 'date',
    'time without time zone': 'time',
    'timestamp with time zone': 'timestamptz',
    jsonb: 'json',
  };
  return map[dataType] ?? dataType;
};

const db = new Map<string, Map<string, { type: string; nullable: boolean }>>();
for (const line of out.trim().split('\n')) {
  const [table, column, dataType, udt, nullable] = line.split('|') as [
    string,
    string,
    string,
    string,
    string,
  ];
  if (!db.has(table)) db.set(table, new Map());
  db.get(table)!.set(column, { type: toType(dataType, udt), nullable: nullable === 'YES' });
}

const problems: string[] = [];
for (const table of SYNCED_TABLE_NAMES) {
  const cols = db.get(table);
  if (!cols) {
    problems.push(`${table}: missing in the database`);
    continue;
  }
  const serverOnly = new Set(SERVER_ONLY_COLUMNS[table] ?? []);
  for (const [name, def] of Object.entries(TABLES[table].columns)) {
    const actual = cols.get(name);
    if (!actual) problems.push(`${table}.${name}: in the registry but not in the database`);
    else if (actual.type !== def.type)
      problems.push(`${table}.${name}: registry ${def.type}, database ${actual.type}`);
    else if (actual.nullable !== def.nullable)
      problems.push(
        `${table}.${name}: nullable registry ${def.nullable}, database ${actual.nullable}`,
      );
  }
  for (const name of cols.keys()) {
    if (!(name in TABLES[table].columns) && !serverOnly.has(name))
      problems.push(`${table}.${name}: in the database but not in the registry`);
  }
}

// The sync_push column whitelist (doc 05 5.3) must be exactly the registry's pushable columns.
const wlJson = execFileSync(
  'docker',
  ['exec', container, 'psql', '-U', 'postgres', '-At', '-c', 'select public.sync_whitelist()'],
  { encoding: 'utf8' },
);
const whitelist = JSON.parse(wlJson.trim()) as Record<string, string[]>;
const serverOnlyDb = execFileSync(
  'docker',
  [
    'exec',
    container,
    'psql',
    '-U',
    'postgres',
    '-At',
    '-c',
    "select string_agg(t || '.' || c, ',') from (values ('reminders'), ('tasks')) v(t), unnest(public.sync_server_only(v.t)) c",
  ],
  { encoding: 'utf8' },
).trim();
for (const table of SYNCED_TABLE_NAMES) {
  const want = [...pushableColumns(table)].sort().join(',');
  const have = [...(whitelist[table] ?? [])].sort().join(',');
  if (want !== have)
    problems.push(`${table}: sync_push whitelist differs from the registry (${have} vs ${want})`);
}
for (const name of Object.keys(whitelist)) {
  if (!SYNCED_TABLE_NAMES.includes(name as never))
    problems.push(`${name}: in the whitelist but not in the registry`);
}
const wantServerOnly = Object.entries(SERVER_ONLY_COLUMNS)
  .flatMap(([t, cols]) => (cols ?? []).map((c) => `${t}.${c}`))
  .join(',');
if (serverOnlyDb !== wantServerOnly)
  problems.push(
    `sync_server_only differs from SERVER_ONLY_COLUMNS (${serverOnlyDb} vs ${wantServerOnly})`,
  );

if (problems.length > 0) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`Registry matches the database (${SYNCED_TABLE_NAMES.length} tables).`);

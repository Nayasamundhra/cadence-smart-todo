import { drizzle } from 'drizzle-orm/expo-sqlite';
import { openDatabaseSync } from 'expo-sqlite';
import * as schema from './schema';
import type { AppDb } from './types';

/**
 * The one place the app opens its database (doc 04 4.7: keep opening in one module so SQLCipher could be
 * added later without touching callers). Phase 3 replaces the fixed name with `cadence-<userId>.db`.
 */
export const DEV_DATABASE_NAME = 'cadence-dev.db';

export function openAppDb(name: string = DEV_DATABASE_NAME): AppDb {
  const client = openDatabaseSync(name);
  client.execSync('PRAGMA journal_mode = WAL;'); // doc 04 4.10
  return drizzle(client, { schema }) as unknown as AppDb;
}

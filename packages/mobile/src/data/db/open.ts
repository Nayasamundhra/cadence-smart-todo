import { drizzle } from 'drizzle-orm/expo-sqlite';
import { deleteDatabaseSync, openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite';
import * as schema from './schema';
import type { AppDb } from './types';

/**
 * The one place the app opens (and deletes) its databases (doc 04 4.7: keep this in one module so SQLCipher
 * could be added later without touching callers). Each signed-in user has their own file, so signing out of
 * one account and into another never mixes data (doc 04 4.5, doc 08 scenario 15).
 */
export const userDatabaseName = (userId: string): string => `cadence-${userId}.db`;

const open = new Map<string, SQLiteDatabase>();

export function openAppDb(userId: string): AppDb {
  const name = userDatabaseName(userId);
  const client = open.get(name) ?? openDatabaseSync(name);
  if (!open.has(name)) {
    client.execSync('PRAGMA journal_mode = WAL;'); // doc 04 4.10
    open.set(name, client);
  }
  return drizzle(client, { schema }) as unknown as AppDb;
}

/** Close a user's database (sign-out). The file stays on the device. */
export function closeUserDb(userId: string): void {
  const name = userDatabaseName(userId);
  const client = open.get(name);
  if (!client) return;
  open.delete(name);
  try {
    client.closeSync();
  } catch {
    // Already closed: nothing to do.
  }
}

/** Close and delete a user's database file ("sign out anyway", "remove data from this device"). */
export function deleteUserDb(userId: string): void {
  closeUserDb(userId);
  try {
    deleteDatabaseSync(userDatabaseName(userId));
  } catch {
    // The file does not exist (never opened on this device).
  }
}

/**
 * A real SQLite database for Jest, built on Node's `node:sqlite`. It implements just the part of
 * expo-sqlite's `SQLiteDatabase` that drizzle-orm's expo driver calls, so repository tests run genuine
 * SQL, transactions and constraints against the same generated migrations the app ships.
 * Tests only: expo-sqlite itself is native and cannot load in Jest.
 */
import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/expo-sqlite';
import { migrate } from 'drizzle-orm/expo-sqlite/migrator';
import type { SQLiteDatabase } from 'expo-sqlite';
import { localMigrations } from '@/data/db/migrations.generated';
import * as schema from '@/data/db/schema';
import type { AppDb } from '@/data/db/types';

type Param = string | number | bigint | null | Uint8Array;

function wrap(stmt: StatementSync) {
  const returnsRows = stmt.columns().length > 0;
  return {
    executeSync(params: Param[] = []) {
      stmt.setReturnArrays(false);
      if (returnsRows) {
        return {
          changes: 0,
          lastInsertRowId: 0,
          getAllSync: () => stmt.all(...params),
          getFirstSync: () => stmt.get(...params) ?? null,
        };
      }
      const r = stmt.run(...params);
      return {
        changes: Number(r.changes),
        lastInsertRowId: Number(r.lastInsertRowid),
        getAllSync: () => [],
        getFirstSync: () => null,
      };
    },
    executeForRawResultSync(params: Param[] = []) {
      stmt.setReturnArrays(true);
      return {
        getAllSync: () => stmt.all(...params),
        getFirstSync: () => stmt.get(...params) ?? null,
      };
    },
    finalizeSync() {},
  };
}

export interface TestDb {
  db: AppDb;
  raw: DatabaseSync;
  close(): void;
}

/** A fresh in-memory database with every migration applied. */
/** An in-memory database with NO migrations applied: what `openAppDb` is mocked to return in Jest. */
export function openUnmigratedDb(): { db: AppDb; raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:');
  const client = {
    prepareSync: (sql: string) => wrap(raw.prepare(sql)),
    execSync: (sql: string) => raw.exec(sql),
    closeSync: () => raw.close(),
  } as unknown as SQLiteDatabase;
  return { db: drizzle(client, { schema }) as unknown as AppDb, raw };
}

/** A fresh in-memory database with every migration applied. */
export async function openTestDb(): Promise<TestDb> {
  const { db, raw } = openUnmigratedDb();
  await migrate(db as never, localMigrations as never);
  return { db, raw, close: () => raw.close() };
}

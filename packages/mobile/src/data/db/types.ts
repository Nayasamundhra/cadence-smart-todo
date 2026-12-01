import type { ExpoSQLiteDatabase } from 'drizzle-orm/expo-sqlite';
import type * as schema from './schema';

/** The app's database handle: Drizzle over expo-sqlite (synchronous), typed with the local schema. */
export type AppDb = ExpoSQLiteDatabase<typeof schema>;

/** The handle a repository function writes through: the database or an open transaction. */
export type DbOrTx = Parameters<Parameters<AppDb['transaction']>[0]>[0] | AppDb;

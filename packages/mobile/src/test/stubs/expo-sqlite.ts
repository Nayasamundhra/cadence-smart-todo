// Stand-in for the native `expo-sqlite` in the Node-run real-server suite (drizzle's expo driver imports it
// at load time, but these tests open databases through `node:sqlite`, see src/test/memoryDb.ts).
export const openDatabaseSync = (): never => {
  throw new Error('expo-sqlite is not available in Node');
};
export type SQLiteDatabase = unknown;

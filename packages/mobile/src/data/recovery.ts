import { File, Paths } from 'expo-file-system';
import { asc } from 'drizzle-orm';
import { outbox } from './db/schema';
import type { AppDb } from './db/types';

/**
 * Last-resort recovery for a local database that cannot be opened (doc 08 8.3). Before the file is thrown away,
 * the changes that had not reached the server are written to a debug file in the app's documents folder, so
 * nothing is lost silently. Returns the file's location, or null if there was nothing to save (or it could not be read).
 */
export function exportPendingChanges(db: AppDb, now: Date = new Date()): string | null {
  let rows: (typeof outbox.$inferSelect)[];
  try {
    rows = db.select().from(outbox).orderBy(asc(outbox.seq)).all();
  } catch {
    return null;
  }
  if (rows.length === 0) return null;
  const file = new File(
    Paths.document,
    `pending-changes-${now.toISOString().replaceAll(':', '-')}.json`,
  );
  file.create({ overwrite: true });
  file.writeSync(
    JSON.stringify(
      rows.map((r) => ({
        table: r.table_name,
        rowId: r.row_id,
        op: r.op,
        data: r.data ? (JSON.parse(r.data) as unknown) : null,
        clientTs: r.client_ts,
        quarantined: r.quarantined === 1,
      })),
      null,
      2,
    ),
  );
  return file.uri;
}

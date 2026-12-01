import type { SyncedTable } from '@cadence/shared';

/**
 * Tells live queries which tables changed. Repositories emit after every committed transaction (their
 * `onCommitted` hook); the sync engine will emit after it applies a pulled page. Using this instead of the
 * native SQLite change listener keeps one mechanism for the app and for tests.
 */
export type ChangeListener = (tables: ReadonlySet<SyncedTable>) => void;

export class ChangeBus {
  private readonly listeners = new Set<ChangeListener>();

  subscribe(listener: ChangeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit(tables: ReadonlySet<SyncedTable>): void {
    for (const l of [...this.listeners]) l(tables);
  }
}

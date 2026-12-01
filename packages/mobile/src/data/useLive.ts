import { useEffect, useMemo, useState } from 'react';
import type { SyncedTable } from '@cadence/shared';
import type { ChangeBus } from './changeBus';

/**
 * A live query: runs `run` synchronously on the first render (local data has no loading state, doc 02 2.8)
 * and again whenever one of `tables` changes. `run` reads the local database and must be cheap and pure.
 * Pass `deps` (JSON-serialisable: ids, strings, numbers) for anything `run` closes over.
 */
export function useLive<T>(
  bus: ChangeBus,
  tables: readonly SyncedTable[],
  run: () => T,
  deps: readonly unknown[] = [],
): T {
  const [version, setVersion] = useState(0);
  const key = tables.join(',');

  useEffect(() => {
    const watched = new Set(key.split(','));
    return bus.subscribe((changed) => {
      for (const t of changed) {
        if (watched.has(t)) {
          setVersion((v) => v + 1);
          return;
        }
      }
    });
  }, [bus, key]);

  const depsKey = JSON.stringify(deps);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => run(), [version, depsKey]);
}

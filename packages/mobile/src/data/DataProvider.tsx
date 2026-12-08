import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { localNowAt, type LocalNow } from '@cadence/shared';
import { ChangeBus } from './changeBus';
import type { AppDb } from './db/types';
import {
  createRepositories,
  DEV_USER_ID,
  type RepoContext,
  type Repositories,
} from './repositories';

/** Everything screens need from the data layer. Built once per signed-in user (Phase 3) or once for the dev bypass. */
export interface DataContextValue {
  db: AppDb;
  repos: Repositories;
  bus: ChangeBus;
  userId: string;
  timeZone: string;
  /** Pass to `useLive`-free code that needs "now" outside React state. */
  now(): Date;
}

const DataContext = createContext<DataContextValue | null>(null);

export interface DataEnvironment {
  db: AppDb;
  userId?: string;
  timeZone: () => string;
  newId: () => string;
  now?: () => Date;
  /** Called after every local write has committed (the sync engine uses it to schedule a push). */
  onLocalChange?: () => void;
}

/** Wire a database to repositories and a change bus. Used by the provider and by tests. */
export function createDataContext(env: DataEnvironment): DataContextValue {
  const bus = new ChangeBus();
  const now = env.now ?? (() => new Date());
  const ctx: RepoContext = {
    db: env.db,
    userId: env.userId ?? DEV_USER_ID,
    now,
    newId: env.newId,
    timeZone: env.timeZone,
    onCommitted: (tables) => {
      bus.emit(tables);
      env.onLocalChange?.();
    },
  };
  return {
    db: env.db,
    repos: createRepositories(ctx),
    bus,
    userId: ctx.userId,
    timeZone: env.timeZone(),
    now,
  };
}

export function DataProvider({
  value,
  children,
}: {
  value: DataContextValue;
  children: ReactNode;
}) {
  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

export function useData(): DataContextValue {
  const value = useContext(DataContext);
  if (!value) throw new Error('useData must be used inside <DataProvider>');
  return value;
}

export const useRepos = (): Repositories => useData().repos;

/**
 * The user's local day and time, refreshed every 30 seconds and when the app returns to the foreground, so
 * "Today" and overdue labels roll over without a restart.
 */
export function useLocalNow(): LocalNow {
  const { now, timeZone } = useData();
  const read = () => localNowAt(now(), timeZone);
  const [value, setValue] = useState(read);

  useEffect(() => {
    const tick = () =>
      setValue((prev) => {
        const next = localNowAt(now(), timeZone);
        return next.date === prev.date && next.time === prev.time ? prev : next;
      });
    const timer = setInterval(tick, 30_000);
    const sub = AppState.addEventListener('change', (s) => s === 'active' && tick());
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [now, timeZone]);

  return useMemo(() => value, [value]);
}

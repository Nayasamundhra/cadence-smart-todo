import { AppError, type SyncedTable } from '@cadence/shared';
import type { ZodType, z } from 'zod';
import type { AppDb } from '../db/types';

/**
 * Everything a repository needs from its environment. Passing it in (rather than reading globals) keeps
 * repositories testable with a fixed clock, counter ids and an in-memory database.
 */
export interface RepoContext {
  db: AppDb;
  /** The signed-in user. The dev bypass (Phase 2, no account) uses DEV_USER_ID. */
  userId: string;
  now(): Date;
  /** A new random UUID for a row or an outbox mutation. */
  newId(): string;
  /** IANA zone of the profile; "today" and `due_at` are computed in it. */
  timeZone(): string;
  /** Called once after a transaction commits, with the tables it changed (sync engine, notification scheduler). */
  onCommitted?(tables: ReadonlySet<SyncedTable>): void;
}

/** The user id used while there is no account (Phase 2 dev bypass). Phase 3 replaces it with the real one. */
export const DEV_USER_ID = '00000000-0000-4000-8000-000000000001';

/** Validate untrusted input and turn a failure into an AppError (CLAUDE.md rule 6). */
export function validate<S extends ZodType>(schema: S, value: unknown, what: string): z.output<S> {
  const result = schema.safeParse(value);
  if (!result.success) {
    const first = result.error.issues[0];
    const where = first && first.path.length > 0 ? ` (${first.path.join('.')})` : '';
    throw new AppError('validation_failed', `${what}: ${first?.message ?? 'invalid'}${where}`, {
      cause: result.error,
    });
  }
  return result.data;
}

export function notFound(what: string, id: string): AppError {
  return new AppError('not_found', `${what} ${id} was not found`);
}

export function invalid(message: string): AppError {
  return new AppError('validation_failed', message);
}

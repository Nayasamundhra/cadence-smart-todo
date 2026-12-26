import { AppError } from '@cadence/shared';

/** A sentence for the user from anything a repository can throw (doc 02 2.10: say what went wrong). */
export function errorMessage(error: unknown): string {
  if (error instanceof AppError) return error.message;
  return 'Something went wrong. Try again.';
}

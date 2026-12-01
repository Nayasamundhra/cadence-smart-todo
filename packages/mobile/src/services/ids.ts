import { randomUUID } from 'expo-crypto';

/** A new random UUID (v4) for a row or an outbox mutation. */
export function newId(): string {
  return randomUUID();
}

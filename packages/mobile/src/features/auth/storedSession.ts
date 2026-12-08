import type { AsyncKeyValueStorage } from '@/services/secureStorage';

/** What the app needs to open offline: who is signed in. Read from secure storage, never from the network. */
export interface StoredUser {
  userId: string;
  email: string | null;
  displayName: string | null;
}

/**
 * Reads the signed-in user straight from the stored session (doc 03 screen 1: the splash never waits on the
 * network). The session may hold an expired access token; that is fine here, since the client refreshes it
 * when it can and the app works from local data meanwhile.
 */
export async function readStoredUser(
  storage: AsyncKeyValueStorage,
  key: string,
): Promise<StoredUser | null> {
  let raw: string | null;
  try {
    raw = await storage.getItem(key);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const session = JSON.parse(raw) as {
      refresh_token?: unknown;
      user?: {
        id?: unknown;
        email?: unknown;
        user_metadata?: { display_name?: unknown; full_name?: unknown; name?: unknown };
      };
    };
    const user = session.user;
    if (typeof session.refresh_token !== 'string' || !user || typeof user.id !== 'string')
      return null;
    const meta = user.user_metadata ?? {};
    const name = [meta.display_name, meta.full_name, meta.name].find((v) => typeof v === 'string');
    return {
      userId: user.id,
      email: typeof user.email === 'string' ? user.email : null,
      displayName: typeof name === 'string' ? name : null,
    };
  } catch {
    return null;
  }
}

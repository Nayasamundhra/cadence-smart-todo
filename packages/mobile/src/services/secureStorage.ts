import * as SecureStore from 'expo-secure-store';

/**
 * Where the Supabase session lives (doc 04 4.7): the OS Keychain / Keystore through `expo-secure-store`.
 *
 * A session (access token, refresh token, user record) is several kilobytes, and I could not find a value
 * size limit stated in the installed `expo-secure-store` package; older versions warned at 2048 bytes on iOS.
 * Rather than rely on a number, a value is split into short chunks, each stored as its own item. That keeps
 * everything inside the Keychain/Keystore, with no extra encryption key to manage. (Doc 04 offers an AES key
 * plus MMKV as the alternative; chunking is simpler and stores nothing outside secure storage.)
 */

export interface SecureBackend {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

/** The shape supabase-js expects for `auth.storage`. */
export interface AsyncKeyValueStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

/** Characters per item. Even at 4 bytes per character this stays under 2048 bytes. */
export const CHUNK_CHARS = 500;

const countKey = (key: string) => `${key}.n`;
const chunkKey = (key: string, i: number) => `${key}.${i}`;

export function createChunkedStorage(
  backend: SecureBackend,
  chunkChars: number = CHUNK_CHARS,
): AsyncKeyValueStorage {
  async function readCount(key: string): Promise<number> {
    const raw = await backend.get(countKey(key));
    const n = raw === null ? 0 : Number(raw);
    return Number.isInteger(n) && n > 0 ? n : 0;
  }

  return {
    async getItem(key) {
      const n = await readCount(key);
      if (n === 0) return null;
      const parts: string[] = [];
      for (let i = 0; i < n; i += 1) {
        const part = await backend.get(chunkKey(key, i));
        // A missing chunk (an interrupted write) means the session is unusable: treat it as signed out.
        if (part === null) return null;
        parts.push(part);
      }
      return parts.join('');
    },

    async setItem(key, value) {
      const previous = await readCount(key);
      const chunks: string[] = [];
      for (let i = 0; i < value.length; i += chunkChars)
        chunks.push(value.slice(i, i + chunkChars));
      for (let i = 0; i < chunks.length; i += 1) await backend.set(chunkKey(key, i), chunks[i]!);
      // The count is written last: a reader never sees a count for chunks that are not all there yet.
      await backend.set(countKey(key), String(chunks.length));
      for (let i = chunks.length; i < previous; i += 1) await backend.remove(chunkKey(key, i));
    },

    async removeItem(key) {
      const n = await readCount(key);
      await backend.remove(countKey(key));
      for (let i = 0; i < n; i += 1) await backend.remove(chunkKey(key, i));
    },
  };
}

const secureStoreBackend: SecureBackend = {
  get: (key) => SecureStore.getItemAsync(key),
  set: (key, value) =>
    SecureStore.setItemAsync(key, value, {
      // Readable after the first unlock so a background refresh works with the screen locked.
      keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
    }),
  remove: (key) => SecureStore.deleteItemAsync(key),
};

export const secureStorage: AsyncKeyValueStorage = createChunkedStorage(secureStoreBackend);

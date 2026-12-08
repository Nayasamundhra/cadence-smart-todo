import type { AsyncKeyValueStorage } from '@/services/secureStorage';
import { readStoredUser } from './storedSession';

const storageWith = (value: string | null | Error): AsyncKeyValueStorage => ({
  getItem: async () => {
    if (value instanceof Error) throw value;
    return value;
  },
  setItem: async () => {},
  removeItem: async () => {},
});

describe('readStoredUser', () => {
  it('reads the user without any network, even if the access token is expired', async () => {
    const session = JSON.stringify({
      access_token: 'expired',
      expires_at: 1,
      refresh_token: 'r',
      user: { id: 'u1', email: 'a@b.co', user_metadata: { display_name: 'Ada' } },
    });
    expect(await readStoredUser(storageWith(session), 'k')).toEqual({
      userId: 'u1',
      email: 'a@b.co',
      displayName: 'Ada',
    });
  });

  it('falls back to the provider name fields', async () => {
    const session = JSON.stringify({
      refresh_token: 'r',
      user: { id: 'u1', user_metadata: { full_name: 'Grace' } },
    });
    expect((await readStoredUser(storageWith(session), 'k'))?.displayName).toBe('Grace');
  });

  it.each([
    null,
    '',
    'not json',
    '{}',
    JSON.stringify({ refresh_token: 'r', user: {} }),
    JSON.stringify({ user: { id: 'u' } }),
  ])('returns null for %j', async (value) => {
    expect(await readStoredUser(storageWith(value), 'k')).toBeNull();
  });

  it('returns null when storage throws', async () => {
    expect(await readStoredUser(storageWith(new Error('keychain')), 'k')).toBeNull();
  });
});

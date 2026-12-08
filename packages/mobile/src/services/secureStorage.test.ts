import { createChunkedStorage, type SecureBackend } from './secureStorage';

function memoryBackend() {
  const map = new Map<string, string>();
  const backend: SecureBackend = {
    get: async (k) => map.get(k) ?? null,
    set: async (k, v) => void map.set(k, v),
    remove: async (k) => void map.delete(k),
  };
  return { backend, map };
}

describe('chunked secure storage', () => {
  it('round-trips a value larger than one chunk', async () => {
    const { backend } = memoryBackend();
    const store = createChunkedStorage(backend, 10);
    const value = JSON.stringify({ a: 'x'.repeat(95), b: 'é€😀' });
    await store.setItem('k', value);
    expect(await store.getItem('k')).toBe(value);
  });

  it('never writes an item longer than the chunk size', async () => {
    const { backend, map } = memoryBackend();
    await createChunkedStorage(backend, 10).setItem('k', 'y'.repeat(95));
    for (const [key, v] of map) if (key !== 'k.n') expect(v.length).toBeLessThanOrEqual(10);
  });

  it('returns null for an unknown key and for an interrupted write', async () => {
    const { backend, map } = memoryBackend();
    const store = createChunkedStorage(backend, 10);
    expect(await store.getItem('missing')).toBeNull();
    await store.setItem('k', 'z'.repeat(35));
    map.delete('k.2');
    expect(await store.getItem('k')).toBeNull();
  });

  it('removes leftover chunks when a value shrinks, and everything on remove', async () => {
    const { backend, map } = memoryBackend();
    const store = createChunkedStorage(backend, 10);
    await store.setItem('k', 'a'.repeat(55));
    await store.setItem('k', 'b'.repeat(12));
    expect([...map.keys()].sort()).toEqual(['k.0', 'k.1', 'k.n']);
    expect(await store.getItem('k')).toBe('b'.repeat(12));
    await store.removeItem('k');
    expect(map.size).toBe(0);
  });

  it('keeps different keys apart', async () => {
    const { backend } = memoryBackend();
    const store = createChunkedStorage(backend, 10);
    await store.setItem('a', '1'.repeat(25));
    await store.setItem('b', '2'.repeat(5));
    expect(await store.getItem('a')).toBe('1'.repeat(25));
    expect(await store.getItem('b')).toBe('2'.repeat(5));
  });
});

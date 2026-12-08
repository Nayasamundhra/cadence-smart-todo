import { installWebCrypto } from './webCrypto';

jest.mock('expo-crypto', () => ({
  getRandomValues: (a: Uint8Array) => jest.requireActual('node:crypto').randomFillSync(a),
  digest: async (algorithm: string, data: Uint8Array) => {
    const hash = jest
      .requireActual('node:crypto')
      .createHash(algorithm.replace('-', '').toLowerCase())
      .update(data)
      .digest();
    return hash.buffer.slice(hash.byteOffset, hash.byteOffset + hash.byteLength);
  },
}));

interface WebCrypto {
  getRandomValues: (a: Uint8Array) => Uint8Array;
  subtle: {
    digest: (algorithm: string | { name: string }, data: Uint8Array) => Promise<ArrayBuffer>;
  };
}
type Target = { crypto?: unknown };

/** What `installWebCrypto` left on the target, typed for the assertions. */
const installed = (target: Target) => target.crypto as WebCrypto;
const nodeCrypto = () => jest.requireActual('node:crypto');
const hex = (buf: ArrayBuffer) =>
  Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');

describe('installWebCrypto', () => {
  it('adds getRandomValues and subtle.digest when there is no crypto at all', async () => {
    const target: Target = {};
    installWebCrypto(target);
    const bytes = new Uint8Array(16);
    installed(target).getRandomValues(bytes);
    expect(bytes.some((b) => b !== 0)).toBe(true);
    const out = await installed(target).subtle.digest('SHA-256', new TextEncoder().encode('abc'));
    // Known SHA-256 test vector for "abc".
    expect(hex(out)).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('accepts the algorithm as an object and rejects unknown ones', async () => {
    const target: Target = {};
    installWebCrypto(target);
    const out = await installed(target).subtle.digest({ name: 'sha-256' }, new Uint8Array([1]));
    expect(out.byteLength).toBe(32);
    await expect(installed(target).subtle.digest('MD5', new Uint8Array([1]))).rejects.toThrow(
      /Unsupported/,
    );
  });

  it('fills only what is missing and keeps a platform implementation', () => {
    const own = jest.fn((a: Uint8Array) => nodeCrypto().randomFillSync(a));
    const target: Target = { crypto: { getRandomValues: own } };
    installWebCrypto(target);
    expect(installed(target).getRandomValues).toBe(own);
    expect(typeof installed(target).subtle.digest).toBe('function');
  });

  it('leaves a complete crypto untouched', () => {
    const subtle = { digest: jest.fn() };
    const crypto = { getRandomValues: jest.fn(), subtle };
    const target: Target = { crypto };
    installWebCrypto(target);
    expect(target.crypto).toBe(crypto);
    expect(crypto.subtle).toBe(subtle);
  });
});

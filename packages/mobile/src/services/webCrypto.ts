import { digest, getRandomValues } from 'expo-crypto';

/**
 * Hermes has no WebCrypto. supabase-js needs two pieces of it for the PKCE sign-in flow: `crypto.getRandomValues`
 * for the code verifier and `crypto.subtle.digest('SHA-256')` for the code challenge. Without them it silently
 * falls back to `Math.random` for the verifier and sends the challenge unhashed ("plain"), which defeats PKCE.
 * This fills in only what is missing, backed by expo-crypto's native implementation, and never replaces a
 * platform implementation that exists.
 */
const ALGORITHMS: Record<string, 'SHA-1' | 'SHA-256' | 'SHA-384' | 'SHA-512'> = {
  'SHA-1': 'SHA-1',
  'SHA-256': 'SHA-256',
  'SHA-384': 'SHA-384',
  'SHA-512': 'SHA-512',
};

type DigestInput = string | { name: string };
type CryptoLike = {
  getRandomValues?: unknown;
  subtle?: { digest?: unknown };
};

async function subtleDigest(algorithm: DigestInput, data: ArrayBufferView | ArrayBuffer) {
  const name = (typeof algorithm === 'string' ? algorithm : algorithm.name).toUpperCase();
  const mapped = ALGORITHMS[name];
  if (!mapped) throw new Error(`Unsupported digest algorithm: ${name}`);
  // `digest` is typed for the global BufferSource; our target has the same shape.
  return digest(mapped as Parameters<typeof digest>[0], data as Parameters<typeof digest>[1]);
}

export function installWebCrypto(target: { crypto?: unknown } = globalThis): void {
  const existing = target.crypto as CryptoLike | undefined;
  const hasRandom = typeof existing?.getRandomValues === 'function';
  const hasDigest = typeof existing?.subtle?.digest === 'function';
  if (hasRandom && hasDigest) return;

  const missing: CryptoLike = {};
  if (!hasRandom) missing.getRandomValues = getRandomValues;
  if (!hasDigest) missing.subtle = { ...(existing?.subtle ?? {}), digest: subtleDigest };

  if (existing && typeof existing === 'object') {
    for (const [key, value] of Object.entries(missing)) {
      Object.defineProperty(existing, key, { value, configurable: true, writable: true });
    }
  } else {
    Object.defineProperty(target, 'crypto', { value: missing, configurable: true, writable: true });
  }
}

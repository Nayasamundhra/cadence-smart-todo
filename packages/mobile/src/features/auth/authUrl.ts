/**
 * Reads the result of an auth redirect (email confirmation, password reset, OAuth). With the PKCE flow
 * Supabase appends `?code=...`; failures come back as `error` / `error_code` / `error_description`, in the
 * query or, for some providers, in the fragment.
 */
export type AuthUrlResult =
  | { kind: 'code'; code: string }
  | { kind: 'error'; errorCode: string | undefined; description: string | undefined }
  | { kind: 'none' };

function parseParams(part: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!part) return out;
  for (const pair of part.split('&')) {
    if (!pair) continue;
    const eq = pair.indexOf('=');
    const rawKey = eq === -1 ? pair : pair.slice(0, eq);
    const rawValue = eq === -1 ? '' : pair.slice(eq + 1);
    try {
      out[decodeURIComponent(rawKey)] = decodeURIComponent(rawValue.replace(/\+/g, ' '));
    } catch {
      // A malformed escape is ignored rather than failing the whole link.
    }
  }
  return out;
}

export function parseAuthUrl(url: string): AuthUrlResult {
  const hashAt = url.indexOf('#');
  const beforeHash = hashAt === -1 ? url : url.slice(0, hashAt);
  const fragment = hashAt === -1 ? undefined : url.slice(hashAt + 1);
  const queryAt = beforeHash.indexOf('?');
  const query = queryAt === -1 ? undefined : beforeHash.slice(queryAt + 1);
  const params = { ...parseParams(fragment), ...parseParams(query) };

  if (params.error || params.error_code || params.error_description) {
    return {
      kind: 'error',
      errorCode: params.error_code ?? params.error,
      description: params.error_description,
    };
  }
  if (params.code) return { kind: 'code', code: params.code };
  return { kind: 'none' };
}

import { parseAuthUrl } from './authUrl';

describe('parseAuthUrl', () => {
  it('reads a PKCE code from the query', () => {
    expect(parseAuthUrl('cadence://auth/callback?code=abc-123')).toEqual({
      kind: 'code',
      code: 'abc-123',
    });
  });

  it('reads a code followed by a fragment', () => {
    expect(parseAuthUrl('cadence://auth/callback?code=abc#x=1')).toEqual({
      kind: 'code',
      code: 'abc',
    });
  });

  it('reads errors from the query or the fragment', () => {
    expect(
      parseAuthUrl(
        'cadence://auth/callback?error=access_denied&error_description=Email+link+is+invalid+or+has+expired',
      ),
    ).toEqual({
      kind: 'error',
      errorCode: 'access_denied',
      description: 'Email link is invalid or has expired',
    });
    expect(
      parseAuthUrl('cadence://auth/callback#error_code=otp_expired&error=access_denied'),
    ).toEqual({
      kind: 'error',
      errorCode: 'otp_expired',
      description: undefined,
    });
  });

  it('returns none when there is nothing to use, and survives bad escapes', () => {
    expect(parseAuthUrl('cadence://auth/callback')).toEqual({ kind: 'none' });
    expect(parseAuthUrl('cadence://auth/callback?code=%E0%A4%A')).toEqual({ kind: 'none' });
  });
});

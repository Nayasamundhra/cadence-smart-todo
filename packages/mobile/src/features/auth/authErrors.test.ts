import { authFailureMessage, mapAuthError, type AuthFailure } from './authErrors';

describe('mapAuthError', () => {
  it.each([
    [{ code: 'invalid_credentials', status: 400 }, 'invalid_credentials'],
    [{ code: 'email_not_confirmed', status: 400 }, 'email_not_confirmed'],
    [{ code: 'user_already_exists', status: 422 }, 'email_taken'],
    [{ code: 'email_exists', status: 422 }, 'email_taken'],
    [{ code: 'weak_password', status: 422 }, 'weak_password'],
    [{ code: 'same_password', status: 422 }, 'same_password'],
    [{ code: 'over_request_rate_limit', status: 429 }, 'rate_limited'],
    [{ code: 'over_email_send_rate_limit', status: 429 }, 'rate_limited'],
    [{ status: 429 }, 'rate_limited'],
    [{ code: 'flow_state_expired' }, 'link_expired'],
    [{ code: 'otp_expired' }, 'link_expired'],
    [{ code: 'provider_disabled' }, 'provider_unavailable'],
    [{ name: 'AuthRetryableFetchError', status: 0 }, 'offline'],
    [{ status: 0 }, 'offline'],
    [{ status: 400, message: 'Invalid login credentials' }, 'invalid_credentials'],
    [{ code: 'something_new' }, 'unknown'],
    [undefined, 'unknown'],
    [new Error('boom'), 'unknown'],
  ] as [unknown, AuthFailure][])('%j -> %s', (error, expected) => {
    expect(mapAuthError(error)).toBe(expected);
  });

  it('has a message for every failure and never leaks server text', () => {
    const all: AuthFailure[] = [
      'invalid_credentials',
      'email_not_confirmed',
      'email_taken',
      'weak_password',
      'same_password',
      'rate_limited',
      'offline',
      'link_expired',
      'provider_unavailable',
      'cancelled',
      'unknown',
    ];
    for (const f of all) expect(authFailureMessage(f).length).toBeGreaterThan(5);
    expect(authFailureMessage('invalid_credentials')).toBe('Email or password is incorrect.');
  });
});

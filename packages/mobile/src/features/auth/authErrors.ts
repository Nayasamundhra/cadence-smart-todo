/** What the screens need to know about a failed auth call. Never shows server text to the user. */
export type AuthFailure =
  | 'invalid_credentials'
  | 'email_not_confirmed'
  | 'email_taken'
  | 'weak_password'
  | 'same_password'
  | 'rate_limited'
  | 'offline'
  | 'link_expired'
  | 'provider_unavailable'
  | 'cancelled'
  | 'unknown';

interface ErrorLike {
  code?: unknown;
  status?: unknown;
  name?: unknown;
  message?: unknown;
}

/** Map a supabase-js auth error (codes verified against auth-js `error-codes.d.ts`) to a failure kind. */
export function mapAuthError(error: unknown): AuthFailure {
  const e = (error ?? {}) as ErrorLike;
  const code = typeof e.code === 'string' ? e.code : '';
  const status = typeof e.status === 'number' ? e.status : undefined;
  const name = typeof e.name === 'string' ? e.name : '';

  // No response at all (airplane mode, DNS, timeout): auth-js reports a retryable fetch error with status 0.
  if (name === 'AuthRetryableFetchError' || status === 0) return 'offline';
  switch (code) {
    case 'invalid_credentials':
      return 'invalid_credentials';
    case 'email_not_confirmed':
      return 'email_not_confirmed';
    case 'email_exists':
    case 'user_already_exists':
      return 'email_taken';
    case 'weak_password':
      return 'weak_password';
    case 'same_password':
      return 'same_password';
    case 'over_request_rate_limit':
    case 'over_email_send_rate_limit':
      return 'rate_limited';
    case 'flow_state_expired':
    case 'flow_state_not_found':
    case 'otp_expired':
    case 'bad_code_verifier':
      return 'link_expired';
    case 'oauth_provider_not_supported':
    case 'provider_disabled':
    case 'validation_failed':
      return 'provider_unavailable';
  }
  if (status === 429) return 'rate_limited';
  if (status === 400 && /invalid login credentials/i.test(String(e.message ?? ''))) {
    return 'invalid_credentials';
  }
  return 'unknown';
}

/** The sentence shown under a form for each failure. Generic on purpose for sign-in (doc 03 screen 4). */
export function authFailureMessage(failure: AuthFailure): string {
  switch (failure) {
    case 'invalid_credentials':
      return 'Email or password is incorrect.';
    case 'email_not_confirmed':
      return 'Check your email to confirm your account first.';
    case 'email_taken':
      return 'An account with this email already exists.';
    case 'weak_password':
      return 'Choose a stronger password.';
    case 'same_password':
      return 'Choose a password you have not used before.';
    case 'rate_limited':
      return 'Too many attempts. Wait a few minutes and try again.';
    case 'offline':
      return "You're offline. Connect to the internet and try again.";
    case 'link_expired':
      return 'That link has expired. Request a new one.';
    case 'provider_unavailable':
      return 'This sign-in method is not available right now.';
    case 'cancelled':
      return 'Sign-in was cancelled.';
    case 'unknown':
      return 'Something went wrong. Try again.';
  }
}

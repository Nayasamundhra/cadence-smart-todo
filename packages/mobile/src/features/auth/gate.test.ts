import { resolveGate, type AuthState } from './gate';

const signedIn = (recovery = false): AuthState => ({
  status: 'signedIn',
  userId: 'u',
  email: null,
  displayName: null,
  recovery,
  sessionExpired: false,
});

describe('resolveGate', () => {
  it('shows the splash while the session is being read', () => {
    expect(resolveGate({ status: 'loading' }, 'unknown')).toBe('splash');
    expect(resolveGate({ status: 'loading' }, 'complete')).toBe('splash');
  });
  it('sends signed-out users to the auth screens', () => {
    expect(resolveGate({ status: 'signedOut' }, 'complete')).toBe('auth');
  });
  it('makes a password-reset session choose a new password before anything else', () => {
    expect(resolveGate(signedIn(true), 'complete')).toBe('recovery');
  });
  it('waits for the onboarding answer, then routes on it', () => {
    expect(resolveGate(signedIn(), 'unknown')).toBe('splash');
    expect(resolveGate(signedIn(), 'incomplete')).toBe('onboarding');
    expect(resolveGate(signedIn(), 'complete')).toBe('app');
  });
});

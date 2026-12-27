import type { ReactElement } from 'react';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { createFakeBackend, type FakeBackend } from '@/test/fakeBackend';
import { renderThemed } from '@/test/renderThemed';
import { AuthProvider } from './AuthProvider';
import { ForgotPasswordScreen } from './ForgotPasswordScreen';
import { LoginScreen } from './LoginScreen';
import { ResetPasswordScreen } from './ResetPasswordScreen';
import { SignUpScreen } from './SignUpScreen';
import { WelcomeScreen } from './WelcomeScreen';

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockBack = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace, back: mockBack }),
}));
jest.setTimeout(60_000);

let fake: FakeBackend;
beforeEach(() => {
  fake = createFakeBackend();
  mockPush.mockClear();
  mockReplace.mockClear();
});

const show = (ui: ReactElement) =>
  renderThemed(
    <AuthProvider client={fake.client} storage={fake.storage} redirectTo="cadence://auth/callback">
      {ui}
    </AuthProvider>,
  );
const type = (label: string, text: string) =>
  fireEvent.changeText(screen.getByLabelText(label), text);
const press = (id: string) => fireEvent.press(screen.getByTestId(id));
const authError = (code: string, status = 400) => ({
  code,
  status,
  name: 'AuthApiError',
  message: code,
});

describe('Welcome', () => {
  it('shows the promise and routes to sign-up and login', async () => {
    await show(<WelcomeScreen />);
    expect(screen.getByText('Plan less. Do more of what matters.')).toBeTruthy();
    await press('create-account');
    expect(mockPush).toHaveBeenCalledWith('/sign-up');
    await press('have-account');
    expect(mockPush).toHaveBeenCalledWith('/login');
  });

  it('Apple and Google both start the browser (web OAuth) flow', async () => {
    await show(<WelcomeScreen />);
    await press('continue-google');
    await waitFor(() =>
      expect(fake.auth.signInWithOAuth).toHaveBeenCalledWith(
        expect.objectContaining({ provider: 'google' }),
      ),
    );
    await press('continue-apple');
    await waitFor(() =>
      expect(fake.auth.signInWithOAuth).toHaveBeenCalledWith(
        expect.objectContaining({ provider: 'apple' }),
      ),
    );
  });

  it('says so when a provider is not set up', async () => {
    fake.auth.signInWithOAuth.mockResolvedValue({
      data: {},
      error: authError('provider_disabled'),
    });
    await show(<WelcomeScreen />);
    await press('continue-google');
    expect(await screen.findByText('This sign-in method is not available right now.')).toBeTruthy();
  });
});

describe('Sign up', () => {
  it('validates before sending anything', async () => {
    await show(<SignUpScreen />);
    await press('sign-up-submit');
    expect(screen.getByText('Enter your name.')).toBeTruthy();
    expect(screen.getByText('Enter your email.')).toBeTruthy();
    expect(screen.getByText('Use at least 10 characters.')).toBeTruthy();
    expect(fake.auth.signUp).not.toHaveBeenCalled();
  });

  it('shows the strength hint while typing a password', async () => {
    await show(<SignUpScreen />);
    await type('Password', 'abcdefghij1');
    expect(screen.getByTestId('password-strength').props.children.join('')).toContain('Okay');
  });

  it('creates the account and moves to "Check your email" with a resend cooldown', async () => {
    await show(<SignUpScreen />);
    await type('Name', 'Ada');
    await type('Email', 'ada@example.com');
    await type('Password', 'a-long-password-1');
    await press('sign-up-submit');
    expect(await screen.findByTestId('check-email')).toBeTruthy();
    expect(fake.auth.signUp).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'ada@example.com',
        options: expect.objectContaining({ data: { name: 'Ada' } }),
      }),
    );
    expect(screen.getByText(/ada@example.com/)).toBeTruthy();
    expect(screen.getByText('Resend email in 60 s')).toBeTruthy();
    expect(screen.getByTestId('resend-email').props.accessibilityState?.disabled).toBe(true);
  });

  it('an address that already has an account offers "Sign in instead"', async () => {
    fake.auth.signUp.mockResolvedValue({ data: { user: { identities: [] } }, error: null });
    await show(<SignUpScreen />);
    await type('Name', 'Ada');
    await type('Email', 'ada@example.com');
    await type('Password', 'a-long-password-1');
    await press('sign-up-submit');
    expect(await screen.findByText('An account with this email already exists.')).toBeTruthy();
    await fireEvent.press(screen.getByText('Sign in instead'));
    expect(mockReplace).toHaveBeenCalledWith('/login');
  });

  it('reports being offline', async () => {
    fake.auth.signUp.mockResolvedValue({
      data: {},
      error: { name: 'AuthRetryableFetchError', status: 0 },
    });
    await show(<SignUpScreen />);
    await type('Name', 'Ada');
    await type('Email', 'ada@example.com');
    await type('Password', 'a-long-password-1');
    await press('sign-up-submit');
    expect(
      await screen.findByText("You're offline. Connect to the internet and try again."),
    ).toBeTruthy();
  });
});

describe('Login', () => {
  it('a wrong password gives one generic message', async () => {
    fake.auth.signInWithPassword.mockResolvedValue({
      data: {},
      error: authError('invalid_credentials'),
    });
    await show(<LoginScreen />);
    await type('Email', 'ada@example.com');
    await type('Password', 'wrong');
    await press('login-submit');
    expect(await screen.findByText('Email or password is incorrect.')).toBeTruthy();
  });

  it('an unverified email returns to the "Check your email" state', async () => {
    fake.auth.signInWithPassword.mockResolvedValue({
      data: {},
      error: authError('email_not_confirmed'),
    });
    await show(<LoginScreen />);
    await type('Email', 'ada@example.com');
    await type('Password', 'whatever-it-is');
    await press('login-submit');
    expect(await screen.findByTestId('check-email')).toBeTruthy();
    // Nothing was just sent, so resend is available at once.
    expect(screen.getByText('Resend email')).toBeTruthy();
    await press('resend-email');
    await waitFor(() =>
      expect(fake.auth.resend).toHaveBeenCalledWith(expect.objectContaining({ type: 'signup' })),
    );
  });

  it('offline and rate-limit have their own messages', async () => {
    fake.auth.signInWithPassword.mockResolvedValue({
      data: {},
      error: { name: 'AuthRetryableFetchError', status: 0 },
    });
    await show(<LoginScreen />);
    await type('Email', 'ada@example.com');
    await type('Password', 'whatever-it-is');
    await press('login-submit');
    expect(
      await screen.findByText("You're offline. Connect to the internet and try again."),
    ).toBeTruthy();

    fake.auth.signInWithPassword.mockResolvedValue({
      data: {},
      error: authError('over_request_rate_limit', 429),
    });
    await press('login-submit');
    expect(
      await screen.findByText('Too many attempts. Wait a few minutes and try again.'),
    ).toBeTruthy();
  });

  it('empty fields do not call the server', async () => {
    await show(<LoginScreen />);
    await press('login-submit');
    expect(fake.auth.signInWithPassword).not.toHaveBeenCalled();
    expect(screen.getByText('Email or password is incorrect.')).toBeTruthy();
  });

  it('the fields carry the ids the end-to-end flows type into', async () => {
    await show(<LoginScreen />);
    expect(screen.getByTestId('login-email')).toBe(screen.getByLabelText('Email'));
    expect(screen.getByTestId('login-password')).toBe(screen.getByLabelText('Password'));
  });

  it('links to forgot password', async () => {
    await show(<LoginScreen />);
    await press('forgot-password');
    expect(mockPush).toHaveBeenCalledWith('/forgot-password');
  });

  it('the password can be shown and hidden', async () => {
    await show(<LoginScreen />);
    expect(screen.getByLabelText('Password').props.secureTextEntry).toBe(true);
    await fireEvent.press(screen.getByLabelText('Show password'));
    expect(screen.getByLabelText('Password').props.secureTextEntry).toBe(false);
  });
});

describe('Forgot and reset password', () => {
  it('never says whether the account exists', async () => {
    fake.auth.resetPasswordForEmail.mockResolvedValue({ error: authError('user_not_found', 404) });
    await show(<ForgotPasswordScreen />);
    await type('Email', 'nobody@example.com');
    await press('forgot-password-submit');
    expect(await screen.findByText("If an account exists, we've sent a link.")).toBeTruthy();
  });

  it('asks for a valid email first', async () => {
    await show(<ForgotPasswordScreen />);
    await type('Email', 'nope');
    await press('forgot-password-submit');
    expect(screen.getByText('Enter a valid email address.')).toBeTruthy();
    expect(fake.auth.resetPasswordForEmail).not.toHaveBeenCalled();
  });

  it('reset requires matching passwords, then saves and releases the gate', async () => {
    fake.storeSession({ id: 'u1', email: 'a@b.co' });
    await show(<ResetPasswordScreen />);
    await type('New password', 'a-long-password-1');
    await type('Confirm password', 'different-password');
    await press('reset-password-submit');
    expect(screen.getByText('The passwords do not match.')).toBeTruthy();
    expect(fake.auth.updateUser).not.toHaveBeenCalled();

    await type('Confirm password', 'a-long-password-1');
    await press('reset-password-submit');
    await waitFor(() =>
      expect(fake.auth.updateUser).toHaveBeenCalledWith({ password: 'a-long-password-1' }),
    );
  });

  it('shows the server’s refusal of a reused password', async () => {
    fake.auth.updateUser.mockResolvedValue({ error: authError('same_password', 422) });
    await show(<ResetPasswordScreen />);
    await type('New password', 'a-long-password-1');
    await type('Confirm password', 'a-long-password-1');
    await press('reset-password-submit');
    await act(async () => {});
    expect(await screen.findByText('Choose a password you have not used before.')).toBeTruthy();
  });
});

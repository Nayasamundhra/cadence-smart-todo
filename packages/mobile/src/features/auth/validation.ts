/** Form rules for the auth screens (doc 03 screens 3 to 5). Messages are shown inline under the field. */

export const MIN_PASSWORD_LENGTH = 10;
export const MAX_NAME_LENGTH = 80;

// A deliberately loose shape check; the server is the judge of whether an address is real.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const validateName = (value: string): string | undefined => {
  const v = value.trim();
  if (v.length === 0) return 'Enter your name.';
  if (v.length > MAX_NAME_LENGTH) return `Use ${MAX_NAME_LENGTH} characters or fewer.`;
  return undefined;
};

export const validateEmail = (value: string): string | undefined => {
  const v = value.trim();
  if (v.length === 0) return 'Enter your email.';
  return EMAIL.test(v) ? undefined : 'Enter a valid email address.';
};

export const validateNewPassword = (value: string): string | undefined =>
  value.length >= MIN_PASSWORD_LENGTH
    ? undefined
    : `Use at least ${MIN_PASSWORD_LENGTH} characters.`;

export const validateConfirm = (password: string, confirm: string): string | undefined =>
  password === confirm ? undefined : 'The passwords do not match.';

export type Strength = 'weak' | 'fair' | 'strong';

/** A hint, not a rule: length first, then variety. Shown under the password field while typing. */
export function passwordStrength(value: string): Strength {
  if (value.length < MIN_PASSWORD_LENGTH) return 'weak';
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((re) => re.test(value)).length;
  if (value.length >= 14 && classes >= 3) return 'strong';
  return classes >= 2 ? 'fair' : 'weak';
}

export const strengthLabel: Record<Strength, string> = {
  weak: 'Weak',
  fair: 'Okay',
  strong: 'Strong',
};

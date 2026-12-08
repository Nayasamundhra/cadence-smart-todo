import {
  passwordStrength,
  validateConfirm,
  validateEmail,
  validateName,
  validateNewPassword,
} from './validation';

describe('auth form validation', () => {
  it('names', () => {
    expect(validateName('  ')).toBeDefined();
    expect(validateName('Ada')).toBeUndefined();
    expect(validateName('x'.repeat(81))).toBeDefined();
  });
  it('emails', () => {
    for (const bad of ['', 'a', 'a@b', 'a b@c.co', '@c.co'])
      expect(validateEmail(bad)).toBeDefined();
    for (const good of ['a@b.co', ' a.b+c@d.example.org '])
      expect(validateEmail(good)).toBeUndefined();
  });
  it('passwords need 10 characters (doc 03 screen 3)', () => {
    expect(validateNewPassword('123456789')).toBeDefined();
    expect(validateNewPassword('1234567890')).toBeUndefined();
  });
  it('confirmation must match', () => {
    expect(validateConfirm('a', 'b')).toBeDefined();
    expect(validateConfirm('a', 'a')).toBeUndefined();
  });
  it('strength grows with length and variety', () => {
    expect(passwordStrength('short')).toBe('weak');
    expect(passwordStrength('aaaaaaaaaaaa')).toBe('weak');
    expect(passwordStrength('abcdefghij1')).toBe('fair');
    expect(passwordStrength('Correct-Horse-9-Battery')).toBe('strong');
  });
});

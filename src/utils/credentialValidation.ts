/**
 * Real-time username & password strength evaluation for LUMAREEL registration.
 * Enforces modern security standards:
 * - Password: >= 8 chars, 1 uppercase, 1 lowercase, 1 number, 1 special character.
 * - Username: 3–20 chars, starts with alphanumeric, lowercase letters / numbers / underscores, non-reserved.
 */

export const RESERVED_USERNAMES = new Set([
  'admin',
  'administrator',
  'lumareel',
  'support',
  'help',
  'security',
  'official',
  'staff',
  'moderator',
  'root',
  'system',
  'null',
  'undefined',
]);

export const USERNAME_REGEX = /^[a-z0-9][a-z0-9_]{2,19}$/;
export const SPECIAL_CHAR_REGEX = /[^A-Za-z0-9\s]/;

export interface UsernameStrengthResult {
  valid: boolean;
  score: 0 | 1 | 2 | 3;
  level: 'empty' | 'invalid' | 'fair' | 'strong';
  checks: {
    length: boolean;
    format: boolean;
    notReserved: boolean;
    recommendedLength: boolean;
  };
}

export interface PasswordStrengthResult {
  valid: boolean;
  score: 0 | 1 | 2 | 3 | 4;
  level: 'empty' | 'weak' | 'fair' | 'good' | 'strong';
  checks: {
    minLength: boolean;
    hasUpper: boolean;
    hasLower: boolean;
    hasNumber: boolean;
    hasSpecial: boolean;
    longLength: boolean;
  };
}

export function evaluateUsernameStrength(raw: string): UsernameStrengthResult {
  const value = String(raw || '').trim().toLowerCase();
  if (!value) {
    return {
      valid: false,
      score: 0,
      level: 'empty',
      checks: {
        length: false,
        format: false,
        notReserved: true,
        recommendedLength: false,
      },
    };
  }

  const length = value.length >= 3 && value.length <= 20;
  const format = /^[a-z0-9][a-z0-9_]*$/.test(value);
  const notReserved = !RESERVED_USERNAMES.has(value);
  const recommendedLength = value.length >= 5;
  const valid = USERNAME_REGEX.test(value) && notReserved;

  if (!valid) {
    return {
      valid: false,
      score: 1,
      level: 'invalid',
      checks: { length, format, notReserved, recommendedLength },
    };
  }

  const hasVariety = /[a-z]/.test(value) && (/[0-9]/.test(value) || value.includes('_'));
  const isStrong = recommendedLength && (value.length >= 7 || hasVariety);

  return {
    valid: true,
    score: isStrong ? 3 : 2,
    level: isStrong ? 'strong' : 'fair',
    checks: { length, format, notReserved, recommendedLength },
  };
}

export function evaluatePasswordStrength(raw: string): PasswordStrengthResult {
  const value = String(raw || '');
  if (!value) {
    return {
      valid: false,
      score: 0,
      level: 'empty',
      checks: {
        minLength: false,
        hasUpper: false,
        hasLower: false,
        hasNumber: false,
        hasSpecial: false,
        longLength: false,
      },
    };
  }

  const minLength = value.length >= 8;
  const hasUpper = /[A-Z]/.test(value);
  const hasLower = /[a-z]/.test(value);
  const hasNumber = /[0-9]/.test(value);
  const hasSpecial = SPECIAL_CHAR_REGEX.test(value);
  const longLength = value.length >= 12;

  const passedCore = [minLength, hasUpper, hasLower, hasNumber, hasSpecial].filter(Boolean).length;
  const valid = passedCore === 5;

  let score: 0 | 1 | 2 | 3 | 4 = 1;
  let level: PasswordStrengthResult['level'] = 'weak';

  if (valid && longLength) {
    score = 4;
    level = 'strong';
  } else if (valid) {
    score = 3;
    level = 'good';
  } else if (passedCore >= 3 && minLength) {
    score = 2;
    level = 'fair';
  } else {
    score = 1;
    level = 'weak';
  }

  return {
    valid,
    score,
    level,
    checks: {
      minLength,
      hasUpper,
      hasLower,
      hasNumber,
      hasSpecial,
      longLength,
    },
  };
}

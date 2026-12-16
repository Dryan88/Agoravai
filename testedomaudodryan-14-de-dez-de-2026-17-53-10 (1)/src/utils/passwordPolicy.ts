export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 64;

const COMMON_WEAK_PASSWORDS = new Set([
  '12345678',
  '123456789',
  '1234567890',
  '87654321',
  'password',
  'password1',
  'password123',
  'qwerty123',
  'qwertyuiop',
  'admin123',
  'admin1234',
  'zaaz1234',
  'unimed123',
  'senha123',
  'senha1234',
  'mudar123',
  'trocar123',
  'abcdef12',
  'abc12345',
]);

export interface PasswordChecks {
  length: boolean;
  uppercase: boolean;
  lowercase: boolean;
  number: boolean;
  special: boolean;
  noWhitespace: boolean;
  notContainsUsername: boolean;
  notCommon: boolean;
}

export type PasswordStrengthLabel =
  | 'Muito fraca'
  | 'Fraca'
  | 'Média'
  | 'Boa'
  | 'Forte';

export interface PasswordEvaluation {
  valid: boolean;
  score: 0 | 1 | 2 | 3 | 4;
  strengthLabel: PasswordStrengthLabel;
  checks: PasswordChecks;
  errors: string[];
}

function hasExcessiveRepetition(pwd: string): boolean {
  return /(.)\1{3,}/.test(pwd);
}

function isSimpleCommonPassword(pwd: string): boolean {
  const lower = pwd.toLowerCase();
  if (COMMON_WEAK_PASSWORDS.has(lower)) return true;
  if (hasExcessiveRepetition(lower)) return true;
  return false;
}

export function evaluatePasswordStrength(
  password: string,
  context?: { username?: string }
): PasswordEvaluation {
  const pwd = typeof password === 'string' ? password : '';
  const cleanUser = (context?.username || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '');

  const length = pwd.length >= PASSWORD_MIN_LENGTH && pwd.length <= PASSWORD_MAX_LENGTH;
  const uppercase = /[A-Z]/.test(pwd);
  const lowercase = /[a-z]/.test(pwd);
  const number = /[0-9]/.test(pwd);
  const special = /[^A-Za-z0-9\s]/.test(pwd);
  const noWhitespace = pwd.length > 0 && !/\s/.test(pwd);
  const notContainsUsername =
    cleanUser.length < 3 || !pwd.toLowerCase().includes(cleanUser);
  const notCommon = pwd.length === 0 || !isSimpleCommonPassword(pwd);

  const errors: string[] = [];
  if (pwd.length < PASSWORD_MIN_LENGTH) {
    errors.push(`A senha deve ter no mínimo ${PASSWORD_MIN_LENGTH} caracteres.`);
  } else if (pwd.length > PASSWORD_MAX_LENGTH) {
    errors.push(`A senha deve ter no máximo ${PASSWORD_MAX_LENGTH} caracteres.`);
  }
  if (/\s/.test(pwd)) {
    errors.push('A senha não pode conter espaços.');
  }
  if (!uppercase) {
    errors.push('Inclua pelo menos 1 letra maiúscula (A–Z).');
  }
  if (!lowercase) {
    errors.push('Inclua pelo menos 1 letra minúscula (a–z).');
  }
  if (!number) {
    errors.push('Inclua pelo menos 1 número (0–9).');
  }
  if (!special) {
    errors.push('Inclua pelo menos 1 caractere especial (ex: !@#$%&*).');
  }
  if (!notContainsUsername) {
    errors.push('A senha não pode conter seu nome de login.');
  }
  if (!notCommon) {
    errors.push('Evite senhas óbvias ou sequências repetidas.');
  }

  const checks: PasswordChecks = {
    length,
    uppercase,
    lowercase,
    number,
    special,
    noWhitespace,
    notContainsUsername,
    notCommon,
  };

  const valid =
    length &&
    uppercase &&
    lowercase &&
    number &&
    special &&
    noWhitespace &&
    notContainsUsername &&
    notCommon;

  let rawPoints = 0;
  if (pwd.length >= PASSWORD_MIN_LENGTH) rawPoints += 1;
  if (uppercase && lowercase) rawPoints += 1;
  if (number) rawPoints += 1;
  if (special) rawPoints += 1;
  if (pwd.length >= 12 && valid) rawPoints += 1;

  if (!noWhitespace || !notContainsUsername || !notCommon || pwd.length > PASSWORD_MAX_LENGTH) {
    rawPoints = Math.min(rawPoints, 1);
  }

  let score: 0 | 1 | 2 | 3 | 4 = 0;
  if (pwd.length > 0) {
    if (rawPoints <= 1) score = 1;
    else if (rawPoints === 2) score = 2;
    else if (rawPoints === 3 || !valid) score = 3;
    else if (rawPoints >= 5) score = 4;
    else score = 4;
  }

  // Ensure score 4 is only achieved when all criteria pass and length >= 10, else cap at 3 when valid with 8-9 chars
  if (valid && pwd.length < 10) {
    score = 3;
  }
  if (!valid && score >= 4) {
    score = 3;
  }

  const strengthLabel: PasswordStrengthLabel =
    score === 0
      ? 'Muito fraca'
      : score === 1
        ? 'Fraca'
        : score === 2
          ? 'Média'
          : score === 3
            ? 'Boa'
            : 'Forte';

  return {
    valid,
    score,
    strengthLabel,
    checks,
    errors,
  };
}

export function validateNewPassword(
  password: string,
  context?: { username?: string }
): { valid: boolean; error?: string } {
  const result = evaluatePasswordStrength(password, context);
  return {
    valid: result.valid,
    error: result.errors[0],
  };
}

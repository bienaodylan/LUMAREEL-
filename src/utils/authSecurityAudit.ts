import { validateRegistrationEmail, ClientEmailValidationResult } from './emailValidation';
import {
  evaluatePasswordStrength,
  evaluateUsernameStrength,
  PasswordStrengthResult,
  UsernameStrengthResult,
} from './credentialValidation';

export interface SecurityCheckItem {
  id: string;
  label: string;
  passed: boolean;
  blocking: boolean;
  detail?: string;
}

export interface PasswordSecurityAuditResult {
  passed: boolean;
  score: number; // 0 - 100
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  strength: PasswordStrengthResult;
  checks: SecurityCheckItem[];
  blockingIssues: string[];
  warnings: string[];
}

export interface EmailSecurityAuditResult {
  passed: boolean;
  normalizedEmail: string;
  score: number; // 0 - 100
  validation: ClientEmailValidationResult;
  checks: SecurityCheckItem[];
  blockingIssues: string[];
  suggestion?: string;
}

export interface UsernameSecurityAuditResult {
  passed: boolean;
  normalizedUsername: string;
  strength: UsernameStrengthResult;
  blockingIssues: string[];
}

export interface RegistrationSecurityAuditResult {
  allowed: boolean;
  overallScore: number; // 0 - 100
  timestamp: string;
  email: EmailSecurityAuditResult;
  password: PasswordSecurityAuditResult;
  username: UsernameSecurityAuditResult;
  blockingErrors: string[];
}

export interface AuthSecuritySelfDiagnosticCase {
  name: string;
  expectedAllowed: boolean;
  actualAllowed: boolean;
  passed: boolean;
  blockingErrors: string[];
}

export interface AuthSecuritySelfDiagnosticReport {
  timestamp: string;
  totalCases: number;
  passedCases: number;
  allPassed: boolean;
  cases: AuthSecuritySelfDiagnosticCase[];
}

const COMMON_WEAK_PASSWORDS = new Set([
  'password',
  'password1',
  'password1!',
  'password123',
  'password123!',
  'passw0rd',
  'passw0rd!',
  'p@ssword1',
  'p@ssw0rd',
  'p@ssw0rd1',
  'qwerty123',
  'qwerty123!',
  'azerty123',
  'azerty123!',
  'admin123',
  'admin123!',
  'welcome1!',
  'welcome123!',
  'changeme1!',
  'letmein1!',
  'iloveyou1!',
  '12345678',
  '123456789',
  '12345678a!',
  'abcdefgh1!',
  'lumareel1!',
  'lumareel2026!',
  'abidjan1!',
  'abidjan2026!',
  'test1234!',
  'demo1234!',
]);

const SEQUENTIAL_PATTERNS = [
  '01234',
  '12345',
  '23456',
  '34567',
  '45678',
  '56789',
  '98765',
  '87654',
  '76543',
  '65432',
  '54321',
  'abcde',
  'bcdef',
  'cdefg',
  'qwerty',
  'azerty',
  'asdfg',
  'zxcvb',
];

const PLACEHOLDER_LOCAL_PARTS = new Set([
  'test',
  'tester',
  'testing',
  'testuser',
  'test123',
  'demo',
  'demouser',
  'demo123',
  'fake',
  'fakeuser',
  'dummy',
  'placeholder',
  'sample',
  'example',
  'exemple',
  'asdf',
  'asdfgh',
  'qwerty',
  'azerty',
  'johndoe',
  'janedoe',
  'foobar',
  'lorem',
  'ipsum',
  'user',
  'user1',
  'user123',
  'guest',
  'temp',
  'tmp',
  'null',
  'undefined',
  'anonymous',
  'anon',
  'noreply',
  'no-reply',
]);

const EXPLICIT_DUMMY_SEGMENTS = new Set([
  'placeholder',
  'dummy',
  'fake',
  'fakeuser',
  'testuser',
  'demouser',
  'lorem',
  'ipsum',
  'qwerty',
  'azerty',
  'asdf',
  'asdfgh',
]);

function normalizeAlphaToken(value?: string): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function hasPlaceholderIdentifier(raw: string): boolean {
  const token = normalizeAlphaToken(raw);
  if (!token) return false;
  if (PLACEHOLDER_LOCAL_PARTS.has(token)) return true;
  if (/^(.)\1{4,}$/.test(token)) return true;

  const segments = token
    .split(/[\s._-]+/)
    .map((seg) => seg.replace(/\d+$/g, '').trim())
    .filter(Boolean);

  if (segments.length === 0) return true;
  if (segments.some((seg) => EXPLICIT_DUMMY_SEGMENTS.has(seg))) return true;
  if (segments.every((seg) => PLACEHOLDER_LOCAL_PARTS.has(seg))) return true;
  return false;
}

/**
 * Audit strict de la conformité et de la robustesse d'un mot de passe.
 * Bloque les mots de passe faibles, compromis, répétitifs, séquentiels ou contenant l'identifiant.
 */
export function auditPasswordSecurity(
  password: string,
  context?: { email?: string; username?: string; language?: 'fr' | 'en' }
): PasswordSecurityAuditResult {
  const isEn = context?.language === 'en';
  const raw = String(password || '');
  const lower = raw.toLowerCase();
  const strength = evaluatePasswordStrength(raw);

  const hasControlOrEdgeSpace =
    raw.length > 0 && (raw !== raw.trim() || /[\u0000-\u001F\u007F]/.test(raw));
  const withinMaxLength = raw.length <= 128;
  const notCommonWeak = raw.length === 0 || !COMMON_WEAK_PASSWORDS.has(lower);
  const noRepeatedRun = raw.length === 0 || !/(.)\1{3,}/.test(raw);
  const noSequence = raw.length === 0 || !SEQUENTIAL_PATTERNS.some((seq) => lower.includes(seq));

  const emailLocal = normalizeAlphaToken(context?.email).split('@')[0] || '';
  const cleanUsername = normalizeAlphaToken(context?.username);
  const containsEmailLocal =
    emailLocal.length >= 4 && lower.includes(emailLocal);
  const containsUsername =
    cleanUsername.length >= 4 && lower.includes(cleanUsername);
  const noPersonalInfo = !containsEmailLocal && !containsUsername;

  const checks: SecurityCheckItem[] = [
    {
      id: 'min_length',
      label: isEn ? 'At least 8 characters' : 'Au moins 8 caractères',
      passed: strength.checks.minLength,
      blocking: true,
      detail: strength.checks.minLength
        ? undefined
        : isEn
          ? 'Password must contain at least 8 characters.'
          : 'Le mot de passe doit contenir au moins 8 caractères.',
    },
    {
      id: 'uppercase',
      label: isEn ? '1 uppercase letter (A–Z)' : '1 lettre majuscule (A–Z)',
      passed: strength.checks.hasUpper,
      blocking: true,
      detail: strength.checks.hasUpper
        ? undefined
        : isEn
          ? 'Include at least one uppercase letter.'
          : 'Ajoutez au moins une lettre majuscule.',
    },
    {
      id: 'lowercase',
      label: isEn ? '1 lowercase letter (a–z)' : '1 lettre minuscule (a–z)',
      passed: strength.checks.hasLower,
      blocking: true,
      detail: strength.checks.hasLower
        ? undefined
        : isEn
          ? 'Include at least one lowercase letter.'
          : 'Ajoutez au moins une lettre minuscule.',
    },
    {
      id: 'number',
      label: isEn ? '1 number (0–9)' : '1 chiffre (0–9)',
      passed: strength.checks.hasNumber,
      blocking: true,
      detail: strength.checks.hasNumber
        ? undefined
        : isEn
          ? 'Include at least one numeric digit.'
          : 'Ajoutez au moins un chiffre.',
    },
    {
      id: 'special',
      label: isEn ? '1 special character (!@#$…)' : '1 caractère spécial (!@#$…)',
      passed: strength.checks.hasSpecial,
      blocking: true,
      detail: strength.checks.hasSpecial
        ? undefined
        : isEn
          ? 'Include at least one special character (!@#$%&*…).'
          : 'Ajoutez au moins un caractère spécial (!@#$%&*…).',
    },
    {
      id: 'max_length_and_chars',
      label: isEn ? 'Clean characters (max 128, no leading/trailing spaces)' : 'Caractères propres (max 128, sans espaces en bordure)',
      passed: withinMaxLength && !hasControlOrEdgeSpace,
      blocking: true,
      detail:
        withinMaxLength && !hasControlOrEdgeSpace
          ? undefined
          : isEn
            ? 'Password must not exceed 128 characters or start/end with spaces.'
            : 'Le mot de passe ne doit pas dépasser 128 caractères ni commencer/finir par un espace.',
    },
    {
      id: 'not_common',
      label: isEn ? 'Not a compromised or common password' : 'Absent des mots de passe courants ou compromis',
      passed: notCommonWeak,
      blocking: true,
      detail: notCommonWeak
        ? undefined
        : isEn
          ? 'This password is too common and easily guessed. Choose a unique password.'
          : 'Ce mot de passe est trop courant ou compromis. Choisissez un mot de passe unique.',
    },
    {
      id: 'no_sequence_or_repeat',
      label: isEn ? 'No obvious keyboard sequences or 4+ repeated chars' : 'Aucune suite clavier évidente ni répétition (4+ car.)',
      passed: noRepeatedRun && noSequence,
      blocking: true,
      detail:
        noRepeatedRun && noSequence
          ? undefined
          : isEn
            ? 'Avoid keyboard sequences (12345, qwerty, azerty) or 4 identical characters in a row.'
            : 'Évitez les suites évidentes (12345, azerty, qwerty) ou 4 caractères identiques consécutifs.',
    },
    {
      id: 'no_personal_info',
      label: isEn ? 'Does not contain your username or email' : 'Ne contient ni votre identifiant ni votre e-mail',
      passed: noPersonalInfo,
      blocking: true,
      detail: noPersonalInfo
        ? undefined
        : isEn
          ? 'For your security, your password cannot contain your username or email address.'
          : 'Par sécurité, votre mot de passe ne doit pas contenir votre nom d’utilisateur ou votre e-mail.',
    },
  ];

  const blockingIssues = checks
    .filter((c) => c.blocking && !c.passed)
    .map((c) => c.detail || c.label);

  const warnings: string[] = [];
  if (raw.length >= 8 && raw.length < 12 && blockingIssues.length === 0) {
    warnings.push(
      isEn
        ? 'Tip: 12+ characters provide optimal long-term protection.'
        : 'Conseil : 12 caractères ou plus offrent une protection optimale.'
    );
  }

  let score = 0;
  if (raw.length > 0) {
    const coreWeight = checks.filter((c) => c.passed).length / checks.length;
    const bonusLength = strength.checks.longLength ? 10 : 0;
    score = Math.min(100, Math.round(coreWeight * 90 + bonusLength));
    if (blockingIssues.length > 0) {
      score = Math.min(score, 65);
    }
  }

  const passed = raw.length > 0 && blockingIssues.length === 0;
  const grade: PasswordSecurityAuditResult['grade'] = !raw
    ? 'F'
    : passed && score >= 95
      ? 'A'
      : passed
        ? 'B'
        : score >= 55
          ? 'C'
          : score >= 35
            ? 'D'
            : 'F';

  return {
    passed,
    score,
    grade,
    strength,
    checks,
    blockingIssues,
    warnings,
  };
}

/**
 * Audit strict du format d'e-mail, de la légitimité du domaine et de l'absence de données factices.
 */
export function auditEmailSecurity(
  email: string,
  language: 'fr' | 'en' = 'fr'
): EmailSecurityAuditResult {
  const isEn = language === 'en';
  const raw = String(email || '').trim();
  const validation = validateRegistrationEmail(raw, language);
  const normalizedEmail = validation.normalizedEmail;
  const localPart = normalizedEmail.includes('@') ? normalizedEmail.split('@')[0] : '';

  const asciiOnly = /^[\x20-\x7E]*$/.test(raw);
  const notPlaceholderLocal = !localPart || !hasPlaceholderIdentifier(localPart);

  const checks: SecurityCheckItem[] = [
    {
      id: 'ascii_clean',
      label: isEn ? 'Standard ASCII characters only' : 'Caractères ASCII standards uniquement',
      passed: asciiOnly && raw.length > 0,
      blocking: true,
      detail:
        asciiOnly
          ? undefined
          : isEn
            ? 'Email contains unsupported or hidden Unicode characters.'
            : 'L’adresse e-mail contient des caractères spéciaux non autorisés.',
    },
    {
      id: 'strict_format_and_domain',
      label: isEn ? 'Real, non-disposable email format' : 'Format e-mail réel et non jetable',
      passed: validation.valid,
      blocking: true,
      detail: validation.valid
        ? undefined
        : validation.error ||
          (isEn
            ? 'Invalid or disposable email address.'
            : 'Adresse e-mail invalide, fictive ou jetable.'),
    },
    {
      id: 'not_placeholder_local',
      label: isEn ? 'Real personal/business mailbox name' : 'Identifiant de boîte mail réel (non fictif)',
      passed: !normalizedEmail || notPlaceholderLocal,
      blocking: true,
      detail: notPlaceholderLocal
        ? undefined
        : isEn
          ? 'Placeholder or test mailbox names (test, demo, fake, placeholder…) are blocked.'
          : 'Les identifiants e-mail factices ou de test (test, demo, fake, placeholder…) sont bloqués.',
    },
  ];

  const blockingIssues = checks
    .filter((c) => c.blocking && !c.passed)
    .map((c) => c.detail || c.label);

  const passed = Boolean(normalizedEmail) && blockingIssues.length === 0;
  const score = passed
    ? 100
    : Math.round((checks.filter((c) => c.passed).length / checks.length) * 60);

  return {
    passed,
    normalizedEmail,
    score,
    validation,
    checks,
    blockingIssues,
    suggestion: validation.suggestion,
  };
}

/**
 * Audit du nom d'utilisateur (format, longueur, non-réservé, non-fictif).
 */
export function auditUsernameSecurity(
  username: string,
  language: 'fr' | 'en' = 'fr'
): UsernameSecurityAuditResult {
  const isEn = language === 'en';
  const normalizedUsername = String(username || '').trim().toLowerCase();
  const strength = evaluateUsernameStrength(normalizedUsername);
  const blockingIssues: string[] = [];

  if (!strength.valid) {
    if (!strength.checks.notReserved) {
      blockingIssues.push(
        isEn
          ? 'This username is reserved by the platform.'
          : 'Ce nom d’utilisateur est réservé par la plateforme.'
      );
    } else {
      blockingIssues.push(
        isEn
          ? 'Username must be 3–20 characters (lowercase letters, numbers, or underscores).'
          : 'Nom d’utilisateur : 3 à 20 caractères (lettres minuscules, chiffres ou tirets bas).'
      );
    }
  } else if (hasPlaceholderIdentifier(normalizedUsername)) {
    blockingIssues.push(
      isEn
        ? 'Placeholder usernames (test, demo, fake, qwerty…) are not allowed.'
        : 'Les noms d’utilisateur fictifs ou de test (test, demo, fake, azerty…) ne sont pas autorisés.'
    );
  }

  return {
    passed: blockingIssues.length === 0,
    normalizedUsername,
    strength,
    blockingIssues,
  };
}

/**
 * Porte d'audit complète exécutée en direct et avant toute soumission d'inscription.
 * Retourne `allowed: false` et la liste exacte des violations pour bloquer toute tentative non conforme.
 */
export function runRegistrationSecurityAudit(params: {
  username: string;
  email: string;
  password: string;
  language?: 'fr' | 'en';
}): RegistrationSecurityAuditResult {
  const language = params.language || 'fr';
  const username = auditUsernameSecurity(params.username, language);
  const email = auditEmailSecurity(params.email, language);
  const password = auditPasswordSecurity(params.password, {
    email: params.email,
    username: params.username,
    language,
  });

  const blockingErrors = [
    ...username.blockingIssues,
    ...email.blockingIssues,
    ...password.blockingIssues,
  ];

  const usernameScore = username.passed ? 100 : 25;
  const overallScore = Math.round(
    email.score * 0.4 + password.score * 0.45 + usernameScore * 0.15
  );

  return {
    allowed: blockingErrors.length === 0,
    overallScore: blockingErrors.length === 0 ? Math.max(80, overallScore) : Math.min(overallScore, 69),
    timestamp: new Date().toISOString(),
    email,
    password,
    username,
    blockingErrors,
  };
}

/**
 * Suite d'auto-diagnostic exécutable dans la console (window.__lumareelAuthSecurityAudit())
 * pour vérifier que chaque garde-fou bloque correctement les tentatives non conformes.
 */
export function runAuthSecuritySelfDiagnostic(): AuthSecuritySelfDiagnosticReport {
  const vectors: Array<{
    name: string;
    input: { username: string; email: string; password: string };
    expectedAllowed: boolean;
  }> = [
    {
      name: 'Rejet mot de passe trop court',
      input: { username: 'kofi_mensah', email: 'kofi.mensah@gmail.com', password: 'Ab1!' },
      expectedAllowed: false,
    },
    {
      name: 'Rejet mot de passe compromis / courant',
      input: { username: 'kofi_mensah', email: 'kofi.mensah@gmail.com', password: 'Password123!' },
      expectedAllowed: false,
    },
    {
      name: 'Rejet mot de passe contenant le nom d’utilisateur',
      input: { username: 'kofi_mensah', email: 'kofi.mensah@gmail.com', password: 'Kofi_mensah#2026' },
      expectedAllowed: false,
    },
    {
      name: 'Rejet suite clavier (azerty / 12345)',
      input: { username: 'kofi_mensah', email: 'kofi.mensah@gmail.com', password: 'Azerty!99K' },
      expectedAllowed: false,
    },
    {
      name: 'Rejet e-mail jetable (yopmail)',
      input: { username: 'kofi_mensah', email: 'kofi.mensah@yopmail.com', password: 'Lmr#94Secure!Kx' },
      expectedAllowed: false,
    },
    {
      name: 'Rejet e-mail de test / placeholder',
      input: { username: 'kofi_mensah', email: 'test.demo@gmail.com', password: 'Lmr#94Secure!Kx' },
      expectedAllowed: false,
    },
    {
      name: 'Rejet faute de frappe domaine (gamil.com)',
      input: { username: 'kofi_mensah', email: 'kofi.mensah@gamil.com', password: 'Lmr#94Secure!Kx' },
      expectedAllowed: false,
    },
    {
      name: 'Acceptation compte réel conforme',
      input: { username: 'kofi_mensah', email: 'kofi.mensah@gmail.com', password: 'Lmr#94Secure!Kx' },
      expectedAllowed: true,
    },
  ];

  const cases: AuthSecuritySelfDiagnosticCase[] = vectors.map((v) => {
    const res = runRegistrationSecurityAudit({ ...v.input, language: 'fr' });
    return {
      name: v.name,
      expectedAllowed: v.expectedAllowed,
      actualAllowed: res.allowed,
      passed: res.allowed === v.expectedAllowed,
      blockingErrors: res.blockingErrors,
    };
  });

  const passedCases = cases.filter((c) => c.passed).length;
  const report: AuthSecuritySelfDiagnosticReport = {
    timestamp: new Date().toISOString(),
    totalCases: cases.length,
    passedCases,
    allPassed: passedCases === cases.length,
    cases,
  };

  if (typeof console !== 'undefined') {
    console.groupCollapsed(
      `[LUMARÉEL Auth Security Audit] ${passedCases}/${cases.length} contrôles conformes`
    );
    cases.forEach((c) => {
      console.info(
        `${c.passed ? '[OK]' : '[FAIL]'} ${c.name} -> autorisé=${c.actualAllowed}`,
        c.blockingErrors.length > 0 ? c.blockingErrors : ''
      );
    });
    console.groupEnd();
  }

  return report;
}

declare global {
  interface Window {
    __lumareelAuthSecurityAudit?: () => AuthSecuritySelfDiagnosticReport;
  }
}

export function registerAuthSecurityAuditDiagnostic(): void {
  if (typeof window === 'undefined') return;
  window.__lumareelAuthSecurityAudit = runAuthSecuritySelfDiagnostic;
}

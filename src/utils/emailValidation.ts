export interface ClientEmailValidationResult {
  valid: boolean;
  normalizedEmail: string;
  reason?: 'empty' | 'syntax' | 'gmail_syntax' | 'alias_not_allowed' | 'typo' | 'disposable' | 'fake_domain';
  error?: string;
  suggestion?: string;
}

/**
 * Regex stricte pour adresses e-mail réelles et professionnelles :
 * - Partie locale : lettres minuscules, chiffres, points simples, tirets ou tirets bas (pas de début/fin par ponctuation, pas de "..")
 * - Domaine : labels alphanumériques valides séparés par des points
 * - TLD : 2 à 24 lettres uniquement (exclut adresses IP et extensions numériques)
 */
export const STRICT_REAL_EMAIL_REGEX =
  /^[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;

const DOMAIN_TYPO_MAP: Record<string, string> = {
  'gamil.com': 'gmail.com',
  'gmial.com': 'gmail.com',
  'gmal.com': 'gmail.com',
  'gmai.com': 'gmail.com',
  'gnail.com': 'gmail.com',
  'gimail.com': 'gmail.com',
  'gmaill.com': 'gmail.com',
  'gemail.com': 'gmail.com',
  'ggmail.com': 'gmail.com',
  'gmil.com': 'gmail.com',
  'gmali.com': 'gmail.com',
  'gmaik.com': 'gmail.com',
  'gmaol.com': 'gmail.com',
  'gmaul.com': 'gmail.com',
  'hmail.com': 'gmail.com',
  'fmail.com': 'gmail.com',
  'gmail.co': 'gmail.com',
  'gmail.fr': 'gmail.com',
  'gmail.con': 'gmail.com',
  'gmail.cm': 'gmail.com',
  'gmail.om': 'gmail.com',
  'gmail.org': 'gmail.com',
  'gmail.net': 'gmail.com',
  'gmail.ci': 'gmail.com',
  'gmail.cmo': 'gmail.com',
  'gmail.comm': 'gmail.com',
  'gmail.xom': 'gmail.com',
  'gmail.cpm': 'gmail.com',
  'gmail.vom': 'gmail.com',
  'gmail.ocm': 'gmail.com',
  'gmail.co.uk': 'gmail.com',
  'hotmal.com': 'hotmail.com',
  'hotmial.com': 'hotmail.com',
  'hotamil.com': 'hotmail.com',
  'hotmaill.com': 'hotmail.com',
  'hotmail.co': 'hotmail.com',
  'hotmail.con': 'hotmail.com',
  'hotmail.cm': 'hotmail.com',
  'outlok.com': 'outlook.com',
  'outllok.com': 'outlook.com',
  'outloo.com': 'outlook.com',
  'outlook.con': 'outlook.com',
  'outlook.co': 'outlook.com',
  'yaho.com': 'yahoo.com',
  'yahooo.com': 'yahoo.com',
  'yhoo.com': 'yahoo.com',
  'yahho.com': 'yahoo.com',
  'yahoo.con': 'yahoo.com',
  'yahoo.cm': 'yahoo.com',
  'iclod.com': 'icloud.com',
  'icoud.com': 'icloud.com',
  'icloude.com': 'icloud.com',
  'icloud.con': 'icloud.com',
  'icloud.co': 'icloud.com',
  'protonmal.com': 'proton.me',
  'protonmail.con': 'proton.me',
};

const BLOCKED_TLDS = new Set([
  'test',
  'invalid',
  'localhost',
  'example',
  'local',
  'internal',
  'lan',
  'home',
  'corp',
  'fake',
]);

const FAKE_OR_TEST_DOMAINS = new Set([
  'example.com',
  'example.org',
  'example.net',
  'test.com',
  'test.fr',
  'test.ci',
  'test.org',
  'fake.com',
  'fake.fr',
  'mail.test',
  'nomail.com',
  'none.com',
  'null.com',
  'a.com',
  'aa.com',
  'abc.com',
  'xyz.com',
  'asdf.com',
  'qwerty.com',
  'lumareel-verify.test',
  'membres.lumareel.co',
]);

const DISPOSABLE_DOMAINS = new Set([
  'yopmail.com',
  'yopmail.fr',
  'yopmail.net',
  'cool.fr.nf',
  'jetable.fr.nf',
  'courriel.fr.nf',
  'moncourrier.fr.nf',
  'mailinator.com',
  'mailinator.net',
  'mailinator2.com',
  'guerrillamail.com',
  'guerrillamail.net',
  'guerrillamail.org',
  'guerrillamail.biz',
  'guerrillamail.de',
  'guerrillamailblock.com',
  'sharklasers.com',
  'grr.la',
  'pokemail.net',
  'spam4.me',
  '10minutemail.com',
  '10minutemail.net',
  '10minutemail.org',
  'tempmail.com',
  'tempmail.net',
  'temp-mail.org',
  'temp-mail.io',
  'tmpmail.org',
  'tmpmail.net',
  'trashmail.com',
  'trashmail.net',
  'trashmail.me',
  'trashmail.io',
  'dispostable.com',
  'maildrop.cc',
  'getnada.com',
  'nada.email',
  'mohmal.com',
  'throwawaymail.com',
  'fakeinbox.com',
  'mintemail.com',
  'mailnesia.com',
  'getairmail.com',
  'emailondeck.com',
  'dropmail.me',
  'harakirimail.com',
  'tempr.email',
  'burnermail.io',
  'mytemp.email',
  'mailcatch.com',
  'inboxkitten.com',
  'moakt.com',
  'tmail.ws',
  'crazymailing.com',
  'jetable.org',
  'jetable.com',
  'jetable.net',
  'mailtemp.info',
  'tempinbox.com',
  'emailfake.com',
  'generator.email',
]);

const DISPOSABLE_PATTERN_RE =
  /(?:^|\.)(?:yopmail|mailinator|guerrillamail|10minutemail|tempmail|temp-mail|trashmail|throwaway|jetable|dispostable|fakemail|burnermail|mohmal)\./i;

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

export function validateRegistrationEmail(
  rawEmail: string,
  language: 'fr' | 'en' = 'fr'
): ClientEmailValidationResult {
  const isEn = language === 'en';
  const normalizedEmail = String(rawEmail || '').trim().toLowerCase();

  if (!normalizedEmail) {
    return {
      valid: false,
      normalizedEmail,
      reason: 'empty',
      error: isEn
        ? 'Please enter a real personal or professional email address.'
        : 'Veuillez saisir une véritable adresse e-mail personnelle ou professionnelle.',
    };
  }

  if (normalizedEmail.includes('+')) {
    return {
      valid: false,
      normalizedEmail,
      reason: 'alias_not_allowed',
      error: isEn
        ? 'Email aliases with "+" are not allowed. Use your primary email address.'
        : 'Les alias avec « + » ne sont pas autorisés. Utilisez votre adresse e-mail principale.',
    };
  }

  if (
    normalizedEmail.length > 254 ||
    normalizedEmail.includes('..') ||
    !STRICT_REAL_EMAIL_REGEX.test(normalizedEmail)
  ) {
    return {
      valid: false,
      normalizedEmail,
      reason: 'syntax',
      error: isEn
        ? 'Invalid email format. Use a real email address (e.g. name@domain.com) with no spaces or invalid characters.'
        : 'Format d’e-mail invalide. Utilisez une adresse réelle (ex. prenom.nom@domaine.com) sans espace ni caractère interdit.',
    };
  }

  const atIndex = normalizedEmail.lastIndexOf('@');
  const local = normalizedEmail.slice(0, atIndex);
  const domain = normalizedEmail.slice(atIndex + 1);
  const tld = domain.split('.').pop() || '';

  if (local.length > 64) {
    return {
      valid: false,
      normalizedEmail,
      reason: 'syntax',
      error: isEn ? 'Email address is too long.' : 'Adresse e-mail trop longue ou invalide.',
    };
  }

  // Provider typo check
  if (DOMAIN_TYPO_MAP[domain]) {
    const suggestion = `${local}@${DOMAIN_TYPO_MAP[domain]}`;
    return {
      valid: false,
      normalizedEmail,
      reason: 'typo',
      suggestion,
      error: isEn
        ? `Domain typo detected ("${domain}"). Did you mean ${suggestion}?`
        : `Faute de frappe dans le domaine (« ${domain} »). Vouliez-vous dire ${suggestion} ?`,
    };
  }

  if (domain !== 'gmail.com' && domain !== 'googlemail.com') {
    const dist = levenshtein(domain, 'gmail.com');
    const domainBase = domain.split('.')[0] || '';
    if (
      dist <= 2 ||
      domain.startsWith('gmail.') ||
      (domainBase.length >= 4 && domainBase.length <= 7 && levenshtein(domainBase, 'gmail') <= 1)
    ) {
      const suggestion = `${local}@gmail.com`;
      return {
        valid: false,
        normalizedEmail,
        reason: 'typo',
        suggestion,
        error: isEn
          ? `Misspelled Gmail domain ("${domain}"). Use ${suggestion} instead.`
          : `Adresse Gmail mal orthographiée (« ${domain} »). Utilisez plutôt ${suggestion}.`,
      };
    }
  }

  // Block fake / test TLDs & domains
  if (BLOCKED_TLDS.has(tld) || FAKE_OR_TEST_DOMAINS.has(domain)) {
    return {
      valid: false,
      normalizedEmail,
      reason: 'fake_domain',
      error: isEn
        ? 'Test or placeholder email addresses are not accepted. Please use a real email address.'
        : 'Les adresses e-mail de test ou fictives ne sont pas acceptées. Utilisez une véritable adresse e-mail.',
    };
  }

  // Block disposable / temporary email providers
  if (DISPOSABLE_DOMAINS.has(domain) || DISPOSABLE_PATTERN_RE.test(domain)) {
    return {
      valid: false,
      normalizedEmail,
      reason: 'disposable',
      error: isEn
        ? 'Disposable or temporary email addresses are blocked. Please use a real personal or professional email.'
        : 'Les adresses e-mail jetables ou temporaires sont interdites. Utilisez une adresse e-mail réelle ou professionnelle.',
    };
  }

  // Strict real Gmail local-part validation
  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    if (!/^[a-z0-9.]+$/.test(local) || local.startsWith('.') || local.endsWith('.') || local.includes('..')) {
      return {
        valid: false,
        normalizedEmail,
        reason: 'gmail_syntax',
        error: isEn
          ? 'Invalid Gmail address: only letters, numbers and single dots are allowed before @gmail.com.'
          : 'Adresse Gmail invalide : seuls les lettres, chiffres et points simples sont autorisés avant @gmail.com.',
      };
    }
    const stripped = local.replace(/\./g, '');
    if (stripped.length < 6 || stripped.length > 30) {
      return {
        valid: false,
        normalizedEmail,
        reason: 'gmail_syntax',
        error: isEn
          ? 'Invalid Gmail address: a real Gmail username must be 6 to 30 characters long.'
          : 'Adresse Gmail invalide : un identifiant Gmail réel comporte entre 6 et 30 caractères.',
      };
    }
  }

  return {
    valid: true,
    normalizedEmail,
  };
}

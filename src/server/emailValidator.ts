import dns from 'dns';

export interface EmailValidationResult {
  valid: boolean;
  normalizedEmail: string;
  canonicalEmail: string;
  error?: string;
  suggestion?: string;
  reason?:
    | 'empty'
    | 'syntax'
    | 'gmail_syntax'
    | 'gmail_alias_not_allowed'
    | 'typo'
    | 'disposable'
    | 'fake_domain'
    | 'no_mx';
}

const STRICT_EMAIL_RE =
  /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;

const DOMAIN_TYPO_MAP: Record<string, string> = {
  // Gmail typos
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
  // Hotmail / Outlook / Live typos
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
  // Yahoo typos
  'yaho.com': 'yahoo.com',
  'yahooo.com': 'yahoo.com',
  'yhoo.com': 'yahoo.com',
  'yahho.com': 'yahoo.com',
  'yahoo.con': 'yahoo.com',
  'yahoo.cm': 'yahoo.com',
  // iCloud typos
  'iclod.com': 'icloud.com',
  'icoud.com': 'icloud.com',
  'icloude.com': 'icloud.com',
  'icloud.con': 'icloud.com',
  'icloud.co': 'icloud.com',
  // Proton typos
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

const FAKE_OR_RESERVED_DOMAINS = new Set([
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
  'mailinator.com',
  'mailinator.net',
  'guerrillamail.com',
  'guerrillamail.net',
  'guerrillamail.org',
  'guerrillamailblock.com',
  'sharklasers.com',
  'grr.la',
  '10minutemail.com',
  '10minutemail.net',
  'tempmail.com',
  'temp-mail.org',
  'temp-mail.io',
  'trashmail.com',
  'trashmail.net',
  'trashmail.me',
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
  'spam4.me',
  'mytemp.email',
  'mailcatch.com',
  'inboxkitten.com',
  'moakt.com',
  'tmail.ws',
  'tmpmail.org',
  'tmpmail.net',
  'crazymailing.com',
]);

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

/**
 * Canonicalizes an email address to prevent duplicate signups using
 * capitalization, Gmail dots, @googlemail.com, or +alias tricks.
 */
export function canonicalizeEmail(rawEmail: string): string {
  const clean = String(rawEmail || '').trim().toLowerCase();
  const atIndex = clean.lastIndexOf('@');
  if (atIndex <= 0) return clean;
  let local = clean.slice(0, atIndex);
  let domain = clean.slice(atIndex + 1);

  if (domain === 'googlemail.com' || domain === 'gmail.com') {
    domain = 'gmail.com';
    const plusIdx = local.indexOf('+');
    if (plusIdx !== -1) local = local.slice(0, plusIdx);
    local = local.replace(/\./g, '');
  } else if (
    domain === 'outlook.com' ||
    domain === 'hotmail.com' ||
    domain === 'live.com' ||
    domain === 'icloud.com' ||
    domain === 'me.com' ||
    domain === 'proton.me' ||
    domain === 'protonmail.com'
  ) {
    const plusIdx = local.indexOf('+');
    if (plusIdx !== -1) local = local.slice(0, plusIdx);
  }

  return `${local}@${domain}`;
}

const mxCache = new Map<string, { valid: boolean; expiresAt: number }>();
const MX_CACHE_TTL_MS = 10 * 60 * 1000;

async function hasValidMxRecord(domain: string): Promise<'valid' | 'invalid' | 'dns_unavailable'> {
  const cached = mxCache.get(domain);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.valid ? 'valid' : 'invalid';
  }

  const timeoutPromise = new Promise<never>((_, reject) => {
    setTimeout(() => reject(Object.assign(new Error('DNS_TIMEOUT'), { code: 'ETIMEOUT' })), 3500);
  });

  try {
    const records = (await Promise.race([
      dns.promises.resolveMx(domain),
      timeoutPromise,
    ])) as dns.MxRecord[];

    // RFC 7505: a single MX record with exchange "." or "" explicitly means domain accepts NO mail
    const validRecords = Array.isArray(records)
      ? records.filter((r) => r && typeof r.exchange === 'string' && r.exchange.trim() !== '' && r.exchange.trim() !== '.')
      : [];

    const isValid = validRecords.length > 0;
    mxCache.set(domain, { valid: isValid, expiresAt: Date.now() + MX_CACHE_TTL_MS });
    return isValid ? 'valid' : 'invalid';
  } catch (err: any) {
    const code = String(err?.code || '').toUpperCase();
    if (code === 'ENOTFOUND' || code === 'ENODATA' || code === 'NOTFOUND' || code === 'NODATA') {
      mxCache.set(domain, { valid: false, expiresAt: Date.now() + MX_CACHE_TTL_MS });
      return 'invalid';
    }
    return 'dns_unavailable';
  }
}

/**
 * Performs strict real-mode email validation:
 * 1. RFC syntax & length checks
 * 2. Provider domain typo detection (Gmail, Hotmail, Outlook, Yahoo, iCloud, Proton)
 * 3. Strict Gmail local-part validation (6-30 chars, only a-z, 0-9, dots, no + aliases)
 * 4. Fake / test / disposable domain blocking
 * 5. Real DNS MX server lookup to ensure the domain actually receives mail
 */
export async function validateRealEmail(
  rawEmail: string,
  options: { checkMx?: boolean } = {}
): Promise<EmailValidationResult> {
  const normalizedEmail = String(rawEmail || '').trim().toLowerCase();
  const canonicalEmail = canonicalizeEmail(normalizedEmail);

  if (!normalizedEmail) {
    return {
      valid: false,
      normalizedEmail,
      canonicalEmail,
      reason: 'empty',
      error: 'Veuillez saisir une adresse e-mail réelle.',
    };
  }

  if (normalizedEmail.length > 254 || !STRICT_EMAIL_RE.test(normalizedEmail)) {
    return {
      valid: false,
      normalizedEmail,
      canonicalEmail,
      reason: 'syntax',
      error: 'Format d’adresse e-mail invalide. Vérifiez qu’il n’y a ni espace ni caractère incorrect.',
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
      canonicalEmail,
      reason: 'syntax',
      error: 'Adresse e-mail trop longue ou invalide.',
    };
  }

  // Exact typo map check
  if (DOMAIN_TYPO_MAP[domain]) {
    const suggestedDomain = DOMAIN_TYPO_MAP[domain];
    const suggestion = `${local}@${suggestedDomain}`;
    return {
      valid: false,
      normalizedEmail,
      canonicalEmail,
      reason: 'typo',
      suggestion,
      error: `Erreur dans le domaine « ${domain} ». Vouliez-vous dire ${suggestion} ?`,
    };
  }

  // Catch near-miss Gmail typos (e.g. gmali.com, gmail.con, gmaill.fr, etc.)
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
        canonicalEmail,
        reason: 'typo',
        suggestion,
        error: `Adresse Gmail mal orthographiée (« ${domain} »). Utilisez plutôt ${suggestion}.`,
      };
    }
  }

  // Block fake/test TLDs and reserved/test domains
  if (BLOCKED_TLDS.has(tld) || FAKE_OR_RESERVED_DOMAINS.has(domain)) {
    return {
      valid: false,
      normalizedEmail,
      canonicalEmail,
      reason: 'fake_domain',
      error: 'Les adresses e-mail de test ou fictives ne sont pas autorisées. Utilisez une véritable adresse e-mail.',
    };
  }

  // Block disposable / temporary email services
  if (DISPOSABLE_DOMAINS.has(domain)) {
    return {
      valid: false,
      normalizedEmail,
      canonicalEmail,
      reason: 'disposable',
      error: 'Les adresses e-mail jetables ou temporaires ne sont pas acceptées. Utilisez votre véritable adresse e-mail.',
    };
  }

  // Strict real Gmail local-part validation
  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    if (local.includes('+')) {
      return {
        valid: false,
        normalizedEmail,
        canonicalEmail,
        reason: 'gmail_alias_not_allowed',
        error: 'Les alias Gmail avec « + » ne sont pas autorisés. Utilisez votre adresse Gmail principale.',
      };
    }
    if (!/^[a-z0-9.]+$/.test(local)) {
      return {
        valid: false,
        normalizedEmail,
        canonicalEmail,
        reason: 'gmail_syntax',
        error: 'Adresse Gmail invalide : seuls les lettres, chiffres et points (.) sont autorisés avant @gmail.com.',
      };
    }
    if (local.startsWith('.') || local.endsWith('.') || local.includes('..')) {
      return {
        valid: false,
        normalizedEmail,
        canonicalEmail,
        reason: 'gmail_syntax',
        error: 'Adresse Gmail invalide : vérifiez les points dans votre adresse avant @gmail.com.',
      };
    }
    const stripped = local.replace(/\./g, '');
    if (stripped.length < 6 || stripped.length > 30) {
      return {
        valid: false,
        normalizedEmail,
        canonicalEmail,
        reason: 'gmail_syntax',
        error: 'Adresse Gmail invalide : un identifiant Gmail réel comporte entre 6 et 30 caractères.',
      };
    }
  }

  // Real DNS MX record verification
  if (options.checkMx !== false) {
    const mxStatus = await hasValidMxRecord(domain);
    if (mxStatus === 'invalid') {
      return {
        valid: false,
        normalizedEmail,
        canonicalEmail,
        reason: 'no_mx',
        error: `Le domaine « ${domain} » n’existe pas ou ne peut pas recevoir d’e-mails. Utilisez une adresse e-mail réelle.`,
      };
    }
  }

  return {
    valid: true,
    normalizedEmail,
    canonicalEmail,
  };
}

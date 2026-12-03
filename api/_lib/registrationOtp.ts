import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Gestion sécurisée des codes de confirmation d'inscription (OTP à 6 chiffres).
 *
 * - Jeton scellé par chiffrement authentifié AES-256-GCM (jamais lisible ni falsifiable côté client).
 * - Le mot de passe n'est jamais inclus dans le jeton.
 * - Comparaison en temps constant (crypto.timingSafeEqual), expiration 15 min, max 5 essais, usage unique.
 * - Anti-spam d'envoi (délai minimal 30s, max 5 envois / 15 min via mémoire + journal transactional_emails).
 */

export const REGISTRATION_OTP_TTL_MINUTES = 15;
export const REGISTRATION_OTP_TTL_MS = REGISTRATION_OTP_TTL_MINUTES * 60 * 1000;
export const REGISTRATION_OTP_MAX_ATTEMPTS = 5;
export const REGISTRATION_OTP_RESEND_COOLDOWN_MS = 30 * 1000;
export const REGISTRATION_OTP_MAX_SENDS_WINDOW = 5;
export const REGISTRATION_OTP_SEND_WINDOW_MS = 15 * 60 * 1000;

interface SealedRegistrationPayload {
  u: string; // username
  e: string; // normalized email
  r: string; // validated referral code or ''
  n: string; // unique nonce
  h: string; // sha256(code:nonce:exp)
  exp: number;
}

const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

const nonceAttempts = new Map<string, { attempts: number; exp: number }>();
const consumedNonces = new Map<string, number>();
const emailSendHistory = new Map<string, number[]>();

function getEncryptionKey(): Buffer {
  const secret =
    (process.env.SESSION_SECRET || '').trim() ||
    (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim() ||
    EPHEMERAL_FALLBACK_SECRET;
  return crypto.createHash('sha256').update(`lumareel:registration-otp:v1:${secret}`).digest();
}

function hashOtpCode(code: string, nonce: string, exp: number): string {
  return crypto.createHash('sha256').update(`${code}:${nonce}:${exp}`).digest('hex');
}

function pruneExpiredMaps(now: number): void {
  if (nonceAttempts.size > 500) {
    for (const [key, entry] of nonceAttempts.entries()) {
      if (entry.exp < now) nonceAttempts.delete(key);
    }
  }
  if (consumedNonces.size > 500) {
    for (const [key, exp] of consumedNonces.entries()) {
      if (exp < now) consumedNonces.delete(key);
    }
  }
  if (emailSendHistory.size > 500) {
    for (const [key, timestamps] of emailSendHistory.entries()) {
      const fresh = timestamps.filter((t) => now - t < REGISTRATION_OTP_SEND_WINDOW_MS);
      if (fresh.length === 0) emailSendHistory.delete(key);
      else emailSendHistory.set(key, fresh);
    }
  }
}

export function generateSixDigitOtp(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export async function checkRegistrationOtpSendLimit(
  email: string,
  adminDb?: SupabaseClient | null
): Promise<{ allowed: boolean; retryAfterSeconds?: number; error?: string }> {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const now = Date.now();
  pruneExpiredMaps(now);

  const localHistory = (emailSendHistory.get(cleanEmail) || []).filter(
    (t) => now - t < REGISTRATION_OTP_SEND_WINDOW_MS
  );
  if (localHistory.length > 0) {
    const lastSent = localHistory[localHistory.length - 1];
    const elapsed = now - lastSent;
    if (elapsed < REGISTRATION_OTP_RESEND_COOLDOWN_MS) {
      const wait = Math.max(1, Math.ceil((REGISTRATION_OTP_RESEND_COOLDOWN_MS - elapsed) / 1000));
      return {
        allowed: false,
        retryAfterSeconds: wait,
        error: `Veuillez patienter ${wait} s avant de demander un nouveau code.`,
      };
    }
    if (localHistory.length >= REGISTRATION_OTP_MAX_SENDS_WINDOW) {
      return {
        allowed: false,
        retryAfterSeconds: 60,
        error: 'Trop de codes demandés récemment. Patientez quelques minutes avant de réessayer.',
      };
    }
  }

  // Limite distribuée côté Supabase (protège aussi entre plusieurs instances serverless)
  if (adminDb) {
    try {
      const windowStartIso = new Date(now - REGISTRATION_OTP_SEND_WINDOW_MS).toISOString();
      const { data } = await adminDb
        .from('transactional_emails')
        .select('sent_at')
        .eq('recipient', cleanEmail)
        .eq('type', 'registration_verification')
        .gte('sent_at', windowStartIso)
        .order('sent_at', { ascending: false })
        .limit(REGISTRATION_OTP_MAX_SENDS_WINDOW + 1);

      if (Array.isArray(data) && data.length > 0) {
        const latestMs = Date.parse(String(data[0]?.sent_at || ''));
        if (Number.isFinite(latestMs) && now - latestMs < REGISTRATION_OTP_RESEND_COOLDOWN_MS) {
          const wait = Math.max(1, Math.ceil((REGISTRATION_OTP_RESEND_COOLDOWN_MS - (now - latestMs)) / 1000));
          return {
            allowed: false,
            retryAfterSeconds: wait,
            error: `Veuillez patienter ${wait} s avant de demander un nouveau code.`,
          };
        }
        if (data.length >= REGISTRATION_OTP_MAX_SENDS_WINDOW) {
          return {
            allowed: false,
            retryAfterSeconds: 60,
            error: 'Trop de codes demandés récemment. Patientez quelques minutes avant de réessayer.',
          };
        }
      }
    } catch {
      // Non bloquant si la table transactional_emails n'est pas joignable
    }
  }

  return { allowed: true };
}

export function recordRegistrationOtpSent(email: string): void {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const now = Date.now();
  const history = (emailSendHistory.get(cleanEmail) || []).filter(
    (t) => now - t < REGISTRATION_OTP_SEND_WINDOW_MS
  );
  history.push(now);
  emailSendHistory.set(cleanEmail, history);
}

export function sealRegistrationChallenge(params: {
  username: string;
  email: string;
  referralCode?: string | null;
  code: string;
}): { token: string; expiresAt: number } {
  const nonce = crypto.randomBytes(16).toString('hex');
  const exp = Date.now() + REGISTRATION_OTP_TTL_MS;
  const payload: SealedRegistrationPayload = {
    u: params.username.trim().toLowerCase(),
    e: params.email.trim().toLowerCase(),
    r: String(params.referralCode || '').trim().toUpperCase(),
    n: nonce,
    h: hashOtpCode(params.code.trim(), nonce, exp),
    exp,
  };

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  const token = `v1.${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
  return { token, expiresAt: exp };
}

export type VerifyRegistrationChallengeResult =
  | {
      valid: true;
      username: string;
      email: string;
      referralCode: string;
      nonce: string;
      expiresAt: number;
    }
  | {
      valid: false;
      error: string;
      expired?: boolean;
      locked?: boolean;
    };

export function verifyRegistrationChallenge(
  token: string,
  submittedCode: string
): VerifyRegistrationChallengeResult {
  const rawToken = String(token || '').trim();
  const cleanCode = String(submittedCode || '').replace(/\s+/g, '');
  if (!rawToken || !/^[0-9]{6}$/.test(cleanCode)) {
    return { valid: false, error: 'Veuillez saisir le code de confirmation à 6 chiffres.' };
  }

  const parts = rawToken.split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    return { valid: false, error: 'Session de confirmation invalide. Demandez un nouveau code.' };
  }

  let payload: SealedRegistrationPayload;
  try {
    const iv = Buffer.from(parts[1], 'base64url');
    const tag = Buffer.from(parts[2], 'base64url');
    const encrypted = Buffer.from(parts[3], 'base64url');
    if (iv.length !== 12 || tag.length !== 16 || encrypted.length === 0) {
      return { valid: false, error: 'Session de confirmation invalide. Demandez un nouveau code.' };
    }
    const decipher = crypto.createDecipheriv('aes-256-gcm', getEncryptionKey(), iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
    payload = JSON.parse(decrypted) as SealedRegistrationPayload;
  } catch {
    return { valid: false, error: 'Session de confirmation invalide ou expirée. Demandez un nouveau code.' };
  }

  const now = Date.now();
  pruneExpiredMaps(now);

  if (!payload?.u || !payload?.e || !payload?.n || !payload?.h || !payload?.exp) {
    return { valid: false, error: 'Session de confirmation invalide. Demandez un nouveau code.' };
  }
  if (payload.exp < now) {
    return { valid: false, expired: true, error: 'Ce code a expiré. Demandez un nouveau code.' };
  }
  if (consumedNonces.has(payload.n)) {
    return { valid: false, expired: true, error: 'Ce code a déjà été utilisé.' };
  }

  const currentAttempts = nonceAttempts.get(payload.n)?.attempts || 0;
  if (currentAttempts >= REGISTRATION_OTP_MAX_ATTEMPTS) {
    return {
      valid: false,
      locked: true,
      error: 'Trop de tentatives incorrectes. Demandez un nouveau code.',
    };
  }

  const candidateHash = hashOtpCode(cleanCode, payload.n, payload.exp);
  const storedHash = String(payload.h);
  const isMatch =
    candidateHash.length === storedHash.length &&
    crypto.timingSafeEqual(Buffer.from(candidateHash), Buffer.from(storedHash));

  if (!isMatch) {
    const nextAttempts = currentAttempts + 1;
    nonceAttempts.set(payload.n, { attempts: nextAttempts, exp: payload.exp });
    if (nextAttempts >= REGISTRATION_OTP_MAX_ATTEMPTS) {
      return {
        valid: false,
        locked: true,
        error: 'Trop de tentatives incorrectes. Demandez un nouveau code.',
      };
    }
    return { valid: false, error: 'Code de confirmation incorrect.' };
  }

  return {
    valid: true,
    username: payload.u,
    email: payload.e,
    referralCode: payload.r || '',
    nonce: payload.n,
    expiresAt: payload.exp,
  };
}

export function consumeRegistrationChallengeNonce(nonce: string, expiresAt: number): void {
  consumedNonces.set(nonce, expiresAt);
  nonceAttempts.delete(nonce);
}

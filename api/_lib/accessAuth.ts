import crypto from 'crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * LUMARÉEL ACCESS — Isolated Identity & Cryptographic Auth Primitives
 *
 * Completely independent from Supabase Auth (auth.users / public.users):
 * - Passwords hashed with Node.js crypto.scrypt (N=16384, r=8, p=1, 64-byte key) + timingSafeEqual.
 * - Opaque 256-bit revocable sessions stored as SHA-256 hashes in public.access_sessions.
 * - Isolated HttpOnly cookie (`lumareel_access_session`, Path=/api/access) + `X-Access-Token` header.
 * - WebCrypto ECDSA P-256 cryptographic device binding challenge verification.
 * - In-memory sliding-window rate limiter to protect auth endpoints from brute force / abuse.
 */

export const ACCESS_SESSION_COOKIE = 'lumareel_access_session';
export const ACCESS_SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days
export const EMAIL_VERIFY_TTL_MS = 1000 * 60 * 60 * 24; // 24 hours
export const PASSWORD_RESET_TTL_MS = 1000 * 60 * 60; // 1 hour
export const INVITATION_TTL_MS = 1000 * 60 * 60 * 72; // 72 hours

const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1, keylen: 64 };
const CHALLENGE_TTL_MS = 1000 * 60 * 5; // 5 minutes
const CHALLENGE_SECRET =
  process.env.ACCESS_CHALLENGE_SECRET ||
  process.env.SESSION_SECRET ||
  crypto.randomBytes(32).toString('hex');

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function generateOpaqueToken(prefix = ''): { raw: string; hash: string } {
  const random = crypto.randomBytes(32).toString('hex');
  const raw = prefix ? `${prefix}${random}` : random;
  return { raw, hash: sha256Hex(raw) };
}

export async function hashAccessPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(
      password,
      salt,
      SCRYPT_PARAMS.keylen,
      { N: SCRYPT_PARAMS.N, r: SCRYPT_PARAMS.r, p: SCRYPT_PARAMS.p },
      (err, key) => (err ? reject(err) : resolve(key))
    );
  });
  return `scrypt$${SCRYPT_PARAMS.N}$${SCRYPT_PARAMS.r}$${SCRYPT_PARAMS.p}$${salt}$${derived.toString('hex')}`;
}

export async function verifyAccessPassword(password: string, storedHash: string): Promise<boolean> {
  try {
    const parts = String(storedHash || '').split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
    const N = Number(parts[1]);
    const r = Number(parts[2]);
    const p = Number(parts[3]);
    const salt = parts[4];
    const expectedHex = parts[5];
    if (!salt || !expectedHex || !Number.isFinite(N) || !Number.isFinite(r) || !Number.isFinite(p)) {
      return false;
    }
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    const derived = await new Promise<Buffer>((resolve, reject) => {
      crypto.scrypt(password, salt, expectedBuf.length, { N, r, p }, (err, key) =>
        err ? reject(err) : resolve(key)
      );
    });
    if (derived.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derived, expectedBuf);
  } catch {
    return false;
  }
}

export function evaluatePasswordStrength(password: string): {
  valid: boolean;
  score: number;
  error?: string;
} {
  const pwd = String(password || '');
  if (pwd.length < 8) {
    return { valid: false, score: 0, error: 'Le mot de passe doit contenir au moins 8 caractères.' };
  }
  if (pwd.length > 128) {
    return { valid: false, score: 0, error: 'Le mot de passe ne doit pas dépasser 128 caractères.' };
  }
  let score = 1;
  if (/[a-z]/.test(pwd) && /[A-Z]/.test(pwd)) score += 1;
  if (/\d/.test(pwd)) score += 1;
  if (/[^A-Za-z0-9]/.test(pwd) || pwd.length >= 12) score += 1;
  if (score < 2) {
    return {
      valid: false,
      score,
      error: 'Utilisez au moins 8 caractères incluant des lettres et un chiffre ou symbole.',
    };
  }
  return { valid: true, score };
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function setAccessSessionCookie(res: VercelResponse, rawToken: string): void {
  const maxAgeSec = Math.floor(ACCESS_SESSION_TTL_MS / 1000);
  const parts = [
    `${ACCESS_SESSION_COOKIE}=${encodeURIComponent(rawToken)}`,
    'HttpOnly',
    'Secure',
    'SameSite=None',
    'Partitioned',
    'Path=/api/access',
    `Max-Age=${maxAgeSec}`,
  ];
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearAccessSessionCookie(res: VercelResponse): void {
  const parts = [
    `${ACCESS_SESSION_COOKIE}=`,
    'HttpOnly',
    'Secure',
    'SameSite=None',
    'Partitioned',
    'Path=/api/access',
    'Max-Age=0',
  ];
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function extractAccessSessionToken(req: VercelRequest): { token: string; viaCookie: boolean } {
  const customHeader = String(req.headers['x-access-token'] || '').trim();
  if (customHeader && customHeader.startsWith('lac_')) {
    return { token: customHeader, viaCookie: false };
  }
  const authHeader = String(req.headers.authorization || '').trim();
  if (authHeader.startsWith('Bearer lac_')) {
    return { token: authHeader.slice(7).trim(), viaCookie: false };
  }
  const cookies = parseCookies(req.headers.cookie);
  const fromCookie = String(cookies[ACCESS_SESSION_COOKIE] || '').trim();
  if (fromCookie && fromCookie.startsWith('lac_')) {
    return { token: fromCookie, viaCookie: true };
  }
  return { token: '', viaCookie: false };
}

export function verifyAccessCsrf(req: VercelRequest, viaCookie: boolean): boolean {
  if (!viaCookie) return true;
  const method = String(req.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;

  const xRequestedWith = String(req.headers['x-requested-with'] || '').trim().toLowerCase();
  if (xRequestedWith === 'xmlhttprequest') return true;

  const origin = String(req.headers.origin || '').trim();
  const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (origin && hostHeader) {
    try {
      const parsedOrigin = new URL(origin);
      if (parsedOrigin.host.toLowerCase() === hostHeader) return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function extractIpHint(req: VercelRequest): string {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const raw = fwd || String(req.socket?.remoteAddress || '').trim();
  return raw ? raw.slice(0, 64) : 'unknown';
}

// Sliding-window rate limiter per endpoint key + client identifier
const rateLimitBuckets = new Map<string, { count: number; resetAt: number }>();

export function checkAccessRateLimit(
  scope: string,
  identifier: string,
  maxRequests: number,
  windowMs: number
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const key = `${scope}:${identifier.toLowerCase()}`;
  const existing = rateLimitBuckets.get(key);
  if (!existing || existing.resetAt <= now) {
    rateLimitBuckets.set(key, { count: 1, resetAt: now + windowMs });
    if (rateLimitBuckets.size > 6000) {
      for (const [k, v] of rateLimitBuckets.entries()) {
        if (v.resetAt <= now) rateLimitBuckets.delete(k);
      }
    }
    return { allowed: true, retryAfterSec: 0 };
  }
  existing.count += 1;
  if (existing.count > maxRequests) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)) };
  }
  return { allowed: true, retryAfterSec: 0 };
}

/**
 * Signed short-lived challenge for ECDSA P-256 device binding.
 * Proves the device holds the WebCrypto private key corresponding to publicKeyJwk.
 */
export function createDeviceBindChallenge(accountId: string, deviceId: string): {
  challenge: string;
  expiresAt: number;
} {
  const expiresAt = Date.now() + CHALLENGE_TTL_MS;
  const nonce = crypto.randomBytes(16).toString('hex');
  const payload = `${accountId}.${deviceId}.${expiresAt}.${nonce}`;
  const mac = crypto.createHmac('sha256', CHALLENGE_SECRET).update(payload).digest('hex');
  return { challenge: `${payload}.${mac}`, expiresAt };
}

export function verifyDeviceBindChallengeAndSignature(params: {
  accountId: string;
  deviceId: string;
  challenge: string;
  signatureBase64: string;
  publicKeyJwk: JsonWebKey;
}): { ok: boolean; error?: string } {
  try {
    const parts = String(params.challenge || '').split('.');
    if (parts.length !== 5) return { ok: false, error: 'Défi cryptographique invalide.' };
    const [accId, devId, expStr, nonce, mac] = parts;
    if (accId !== params.accountId || devId !== params.deviceId) {
      return { ok: false, error: 'Défi cryptographique non concordant.' };
    }
    const exp = Number(expStr);
    if (!Number.isFinite(exp) || exp < Date.now()) {
      return { ok: false, error: 'Défi cryptographique expiré. Réessayez.' };
    }
    const expectedMac = crypto
      .createHmac('sha256', CHALLENGE_SECRET)
      .update(`${accId}.${devId}.${expStr}.${nonce}`)
      .digest('hex');
    const a = Buffer.from(mac, 'hex');
    const b = Buffer.from(expectedMac, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { ok: false, error: 'Signature du défi serveur invalide.' };
    }

    // Verify WebCrypto ECDSA P-256 signature (IEEE P1363 format r||s, 64 bytes)
    const keyObj = crypto.createPublicKey({
      key: params.publicKeyJwk as any,
      format: 'jwk',
    });
    const sigBuf = Buffer.from(String(params.signatureBase64 || ''), 'base64');
    const valid = crypto.verify(
      'sha256',
      Buffer.from(params.challenge, 'utf8'),
      { key: keyObj, dsaEncoding: 'ieee-p1363' },
      sigBuf
    );
    if (!valid) {
      return { ok: false, error: 'Vérification cryptographique de l’appareil échouée.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Clé publique ou signature d’appareil invalide.' };
  }
}

export interface AccessAccountRecord {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  full_name: string;
  phone?: string | null;
  avatar_url?: string | null;
  status: 'pending_verification' | 'active' | 'suspended' | 'disabled';
  status_reason?: string | null;
  email_verified: boolean;
  email_verified_at?: string | null;
  pending_email?: string | null;
  activated_at?: string | null;
  allow_multi_device: boolean;
  last_login_at?: string | null;
  suspended_at?: string | null;
  disabled_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface AuthenticatedAccessAgent {
  account: AccessAccountRecord;
  sessionId: string;
  sessionDeviceId?: string | null;
  viaCookie: boolean;
}

export async function getAuthenticatedAccessAgent(
  req: VercelRequest,
  db: SupabaseClient,
  options: { allowUnverified?: boolean } = {}
): Promise<
  | { ok: true; agent: AuthenticatedAccessAgent }
  | { ok: false; status: number; code: string; error: string }
> {
  const { token, viaCookie } = extractAccessSessionToken(req);
  if (!token) {
    return {
      ok: false,
      status: 401,
      code: 'UNAUTHENTICATED',
      error: 'Connectez-vous avec votre compte agent LUMARÉEL ACCESS.',
    };
  }
  if (!verifyAccessCsrf(req, viaCookie)) {
    return {
      ok: false,
      status: 403,
      code: 'CSRF_BLOCKED',
      error: 'Requête bloquée par la protection de session LUMARÉEL ACCESS.',
    };
  }

  const tokenHash = sha256Hex(token);
  const { data: session, error: sessErr } = await db
    .from('access_sessions')
    .select('id, account_id, device_id, expires_at, revoked_at')
    .eq('token_hash', tokenHash)
    .maybeSingle();

  if (sessErr) throw sessErr;
  if (!session || session.revoked_at || new Date(session.expires_at).getTime() <= Date.now()) {
    return {
      ok: false,
      status: 401,
      code: 'SESSION_EXPIRED',
      error: 'Votre session LUMARÉEL ACCESS a expiré ou a été révoquée. Reconnectez-vous.',
    };
  }

  const { data: account, error: accErr } = await db
    .from('access_accounts')
    .select(
      'id, email, first_name, last_name, full_name, phone, avatar_url, status, status_reason, email_verified, email_verified_at, pending_email, activated_at, allow_multi_device, last_login_at, suspended_at, disabled_at, created_at, updated_at'
    )
    .eq('id', session.account_id)
    .maybeSingle();

  if (accErr) throw accErr;
  if (!account) {
    return {
      ok: false,
      status: 401,
      code: 'ACCOUNT_NOT_FOUND',
      error: 'Compte agent introuvable.',
    };
  }

  if (account.status === 'suspended') {
    return {
      ok: false,
      status: 403,
      code: 'ACCOUNT_SUSPENDED',
      error: account.status_reason
        ? `Votre compte LUMARÉEL ACCESS est suspendu : ${account.status_reason}`
        : 'Votre compte LUMARÉEL ACCESS est suspendu. Contactez l’administration.',
    };
  }

  if (account.status === 'disabled') {
    return {
      ok: false,
      status: 403,
      code: 'ACCOUNT_DISABLED',
      error: 'Votre compte LUMARÉEL ACCESS a été désactivé par l’administration.',
    };
  }

  if (!options.allowUnverified && (!account.email_verified || account.status === 'pending_verification')) {
    return {
      ok: false,
      status: 403,
      code: 'EMAIL_NOT_VERIFIED',
      error: 'Veuillez d’abord confirmer votre adresse email pour activer votre compte LUMARÉEL ACCESS.',
    };
  }

  // Non-blocking activity heartbeat
  void db
    .from('access_sessions')
    .update({ last_seen_at: new Date().toISOString() })
    .eq('id', session.id);

  return {
    ok: true,
    agent: {
      account: account as AccessAccountRecord,
      sessionId: session.id,
      sessionDeviceId: session.device_id || null,
      viaCookie,
    },
  };
}

export async function createAccessSession(
  db: SupabaseClient,
  params: {
    accountId: string;
    deviceId?: string | null;
    deviceLabel?: string | null;
    req: VercelRequest;
  }
): Promise<{ rawToken: string; expiresAt: string; sessionId: string }> {
  const { raw, hash } = generateOpaqueToken('lac_');
  const expiresAt = new Date(Date.now() + ACCESS_SESSION_TTL_MS).toISOString();
  const { data, error } = await db
    .from('access_sessions')
    .insert({
      account_id: params.accountId,
      token_hash: hash,
      device_id: params.deviceId || null,
      device_label: params.deviceLabel || null,
      user_agent: String(params.req.headers['user-agent'] || '').slice(0, 260) || null,
      ip_hint: extractIpHint(params.req),
      expires_at: expiresAt,
    })
    .select('id')
    .single();
  if (error || !data) throw error || new Error('Impossible de créer la session ACCESS.');
  return { rawToken: raw, expiresAt, sessionId: data.id };
}

export async function revokeAllAccessSessions(
  db: SupabaseClient,
  accountId: string,
  reason: string,
  options: { exceptSessionId?: string; onlyDeviceId?: string } = {}
): Promise<void> {
  let q = db
    .from('access_sessions')
    .update({
      revoked_at: new Date().toISOString(),
      revoke_reason: reason.slice(0, 200),
    })
    .eq('account_id', accountId)
    .is('revoked_at', null);

  if (options.exceptSessionId) q = q.neq('id', options.exceptSessionId);
  if (options.onlyDeviceId) q = q.eq('device_id', options.onlyDeviceId);
  await q;
}

export async function issueAccessActionToken(
  db: SupabaseClient,
  params: {
    accountId: string;
    tokenType: 'email_verify' | 'email_change' | 'password_reset';
    targetEmail: string;
    ttlMs: number;
  }
): Promise<{ rawToken: string; expiresAt: string }> {
  // Invalidate any prior unused tokens of the same type for this account
  await db
    .from('access_tokens')
    .update({ revoked_at: new Date().toISOString() })
    .eq('account_id', params.accountId)
    .eq('token_type', params.tokenType)
    .is('used_at', null)
    .is('revoked_at', null);

  const { raw, hash } = generateOpaqueToken('');
  const expiresAt = new Date(Date.now() + params.ttlMs).toISOString();
  const { error } = await db.from('access_tokens').insert({
    account_id: params.accountId,
    token_type: params.tokenType,
    token_hash: hash,
    target_email: params.targetEmail.trim().toLowerCase(),
    expires_at: expiresAt,
  });
  if (error) throw error;
  return { rawToken: raw, expiresAt };
}

export async function recordAccessAudit(
  db: SupabaseClient,
  params: {
    actorType: 'admin' | 'agent' | 'system';
    actorId?: string | null;
    actorEmail?: string | null;
    accountId?: string | null;
    invitationId?: string | null;
    action: string;
    details?: Record<string, unknown>;
    ipHint?: string | null;
  }
): Promise<void> {
  try {
    await db.from('access_audit_logs').insert({
      actor_type: params.actorType,
      actor_id: params.actorId || null,
      actor_email: params.actorEmail || null,
      account_id: params.accountId || null,
      invitation_id: params.invitationId || null,
      action: params.action,
      details: params.details || {},
      ip_hint: params.ipHint || null,
    });
  } catch {
    // non-blocking audit insert
  }
}

export function sanitizeAccountForClient(account: AccessAccountRecord) {
  return {
    id: account.id,
    email: account.email,
    firstName: account.first_name || '',
    lastName: account.last_name || '',
    fullName: account.full_name,
    phone: account.phone || '',
    avatarUrl: account.avatar_url || '',
    status: account.status,
    statusReason: account.status_reason || null,
    emailVerified: Boolean(account.email_verified),
    emailVerifiedAt: account.email_verified_at || null,
    pendingEmail: account.pending_email || null,
    activatedAt: account.activated_at || null,
    allowMultiDevice: Boolean(account.allow_multi_device),
    lastLoginAt: account.last_login_at || null,
    suspendedAt: account.suspended_at || null,
    disabledAt: account.disabled_at || null,
    createdAt: account.created_at,
  };
}

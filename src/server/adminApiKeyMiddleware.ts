import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { db } from './db';

const EPHEMERAL_FALLBACK_KEY = crypto.randomBytes(32).toString('hex');
const SESSION_KEY_PREFIX = 'lmr_adm_';
const SESSION_KEY_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
const ALLOWED_ADMIN_ROLES = new Set(['super_admin', 'box_office', 'admin']);

// Throttle rejected audit log writes per IP+path (1 entry per 60s) to prevent log flooding
const rejectedLogCache = new Map<string, number>();

export interface VerifiedAdminApiKey {
  valid: true;
  mode: 'master_key' | 'session_key';
  userId?: string;
  email: string;
  role: string;
  expiresAt?: number;
}

export interface InvalidAdminApiKey {
  valid: false;
  reason: 'missing' | 'invalid' | 'expired';
}

export type AdminApiKeyVerification = VerifiedAdminApiKey | InvalidAdminApiKey;

function getConfiguredMasterAdminKey(): string {
  return String(process.env.ADMIN_API_KEY || '').trim();
}

function getSigningSecret(): string {
  return getConfiguredMasterAdminKey() || EPHEMERAL_FALLBACK_KEY;
}

export function safeSecretEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length || bufA.length === 0) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Generates a short-lived, session-scoped HMAC-signed admin API key for an already-authenticated
 * Super Admin or Box Office session. Never exposes the raw server ADMIN_API_KEY.
 */
export function issueAdminSessionApiKey(user: {
  id: string;
  email: string;
  role: string;
}): string | null {
  const role = String(user.role || '').trim().toLowerCase();
  const email = String(user.email || '').trim().toLowerCase();
  if (!email || !ALLOWED_ADMIN_ROLES.has(role)) {
    return null;
  }
  const payloadObj = {
    sub: String(user.id || email),
    email,
    role: 'super_admin',
    exp: Date.now() + SESSION_KEY_TTL_MS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payloadB64)
    .digest('hex');
  return `${SESSION_KEY_PREFIX}${payloadB64}.${sig}`;
}

/**
 * Extracts and validates the `x-admin-api-key` request header in constant time.
 * Supports:
 * 1. Direct server-to-server `ADMIN_API_KEY` (configured in server environment)
 * 2. Server-issued short-lived session-scoped admin API key (`lmr_adm_...`)
 */
export function verifyAdminApiKeyHeader(req: Request): AdminApiKeyVerification {
  const rawHeader = req.headers['x-admin-api-key'];
  const providedKey = (Array.isArray(rawHeader) ? rawHeader[0] : String(rawHeader || '')).trim();

  if (!providedKey) {
    return { valid: false, reason: 'missing' };
  }

  // 1. Direct Master ADMIN_API_KEY (constant-time check)
  const configuredMasterKey = getConfiguredMasterAdminKey();
  if (configuredMasterKey && safeSecretEqual(providedKey, configuredMasterKey)) {
    return {
      valid: true,
      mode: 'master_key',
      userId: 'usr_admin_key',
      email: 'bienaodylan428@gmail.com',
      role: 'super_admin',
    };
  }

  // 2. Signed session-scoped admin key (`lmr_adm_<payload>.<sig>`)
  if (providedKey.startsWith(SESSION_KEY_PREFIX)) {
    const rest = providedKey.slice(SESSION_KEY_PREFIX.length);
    const dotIdx = rest.indexOf('.');
    if (dotIdx <= 0) {
      return { valid: false, reason: 'invalid' };
    }
    const payloadB64 = rest.slice(0, dotIdx);
    const providedSig = rest.slice(dotIdx + 1);
    const expectedSig = crypto
      .createHmac('sha256', getSigningSecret())
      .update(payloadB64)
      .digest('hex');

    if (!safeSecretEqual(providedSig, expectedSig)) {
      return { valid: false, reason: 'invalid' };
    }

    try {
      const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
      const exp = Number(payload?.exp || 0);
      if (!exp || Date.now() > exp) {
        return { valid: false, reason: 'expired' };
      }
      const role = String(payload?.role || '').toLowerCase();
      const email = String(payload?.email || '').toLowerCase();
      if (!email || !ALLOWED_ADMIN_ROLES.has(role)) {
        return { valid: false, reason: 'invalid' };
      }
      return {
        valid: true,
        mode: 'session_key',
        userId: String(payload.sub || email),
        email,
        role: 'super_admin',
        expiresAt: exp,
      };
    } catch {
      return { valid: false, reason: 'invalid' };
    }
  }

  return { valid: false, reason: 'invalid' };
}

/**
 * Determines whether a request targets a sensitive Admin Dashboard operation
 * that must carry a verified `x-admin-api-key` header.
 */
export function isSensitiveAdminRequest(req: Request): boolean {
  if (req.method === 'OPTIONS') return false;

  const pathname = (req.path || req.originalUrl || '').split('?')[0];
  const method = req.method.toUpperCase();

  // Bootstrap route used exclusively by an already-authenticated Super Admin session
  // to mint a short-lived session-scoped x-admin-api-key (protected by requireMemberSession)
  if (pathname === '/api/admin/session-key' && method === 'POST') {
    return false;
  }

  // All /api/admin/* endpoints (reads & mutations) require x-admin-api-key
  if (pathname === '/api/admin' || pathname.startsWith('/api/admin/')) {
    return true;
  }

  // Sensitive admin sub-routers outside /api/admin/*
  if (
    pathname.startsWith('/api/payments/admin/') ||
    pathname.startsWith('/api/club/admin/') ||
    pathname.startsWith('/api/membership/admin/') ||
    pathname.startsWith('/api/workshop/')
  ) {
    return true;
  }

  // Sensitive catalog, archive, settings, and physical ticket batch mutations
  const isMutation = method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE';
  if (isMutation) {
    if (
      pathname === '/api/events' ||
      pathname.startsWith('/api/events/') ||
      pathname === '/api/archives' ||
      pathname.startsWith('/api/archives/') ||
      pathname === '/api/settings' ||
      pathname.startsWith('/api/tickets/batch-print')
    ) {
      return true;
    }
  }

  return false;
}

function recordRejectedAdminRequest(req: Request, reason: InvalidAdminApiKey['reason']): void {
  const pathname = (req.path || req.originalUrl || '').split('?')[0];
  const ip =
    String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown')
      .split(',')[0]
      .trim();
  const cacheKey = `${ip}:${req.method}:${pathname}:${reason}`;
  const now = Date.now();
  const lastLogged = rejectedLogCache.get(cacheKey) || 0;
  if (now - lastLogged < 60_000) return;
  rejectedLogCache.set(cacheKey, now);

  if (rejectedLogCache.size > 500) {
    for (const [k, ts] of rejectedLogCache.entries()) {
      if (now - ts > 60_000) rejectedLogCache.delete(k);
    }
  }

  try {
    db.recordActivityLog({
      type: 'admin_auth_blocked',
      target: `${req.method} ${pathname}`,
      actor: `IP ${ip}`,
      summary:
        reason === 'missing'
          ? `Requête admin bloquée (x-admin-api-key manquant) sur ${req.method} ${pathname}`
          : `Requête admin bloquée (x-admin-api-key ${reason === 'expired' ? 'expiré' : 'invalide'}) sur ${req.method} ${pathname}`,
      metadata: {
        securityGuard: 'x-admin-api-key',
        reason,
        method: req.method,
        path: pathname,
      },
    });
  } catch {
    // Non-blocking audit logging
  }
}

/**
 * Express middleware enforcing a valid `x-admin-api-key` header on every sensitive
 * Admin Dashboard route before any route handler executes.
 */
export function createAdminApiKeyMiddleware() {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!isSensitiveAdminRequest(req)) {
      return next();
    }

    const verification = verifyAdminApiKeyHeader(req);
    if (!verification.valid) {
      recordRejectedAdminRequest(req, verification.reason);
      if (verification.reason === 'missing') {
        return res.status(401).json({
          success: false,
          code: 'ADMIN_API_KEY_REQUIRED',
          error: 'En-tête x-admin-api-key requis pour cette opération administrateur.',
        });
      }
      return res.status(403).json({
        success: false,
        code: 'ADMIN_API_KEY_INVALID',
        error:
          verification.reason === 'expired'
            ? 'Clé x-admin-api-key expirée. Rechargez votre session administrateur.'
            : 'En-tête x-admin-api-key invalide.',
      });
    }

    (req as any).adminApiKeyAuth = verification;
    return next();
  };
}

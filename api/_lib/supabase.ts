import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import type { VercelRequest, VercelResponse } from '@vercel/node';

function projectConfig() {
  const url = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const key = (
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    ''
  ).trim();
  if (!url || !key) throw new Error('Configuration Supabase publique manquante.');
  return { url, key };
}

export function isSupabasePublicConfigured(): boolean {
  const url = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').trim();
  const key = (
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    ''
  ).trim();
  return Boolean(url && key);
}

/**
 * Clé serveur Supabase : la clé secrète récente (SUPABASE_SECRET_KEY, sb_secret_…) est prioritaire,
 * l'ancienne clé service_role (posée par l'intégration Vercel) sert de repli.
 */
function serverSecretKey(): string {
  return (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
}

export function isSupabaseServiceConfigured(): boolean {
  const url = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').trim();
  return Boolean(url && serverSecretKey());
}

export function publicDb(): SupabaseClient {
  const { url, key } = projectConfig();
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/**
 * Client serveur privilégié (SUPABASE_SERVICE_ROLE_KEY) utilisé uniquement côté backend
 * pour les webhooks JekoPay, l'émission atomique de cartes/billets et les journaux d'e-mails.
 * Retourne null si la clé de service n'est pas encore renseignée dans les variables Vercel.
 */
export function serviceDb(): SupabaseClient | null {
  const url = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const serviceKey = serverSecretKey();
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function requestDb(req: VercelRequest): { db: SupabaseClient; jwt: string } {
  const auth = req.headers.authorization || '';
  const jwt = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!jwt) throw Object.assign(new Error('Session Supabase requise.'), { status: 401 });
  const { url, key } = projectConfig();
  return {
    db: createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${jwt}` } },
    }),
    jwt,
  };
}

/**
 * Vérifie de manière sûre un jeton Bearer Supabase sans lever d'exception si absent.
 */
export async function getAuthenticatedUser(
  req: VercelRequest
): Promise<{ user: User; db: SupabaseClient; jwt: string } | null> {
  try {
    const { db, jwt } = requestDb(req);
    const { data, error } = await db.auth.getUser(jwt);
    if (error || !data?.user?.email) return null;
    return { user: data.user, db, jwt };
  } catch {
    return null;
  }
}

const FOUNDER_ADMIN_EMAILS = new Set([
  'bienaodylan428@gmail.com',
  'arielproduction23@gmail.com',
]);

const UNIFIED_ADMIN_ROLES = new Set(['super_admin', 'box_office', 'admin']);

export function isUnifiedAdminRole(role?: string | null): boolean {
  return UNIFIED_ADMIN_ROLES.has(String(role || '').trim().toLowerCase());
}

export function normalizeServerRole(
  role?: string | null,
  email?: string | null
): 'super_admin' | 'gate_agent' | 'customer' {
  if (isServerAdminEmail(email)) return 'super_admin';
  const cleanRole = String(role || '').trim().toLowerCase();
  if (UNIFIED_ADMIN_ROLES.has(cleanRole)) return 'super_admin';
  if (cleanRole === 'gate_agent') return 'gate_agent';
  return 'customer';
}

export function isServerAdminEmail(email?: string | null): boolean {
  const clean = String(email || '').trim().toLowerCase();
  if (!clean) return false;
  if (FOUNDER_ADMIN_EMAILS.has(clean)) return true;
  const extra = String(process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return extra.includes(clean);
}

export async function requireRole(req: VercelRequest, roles: string[]) {
  let db: SupabaseClient;
  let jwt: string;
  try {
    ({ db, jwt } = requestDb(req));
  } catch (error: any) {
    return { ok: false as const, status: error.status || 500, error: error.message || 'Configuration Supabase indisponible.' };
  }
  const { data: authData, error: authError } = await db.auth.getUser(jwt);
  if (authError || !authData.user?.email) {
    return { ok: false as const, status: 401, error: 'Session invalide ou expirée.' };
  }
  const cleanEmail = authData.user.email.trim().toLowerCase();
  const allowsAdmin = roles.some((r) => isUnifiedAdminRole(r));
  if (isServerAdminEmail(cleanEmail) && allowsAdmin) {
    return { ok: true as const, db, user: authData.user, profile: { role: 'super_admin', email_verified: true } };
  }

  let rawRole: string | null = null;
  const { data: rpcRole, error: roleError } = await db.rpc('lumareel_current_admin_role');
  if (!roleError && rpcRole) {
    rawRole = String(rpcRole);
  }

  let normalizedRole = rawRole ? normalizeServerRole(rawRole, cleanEmail) : null;

  // Fallback serveur fiable sur public.users si la fonction SQL n'est pas encore synchronisée
  if (!normalizedRole || (!roles.includes(normalizedRole) && !(normalizedRole === 'super_admin' && allowsAdmin))) {
    const adminClient = serviceDb();
    if (adminClient) {
      const { data: profileRow } = await adminClient
        .from('users')
        .select('role')
        .or(`id.eq.${authData.user.id},email.ilike.${cleanEmail}`)
        .limit(1)
        .maybeSingle();
      if (profileRow?.role) {
        normalizedRole = normalizeServerRole(String(profileRow.role), cleanEmail);
      }
    }
  }

  if (roleError && !normalizedRole) {
    console.error('[auth] role RPC:', roleError.message);
    return { ok: false as const, status: 500, error: 'Vérification des autorisations indisponible.' };
  }
  const granted =
    Boolean(normalizedRole) &&
    (roles.includes(normalizedRole!) || (normalizedRole === 'super_admin' && allowsAdmin));
  if (!granted) {
    return { ok: false as const, status: 403, error: 'Accès non autorisé pour ce compte.' };
  }
  return { ok: true as const, db, user: authData.user, profile: { role: normalizedRole!, email_verified: true } };
}

/**
 * CORS strict (évite le wildcard '*' sur les routes authentifiées).
 */
export function applyCors(req: VercelRequest, res: VercelResponse, methods = 'GET, POST, OPTIONS') {
  const origin = String(req.headers.origin || '').trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  const configuredPublic = (process.env.APP_PUBLIC_URL || process.env.APP_URL || '').trim().replace(/\/+$/, '');

  if (origin) {
    let allowed = false;
    try {
      const originHost = new URL(origin).host;
      if (host && originHost === host) allowed = true;
      if (configuredPublic && origin.replace(/\/+$/, '') === configuredPublic) allowed = true;
      if (/^localhost(:\d+)?$/i.test(originHost)) allowed = true;
    } catch {
      allowed = false;
    }
    if (allowed) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Vary', 'Origin');
    }
  }
  res.setHeader('Access-Control-Allow-Methods', methods);
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization, X-Admin-Api-Key, X-Access-Token, X-Requested-With'
  );
}

export function methodNotAllowed(res: VercelResponse, allowed: string[]) {
  res.setHeader('Allow', allowed.join(', '));
  return res.status(405).json({ success: false, error: 'Méthode non autorisée.' });
}

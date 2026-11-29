import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applyCors, isSupabasePublicConfigured, isSupabaseServiceConfigured, publicDb, serviceDb } from './_lib/supabase.js';

const USERNAME_RE = /^[a-z0-9][a-z0-9_]{2,19}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const RESERVED = new Set(['admin','administrator','lumareel','support','help','security','official','staff','moderator','root','system','null','undefined']);
const SUPER_ADMIN_EMAIL = 'bienaodylan428@gmail.com';

function isAdminEmail(email?: string | null): boolean {
  const clean = String(email || '').trim().toLowerCase();
  if (!clean) return false;
  if (clean === SUPER_ADMIN_EMAIL) return true;
  const extra = String(process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return extra.includes(clean);
}

function getRoute(req: VercelRequest): string {
  const value = req.query.route;
  return String(Array.isArray(value) ? value[0] : value || '').trim().toLowerCase();
}

function jsonError(res: VercelResponse, status: number, error: string) {
  return res.status(status).json({ success: false, error });
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  applyCors(req, res, 'POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return jsonError(res, 405, 'Méthode non autorisée.');

  const route = getRoute(req);
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const identifier = String(body.identifier ?? body.email ?? body.username ?? '').trim().toLowerCase();
  const password = String(body.password ?? '');

  if (!isSupabasePublicConfigured() || !isSupabaseServiceConfigured()) {
    return jsonError(res, 503, 'Authentification indisponible : configuration Supabase serveur incomplète.');
  }

  const adminDb = serviceDb();
  if (!adminDb) return jsonError(res, 503, 'Service d’authentification Supabase indisponible.');

  if (route === 'register') {
    const username = String(body.username ?? '').trim().toLowerCase();
    const email = String(body.email ?? '').trim().toLowerCase();
    if (!USERNAME_RE.test(username) || RESERVED.has(username)) {
      return jsonError(res, 400, 'Nom d’utilisateur invalide : 3 à 20 caractères, lettres minuscules, chiffres ou tirets bas.');
    }
    if (!EMAIL_RE.test(email)) {
      return jsonError(res, 400, 'Adresse e-mail invalide.');
    }
    if (password.length < 8 || !/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/[0-9]/.test(password)) {
      return jsonError(res, 400, 'Utilise au moins 8 caractères avec une majuscule, une minuscule et un chiffre.');
    }

    const { data: existingUsername, error: usernameLookupError } = await adminDb
      .from('users').select('id').eq('username', username).maybeSingle();
    if (usernameLookupError) {
      console.error('[auth/register] username lookup:', usernameLookupError.message);
      return jsonError(res, 500, 'Vérification du nom d’utilisateur indisponible.');
    }
    if (existingUsername) return jsonError(res, 409, 'Ce nom d’utilisateur est déjà utilisé.');

    const { data: existingEmail, error: emailLookupError } = await adminDb
      .from('users').select('id').eq('email', email).maybeSingle();
    if (emailLookupError) {
      console.error('[auth/register] email lookup:', emailLookupError.message);
      return jsonError(res, 500, 'Vérification de l’adresse e-mail indisponible.');
    }
    if (existingEmail) return jsonError(res, 409, 'Cette adresse e-mail est déjà utilisée.');

    const assignedRole = isAdminEmail(email) ? 'super_admin' : 'customer';

    const { data: created, error: createError } = await adminDb.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { username, name: username, role: assignedRole, account_type: 'lumareel_member' },
    });
    if (createError || !created.user) {
      console.error('[auth/register] Supabase Auth:', createError?.message);
      return jsonError(res, 400, createError?.message || 'Impossible de créer ce compte.');
    }

    const { error: profileError } = await adminDb.from('users').upsert({
      id: created.user.id,
      email,
      name: username,
      username,
      role: assignedRole,
      email_verified: true,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'id' });

    if (profileError) {
      console.error('[auth/register] profile:', profileError.message);
      await adminDb.auth.admin.deleteUser(created.user.id).catch(() => undefined);
      return jsonError(res, 500, 'Le profil du compte n’a pas pu être enregistré.');
    }

    const authDb = publicDb();
    const { data: signInData } = await authDb.auth.signInWithPassword({ email, password });

    return res.status(201).json({
      success: true,
      user: {
        id: created.user.id,
        email,
        username,
        name: username,
        role: assignedRole,
        emailVerified: true,
        createdAt: created.user.created_at,
      },
      session: signInData?.session
        ? {
            access_token: signInData.session.access_token,
            refresh_token: signInData.session.refresh_token,
          }
        : undefined,
    });
  }

  if (route === 'login') {
    if (!identifier || !password) return jsonError(res, 400, 'Saisis ton e-mail ou ton nom d’utilisateur et ton mot de passe.');

    const isEmail = identifier.includes('@');
    const { data: profile, error: profileError } = await adminDb
      .from('users')
      .select('id,email,name,username,role,created_at')
      .eq(isEmail ? 'email' : 'username', identifier)
      .maybeSingle();

    if (profileError) {
      console.error('[auth/login] profile lookup:', profileError.message);
      return jsonError(res, 500, 'Recherche du compte indisponible.');
    }
    if (!profile?.email) return jsonError(res, 401, 'Identifiants incorrects.');

    const authDb = publicDb();
    const { data, error } = await authDb.auth.signInWithPassword({
      email: profile.email,
      password,
    });
    if (error || !data.session || !data.user) {
      return jsonError(res, 401, 'Identifiants incorrects.');
    }

    const assignedRole = isAdminEmail(profile.email) ? 'super_admin' : profile.role || 'customer';
    if (isAdminEmail(profile.email) && profile.role !== 'super_admin') {
      await adminDb.from('users').update({ role: 'super_admin' }).eq('id', data.user.id);
    }

    return res.status(200).json({
      success: true,
      user: {
        id: data.user.id,
        email: data.user.email || profile.email,
        name: profile.name || profile.username || profile.email.split('@')[0],
        username: profile.username || '',
        role: assignedRole,
        emailVerified: true,
        createdAt: profile.created_at || data.user.created_at,
      },
      session: {
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
      },
    });
  }

  return jsonError(res, 404, 'Route d’authentification inconnue.');
}

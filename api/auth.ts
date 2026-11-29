import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applyCors, isSupabasePublicConfigured, isSupabaseServiceConfigured, publicDb, serviceDb } from './_lib/supabase.js';

const USERNAME_RE = /^[a-z0-9][a-z0-9_]{2,19}$/;
const RESERVED = new Set(['admin','administrator','lumareel','support','help','security','official','staff','moderator','root','system','null','undefined']);
const INTERNAL_EMAIL_DOMAIN = 'members.lumareel.co';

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
    const username = String(body.username ?? identifier).trim().toLowerCase();
    if (!USERNAME_RE.test(username) || RESERVED.has(username)) {
      return jsonError(res, 400, 'Nom d’utilisateur invalide : 3 à 20 caractères, lettres minuscules, chiffres ou tirets bas.');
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

    // Les inscriptions sont sans e-mail : une adresse technique interne sert d'identifiant Supabase Auth.
    // Elle n'est jamais présentée comme adresse de contact et aucune confirmation e-mail n'est envoyée.
    const internalEmail = username + '@' + INTERNAL_EMAIL_DOMAIN;
    const { data: created, error: createError } = await adminDb.auth.admin.createUser({
      email: internalEmail,
      password,
      email_confirm: true,
      user_metadata: { username, account_type: 'lumareel_member' },
    });
    if (createError || !created.user) {
      console.error('[auth/register] Supabase Auth:', createError?.message);
      return jsonError(res, 400, createError?.message || 'Impossible de créer ce compte.');
    }

    const { error: profileError } = await adminDb.from('users').upsert({
      id: created.user.id,
      email: internalEmail,
      name: username,
      username,
      role: 'customer',
      email_verified: true,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'id' });

    if (profileError) {
      console.error('[auth/register] profile:', profileError.message);
      await adminDb.auth.admin.deleteUser(created.user.id).catch(() => undefined);
      return jsonError(res, 500, 'Le profil du compte n’a pas pu être enregistré.');
    }

    return res.status(201).json({
      success: true,
      user: { id: created.user.id, username },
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

    const isFounder = profile.email.toLowerCase() === 'bienaodylan428@gmail.com';
    return res.status(200).json({
      success: true,
      user: {
        id: data.user.id,
        email: data.user.email || profile.email,
        name: profile.name || profile.username || profile.email.split('@')[0],
        username: profile.username || '',
        role: isFounder ? 'super_admin' : profile.role || 'customer',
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

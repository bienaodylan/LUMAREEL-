import type { VercelRequest, VercelResponse } from '@vercel/node';
import { publicDb, serviceDb, methodNotAllowed } from '../_lib/supabase.js';

/**
 * Authentification membres LUMARÉEL — nom d'utilisateur + mot de passe.
 *
 * - register : crée le compte côté serveur (clé service Supabase) avec e-mail déjà confirmé.
 *              Aucun e-mail de confirmation n'est envoyé, quel que soit le réglage Supabase.
 * - login    : accepte un nom d'utilisateur (ou un e-mail pour les comptes historiques),
 *              résout l'adresse interne côté serveur et renvoie la session Supabase.
 * - username-available : vérification de disponibilité.
 */

const USERNAME_REGEX = /^(?=.{3,20}$)[a-z0-9](?:[a-z0-9._]*[a-z0-9_])?$/;
const RESERVED_USERNAMES = new Set([
  'admin', 'administrator', 'lumareel', 'support', 'help', 'security',
  'official', 'staff', 'moderator', 'root', 'system', 'null', 'undefined',
]);
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MEMBER_EMAIL_DOMAIN = 'membres.lumareel.co';
const SUPER_ADMIN_EMAIL = 'bienaodylan428@gmail.com';

function cleanUsername(value: unknown): string {
  return String(value || '').trim().toLowerCase();
}

function isValidUsername(value: string): boolean {
  return USERNAME_REGEX.test(value) && !value.includes('..') && !RESERVED_USERNAMES.has(value);
}

function isStrongPassword(value: string): boolean {
  return value.length >= 8 && /[a-z]/.test(value) && /[A-Z]/.test(value) && /[0-9]/.test(value);
}

function body(req: VercelRequest): Record<string, any> {
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body);
    } catch {
      return {};
    }
  }
  return req.body || {};
}

async function usernameTaken(username: string): Promise<boolean> {
  const admin = serviceDb();
  if (admin) {
    const { data, error } = await admin.from('users').select('id').eq('username', username).limit(1);
    if (error) throw error;
    return Boolean(data && data.length);
  }
  const { data, error } = await publicDb().rpc('is_lumareel_username_available', { p_username: username });
  if (error) throw error;
  return !data;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
  const action = Array.isArray(req.query.action) ? req.query.action[0] : req.query.action;
  const payload = body(req);

  // ---------------------------------------------------------------------------
  if (action === 'username-available') {
    const username = cleanUsername(payload.username);
    if (!isValidUsername(username)) return res.status(200).json({ success: true, available: false, reason: 'invalid' });
    try {
      const taken = await usernameTaken(username);
      return res.status(200).json({ success: true, available: !taken });
    } catch (error) {
      console.error('[auth/username-available]', error);
      return res.status(500).json({ success: false, error: 'Vérification indisponible.' });
    }
  }

  // ---------------------------------------------------------------------------
  if (action === 'register') {
    const username = cleanUsername(payload.username);
    const password = String(payload.password || '');
    const referral = String(payload.referralCode || '').trim().toUpperCase();

    if (!isValidUsername(username)) {
      return res.status(400).json({
        success: false,
        error: 'Nom d’utilisateur invalide : 3 à 20 caractères, lettres, chiffres, points ou tirets bas. Pas de point au début, à la fin ou doublé.',
      });
    }
    if (!isStrongPassword(password)) {
      return res.status(400).json({
        success: false,
        error: 'Mot de passe : 8 caractères minimum, avec une majuscule, une minuscule et un chiffre.',
      });
    }

    const admin = serviceDb();
    if (!admin) {
      console.error('[auth/register] SUPABASE_SERVICE_ROLE_KEY manquante');
      return res.status(503).json({ success: false, error: 'Inscription momentanément indisponible.' });
    }

    try {
      if (await usernameTaken(username)) {
        return res.status(409).json({ success: false, error: 'Ce nom d’utilisateur est déjà utilisé.' });
      }

      const { data, error } = await admin.auth.admin.createUser({
        email: `${username}@${MEMBER_EMAIL_DOMAIN}`,
        password,
        email_confirm: true,
        user_metadata: {
          username,
          name: username,
          referral_code: referral.length >= 5 ? referral : null,
        },
      });

      if (error || !data.user) {
        const msg = String(error?.message || '').toLowerCase();
        if (error?.code === '23505' || msg.includes('already') || msg.includes('exists') || msg.includes('registered') || msg.includes('duplicate')) {
          return res.status(409).json({ success: false, error: 'Ce nom d’utilisateur est déjà utilisé.' });
        }
        console.error('[auth/register] createUser', error);
        return res.status(500).json({ success: false, error: 'Le compte n’a pas pu être créé. Réessaie.' });
      }

      // Vérifie que le profil a bien été enregistré avec ce nom d'utilisateur.
      const { data: profile } = await admin
        .from('users')
        .select('id,username')
        .eq('id', data.user.id)
        .maybeSingle();
      if (!profile) {
        await admin.from('users').insert({
          id: data.user.id,
          email: `${username}@${MEMBER_EMAIL_DOMAIN}`,
          name: username,
          username,
          role: 'customer',
          email_verified: true,
        });
      } else if (profile.username !== username) {
        await admin.from('users').update({ username, name: username }).eq('id', data.user.id);
      }

      return res.status(201).json({ success: true, user: { id: data.user.id, username } });
    } catch (error) {
      console.error('[auth/register]', error);
      return res.status(500).json({ success: false, error: 'Le compte n’a pas pu être créé. Réessaie.' });
    }
  }

  // ---------------------------------------------------------------------------
  if (action === 'login') {
    const identifier = String(payload.identifier || payload.username || payload.email || '').trim().toLowerCase();
    const password = String(payload.password || '');
    const invalid = { success: false, error: 'Nom d’utilisateur ou mot de passe incorrect.' };
    if (!identifier || !password) return res.status(400).json(invalid);

    try {
      let email = '';
      if (identifier.includes('@')) {
        if (!EMAIL_REGEX.test(identifier)) return res.status(401).json(invalid);
        email = identifier;
      } else {
        const admin = serviceDb();
        if (!admin) {
          console.error('[auth/login] SUPABASE_SERVICE_ROLE_KEY manquante');
          return res.status(503).json({ success: false, error: 'Connexion momentanément indisponible.' });
        }
        const { data: found, error } = await admin
          .from('users')
          .select('email')
          .eq('username', identifier)
          .limit(1)
          .maybeSingle();
        if (error) throw error;
        if (!found?.email) return res.status(401).json(invalid);
        email = String(found.email).toLowerCase();
      }

      const db = publicDb();
      const { data, error } = await db.auth.signInWithPassword({ email, password });
      if (error || !data.user || !data.session) {
        if (String(error?.message || '').toLowerCase().includes('not confirmed')) {
          // Compte historique non confirmé : on le valide puis on réessaie une fois.
          const admin = serviceDb();
          const { data: row } = admin
            ? await admin.from('users').select('id').eq('email', email).maybeSingle()
            : { data: null };
          if (admin && row?.id) {
            await admin.auth.admin.updateUserById(row.id, { email_confirm: true });
            const retry = await db.auth.signInWithPassword({ email, password });
            if (!retry.error && retry.data.session) {
              data.user = retry.data.user;
              data.session = retry.data.session;
            }
          }
        }
        if (!data.user || !data.session) return res.status(401).json(invalid);
      }

      const { data: profile } = await (serviceDb() || db)
        .from('users')
        .select('username,name,role')
        .eq('id', data.user.id)
        .maybeSingle();
      const username = profile?.username || data.user.user_metadata?.username || email.split('@')[0];
      const isSuperAdmin = email === SUPER_ADMIN_EMAIL;

      return res.status(200).json({
        success: true,
        user: {
          id: data.user.id,
          email,
          username,
          name: profile?.name || username,
          role: isSuperAdmin ? 'super_admin' : profile?.role || 'customer',
          emailVerified: true,
          createdAt: data.user.created_at,
        },
        session: {
          access_token: data.session.access_token,
          refresh_token: data.session.refresh_token,
        },
      });
    } catch (error) {
      console.error('[auth/login]', error);
      return res.status(500).json({ success: false, error: 'Connexion momentanément indisponible.' });
    }
  }

  return res.status(404).json({ success: false, error: 'Action authentification introuvable.' });
}

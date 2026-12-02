import type { VercelRequest, VercelResponse } from '@vercel/node';
import { publicDb, serviceDb, methodNotAllowed } from '../_lib/supabase.js';
import { validateRealEmail, canonicalizeEmail } from '../_lib/emailValidator.js';

/**
 * Authentification membres LUMAREEL — nom d'utilisateur + e-mail réel + mot de passe.
 *
 * - register : vérifie que l'e-mail est réel (syntaxe, domaine, anti-fautes Gmail, DNS MX),
 *              interdit toute réutilisation d'un e-mail déjà inscrit (exact ou canonique),
 *              et attribue automatiquement le rôle super_admin à l'adresse administrateur.
 * - email-available : vérification temps réel de validité et d'unicité d'une adresse e-mail.
 * - login    : accepte un e-mail ou un nom d'utilisateur + mot de passe et renvoie la session Supabase.
 * - username-available : vérification de disponibilité du nom d'utilisateur.
 */

const USERNAME_REGEX = /^[a-z0-9][a-z0-9_]{2,19}$/;
const RESERVED_USERNAMES = new Set([
  'admin', 'administrator', 'lumareel', 'support', 'help', 'security',
  'official', 'staff', 'moderator', 'root', 'system', 'null', 'undefined',
]);
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const SUPER_ADMIN_EMAILS = new Set([
  'bienaodylan428@gmail.com',
  'lumierekacou2@gmail.com',
  'arielproduction23@gmail.com',
]);

function isAdminEmail(email?: string | null): boolean {
  const clean = String(email || '').trim().toLowerCase();
  if (!clean) return false;
  if (SUPER_ADMIN_EMAILS.has(clean)) return true;
  const extra = String(process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return extra.includes(clean);
}

function cleanUsername(value: unknown): string {
  return String(value || '').trim().toLowerCase();
}

function isValidUsername(value: string): boolean {
  return USERNAME_REGEX.test(value) && !RESERVED_USERNAMES.has(value);
}

function isStrongPassword(value: string): boolean {
  return (
    value.length >= 8 &&
    /[a-z]/.test(value) &&
    /[A-Z]/.test(value) &&
    /[0-9]/.test(value) &&
    /[^A-Za-z0-9\s]/.test(value)
  );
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

async function emailTaken(email: string): Promise<boolean> {
  const admin = serviceDb();
  if (!admin) return false;
  const targetCanonical = canonicalizeEmail(email);
  const { data, error } = await admin.from('users').select('id,email').limit(1000);
  if (error) throw error;
  return Boolean(
    data && data.some((row: any) => canonicalizeEmail(String(row?.email || '')) === targetCanonical)
  );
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
  if (action === 'email-available') {
    const rawEmail = String(payload.email || '').trim().toLowerCase();
    try {
      const validation = await validateRealEmail(rawEmail, { checkMx: true });
      if (!validation.valid) {
        return res.status(200).json({
          success: true,
          valid: false,
          available: false,
          reason: validation.reason || 'invalid',
          error: validation.error,
          suggestion: validation.suggestion,
        });
      }
      const taken = await emailTaken(validation.normalizedEmail);
      if (taken) {
        return res.status(200).json({
          success: true,
          valid: true,
          available: false,
          reason: 'taken',
          error: 'Cette adresse e-mail est déjà utilisée. Un e-mail ne peut être utilisé qu’une seule fois.',
        });
      }
      return res.status(200).json({ success: true, valid: true, available: true });
    } catch (error) {
      console.error('[auth/email-available]', error);
      return res.status(500).json({ success: false, error: 'Vérification indisponible.' });
    }
  }

  // ---------------------------------------------------------------------------
  if (action === 'register') {
    const username = cleanUsername(payload.username);
    const rawEmail = String(payload.email || '').trim().toLowerCase();
    const password = String(payload.password || '');
    const referral = String(payload.referralCode || '').trim().toUpperCase();

    if (!isValidUsername(username)) {
      return res.status(400).json({
        success: false,
        error: 'Nom d’utilisateur invalide : 3 à 20 caractères, lettres minuscules, chiffres ou tirets bas.',
      });
    }
    const emailCheck = await validateRealEmail(rawEmail, { checkMx: true });
    if (!emailCheck.valid) {
      return res.status(400).json({
        success: false,
        error: emailCheck.error || 'Adresse e-mail invalide ou inexistante.',
        suggestion: emailCheck.suggestion,
        reason: emailCheck.reason,
      });
    }
    const email = emailCheck.normalizedEmail;
    if (!isStrongPassword(password)) {
      return res.status(400).json({
        success: false,
        error: 'Mot de passe : 8 caractères minimum, avec une majuscule, une minuscule, un chiffre et un caractère spécial.',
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
      if (await emailTaken(email)) {
        return res.status(409).json({
          success: false,
          error: 'Cette adresse e-mail est déjà utilisée. Un e-mail ne peut être utilisé qu’une seule fois.',
        });
      }

      const assignedRole = isAdminEmail(email) ? 'super_admin' : 'customer';

      const { data, error } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: {
          username,
          name: username,
          role: assignedRole,
          referral_code: referral.length >= 5 ? referral : null,
        },
      });

      if (error || !data.user) {
        const msg = String(error?.message || '').toLowerCase();
        if (error?.code === '23505' || msg.includes('already') || msg.includes('exists') || msg.includes('registered') || msg.includes('duplicate')) {
          return res.status(409).json({ success: false, error: 'Cette adresse e-mail ou ce nom d’utilisateur est déjà utilisé.' });
        }
        console.error('[auth/register] createUser', error);
        return res.status(500).json({ success: false, error: 'Le compte n’a pas pu être créé. Réessaie.' });
      }

      await admin.from('users').upsert(
        {
          id: data.user.id,
          email,
          name: username,
          username,
          role: assignedRole,
          email_verified: true,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' }
      );

      // Connexion immédiate afin que le membre (ou l'administrateur) accède tout de suite à son espace
      const db = publicDb();
      const { data: signInData } = await db.auth.signInWithPassword({ email, password });

      return res.status(201).json({
        success: true,
        user: {
          id: data.user.id,
          email,
          username,
          name: username,
          role: assignedRole,
          emailVerified: true,
          createdAt: data.user.created_at,
        },
        session: signInData?.session
          ? {
              access_token: signInData.session.access_token,
              refresh_token: signInData.session.refresh_token,
            }
          : undefined,
      });
    } catch (error) {
      console.error('[auth/register]', error);
      return res.status(500).json({ success: false, error: 'Le compte n’a pas pu être créé. Réessaie.' });
    }
  }

  // ---------------------------------------------------------------------------
  if (action === 'login') {
    const identifier = String(payload.identifier || payload.email || payload.username || '').trim().toLowerCase();
    const password = String(payload.password || '');
    const invalid = { success: false, error: 'E-mail ou mot de passe incorrect.' };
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

      const admin = serviceDb();
      const { data: profile } = await (admin || db)
        .from('users')
        .select('username,name,role')
        .eq('id', data.user.id)
        .maybeSingle();
      const username = profile?.username || data.user.user_metadata?.username || email.split('@')[0];
      const assignedRole = isAdminEmail(email) ? 'super_admin' : profile?.role || 'customer';

      if (admin && isAdminEmail(email) && profile?.role !== 'super_admin') {
        await admin.from('users').update({ role: 'super_admin' }).eq('id', data.user.id);
      }

      return res.status(200).json({
        success: true,
        user: {
          id: data.user.id,
          email,
          username,
          name: profile?.name || username,
          role: assignedRole,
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

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applyCors, isSupabasePublicConfigured, isSupabaseServiceConfigured, normalizeServerRole, publicDb, serviceDb } from './_lib/supabase.js';
import { validateRealEmail, canonicalizeEmail } from './_lib/emailValidator.js';
import { isResendConfigured, sendRegistrationVerificationEmail } from './_lib/emailService.js';
import {
  REGISTRATION_OTP_RESEND_COOLDOWN_MS,
  REGISTRATION_OTP_TTL_MINUTES,
  checkRegistrationOtpSendLimit,
  consumeRegistrationChallengeNonce,
  generateSixDigitOtp,
  recordRegistrationOtpSent,
  sealRegistrationChallenge,
  verifyRegistrationChallenge,
} from './_lib/registrationOtp.js';

const USERNAME_RE = /^[a-z0-9][a-z0-9_]{2,19}$/;
const RESERVED = new Set(['admin','administrator','lumareel','support','help','security','official','staff','moderator','root','system','null','undefined']);
const SUPER_ADMIN_EMAILS = new Set([
  'bienaodylan428@gmail.com',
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

function isStrongPassword(value: string): boolean {
  return (
    value.length >= 8 &&
    /[a-z]/.test(value) &&
    /[A-Z]/.test(value) &&
    /[0-9]/.test(value) &&
    /[^A-Za-z0-9\s]/.test(value)
  );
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
  let body: Record<string, any> = {};
  if (typeof req.body === 'string') {
    try {
      body = JSON.parse(req.body);
    } catch {
      body = {};
    }
  } else if (req.body && typeof req.body === 'object') {
    body = req.body;
  }
  const identifier = String(body.identifier ?? body.email ?? body.username ?? '').trim().toLowerCase();
  const password = String(body.password ?? '');

  if (!isSupabasePublicConfigured() || !isSupabaseServiceConfigured()) {
    return jsonError(res, 503, 'Authentification indisponible : configuration Supabase serveur incomplète.');
  }

  const adminDb = serviceDb();
  if (!adminDb) return jsonError(res, 503, 'Service d’authentification Supabase indisponible.');

  const isVerifyRequest =
    route === 'register-verify' ||
    (route === 'register' && Boolean(body.challengeToken) && Boolean(body.code ?? body.verificationCode));

  if (route === 'register-start' || (route === 'register' && !isVerifyRequest)) {
    const username = String(body.username ?? '').trim().toLowerCase();
    const rawEmail = String(body.email ?? '').trim().toLowerCase();
    if (!USERNAME_RE.test(username) || RESERVED.has(username)) {
      return jsonError(res, 400, 'Nom d’utilisateur invalide : 3 à 20 caractères, lettres minuscules, chiffres ou tirets bas.');
    }
    const emailCheck = await validateRealEmail(rawEmail, { checkMx: true });
    if (!emailCheck.valid) {
      return res.status(400).json({
        success: false,
        error: emailCheck.error || 'Adresse e-mail invalide ou inexistante.',
        suggestion: emailCheck.suggestion,
      });
    }
    const email = emailCheck.normalizedEmail;
    const submittedReferralCode = String(body.referralCode || '').trim().toUpperCase();
    let validatedReferralCode: string | null = null;
    if (submittedReferralCode) {
      const { data: referrer, error: referralLookupError } = await adminDb
        .from('club_member_profiles')
        .select('user_id')
        .eq('referral_code', submittedReferralCode)
        .maybeSingle();
      if (referralLookupError) {
        console.error('[auth/register-start] referral lookup:', referralLookupError.message);
        return jsonError(res, 503, 'Vérification du code de parrainage indisponible.');
      }
      if (!referrer?.user_id) {
        return jsonError(res, 400, 'Ce code de parrainage est invalide.');
      }
      validatedReferralCode = submittedReferralCode;
    }
    if (!isStrongPassword(password)) {
      return jsonError(
        res,
        400,
        'Le mot de passe doit contenir au moins 8 caractères, avec une majuscule, une minuscule, un chiffre et un caractère spécial.'
      );
    }

    const { data: existingUsername, error: usernameLookupError } = await adminDb
      .from('users').select('id').eq('username', username).maybeSingle();
    if (usernameLookupError) {
      console.error('[auth/register-start] username lookup:', usernameLookupError.message);
      return jsonError(res, 500, 'Vérification du nom d’utilisateur indisponible.');
    }
    if (existingUsername) return jsonError(res, 409, 'Ce nom d’utilisateur est déjà utilisé.');

    const { data: existingEmails, error: emailLookupError } = await adminDb
      .from('users').select('id,email').limit(1000);
    if (emailLookupError) {
      console.error('[auth/register-start] email lookup:', emailLookupError.message);
      return jsonError(res, 500, 'Vérification de l’adresse e-mail indisponible.');
    }
    const canonicalTarget = canonicalizeEmail(email);
    if (
      Array.isArray(existingEmails) &&
      existingEmails.some((row: any) => canonicalizeEmail(String(row?.email || '')) === canonicalTarget)
    ) {
      return jsonError(res, 409, 'Cette adresse e-mail est déjà utilisée. Un e-mail ne peut être utilisé qu’une seule fois.');
    }

    if (!isResendConfigured()) {
      return jsonError(
        res,
        503,
        'Le service d’envoi d’e-mails n’est pas configuré sur le serveur. Impossible d’envoyer le code de confirmation.'
      );
    }

    const limitCheck = await checkRegistrationOtpSendLimit(email, adminDb);
    if (!limitCheck.allowed) {
      return res.status(429).json({
        success: false,
        error: limitCheck.error || 'Veuillez patienter avant de demander un nouveau code.',
        retryAfterSeconds: limitCheck.retryAfterSeconds,
      });
    }

    const verificationCode = generateSixDigitOtp();
    const sendResult = await sendRegistrationVerificationEmail({
      to: email,
      username,
      verificationCode,
      expiresMinutes: REGISTRATION_OTP_TTL_MINUTES,
      db: adminDb,
    });
    if (!sendResult.sent) {
      return jsonError(
        res,
        502,
        'Impossible d’envoyer le code de confirmation à cette adresse e-mail. Vérifiez votre adresse et réessayez.'
      );
    }

    recordRegistrationOtpSent(email);
    const { token: challengeToken } = sealRegistrationChallenge({
      username,
      email,
      referralCode: validatedReferralCode,
      code: verificationCode,
    });

    return res.status(200).json({
      success: true,
      requiresEmailVerification: true,
      challengeToken,
      email,
      expiresMinutes: REGISTRATION_OTP_TTL_MINUTES,
      cooldownSeconds: Math.round(REGISTRATION_OTP_RESEND_COOLDOWN_MS / 1000),
      message: `Un code de confirmation à 6 chiffres a été envoyé à ${email}.`,
    });
  }

  if (isVerifyRequest) {
    const challengeToken = String(body.challengeToken ?? '').trim();
    const code = String(body.code ?? body.verificationCode ?? '').trim();
    const verification = verifyRegistrationChallenge(challengeToken, code);
    if (!verification.valid) {
      return res.status(400).json({
        success: false,
        error: verification.error,
        expired: verification.expired,
        locked: verification.locked,
      });
    }

    if (!isStrongPassword(password)) {
      return jsonError(
        res,
        400,
        'Le mot de passe doit contenir au moins 8 caractères, avec une majuscule, une minuscule, un chiffre et un caractère spécial.'
      );
    }

    const { username, email, referralCode } = verification;

    const { data: existingUsername } = await adminDb
      .from('users').select('id').eq('username', username).maybeSingle();
    if (existingUsername) return jsonError(res, 409, 'Ce nom d’utilisateur est déjà utilisé.');

    const { data: existingEmails } = await adminDb
      .from('users').select('id,email').limit(1000);
    const canonicalTarget = canonicalizeEmail(email);
    if (
      Array.isArray(existingEmails) &&
      existingEmails.some((row: any) => canonicalizeEmail(String(row?.email || '')) === canonicalTarget)
    ) {
      return jsonError(res, 409, 'Cette adresse e-mail est déjà utilisée. Un e-mail ne peut être utilisé qu’une seule fois.');
    }

    const assignedRole = isAdminEmail(email) ? 'super_admin' : 'customer';

    const { data: created, error: createError } = await adminDb.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        username,
        name: username,
        role: assignedRole,
        account_type: 'lumareel_member',
        referral_code: referralCode || null,
      },
    });
    if (createError || !created.user) {
      console.error('[auth/register-verify] Supabase Auth:', createError?.message);
      const msg = String(createError?.message || '').toLowerCase();
      if (msg.includes('already') || msg.includes('exists') || msg.includes('registered') || msg.includes('duplicate')) {
        return jsonError(res, 409, 'Cette adresse e-mail est déjà utilisée.');
      }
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
      console.error('[auth/register-verify] profile:', profileError.message);
      await adminDb.auth.admin.deleteUser(created.user.id).catch(() => undefined);
      return jsonError(res, 500, 'Le profil du compte n’a pas pu être enregistré.');
    }

    consumeRegistrationChallengeNonce(verification.nonce, verification.expiresAt);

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
    let emailToUse = isEmail ? identifier : '';
    let profile: {
      id?: string;
      email?: string;
      name?: string;
      username?: string;
      role?: string;
      created_at?: string;
    } | null = null;

    if (isEmail) {
      // Chercher le profil de façon insensible à la casse (sans bloquer si absent de public.users mais présent dans auth.users)
      const { data: rows } = await adminDb
        .from('users')
        .select('id,email,name,username,role,created_at')
        .ilike('email', identifier)
        .limit(1);
      profile = Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
      if (!profile) {
        // Repli canonique (ex. points dans une adresse Gmail)
        const targetCanonical = canonicalizeEmail(identifier);
        const { data: allRows } = await adminDb
          .from('users')
          .select('id,email,name,username,role,created_at')
          .limit(1000);
        if (Array.isArray(allRows)) {
          profile =
            allRows.find((row: any) => canonicalizeEmail(String(row?.email || '')) === targetCanonical) || null;
        }
      }
      if (profile?.email) {
        emailToUse = String(profile.email).trim().toLowerCase();
      }
    } else {
      // Recherche par nom d'utilisateur (insensible à la casse)
      const { data: rows, error: profileError } = await adminDb
        .from('users')
        .select('id,email,name,username,role,created_at')
        .ilike('username', identifier)
        .limit(1);
      if (profileError) {
        console.error('[auth/login] profile lookup:', profileError.message);
        return jsonError(res, 500, 'Recherche du compte indisponible.');
      }
      profile = Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
      if (!profile?.email) return jsonError(res, 401, 'Identifiants incorrects.');
      emailToUse = String(profile.email).trim().toLowerCase();
    }

    const authDb = publicDb();
    let { data, error } = await authDb.auth.signInWithPassword({
      email: emailToUse,
      password,
    });

    // Si le compte existe dans auth.users mais n'a pas encore été confirmé par e-mail, le confirmer automatiquement puis réessayer
    if ((error || !data.session || !data.user) && String(error?.message || '').toLowerCase().includes('not confirmed')) {
      let targetAuthId = profile?.id || '';
      if (!targetAuthId) {
        const { data: listed } = await adminDb.auth.admin.listUsers({ perPage: 500 });
        const matched = listed?.users?.find((u) => String(u.email || '').trim().toLowerCase() === emailToUse);
        targetAuthId = matched?.id || '';
      }
      if (targetAuthId) {
        await adminDb.auth.admin.updateUserById(targetAuthId, { email_confirm: true });
        const retry = await authDb.auth.signInWithPassword({ email: emailToUse, password });
        data = retry.data;
        error = retry.error;
      }
    }

    if (error || !data.session || !data.user) {
      const errMsg = String(error?.message || '').toLowerCase();
      console.warn('[auth/login] Supabase Auth rejected login:', error?.status, error?.message);
      if (error?.status === 429 || errMsg.includes('rate limit') || errMsg.includes('too many')) {
        return jsonError(res, 429, 'Trop de tentatives de connexion. Patientez quelques instants avant de réessayer.');
      }
      if (
        (error?.status && error.status >= 500) ||
        errMsg.includes('api key') ||
        errMsg.includes('fetch failed') ||
        errMsg.includes('provider') ||
        errMsg.includes('disabled')
      ) {
        return jsonError(res, 503, 'Service d’authentification Supabase momentanément indisponible ou mal configuré.');
      }
      return jsonError(res, 401, 'Identifiants incorrects.');
    }

    const cleanEmail = String(data.user.email || emailToUse).trim().toLowerCase();
    if (!profile) {
      const { data: byId } = await adminDb
        .from('users')
        .select('id,email,name,username,role,created_at')
        .or(`id.eq.${data.user.id},email.ilike.${cleanEmail}`)
        .limit(1)
        .maybeSingle();
      profile = byId || null;
    }

    const fallbackUsername =
      String(profile?.username || data.user.user_metadata?.username || cleanEmail.split('@')[0])
        .trim()
        .toLowerCase();
    const assignedRole = normalizeServerRole(
      profile?.role || (data.user.user_metadata?.role as string | undefined),
      cleanEmail
    );

    if (!profile) {
      await adminDb.from('users').upsert(
        {
          id: data.user.id,
          email: cleanEmail,
          name: String(data.user.user_metadata?.name || fallbackUsername),
          username: fallbackUsername,
          role: assignedRole,
          email_verified: true,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' }
      );
    } else if (assignedRole === 'super_admin' && profile.role !== 'super_admin') {
      await adminDb
        .from('users')
        .update({ role: 'super_admin', email_verified: true, updated_at: new Date().toISOString() })
        .eq('id', profile.id || data.user.id);
    }

    return res.status(200).json({
      success: true,
      user: {
        id: data.user.id,
        email: cleanEmail,
        name: profile?.name || fallbackUsername,
        username: fallbackUsername,
        role: assignedRole,
        emailVerified: true,
        createdAt: profile?.created_at || data.user.created_at,
      },
      session: {
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
      },
    });
  }

  return jsonError(res, 404, 'Route d’authentification inconnue.');
}

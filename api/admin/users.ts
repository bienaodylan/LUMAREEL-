import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  applyCors,
  isServerAdminEmail,
  methodNotAllowed,
  requireRole,
  serviceDb,
} from '../_lib/supabase.js';

/**
 * Liste des comptes LUMAREEL.
 *
 * Les comptes Auth sont la source de vérité pour les inscriptions. Le profil
 * public.users est fusionné par ID afin d'afficher aussi les comptes dont le
 * profil n'aurait pas encore été créé. Cette route reste strictement serveur :
 * la clé privilégiée n'est jamais envoyée au navigateur.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  applyCors(req, res, 'GET, OPTIONS');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);

  const authorization = await requireRole(req, ['super_admin']);
  if (!authorization.ok) {
    return res.status(authorization.status).json({
      success: false,
      error: authorization.error,
    });
  }

  const admin = serviceDb();
  if (!admin) {
    return res.status(503).json({
      success: false,
      error: 'La connexion serveur à Supabase Auth est indisponible. Vérifiez la clé secrète côté serveur.',
    });
  }

  try {
    const authUsers: any[] = [];
    const perPage = 1000;
    for (let page = 1; page <= 100; page += 1) {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
      if (error) throw error;
      const batch = data?.users || [];
      authUsers.push(...batch);
      if (batch.length < perPage) break;
    }

    const { data: profiles, error: profileError } = await admin
      .from('users')
      .select('id,email,name,username,role,email_verified,created_at');

    if (profileError) throw profileError;

    const profilesById = new Map(
      (profiles || []).map((profile: any) => [String(profile.id), profile])
    );

    const users = authUsers
      .map((authUser: any) => {
        const profile: any = profilesById.get(String(authUser.id)) || {};
        const email = String(authUser.email || profile.email || '').trim().toLowerCase();
        const username = String(
          profile.username || authUser.user_metadata?.username || ''
        ).trim();
        const name = String(
          profile.name || authUser.user_metadata?.name || username || email.split('@')[0] || 'Utilisateur'
        ).trim();
        const role = isServerAdminEmail(email)
          ? 'super_admin'
          : profile.role === 'super_admin' ||
              profile.role === 'box_office' ||
              profile.role === 'gate_agent'
            ? profile.role
            : 'customer';

        return {
          id: String(authUser.id),
          email,
          name,
          username: username || undefined,
          role,
          emailVerified: Boolean(
            authUser.email_confirmed_at ||
            authUser.confirmed_at ||
            profile.email_verified
          ),
          createdAt: String(profile.created_at || authUser.created_at || ''),
        };
      })
      .filter((user: any) => Boolean(user.email))
      .sort((a: any, b: any) => {
        const aDate = Date.parse(a.createdAt) || 0;
        const bDate = Date.parse(b.createdAt) || 0;
        return bDate - aDate;
      });

    return res.status(200).json({
      success: true,
      users,
      total: users.length,
      sources: {
        supabaseAuth: authUsers.length,
        publicProfiles: Array.isArray(profiles) ? profiles.length : 0,
      },
    });
  } catch (error: any) {
    console.error('[admin/users] Unable to list Supabase users:', error?.message || error);
    return res.status(500).json({
      success: false,
      error: 'Impossible de récupérer les comptes Supabase pour le moment.',
    });
  }
}

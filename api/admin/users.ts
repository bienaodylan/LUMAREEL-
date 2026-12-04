import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  applyCors,
  isServerAdminEmail,
  methodNotAllowed,
  normalizeServerRole,
  requireRole,
  serviceDb,
} from '../_lib/supabase.js';

function parseBody(req: VercelRequest): Record<string, any> {
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body);
    } catch {
      return {};
    }
  }
  return req.body && typeof req.body === 'object' ? req.body : {};
}

/**
 * Liste & gestion des rôles administrateur des comptes LUMAREEL.
 * Tous les administrateurs disposent du même accès complet (`super_admin`).
 * Les comptes agents ACCESS (`gate_agent`) restent strictement limités.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  applyCors(req, res, 'GET, PATCH, OPTIONS');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET' && req.method !== 'PATCH') return methodNotAllowed(res, ['GET', 'PATCH']);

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

  if (req.method === 'PATCH') {
    try {
      const payload = parseBody(req);
      const targetId = String(req.query.id || payload.userId || payload.id || '').trim();
      const requestedRole = String(payload.role || '').trim().toLowerCase();
      if (!targetId) {
        return res.status(400).json({ success: false, error: 'Identifiant utilisateur manquant.' });
      }
      if (requestedRole !== 'super_admin' && requestedRole !== 'customer') {
        return res.status(400).json({
          success: false,
          error: 'Seuls les rôles Administrateur complet (super_admin) et Membre (customer) peuvent être attribués ici.',
        });
      }

      const { data: targetProfile } = await admin
        .from('users')
        .select('id,email,name,username,role')
        .eq('id', targetId)
        .maybeSingle();

      const { data: authLookup } = await admin.auth.admin.getUserById(targetId).catch(() => ({ data: { user: null } }));
      const targetEmail = String(targetProfile?.email || authLookup?.user?.email || '').trim().toLowerCase();
      if (!targetEmail) {
        return res.status(404).json({ success: false, error: 'Compte utilisateur introuvable.' });
      }

      const actorEmail = String(authorization.user.email || '').trim().toLowerCase();
      if (requestedRole !== 'super_admin' && isServerAdminEmail(targetEmail)) {
        return res.status(400).json({
          success: false,
          error: 'Impossible de retirer les droits administrateur d’un compte fondateur.',
        });
      }
      if (requestedRole !== 'super_admin' && targetEmail === actorEmail) {
        return res.status(400).json({
          success: false,
          error: 'Vous ne pouvez pas retirer vos propres droits administrateur.',
        });
      }

      const fallbackName = String(
        targetProfile?.name || authLookup?.user?.user_metadata?.name || targetEmail.split('@')[0]
      ).trim();
      const fallbackUsername = String(
        targetProfile?.username || authLookup?.user?.user_metadata?.username || targetEmail.split('@')[0]
      )
        .trim()
        .toLowerCase();

      const { error: upsertErr } = await admin.from('users').upsert(
        {
          id: targetId,
          email: targetEmail,
          name: fallbackName,
          username: fallbackUsername,
          role: requestedRole,
          email_verified: true,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' }
      );
      if (upsertErr) throw upsertErr;

      if (authLookup?.user) {
        await admin.auth.admin
          .updateUserById(targetId, {
            user_metadata: {
              ...(authLookup.user.user_metadata || {}),
              role: requestedRole,
            },
          })
          .catch(() => undefined);
      }

      return res.status(200).json({
        success: true,
        user: {
          id: targetId,
          email: targetEmail,
          name: fallbackName,
          username: fallbackUsername,
          role: requestedRole,
        },
      });
    } catch (error: any) {
      console.error('[admin/users PATCH] Unable to update role:', error?.message || error);
      return res.status(500).json({
        success: false,
        error: 'Impossible de mettre à jour le rôle de cet utilisateur.',
      });
    }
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
        const role = normalizeServerRole(
          profile.role || (authUser.user_metadata?.role as string | undefined),
          email
        );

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

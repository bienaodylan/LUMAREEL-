import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applyCors, methodNotAllowed, requireRole, serviceDb } from '../_lib/supabase.js';

/**
 * Boîte de réception privée : seuls les super-administrateurs peuvent lire
 * les messages entrants. Le navigateur ne reçoit jamais la clé service role.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  applyCors(req, res, 'GET, OPTIONS');
  res.setHeader('Cache-Control', 'no-store, private');

  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);

  const authorization = await requireRole(req, ['super_admin']);
  if (!authorization.ok) {
    return res.status(authorization.status).json({ success: false, error: authorization.error });
  }

  const db = serviceDb();
  if (!db) {
    return res.status(503).json({ success: false, error: 'Connexion serveur à Supabase indisponible.' });
  }

  try {
    const requestedId = typeof req.query.id === 'string' ? req.query.id.trim() : '';

    if (requestedId) {
      const { data, error } = await db
        .from('inbound_emails')
        .select('id,sender,recipients,cc,bcc,subject,text_body,html_body,attachments,message_id,received_at')
        .eq('id', requestedId)
        .maybeSingle();

      if (error) throw error;
      if (!data) return res.status(404).json({ success: false, error: 'Message introuvable.' });
      return res.status(200).json({ success: true, email: data });
    }

    const { data, error } = await db
      .from('inbound_emails')
      .select('id,sender,recipients,subject,received_at')
      .order('received_at', { ascending: false })
      .limit(100);

    if (error) throw error;
    return res.status(200).json({ success: true, emails: data || [] });
  } catch (error: any) {
    console.error('[admin/inbound-emails] Unable to read inbox:', error?.message || error);
    return res.status(500).json({ success: false, error: 'Impossible de charger la boîte de réception.' });
  }
}

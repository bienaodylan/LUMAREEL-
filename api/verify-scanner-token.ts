import type { VercelRequest, VercelResponse } from '@vercel/node';
import { publicDb, requireRole, serviceDb, methodNotAllowed } from './_lib/supabase.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
  try {
    const token = String(req.query.token || '').trim();
    const eventId = String(req.query.eventId || '').trim() || null;

    // Accès direct authentifié pour les administrateurs et agents de contrôle (porte scanner)
    if (token === 'SEC_SESSION_AUTHORIZED' || !token) {
      const auth = await requireRole(req, ['super_admin', 'gate_agent']);
      if (auth.ok) {
        const db = serviceDb() || auth.db;
        let eventPayload: any = null;
        if (eventId) {
          const { data: evt } = await db
            .from('events')
            .select('id, title, artist, venue, date, time')
            .eq('id', eventId)
            .maybeSingle();
          if (evt) eventPayload = evt;
        }
        return res.status(200).json({
          valid: true,
          mode: 'admin_session',
          role: auth.profile.role,
          event: eventPayload,
        });
      }
      if (!token) {
        return res.status(401).json({ valid: false, error: 'Jeton d’accès manquant.' });
      }
      return res.status(403).json({ valid: false, error: auth.error || 'Accès scanner réservé aux administrateurs ou agents.' });
    }

    const { data, error } = await publicDb().rpc('verify_lumareel_scanner_token', {
      p_token: token,
      p_event_id: eventId,
    });
    if (error) {
      console.error('[verify-scanner-token] Supabase RPC:', error.message);
      return res.status(500).json({ valid: false, error: 'Vérification du lien indisponible.' });
    }
    if (!data?.valid) return res.status(403).json({ valid: false, error: data?.error || 'Jeton invalide ou expiré.' });
    return res.status(200).json(data);
  } catch (error) {
    console.error('[verify-scanner-token] Unexpected error:', error);
    return res.status(500).json({ valid: false, error: 'Erreur de vérification.' });
  }
}

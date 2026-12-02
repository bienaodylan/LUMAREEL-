import type { VercelRequest, VercelResponse } from '@vercel/node';
import { publicDb, requireRole, serviceDb, methodNotAllowed } from './_lib/supabase.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const ticketCode = String(body.ticketId || body.token || body.id || body.qrData || '').trim();
    const scannerToken = String(body.scannerToken || '').trim();
    const eventId = String(body.eventId || '').trim() || null;
    const agentName = String(body.gateAgentId || body.gateAgentName || 'Agent de contrôle').slice(0, 100);
    if (!ticketCode) return res.status(400).json({ valid: false, status: 'INVALID', error: 'Jeton ou numéro de série requis.' });
    if (!scannerToken) return res.status(403).json({ valid: false, status: 'INVALID', error: 'Lien vigile requis.' });

    // Si un administrateur ou agent connecté scanne directement depuis son espace
    if (scannerToken === 'SEC_SESSION_AUTHORIZED') {
      const auth = await requireRole(req, ['super_admin', 'gate_agent']);
      if (!auth.ok) {
        return res.status(403).json({ valid: false, status: 'INVALID', error: auth.error || 'Session scanner non autorisée.' });
      }
      const db = serviceDb() || auth.db;
      const { data: ticket, error: ticketErr } = await db
        .from('tickets')
        .select('*')
        .or(`token.eq.${ticketCode},serial_number.eq.${ticketCode},id.eq.${ticketCode}`)
        .limit(1)
        .maybeSingle();

      if (ticketErr) throw ticketErr;
      if (!ticket) {
        return res.status(404).json({ valid: false, status: 'INVALID', error: 'Billet introuvable dans le registre.' });
      }
      if (eventId && eventId !== 'all_events' && ticket.event_id && String(ticket.event_id) !== eventId) {
        return res.status(403).json({ valid: false, status: 'WRONG_EVENT', error: 'Ce billet appartient à un autre concert.' });
      }
      if (ticket.order_id) {
        const { data: ord } = await db.from('orders').select('payment_status').eq('id', ticket.order_id).maybeSingle();
        if (ord && ord.payment_status !== 'completed') {
          return res.status(402).json({ valid: false, status: 'PAYMENT_PENDING', error: 'Paiement non confirmé : accès refusé.' });
        }
      }
      if (ticket.status === 'used' || ticket.status === 'checked_in') {
        return res.status(403).json({
          valid: false,
          status: 'ALREADY_USED',
          error: 'Ce billet a déjà été validé à l’entrée.',
          ticket: {
            id: ticket.id,
            holderName: ticket.holder_name,
            categoryName: ticket.category_name,
            eventTitle: ticket.event_title,
            serialNumber: ticket.serial_number,
            scannedAt: ticket.checked_in_at || ticket.updated_at,
          },
        });
      }
      if (ticket.status === 'cancelled' || ticket.status === 'revoked' || ticket.status === 'refunded') {
        return res.status(403).json({ valid: false, status: 'CANCELLED', error: 'Ce billet a été annulé ou révoqué.' });
      }
      if (ticket.status !== 'valid') {
        return res.status(403).json({ valid: false, status: 'INVALID', error: `Statut de billet non autorisé (${ticket.status}).` });
      }

      const nowIso = new Date().toISOString();
      const { data: updated, error: updateErr } = await db
        .from('tickets')
        .update({ status: 'used', checked_in_at: nowIso, checked_in_by: agentName })
        .eq('id', ticket.id)
        .eq('status', 'valid')
        .select('*')
        .maybeSingle();

      if (updateErr) throw updateErr;
      if (!updated) {
        return res.status(403).json({ valid: false, status: 'ALREADY_USED', error: 'Ce billet vient tout juste d’être scanné.' });
      }

      return res.status(200).json({
        valid: true,
        status: 'SUCCESS',
        ticket: {
          id: updated.id,
          holderName: updated.holder_name,
          categoryName: updated.category_name,
          eventTitle: updated.event_title,
          eventVenue: updated.event_venue,
          eventDate: updated.event_date,
          eventTime: updated.event_time,
          serialNumber: updated.serial_number,
          scannedAt: nowIso,
        },
      });
    }

    const { data, error } = await publicDb().rpc('verify_and_check_in_physical_ticket', {
      p_token: ticketCode,
      p_event_id: eventId,
      p_agent_name: agentName,
      p_scanner_token: scannerToken,
    });
    if (error) {
      if (String(error.message || '').includes('PAIEMENT_NON_CONFIRME')) {
        return res.status(402).json({ valid: false, status: 'PAYMENT_PENDING', error: 'Paiement non confirmé : accès refusé.' });
      }
      console.error('[verify-ticket] Supabase RPC:', error.message);
      return res.status(500).json({ valid: false, status: 'INVALID', error: 'Registre de billetterie indisponible.' });
    }
    const status = String(data?.status || 'INVALID');
    const httpStatus = status === 'SUCCESS' ? 200 : status === 'ALREADY_USED' || status === 'CANCELLED' || status === 'WRONG_EVENT' ? 403 : 404;
    return res.status(httpStatus).json(data);
  } catch (error) {
    console.error('[verify-ticket] Unexpected error:', error);
    return res.status(500).json({ valid: false, status: 'INVALID', error: 'Erreur inattendue du serveur.' });
  }
}

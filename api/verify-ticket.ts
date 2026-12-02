import type { VercelRequest, VercelResponse } from '@vercel/node';
import { publicDb, requireRole, serviceDb, methodNotAllowed } from './_lib/supabase.js';

function parseAgentAndGate(checkedInBy?: string | null): { agent: string; gate: string } {
  const raw = String(checkedInBy || '').trim();
  if (!raw) return { agent: 'Agent LUMAREEL', gate: 'Entrée principale' };
  const sep = raw.indexOf(' · ');
  if (sep > 0) {
    return {
      agent: raw.slice(0, sep).trim() || 'Agent LUMAREEL',
      gate: raw.slice(sep + 3).trim() || 'Entrée principale',
    };
  }
  return { agent: raw, gate: 'Entrée principale' };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const ticketCode = String(body.ticketId || body.token || body.id || body.qrData || '').trim();
    const scannerToken = String(body.scannerToken || '').trim();
    const eventId = String(body.eventId || '').trim() || null;
    const gateName = String(body.gate || body.gateName || '').trim().slice(0, 80);
    const agentName = String(body.gateAgentId || body.gateAgentName || 'Agent de contrôle').slice(0, 80);
    const allowedCategories: string[] = Array.isArray(body.allowedCategories)
      ? body.allowedCategories
          .map((c: any) => String(c || '').trim().toLowerCase())
          .filter(Boolean)
      : [];
    const checkedInByLabel = gateName ? `${agentName} · ${gateName}` : agentName;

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
        return res.status(403).json({
          valid: false,
          status: 'WRONG_EVENT',
          error: `Ce billet concerne « ${ticket.event_title || 'un autre concert'} » et non le concert sélectionné.`,
          ticket: {
            id: ticket.id,
            holderName: ticket.holder_name,
            categoryName: ticket.category_name,
            eventTitle: ticket.event_title,
            serialNumber: ticket.serial_number,
          },
        });
      }
      if (allowedCategories.length > 0) {
        const ticketCat = String(ticket.category_name || '').trim().toLowerCase();
        const ticketCatId = String(ticket.category_id || '').trim().toLowerCase();
        const isAllowed = allowedCategories.some(
          (allowed) => allowed === ticketCat || allowed === ticketCatId
        );
        if (!isAllowed) {
          return res.status(403).json({
            valid: false,
            status: 'WRONG_GATE',
            error: `Catégorie « ${ticket.category_name || 'Standard'} » non autorisée sur ${gateName || 'cette porte'}.`,
            gate: gateName || 'Poste actuel',
            ticket: {
              id: ticket.id,
              holderName: ticket.holder_name,
              categoryName: ticket.category_name,
              eventTitle: ticket.event_title,
              serialNumber: ticket.serial_number,
            },
          });
        }
      }
      if (ticket.order_id) {
        const { data: ord } = await db.from('orders').select('payment_status').eq('id', ticket.order_id).maybeSingle();
        if (ord && ord.payment_status !== 'completed') {
          return res.status(402).json({ valid: false, status: 'PAYMENT_PENDING', error: 'Paiement non confirmé : accès refusé.' });
        }
      }
      if (ticket.status === 'used' || ticket.status === 'checked_in') {
        const parsed = parseAgentAndGate(ticket.checked_in_by);
        return res.status(403).json({
          valid: false,
          status: 'ALREADY_USED',
          error: 'Ce billet a déjà été validé à l’entrée.',
          gate: parsed.gate,
          scannedBy: parsed.agent,
          scannedAt: ticket.checked_in_at || ticket.updated_at,
          ticket: {
            id: ticket.id,
            holderName: ticket.holder_name,
            categoryName: ticket.category_name,
            eventTitle: ticket.event_title,
            serialNumber: ticket.serial_number,
            scannedAt: ticket.checked_in_at || ticket.updated_at,
            gate: parsed.gate,
            scannedBy: parsed.agent,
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
        .update({ status: 'used', checked_in_at: nowIso, checked_in_by: checkedInByLabel })
        .eq('id', ticket.id)
        .eq('status', 'valid')
        .select('*')
        .maybeSingle();

      if (updateErr) throw updateErr;
      if (!updated) {
        return res.status(403).json({ valid: false, status: 'ALREADY_USED', error: 'Ce billet vient tout juste d’être scanné.' });
      }

      // Journal centralisé LUMARÉEL ACCESS (non bloquant si table non encore migrée)
      try {
        await db.from('access_scan_logs').insert({
          idempotency_key: `scanner_${updated.id}_${Date.now()}`,
          event_id: updated.event_id || eventId,
          gate_name: gateName || 'Entrée principale',
          agent_user_id: auth.user.id,
          agent_name: agentName,
          device_id: 'admin_scanner',
          ticket_id: updated.id,
          ticket_serial: updated.serial_number,
          ticket_category: updated.category_name,
          result: 'accepted',
          reason: 'Accès validé (Scanner).',
          scan_mode: 'online',
          client_scanned_at: nowIso,
        });
      } catch {
        // Non-blocking audit log
      }

      return res.status(200).json({
        valid: true,
        status: 'SUCCESS',
        gate: gateName || 'Entrée principale',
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
          gate: gateName || 'Entrée principale',
        },
      });
    }

    const { data, error } = await publicDb().rpc('verify_and_check_in_physical_ticket', {
      p_token: ticketCode,
      p_event_id: eventId,
      p_agent_name: checkedInByLabel,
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
    return res.status(httpStatus).json({ ...data, gate: data?.gate || gateName || 'Entrée principale' });
  } catch (error) {
    console.error('[verify-ticket] Unexpected error:', error);
    return res.status(500).json({ valid: false, status: 'INVALID', error: 'Erreur inattendue du serveur.' });
  }
}

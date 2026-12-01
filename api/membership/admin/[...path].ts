import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireRole, methodNotAllowed } from '../../_lib/supabase.js';
import { sendResendEmail } from '../../_lib/emailService.js';

const jsonBody = (req: VercelRequest) => {
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body || '{}'); } catch { return {}; }
  }
  return req.body || {};
};

const mapCard = (row: any) => ({
  id: row.id,
  userId: row.user_id,
  planId: row.plan_id,
  editionId: row.edition_id,
  membershipOrderId: row.membership_order_id,
  cardNumber: row.card_number,
  cardSequence: Number(row.card_sequence || 0),
  cardholderName: row.cardholder_name,
  cardholderEmail: row.cardholder_email,
  cardStatus: row.card_status,
  issuedAt: row.issued_at,
  validFrom: row.valid_from,
  expiresAt: row.expires_at,
  physicalCardStatus: row.physical_card_status || 'not_requested',
  physicalCardTrackingNumber: row.physical_card_tracking_number || '',
  chipUid: row.chip_uid || '',
  chipType: row.chip_type || '',
  chipEncodedAt: row.chip_encoded_at,
  chipEncodedBy: row.chip_encoded_by,
  chipLockStatus: row.chip_lock_status,
  walletBalance: Number(row.wallet_balance || 0),
  walletCurrency: row.wallet_currency || 'FCFA',
  clubVipLevel: row.club_vip_level || '',
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const parts = req.query.path;
  const path = (Array.isArray(parts) ? parts : parts ? [parts] : []).map(String);
  const auth = await requireRole(req, ['super_admin']);
  if (!auth.ok) return res.status(auth.status).json({ success: false, error: auth.error });
  const db = auth.db;

  try {
    if (path.length === 1 && path[0] === 'overview') {
      if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
      const [editionRes, cardsRes, ordersRes, redemptionsRes] = await Promise.all([
        db.from('membership_editions').select('*').eq('status', 'active').order('created_at', { ascending: true }).limit(1).maybeSingle(),
        db.from('membership_cards').select('*').order('created_at', { ascending: false }).limit(500),
        db.from('membership_orders').select('id,order_reference,amount,currency,payment_status,paid_at,created_at,metadata').order('created_at', { ascending: false }).limit(500),
        db.from('membership_redemptions').select('*').order('created_at', { ascending: false }).limit(10),
      ]);
      if (editionRes.error) throw editionRes.error;
      if (cardsRes.error) throw cardsRes.error;
      if (ordersRes.error) throw ordersRes.error;
      if (redemptionsRes.error) throw redemptionsRes.error;
      const cards = cardsRes.data || [];
      const orders = ordersRes.data || [];
      const completed = orders.filter((o: any) => o.payment_status === 'completed');
      const activeEdition = editionRes.data ? {
        id: editionRes.data.id,
        name: editionRes.data.name,
        editionCode: editionRes.data.edition_code,
        description: editionRes.data.description || '',
        quota: Number(editionRes.data.quota || 100),
        allocatedCount: Number(editionRes.data.allocated_count || 0),
        status: editionRes.data.status,
      } : null;
      return res.status(200).json({
        success: true,
        activeEdition,
        recentRedemptions: (redemptionsRes.data || []).map((r: any) => ({
          id: r.id,
          benefitName: r.benefit_name || r.benefit_id || 'Avantage',
          cardNumber: r.card_number || '',
          cardholderName: r.cardholder_name || '',
          redemptionReference: r.redemption_reference || '',
          redeemedAt: r.redeemed_at || r.created_at,
        })),
        recentOrders: orders.slice(0, 30).map((o: any) => ({
          id: o.id,
          orderReference: o.order_reference,
          amount: Number(o.amount || 0),
          currency: o.currency || 'XOF',
          paymentStatus: o.payment_status,
          paidAt: o.paid_at,
          createdAt: o.created_at,
          customerName: o.metadata?.customerName || '',
          customerEmail: o.metadata?.customerEmail || '',
          customerPhone: o.metadata?.customerPhone || '',
          shippingAddress: o.metadata?.shippingAddress || null,
        })),
        stats: {
          allocated: cards.length,
          quota: Number(editionRes.data?.quota || 100),
          remainingQuota: Math.max(0, Number(editionRes.data?.quota || 100) - cards.length),
          activeCards: cards.filter((c: any) => c.card_status === 'active').length,
          suspendedCards: cards.filter((c: any) => c.card_status === 'suspended').length,
          revokedCards: cards.filter((c: any) => c.card_status === 'revoked').length,
          totalRevenue: completed.reduce((sum: number, o: any) => sum + Number(o.amount || 0), 0),
          completedOrders: completed.length,
        },
      });
    }

    if (path.length === 1 && path[0] === 'cards') {
      if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
      const { data, error } = await db.from('membership_cards').select('*').order('created_at', { ascending: false }).limit(500);
      if (error) throw error;
      return res.status(200).json({ success: true, cards: (data || []).map(mapCard) });
    }

    if (path.length === 3 && path[0] === 'cards') {
      const cardId = path[1];
      const action = path[2];
      if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
      const body = jsonBody(req);
      if (action === 'status') {
        const status = String(body.status || '');
        if (!['active', 'suspended', 'revoked'].includes(status)) {
          return res.status(400).json({ success: false, error: 'Statut de carte invalide.' });
        }
        const patch: any = { card_status: status, updated_at: new Date().toISOString() };
        if (status === 'revoked') {
          patch.revoked_at = new Date().toISOString();
          patch.revocation_reason = String(body.reason || 'Décision administrative').slice(0, 500);
        }
        const { data, error } = await db.from('membership_cards').update(patch).eq('id', cardId).select('*').single();
        if (error) throw error;
        await db.from('membership_event_logs').insert({
          actor_id: String(auth.user.id),
          action_type: 'CARD_STATUS_UPDATED',
          entity_type: 'membership_cards',
          entity_id: cardId,
          details: { status, reason: String(body.reason || '').slice(0, 500) },
        });
        return res.status(200).json({ success: true, card: mapCard(data) });
      }
      if (action === 'physical-status') {
        const physicalStatus = String(body.physicalStatus || '');
        if (!['in_production', 'shipped', 'delivered'].includes(physicalStatus)) {
          return res.status(400).json({ success: false, error: 'Statut de livraison invalide.' });
        }
        const tracking = String(body.trackingNumber || '').trim().slice(0, 160);
        if (physicalStatus === 'shipped' && !tracking) {
          return res.status(400).json({ success: false, error: 'Ajoute le numéro de suivi avant de marquer la carte comme expédiée.' });
        }
        const patch: any = {
          physical_card_status: physicalStatus,
          physical_card_tracking_number: tracking || null,
          updated_at: new Date().toISOString(),
        };
        const { data, error } = await db.from('membership_cards').update(patch).eq('id', cardId).select('*').single();
        if (error) throw error;
        await db.from('membership_event_logs').insert({
          actor_id: String(auth.user.id),
          action_type: 'PHYSICAL_CARD_STATUS_UPDATED',
          entity_type: 'membership_cards',
          entity_id: cardId,
          details: { physicalStatus, trackingNumber: tracking || null },
        });
        const labels: Record<string, string> = {
          in_production: 'en préparation',
          shipped: 'expédiée',
          delivered: 'livrée',
        };
        const addressResult = data.membership_order_id
          ? await db.from('membership_orders').select('metadata').eq('id', data.membership_order_id).maybeSingle()
          : { data: null };
        const memberEmail = String(data.cardholder_email || '').trim();
        if (memberEmail) {
          const address = addressResult.data?.metadata?.shippingAddress || {};
          const trackingLine = tracking ? `\nNuméro de suivi : ${tracking}` : '';
          await sendResendEmail({
            to: memberEmail,
            subject: 'Mise à jour de ta LUMAREEL Black Card',
            text: `Bonjour ${data.cardholder_name || ''}, ta carte physique LUMAREEL Black Card est maintenant ${labels[physicalStatus]}.${trackingLine}\n\nLUMAREEL CO.`,
            html: `<div style="font-family:Arial,sans-serif;color:#111;padding:24px"><h2>LUMAREEL CO.</h2><p>Bonjour ${String(data.cardholder_name || 'membre').replace(/[<>]/g, '')},</p><p>Le statut de ta carte physique <strong>${String(data.card_number || '')}</strong> est maintenant : <strong>${labels[physicalStatus]}</strong>.</p>${tracking ? `<p>Numéro de suivi : <strong>${tracking}</strong></p>` : ''}<p>Adresse de livraison : ${[address.street,address.city,address.country].filter(Boolean).join(', ')}</p><p>LUMAREEL CO.</p></div>`,
            type: 'membership_delivery_update',
            db,
          });
        }
        return res.status(200).json({ success: true, card: mapCard(data) });
      }
    }

    return res.status(404).json({ success: false, error: 'Ressource d’adhésion introuvable.' });
  } catch (error: any) {
    console.error('[membership-admin]', error?.message || error);
    return res.status(500).json({ success: false, error: 'Impossible de charger ou modifier les données Black Card.' });
  }
}

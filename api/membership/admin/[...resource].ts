import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireRole, methodNotAllowed } from '../../_lib/supabase.js';
import { sendResendEmail } from '../../_lib/emailService.js';

const clean = (v: unknown, max = 160) => String(v ?? '').trim().slice(0, max);
const validRef = (v: string) => /^[A-Za-z0-9_-]{16,160}$/.test(v);

const countRows = async (db: any, table: string, column?: string, value?: string) => {
  let query = db.from(table).select('id', { count: 'exact', head: true });
  if (column && value) query = query.eq(column, value);
  const { count, error } = await query;
  if (error) throw error;
  return count || 0;
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const pathParts = Array.isArray(req.query.resource)
    ? req.query.resource.map(String)
    : [String(req.query.resource || '')];
  const resource = pathParts[0];
  const mapCard = (row: any) => ({
    id: row.id, userId: row.user_id, planId: row.plan_id, editionId: row.edition_id,
    membershipOrderId: row.membership_order_id, cardNumber: row.card_number,
    cardSequence: Number(row.card_sequence || 0), cardholderName: row.cardholder_name,
    cardholderEmail: row.cardholder_email, cardStatus: row.card_status,
    issuedAt: row.issued_at, validFrom: row.valid_from, expiresAt: row.expires_at,
    physicalCardStatus: row.physical_card_status || 'not_requested',
    physicalCardTrackingNumber: row.physical_card_tracking_number || '',
    chipUid: row.chip_uid || '', chipType: row.chip_type || '',
    chipEncodedAt: row.chip_encoded_at, chipEncodedBy: row.chip_encoded_by,
    chipLockStatus: row.chip_lock_status, walletBalance: Number(row.wallet_balance || 0),
    walletCurrency: row.wallet_currency || 'FCFA', clubVipLevel: row.club_vip_level || '',
    createdAt: row.created_at, updatedAt: row.updated_at,
  });
  const auth = await requireRole(req, ['super_admin']);
  if (!auth.ok) return res.status(auth.status).json({ success: false, error: auth.error });
  const db = auth.db;
  const body = typeof req.body === 'string' ? (() => { try { return JSON.parse(req.body || '{}'); } catch { return {}; } })() : req.body || {};

  try {
    if (pathParts.length === 1 && resource === 'overview') {
      if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
      const [editionRes, cardsRes, ordersRes, redemptionsRes] = await Promise.all([
        db.from('membership_editions').select('*').eq('status', 'active').order('created_at', { ascending: true }).limit(1).maybeSingle(),
        db.from('membership_cards').select('*').order('created_at', { ascending: false }).limit(500),
        db.from('membership_orders').select('id,order_reference,amount,currency,payment_provider,provider_transaction_id,payment_status,paid_at,created_at,metadata').order('created_at', { ascending: false }).limit(500),
        db.from('membership_redemptions').select('*').order('created_at', { ascending: false }).limit(10),
      ]);
      if (editionRes.error) throw editionRes.error;
      if (cardsRes.error) throw cardsRes.error;
      if (ordersRes.error) throw ordersRes.error;
      if (redemptionsRes.error) throw redemptionsRes.error;
      const cards = cardsRes.data || [];
      const orders = ordersRes.data || [];
      const completed = orders.filter((o: any) => o.payment_status === 'completed');
      return res.status(200).json({
        success: true,
        activeEdition: editionRes.data ? {
          id: editionRes.data.id, name: editionRes.data.name, editionCode: editionRes.data.edition_code,
          description: editionRes.data.description || '', quota: Number(editionRes.data.quota || 100),
          allocatedCount: Number(editionRes.data.allocated_count || 0), status: editionRes.data.status,
        } : null,
        cards: cards.map(mapCard),
        recentRedemptions: (redemptionsRes.data || []).map((r: any) => ({
          id: r.id, benefitName: r.benefit_name || r.benefit_id || 'Avantage',
          cardNumber: r.card_number || '', cardholderName: r.cardholder_name || '',
          redemptionReference: r.redemption_reference || '', redeemedAt: r.redeemed_at || r.created_at,
        })),
        recentOrders: orders.slice(0, 500).map((o: any) => ({
          id: o.id, orderReference: o.order_reference, amount: Number(o.amount || 0),
          currency: o.currency || 'XOF', paymentProvider: o.payment_provider || '',
          providerTransactionId: o.provider_transaction_id || '', paymentStatus: o.payment_status, paidAt: o.paid_at,
          createdAt: o.created_at, customerName: o.metadata?.customerName || '',
          customerEmail: o.metadata?.customerEmail || '', customerPhone: o.metadata?.customerPhone || '',
          shippingAddress: o.metadata?.shippingAddress || null,
        })),
        stats: {
          allocated: cards.length, quota: Number(editionRes.data?.quota || 100),
          remainingQuota: Math.max(0, Number(editionRes.data?.quota || 100) - cards.length),
          activeCards: cards.filter((x: any) => x.card_status === 'active').length,
          suspendedCards: cards.filter((x: any) => x.card_status === 'suspended').length,
          revokedCards: cards.filter((x: any) => x.card_status === 'revoked').length,
          totalRevenue: completed.reduce((sum: number, x: any) => sum + Number(x.amount || 0), 0),
          completedOrders: completed.length,
        },
      });
    }
    if (pathParts.length === 1 && resource === 'cards') {
      if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
      const { data, error } = await db.from('membership_cards').select('*').order('created_at', { ascending: false }).limit(500);
      if (error) throw error;
      return res.status(200).json({ success: true, cards: (data || []).map(mapCard) });
    }
    if (pathParts.length === 3 && resource === 'cards') {
      const cardId = pathParts[1];
      const action = pathParts[2];
      if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
      if (action === 'status') {
        const status = String(body.status || '');
        if (!['active', 'suspended', 'revoked'].includes(status)) return res.status(400).json({ success: false, error: 'Statut de carte invalide.' });
        const patch: any = { card_status: status, updated_at: new Date().toISOString() };
        if (status === 'revoked') { patch.revoked_at = new Date().toISOString(); patch.revocation_reason = String(body.reason || 'Décision administrative').slice(0, 500); }
        const { data, error } = await db.from('membership_cards').update(patch).eq('id', cardId).select('*').single();
        if (error) throw error;
        await db.from('membership_event_logs').insert({ actor_id: String(auth.user.id), action_type: 'CARD_STATUS_UPDATED', entity_type: 'membership_cards', entity_id: cardId, details: { status, reason: String(body.reason || '').slice(0, 500) } });
        return res.status(200).json({ success: true, card: mapCard(data) });
      }
      if (action === 'physical-status') {
        const physicalStatus = String(body.physicalStatus || '');
        if (!['in_production', 'shipped', 'delivered'].includes(physicalStatus)) return res.status(400).json({ success: false, error: 'Statut de livraison invalide.' });
        const tracking = String(body.trackingNumber || '').trim().slice(0, 160);
        if (physicalStatus === 'shipped' && !tracking) return res.status(400).json({ success: false, error: 'Ajoute le numéro de suivi avant de marquer la carte comme expédiée.' });
        const patch: any = { physical_card_status: physicalStatus, physical_card_tracking_number: tracking || null, updated_at: new Date().toISOString() };
        const { data, error } = await db.from('membership_cards').update(patch).eq('id', cardId).select('*').single();
        if (error) throw error;
        await db.from('membership_event_logs').insert({ actor_id: String(auth.user.id), action_type: 'PHYSICAL_CARD_STATUS_UPDATED', entity_type: 'membership_cards', entity_id: cardId, details: { physicalStatus, trackingNumber: tracking || null } });
        const labels: Record<string, string> = { in_production: 'en préparation', shipped: 'expédiée', delivered: 'livrée' };
        const orderResult = data.membership_order_id ? await db.from('membership_orders').select('metadata').eq('id', data.membership_order_id).maybeSingle() : { data: null };
        const memberEmail = String(data.cardholder_email || '').trim();
        if (memberEmail) {
          const address = orderResult.data?.metadata?.shippingAddress || {};
          const safeName = String(data.cardholder_name || 'membre').replace(/[<>]/g, '');
          await sendResendEmail({
            to: memberEmail, subject: 'Mise à jour de ta LUMAREEL Black Card',
            text: `Bonjour ${safeName}, ta carte physique LUMAREEL Black Card est maintenant ${labels[physicalStatus]}.${tracking ? `\nNuméro de suivi : ${tracking}` : ''}\n\nLUMAREEL CO.`,
            html: `<div style="font-family:Arial,sans-serif;color:#111;padding:24px"><h2>LUMAREEL CO.</h2><p>Bonjour ${safeName},</p><p>Le statut de ta carte physique <strong>${String(data.card_number || '')}</strong> est maintenant : <strong>${labels[physicalStatus]}</strong>.</p>${tracking ? `<p>Numéro de suivi : <strong>${tracking}</strong></p>` : ''}<p>Adresse de livraison : ${[address.street,address.city,address.country].filter(Boolean).join(', ')}</p><p>LUMAREEL CO.</p></div>`,
            type: 'membership_delivery_update', db,
          });
        }
        return res.status(200).json({ success: true, card: mapCard(data) });
      }
    }
  } catch (error: any) {
    console.error('[membership-admin]', error?.message || error);
    return res.status(500).json({ success: false, error: 'Impossible de charger ou modifier les données Black Card.' });
  }

  if (resource === 'physical-cards') {
    if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
    const auth = await requireRole(req, ['super_admin']);
    if (!auth.ok) return res.status(auth.status).json({ success: false, error: auth.error });
    try {
      const db = auth.db;
      const [
        orders,
        cards,
        active,
        suspended,
        revoked,
        expired,
        pending,
        shipped,
        delivered,
        credentials,
        nfcActive,
        nfcRevoked,
        unassigned,
        events,
      ] = await Promise.all([
        countRows(db, 'membership_orders'),
        countRows(db, 'membership_cards'),
        countRows(db, 'membership_cards', 'card_status', 'active'),
        countRows(db, 'membership_cards', 'card_status', 'suspended'),
        countRows(db, 'membership_cards', 'card_status', 'revoked'),
        countRows(db, 'membership_cards', 'card_status', 'expired'),
        countRows(db, 'membership_cards', 'physical_card_status', 'in_production'),
        countRows(db, 'membership_cards', 'physical_card_status', 'shipped'),
        countRows(db, 'membership_cards', 'physical_card_status', 'delivered'),
        countRows(db, 'membership_chip_credentials'),
        countRows(db, 'membership_chip_credentials', 'credential_status', 'active'),
        countRows(db, 'membership_chip_credentials', 'credential_status', 'revoked'),
        countRows(db, 'membership_cards', 'physical_card_status', 'not_requested'),
        db
          .from('membership_events')
          .select('id,action_type,entity_type,entity_id,details,created_at')
          .order('created_at', { ascending: false })
          .limit(15),
      ]);
      if (events.error) throw events.error;
      const [orderRows, physicalCards] = await Promise.all([
        db
          .from('membership_orders')
          .select('id,order_reference,amount,currency,payment_status,paid_at,created_at')
          .order('created_at', { ascending: false })
          .limit(100),
        db
          .from('membership_cards')
          .select(
            'id,card_number,cardholder_name,card_status,physical_card_status,physical_card_tracking_number,issued_at,expires_at'
          )
          .order('issued_at', { ascending: false })
          .limit(100),
      ]);
      if (orderRows.error) throw orderRows.error;
      if (physicalCards.error) throw physicalCards.error;
      return res.status(200).json({
        success: true,
        stats: {
          orders,
          cards,
          active,
          suspended,
          revoked,
          expired,
          pending,
          shipped,
          delivered,
          credentials,
          nfcActive,
          nfcRevoked,
          unassigned,
        },
        events: events.data || [],
        orderRows: orderRows.data || [],
        physicalCards: physicalCards.data || [],
        physicalOrderRows: [],
      });
    } catch (error: any) {
      console.error('[physical-cards-overview]', error?.message || error);
      return res.status(500).json({
        success: false,
        error: 'Les données de gestion des cartes sont indisponibles. Vérifiez les migrations Supabase.',
      });
    }
  }

  if (resource === 'physical-card-stock') {
    if (!['GET', 'POST', 'PATCH'].includes(req.method || '')) {
      return methodNotAllowed(res, ['GET', 'POST', 'PATCH']);
    }
    const auth = await requireRole(req, ['super_admin']);
    if (!auth.ok) return res.status(auth.status).json({ success: false, error: auth.error });
    try {
      if (req.method === 'GET') {
        const { data, error } = await auth.db
          .from('membership_physical_card_stock')
          .select(
            'id,manufacturer_serial,chip_reference,batch_reference,chip_type,stock_status,membership_card_id,received_at,verified_at,shipped_at,delivered_at,carrier,tracking_reference'
          )
          .order('received_at', { ascending: false })
          .limit(1000);
        if (error) throw error;
        return res.status(200).json({ success: true, stock: data || [] });
      }
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
      if (req.method === 'PATCH') {
        const stockId = clean(body.stockId, 80);
        const status = clean(body.status, 30);
        if (!stockId || !['verified', 'ready', 'shipped', 'delivered', 'blocked', 'returned'].includes(status)) {
          return res.status(400).json({ success: false, error: 'Carte et statut logistique valides requis.' });
        }
        const patch: any = { stock_status: status, updated_at: new Date().toISOString() };
        if (status === 'verified') {
          patch.verified_at = new Date().toISOString();
          patch.verified_by = auth.user.id;
        }
        if (status === 'shipped') {
          patch.shipped_at = new Date().toISOString();
          patch.carrier = clean(body.carrier, 100) || null;
          patch.tracking_reference = clean(body.trackingReference, 160) || null;
        }
        if (status === 'delivered') patch.delivered_at = new Date().toISOString();
        const { data, error } = await auth.db
          .from('membership_physical_card_stock')
          .update(patch)
          .eq('id', stockId)
          .select('id,manufacturer_serial,stock_status,carrier,tracking_reference,shipped_at,delivered_at')
          .single();
        if (error) throw error;
        await auth.db.from('membership_events').insert({
          actor_id: auth.user.id,
          action_type: 'PHYSICAL_CARD_STATUS_UPDATED',
          entity_type: 'membership_physical_card_stock',
          entity_id: stockId,
          details: {
            status,
            carrier: patch.carrier || null,
            tracking_reference: patch.tracking_reference || null,
          },
        });
        return res.status(200).json({ success: true, stock: data });
      }
      if (body.action === 'associate') {
        const stockId = clean(body.stockId, 80);
        const membershipCardId = clean(body.membershipCardId, 80);
        if (!stockId || !membershipCardId) {
          return res.status(400).json({ success: false, error: 'Carte reçue et membre requis.' });
        }
        const { data, error } = await auth.db.rpc('lumareel_assign_received_card', {
          p_stock_id: stockId,
          p_membership_card_id: membershipCardId,
        });
        if (error) {
          const status =
            error.code === '42501'
              ? 403
              : ['23505', '23514', '22023'].includes(error.code || '')
                ? 409
                : 500;
          return res.status(status).json({
            success: false,
            error: status === 500 ? 'Association physique indisponible.' : error.message,
          });
        }
        return res.status(200).json({ success: true, association: data });
      }
      const items = Array.isArray(body.items) ? body.items : [body];
      if (!items.length || items.length > 500) {
        return res.status(400).json({ success: false, error: 'Import limité à 1–500 cartes par lot.' });
      }
      const rows: any[] = [];
      const seenSerial = new Set<string>();
      const seenChip = new Set<string>();
      for (const [i, item] of items.entries()) {
        const serial = clean(item.manufacturerSerial || item.manufacturer_serial, 120);
        const chip = clean(item.chipReference || item.chip_reference, 160);
        const batch = clean(item.batchReference || item.batch_reference, 120) || null;
        const type = clean(item.chipType || item.chip_type, 40) || 'MIFARE_DESFIRE_EV3';
        if (!serial) {
          return res.status(400).json({
            success: false,
            error: `Ligne ${i + 1}: numéro de série fabricant obligatoire.`,
          });
        }
        if (chip && !validRef(chip)) {
          return res.status(400).json({
            success: false,
            error: `Ligne ${i + 1}: référence NFC opaque invalide (16–160 caractères alphanumériques, _ ou -).`,
          });
        }
        if (seenSerial.has(serial) || (chip && seenChip.has(chip))) {
          return res.status(400).json({
            success: false,
            error: `Doublon détecté dans le fichier (ligne ${i + 1}).`,
          });
        }
        seenSerial.add(serial);
        if (chip) seenChip.add(chip);
        rows.push({
          manufacturer_serial: serial,
          chip_reference: chip || null,
          batch_reference: batch,
          chip_type: type,
          received_by: auth.user.id,
        });
      }
      const { data, error } = await auth.db
        .from('membership_physical_card_stock')
        .insert(rows)
        .select('id,manufacturer_serial,chip_reference,batch_reference,stock_status,received_at');
      if (error) {
        const duplicate = error.code === '23505';
        return res.status(duplicate ? 409 : 500).json({
          success: false,
          error: duplicate
            ? 'Une carte ou référence NFC existe déjà dans le stock. Import annulé.'
            : 'Enregistrement du stock impossible.',
        });
      }
      return res.status(201).json({ success: true, inserted: data?.length || 0, stock: data || [] });
    } catch (e: any) {
      console.error('[physical-card-stock]', e?.message || e);
      return res.status(500).json({ success: false, error: 'Registre de réception indisponible.' });
    }
  }

  return res.status(404).json({ success: false, error: 'Ressource admin introuvable.' });
}

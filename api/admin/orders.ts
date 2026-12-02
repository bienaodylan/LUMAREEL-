import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applyCors, methodNotAllowed, requireRole, serviceDb } from '../_lib/supabase.js';
import { sendTicketDeliveryEmail } from '../_lib/emailService.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  applyCors(req, res, 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(204).end();

  const auth = await requireRole(req, ['super_admin']);
  if (!auth.ok) return res.status(auth.status).json({ success: false, error: auth.error });
  const db = serviceDb();
  if (!db) return res.status(503).json({ success: false, error: 'Connexion serveur Supabase indisponible.' });

  if (req.method === 'GET') {
    try {
      const { data: orders, error } = await db.from('orders').select('*')
        .order('created_at', { ascending: false }).limit(1000);
      if (error) throw error;
      const ids = (orders || []).map((o: any) => o.id);
      const [{ data: tickets, error: ticketError }, { data: deliveries, error: deliveryError }] = await Promise.all([
        ids.length ? db.from('tickets').select('*').in('order_id', ids) : Promise.resolve({ data: [], error: null }),
        ids.length ? db.from('ticket_delivery_log').select('*').in('order_id', ids) : Promise.resolve({ data: [], error: null }),
      ]);
      if (ticketError) throw ticketError;
      if (deliveryError) throw deliveryError;
      const deliveryByOrder = new Map((deliveries || []).map((d: any) => [d.order_id, d]));
      const ordersWithTickets = (orders || []).map((o: any) => {
        const delivery: any = deliveryByOrder.get(o.id);
        return {
          id: o.id, reference: o.reference, customerId: o.customer_id,
          customerName: o.customer_name, customerEmail: o.contact_email || o.customer_email,
          customerPhone: o.customer_phone, eventId: o.event_id, eventTitle: o.event_title,
          eventDate: o.event_date, eventVenue: o.event_venue, categoryId: o.category_id,
          categoryName: o.category_name, quantity: Number(o.quantity), unitPrice: Number(o.unit_price),
          totalAmount: Number(o.total_amount), currency: o.currency, paymentStatus: o.payment_status,
          paymentProvider: o.payment_provider, paymentRef: o.payment_ref, createdAt: o.created_at,
          paidAt: o.paid_at, deliveryStatus: delivery?.status || 'not_sent',
          deliveredAt: delivery?.sent_at || null, deliveredTo: delivery?.recipient || null,
          deliveryError: delivery?.last_error || null,
          tickets: (tickets || []).filter((t: any) => t.order_id === o.id).map((t: any) => ({
            id: t.id, orderId: t.order_id, orderRef: t.order_ref, eventId: t.event_id,
            eventTitle: t.event_title, eventDate: t.event_date, eventTime: t.event_time,
            eventVenue: t.event_venue, categoryId: t.category_id, categoryName: t.category_name,
            serialNumber: t.serial_number, token: t.token, holderName: t.holder_name,
            holderEmail: t.holder_email, status: t.status, issuedAt: t.issued_at,
          })),
        };
      });
      return res.status(200).json({ success: true, orders: ordersWithTickets });
    } catch (error: any) {
      console.error('[admin/orders] list failed:', error?.message || error);
      return res.status(500).json({ success: false, error: 'Impossible de charger les commandes.' });
    }
  }

  if (req.method === 'DELETE') {
    try {
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
      const orderId = String(body.orderId || req.query.orderId || '').trim();
      const mode = String(body.mode || req.query.mode || (orderId ? 'single' : 'test')).trim().toLowerCase();

      const { data: allOrders, error: listErr } = await db.from('orders').select('*').limit(1000);
      if (listErr) throw listErr;

      const isTestOrder = (o: any) => {
        const hay = `${o.reference || ''} ${o.customer_name || ''} ${o.customer_email || ''} ${o.contact_email || ''} ${o.payment_provider || ''} ${o.payment_ref || ''}`.toLowerCase();
        return (
          o.payment_status === 'pending' ||
          Number(o.total_amount || 0) <= 0 ||
          /\b(test|demo|démo|fake|tesla|preview|sim|exemple|example|sandbox)\b/.test(hay) ||
          String(o.customer_email || '').toLowerCase().endsWith('@membres.lumareel.co')
        );
      };

      const FAILED_OR_PENDING_STATUSES = new Set(['pending', 'failed', 'cancelled', 'expired']);
      const targetOrders = (allOrders || []).filter((o: any) => {
        if (orderId) return o.id === orderId || o.reference === orderId;
        if (mode === 'all') return true;
        if (mode === 'pending') return o.payment_status === 'pending';
        if (mode === 'failed_pending' || mode === 'failed') {
          return FAILED_OR_PENDING_STATUSES.has(String(o.payment_status || '').toLowerCase());
        }
        return isTestOrder(o);
      });
      const targetIds = targetOrders.map((o: any) => o.id);

      let deletedTickets = 0;
      if (targetIds.length > 0) {
        const { data: delTkt } = await db.from('tickets').delete().in('order_id', targetIds).select('id');
        deletedTickets += (delTkt || []).length;
        try {
          await db.from('ticket_inventory_reservations').delete().in('order_id', targetIds);
        } catch {
          // Optional table in older schemas
        }
        await db.from('ticket_delivery_log').delete().in('order_id', targetIds);
        await db.from('orders').delete().in('id', targetIds);
      }

      if (mode === 'test' || mode === 'all') {
        const { data: allTickets } = await db.from('tickets').select('id, serial_number, holder_name, holder_email, order_ref').limit(1000);
        const orphanTestTicketIds = (allTickets || [])
          .filter((t: any) => {
            if (mode === 'all') return true;
            const hay = `${t.serial_number || ''} ${t.holder_name || ''} ${t.holder_email || ''} ${t.order_ref || ''}`.toLowerCase();
            return /\b(test|demo|démo|fake|tesla|preview|sim|exemple|example|sandbox)\b/.test(hay) ||
              String(t.holder_email || '').toLowerCase().endsWith('@membres.lumareel.co');
          })
          .map((t: any) => t.id);
        if (orphanTestTicketIds.length > 0) {
          const { data: delOrphans } = await db.from('tickets').delete().in('id', orphanTestTicketIds).select('id');
          deletedTickets += (delOrphans || []).length;
        }
      }

      return res.status(200).json({
        success: true,
        deletedOrders: targetIds.length,
        deletedTickets,
        message:
          targetIds.length > 0 || deletedTickets > 0
            ? `${targetIds.length} transaction(s) et ${deletedTickets} billet(s) supprimé(s).`
            : mode === 'failed_pending' || mode === 'failed'
              ? 'Aucune transaction échouée ou en attente à supprimer.'
              : 'Aucun billet ou commande de test détecté.',
      });
    } catch (error: any) {
      console.error('[admin/orders] delete failed:', error?.message || error);
      return res.status(500).json({ success: false, error: 'Impossible de supprimer les billets/commandes.' });
    }
  }

  if (req.method !== 'POST') return methodNotAllowed(res, ['GET', 'POST', 'DELETE']);
  let claimedOrderId = '';
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const orderId = String(body.orderId || '').trim();
    if (!orderId) return res.status(400).json({ success: false, error: 'Commande requise.' });

    const { data: order, error: orderError } = await db.from('orders').select('*').eq('id', orderId).maybeSingle();
    if (orderError) throw orderError;
    if (!order) return res.status(404).json({ success: false, error: 'Commande introuvable.' });
    if (order.payment_status !== 'completed') {
      return res.status(409).json({ success: false, error: 'Les billets ne peuvent être envoyés que pour une commande payée.' });
    }
    const recipient = String(order.contact_email || order.customer_email || '').trim().toLowerCase();
    if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
      return res.status(422).json({ success: false, error: 'Adresse e-mail destinataire invalide.' });
    }

    const { data: claim, error: claimError } = await db.rpc('claim_lumareel_ticket_delivery', {
      p_order_id: order.id,
      p_recipient: recipient,
      p_admin_user_id: auth.user.id,
    });
    if (claimError) throw claimError;
    if (!claim?.claimed) {
      const status = String(claim?.status || 'sending');
      return res.status(409).json({
        success: false, deliveryStatus: status,
        error: status === 'sent' ? 'Les billets de cette commande ont déjà été envoyés.' :
          status === 'sending' ? 'Un envoi est déjà en cours ou nécessite une vérification. Aucun nouvel e-mail n’a été envoyé.' :
          'Cette commande ne peut pas être envoyée pour le moment.',
      });
    }
    claimedOrderId = order.id;

    const [{ data: tickets, error: ticketError }, { data: event }] = await Promise.all([
      db.from('tickets').select('*').eq('order_id', order.id).eq('status', 'valid'),
      order.event_id ? db.from('events').select('artist,categories').eq('id', order.event_id).maybeSingle()
        : Promise.resolve({ data: null }),
    ]);
    if (ticketError) throw ticketError;
    const originalActiveTickets = (tickets || []).filter((t: any) => !String(t.serial_number || '').includes('-TRF-'));
    if (!originalActiveTickets.length) {
      await db.rpc('finish_lumareel_ticket_delivery', {
        p_order_id: order.id, p_status: 'failed', p_provider_message_id: null,
        p_error: 'Aucun billet actif détenu par le destinataire de la commande.',
      });
      claimedOrderId = '';
      return res.status(409).json({ success: false, error: 'Aucun billet actif à envoyer pour ce destinataire.' });
    }

    const categories = Array.isArray(event?.categories) ? event.categories : [];
    const category = categories.find((item: any) => String(item?.id) === String(order.category_id));
    const rawDesignUrl = String(category?.ticketImageUrl || '').trim();
    const result = await sendTicketDeliveryEmail({
      to: recipient,
      customerName: order.customer_name || 'Client',
      orderReference: order.reference,
      eventTitle: order.event_title,
      eventDate: order.event_date,
      eventVenue: order.event_venue,
      categoryName: order.category_name,
      eventTime: tickets[0]?.event_time || '',
      tickets: originalActiveTickets.map((t: any) => ({
        serialNumber: t.serial_number, holderName: t.holder_name, token: t.token,
      })),
      ticketDesignUrl: /^https?:\/\//i.test(rawDesignUrl) ? rawDesignUrl : undefined,
      artistName: event?.artist || order.event_title,
      categoryPrice: Number.isFinite(Number(category?.price)) ? Number(category.price) : undefined,
      db,
    });
    if (result.sent) {
      const { error: finishError } = await db.rpc('finish_lumareel_ticket_delivery', {
        p_order_id: order.id, p_status: 'sent', p_provider_message_id: result.id || null, p_error: null,
      });
      if (finishError) throw finishError;
      claimedOrderId = '';
      return res.status(200).json({
        success: true, deliveryStatus: 'sent', recipient,
        sentAt: new Date().toISOString(), ticketCount: originalActiveTickets.length,
        message: 'Billets envoyés avec succès.',
      });
    }

    // A network failure can occur after the provider accepted a message. Keep
    // the lock in "sending" in that ambiguous case to prevent duplicate delivery.
    const isDefinitiveFailure = result.provider === 'none' ||
      /HTTP\s+\d{3}/i.test(String(result.reason || ''));
    if (isDefinitiveFailure) {
      const { error: finishError } = await db.rpc('finish_lumareel_ticket_delivery', {
        p_order_id: order.id, p_status: 'failed', p_provider_message_id: null,
        p_error: result.reason || 'Le fournisseur a refusé l’e-mail.',
      });
      if (finishError) throw finishError;
      claimedOrderId = '';
    }
    return res.status(isDefinitiveFailure ? 502 : 202).json({
      success: false, deliveryStatus: isDefinitiveFailure ? 'failed' : 'sending',
      error: result.reason || 'État de livraison incertain. Vérifiez le journal e-mail avant toute nouvelle action.',
    });
  } catch (error: any) {
    console.error('[admin/orders] ticket delivery failed:', error?.message || error);
    // Keep a claimed "sending" lock on unexpected/ambiguous failures. This is
    // deliberately conservative: an email may already have been accepted.
    return res.status(500).json({ success: false, deliveryStatus: claimedOrderId ? 'sending' : undefined, error: 'Échec ou état incertain de la livraison. Vérifiez le journal avant de réessayer.' });
  }
}

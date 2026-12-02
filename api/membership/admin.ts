import crypto from 'crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applyCors, requireRole, serviceDb, methodNotAllowed } from '../_lib/supabase.js';
import { sendBlackCardLifecycleEmail, sendResendEmail } from '../_lib/emailService.js';

const clean = (v: unknown, max = 160) => String(v ?? '').trim().slice(0, max);
const validRef = (v: string) => /^[A-Za-z0-9_-]{16,160}$/.test(v);

const escapeHtml = (input: string) =>
  String(input || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/**
 * Normalise un identifiant physique (lecteur USB HID ou référence fabricant)
 * en une référence opaque déterministe compatible avec ^[A-Za-z0-9_-]{16,160}$.
 * Le même badge physique produit toujours exactement la même empreinte, sans stocker l'UID brut.
 */
function normalizeChipReference(rawInput: string): {
  chipReference: string;
  maskedPreview: string;
  wasHashed: boolean;
} {
  const trimmed = clean(rawInput, 200);
  if (!trimmed) return { chipReference: '', maskedPreview: '', wasHashed: false };

  if (/^nfc_[a-f0-9]{48}$/i.test(trimmed)) {
    return {
      chipReference: trimmed.toLowerCase(),
      maskedPreview: `${trimmed.slice(0, 8)}…${trimmed.slice(-4)}`,
      wasHashed: false,
    };
  }

  const canonical = trimmed.replace(/[\s:-]+/g, '').toUpperCase();
  const digest = crypto.createHash('sha256').update(`lumareel_nfc_v1:${canonical}`).digest('hex').slice(0, 48);
  const masked =
    trimmed.length > 6
      ? `${trimmed.slice(0, 3)}•••${trimmed.slice(-3)}`
      : `•••${trimmed.slice(-2)}`;
  return {
    chipReference: `nfc_${digest}`,
    maskedPreview: masked,
    wasHashed: true,
  };
}

const ALLOWED_CHIP_TYPES = new Set([
  'MIFARE_DESFIRE_EV2',
  'MIFARE_DESFIRE_EV3',
  'NTAG_215',
  'NTAG_216',
  'MIFARE_CLASSIC',
  'NFC_UID',
  'USB_HID_RFID',
]);

const countRows = async (db: any, table: string, column?: string, value?: string) => {
  let query = db.from(table).select('id', { count: 'exact', head: true });
  if (column && value) query = query.eq(column, value);
  const { count, error } = await query;
  if (error) return 0;
  return count || 0;
};

async function safeLogEvent(
  db: any,
  actorId: string,
  actionType: string,
  entityType: string,
  entityId: string,
  details: Record<string, any>
) {
  try {
    await db.from('membership_events').insert({
      actor_id: String(actorId),
      action_type: actionType,
      entity_type: entityType,
      entity_id: String(entityId),
      details,
    });
  } catch (err: any) {
    console.warn('[membership-admin] Audit log skipped:', err?.message || err);
  }
}

async function ensureUserForCard(db: any, email: string, name: string, providedUserId?: string | null) {
  const cleanEmail = email.trim().toLowerCase();
  if (providedUserId && /^[0-9a-f-]{36}$/i.test(providedUserId)) {
    const { data: byId } = await db.from('users').select('id').eq('id', providedUserId).maybeSingle();
    if (byId?.id) return byId.id;
  }
  const { data: existing } = await db.from('users').select('id').ilike('email', cleanEmail).maybeSingle();
  if (existing?.id) return existing.id;
  const newId = crypto.randomUUID();
  const { data: inserted } = await db
    .from('users')
    .upsert(
      {
        id: newId,
        email: cleanEmail,
        name: name || cleanEmail.split('@')[0],
        role: 'customer',
        email_verified: false,
      },
      { onConflict: 'email' }
    )
    .select('id')
    .maybeSingle();
  return inserted?.id || newId;
}

function extractResourcePathParts(req: VercelRequest): string[] {
  const rawQuery = req.query.resource ?? req.query['...resource'];
  let rawPath = '';
  if (Array.isArray(rawQuery)) {
    rawPath = rawQuery.map(String).join('/');
  } else if (typeof rawQuery === 'string' && rawQuery.trim()) {
    rawPath = rawQuery;
  } else if (req.url) {
    try {
      const parsed = new URL(req.url, 'http://localhost');
      const fromParam = parsed.searchParams.get('resource') || parsed.searchParams.get('...resource');
      if (fromParam) {
        rawPath = fromParam;
      } else {
        rawPath = parsed.pathname.replace(/^\/api\/membership\/admin\/?/, '');
      }
    } catch {
      rawPath = String(req.url).split('?')[0].replace(/^\/api\/membership\/admin\/?/, '');
    }
  }
  return rawPath
    .split('/')
    .map((segment) => {
      try {
        return decodeURIComponent(segment).trim();
      } catch {
        return segment.trim();
      }
    })
    .filter(Boolean);
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  applyCors(req, res, 'GET, POST, PATCH, DELETE, OPTIONS');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(204).end();

  const pathParts = extractResourcePathParts(req);
  const resource = pathParts[0] || '';

  const auth = await requireRole(req, ['super_admin']);
  if (!auth.ok) return res.status(auth.status).json({ success: false, error: auth.error });

  const db = serviceDb() || auth.db;

  const body =
    typeof req.body === 'string'
      ? (() => {
          try {
            return JSON.parse(req.body || '{}');
          } catch {
            return {};
          }
        })()
      : req.body || {};

  const mapCard = (row: any, activeCred?: any) => ({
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
    chipUid: activeCred?.chip_reference || row.chip_uid || '',
    chipCredentialId: activeCred?.id || null,
    chipType: activeCred?.chip_type || row.chip_type || '',
    chipEncodedAt: activeCred?.enrolled_at || row.chip_encoded_at || null,
    chipEncodedBy: row.chip_encoded_by || null,
    chipLockStatus: activeCred?.credential_status || row.chip_lock_status || null,
    walletBalance: Number(row.wallet_balance || 0),
    walletCurrency: row.wallet_currency || 'FCFA',
    clubVipLevel: row.club_vip_level || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });

  const mapStockItem = (row: any) => ({
    id: row.id,
    manufacturerSerial: row.manufacturer_serial || '',
    batchReference: row.batch_reference || '',
    chipType: row.chip_type || 'USB_HID_RFID',
    chipReference: row.chip_reference || '',
    stockStatus: row.stock_status || 'received',
    membershipCardId: row.membership_card_id || null,
    carrier: row.carrier || '',
    trackingReference: row.tracking_reference || '',
    receivedAt: row.received_at || row.created_at || null,
    verifiedAt: row.verified_at || null,
    shippedAt: row.shipped_at || null,
    deliveredAt: row.delivered_at || null,
    updatedAt: row.updated_at || null,
  });

  const mapAuditEvent = (row: any) => ({
    id: row.id,
    eventType: row.action_type || row.event_type || 'EVENT',
    entityType: row.entity_type || null,
    cardId: row.entity_id || null,
    actorId: row.actor_id || null,
    payload: row.details || {},
    createdAt: row.created_at,
  });

  try {
    // -------------------------------------------------------------------------
    // 1. VUE D'ENSEMBLE ADMIN BLACK CARD (KPIs réels + Commandes + Cartes + Lecteur)
    // -------------------------------------------------------------------------
    if (pathParts.length === 1 && resource === 'overview') {
      if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);

      const [editionRes, cardsRes, ordersRes, credsRes, redemptionsRes, usersRes, stockRes, eventsRes] = await Promise.all([
        db.from('membership_editions').select('*').eq('status', 'active').order('created_at', { ascending: true }).limit(1).maybeSingle(),
        db.from('membership_cards').select('*').order('created_at', { ascending: false }).limit(500),
        db
          .from('membership_orders')
          .select('id,user_id,order_reference,amount,currency,payment_provider,provider_transaction_id,payment_status,paid_at,created_at,metadata')
          .order('created_at', { ascending: false })
          .limit(500),
        db
          .from('membership_chip_credentials')
          .select('id,card_id,chip_reference,chip_type,application_reference,key_version,credential_status,enrolled_at,revoked_at,created_at')
          .order('created_at', { ascending: false })
          .limit(500),
        db.from('membership_redemptions').select('*').order('created_at', { ascending: false }).limit(20),
        db.from('users').select('id,email,name,username,role,created_at').order('created_at', { ascending: false }).limit(500),
        db
          .from('membership_physical_card_stock')
          .select('id,manufacturer_serial,chip_reference,batch_reference,chip_type,stock_status,membership_card_id,received_at,verified_at,shipped_at,delivered_at,carrier,tracking_reference')
          .order('received_at', { ascending: false })
          .limit(500),
        db
          .from('membership_events')
          .select('id,actor_id,action_type,entity_type,entity_id,details,created_at')
          .order('created_at', { ascending: false })
          .limit(30),
      ]);

      if (cardsRes.error) console.warn('[membership-admin] cards query warning:', cardsRes.error.message);
      if (ordersRes.error) console.warn('[membership-admin] orders query warning:', ordersRes.error.message);
      if (credsRes.error) console.warn('[membership-admin] nfc credentials warning:', credsRes.error.message);
      if (redemptionsRes.error) console.warn('[membership-admin] redemptions warning:', redemptionsRes.error.message);

      const cards = cardsRes.data || [];
      const orders = ordersRes.data || [];
      const credentials = credsRes.data || [];
      const publicUsers = usersRes.data || [];

      const usersById = new Map<string, any>();
      const usersByEmail = new Map<string, any>();
      for (const u of publicUsers) {
        const cleanEmail = String(u.email || '').trim().toLowerCase();
        const entry = {
          id: String(u.id),
          email: cleanEmail,
          name: String(u.name || u.username || cleanEmail.split('@')[0] || 'Membre'),
          role: String(u.role || 'customer'),
          createdAt: u.created_at || null,
        };
        usersById.set(entry.id, entry);
        if (cleanEmail) usersByEmail.set(cleanEmail, entry);
      }

      try {
        const svc = serviceDb();
        if (svc?.auth?.admin?.listUsers) {
          const { data: authList } = await svc.auth.admin.listUsers({ page: 1, perPage: 1000 });
          for (const au of authList?.users || []) {
            const cleanEmail = String(au.email || '').trim().toLowerCase();
            if (!cleanEmail) continue;
            const existing = usersById.get(String(au.id)) || usersByEmail.get(cleanEmail);
            if (!existing) {
              const entry = {
                id: String(au.id),
                email: cleanEmail,
                name: String(au.user_metadata?.name || au.user_metadata?.username || cleanEmail.split('@')[0]),
                role: 'customer',
                createdAt: au.created_at || null,
              };
              usersById.set(entry.id, entry);
              usersByEmail.set(cleanEmail, entry);
            }
          }
        }
      } catch {
        // Non-blocking auth list fallback
      }

      const activeCredByCardId = new Map<string, any>();
      for (const cred of credentials) {
        if (cred.credential_status === 'active' && !activeCredByCardId.has(String(cred.card_id))) {
          activeCredByCardId.set(String(cred.card_id), cred);
        }
      }

      const mappedCards = cards.map((row: any) => mapCard(row, activeCredByCardId.get(String(row.id))));
      const completed = orders.filter((o: any) => o.payment_status === 'completed');
      const pending = orders.filter((o: any) => o.payment_status === 'pending');

      const mappedOrders = orders.map((o: any) => {
        const meta = (o.metadata || {}) as Record<string, any>;
        const userFromDb = o.user_id ? usersById.get(String(o.user_id)) : null;
        const resolvedEmail = String(meta.customerEmail || meta.email || userFromDb?.email || '').trim().toLowerCase();
        const resolvedName = String(meta.customerName || meta.name || meta.cardholderName || userFromDb?.name || '').trim();
        const linkedCard =
          mappedCards.find((c: any) => c.membershipOrderId && String(c.membershipOrderId) === String(o.id)) ||
          (resolvedEmail
            ? mappedCards.find((c: any) => String(c.cardholderEmail || '').trim().toLowerCase() === resolvedEmail)
            : null);

        return {
          id: o.id,
          userId: o.user_id || null,
          orderReference: o.order_reference,
          amount: Number(o.amount || 0),
          currency: o.currency || 'XOF',
          paymentProvider: o.payment_provider || '',
          providerTransactionId: o.provider_transaction_id || '',
          paymentStatus: o.payment_status,
          paidAt: o.paid_at,
          createdAt: o.created_at,
          customerName: resolvedName,
          customerEmail: resolvedEmail,
          customerPhone: meta.customerPhone || meta.phone || '',
          shippingAddress: meta.shippingAddress || null,
          linkedCardId: linkedCard?.id || null,
          linkedCardNumber: linkedCard?.cardNumber || null,
          linkedCardStatus: linkedCard?.cardStatus || null,
          linkedChipUid: linkedCard?.chipUid || '',
        };
      });

      const paidWithoutCard = mappedOrders.filter(
        (o: any) => o.paymentStatus === 'completed' && !o.linkedCardId
      ).length;

      const quota = Number(editionRes.data?.quota || 100);
      const linkedNfcCards = mappedCards.filter((c: any) => Boolean(c.chipUid)).length;
      const registeredUsers = Array.from(usersByEmail.values()).map((u) => {
        const card = mappedCards.find((c: any) => String(c.cardholderEmail || '').trim().toLowerCase() === u.email);
        return {
          ...u,
          hasCard: Boolean(card),
          cardNumber: card?.cardNumber || null,
          cardId: card?.id || null,
        };
      });

      const mappedStock = (stockRes.data || []).map(mapStockItem);
      const mappedEvents = (eventsRes.data || []).map(mapAuditEvent);

      return res.status(200).json({
        success: true,
        activeEdition: editionRes.data
          ? {
              id: editionRes.data.id,
              name: editionRes.data.name,
              editionCode: editionRes.data.edition_code,
              description: editionRes.data.description || '',
              quota,
              allocatedCount: Math.max(Number(editionRes.data.allocated_count || 0), cards.length),
              status: editionRes.data.status,
            }
          : null,
        cards: mappedCards,
        registeredUsers,
        physicalStock: mappedStock,
        recentEvents: mappedEvents,
        nfcCredentials: credentials.map((c: any) => ({
          id: c.id,
          cardId: c.card_id,
          chipReference: c.chip_reference,
          chipType: c.chip_type,
          credentialStatus: c.credential_status,
          enrolledAt: c.enrolled_at,
          revokedAt: c.revoked_at,
          createdAt: c.created_at,
        })),
        recentRedemptions: (redemptionsRes.data || []).map((r: any) => ({
          id: r.id,
          benefitName: r.benefit_name || r.benefit_id || 'Avantage',
          cardNumber: r.card_number || '',
          cardholderName: r.cardholder_name || '',
          redemptionReference: r.redemption_reference || '',
          redeemedAt: r.redeemed_at || r.created_at,
        })),
        recentOrders: mappedOrders,
        stats: {
          allocated: cards.length,
          quota,
          remainingQuota: Math.max(0, quota - cards.length),
          activeCards: cards.filter((x: any) => x.card_status === 'active').length,
          suspendedCards: cards.filter((x: any) => x.card_status === 'suspended').length,
          revokedCards: cards.filter((x: any) => x.card_status === 'revoked').length,
          totalRevenue: completed.reduce((sum: number, x: any) => sum + Number(x.amount || 0), 0),
          completedOrders: completed.length,
          pendingOrders: pending.length,
          paidWithoutCard,
          linkedNfcCards,
          physicalStockCount: mappedStock.length,
        },
      });
    }

    // -------------------------------------------------------------------------
    // 2. LISTE DES CARTES (avec liaison physique active)
    // -------------------------------------------------------------------------
    if (pathParts.length === 1 && resource === 'cards') {
      if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
      const [cardsRes, credsRes] = await Promise.all([
        db.from('membership_cards').select('*').order('created_at', { ascending: false }).limit(500),
        db
          .from('membership_chip_credentials')
          .select('id,card_id,chip_reference,chip_type,credential_status,enrolled_at,revoked_at')
          .eq('credential_status', 'active')
          .limit(500),
      ]);
      if (cardsRes.error) throw cardsRes.error;
      const activeCredByCardId = new Map<string, any>();
      for (const cred of credsRes.data || []) {
        activeCredByCardId.set(String(cred.card_id), cred);
      }
      return res.status(200).json({
        success: true,
        cards: (cardsRes.data || []).map((row: any) => mapCard(row, activeCredByCardId.get(String(row.id)))),
      });
    }

    // -------------------------------------------------------------------------
    // 3. ÉMISSION DIRECTE D'UNE BLACK CARD À UN COMPTE INSCRIT
    //    POST /api/membership/admin/cards/issue-direct
    // -------------------------------------------------------------------------
    if (pathParts.length === 2 && resource === 'cards' && pathParts[1] === 'issue-direct') {
      if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
      const customerEmail = clean(body.customerEmail || body.email, 160).toLowerCase();
      const customerName = clean(body.customerName || body.name || customerEmail.split('@')[0] || 'MEMBRE LUMAREEL', 160).toUpperCase();
      const providedUserId = clean(body.userId, 80) || null;
      const amount = Number(body.amount || 0);

      if (!customerEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)) {
        return res.status(400).json({ success: false, error: 'Adresse e-mail valide requise.' });
      }

      const { data: existingCard } = await db
        .from('membership_cards')
        .select('*')
        .ilike('cardholder_email', customerEmail)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (existingCard) {
        return res.status(200).json({ success: true, alreadyExisted: true, card: mapCard(existingCard) });
      }

      let { data: edition } = await db
        .from('membership_editions')
        .select('*')
        .eq('status', 'active')
        .order('created_at', { ascending: true })
        .limit(1)
        .maybeSingle();

      if (!edition) {
        const { data: createdEd, error: edErr } = await db
          .from('membership_editions')
          .insert({
            id: crypto.randomUUID(),
            name: 'LUMAREEL Black Card',
            edition_code: 'BLACK_2026',
            description: 'LUMAREEL Black Card officielle.',
            quota: 100,
            allocated_count: 0,
            starts_at: new Date().toISOString(),
            status: 'active',
          })
          .select('*')
          .single();
        if (edErr) throw edErr;
        edition = createdEd;
      }

      let { data: plan } = await db
        .from('membership_plans')
        .select('*')
        .eq('edition_id', edition.id)
        .eq('status', 'active')
        .order('created_at', { ascending: true })
        .limit(1)
        .maybeSingle();

      if (!plan) {
        const { data: createdPlan, error: planErr } = await db
          .from('membership_plans')
          .insert({
            id: crypto.randomUUID(),
            edition_id: edition.id,
            name: 'LUMAREEL Black Card 3 Ans',
            description: 'Accès complet 3 ans LUMAREEL Black Card.',
            price: Number.isFinite(amount) && amount > 0 ? amount : 50000,
            currency: 'XOF',
            duration_months: 36,
            physical_card_included: true,
            renewal_enabled: true,
            status: 'active',
          })
          .select('*')
          .single();
        if (planErr) throw planErr;
        plan = createdPlan;
      }

      const resolvedUserId = await ensureUserForCard(db, customerEmail, customerName, providedUserId);
      const { data: latestCard } = await db
        .from('membership_cards')
        .select('card_sequence')
        .eq('edition_id', edition.id)
        .order('card_sequence', { ascending: false })
        .limit(1)
        .maybeSingle();

      const nextSeq = Number(latestCard?.card_sequence || 0) + 1;
      const cardNumber = `LMR-BC-${String(nextSeq).padStart(4, '0')}`;
      const now = new Date();
      const expires = new Date(now);
      expires.setMonth(expires.getMonth() + Number(plan.duration_months || 36));

      const orderRef = `LMR-ADM-${Date.now().toString().slice(-6)}`;
      const { data: createdOrder } = await db
        .from('membership_orders')
        .insert({
          user_id: resolvedUserId,
          plan_id: plan.id,
          edition_id: edition.id,
          order_reference: orderRef,
          amount: Number.isFinite(amount) && amount >= 0 ? amount : Number(plan.price || 0),
          currency: plan.currency || 'XOF',
          payment_provider: 'admin_grant',
          payment_status: 'completed',
          paid_at: now.toISOString(),
          metadata: {
            customerName,
            customerEmail,
            issuedByAdmin: auth.user.email,
          },
        })
        .select('id')
        .maybeSingle();

      const { data: createdCard, error: insertErr } = await db
        .from('membership_cards')
        .insert({
          user_id: resolvedUserId,
          plan_id: plan.id,
          edition_id: edition.id,
          membership_order_id: createdOrder?.id || null,
          card_number: cardNumber,
          card_sequence: nextSeq,
          cardholder_name: customerName,
          cardholder_email: customerEmail,
          card_status: 'active',
          issued_at: now.toISOString(),
          valid_from: now.toISOString(),
          expires_at: expires.toISOString(),
          physical_card_status: 'in_production',
        })
        .select('*')
        .single();

      if (insertErr || !createdCard) throw insertErr || new Error('Création de carte impossible.');

      await db
        .from('membership_editions')
        .update({ allocated_count: Math.min(Number(edition.quota || 100), nextSeq), updated_at: now.toISOString() })
        .eq('id', edition.id);

      await safeLogEvent(db, auth.user.id, 'CARD_ISSUED_DIRECTLY', 'membership_cards', createdCard.id, {
        cardNumber,
        customerEmail,
        orderReference: orderRef,
      });

      return res.status(201).json({ success: true, card: mapCard(createdCard) });
    }

    // -------------------------------------------------------------------------
    // 3b. ATTRIBUER / ÉMETTRE UNE BLACK CARD À UNE COMMANDE MEMBRE
    //     POST /api/membership/admin/orders/:orderId/issue-card
    // -------------------------------------------------------------------------
    if (pathParts.length === 3 && resource === 'orders' && pathParts[2] === 'issue-card') {
      if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
      const orderId = clean(pathParts[1], 80);
      const confirmPayment = Boolean(body.confirmPayment || body.forceConfirmPaid);

      const { data: orderRow, error: orderErr } = await db
        .from('membership_orders')
        .select('*')
        .eq('id', orderId)
        .maybeSingle();

      if (orderErr || !orderRow) {
        return res.status(404).json({ success: false, error: 'Commande d’adhésion introuvable.' });
      }

      if (orderRow.payment_status !== 'completed' && !confirmPayment) {
        return res.status(400).json({
          success: false,
          error: 'Cette commande est encore en attente de paiement. Vérifiez le paiement JèkoPay ou confirmez manuellement l’encaissement avant d’émettre la carte.',
        });
      }

      const meta = (orderRow.metadata || {}) as Record<string, any>;
      const customerEmail = clean(body.customerEmail || meta.customerEmail, 160).toLowerCase();
      const customerName = clean(body.customerName || meta.customerName || 'MEMBRE LUMAREEL', 160).toUpperCase();

      if (!customerEmail) {
        return res.status(400).json({ success: false, error: 'Adresse e-mail du membre manquante sur cette commande.' });
      }

      const { data: existingCard } = await db
        .from('membership_cards')
        .select('*')
        .or(`membership_order_id.eq.${orderRow.id},cardholder_email.ilike.${customerEmail}`)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (existingCard) {
        if (orderRow.payment_status !== 'completed') {
          await db
            .from('membership_orders')
            .update({ payment_status: 'completed', paid_at: new Date().toISOString() })
            .eq('id', orderRow.id);
        }
        return res.status(200).json({
          success: true,
          alreadyIssued: true,
          card: mapCard(existingCard),
        });
      }

      let { data: edition } = await db
        .from('membership_editions')
        .select('*')
        .eq('status', 'active')
        .order('created_at', { ascending: true })
        .limit(1)
        .maybeSingle();

      if (!edition) {
        const { data: createdEd, error: edErr } = await db
          .from('membership_editions')
          .insert({
            id: crypto.randomUUID(),
            name: 'LUMAREEL Black Card',
            edition_code: 'BLACK_2026',
            description: 'LUMAREEL Black Card officielle.',
            quota: 100,
            allocated_count: 0,
            starts_at: new Date().toISOString(),
            status: 'active',
          })
          .select('*')
          .single();
        if (edErr) throw edErr;
        edition = createdEd;
      }

      let { data: plan } = await db
        .from('membership_plans')
        .select('*')
        .eq('edition_id', edition.id)
        .eq('status', 'active')
        .order('created_at', { ascending: true })
        .limit(1)
        .maybeSingle();

      if (!plan) {
        const { data: createdPlan, error: planErr } = await db
          .from('membership_plans')
          .insert({
            id: crypto.randomUUID(),
            edition_id: edition.id,
            name: 'LUMAREEL Black Card 3 Ans',
            description: 'Accès complet 3 ans LUMAREEL Black Card.',
            price: Number(orderRow.amount || 50000),
            currency: orderRow.currency || 'XOF',
            duration_months: 36,
            physical_card_included: true,
            renewal_enabled: true,
            status: 'active',
          })
          .select('*')
          .single();
        if (planErr) throw planErr;
        plan = createdPlan;
      }

      const resolvedUserId = await ensureUserForCard(db, customerEmail, customerName, orderRow.user_id);

      const { data: latestCard } = await db
        .from('membership_cards')
        .select('card_sequence')
        .eq('edition_id', edition.id)
        .order('card_sequence', { ascending: false })
        .limit(1)
        .maybeSingle();

      const nextSeq = Number(latestCard?.card_sequence || 0) + 1;
      const cardNumber = `LMR-BC-${String(nextSeq).padStart(4, '0')}`;
      const now = new Date();
      const expires = new Date(now);
      expires.setMonth(expires.getMonth() + Number(plan.duration_months || 36));

      if (orderRow.payment_status !== 'completed') {
        await db
          .from('membership_orders')
          .update({
            payment_status: 'completed',
            paid_at: now.toISOString(),
            user_id: resolvedUserId,
          })
          .eq('id', orderRow.id);
      }

      const { data: createdCard, error: insertErr } = await db
        .from('membership_cards')
        .insert({
          user_id: resolvedUserId,
          plan_id: plan.id,
          edition_id: edition.id,
          membership_order_id: orderRow.id,
          card_number: cardNumber,
          card_sequence: nextSeq,
          cardholder_name: customerName,
          cardholder_email: customerEmail,
          card_status: 'active',
          issued_at: now.toISOString(),
          valid_from: now.toISOString(),
          expires_at: expires.toISOString(),
          physical_card_status: 'in_production',
        })
        .select('*')
        .single();

      if (insertErr || !createdCard) {
        throw insertErr || new Error('Impossible de créer la Black Card.');
      }

      await db
        .from('membership_editions')
        .update({
          allocated_count: Math.min(Number(edition.quota || 100), nextSeq),
          updated_at: now.toISOString(),
        })
        .eq('id', edition.id);

      await safeLogEvent(db, auth.user.id, 'CARD_ISSUED_BY_ADMIN', 'membership_cards', createdCard.id, {
        orderId: orderRow.id,
        orderReference: orderRow.order_reference,
        cardNumber,
        confirmedManually: confirmPayment,
      });

      try {
        await sendResendEmail({
          to: customerEmail,
          subject: `Ta LUMAREEL Black Card (${cardNumber}) est activée`,
          text: `Bonjour ${customerName}, ta LUMAREEL Black Card ${cardNumber} est désormais active dans ton espace LUMAREEL.\n\nLUMAREEL CO.`,
          html: `<div style="font-family:Arial,sans-serif;color:#111;padding:24px"><h2>LUMAREEL CO.</h2><p>Bonjour ${escapeHtml(customerName)},</p><p>Ta carte <strong>${escapeHtml(cardNumber)}</strong> est désormais active dans ton compte LUMAREEL.</p><p>LUMAREEL CO.</p></div>`,
          type: 'membership_card_activation',
          db,
        });
      } catch {
        // Non-blocking email notification
      }

      return res.status(201).json({ success: true, card: mapCard(createdCard) });
    }

    // -------------------------------------------------------------------------
    // 4. ACTIONS SUR UNE CARTE (statut, livraison physique, rotation QR)
    // -------------------------------------------------------------------------
    if (pathParts.length === 3 && resource === 'cards') {
      const cardId = clean(pathParts[1], 80);
      const action = pathParts[2];
      if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);

      if (action === 'status') {
        const status = String(body.status || '');
        if (!['active', 'suspended', 'revoked'].includes(status)) {
          return res.status(400).json({ success: false, error: 'Statut de carte invalide.' });
        }
        const patch: any = { card_status: status, updated_at: new Date().toISOString() };
        if (status === 'revoked') {
          patch.revoked_at = new Date().toISOString();
          patch.revocation_reason = clean(body.reason || 'Décision administrative', 500);
        }
        const { data, error } = await db.from('membership_cards').update(patch).eq('id', cardId).select('*').single();
        if (error) throw error;
        await safeLogEvent(db, auth.user.id, 'CARD_STATUS_UPDATED', 'membership_cards', cardId, {
          status,
          reason: clean(body.reason, 500),
        });
        return res.status(200).json({ success: true, card: mapCard(data) });
      }

      if (action === 'physical-status') {
        const physicalStatus = String(body.physicalStatus || '');
        if (!['in_production', 'ready', 'shipped', 'delivered'].includes(physicalStatus)) {
          return res.status(400).json({ success: false, error: 'Statut de livraison invalide.' });
        }
        const tracking = clean(body.trackingNumber, 160);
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
        await safeLogEvent(db, auth.user.id, 'PHYSICAL_CARD_STATUS_UPDATED', 'membership_cards', cardId, {
          physicalStatus,
          trackingNumber: tracking || null,
        });
        const orderResult = data.membership_order_id
          ? await db.from('membership_orders').select('metadata').eq('id', data.membership_order_id).maybeSingle()
          : { data: null };
        const memberEmail = String(data.cardholder_email || '').trim();
        if (memberEmail) {
          const address = orderResult.data?.metadata?.shippingAddress || {};
          const formattedAddress = [address.street, address.city, address.country].filter(Boolean).join(', ');
          const emailTypeMap: Record<string, 'BLACKCARD_PREPARING' | 'BLACKCARD_READY' | 'BLACKCARD_SHIPPED' | 'BLACKCARD_DELIVERED'> = {
            in_production: 'BLACKCARD_PREPARING',
            ready: 'BLACKCARD_READY',
            shipped: 'BLACKCARD_SHIPPED',
            delivered: 'BLACKCARD_DELIVERED',
          };
          try {
            await sendBlackCardLifecycleEmail({
              type: emailTypeMap[physicalStatus],
              to: memberEmail,
              memberName: String(data.cardholder_name || 'Membre'),
              cardNumber: String(data.card_number || ''),
              trackingNumber: tracking || undefined,
              shippingAddress: formattedAddress || undefined,
              idempotencyKey: `bc_phys_${cardId}_${physicalStatus}_${tracking || 'none'}`,
              db,
            });
          } catch {
            // Non-blocking email
          }
        }
        return res.status(200).json({ success: true, card: mapCard(data) });
      }

      if (action === 'rotate-token') {
        const { data: card, error: cardErr } = await db.from('membership_cards').select('*').eq('id', cardId).maybeSingle();
        if (cardErr || !card) {
          return res.status(404).json({ success: false, error: 'Carte introuvable.' });
        }
        const nowIso = new Date().toISOString();
        await db
          .from('membership_qr_tokens')
          .update({ revoked_at: nowIso })
          .eq('card_id', cardId)
          .is('revoked_at', null);

        const { data: latestToken } = await db
          .from('membership_qr_tokens')
          .select('token_version')
          .eq('card_id', cardId)
          .order('token_version', { ascending: false })
          .limit(1)
          .maybeSingle();

        const nextVersion = Number(latestToken?.token_version || 0) + 1;
        const rawToken = `LMRQR_${card.card_number}_${crypto.randomBytes(16).toString('hex')}`;
        const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

        const { error: tokenErr } = await db.from('membership_qr_tokens').insert({
          card_id: cardId,
          token_hash: tokenHash,
          token_version: nextVersion,
        });
        if (tokenErr) throw tokenErr;

        await safeLogEvent(db, auth.user.id, 'QR_TOKEN_ROTATED', 'membership_cards', cardId, {
          tokenVersion: nextVersion,
        });

        return res.status(200).json({
          success: true,
          card: mapCard(card),
          tokenVersion: nextVersion,
        });
      }
    }

    // -------------------------------------------------------------------------
    // 5. LECTEUR USB HID — IDENTIFICATION, LIAISON & RÉVOCATION
    //    - POST /api/membership/admin/nfc/lookup
    //    - POST /api/membership/admin/nfc/associate
    //    - POST /api/membership/admin/nfc/revoke
    // -------------------------------------------------------------------------
    if (resource === 'nfc' && pathParts.length === 2) {
      if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
      const nfcAction = pathParts[1];

      if (nfcAction === 'lookup') {
        const rawCode = clean(body.rawUid || body.rawCode || body.chipUid || body.chipReference, 200);
        if (!rawCode) {
          return res.status(400).json({ success: false, error: 'Identifiant ou lecture de carte requis.' });
        }
        const { chipReference, maskedPreview } = normalizeChipReference(rawCode);

        const { data: credRows, error: credErr } = await db
          .from('membership_chip_credentials')
          .select('*')
          .or(`chip_reference.eq.${chipReference},chip_reference.eq.${rawCode}`)
          .order('created_at', { ascending: false })
          .limit(5);

        if (credErr) throw credErr;
        const activeCred =
          (credRows || []).find((c: any) => c.credential_status === 'active') ||
          (credRows || [])[0] ||
          null;

        if (activeCred) {
          const { data: cardRow } = await db
            .from('membership_cards')
            .select('*')
            .eq('id', activeCred.card_id)
            .maybeSingle();

          return res.status(200).json({
            success: true,
            found: true,
            matchType: 'nfc_chip',
            chipReference: activeCred.chip_reference,
            maskedPreview,
            credential: {
              id: activeCred.id,
              cardId: activeCred.card_id,
              chipReference: activeCred.chip_reference,
              chipType: activeCred.chip_type,
              status: activeCred.credential_status,
              credentialStatus: activeCred.credential_status,
              enrolledAt: activeCred.enrolled_at,
              revokedAt: activeCred.revoked_at,
            },
            card: cardRow ? mapCard(cardRow, activeCred) : null,
          });
        }

        const { data: cardByNumber } = await db
          .from('membership_cards')
          .select('*')
          .ilike('card_number', rawCode)
          .maybeSingle();

        if (cardByNumber) {
          return res.status(200).json({
            success: true,
            found: true,
            matchType: 'card_number',
            chipReference,
            maskedPreview,
            credential: null,
            card: mapCard(cardByNumber),
          });
        }

        return res.status(200).json({
          success: true,
          found: false,
          chipReference,
          maskedPreview,
          credential: null,
          card: null,
        });
      }

      if (nfcAction === 'associate') {
        const cardId = clean(body.cardId, 80);
        const rawCode = clean(body.rawUid || body.rawCode || body.chipUid || body.chipReference, 200);
        const requestedChipType = clean(body.chipType || 'USB_HID_RFID', 40).toUpperCase();
        const readerSource = clean(body.readerSource || 'usb_hid', 40);

        if (!cardId || !rawCode) {
          return res.status(400).json({
            success: false,
            error: 'Sélectionne un membre et scanne (ou saisis) une carte physique.',
          });
        }

        const { chipReference, maskedPreview } = normalizeChipReference(rawCode);
        if (!validRef(chipReference)) {
          return res.status(400).json({ success: false, error: 'Identifiant de carte physique invalide.' });
        }

        const { data: cardRow, error: cardErr } = await db
          .from('membership_cards')
          .select('*')
          .eq('id', cardId)
          .maybeSingle();

        if (cardErr || !cardRow) {
          return res.status(404).json({ success: false, error: 'Carte membre introuvable.' });
        }
        if (cardRow.card_status !== 'active') {
          return res.status(400).json({
            success: false,
            error: 'Impossible de lier une puce physique à une carte membre suspendue ou révoquée.',
          });
        }

        const { data: existingChip } = await db
          .from('membership_chip_credentials')
          .select('id,card_id,credential_status')
          .eq('chip_reference', chipReference)
          .maybeSingle();

        if (existingChip) {
          if (String(existingChip.card_id) === cardId && existingChip.credential_status === 'active') {
            return res.status(200).json({
              success: true,
              alreadyLinked: true,
              chipReference,
              card: mapCard(cardRow, existingChip),
            });
          }
          return res.status(409).json({
            success: false,
            error: 'Cette carte physique est déjà enregistrée dans le registre (liée à un compte ou précédemment révoquée).',
          });
        }

        const { data: existingActiveForCard } = await db
          .from('membership_chip_credentials')
          .select('id')
          .eq('card_id', cardId)
          .eq('credential_status', 'active')
          .maybeSingle();

        if (existingActiveForCard) {
          if (!body.replaceExisting) {
            return res.status(409).json({
              success: false,
              error: 'Ce membre possède déjà une carte physique active. Révoque d’abord l’ancienne puce ou active le remplacement.',
            });
          }
          await db
            .from('membership_chip_credentials')
            .update({
              credential_status: 'rotated',
              revoked_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            })
            .eq('id', existingActiveForCard.id);
        }

        const safeChipType = ALLOWED_CHIP_TYPES.has(requestedChipType) ? requestedChipType : 'USB_HID_RFID';
        const nowIso = new Date().toISOString();

        let insertRes = await db
          .from('membership_chip_credentials')
          .insert({
            card_id: cardId,
            chip_reference: chipReference,
            chip_type: safeChipType,
            credential_status: 'active',
            enrolled_at: nowIso,
          })
          .select('*')
          .single();

        if (insertRes.error && insertRes.error.code === '23514' && safeChipType !== 'MIFARE_DESFIRE_EV3') {
          insertRes = await db
            .from('membership_chip_credentials')
            .insert({
              card_id: cardId,
              chip_reference: chipReference,
              chip_type: 'MIFARE_DESFIRE_EV3',
              credential_status: 'active',
              enrolled_at: nowIso,
            })
            .select('*')
            .single();
        }

        if (insertRes.error || !insertRes.data) {
          throw insertRes.error || new Error('Enregistrement de la puce impossible.');
        }

        await safeLogEvent(db, auth.user.id, 'NFC_ASSOCIATED', 'membership_chip_credential', insertRes.data.id, {
          cardId,
          cardNumber: cardRow.card_number,
          chipType: safeChipType,
          readerSource,
          maskedPreview,
        });

        return res.status(201).json({
          success: true,
          credential: {
            id: insertRes.data.id,
            cardId: insertRes.data.card_id,
            chipReference: insertRes.data.chip_reference,
            chipType: insertRes.data.chip_type,
            credentialStatus: insertRes.data.credential_status,
            enrolledAt: insertRes.data.enrolled_at,
          },
          card: mapCard(cardRow, insertRes.data),
        });
      }

      if (nfcAction === 'revoke') {
        const credentialId = clean(body.credentialId, 80);
        const cardId = clean(body.cardId, 80);
        const reason = clean(body.reason || 'Dissociation / perte de carte physique', 500);

        if (!credentialId && !cardId) {
          return res.status(400).json({ success: false, error: 'Identifiant de puce ou de carte requis.' });
        }

        const nowIso = new Date().toISOString();
        let query = db
          .from('membership_chip_credentials')
          .update({ credential_status: 'revoked', revoked_at: nowIso, updated_at: nowIso })
          .eq('credential_status', 'active');

        if (credentialId) query = query.eq('id', credentialId);
        else query = query.eq('card_id', cardId);

        const { data: revokedRows, error: revErr } = await query.select('*');
        if (revErr) throw revErr;

        if (!revokedRows || revokedRows.length === 0) {
          return res.status(404).json({ success: false, error: 'Aucune puce active trouvée à révoquer.' });
        }

        for (const row of revokedRows) {
          await safeLogEvent(db, auth.user.id, 'NFC_REVOKED', 'membership_chip_credential', row.id, {
            cardId: row.card_id,
            reason,
          });
        }

        return res.status(200).json({ success: true, revokedCount: revokedRows.length });
      }
    }

    // -------------------------------------------------------------------------
    // 6. STOCK & STATS CARTES PHYSIQUES
    // -------------------------------------------------------------------------
    if (resource === 'physical-cards') {
      if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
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
      const [orderRows, physicalCards] = await Promise.all([
        db
          .from('membership_orders')
          .select('id,order_reference,amount,currency,payment_status,paid_at,created_at')
          .order('created_at', { ascending: false })
          .limit(100),
        db
          .from('membership_cards')
          .select('id,card_number,cardholder_name,card_status,physical_card_status,physical_card_tracking_number,issued_at,expires_at')
          .order('issued_at', { ascending: false })
          .limit(100),
      ]);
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
        events: (events.data || []).map(mapAuditEvent),
        orderRows: orderRows.data || [],
        physicalCards: physicalCards.data || [],
        physicalOrderRows: [],
      });
    }

    if (resource === 'physical-card-stock') {
      if (!['GET', 'POST', 'PATCH'].includes(req.method || '')) {
        return methodNotAllowed(res, ['GET', 'POST', 'PATCH']);
      }
      if (req.method === 'GET') {
        const { data, error } = await db
          .from('membership_physical_card_stock')
          .select(
            'id,manufacturer_serial,chip_reference,batch_reference,chip_type,stock_status,membership_card_id,received_at,verified_at,shipped_at,delivered_at,carrier,tracking_reference'
          )
          .order('received_at', { ascending: false })
          .limit(1000);
        if (error) throw error;
        return res.status(200).json({ success: true, stock: (data || []).map(mapStockItem) });
      }
      if (req.method === 'PATCH') {
        const stockId = clean(body.stockId || body.id, 80);
        const status = clean(body.status || body.stockStatus, 30);
        if (!stockId || !['received', 'verified', 'ready', 'shipped', 'delivered', 'blocked', 'returned'].includes(status)) {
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
        const { data, error } = await db
          .from('membership_physical_card_stock')
          .update(patch)
          .eq('id', stockId)
          .select('id,manufacturer_serial,chip_reference,batch_reference,chip_type,stock_status,membership_card_id,carrier,tracking_reference,received_at,shipped_at,delivered_at')
          .single();
        if (error) throw error;
        await safeLogEvent(db, auth.user.id, 'PHYSICAL_CARD_STATUS_UPDATED', 'membership_physical_card_stock', stockId, {
          status,
          carrier: patch.carrier || null,
          tracking_reference: patch.tracking_reference || null,
        });
        // Synchroniser le statut de livraison sur la carte membre liée + notification e-mail
        if (data?.membership_card_id && ['ready', 'shipped', 'delivered'].includes(status)) {
          const { data: linkedCard } = await db
            .from('membership_cards')
            .update({
              physical_card_status: status === 'ready' ? 'in_production' : status,
              ...(patch.tracking_reference ? { physical_card_tracking_number: patch.tracking_reference } : {}),
              updated_at: new Date().toISOString(),
            })
            .eq('id', data.membership_card_id)
            .select('*')
            .maybeSingle();

          if (linkedCard?.cardholder_email) {
            const emailType =
              status === 'ready'
                ? 'BLACKCARD_READY'
                : status === 'shipped'
                ? 'BLACKCARD_SHIPPED'
                : 'BLACKCARD_DELIVERED';
            void sendBlackCardLifecycleEmail({
              type: emailType,
              to: linkedCard.cardholder_email,
              memberName: linkedCard.cardholder_name || 'Membre',
              cardNumber: linkedCard.card_number,
              carrier: data.carrier || undefined,
              trackingNumber: data.tracking_reference || undefined,
              idempotencyKey: `bc_stock_${stockId}_${status}`,
              db,
            }).catch(() => undefined);
          }
        }
        return res.status(200).json({ success: true, stock: mapStockItem(data) });
      }
      if (body.action === 'associate') {
        const stockId = clean(body.stockId, 80);
        const membershipCardId = clean(body.membershipCardId, 80);
        if (!stockId || !membershipCardId) {
          return res.status(400).json({ success: false, error: 'Carte en stock et membre requis.' });
        }
        const { data: stockRow, error: stockErr } = await db
          .from('membership_physical_card_stock')
          .select('*')
          .eq('id', stockId)
          .maybeSingle();
        if (stockErr || !stockRow) {
          return res.status(404).json({ success: false, error: 'Carte physique introuvable dans le stock.' });
        }
        const { data: cardRow, error: cardErr } = await db
          .from('membership_cards')
          .select('*')
          .eq('id', membershipCardId)
          .maybeSingle();
        if (cardErr || !cardRow) {
          return res.status(404).json({ success: false, error: 'Carte membre introuvable.' });
        }

        const nowIso = new Date().toISOString();
        const { data: updatedStock, error: updErr } = await db
          .from('membership_physical_card_stock')
          .update({
            membership_card_id: membershipCardId,
            stock_status: 'ready',
            verified_at: stockRow.verified_at || nowIso,
            verified_by: stockRow.verified_by || auth.user.id,
            updated_at: nowIso,
          })
          .eq('id', stockId)
          .select('*')
          .single();
        if (updErr) throw updErr;

        if (stockRow.chip_reference) {
          const { data: existingChip } = await db
            .from('membership_chip_credentials')
            .select('id')
            .eq('chip_reference', stockRow.chip_reference)
            .maybeSingle();
          if (!existingChip) {
            const chipInsert = await db.from('membership_chip_credentials').insert({
              card_id: membershipCardId,
              chip_reference: stockRow.chip_reference,
              chip_type: ALLOWED_CHIP_TYPES.has(String(stockRow.chip_type || '').toUpperCase())
                ? String(stockRow.chip_type).toUpperCase()
                : 'USB_HID_RFID',
              credential_status: 'active',
              enrolled_at: nowIso,
            });
            if (chipInsert.error && chipInsert.error.code === '23514') {
              await db.from('membership_chip_credentials').insert({
                card_id: membershipCardId,
                chip_reference: stockRow.chip_reference,
                chip_type: 'MIFARE_DESFIRE_EV3',
                credential_status: 'active',
                enrolled_at: nowIso,
              });
            }
          }
        }

        await safeLogEvent(db, auth.user.id, 'STOCK_CARD_ASSOCIATED', 'membership_physical_card_stock', stockId, {
          membershipCardId,
          cardNumber: cardRow.card_number,
          manufacturerSerial: stockRow.manufacturer_serial,
        });

        return res.status(200).json({ success: true, stock: mapStockItem(updatedStock) });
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
        const rawChip = clean(item.chipReference || item.chip_reference || item.rawUid, 160);
        const chip = rawChip ? normalizeChipReference(rawChip).chipReference : '';
        const batch = clean(item.batchReference || item.batch_reference, 120) || null;
        const type = clean(item.chipType || item.chip_type, 40) || 'USB_HID_RFID';
        if (!serial) {
          return res.status(400).json({
            success: false,
            error: `Ligne ${i + 1}: numéro de série fabricant obligatoire.`,
          });
        }
        if (chip && !validRef(chip)) {
          return res.status(400).json({
            success: false,
            error: `Ligne ${i + 1}: identifiant de carte physique invalide.`,
          });
        }
        if (seenSerial.has(serial) || (chip && seenChip.has(chip))) {
          return res.status(400).json({
            success: false,
            error: `Doublon détecté dans le lot (ligne ${i + 1}).`,
          });
        }
        seenSerial.add(serial);
        if (chip) seenChip.add(chip);
        rows.push({
          manufacturer_serial: serial,
          chip_reference: chip || null,
          batch_reference: batch,
          chip_type: ALLOWED_CHIP_TYPES.has(type.toUpperCase()) ? type.toUpperCase() : 'MIFARE_DESFIRE_EV3',
          received_by: auth.user.id,
        });
      }
      let { data, error } = await db
        .from('membership_physical_card_stock')
        .insert(rows)
        .select('id,manufacturer_serial,chip_reference,batch_reference,chip_type,stock_status,membership_card_id,received_at');
      if (error && error.code === '23514') {
        const fallbackRows = rows.map((r) => ({ ...r, chip_type: 'MIFARE_DESFIRE_EV3' }));
        ({ data, error } = await db
          .from('membership_physical_card_stock')
          .insert(fallbackRows)
          .select('id,manufacturer_serial,chip_reference,batch_reference,chip_type,stock_status,membership_card_id,received_at'));
      }
      if (error) {
        const duplicate = error.code === '23505';
        return res.status(duplicate ? 409 : 500).json({
          success: false,
          error: duplicate
            ? 'Une carte ou référence physique existe déjà dans le stock. Import annulé.'
            : 'Enregistrement du stock impossible.',
        });
      }
      return res.status(201).json({ success: true, inserted: data?.length || 0, stock: (data || []).map(mapStockItem) });
    }

    return res.status(404).json({ success: false, error: 'Ressource admin introuvable.' });
  } catch (error: any) {
    console.error('[membership-admin]', error?.message || error);
    return res.status(500).json({ success: false, error: 'Impossible de charger ou modifier les données Black Card.' });
  }
}

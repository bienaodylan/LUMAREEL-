import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { SupabaseClient } from '@supabase/supabase-js';
import crypto from 'crypto';
import {
  applyCors,
  getAuthenticatedUser,
  isSupabasePublicConfigured,
  isSupabaseServiceConfigured,
  requireRole,
  serviceDb,
} from './_lib/supabase.js';
import {
  getResendFromAddress,
  isResendConfigured,
  sendBlackCardLifecycleEmail,
  sendResendEmail,
  sendTicketConfirmationEmail,
  sendTicketDeliveryEmail,
  sendTicketTransferEmail,
  sendTicketTransferSenderNoticeEmail,
  isDeliverableEmailAddress,
} from './_lib/emailService.js';
import { validateDeliveryLocation } from './_lib/locations.js';

const VALID_CHANNELS = new Set([
  'wave',
  'orange_money',
  'mtn_momo',
  'moov_money',
  'djamo',
  'card',
]);

const JEKOPAY_METHOD_MAP: Record<string, string> = {
  wave: 'wave',
  orange_money: 'orange',
  mtn_momo: 'mtn',
  moov_money: 'moov',
  djamo: 'djamo',
  card: 'card',
};

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PAYMENT_REF_REGEX = /^(JEKO|PMT)-[A-Z0-9_-]{4,64}$/i;
let cachedJekoStoreId: string | null = null;

function normalizeIvoryCoastPhone(value: unknown): string | null {
  const digits = String(value ?? '').replace(/\D/g, '');
  const local = digits.startsWith('225') ? digits.slice(3) : digits;
  if (!/^0[157]\d{8}$/.test(local)) return null;
  return `+225${local}`;
}

function resolvePublicBaseUrl(req: VercelRequest): string {
  const explicit = (
    process.env.APP_PUBLIC_URL ||
    process.env.APP_URL ||
    process.env.PUBLIC_URL ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');
  if (explicit) return explicit;
  const proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  return host ? `${proto}://${host}` : 'https://lumareel-theta.vercel.app';
}

function parseJsonBody(req: VercelRequest): { raw: string; parsed: any } {
  if (Buffer.isBuffer(req.body)) {
    const raw = req.body.toString('utf8');
    try {
      return { raw, parsed: raw ? JSON.parse(raw) : {} };
    } catch {
      return { raw, parsed: {} };
    }
  }
  if (typeof req.body === 'string') {
    const raw = req.body;
    try {
      return { raw, parsed: raw ? JSON.parse(raw) : {} };
    } catch {
      return { raw, parsed: {} };
    }
  }
  const parsed = req.body || {};
  return { raw: JSON.stringify(parsed), parsed };
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function verifyJekoPaySignature(rawBody: string, signatureHeader: string, _envName: string): boolean {
  const webhookSecret = (process.env.JEKOPAY_WEBHOOK_SECRET || '').trim();
  if (!webhookSecret) {
    // Refuser systématiquement tout webhook si le secret n'est pas configuré
    return false;
  }
  if (!signatureHeader || !rawBody) return false;
  const cleaned = signatureHeader.replace(/^sha256=/i, '').trim().toLowerCase();
  const expected = crypto
    .createHmac('sha256', webhookSecret)
    .update(rawBody, 'utf8')
    .digest('hex')
    .toLowerCase();
  return safeEqual(cleaned, expected);
}

function normalizeJekoPayStatus(raw: unknown): 'SUCCESS' | 'FAILED' | 'CANCELLED' | 'PENDING' {
  const val = String(raw ?? '').trim().toUpperCase();
  if (['SUCCESS', 'SUCCEEDED', 'COMPLETED', 'PAID', 'OK', '200', '00', 'TRANSACTION_COMPLETED'].includes(val)) {
    return 'SUCCESS';
  }
  if (['FAILED', 'ERROR', 'DECLINED', 'REJECTED', 'EXPIRED'].includes(val)) return 'FAILED';
  if (['CANCELLED', 'CANCELED', 'ABORTED'].includes(val)) return 'CANCELLED';
  return 'PENDING';
}

async function resolveJekoStoreId(
  apiBase: string,
  apiKeyId: string,
  apiKeySecret: string
): Promise<string> {
  const explicitStore = (process.env.JEKOPAY_STORE_ID || '').trim();
  if (explicitStore) return explicitStore;
  if (cachedJekoStoreId) return cachedJekoStoreId;

  const res = await fetch(`${apiBase}/partner_api/stores`, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      'X-API-KEY-ID': apiKeyId,
      'X-API-KEY': apiKeySecret,
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.message || data?.error || `Impossible de récupérer le storeId JekoPay (${res.status}).`);
  }
  const stores = Array.isArray(data)
    ? data
    : Array.isArray(data?.data)
      ? data.data
      : Array.isArray(data?.stores)
        ? data.stores
        : [];
  const firstId = stores[0]?.id || stores[0]?.storeId || data?.id || data?.storeId;
  if (!firstId || typeof firstId !== 'string') {
    throw new Error('Aucun storeId JekoPay trouvé. Définissez JEKOPAY_STORE_ID côté serveur.');
  }
  cachedJekoStoreId = firstId;
  return firstId;
}

function mapCardRowToFrontend(row: any) {
  const normalizedStatus = row.card_status || 'active';
  const normalizedPhysical = row.physical_card_status || 'in_production';
  return {
    id: row.id,
    userId: row.user_id,
    editionId: row.edition_id,
    planId: row.plan_id,
    membershipOrderId: row.membership_order_id || undefined,
    cardNumber: row.card_number,
    cardSequence: Number(row.card_sequence || 1),
    sequenceNumber: Number(row.card_sequence || 1),
    cardholderName: row.cardholder_name,
    cardholderEmail: row.cardholder_email,
    cardholderPhone: row.cardholder_phone || '',
    tier: 'LUMAREEL Black Card',
    cardStatus: normalizedStatus,
    status: normalizedStatus,
    issuedAt: row.issued_at || row.created_at,
    validFrom: row.valid_from || row.issued_at || row.created_at,
    expiresAt: row.expires_at,
    physicalCardStatus: normalizedPhysical,
    physicalStatus: normalizedPhysical,
    physicalCardTrackingNumber: row.physical_card_tracking_number || '',
    walletBalance: 0,
    currency: 'FCFA',
  };
}

function buildPreviewCard(payload: any) {
  const now = new Date();
  const expires = new Date(now);
  expires.setFullYear(expires.getFullYear() + 3);

  const seq = Math.floor(15 + Math.random() * 80);
  const cardNumber = `LMR-BC-${String(seq).padStart(4, '0')}`;
  const cardholderName = String(payload?.customerName || payload?.fullName || 'MEMBRE LUMAREEL')
    .trim()
    .toUpperCase();
  const cardholderEmail = String(payload?.customerEmail || payload?.email || '')
    .trim()
    .toLowerCase();
  const cardholderPhone = String(payload?.customerPhone || payload?.phone || '').trim();

  return {
    id: `card_${crypto.randomBytes(6).toString('hex')}`,
    userId: payload?.userId || `usr_${crypto.randomBytes(6).toString('hex')}`,
    editionId: 'ed_founders_2026',
    planId: payload?.planId || 'plan_founders_annual',
    cardNumber,
    cardSequence: seq,
    sequenceNumber: seq,
    cardholderName,
    cardholderEmail,
    cardholderPhone,
    tier: 'LUMAREEL Black Card',
    cardStatus: 'active',
    status: 'active',
    issuedAt: now.toISOString(),
    validFrom: now.toISOString(),
    expiresAt: expires.toISOString(),
    physicalCardStatus: 'in_production',
    physicalStatus: 'preparing',
    walletBalance: 0,
    currency: 'FCFA',
  };
}

/**
 * S'assure qu'un profil public.users existe dans Supabase pour l'e-mail membre
 * et retourne son UUID pour respecter la contrainte de clé étrangère membership_cards.user_id.
 */
async function ensureSupabaseUserId(
  db: SupabaseClient,
  email: string,
  name: string,
  providedUserId?: string
): Promise<string | null> {
  const cleanEmail = email.trim().toLowerCase();
  const { data: existing } = await db
    .from('users')
    .select('id')
    .ilike('email', cleanEmail)
    .maybeSingle();

  if (existing?.id) return existing.id;

  const isUuid =
    typeof providedUserId === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(providedUserId);

  const newId = isUuid ? providedUserId : crypto.randomUUID();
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

/**
 * Émet ou retrouve de manière idempotente une LUMAREEL Black Card dans Supabase Postgres.
 */
async function issueOrGetSupabaseBlackCard(
  db: SupabaseClient,
  params: {
    email: string;
    name: string;
    phone?: string;
    userId?: string;
    orderReference: string;
    providerTxId?: string;
    amount?: number;
    channel?: string;
    shippingAddress?: any;
  }
) {
  const cleanEmail = params.email.trim().toLowerCase();
  const cleanName = (params.name || 'MEMBRE LUMAREEL').trim().toUpperCase();

  // Une carte ne peut être émise qu'à partir d'une commande existante dans notre base.
  const { data: sourceOrder, error: sourceOrderError } = await db
    .from('membership_orders')
    .select('id,payment_status')
    .eq('order_reference', params.orderReference)
    .maybeSingle();
  if (sourceOrderError || !sourceOrder) {
    console.error('[membership] Missing source order; refusing card issuance:', sourceOrderError?.message);
    return null;
  }
  if (!['pending', 'completed'].includes(String(sourceOrder.payment_status))) {
    console.warn('[membership] Source order is not payable; refusing card issuance.');
    return null;
  }

  // 1. Idempotence : ne jamais émettre une deuxième carte pour un membre actif.
  const { data: existingCard } = await db
    .from('membership_cards')
    .select('*')
    .ilike('cardholder_email', cleanEmail)
    .eq('card_status', 'active')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (existingCard) {
    const nowIso = new Date().toISOString();
    await db.from('membership_orders').update({
      payment_status: 'completed',
      paid_at: nowIso,
      provider_transaction_id: params.providerTxId || params.orderReference,
    }).eq('order_reference', params.orderReference).eq('payment_status', 'pending');
    return mapCardRowToFrontend(existingCard);
  }

  // 2. Retrouver l'édition & formule actives (ou les créer si absentes)
  let { data: edition } = await db
    .from('membership_editions')
    .select('*')
    .eq('status', 'active')
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();

  if (!edition) {
    const { data: createdEd } = await db
      .from('membership_editions')
      .insert({
        id: crypto.randomUUID(),
        name: 'LUMAREEL Black Card',
        edition_code: 'BLACK_2026',
        description: 'LUMAREEL Black Card valable 3 ans avec vos 8 avantages inclus.',
        quota: 100,
        allocated_count: 0,
        starts_at: new Date().toISOString(),
        status: 'active',
      })
      .select('*')
      .single();
    edition = createdEd;
  }

  if (!edition) return null;

  let { data: plan } = await db
    .from('membership_plans')
    .select('*')
    .eq('edition_id', edition.id)
    .eq('status', 'active')
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();

  if (!plan) {
    const { data: createdPlan } = await db
      .from('membership_plans')
      .insert({
        id: crypto.randomUUID(),
        edition_id: edition.id,
        name: 'LUMAREEL Black Card 3 Ans',
        description: 'Accès complet 3 ans : carte noire officielle LUMAREEL et vos 8 avantages inclus.',
        price: 50000,
        currency: 'XOF',
        duration_months: 36,
        physical_card_included: true,
        renewal_enabled: true,
        status: 'active',
      })
      .select('*')
      .single();
    plan = createdPlan;
  }

  if (!plan) return null;

  const userId = await ensureSupabaseUserId(db, cleanEmail, cleanName, params.userId);
  if (!userId) return null;

  // 3. Upsert de la commande d'adhésion complétée
  const { data: orderRow } = await db
    .from('membership_orders')
    .upsert(
      {
        user_id: userId,
        order_reference: params.orderReference,
        amount: Number(params.amount || plan.price || 50000),
        currency: 'XOF',
        payment_provider: params.channel || 'jekopay',
        provider_transaction_id: params.providerTxId || params.orderReference,
        payment_status: 'completed',
        paid_at: new Date().toISOString(),
        metadata: {
          customerName: cleanName,
          customerEmail: cleanEmail,
          customerPhone: params.phone || '',
          shippingAddress: params.shippingAddress || null,
        },
      },
      { onConflict: 'order_reference' }
    )
    .select('id')
    .maybeSingle();

  // 4. Calculer le prochain numéro de séquence disponible pour l'édition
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

  const { data: createdCard, error: insertErr } = await db
    .from('membership_cards')
    .insert({
      user_id: userId,
      plan_id: plan.id,
      edition_id: edition.id,
      membership_order_id: orderRow?.id || null,
      card_number: cardNumber,
      card_sequence: nextSeq,
      cardholder_name: cleanName,
      cardholder_email: cleanEmail,
      card_status: 'active',
      issued_at: now.toISOString(),
      valid_from: now.toISOString(),
      expires_at: expires.toISOString(),
      physical_card_status: 'in_production',
    })
    .select('*')
    .single();

  if (insertErr || !createdCard) {
    console.error('[membership] Failed to persist card in Supabase:', insertErr?.message);
    return null;
  }

  // Mettre à jour le compteur allocated_count de l'édition
  await db
    .from('membership_editions')
    .update({
      allocated_count: Math.min(Number(edition.quota || 100), nextSeq),
      updated_at: now.toISOString(),
    })
    .eq('id', edition.id);

  return mapCardRowToFrontend(createdCard);
}

async function isAdminAuthorized(req: VercelRequest): Promise<boolean> {
  const adminKey = (process.env.ADMIN_API_KEY || '').trim();
  const providedKey = String(req.headers['x-admin-api-key'] || '').trim();

  if (adminKey && providedKey && safeEqual(adminKey, providedKey)) {
    return true;
  }

  // Always authorize any verified super_admin session (bienaodylan428@gmail.com,
  // arielproduction23@gmail.com, or any account with role = 'super_admin')
  const roleCheck = await requireRole(req, ['super_admin']);
  if (roleCheck.ok) {
    return true;
  }

  return false;
}

async function fetchJekoPaymentStatus(
  apiBase: string,
  apiKeyId: string,
  apiKeySecret: string,
  paymentRequestId: string
): Promise<{ status: 'SUCCESS' | 'FAILED' | 'CANCELLED' | 'PENDING'; raw: any } | null> {
  if (!paymentRequestId || !apiKeyId || !apiKeySecret) return null;
  try {
    const statusRes = await fetch(
      `${apiBase}/partner_api/payment_requests/${encodeURIComponent(paymentRequestId)}`,
      {
        method: 'GET',
        headers: { Accept: 'application/json', 'X-API-KEY-ID': apiKeyId, 'X-API-KEY': apiKeySecret },
      }
    );
    if (!statusRes.ok) return null;
    const raw = await statusRes.json().catch(() => ({}));
    return {
      status: normalizeJekoPayStatus(raw?.status ?? raw?.transaction?.status ?? raw?.data?.status),
      raw,
    };
  } catch (err) {
    console.warn('[jekopay] status lookup failed:', err);
    return null;
  }
}

/**
 * Passe une commande de billets en « completed » une seule fois et envoie l'e-mail de confirmation.
 * Idempotent : un webhook rejoué ou une vérification au retour n'envoient pas de doublon.
 */
async function completeTicketOrder(db: SupabaseClient, orderRow: any, providerTxId: string): Promise<void> {
  // La commande, les billets et les compteurs vendus sont mis à jour dans
  // une seule transaction PostgreSQL. Le verrou sur la commande rend le webhook idempotent.
  const { data: completedNow, error: completionError } = await db.rpc('complete_lumareel_ticket_order', {
    p_order_id: String(orderRow.id),
    p_provider_tx_id: String(providerTxId),
  });
  if (completionError) throw completionError;
  if (!completedNow) return;

  const [{ data: tickets }, { data: eventRow }] = await Promise.all([
    db.from('tickets')
      .select('serial_number, holder_name, token')
      .eq('order_id', orderRow.id)
      .eq('status', 'valid'),
    orderRow.event_id
      ? db.from('events')
          .select('description, official_poster, banner_image, cover_image, time, doors_open, address, infoline, artist, categories')
          .eq('id', orderRow.event_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  const recipient = orderRow.contact_email || orderRow.customer_email;
  const eventCategories = Array.isArray(eventRow?.categories) ? eventRow.categories : [];
  const orderCategory = eventCategories.find((category: any) => String(category?.id) === String(orderRow.category_id));
  const ticketDesignUrl = String(orderCategory?.ticketImageUrl || '').trim();
  const ticketItems = (tickets || []).map((t: any) => ({
    serialNumber: t.serial_number, holderName: t.holder_name, token: t.token,
  }));
  const emailContext = {
    to: recipient,
    customerName: orderRow.customer_name || 'Client',
    orderReference: orderRow.reference,
    eventTitle: orderRow.event_title,
    eventDate: orderRow.event_date,
    eventVenue: orderRow.event_venue,
    categoryName: orderRow.category_name,
    eventTime: eventRow?.time || '',
    db,
  };
  // Les deux communications sont indépendantes : une panne e-mail ne doit pas
  // annuler une commande déjà payée ni empêcher la tentative de livraison PDF.
  const confirmationResult = await sendTicketConfirmationEmail({
    ...emailContext,
    totalAmount: Number(orderRow.total_amount),
    currency: orderRow.currency || 'FCFA',
    tickets: ticketItems,
    eventDescription: eventRow?.description || '',
    eventImage: eventRow?.official_poster || eventRow?.banner_image || eventRow?.cover_image || '',
  }).catch((error: any) => {
    console.error('[email] order confirmation failed:', error?.message || error);
    return { sent: false, provider: 'none' as const, reason: error?.message || 'Erreur de confirmation.' };
  });
  const deliveryResult = await sendTicketDeliveryEmail({
    ...emailContext,
    tickets: ticketItems,
    ticketDesignUrl: (ticketDesignUrl.startsWith('https://') || ticketDesignUrl.startsWith('http://')) ? ticketDesignUrl : undefined,
    artistName: eventRow?.artist || orderRow.event_title,
    categoryPrice: Number.isFinite(Number(orderCategory?.price)) ? Number(orderCategory.price) : undefined,
  }).catch((error: any) => {
    console.error('[email] ticket PDF delivery failed:', error?.message || error);
    return { sent: false, provider: 'none' as const, reason: error?.message || 'Erreur de livraison PDF.', id: undefined };
  });
  if (deliveryResult.sent) {
    const { error: deliveryLogError } = await db.from('ticket_delivery_log').upsert({
      order_id: orderRow.id,
      status: 'sent',
      recipient: String(recipient || '').trim().toLowerCase(),
      initiated_by: 'payment_webhook',
      initiated_at: new Date().toISOString(),
      sent_at: new Date().toISOString(),
      provider_message_id: deliveryResult.id || null,
      last_error: null,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'order_id' });
    if (deliveryLogError) console.error('[email] Could not persist automatic delivery status:', deliveryLogError.message);
  } else if (deliveryResult.provider === 'none' || /HTTP\s+\d{3}/i.test(String(deliveryResult.reason || ''))) {
    const { error: deliveryLogError } = await db.from('ticket_delivery_log').upsert({
      order_id: orderRow.id,
      status: 'failed',
      recipient: String(recipient || '').trim().toLowerCase(),
      initiated_by: 'payment_webhook',
      last_error: deliveryResult.reason || 'Échec de livraison.',
      updated_at: new Date().toISOString(),
    }, { onConflict: 'order_id' });
    if (deliveryLogError) console.error('[email] Could not persist failed delivery status:', deliveryLogError.message);
  } else {
    // En cas d'état réseau incertain, bloquer tout renvoi automatique ou manuel.
    const { error: deliveryLogError } = await db.from('ticket_delivery_log').upsert({
      order_id: orderRow.id,
      status: 'sending',
      recipient: String(recipient || '').trim().toLowerCase(),
      initiated_by: 'payment_webhook',
      last_error: deliveryResult.reason || 'État de livraison incertain.',
      updated_at: new Date().toISOString(),
    }, { onConflict: 'order_id' });
    if (deliveryLogError) console.error('[email] Could not persist uncertain delivery status:', deliveryLogError.message);
  }
  if (!confirmationResult.sent || !deliveryResult.sent) {
    console.warn('[email] Order emails incomplete', {
      orderReference: orderRow.reference,
      confirmationSent: confirmationResult.sent,
      deliverySent: deliveryResult.sent,
    });
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  applyCors(req, res, 'GET, POST, OPTIONS');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const route = String(Array.isArray(req.query.route) ? req.query.route[0] : req.query.route || '').trim();
  // Jèko currently exposes a single production API; it does not provide a separate sandbox host.
  const envName = 'production';
  const apiKeyId = (process.env.JEKOPAY_API_KEY_ID || '').trim();
  const apiKeySecret = (process.env.JEKOPAY_API_KEY_SECRET || '').trim();
  const apiBase = (process.env.JEKOPAY_BASE_URL || 'https://api.jeko.africa').trim().replace(/\/+$/, '');
  const isLiveConfigured = Boolean(apiKeyId && apiKeySecret);
  const db = serviceDb();

  // ==========================================================================
  // 1. Public Membership Editions & Plans (Supabase + fallback)
  // ==========================================================================
  if (route === 'editions') {
    if (db) {
      try {
        const [{ data: editions }, { data: plans }] = await Promise.all([
          db.from('membership_editions').select('*').eq('status', 'active').order('created_at', { ascending: true }),
          db.from('membership_plans').select('*').eq('status', 'active').order('created_at', { ascending: true }),
        ]);

        if (editions && editions.length > 0 && plans && plans.length > 0) {
          const mappedEditions = editions.map((e: any) => ({
            id: e.id,
            name: e.name,
            editionCode: e.edition_code,
            description: e.description || '',
            quota: Number(e.quota || 100),
            allocatedCount: Number(e.allocated_count || 0),
            isActive: e.status === 'active',
          }));
          const mappedPlans = plans.map((p: any) => ({
            id: p.id,
            editionId: p.edition_id,
            name: p.name,
            description: p.description || '',
            price: Number(p.price || 50000),
            currency: p.currency === 'XOF' ? 'FCFA' : p.currency || 'FCFA',
            durationMonths: Number(p.duration_months || 36),
            isActive: p.status === 'active',
          }));
          return res.status(200).json({
            success: true,
            activeEdition: mappedEditions[0],
            editions: mappedEditions,
            plans: mappedPlans,
          });
        }
      } catch (err) {
        console.warn('[editions] Supabase fallback:', err);
      }
    }

    const activeEdition = {
      id: 'ed_founders_2026',
      name: 'LUMAREEL Black Card',
      editionCode: 'BLACK_2026',
      description:
        'LUMAREEL Black Card valable 3 ans avec accès prioritaire, parking réservé, premiers rangs VIP, boisson offerte, préventes, Meet & Greet et réductions partenaires.',
      quota: 100,
      allocatedCount: 14,
      isActive: true,
    };

    const plans = [
      {
        id: 'plan_founders_annual',
        editionId: 'ed_founders_2026',
        name: 'LUMAREEL Black Card 3 Ans',
        description: 'Accès complet 3 ans : carte noire officielle LUMAREEL et vos 8 avantages inclus.',
        price: 50000,
        currency: 'FCFA',
        durationMonths: 36,
        isActive: true,
      },
    ];

    return res.status(200).json({ success: true, activeEdition, editions: [activeEdition], plans });
  }

  // ==========================================================================
  // 2. Public JekoPay Config (zero secrets)
  // ==========================================================================
  if (route === 'config') {
    return res.status(200).json({
      success: true,
      provider: 'jekopay',
      configured: isLiveConfigured,
      environment: envName,
      currency: 'XOF',
      channels: [
        { id: 'wave', label: 'Wave', type: 'mobile_money' },
        { id: 'orange_money', label: 'Orange Money', type: 'mobile_money' },
      ],
    });
  }

  // ==========================================================================
  // 3. Admin-Only Production Readiness Check (booleans only, never exposes keys)
  // ==========================================================================
  if (route === 'readiness') {
    const allowed = await isAdminAuthorized(req);
    if (!allowed) {
      return res.status(403).json({ success: false, error: 'Accès administrateur requis.' });
    }
    return res.status(200).json({
      success: true,
      readiness: {
        supabasePublicConfigured: isSupabasePublicConfigured(),
        supabaseServiceKeyConfigured: isSupabaseServiceConfigured(),
        jekopayConfigured: isLiveConfigured,
        jekopayApiKeyIdConfigured: Boolean(apiKeyId),
        jekopayWebhookSecretConfigured: Boolean((process.env.JEKOPAY_WEBHOOK_SECRET || '').trim()),
        jekopayStoreIdConfigured: Boolean((process.env.JEKOPAY_STORE_ID || '').trim() || cachedJekoStoreId),
        jekopayEnvironment: envName,
        resendConfigured: isResendConfigured(),
        resendFrom: getResendFromAddress(),
        adminApiKeyConfigured: Boolean((process.env.ADMIN_API_KEY || '').trim()),
        publicUrl: resolvePublicBaseUrl(req),
      },
    });
  }

  // ==========================================================================
  // 4. Admin-Only Resend Test Email (validates RESEND_API_KEY once pasted in Vercel)
  // ==========================================================================
  if (route === 'email-test') {
    if (req.method !== 'POST') {
      return res.status(405).json({ success: false, error: 'Méthode non autorisée.' });
    }
    const allowed = await isAdminAuthorized(req);
    if (!allowed) {
      return res.status(403).json({ success: false, error: 'Accès administrateur requis.' });
    }
    const { parsed } = parseJsonBody(req);
    const to = String(parsed?.to || '').trim().toLowerCase();
    if (!(await isDeliverableEmailAddress(to))) {
      return res.status(400).json({ success: false, error: 'Adresse e-mail invalide ou domaine sans serveur de réception vérifiable.' });
    }
    const emailResult = await sendResendEmail({
      to,
      subject: 'Test Resend réussi — LUMAREEL CO.',
      html: '<div style="background:#050505;color:#fff;padding:24px;font-family:sans-serif;"><h2 style="color:#d4af37;">LUMAREEL CO.</h2><p>Votre intégration Resend est active et prête à envoyer les billets et confirmations LUMAREEL Black Card.</p></div>',
      text: 'LUMAREEL CO. — Votre intégration Resend est active et prête pour la production.',
      type: 'system_test',
      db,
    });
    return res.status(emailResult.sent ? 200 : 400).json({
      success: emailResult.sent,
      ...emailResult,
    });
  }

  // ==========================================================================
  // 5. Get User's Active LUMAREEL Black Card (Supabase persistent, JWT-verified)
  // ==========================================================================
  const isActiveBlackCardRow = (row: any): boolean => {
    if (!row || String(row.card_status || '').toLowerCase() !== 'active') return false;
    if (row.expires_at) {
      const expiresMs = Date.parse(String(row.expires_at));
      if (!Number.isNaN(expiresMs) && expiresMs <= Date.now()) return false;
    }
    return true;
  };

  if (route === 'my-card') {
    const auth = await getAuthenticatedUser(req);
    if (!auth?.user?.email) {
      return res.status(200).json({ success: true, hasCard: false, card: null });
    }
    const lookupEmail = auth.user.email.trim().toLowerCase();

    if (db) {
      try {
        let { data: cardRow } = await db
          .from('membership_cards')
          .select('*')
          .ilike('cardholder_email', lookupEmail)
          .eq('card_status', 'active')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (cardRow && !isActiveBlackCardRow(cardRow)) {
          cardRow = null;
        }

        if (!cardRow && auth.user.id) {
          const { data: byUserId } = await db
            .from('membership_cards')
            .select('*')
            .eq('user_id', auth.user.id)
            .eq('card_status', 'active')
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();
          if (byUserId && isActiveBlackCardRow(byUserId)) {
            cardRow = byUserId;
          }
        }

        // Récupération idempotente : si le paiement a déjà été confirmé et
        // enregistré, mais que l'émission de la carte a échoué ensuite,
        // reconstruire la carte depuis la commande payée au lieu de réafficher
        // la landing page ou de demander un nouveau paiement.
        if (!cardRow) {
          const { data: recentOrders } = await db
            .from('membership_orders')
            .select('*')
            .in('payment_status', ['pending', 'completed'])
            .order('created_at', { ascending: false })
            .limit(50);

          const memberOrders = (recentOrders || []).filter((order: any) => {
            const metaEmail = String(order?.metadata?.customerEmail || '').trim().toLowerCase();
            return metaEmail === lookupEmail || (auth.user.id && order?.user_id === auth.user.id);
          });

          // Les retours de paiement ou webhooks peuvent être manqués. À l'ouverture
          // de l'espace carte, re-vérifier côté serveur les commandes en attente
          // directement auprès de JèkoPay. Seul SUCCESS autorise l'émission.
          let paidOrder = memberOrders.find((order: any) => order.payment_status === 'completed') || null;
          if (!paidOrder) {
            for (const pendingOrder of memberOrders.filter((order: any) => order.payment_status === 'pending')) {
              const providerStatus = await fetchJekoPaymentStatus(
                apiBase,
                apiKeyId,
                apiKeySecret,
                String(pendingOrder.provider_transaction_id || '')
              );
              if (providerStatus?.status === 'SUCCESS') {
                paidOrder = pendingOrder;
                break;
              }
              if (providerStatus?.status === 'FAILED' || providerStatus?.status === 'CANCELLED') {
                await db
                  .from('membership_orders')
                  .update({ payment_status: 'failed' })
                  .eq('id', pendingOrder.id)
                  .eq('payment_status', 'pending');
              }
            }
          }

          if (paidOrder) {
            const meta = (paidOrder.metadata || {}) as Record<string, any>;
            const recoveredCard = await issueOrGetSupabaseBlackCard(db, {
              email: lookupEmail,
              name: String(meta.customerName || auth.user.user_metadata?.name || lookupEmail.split('@')[0]),
              phone: String(meta.customerPhone || ''),
              userId: paidOrder.user_id || auth.user.id,
              orderReference: String(paidOrder.order_reference),
              providerTxId: String(paidOrder.provider_transaction_id || paidOrder.order_reference),
              amount: Number(paidOrder.amount || 0),
              channel: String(paidOrder.payment_provider || 'jekopay'),
              shippingAddress: meta.shippingAddress || null,
            });

            if (recoveredCard?.id) {
              const { data: recoveredRow } = await db
                .from('membership_cards')
                .select('*')
                .eq('id', recoveredCard.id)
                .maybeSingle();
              cardRow = recoveredRow;
            }
          }
        }

        if (cardRow && isActiveBlackCardRow(cardRow)) {
          const [{ data: membershipOrder }, { data: activeChip }] = await Promise.all([
            cardRow.membership_order_id
              ? db.from('membership_orders').select('metadata').eq('id', cardRow.membership_order_id).maybeSingle()
              : Promise.resolve({ data: null }),
            db
              .from('membership_chip_credentials')
              .select('id, chip_reference, chip_type, enrolled_at')
              .eq('card_id', cardRow.id)
              .eq('credential_status', 'active')
              .order('enrolled_at', { ascending: false })
              .limit(1)
              .maybeSingle(),
          ]);
          const memberCard = {
            ...mapCardRowToFrontend(cardRow),
            chipUid: activeChip?.chip_reference || null,
            chipCredentialId: activeChip?.id || null,
            chipType: activeChip?.chip_type || null,
            chipEncodedAt: activeChip?.enrolled_at || null,
            shippingAddress: (membershipOrder?.metadata || {}).shippingAddress || null,
          };
          const { data: ticketsRows } = await db
            .from('tickets')
            .select('*')
            .ilike('holder_email', lookupEmail)
            .order('issued_at', { ascending: false });

          const concertTickets = (ticketsRows || []).map((t: any) => ({
            id: t.id,
            orderId: t.order_id,
            orderRef: t.order_ref,
            eventId: t.event_id,
            eventTitle: t.event_title,
            eventDate: t.event_date,
            eventTime: t.event_time,
            eventVenue: t.event_venue,
            categoryId: t.category_id,
            categoryName: t.category_name,
            serialNumber: t.serial_number,
            token: t.token,
            holderName: t.holder_name,
            holderEmail: t.holder_email,
            status: t.status,
            issuedAt: t.issued_at,
            checkedInAt: t.checked_in_at,
            checkedInBy: t.checked_in_by,
          }));

          return res.status(200).json({
            success: true,
            hasCard: true,
            card: memberCard,
            concertTickets,
          });
        }
      } catch (err) {
        console.warn('[my-card] Supabase error:', err);
      }
    }

    return res.status(200).json({ success: true, hasCard: false, card: null });
  }

  // ==========================================================================
  // 6. Member Wallet Overview (Supabase persistent)
  // ==========================================================================
  if (route === 'wallet-overview') {
    const auth = await getAuthenticatedUser(req);
    if (!auth?.user?.email) {
      return res.status(401).json({ success: false, error: 'Authentification requise.' });
    }
    const email = auth.user.email.toLowerCase();

    if (!db) {
      return res.status(200).json({ success: false, overview: null });
    }

    try {
      const [{ data: rawCardRow }, { data: ticketsRows }, { data: ordersRows }] = await Promise.all([
        db
          .from('membership_cards')
          .select('*')
          .ilike('cardholder_email', email)
          .eq('card_status', 'active')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        db
          .from('tickets')
          .select('*')
          .ilike('holder_email', email)
          .order('issued_at', { ascending: false }),
        db
          .from('orders')
          .select('*')
          .ilike('customer_email', email)
          .order('created_at', { ascending: false }),
      ]);

      let cardRow = isActiveBlackCardRow(rawCardRow) ? rawCardRow : null;
      if (!cardRow && auth.user.id) {
        const { data: byUserId } = await db
          .from('membership_cards')
          .select('*')
          .eq('user_id', auth.user.id)
          .eq('card_status', 'active')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (byUserId && isActiveBlackCardRow(byUserId)) {
          cardRow = byUserId;
        }
      }
      const { data: membershipOrder } = cardRow?.membership_order_id
        ? await db.from('membership_orders').select('metadata').eq('id', cardRow.membership_order_id).maybeSingle()
        : { data: null };
      const card = cardRow
        ? { ...mapCardRowToFrontend(cardRow), shippingAddress: (membershipOrder?.metadata || {}).shippingAddress || null }
        : null;
      const tickets = (ticketsRows || []).map((t: any) => ({
        id: t.id,
        orderId: t.order_id,
        orderRef: t.order_ref,
        eventId: t.event_id,
        eventTitle: t.event_title,
        eventDate: t.event_date,
        eventTime: t.event_time,
        eventVenue: t.event_venue,
        categoryId: t.category_id,
        categoryName: t.category_name,
        serialNumber: t.serial_number,
        token: t.token,
        holderName: t.holder_name,
        holderEmail: t.holder_email,
        status: t.status,
        issuedAt: t.issued_at,
      }));

      const activities = card
        ? [
            {
              id: `act_card_${card.id}`,
              title: 'LUMAREEL Black Card activée',
              description: `Référence membre ${card.cardNumber} active pour 3 ans.`,
              timestamp: card.issuedAt,
            },
          ]
        : [];

      return res.status(200).json({
        success: true,
        overview: {
          user: {
            id: (auth?.user?.id || ''),
            name: card?.cardholderName || auth.user.user_metadata?.name || email.split('@')[0],
            email,
          },
          card,
          tickets,
          benefits: [],
          invitations: [],
          orders: ordersRows || [],
          payments: [],
          activities,
          metrics: {
            activeTicketsCount: tickets.filter((t: any) => t.status === 'valid').length,
            availableBenefitsCount: 0,
            activeInvitationsCount: 0,
          },
        },
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Erreur wallet.' });
    }
  }

  // ==========================================================================
  // 7. Initiate JekoPay Payment (Live or Awaiting Keys)
  // ==========================================================================
  if (route === 'initiate') {
    if (req.method !== 'POST') {
      return res.status(405).json({ success: false, error: 'Méthode non autorisée.' });
    }
    try {
      const { parsed: body } = parseJsonBody(req);
      const {
        kind = 'membership_card',
        orderId,
        planId = 'plan_founders_annual',
        channel = 'wave',
        customerName,
        customerEmail,
        customerPhone = '',
        shippingAddress,
        userId,
      } = body;

      if (!['membership_card', 'ticket_order'].includes(String(kind))) {
        return res.status(400).json({ success: false, error: 'Type de commande non pris en charge.' });
      }
      if (!db) {
        return res.status(503).json({ success: false, error: 'Enregistrement sécurisé indisponible. Aucun paiement ne peut être lancé pour le moment.' });
      }
      const auth = await getAuthenticatedUser(req);
      if (kind === 'membership_card') {
        if (!auth?.user?.email || !auth.user.email_confirmed_at) {
          return res.status(401).json({ success: false, error: 'Compte authentifié avec e-mail vérifié requis pour commander une carte.' });
        }
        if (userId && userId !== (auth?.user?.id || '')) {
          return res.status(403).json({ success: false, error: 'Le compte de commande ne correspond pas à la session authentifiée.' });
        }
      }
      if (kind === 'ticket_order' && (!auth?.user?.id || !auth.user.email)) {
        return res.status(401).json({ success: false, error: 'Connectez-vous pour payer une commande de billets.' });
      }
      if (kind === 'ticket_order' && !db) {
        return res.status(503).json({ success: false, error: 'Base de données indisponible pour vérifier la propriété de la commande.' });
      }
      if (kind === 'ticket_order' && userId && userId !== (auth?.user?.id || '')) {
        return res.status(403).json({ success: false, error: 'Le compte de commande ne correspond pas à la session authentifiée.' });
      }

      const cleanName = String(customerName || '').trim();
      const cleanEmail = String(customerEmail || '').trim().toLowerCase();
      const cleanPhone = String(customerPhone || '').trim();
      const safeChannel = String(channel || 'wave');

      if (!['wave', 'orange_money', 'mtn_momo', 'moov_money', 'djamo'].includes(safeChannel)) {
        return res.status(400).json({
          success: false,
          error: 'Moyen de paiement non pris en charge par Jèko.',
        });
      }
      const payerPhone = normalizeIvoryCoastPhone(cleanPhone);
      if (!payerPhone) {
        return res.status(400).json({
          success: false,
          error: 'Saisissez un numéro ivoirien valide au format 01, 05 ou 07 suivi de 8 chiffres.',
        });
      }

      if (kind === 'membership_card' && cleanEmail !== String(auth?.user?.email || '').trim().toLowerCase()) {
        return res.status(403).json({ success: false, error: 'L’e-mail de la commande doit correspondre au compte connecté.' });
      }
      if (kind === 'membership_card' && (!cleanName || !EMAIL_REGEX.test(cleanEmail))) {
        return res.status(400).json({ success: false, error: 'Nom complet et e-mail valide requis.' });
      }

      let normalizedShippingAddress: { country: string; city: string; street: string } | null = null;
      if (kind === 'membership_card') {
        // Règle stricte : 1 seule LUMARÉEL Black Card autorisée par adresse e-mail
        const { data: existingMemberCard } = await db
          .from('membership_cards')
          .select('id, card_number, card_status')
          .ilike('cardholder_email', cleanEmail)
          .in('card_status', ['active', 'pending'])
          .limit(1)
          .maybeSingle();

        if (existingMemberCard) {
          return res.status(409).json({
            success: false,
            error: 'Une LUMARÉEL Black Card est déjà associée à cette adresse e-mail. Une seule carte est autorisée par e-mail.',
          });
        }

        // Validation stricte de la localisation réelle (pays, ville/commune officielle, quartier/rue)
        const locCheck = validateDeliveryLocation({
          country: shippingAddress?.country,
          city: shippingAddress?.city,
          street: shippingAddress?.street,
        });
        if (!locCheck.valid || !locCheck.normalized) {
          return res.status(400).json({
            success: false,
            error: locCheck.error || 'Localisation de livraison invalide.',
          });
        }
        normalizedShippingAddress = locCheck.normalized;
      }

      // Commande de billets : montant et référence lus en base (jamais depuis le navigateur)
      let ticketOrderRow: any = null;
      if (kind === 'ticket_order') {
        if (!orderId) {
          return res.status(400).json({ success: false, error: 'Référence de commande manquante.' });
        }
        const { data: found, error: orderLookupError } = await db
          .from('orders')
          .select('id, reference, total_amount, payment_status, payment_ref, customer_id, event_id')
          .eq('id', String(orderId))
          .maybeSingle();
        if (orderLookupError) {
          console.error('[initiate] Order lookup failed:', orderLookupError.message);
          return res.status(503).json({ success: false, error: 'Impossible de vérifier la commande. Réessaie plus tard.' });
        }
        if (!found) {
          return res.status(404).json({ success: false, error: 'Commande introuvable. Recommence le paiement.' });
        }
        if (found.customer_id !== (auth?.user?.id || '')) {
          return res.status(403).json({ success: false, error: 'Cette commande ne appartient pas à votre compte.' });
        }
        if (found.payment_status === 'completed') {
          return res.status(409).json({ success: false, error: 'Cette commande est déjà payée.' });
        }
        if (found.payment_status !== 'pending') {
          return res.status(409).json({ success: false, error: 'Cette commande n’est plus en attente. Recommence une nouvelle commande.' });
        }
        if (found.payment_ref && found.payment_ref !== found.reference) {
          return res.status(409).json({ success: false, error: 'Un paiement a déjà été initialisé pour cette commande. Vérifie son statut avant toute nouvelle tentative.' });
        }
        ticketOrderRow = found;

        const { data: pendingTickets, error: pendingTicketsError } = await db
          .from('tickets')
          .select('category_id')
          .eq('order_id', found.id)
          .neq('status', 'used');
        if (pendingTicketsError || !pendingTickets?.length) {
          return res.status(409).json({ success: false, error: 'Les billets de cette commande ne sont plus disponibles pour le paiement. Recommence une nouvelle commande.' });
        }
        const reservationCounts = new Map<string, number>();
        for (const ticket of pendingTickets) {
          const categoryId = String(ticket.category_id || '').trim();
          if (!categoryId) {
            return res.status(409).json({ success: false, error: 'Une catégorie de billet est invalide. Recommence une nouvelle commande.' });
          }
          reservationCounts.set(categoryId, (reservationCounts.get(categoryId) || 0) + 1);
        }
        const { error: reservationError } = await db.rpc('reserve_lumareel_ticket_inventory', {
          p_event_id: String(found.event_id || ''),
          p_order_id: String(found.id),
          p_quantities: Array.from(reservationCounts.entries()).map(([category_id, quantity]) => ({ category_id, quantity })),
          p_hold_minutes: 30,
        });
        if (reservationError) {
          console.warn('[initiate] Ticket inventory reservation failed:', reservationError.code, reservationError.message);
          return res.status(reservationError.code === 'P0001' ? 409 : 503).json({
            success: false,
            error: reservationError.code === 'P0001'
              ? 'Les dernières places ne sont plus disponibles. Actualise les disponibilités et recommence.'
              : 'Impossible de réserver les places pour ce paiement. Réessaie plus tard.',
          });
        }
      }

      let membershipPlanPrice = 50000;
      if (kind === 'membership_card' && db) {
        const planQuery = planId
          ? db.from('membership_plans').select('price').eq('id', planId).maybeSingle()
          : db.from('membership_plans').select('price').eq('status', 'active').order('created_at', { ascending: true }).limit(1).maybeSingle();
        const { data: activePlan } = await planQuery;
        if (activePlan && Number(activePlan.price) >= 500) {
          membershipPlanPrice = Math.round(Number(activePlan.price));
        } else {
          const { data: cmsRow } = await db
            .from('site_cms_content')
            .select('content')
            .eq('content_key', 'black_card')
            .maybeSingle();
          const cmsPrice = Number(cmsRow?.content?.priceAmount || 0);
          if (Number.isFinite(cmsPrice) && cmsPrice >= 500) {
            membershipPlanPrice = Math.round(cmsPrice);
          }
        }
      }

      if (kind !== 'membership_card' && !ticketOrderRow) {
        return res.status(400).json({
          success: false,
          error: 'Commande billetterie introuvable côté serveur. Paiement bloqué par sécurité tarifaire.',
        });
      }

      const amount =
        kind === 'membership_card'
          ? membershipPlanPrice
          : Math.round(Number(ticketOrderRow?.total_amount || 0));
      if (!Number.isFinite(amount) || amount < 500) {
        return res.status(400).json({ success: false, error: 'Montant de paiement invalide ou hors barème réglementé.' });
      }

      const reference =
        kind === 'membership_card'
          ? `JEKO-CARD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`
          : ticketOrderRow
            ? `JEKO-${String(ticketOrderRow.reference)}`
            : `JEKO-${String(orderId || crypto.randomBytes(4).toString('hex')).toUpperCase()}`;

      let jekoPaymentRequestId = reference;
      let paymentUrl: string | undefined;

      if (isLiveConfigured) {
        const baseUrl = resolvePublicBaseUrl(req);
        const storeId = await resolveJekoStoreId(apiBase, apiKeyId, apiKeySecret);
        const jekoMethod = JEKOPAY_METHOD_MAP[safeChannel] || 'wave';

        // JekoPay expects amountCents in centimes (for XOF: 1 FCFA = 100 centimes)
        const amountCents = Math.round(amount) * 100;

        const initRes = await fetch(`${apiBase}/partner_api/payment_requests`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'X-API-KEY-ID': apiKeyId,
            'X-API-KEY': apiKeySecret,
          },
          body: JSON.stringify({
            storeId,
            amountCents,
            currency: 'XOF',
            reference,
            paymentDetails: {
              type: 'redirect',
              data: {
                paymentMethod: jekoMethod,
                forceProviderDirect: true,
                payerPhone,
                successUrl: `${baseUrl}/?payment_status=success&ref=${encodeURIComponent(reference)}`,
                errorUrl: `${baseUrl}/?payment_status=cancelled&ref=${encodeURIComponent(reference)}`,
              },
            },
          }),
        });
        const initText = await initRes.text();
        const initData = initText ? JSON.parse(initText) : {};
        const rawRedirect =
          initData?.redirectUrl ||
          initData?.redirect_url ||
          initData?.paymentUrl ||
          initData?.data?.redirectUrl;
        let redirectHost = '';
        try {
          if (typeof rawRedirect === 'string') {
            redirectHost = new URL(rawRedirect).hostname.toLowerCase();
          }
        } catch {
          redirectHost = '';
        }

        if (
          !initRes.ok ||
          !redirectHost ||
          ((redirectHost === 'jeko.africa' || redirectHost.endsWith('.jeko.africa')) &&
            !['mtn_momo', 'moov_money'].includes(safeChannel))
        ) {
          return res.status(502).json({
            success: false,
            error: initData?.message || initData?.error || 'Impossible d’initialiser le paiement sécurisé.',
          });
        }

        paymentUrl = rawRedirect;
        if (initData?.id) {
          jekoPaymentRequestId = String(initData.id);
        }
      }

      // Billets : mémoriser l'identifiant JekoPay pour la vérification au retour
      if (ticketOrderRow) {
        const { error: paymentReferenceError } = await db
          .from('orders')
          .update({ payment_ref: jekoPaymentRequestId, payment_provider: safeChannel })
          .eq('id', ticketOrderRow.id);
        if (paymentReferenceError) {
          console.error('[initiate] Unable to persist ticket payment reference:', paymentReferenceError.message);
          return res.status(503).json({ success: false, error: 'Le paiement a été préparé mais sa référence n’a pas pu être enregistrée. Ne relance pas le paiement ; contacte le support.' });
        }
      }

      // Persister la commande en attente dans Supabase avant redirection JekoPay
      if (kind === 'membership_card') {
        try {
          const resolvedUid = await ensureSupabaseUserId(db, cleanEmail, cleanName, userId);
          if (!resolvedUid) {
            return res.status(503).json({ success: false, error: 'Impossible de sécuriser la commande de carte. Aucun paiement n’a été lancé.' });
          }
          const { error: pendingOrderError } = await db.from('membership_orders').upsert(
              {
                user_id: resolvedUid,
                order_reference: reference,
                amount: Math.round(amount),
                currency: 'XOF',
                payment_provider: safeChannel,
                provider_transaction_id: jekoPaymentRequestId,
                payment_status: 'pending',
                metadata: {
                  planId,
                  customerName: cleanName,
                  customerEmail: cleanEmail,
                  customerPhone: cleanPhone,
                  shippingAddress: normalizedShippingAddress || shippingAddress || null,
                  jekoPaymentRequestId,
                },
              },
              { onConflict: 'order_reference' }
            );
          if (pendingOrderError) throw pendingOrderError;
          // E-mail non bloquant : demande enregistrée (en attente de confirmation paiement)
          void sendBlackCardLifecycleEmail({
            type: 'BLACKCARD_REQUEST_RECEIVED',
            to: cleanEmail,
            memberName: cleanName,
            orderReference: reference,
            amountFormatted: `${Math.round(amount).toLocaleString('fr-FR')} FCFA`,
            shippingAddress: normalizedShippingAddress
              ? `${normalizedShippingAddress.street}, ${normalizedShippingAddress.city}, ${normalizedShippingAddress.country}`
              : undefined,
            idempotencyKey: `bc_req_${reference}`,
            db,
          }).catch(() => undefined);
        } catch (err: any) {
          console.error('[initiate] Pending membership order persistence failed:', err?.message || err);
          return res.status(503).json({ success: false, error: 'La commande de carte n’a pas pu être enregistrée correctement. Ne relance pas le paiement ; contacte le support si tu as déjà vu une confirmation du prestataire.' });
        }
      }

      if (isLiveConfigured && paymentUrl) {
        return res.status(200).json({
          success: true,
          transaction: {
            id: `jeko_${crypto.randomBytes(6).toString('hex')}`,
            reference,
            providerTransactionId: jekoPaymentRequestId,
            status: 'PENDING',
            amount: Math.round(amount),
            currency: 'XOF',
            channel: safeChannel,
            paymentUrl,
            mode: 'live',
            environment: envName,
          },
        });
      }

      if (ticketOrderRow) {
        // Aucun paiement n'a été lancé : libérer immédiatement les places afin
        // qu'une configuration manquante ne bloque pas le quota pendant 30 min.
        await db.rpc('release_lumareel_ticket_inventory', { p_order_id: String(ticketOrderRow.id) });
        await db.from('tickets').update({ status: 'cancelled' })
          .eq('order_id', ticketOrderRow.id).neq('status', 'used');
        await db.from('orders').update({ payment_status: 'failed' })
          .eq('id', ticketOrderRow.id).eq('payment_status', 'pending');
      }
      return res.status(503).json({
        success: false,
        error: 'Mode réel actif : configurez JEKOPAY_API_KEY_ID, JEKOPAY_API_KEY_SECRET et JEKOPAY_STORE_ID côté serveur pour lancer un paiement réel.',
      });
    } catch (error: any) {
      return res.status(500).json({
        success: false,
        error: error?.message || 'Impossible d’initialiser le paiement sécurisé.',
      });
    }
  }

  // ==========================================================================
  // 8. Live JekoPay Webhook (/api/payments/jekopay/webhook — Jeko-Signature HMAC-SHA256)
  // ==========================================================================
  if (route === 'webhook') {
    if (req.method !== 'POST') {
      return res.status(405).json({ success: false, error: 'Méthode non autorisée.' });
    }
    const { raw, parsed: payload } = parseJsonBody(req);
    const sigHeader = String(
      req.headers['jeko-signature'] ||
        req.headers['x-jeko-signature'] ||
        req.headers['x-webhook-signature'] ||
        ''
    );

    // Le corps peut avoir été re-sérialisé par la plateforme : si la signature ne correspond pas,
    // on ne fait confiance qu'au statut relu directement auprès de l'API JekoPay.
    let confirmedByApi: 'SUCCESS' | 'FAILED' | 'CANCELLED' | 'PENDING' | null = null;
    if (!verifyJekoPaySignature(raw, sigHeader, envName)) {
      const candidateId = String(
        payload?.transactionDetails?.id || payload?.id || payload?.paymentRequestId || payload?.data?.id || ''
      ).trim();
      const lookup = isLiveConfigured && candidateId
        ? await fetchJekoPaymentStatus(apiBase, apiKeyId, apiKeySecret, candidateId)
        : null;
      const lookupRef = String(
        lookup?.raw?.reference || lookup?.raw?.transactionDetails?.reference || lookup?.raw?.data?.reference || ''
      ).trim();
      const payloadRef = String(
        payload?.transactionDetails?.reference || payload?.reference || payload?.merchantReference || payload?.data?.reference || ''
      ).trim();
      if (!lookup || !lookupRef || !payloadRef || lookupRef !== payloadRef) {
        console.warn('[webhook] Signature JekoPay invalide et statut non confirmable via l’API.');
        return res.status(401).json({ success: false, error: 'Signature de notification de paiement invalide.' });
      }
      confirmedByApi = lookup.status;
    }

    const jekoEvent = String(req.headers['jeko-event'] || '').trim().toUpperCase();
    if (!jekoEvent) {
      return res.status(400).json({ success: false, error: 'En-tête Jeko-Event manquant.' });
    }
    if (jekoEvent !== 'TRANSACTION_COMPLETED') {
      return res.status(200).json({ success: true, ignored: true, reason: 'Événement Jèko non destiné à la billetterie.' });
    }
    const transactionType = String(payload?.transactionType || payload?.transaction?.transactionType || '').trim().toLowerCase();
    if (transactionType && !['payment', 'paymentrequest'].includes(transactionType)) {
      return res.status(200).json({ success: true, ignored: true, reason: 'Notification non liée à un encaissement de commande.' });
    }

    const reference = String(
      payload?.transactionDetails?.reference ||
      payload?.reference ||
      payload?.merchantReference ||
      payload?.data?.reference ||
      ''
    ).trim();
    if (!PAYMENT_REF_REGEX.test(reference)) {
      return res.status(400).json({ success: false, error: 'Référence de transaction invalide.' });
    }

    const status =
      confirmedByApi ??
      normalizeJekoPayStatus(
        payload?.status ?? payload?.transaction?.status ?? payload?.data?.status ?? req.headers['jeko-event']
      );
    const providerTxId = String(
      payload?.transactionDetails?.id || payload?.transaction?.id || payload?.id || reference
    );

    if (!db) {
      console.error('[webhook] Payment notification cannot be fulfilled: Supabase server key is not configured.');
      return res.status(503).json({
        success: false,
        received: false,
        reference,
        error: 'Service de billetterie indisponible. La notification doit être réconciliée après rétablissement de la base.',
      });
    }

    try {
      // A. Webhook pour LUMAREEL Black Card
      const isCardRef =
        reference.toUpperCase().startsWith('JEKO-CARD-') ||
        reference.toUpperCase().startsWith('PMT-CARD-');

      if (isCardRef) {
        const { data: orderRow } = await db
          .from('membership_orders')
          .select('*')
          .eq('order_reference', reference)
          .maybeSingle();

        if (status === 'SUCCESS') {
          if (!orderRow) {
            console.error('[webhook] Black Card payment reference has no matching membership order:', reference);
            return res.status(404).json({ success: false, error: 'Commande Black Card introuvable. Aucune carte n’a été émise.' });
          }
          const meta = (orderRow.metadata || {}) as Record<string, any>;
          const email = String(meta.customerEmail || payload?.customer?.email || '').trim().toLowerCase();
          const name = String(meta.customerName || payload?.customer?.name || 'MEMBRE LUMAREEL').trim();

          if (email) {
            const card = await issueOrGetSupabaseBlackCard(db, {
              email,
              name,
              phone: meta.customerPhone || payload?.customer?.phone,
              userId: orderRow?.user_id,
              orderReference: reference,
              providerTxId,
              amount: Number(orderRow?.amount || 50000),
              channel: orderRow?.payment_provider || 'jekopay',
              shippingAddress: meta.shippingAddress,
            });

            if (card) {
              const addr = meta.shippingAddress || {};
              const formattedAddr = [addr.street, addr.city, addr.country].filter(Boolean).join(', ');
              await sendBlackCardLifecycleEmail({
                type: 'BLACKCARD_MEMBERSHIP_CONFIRMED',
                to: card.cardholderEmail,
                memberName: card.cardholderName,
                cardNumber: card.cardNumber,
                orderReference: reference,
                amountFormatted: `${Number(orderRow?.amount || 50000).toLocaleString('fr-FR')} FCFA`,
                expiresAt: card.expiresAt ? new Date(card.expiresAt).toLocaleDateString('fr-FR') : undefined,
                shippingAddress: formattedAddr || undefined,
                idempotencyKey: `bc_confirmed_${reference}`,
                db,
              });
            }
          }
        } else if (orderRow && (status === 'FAILED' || status === 'CANCELLED')) {
          await db
            .from('membership_orders')
            .update({ payment_status: 'failed' })
            .eq('order_reference', reference);
          const meta = (orderRow.metadata || {}) as Record<string, any>;
          const failEmail = String(meta.customerEmail || '').trim().toLowerCase();
          if (failEmail) {
            await sendBlackCardLifecycleEmail({
              type: 'BLACKCARD_PAYMENT_FAILED',
              to: failEmail,
              memberName: String(meta.customerName || 'Membre'),
              orderReference: reference,
              idempotencyKey: `bc_failed_${reference}`,
              db,
            });
          }
        }

        return res.status(200).json({ success: true, reference, status });
      }

      // B. Webhook pour commande de billets de concert
      const strippedRef = reference.replace(/^(JEKO|PMT)-/i, '');
      const { data: orderRow } = await db
        .from('orders')
        .select('*')
        .or(`payment_ref.eq.${reference},reference.eq.${reference},reference.eq.${strippedRef}`)
        .maybeSingle();

      if (orderRow) {
        if (status === 'SUCCESS') {
          await completeTicketOrder(db, orderRow, providerTxId);
        } else if (status === 'FAILED' || status === 'CANCELLED') {
          await db
            .from('orders')
            .update({ payment_status: 'failed' })
            .eq('id', orderRow.id)
            .neq('payment_status', 'completed');
          await db
            .from('tickets')
            .update({ status: 'cancelled' })
            .eq('order_id', orderRow.id)
            .neq('status', 'used');
          const { error: releaseError } = await db.rpc('release_lumareel_ticket_inventory', {
            p_order_id: String(orderRow.id),
          });
          if (releaseError) console.error('[webhook] Inventory reservation release failed:', releaseError.message);
        }
      }

      return res.status(200).json({ success: true, reference, status });
    } catch (err: any) {
      console.error('[webhook] Processing error:', err);
      return res.status(500).json({ success: false, error: 'Erreur lors du traitement de la notification de paiement.' });
    }
  }

  // ==========================================================================
  // 9. Verify Transaction Status on Return from JekoPay
  // ==========================================================================
  if (route === 'verify') {
    const refParam = String(
      Array.isArray(req.query.reference) ? req.query.reference[0] : req.query.reference || ''
    ).trim();

    if (!PAYMENT_REF_REGEX.test(refParam)) {
      return res.status(400).json({ success: false, error: 'Référence invalide.' });
    }

    const isCard =
      refParam.toUpperCase().startsWith('JEKO-CARD-') ||
      refParam.toUpperCase().startsWith('PMT-CARD-');
    let jekoLookupId = refParam;
    let ticketOrderForVerify: any = null;

    if (db) {
      if (isCard) {
        const { data: orderRow } = await db
          .from('membership_orders')
          .select('*')
          .eq('order_reference', refParam)
          .maybeSingle();

        if (orderRow?.provider_transaction_id) {
          jekoLookupId = String(orderRow.provider_transaction_id);
        }

        if (orderRow?.payment_status === 'completed') {
          let { data: cardRow } = await db
            .from('membership_cards')
            .select('*')
            .eq('membership_order_id', orderRow.id)
            .maybeSingle();

          if (!cardRow) {
            const metaEmail = String((orderRow.metadata as any)?.customerEmail || '').trim().toLowerCase();
            if (metaEmail) {
              const { data: byEmail } = await db
                .from('membership_cards')
                .select('*')
                .ilike('cardholder_email', metaEmail)
                .order('created_at', { ascending: false })
                .limit(1)
                .maybeSingle();
              cardRow = byEmail || null;
            }
          }

          if (!cardRow && orderRow.user_id) {
            const { data: byUser } = await db
              .from('membership_cards')
              .select('*')
              .eq('user_id', orderRow.user_id)
              .eq('card_status', 'active')
              .order('created_at', { ascending: false })
              .limit(1)
              .maybeSingle();
            cardRow = byUser || null;
          }

          if (!cardRow) {
            const meta = (orderRow.metadata || {}) as Record<string, any>;
            const metaEmail = String(meta.customerEmail || '').trim().toLowerCase();
            if (metaEmail) {
              const recovered = await issueOrGetSupabaseBlackCard(db, {
                email: metaEmail,
                name: String(meta.customerName || metaEmail.split('@')[0]),
                phone: String(meta.customerPhone || ''),
                userId: orderRow.user_id || undefined,
                orderReference: String(orderRow.order_reference || refParam),
                providerTxId: String(orderRow.provider_transaction_id || refParam),
                amount: Number(orderRow.amount || 0),
                channel: String(orderRow.payment_provider || 'jekopay'),
                shippingAddress: meta.shippingAddress || null,
              });
              if (recovered?.id) {
                const { data: recoveredRow } = await db
                  .from('membership_cards')
                  .select('*')
                  .eq('id', recovered.id)
                  .maybeSingle();
                cardRow = recoveredRow || null;
              }
            }
          }

          return res.status(200).json({
            success: true,
            transaction: {
              reference: refParam,
              status: 'SUCCESS',
              paidAt: orderRow.paid_at,
              channel: orderRow.payment_provider,
            },
            fulfillment: cardRow
              ? { kind: 'membership_card', card: mapCardRowToFrontend(cardRow) }
              : null,
          });
        }
      } else {
        const strippedRef = refParam.replace(/^(JEKO|PMT)-/i, '');
        const { data: orderRow } = await db
          .from('orders')
          .select('*')
          .or(`payment_ref.eq.${refParam},reference.eq.${refParam},reference.eq.${strippedRef}`)
          .maybeSingle();

        ticketOrderForVerify = orderRow;
        if (orderRow?.payment_ref && !orderRow.payment_ref.startsWith('JEKO-')) {
          jekoLookupId = String(orderRow.payment_ref);
        }

        if (orderRow?.payment_status === 'completed') {
          return res.status(200).json({
            success: true,
            transaction: {
              reference: refParam,
              status: 'SUCCESS',
              paidAt: orderRow.paid_at,
            },
            fulfillment: { kind: 'ticket_order', orderId: orderRow.id },
          });
        }
      }
    }

    // Si mode live et encore en attente, interroger JekoPay directement (GET /partner_api/payment_requests/{id})
    if (isLiveConfigured) {
      try {
        const statusRes = await fetch(
          `${apiBase}/partner_api/payment_requests/${encodeURIComponent(jekoLookupId)}`,
          {
            method: 'GET',
            headers: {
              Accept: 'application/json',
              'X-API-KEY-ID': apiKeyId,
              'X-API-KEY': apiKeySecret,
            },
          }
        );
        const retryAfterHeader = Number(statusRes.headers.get('Retry-After') || 0);
        const retryAfterSeconds = Number.isFinite(retryAfterHeader) && retryAfterHeader > 0
          ? Math.min(300, Math.max(10, Math.round(retryAfterHeader)))
          : 60;
        if (!statusRes.ok) {
          console.warn('[verify] JekoPay status lookup returned HTTP', statusRes.status);
          if (statusRes.status === 429) {
            res.setHeader('Retry-After', String(retryAfterSeconds));
            return res.status(429).json({ success: false, error: 'Trop de vérifications. Réessaie dans quelques instants.', retryAfterSeconds });
          }
          return res.status(statusRes.status >= 500 ? 503 : statusRes.status).json({
            success: false,
            error: statusRes.status === 404
              ? 'Demande de paiement introuvable chez Jèko.'
              : 'Impossible de vérifier le paiement auprès de Jèko.',
          });
        }
        const statusData = await statusRes.json().catch(() => ({}));
        const normalized = normalizeJekoPayStatus(
          statusData?.status ?? statusData?.transaction?.status ?? statusData?.data?.status
        );

        if (normalized === 'SUCCESS' && db && !isCard && ticketOrderForVerify) {
          await completeTicketOrder(
            db,
            ticketOrderForVerify,
            String(statusData?.transaction?.id || statusData?.id || jekoLookupId)
          );
          return res.status(200).json({
            success: true,
            transaction: {
              reference: refParam,
              status: 'SUCCESS',
              paidAt: new Date().toISOString(),
              channel: ticketOrderForVerify.payment_provider,
            },
            fulfillment: { kind: 'ticket_order', orderId: ticketOrderForVerify.id },
          });
        }

        if ((normalized === 'FAILED' || normalized === 'CANCELLED') && db && !isCard && ticketOrderForVerify) {
          await db
            .from('orders')
            .update({ payment_status: 'failed' })
            .eq('id', ticketOrderForVerify.id)
            .neq('payment_status', 'completed');
          await db
            .from('tickets')
            .update({ status: 'cancelled' })
            .eq('order_id', ticketOrderForVerify.id)
            .neq('status', 'used');
          const { error: releaseError } = await db.rpc('release_lumareel_ticket_inventory', {
            p_order_id: String(ticketOrderForVerify.id),
          });
          if (releaseError) console.error('[verify] Inventory reservation release failed:', releaseError.message);
        }

        if (normalized === 'SUCCESS' && db && isCard) {
          const { data: orderRow } = await db
            .from('membership_orders')
            .select('*')
            .eq('order_reference', refParam)
            .maybeSingle();
          if (!orderRow) {
            return res.status(404).json({ success: false, error: 'Commande Black Card introuvable. Aucune carte n’a été émise.' });
          }
          const meta = (orderRow.metadata || {}) as Record<string, any>;
          const card = meta.customerEmail
            ? await issueOrGetSupabaseBlackCard(db, {
                email: meta.customerEmail,
                name: meta.customerName || 'MEMBRE LUMAREEL',
                phone: meta.customerPhone,
                userId: orderRow?.user_id,
                orderReference: refParam,
                providerTxId: statusData?.transaction?.id || statusData?.id || refParam,
                amount: Number(orderRow?.amount || 50000),
                channel: orderRow?.payment_provider || 'jekopay',
                shippingAddress: meta.shippingAddress,
              })
            : null;

          if (card) {
            const addr = meta.shippingAddress || {};
            const formattedAddr = [addr.street, addr.city, addr.country].filter(Boolean).join(', ');
            await sendBlackCardLifecycleEmail({
              type: 'BLACKCARD_MEMBERSHIP_CONFIRMED',
              to: card.cardholderEmail,
              memberName: card.cardholderName,
              cardNumber: card.cardNumber,
              orderReference: refParam,
              amountFormatted: `${Number(orderRow?.amount || 50000).toLocaleString('fr-FR')} FCFA`,
              expiresAt: card.expiresAt ? new Date(card.expiresAt).toLocaleDateString('fr-FR') : undefined,
              shippingAddress: formattedAddr || undefined,
              idempotencyKey: `bc_confirmed_${refParam}`,
              db,
            });
          }

          return res.status(200).json({
            success: true,
            transaction: { reference: refParam, status: 'SUCCESS', paidAt: new Date().toISOString() },
            fulfillment: card ? { kind: 'membership_card', card } : null,
          });
        }

        if (normalized === 'PENDING') {
          res.setHeader('Retry-After', String(retryAfterSeconds));
        }
        return res.status(200).json({
          success: true,
          transaction: {
            reference: refParam,
            status: normalized,
            ...(normalized === 'PENDING' ? { retryAfterSeconds } : {}),
          },
        });
      } catch (err) {
        console.warn('[verify] JekoPay lookup failed:', err);
      }
    }

    return res.status(200).json({
      success: true,
      transaction: { reference: refParam, status: 'PENDING' },
    });
  }

  // ==========================================================================
  // 10. Preview Confirmation (disabled automatically in production/live mode)
  // ==========================================================================
  if (route === 'confirm-preview' || route === 'order') {
    if (req.method !== 'POST') {
      return res.status(405).json({ success: false, error: 'Méthode non autorisée.' });
    }
    return res.status(403).json({
      success: false,
      error: 'Mode réel strict actif : la validation passe uniquement par la confirmation sécurisée du prestataire de paiement JekoPay.',
    });
  }

  // ==========================================================================
  // 11. Concert Orders Persistence + Resend Ticket Email (Vercel Serverless)
  // ==========================================================================
  if (route === 'orders') {
    if (req.method !== 'POST') {
      return res.status(405).json({ success: false, error: 'Méthode non autorisée.' });
    }
    if (!db) {
      return res.status(503).json({ success: false, error: 'Enregistrement sécurisé indisponible. La commande n’a pas été créée.' });
    }

    try {
      const { parsed: order } = parseJsonBody(req);
      if (!order?.eventId || !EMAIL_REGEX.test(String(order.customerEmail || ''))) {
        return res.status(400).json({ success: false, error: 'Données de commande invalides.' });
      }

      const auth = await getAuthenticatedUser(req);
      if (!auth?.user?.email || !auth.user.id) {
        return res.status(401).json({ success: false, error: 'Session utilisateur requise.' });
      }

      // Les promotions doivent être validées côté serveur. Ne jamais accepter une remise
      // fournie uniquement par le navigateur dans le tunnel serverless.
      if (order.flashSaleId) {
        return res.status(409).json({
          success: false,
          error: 'Cette offre promotionnelle doit être vérifiée par le service de réservation. Réessaie sans cette offre ou contacte l’assistance.',
        });
      }

      const tickets = Array.isArray(order.tickets) ? order.tickets : [];
      const quantity = Number(order.quantity);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100 || tickets.length !== quantity) {
        return res.status(400).json({ success: false, error: 'Le nombre de billets demandé est invalide.' });
      }

      // Prix, nom, date et lieu sont lus depuis la fiche événement Supabase,
      // jamais depuis les valeurs envoyées par le navigateur.
      const { data: event, error: eventError } = await db
        .from('events')
        .select('*')
        .eq('id', String(order.eventId))
        .maybeSingle();
      if (eventError) {
        console.error('[orders] Event lookup failed:', eventError.message);
        return res.status(503).json({ success: false, error: 'Impossible de vérifier les tarifs de cet événement.' });
      }
      if (!event) return res.status(404).json({ success: false, error: 'Événement introuvable ou indisponible.' });

      const categories = Array.isArray(event.categories) ? event.categories : [];
      const categoryById = new Map(categories.map((category: any) => [String(category.id), category]));
      const counts = new Map<string, number>();
      for (const ticket of tickets) {
        const categoryId = String(ticket?.categoryId || '').trim();
        if (!categoryId || !categoryById.has(categoryId)) {
          return res.status(400).json({ success: false, error: 'Une catégorie de billet ne correspond pas à cet événement.' });
        }
        if (ticket?.eventId && String(ticket.eventId) !== String(event.id)) {
          return res.status(400).json({ success: false, error: 'Un billet de la commande cible un autre événement.' });
        }
        counts.set(categoryId, (counts.get(categoryId) || 0) + 1);
      }

      let authoritativeTotal = 0;
      let primaryCategory: any = null;
      const categoryNames: string[] = [];
      for (const [categoryId, count] of counts.entries()) {
        const category: any = categoryById.get(categoryId);
        const price = Number(category?.price);
        const quota = Number(category?.quota);
        const sold = Number(category?.sold || 0);
        if (!Number.isFinite(price) || price <= 0) {
          return res.status(409).json({ success: false, error: 'Le tarif de cette catégorie n’est pas configuré correctement.' });
        }
        if (!Number.isFinite(quota) || quota <= 0 || !Number.isFinite(sold) || sold + count > quota) {
          return res.status(409).json({ success: false, error: `La catégorie ${String(category.name || 'sélectionnée')} n’a plus assez de billets disponibles.` });
        }
        authoritativeTotal += price * count;
        if (!primaryCategory) primaryCategory = category;
        categoryNames.push(String(category.name || 'Billet'));
      }
      if (!Number.isFinite(authoritativeTotal) || authoritativeTotal <= 0) {
        return res.status(400).json({ success: false, error: 'Montant de commande invalide.' });
      }

      const verifiedEmail = auth.user.email.trim().toLowerCase();
      const contactEmail = String(order.customerEmail).trim().toLowerCase();
      const cleanName = String(order.customerName || 'Client').trim().slice(0, 120) || 'Client';
      const orderId = crypto.randomUUID();
      const reference = `LMR-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
      const now = new Date().toISOString();
      const eventTitle = String(event.title || 'Concert LUMAREEL');
      const eventDate = String(event.date || '');
      const eventVenue = String(event.venue || event.address || '');
      const weightedUnitPrice = Math.round(authoritativeTotal / quantity);

      const { error: orderError } = await db.from('orders').insert({
        id: orderId,
        reference,
        customer_id: auth.user.id,
        customer_name: cleanName,
        customer_email: verifiedEmail,
        contact_email: contactEmail,
        customer_phone: String(order.customerPhone || '').slice(0, 40) || null,
        event_id: String(event.id),
        event_title: eventTitle,
        event_date: eventDate,
        event_venue: eventVenue,
        category_id: String(primaryCategory.id),
        category_name: categoryNames.length > 1 ? categoryNames.join(' + ') : String(primaryCategory.name || 'Standard'),
        quantity,
        unit_price: weightedUnitPrice,
        total_amount: authoritativeTotal,
        currency: 'FCFA',
        payment_status: 'pending',
        payment_provider: 'jekopay',
        payment_ref: reference,
        created_at: now,
        paid_at: null,
      });
      if (orderError) {
        console.error('[orders] Pending order insert failed:', orderError.message);
        return res.status(503).json({ success: false, error: 'La commande n’a pas pu être enregistrée. Aucun paiement n’a été lancé.' });
      }

      // Réservation transactionnelle : le RPC verrouille l'événement et tient
      // compte des ventes ainsi que des autres commandes en cours de paiement.
      const reservationQuantities = Array.from(counts.entries()).map(([categoryId, count]) => ({
        category_id: categoryId,
        quantity: count,
      }));
      const { error: reservationError } = await db.rpc('reserve_lumareel_ticket_inventory', {
        p_event_id: String(event.id),
        p_order_id: orderId,
        p_quantities: reservationQuantities,
        p_hold_minutes: 30,
      });
      if (reservationError) {
        console.warn('[orders] Inventory reservation rejected:', reservationError.code, reservationError.message);
        await db.from('orders').delete().eq('id', orderId).eq('customer_id', auth.user.id);
        return res.status(reservationError.code === 'P0001' ? 409 : 503).json({
          success: false,
          error: reservationError.code === 'P0001'
            ? 'Cette catégorie vient d’être épuisée ou les dernières places sont en cours de réservation. Actualise les disponibilités.'
            : 'Impossible de réserver les places pour le moment. Aucun paiement n’a été lancé.',
        });
      }

      const artistCode = String(event.artist || eventTitle).replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase() || 'LMR';
      const ticketRows = tickets.map((ticket: any) => {
        const category: any = categoryById.get(String(ticket.categoryId));
        return {
          id: crypto.randomUUID(),
          order_id: orderId,
          order_ref: reference,
          event_id: String(event.id),
          event_title: eventTitle,
          event_date: eventDate,
          event_time: String(event.time || ''),
          event_venue: eventVenue,
          category_id: String(category.id),
          category_name: String(category.name || 'Standard'),
          serial_number: `LMR-${new Date().getFullYear()}-${artistCode}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
          token: `LMR-TKT-${crypto.randomBytes(32).toString('hex').toUpperCase()}`,
          holder_name: String(ticket.holderName || cleanName).trim().slice(0, 120),
          holder_email: verifiedEmail,
          status: 'cancelled',
          issued_at: now,
        };
      });
      const { error: ticketsError } = await db.from('tickets').insert(ticketRows);
      if (ticketsError) {
        console.error('[orders] Pending ticket insert failed:', ticketsError.message);
        await db.from('orders').delete().eq('id', orderId).eq('customer_id', auth.user.id);
        return res.status(503).json({ success: false, error: 'Les billets n’ont pas pu être préparés. Aucun paiement ne doit être effectué.' });
      }

      return res.status(201).json({
        success: true,
        orderId,
        reference,
        totalAmount: authoritativeTotal,
        quantity,
        currency: 'FCFA',
        email: { sent: false, provider: 'none' },
      });
    } catch (error: any) {
      console.error('[orders] Failed to create pending order:', error?.message || error);
      return res.status(500).json({ success: false, error: 'Erreur lors de la création de la commande.' });
    }
  }

  // ==========================================================================
  // 12. Customer Orders Lookup (strictly JWT-authenticated)
  // ==========================================================================
  if (route === 'customer-orders') {
    const auth = await getAuthenticatedUser(req);
    if (!auth?.user?.email) {
      return res.status(401).json({ success: false, error: 'Authentification requise.', orders: [] });
    }
    if (!db) return res.status(503).json({ success: false, error: 'Service de commandes indisponible. Réessaie plus tard.', orders: [] });
    try {
      const normalizedAuthEmail = auth.user.email.trim().toLowerCase();
      const { data: ordersData, error: ordersError } = await db.from('orders').select('*')
        .eq('customer_id', auth.user.id).eq('payment_status', 'completed')
        .order('created_at', { ascending: false });
      if (ordersError) {
        console.error('[customer-orders] order lookup failed:', ordersError.message);
        return res.status(503).json({ success: false, error: 'Impossible de charger les commandes.', orders: [] });
      }
      const safeOrders = ordersData || [];
      const orderIds = safeOrders.map((order: any) => order.id);
      const { data: ticketsData, error: ticketsError } = orderIds.length
        ? await db.from('tickets').select('*').in('order_id', orderIds)
        : { data: [] as any[], error: null };
      if (ticketsError) {
        console.error('[customer-orders] ticket lookup failed:', ticketsError.message);
        return res.status(503).json({ success: false, error: 'Impossible de charger les billets.', orders: [] });
      }
      // Filtrer strictement les billets rattachés aux commandes d'origine par titulaire :
      // un billet transféré et réémis au nom d'un autre destinataire ne doit plus jamais
      // apparaître dans les billets actifs de l'expéditeur (seul son ancien billet 'cancelled' reste en historique transféré).
      const ownedTicketsData = (ticketsData || []).filter((ticket: any) => {
        const holderEmail = String(ticket.holder_email || '').trim().toLowerCase();
        return !holderEmail || holderEmail === normalizedAuthEmail;
      });
      // Les billets transférés reçus sont récupérés par titulaire pour apparaître chez le destinataire.
      const { data: heldTicketsData, error: heldTicketsError } = await db.from('tickets').select('*')
        .eq('holder_email', normalizedAuthEmail).in('status', ['valid', 'used']);
      if (heldTicketsError) {
        console.error('[customer-orders] transferred ticket lookup failed:', heldTicketsError.message);
        return res.status(503).json({ success: false, error: 'Impossible de charger les billets transférés.', orders: [] });
      }

      const orders = safeOrders.map((row: any) => ({
        id: row.id, reference: row.reference, customerId: row.customer_id,
        customerName: row.customer_name, customerEmail: row.customer_email,
        customerPhone: row.customer_phone, eventId: row.event_id,
        eventTitle: row.event_title, eventDate: row.event_date, eventVenue: row.event_venue,
        categoryId: row.category_id, categoryName: row.category_name, quantity: row.quantity,
        unitPrice: Number(row.unit_price), totalAmount: Number(row.total_amount),
        currency: row.currency || 'FCFA', paymentStatus: row.payment_status,
        paymentProvider: row.payment_provider, paymentRef: row.payment_ref,
        createdAt: row.created_at, paidAt: row.paid_at,
        tickets: ownedTicketsData.filter((ticket: any) => ticket.order_id === row.id).map((ticket: any) => ({
          id: ticket.id, orderId: ticket.order_id, orderRef: ticket.order_ref,
          eventId: ticket.event_id, eventTitle: ticket.event_title, eventDate: ticket.event_date,
          eventTime: ticket.event_time, eventVenue: ticket.event_venue,
          categoryId: ticket.category_id, categoryName: ticket.category_name,
          serialNumber: ticket.serial_number, token: ticket.token, holderName: ticket.holder_name,
          holderEmail: ticket.holder_email, status: ticket.status, issuedAt: ticket.issued_at,
        })),
      }));
      const ownedTicketIds = new Set(ownedTicketsData.map((ticket: any) => ticket.id));
      const incomingTransferOrders = (heldTicketsData || [])
        .filter((ticket: any) => !ownedTicketIds.has(ticket.id))
        .map((ticket: any) => ({
          id: `transfer_${ticket.id}`, reference: ticket.order_ref || ticket.serial_number,
          customerId: auth.user.id, customerName: ticket.holder_name || auth.user.email,
          customerEmail: auth.user.email, customerPhone: '', eventId: ticket.event_id,
          eventTitle: ticket.event_title, eventDate: ticket.event_date, eventVenue: ticket.event_venue,
          categoryId: ticket.category_id, categoryName: ticket.category_name, quantity: 1,
          unitPrice: 0, totalAmount: 0, currency: 'FCFA', paymentStatus: 'completed',
          paymentProvider: 'transfer', paymentRef: ticket.order_ref || ticket.serial_number,
          createdAt: ticket.issued_at, paidAt: ticket.issued_at,
          tickets: [{
            id: ticket.id, orderId: ticket.order_id, orderRef: ticket.order_ref,
            eventId: ticket.event_id, eventTitle: ticket.event_title, eventDate: ticket.event_date,
            eventTime: ticket.event_time, eventVenue: ticket.event_venue,
            categoryId: ticket.category_id, categoryName: ticket.category_name,
            serialNumber: ticket.serial_number, token: ticket.token, holderName: ticket.holder_name,
            holderEmail: ticket.holder_email, status: ticket.status, issuedAt: ticket.issued_at,
          }],
        }));
      return res.status(200).json({ success: true, orders: [...incomingTransferOrders, ...orders] });
    } catch (error: any) {
      console.error('[customer-orders] failed:', error?.message || error);
      return res.status(200).json({ success: true, orders: [] });
    }
  }

  if (route === 'resend-transfer-email') {
    if (req.method !== 'POST') return res.status(405).json({ success: false, error: 'Méthode non autorisée.' });
    const auth = await getAuthenticatedUser(req);
    if (!auth?.user?.email) return res.status(401).json({ success: false, error: 'Authentification requise.' });
    if (!db) return res.status(503).json({ success: false, error: 'Base Supabase indisponible.' });
    try {
      const { parsed: body } = parseJsonBody(req);
      const ticketId = String(body.ticketId || '').trim();
      if (!ticketId) return res.status(400).json({ success: false, error: 'Billet requis.' });
      const { data: ticket, error } = await db.from('tickets').select('*').eq('id', ticketId).maybeSingle();
      if (error) throw error;
      if (!ticket || String(ticket.holder_email || '').trim().toLowerCase() !== auth.user.email.trim().toLowerCase()) {
        return res.status(404).json({ success: false, error: 'Billet introuvable dans ce compte.' });
      }
      if (ticket.status !== 'valid' || !String(ticket.serial_number || '').includes('-TRF-')) {
        return res.status(409).json({ success: false, error: 'Seul un billet transféré actif peut recevoir un nouvel e-mail.' });
      }
      const result = await sendTicketTransferEmail({
        to: ticket.holder_email,
        recipientName: ticket.holder_name || auth.user.email,
        senderName: 'LUMAREEL CO.',
        eventTitle: ticket.event_title,
        eventDate: ticket.event_date,
        eventVenue: ticket.event_venue,
        categoryName: ticket.category_name,
        serialNumber: ticket.serial_number,
        ticketToken: ticket.token,
        db,
      });
      return res.status(result.sent ? 200 : 502).json({ success: result.sent, emailSent: result.sent, error: result.sent ? undefined : (result.reason || 'Le renvoi du billet a échoué.') });
    } catch (error: any) {
      console.error('[ticket-transfer] resend failed:', error?.message || error);
      return res.status(500).json({ success: false, error: error?.message || 'Impossible de renvoyer le billet.' });
    }
  }

  if (route === 'transfer-ticket') {
    if (req.method !== 'POST') {
      return res.status(405).json({ success: false, error: 'Méthode non autorisée.' });
    }
    try {
      const { parsed: body } = parseJsonBody(req);
      const { ticketId, recipientName } = body;
      const recipientIdentifier = String(body.recipientIdentifier || body.recipientEmail || '').trim().toLowerCase().replace(/^@/, '');
      const isRecipientEmail = EMAIL_REGEX.test(recipientIdentifier);
      const isRecipientUsername = /^(?=.{3,20}$)[a-z0-9](?:[a-z0-9._]*[a-z0-9_])?$/.test(recipientIdentifier) &&
        !recipientIdentifier.includes('..') &&
        !['admin','administrator','lumareel','support','help','security','official','staff','moderator','root','system','null','undefined'].includes(recipientIdentifier);

      if (!ticketId || !recipientName || (!isRecipientEmail && !isRecipientUsername)) {
        return res.status(400).json({
          success: false,
          error: 'Billet, nom et e-mail ou nom d’utilisateur valide du destinataire requis.',
        });
      }

      const auth = await getAuthenticatedUser(req);
      if (!auth?.user?.email) {
        return res.status(401).json({ success: false, error: 'Session utilisateur authentifiée requise pour transférer un billet.' });
      }
      const resolvedSenderEmail = auth.user.email.trim().toLowerCase();

      if (!db) {
        return res.status(503).json({
          success: false,
          error: 'Base Supabase serveur requise (SUPABASE_SERVICE_ROLE_KEY) pour transférer un billet.',
        });
      }

      const { data: ticket } = await db
        .from('tickets')
        .select('*')
        .eq('id', String(ticketId))
        .maybeSingle();

      if (!ticket) {
        return res.status(404).json({ success: false, error: 'Billet introuvable.' });
      }
      if (String(ticket.holder_email || '').trim().toLowerCase() !== resolvedSenderEmail) {
        return res.status(403).json({ success: false, error: 'Ce billet ne vous appartient pas.' });
      }
      if (ticket.status !== 'valid') {
        return res.status(400).json({ success: false, error: 'Ce billet a déjà été utilisé ou transféré.' });
      }

      let cleanRecipientEmail = recipientIdentifier;
      if (isRecipientUsername) {
        const { data: recipientUser, error: recipientLookupError } = await db
          .from('users')
          .select('id,email,username')
          .eq('username', recipientIdentifier)
          .maybeSingle();
        if (recipientLookupError) throw recipientLookupError;
        if (!recipientUser?.email) {
          return res.status(404).json({ success: false, error: 'Aucun compte LUMAREEL ne correspond à ce nom d’utilisateur.' });
        }
        if (String(recipientUser.email).trim().toLowerCase() === resolvedSenderEmail) {
          return res.status(400).json({ success: false, error: 'Tu ne peux pas transférer un billet vers ton propre compte.' });
        }
        cleanRecipientEmail = String(recipientUser.email).trim().toLowerCase();
      } else if (cleanRecipientEmail === resolvedSenderEmail) {
        return res.status(400).json({ success: false, error: 'Tu ne peux pas transférer un billet vers ton propre compte.' });
      }

      if (!(await isDeliverableEmailAddress(cleanRecipientEmail))) {
        return res.status(400).json({
          success: false,
          error: 'Adresse e-mail invalide ou domaine sans serveur de réception vérifiable. Vérifie chaque caractère avant de confirmer le transfert.',
        });
      }

      const cleanRecipientName = String(recipientName).trim();
      const newTicketId = `tkt_${crypto.randomBytes(6).toString('hex')}`;
      const newToken = `LMR-TKT-${crypto.randomBytes(12).toString('hex').toUpperCase()}`;
      const newSerial = `${ticket.serial_number}-TRF-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

      // Révoquer l'ancien billet et créer le nouveau dans une seule transaction Postgres.
      const { data: transferResult, error: transferErr } = await db.rpc('transfer_lumareel_ticket', {
        p_ticket_id: String(ticket.id),
        p_sender_email: resolvedSenderEmail,
        p_recipient_name: cleanRecipientName,
        p_recipient_email: cleanRecipientEmail,
        p_new_ticket_id: newTicketId,
        p_new_token: newToken,
        p_new_serial: newSerial,
      });

      if (transferErr || !transferResult?.ticket) {
        console.error('[ticket-transfer] atomic RPC failed:', transferErr?.message);
        const conflict = /déjà|appartient|introuvable|état/i.test(String(transferErr?.message || ''));
        return res.status(conflict ? 409 : 500).json({
          success: false,
          error: transferErr?.message || 'Impossible de finaliser le transfert du billet.',
        });
      }

      const createdTicket = transferResult.ticket;

      // L'émission du nouveau billet est déjà validée en base : une panne e-mail
      // ne doit jamais faire croire que le transfert a échoué ni provoquer un second transfert.
      let recipientEmailResult: any = null;
      let senderEmailResult: any = null;
      try {
        recipientEmailResult = await sendTicketTransferEmail({
          to: cleanRecipientEmail,
          recipientName: cleanRecipientName,
          senderName: ticket.holder_name || resolvedSenderEmail,
          eventTitle: ticket.event_title,
          eventDate: ticket.event_date,
          eventVenue: ticket.event_venue,
          categoryName: ticket.category_name,
          serialNumber: newSerial,
          ticketToken: newToken,
          db,
        });
      } catch (emailError: any) {
        console.error('[ticket-transfer] recipient email failed after transfer:', emailError?.message || emailError);
      }

      const senderEmail = String(ticket.holder_email || resolvedSenderEmail || '').trim().toLowerCase();
      if (senderEmail && senderEmail !== cleanRecipientEmail) {
        try {
          senderEmailResult = await sendTicketTransferSenderNoticeEmail({
            to: senderEmail,
            senderName: ticket.holder_name || resolvedSenderEmail,
            recipientName: cleanRecipientName,
            recipientEmail: cleanRecipientEmail,
            eventTitle: ticket.event_title,
            serialNumber: ticket.serial_number,
            db,
          });
        } catch (emailError: any) {
          console.error('[ticket-transfer] sender notice failed after transfer:', emailError?.message || emailError);
        }
      }

      return res.status(200).json({
        success: true,
        emailSent: Boolean(recipientEmailResult?.sent),
        emailWarning: recipientEmailResult?.sent ? undefined : (recipientEmailResult?.reason || 'Le transfert est effectué, mais l’e-mail du destinataire n’a pas été envoyé. Un renvoi est nécessaire.'),
        transferToken: newToken,
        revokedTicketId: transferResult.revokedTicketId || ticket.id,
        ticket: {
          id: createdTicket.id,
          serialNumber: createdTicket.serial_number,
          token: createdTicket.token,
          holderName: createdTicket.holder_name,
          holderEmail: createdTicket.holder_email,
          status: createdTicket.status,
        },
      });
    } catch (error: any) {
      return res.status(500).json({ success: false, error: error?.message || 'Échec du transfert.' });
    }
  }

  return res.status(404).json({ success: false, error: 'Route de paiement introuvable.' });
}

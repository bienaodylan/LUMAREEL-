import { createClient, SupabaseClient } from '@supabase/supabase-js';
import type { ArchiveProduction, ConcertEvent, Order, PlatformSettings, Ticket, User } from '../types';
import { db, isAdminEmail } from './db';

export interface SupabaseBackendConfig {
  url: string;
  anonKey: string;
  serviceKey: string;
}

export interface SupabaseHealthStatus {
  configured: boolean;
  serviceConfigured: boolean;
  connected: boolean;
  authConnected: boolean;
  dbConnected: boolean;
  authLatencyMs?: number;
  dbLatencyMs?: number;
  latencyMs?: number;
  authError?: string;
  dbError?: string;
  error?: string;
}

function isPlaceholderSupabaseUrl(value: string): boolean {
  const clean = value.trim().toLowerCase();
  if (!clean) return true;
  if (!clean.startsWith('https://')) return true;
  if (
    clean.includes('your-project-id') ||
    clean.includes('placeholder') ||
    clean.includes('example.com') ||
    clean.includes('<') ||
    clean.includes('>')
  ) {
    return true;
  }
  try {
    const parsed = new URL(clean);
    return !parsed.hostname || !parsed.hostname.includes('.');
  } catch {
    return true;
  }
}

function isPlaceholderSupabaseKey(value: string): boolean {
  const clean = value.trim();
  if (!clean || clean.length < 25) return true;
  const lower = clean.toLowerCase();
  if (
    clean.endsWith('...') ||
    clean.includes('...') ||
    lower.includes('your-anon-key') ||
    lower.includes('your_anon_key') ||
    lower.includes('your-service-role') ||
    lower.includes('placeholder') ||
    clean.includes('<') ||
    clean.includes('>')
  ) {
    return true;
  }
  return false;
}

function isSecretSupabaseKey(value: string): boolean {
  const clean = value.trim();
  if (!clean) return false;
  if (clean.startsWith('sb_secret_')) return true;
  try {
    const parts = clean.split('.');
    if (parts.length === 3) {
      const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
      const payload = JSON.parse(Buffer.from(padded, 'base64').toString('utf8'));
      if (payload?.role === 'service_role') return true;
    }
  } catch {
    // Not a standard JWT
  }
  return false;
}

function pickFirstValidUrl(candidates: Array<string | undefined>): string {
  for (const raw of candidates) {
    const clean = String(raw || '').trim().replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, '');
    if (clean && !isPlaceholderSupabaseUrl(clean)) {
      return clean;
    }
  }
  return '';
}

function pickFirstValidPublicKey(candidates: Array<string | undefined>): string {
  for (const raw of candidates) {
    const clean = String(raw || '').trim();
    if (clean && !isPlaceholderSupabaseKey(clean) && !isSecretSupabaseKey(clean)) {
      return clean;
    }
  }
  return '';
}

function pickFirstValidServiceKey(candidates: Array<string | undefined>): string {
  for (const raw of candidates) {
    const clean = String(raw || '').trim();
    if (clean && !isPlaceholderSupabaseKey(clean)) {
      return clean;
    }
  }
  return '';
}

export function getSupabaseBackendConfig(): SupabaseBackendConfig {
  const url = pickFirstValidUrl([
    process.env.VITE_SUPABASE_URL,
    process.env.SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_URL,
  ]);
  const anonKey = pickFirstValidPublicKey([
    process.env.VITE_SUPABASE_ANON_KEY,
    process.env.SUPABASE_ANON_KEY,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    process.env.SUPABASE_PUBLISHABLE_KEY,
  ]);
  const serviceKey = pickFirstValidServiceKey([
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    process.env.SUPABASE_SECRET_KEY,
    process.env.SUPABASE_SERVICE_KEY,
  ]);
  return { url, anonKey, serviceKey };
}

export function getPublicSupabaseClientConfig(): {
  configured: boolean;
  supabaseUrl: string;
  supabaseAnonKey: string;
} {
  const { url, anonKey } = getSupabaseBackendConfig();
  const configured = Boolean(url && anonKey);
  return {
    configured,
    supabaseUrl: configured ? url : '',
    supabaseAnonKey: configured ? anonKey : '',
  };
}

export function getSupabaseAdminClient(): SupabaseClient | null {
  const { url, serviceKey } = getSupabaseBackendConfig();
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function getSupabaseReadClient(): SupabaseClient | null {
  const { url, anonKey, serviceKey } = getSupabaseBackendConfig();
  const key = serviceKey || anonKey;
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function checkSupabaseHealth(): Promise<SupabaseHealthStatus> {
  const { url, anonKey, serviceKey } = getSupabaseBackendConfig();
  const configured = Boolean(url && (serviceKey || anonKey));
  const serviceConfigured = Boolean(url && serviceKey);
  if (!configured) {
    return {
      configured: false,
      serviceConfigured: false,
      connected: false,
      authConnected: false,
      dbConnected: false,
      error: 'Variables Supabase non renseignées sur le serveur.',
    };
  }

  const client = getSupabaseReadClient();
  if (!client) {
    return {
      configured,
      serviceConfigured,
      connected: false,
      authConnected: false,
      dbConnected: false,
      error: 'Client Supabase indisponible.',
    };
  }

  const apiKey = serviceKey || anonKey;
  const startedAt = Date.now();

  // Probe 1: Supabase Auth service heartbeat (/auth/v1/health)
  const checkAuth = async (): Promise<{ ok: boolean; latencyMs: number; error?: string }> => {
    const t0 = Date.now();
    try {
      const res = await fetch(`${url}/auth/v1/health`, {
        headers: { apikey: apiKey },
        signal: AbortSignal.timeout(5000),
      });
      const latencyMs = Date.now() - t0;
      if (!res.ok) {
        return { ok: false, latencyMs, error: `Auth HTTP ${res.status}` };
      }
      return { ok: true, latencyMs };
    } catch (err: any) {
      return {
        ok: false,
        latencyMs: Date.now() - t0,
        error: err?.message || 'Supabase Auth inaccessible.',
      };
    }
  };

  // Probe 2: Supabase Database PostgREST heartbeat
  const checkDb = async (): Promise<{ ok: boolean; latencyMs: number; error?: string }> => {
    const t0 = Date.now();
    try {
      const queryPromise = client.from('events').select('id').limit(1);
      const timeoutPromise = new Promise<{ error: { message: string } }>((resolve) =>
        setTimeout(() => resolve({ error: { message: 'Délai dépassé (5 s)' } }), 5000)
      );
      const result = (await Promise.race([queryPromise, timeoutPromise])) as any;
      const latencyMs = Date.now() - t0;
      if (result?.error) {
        return { ok: false, latencyMs, error: result.error.message || 'Erreur base de données.' };
      }
      return { ok: true, latencyMs };
    } catch (err: any) {
      return {
        ok: false,
        latencyMs: Date.now() - t0,
        error: err?.message || 'Erreur réseau base de données.',
      };
    }
  };

  const [authProbe, dbProbe] = await Promise.all([checkAuth(), checkDb()]);
  const latencyMs = Date.now() - startedAt;
  const connected = authProbe.ok && dbProbe.ok;

  return {
    configured,
    serviceConfigured,
    connected,
    authConnected: authProbe.ok,
    dbConnected: dbProbe.ok,
    authLatencyMs: authProbe.latencyMs,
    dbLatencyMs: dbProbe.latencyMs,
    latencyMs,
    authError: authProbe.error,
    dbError: dbProbe.error,
    error: !connected ? dbProbe.error || authProbe.error : undefined,
  };
}

function mapSupabaseRowToEvent(row: any): ConcertEvent {
  return {
    id: String(row.id),
    slug: String(row.slug || row.id),
    title: String(row.title || 'Événement LUMAREEL'),
    subtitle: String(row.subtitle || ''),
    artist: String(row.artist || ''),
    date: String(row.date || ''),
    time: String(row.time || '20:00'),
    doorsOpen: String(row.doors_open || '19:00'),
    venue: String(row.venue || ''),
    city: String(row.city || 'Abidjan'),
    country: String(row.country || 'Côte d’Ivoire'),
    address: String(row.address || ''),
    description: String(row.description || ''),
    artistPortrait: String(row.artist_portrait || ''),
    officialPoster: String(row.official_poster || ''),
    bannerImage: String(row.banner_image || ''),
    coverImage: String(row.cover_image || ''),
    status: row.status || 'published',
    isFeatured: Boolean(row.is_featured),
    organizerType: row.organizer_type || 'lumareel',
    organizerName: String(row.organizer_name || 'LUMAREEL CO.'),
    organizerId: row.organizer_id || undefined,
    genre: String(row.genre || 'Concert Live'),
    platformFeePercent: row.platform_fee_percent != null ? Number(row.platform_fee_percent) : 0,
    infoline: String(row.infoline || '+225 01 53 508 210'),
    categories: Array.isArray(row.categories) ? row.categories : [],
  };
}

function mapEventToSupabaseRow(event: ConcertEvent): Record<string, any> {
  return {
    id: event.id,
    slug: event.slug,
    title: event.title,
    subtitle: event.subtitle || '',
    artist: event.artist,
    date: event.date,
    time: event.time,
    doors_open: event.doorsOpen,
    venue: event.venue,
    city: event.city,
    country: event.country,
    address: event.address || '',
    description: event.description || '',
    artist_portrait: event.artistPortrait || '',
    official_poster: event.officialPoster || '',
    banner_image: event.bannerImage || '',
    cover_image: event.coverImage || '',
    status: event.status,
    is_featured: Boolean(event.isFeatured),
    organizer_type: event.organizerType || 'lumareel',
    organizer_name: event.organizerName || 'LUMAREEL CO.',
    organizer_id: event.organizerId || null,
    genre: event.genre || 'Concert Live',
    platform_fee_percent: Number(event.platformFeePercent || 0),
    infoline: event.infoline || '+225 01 53 508 210',
    categories: (event.categories || []).map(({ ticketImageFile, ...cat }: any) => cat),
    updated_at: new Date().toISOString(),
  };
}

function mapSupabaseRowToArchive(row: any): ArchiveProduction {
  return {
    id: String(row.id),
    title: String(row.title || ''),
    year: String(row.year || '2026'),
    date: String(row.date || ''),
    city: String(row.city || 'Abidjan'),
    country: String(row.country || 'Côte d’Ivoire'),
    venue: String(row.venue || ''),
    artists: Array.isArray(row.artists) ? row.artists : [],
    coverImage: String(row.cover_image || ''),
    description: String(row.description || ''),
    youtubeUrl: String(row.youtube_url || ''),
    youtubeEmbedUrl: String(row.youtube_embed_url || ''),
    duration: String(row.duration || 'Live HD'),
    photos: Array.isArray(row.photos) ? row.photos : [],
    isPublished: row.is_published !== false,
    orderIndex: Number(row.order_index || 1),
  };
}

function mapArchiveToSupabaseRow(archive: ArchiveProduction): Record<string, any> {
  return {
    id: archive.id,
    title: archive.title,
    year: archive.year,
    date: archive.date || '',
    city: archive.city,
    country: archive.country,
    venue: archive.venue,
    artists: Array.isArray(archive.artists) ? archive.artists : [],
    cover_image: archive.coverImage,
    description: archive.description || '',
    youtube_url: archive.youtubeUrl || '',
    youtube_embed_url: archive.youtubeEmbedUrl || '',
    duration: archive.duration || 'Live HD',
    photos: Array.isArray(archive.photos) ? archive.photos : [],
    is_published: archive.isPublished !== false,
    order_index: Number(archive.orderIndex || 1),
    updated_at: new Date().toISOString(),
  };
}

export async function syncEventToSupabase(event: ConcertEvent): Promise<boolean> {
  const client = getSupabaseAdminClient();
  if (!client) return false;
  try {
    const { error } = await client.from('events').upsert(mapEventToSupabaseRow(event), { onConflict: 'id' });
    if (error) {
      console.warn('[Supabase Backend] syncEventToSupabase error:', error.message);
      return false;
    }
    return true;
  } catch (err: any) {
    console.warn('[Supabase Backend] syncEventToSupabase failed:', err?.message || err);
    return false;
  }
}

export async function deleteEventFromSupabase(eventId: string): Promise<boolean> {
  const client = getSupabaseAdminClient();
  if (!client) return false;
  try {
    const { error } = await client.from('events').delete().eq('id', eventId);
    if (error) {
      console.warn('[Supabase Backend] deleteEventFromSupabase error:', error.message);
      return false;
    }
    return true;
  } catch (err: any) {
    console.warn('[Supabase Backend] deleteEventFromSupabase failed:', err?.message || err);
    return false;
  }
}

export async function syncArchiveToSupabase(archive: ArchiveProduction): Promise<boolean> {
  const client = getSupabaseAdminClient();
  if (!client) return false;
  try {
    const { error } = await client.from('archives').upsert(mapArchiveToSupabaseRow(archive), { onConflict: 'id' });
    if (error) {
      console.warn('[Supabase Backend] syncArchiveToSupabase error:', error.message);
      return false;
    }
    return true;
  } catch (err: any) {
    console.warn('[Supabase Backend] syncArchiveToSupabase failed:', err?.message || err);
    return false;
  }
}

export async function deleteArchiveFromSupabase(archiveId: string): Promise<boolean> {
  const client = getSupabaseAdminClient();
  if (!client) return false;
  try {
    const { error } = await client.from('archives').delete().eq('id', archiveId);
    if (error) {
      console.warn('[Supabase Backend] deleteArchiveFromSupabase error:', error.message);
      return false;
    }
    return true;
  } catch (err: any) {
    console.warn('[Supabase Backend] deleteArchiveFromSupabase failed:', err?.message || err);
    return false;
  }
}

export async function syncSettingsToSupabase(settings: PlatformSettings): Promise<boolean> {
  const client = getSupabaseAdminClient();
  if (!client) return false;
  try {
    const { error } = await client.from('platform_settings').upsert(
      {
        id: 1,
        platform_name: settings.platformName || 'LUMAREEL',
        tagline: settings.tagline || 'CO.',
        logo_monogram: settings.logoMonogram || 'LR',
        logo_url: settings.logoUrl || '',
        currency: settings.currency || 'FCFA',
        infoline: settings.infoline || '+225 01 53 508 210',
        gate_token: settings.gateToken || 'VIGILE_AUTH_LMR_2026',
        github_repo_url: settings.githubRepoUrl || '',
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' }
    );
    if (error) {
      console.warn('[Supabase Backend] syncSettingsToSupabase error:', error.message);
      return false;
    }
    return true;
  } catch (err: any) {
    console.warn('[Supabase Backend] syncSettingsToSupabase failed:', err?.message || err);
    return false;
  }
}

export async function syncOrderAndTicketsToSupabase(order: Order, tickets: Ticket[] = []): Promise<boolean> {
  const client = getSupabaseAdminClient();
  if (!client) return false;
  try {
    const { error: orderErr } = await client.from('orders').upsert(
      {
        id: order.id,
        reference: order.reference,
        customer_id: order.customerId || 'guest',
        customer_name: order.customerName || 'Client',
        customer_email: String(order.customerEmail || '').toLowerCase(),
        customer_phone: order.customerPhone || null,
        event_id: order.eventId,
        event_title: order.eventTitle,
        event_date: order.eventDate,
        event_venue: order.eventVenue,
        category_id: order.categoryId,
        category_name: order.categoryName,
        quantity: Number(order.quantity || 1),
        unit_price: Number(order.unitPrice || 0),
        total_amount: Number(order.totalAmount || 0),
        currency: order.currency || 'XOF',
        payment_status: order.paymentStatus || 'pending',
        payment_provider: order.paymentProvider || 'jekopay',
        payment_ref: order.paymentRef || order.reference,
        created_at: order.createdAt || new Date().toISOString(),
        paid_at: order.paidAt || null,
      },
      { onConflict: 'id' }
    );
    if (orderErr) {
      console.warn('[Supabase Backend] syncOrderToSupabase error:', orderErr.message);
      return false;
    }

    if (tickets.length > 0) {
      const ticketRows = tickets.map((t) => ({
        id: t.id,
        order_id: t.orderId,
        order_ref: t.orderRef,
        event_id: t.eventId,
        event_title: t.eventTitle,
        event_date: t.eventDate,
        event_time: t.eventTime,
        event_venue: t.eventVenue,
        category_id: t.categoryId,
        category_name: t.categoryName,
        serial_number: t.serialNumber,
        token: t.token,
        holder_name: t.holderName,
        holder_email: String(t.holderEmail || '').toLowerCase(),
        status: t.status || 'valid',
        issued_at: t.issuedAt || new Date().toISOString(),
        checked_in_at: t.checkedInAt || null,
        checked_in_by: t.checkedInBy || null,
      }));
      const { error: tktErr } = await client.from('tickets').upsert(ticketRows, { onConflict: 'id' });
      if (tktErr) {
        console.warn('[Supabase Backend] syncTicketsToSupabase error:', tktErr.message);
      }
    }
    return true;
  } catch (err: any) {
    console.warn('[Supabase Backend] syncOrderAndTicketsToSupabase failed:', err?.message || err);
    return false;
  }
}

export async function listUsersFromSupabase(): Promise<User[]> {
  const client = getSupabaseAdminClient();
  if (!client) return [];
  try {
    const { data, error } = await client
      .from('users')
      .select('id,email,name,username,role,email_verified,created_at')
      .order('created_at', { ascending: false })
      .limit(1000);
    if (error || !Array.isArray(data)) return [];
    return data
      .filter((row: any) => Boolean(row?.email))
      .map((row: any) => {
        const email = String(row.email).trim().toLowerCase();
        return {
          id: String(row.id),
          email,
          name: String(row.name || row.username || email.split('@')[0]),
          username: row.username ? String(row.username) : undefined,
          role: isAdminEmail(email) ? 'super_admin' : (row.role as User['role']) || 'customer',
          emailVerified: Boolean(row.email_verified ?? true),
          createdAt: String(row.created_at || new Date().toISOString()),
        };
      });
  } catch (err: any) {
    console.warn('[Supabase Backend] listUsersFromSupabase failed:', err?.message || err);
    return [];
  }
}

export async function deleteUserFromSupabase(idOrEmail: string): Promise<boolean> {
  const client = getSupabaseAdminClient();
  if (!client || !idOrEmail) return false;
  const clean = idOrEmail.trim().toLowerCase();
  let deleted = false;
  try {
    if (clean.includes('@')) {
      const { data: rows } = await client.from('users').select('id,email').eq('email', clean).limit(5);
      for (const row of rows || []) {
        try {
          await client.auth.admin.deleteUser(row.id);
        } catch {
          // ignore if not in auth.users
        }
        await client.from('users').delete().eq('id', row.id);
        deleted = true;
      }
      const { data: listed } = await client.auth.admin.listUsers({ page: 1, perPage: 1000 });
      for (const au of listed?.users || []) {
        if ((au.email || '').toLowerCase() === clean) {
          await client.auth.admin.deleteUser(au.id);
          await client.from('users').delete().eq('id', au.id);
          deleted = true;
        }
      }
    } else {
      try {
        await client.auth.admin.deleteUser(idOrEmail);
        deleted = true;
      } catch {
        // ignore if id is local usr_...
      }
      const { error } = await client.from('users').delete().eq('id', idOrEmail);
      if (!error) deleted = true;
    }
  } catch (err: any) {
    console.warn('[Supabase Backend] deleteUserFromSupabase failed:', err?.message || err);
  }
  return deleted;
}

export async function hydrateBackendFromSupabase(): Promise<{ hydrated: boolean; counts: Record<string, number> }> {
  const client = getSupabaseAdminClient() || getSupabaseReadClient();
  const counts: Record<string, number> = { events: 0, archives: 0, users: 0, orders: 0 };
  if (!client) {
    return { hydrated: false, counts };
  }

  try {
    // 1. Events
    const { data: eventRows } = await client.from('events').select('*').order('date', { ascending: true });
    if (Array.isArray(eventRows) && eventRows.length > 0) {
      for (const row of eventRows) {
        const evt = mapSupabaseRowToEvent(row);
        db.saveEvent(evt);
        counts.events += 1;
      }
    }

    // 2. Archives
    const { data: archiveRows } = await client.from('archives').select('*').order('order_index', { ascending: true });
    if (Array.isArray(archiveRows) && archiveRows.length > 0) {
      for (const row of archiveRows) {
        db.saveArchive(mapSupabaseRowToArchive(row));
        counts.archives += 1;
      }
    }

    // 3. Platform Settings
    const { data: settingsRow } = await client.from('platform_settings').select('*').eq('id', 1).maybeSingle();
    if (settingsRow) {
      db.updateSettings({
        platformName: settingsRow.platform_name || undefined,
        tagline: settingsRow.tagline || undefined,
        logoMonogram: settingsRow.logo_monogram || undefined,
        logoUrl: settingsRow.logo_url || undefined,
        currency: settingsRow.currency || undefined,
        infoline: settingsRow.infoline || undefined,
        gateToken: settingsRow.gate_token || undefined,
        githubRepoUrl: settingsRow.github_repo_url || undefined,
      });
    }

    // 4. Users & Orders (only when service key is available)
    const adminClient = getSupabaseAdminClient();
    if (adminClient) {
      const supaUsers = await listUsersFromSupabase();
      for (const u of supaUsers) {
        db.upsertExternalUser(u);
        counts.users += 1;
      }

      const { data: orderRows } = await adminClient.from('orders').select('*').order('created_at', { ascending: false }).limit(500);
      const { data: ticketRows } = await adminClient.from('tickets').select('*').limit(2000);
      if (Array.isArray(orderRows) && orderRows.length > 0) {
        const ticketsByOrder = new Map<string, Ticket[]>();
        for (const t of ticketRows || []) {
          const list = ticketsByOrder.get(t.order_id) || [];
          list.push({
            id: String(t.id),
            orderId: String(t.order_id),
            orderRef: String(t.order_ref),
            eventId: String(t.event_id),
            eventTitle: String(t.event_title),
            eventDate: String(t.event_date),
            eventTime: String(t.event_time),
            eventVenue: String(t.event_venue),
            categoryId: String(t.category_id),
            categoryName: String(t.category_name),
            serialNumber: String(t.serial_number),
            token: String(t.token),
            holderName: String(t.holder_name),
            holderEmail: String(t.holder_email),
            status: t.status || 'valid',
            issuedAt: String(t.issued_at || new Date().toISOString()),
            checkedInAt: t.checked_in_at || undefined,
            checkedInBy: t.checked_in_by || undefined,
          });
          ticketsByOrder.set(t.order_id, list);
        }

        for (const o of orderRows) {
          const mappedOrder: Order = {
            id: String(o.id),
            reference: String(o.reference),
            customerId: String(o.customer_id),
            customerName: String(o.customer_name),
            customerEmail: String(o.customer_email).toLowerCase(),
            customerPhone: o.customer_phone || undefined,
            eventId: String(o.event_id),
            eventTitle: String(o.event_title),
            eventDate: String(o.event_date),
            eventVenue: String(o.event_venue),
            categoryId: String(o.category_id),
            categoryName: String(o.category_name),
            quantity: Number(o.quantity || 1),
            unitPrice: Number(o.unit_price || 0),
            totalAmount: Number(o.total_amount || 0),
            currency: String(o.currency || 'XOF'),
            paymentStatus: o.payment_status || 'completed',
            paymentProvider: String(o.payment_provider || 'jekopay'),
            paymentRef: String(o.payment_ref || o.reference),
            createdAt: String(o.created_at || new Date().toISOString()),
            paidAt: o.paid_at || undefined,
            tickets: ticketsByOrder.get(o.id) || [],
          };
          db.hydrateOrderAndTickets(mappedOrder, ticketsByOrder.get(o.id) || []);
          counts.orders += 1;
        }
      }
    }

    console.log('[Supabase Backend] Hydratation démarrée avec succès :', counts);
    return { hydrated: true, counts };
  } catch (err: any) {
    console.warn('[Supabase Backend] Hydratation ignorée (repli local actif) :', err?.message || err);
    return { hydrated: false, counts };
  }
}

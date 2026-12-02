import crypto from 'crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  applyCors,
  getAuthenticatedUser,
  methodNotAllowed,
  requireRole,
  serviceDb,
} from './_lib/supabase.js';
import { sendAccessEmail } from './_lib/emailService.js';

const clean = (v: unknown, max = 180) => String(v ?? '').trim().slice(0, max);
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function isMissingAccessSchemaError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || '').toUpperCase();
  if (['42P01', '42883', 'PGRST205', 'PGRST204', 'PGRST202'].includes(code)) {
    return true;
  }
  const msg = String(err.message || err.details || err.hint || '').toLowerCase();
  return (
    msg.includes('schema cache') ||
    (msg.includes('does not exist') &&
      (msg.includes('access_gates') ||
        msg.includes('access_agent_') ||
        msg.includes('access_scan_logs') ||
        msg.includes('verify_lumareel_access_ticket')))
  );
}

function resolvePublicBaseUrl(req: VercelRequest): string {
  const originHeader = String(req.headers.origin || '').trim();
  if (originHeader) {
    try {
      const parsed = new URL(originHeader);
      if (parsed.protocol === 'https:' || parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
        return parsed.origin;
      }
    } catch {
      // ignore invalid origin header
    }
  }
  const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim();
  if (hostHeader && !hostHeader.startsWith('localhost') && !hostHeader.startsWith('127.0.0.1')) {
    const proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
    try {
      return new URL(`${proto}://${hostHeader}`).origin;
    } catch {
      return `${proto}://${hostHeader}`.replace(/\/+$/, '');
    }
  }
  const configured = String(process.env.APP_PUBLIC_URL || process.env.APP_URL || '').trim();
  if (configured) {
    try {
      return new URL(configured.startsWith('http') ? configured : `https://${configured}`).origin;
    } catch {
      return configured.replace(/\/+$/, '');
    }
  }
  return 'https://ticket.lumareel.co';
}

function parseBody(req: VercelRequest): Record<string, any> {
  if (!req.body) return {};
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body || '{}');
    } catch {
      return {};
    }
  }
  return typeof req.body === 'object' ? (req.body as Record<string, any>) : {};
}

function extractPathParts(req: VercelRequest): string[] {
  const qResource = req.query?.resource;
  if (qResource) {
    const joined = Array.isArray(qResource) ? qResource.join('/') : String(qResource);
    const parts = joined.split('/').filter(Boolean);
    if (parts.length > 0) return parts;
  }
  const rawUrl = String(req.url || '').split('?')[0];
  const match = rawUrl.match(/^\/api\/access\/?(.*)$/);
  if (match && match[1]) {
    return match[1].split('/').filter(Boolean);
  }
  return [];
}

async function fetchEventMeta(db: SupabaseClient, eventId: string) {
  const { data } = await db
    .from('events')
    .select('id, title, artist, date, time, venue, categories')
    .eq('id', eventId)
    .maybeSingle();
  return data || null;
}

async function fetchGateMap(db: SupabaseClient, gateIds: string[]) {
  const uniqueIds = Array.from(new Set(gateIds.filter(Boolean)));
  if (!uniqueIds.length) return new Map<string, any>();
  const { data } = await db.from('access_gates').select('*').in('id', uniqueIds);
  const map = new Map<string, any>();
  for (const g of data || []) map.set(g.id, g);
  return map;
}

function normalizeGateRow(row: any) {
  return {
    id: row.id,
    eventId: row.event_id,
    name: row.name,
    gateType: row.gate_type || 'standard',
    allowedCategories: Array.isArray(row.allowed_categories) ? row.allowed_categories : [],
    opensAt: row.opens_at || null,
    closesAt: row.closes_at || null,
    offlineEnabled: row.offline_enabled !== false,
    isActive: row.is_active !== false,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Fallback atomic scan processor when the SQL RPC `verify_lumareel_access_ticket`
 * has not yet been applied in Supabase, maintaining idempotency and append-only logging.
 */
async function executeScanFallback(
  db: SupabaseClient,
  params: {
    ticketCode: string;
    eventId: string;
    gateId: string | null;
    gateName: string;
    allowedCategories: string[];
    agentUserId: string;
    agentName: string;
    deviceId: string;
    idempotencyKey: string;
    scanMode: 'online' | 'offline_synced' | 'manual';
    clientScannedAt: string;
  }
) {
  const codeHash = sha256Hex(params.ticketCode);
  const checkedInLabel = `${params.agentName} · ${params.gateName}`;

  const { data: existingLog } = await db
    .from('access_scan_logs')
    .select('*')
    .eq('idempotency_key', params.idempotencyKey)
    .maybeSingle();

  if (existingLog) {
    return {
      valid: existingLog.result === 'accepted',
      status: String(existingLog.result || 'INVALID').toUpperCase(),
      deduplicated: true,
      error: existingLog.result === 'accepted' ? undefined : existingLog.reason,
      gate: existingLog.gate_name,
      ticket: existingLog.ticket_id
        ? {
            id: existingLog.ticket_id,
            serialNumber: existingLog.ticket_serial,
            categoryName: existingLog.ticket_category,
          }
        : undefined,
    };
  }

  const logAttempt = async (result: string, reason: string, ticket?: any) => {
    try {
      await db.from('access_scan_logs').insert({
        idempotency_key: params.idempotencyKey,
        event_id: params.eventId || ticket?.event_id || null,
        gate_id: params.gateId,
        gate_name: params.gateName,
        agent_user_id: params.agentUserId,
        agent_name: params.agentName,
        device_id: params.deviceId,
        ticket_id: ticket?.id || null,
        ticket_serial: ticket?.serial_number || null,
        ticket_category: ticket?.category_name || null,
        scanned_code_hash: codeHash,
        result,
        reason,
        scan_mode: params.scanMode,
        client_scanned_at: params.clientScannedAt,
      });
    } catch {
      // Non-blocking if migration table isn't created yet
    }
  };

  const { data: ticket } = await db
    .from('tickets')
    .select('*')
    .or(`token.eq.${params.ticketCode},serial_number.eq.${params.ticketCode},id.eq.${params.ticketCode}`)
    .limit(1)
    .maybeSingle();

  if (!ticket) {
    const reason = 'Billet introuvable dans le registre LUMARÉEL.';
    await logAttempt('invalid', reason);
    return { valid: false, status: 'INVALID', error: reason };
  }

  const safeTicket = {
    id: ticket.id,
    serialNumber: ticket.serial_number,
    categoryName: ticket.category_name,
    eventTitle: ticket.event_title,
    holderName: ticket.holder_name,
  };

  if (params.eventId && ticket.event_id && String(ticket.event_id) !== params.eventId) {
    const reason = `Ce billet concerne « ${ticket.event_title || 'un autre concert'} ».`;
    await logAttempt('wrong_event', reason, ticket);
    return { valid: false, status: 'WRONG_EVENT', error: reason, ticket: safeTicket };
  }

  if (params.allowedCategories.length > 0) {
    const catName = String(ticket.category_name || '').trim().toLowerCase();
    const catId = String(ticket.category_id || '').trim().toLowerCase();
    const ok = params.allowedCategories.some((c) => {
      const n = c.trim().toLowerCase();
      return n === catName || n === catId;
    });
    if (!ok) {
      const reason = `Catégorie « ${ticket.category_name || 'Standard'} » non autorisée sur ${params.gateName}.`;
      await logAttempt('wrong_gate', reason, ticket);
      return { valid: false, status: 'WRONG_GATE', error: reason, gate: params.gateName, ticket: safeTicket };
    }
  }

  if (ticket.order_id) {
    const { data: ord } = await db.from('orders').select('payment_status').eq('id', ticket.order_id).maybeSingle();
    if (ord && ord.payment_status !== 'completed') {
      const reason = 'Paiement non confirmé pour ce billet.';
      await logAttempt('payment_pending', reason, ticket);
      return { valid: false, status: 'PAYMENT_PENDING', error: reason, ticket: safeTicket };
    }
  }

  if (ticket.status === 'used' || ticket.status === 'checked_in') {
    const isConflict = params.scanMode === 'offline_synced';
    const reason = `Billet déjà scanné (${ticket.checked_in_by || 'autre porte'}).`;
    await logAttempt(isConflict ? 'offline_conflict' : 'already_used', reason, ticket);
    return {
      valid: false,
      status: isConflict ? 'OFFLINE_CONFLICT' : 'ALREADY_USED',
      error: reason,
      scannedAt: ticket.checked_in_at,
      scannedBy: ticket.checked_in_by,
      ticket: safeTicket,
    };
  }

  if (['cancelled', 'revoked', 'refunded'].includes(String(ticket.status || ''))) {
    const reason = 'Billet annulé ou révoqué.';
    await logAttempt('cancelled', reason, ticket);
    return { valid: false, status: 'CANCELLED', error: reason, ticket: safeTicket };
  }

  if (ticket.status !== 'valid') {
    const reason = `Statut de billet non autorisé (${ticket.status}).`;
    await logAttempt('invalid', reason, ticket);
    return { valid: false, status: 'INVALID', error: reason, ticket: safeTicket };
  }

  const nowIso = new Date().toISOString();
  const { data: updated } = await db
    .from('tickets')
    .update({ status: 'used', checked_in_at: nowIso, checked_in_by: checkedInLabel })
    .eq('id', ticket.id)
    .eq('status', 'valid')
    .select('*')
    .maybeSingle();

  if (!updated) {
    const reason = 'Ce billet vient tout juste d’être scanné sur une autre porte.';
    await logAttempt(params.scanMode === 'offline_synced' ? 'offline_conflict' : 'already_used', reason, ticket);
    return {
      valid: false,
      status: params.scanMode === 'offline_synced' ? 'OFFLINE_CONFLICT' : 'ALREADY_USED',
      error: reason,
      ticket: safeTicket,
    };
  }

  await logAttempt('accepted', 'Accès validé.', ticket);
  return {
    valid: true,
    status: 'ACCEPTED',
    gate: params.gateName,
    scannedAt: nowIso,
    ticket: safeTicket,
  };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  applyCors(req, res);
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const db = serviceDb();
  if (!db) {
    return res.status(503).json({
      success: false,
      error: 'Base de données LUMARÉEL indisponible.',
    });
  }

  const parts = extractPathParts(req);
  const resource = parts[0] || '';
  const body = parseBody(req);
  const baseUrl = resolvePublicBaseUrl(req);

  try {
    // =========================================================================
    // A. PUBLIC / AGENT INVITATION VERIFICATION & ACCEPTANCE
    // =========================================================================
    if (resource === 'invitations' && parts[1] === 'verify') {
      if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
      const rawToken = clean(
        Array.isArray(req.query?.token) ? req.query.token[0] : req.query?.token,
        200
      );
      if (!rawToken || rawToken.length < 16) {
        return res.status(400).json({ success: false, status: 'invalid', error: 'Lien d’invitation invalide.' });
      }
      const tokenHash = sha256Hex(rawToken);
      const { data: invite, error } = await db
        .from('access_agent_invitations')
        .select('*')
        .eq('token_hash', tokenHash)
        .maybeSingle();

      if (error) {
        if (isMissingAccessSchemaError(error)) {
          return res.status(503).json({
            success: false,
            status: 'migration_pending',
            error: 'Les tables LUMARÉEL ACCESS ne sont pas encore migrées dans Supabase.',
          });
        }
        throw error;
      }

      if (!invite) {
        return res.status(404).json({ success: false, status: 'invalid', error: 'Invitation introuvable ou lien invalide.' });
      }
      if (invite.status === 'revoked') {
        return res.status(410).json({ success: false, status: 'revoked', error: 'Cette invitation a été révoquée par un administrateur.' });
      }
      if (invite.status === 'accepted') {
        return res.status(409).json({
          success: false,
          status: 'accepted',
          error: 'Cette invitation a déjà été utilisée. Connectez-vous directement sur LUMARÉEL ACCESS.',
          agentEmail: invite.agent_email,
        });
      }
      if (new Date(invite.expires_at).getTime() < Date.now() || invite.status === 'expired') {
        await db.from('access_agent_invitations').update({ status: 'expired' }).eq('id', invite.id);
        return res.status(410).json({ success: false, status: 'expired', error: 'Ce lien d’invitation a expiré. Demandez un nouvel envoi à un administrateur.' });
      }

      const [eventMeta, gateMap] = await Promise.all([
        fetchEventMeta(db, invite.event_id),
        fetchGateMap(db, [invite.primary_gate_id, ...(invite.allowed_gate_ids || [])].filter(Boolean)),
      ]);
      const primaryGate = invite.primary_gate_id ? gateMap.get(invite.primary_gate_id) : null;
      const allowedGates = (invite.allowed_gate_ids || [])
        .map((id: string) => gateMap.get(id)?.name)
        .filter(Boolean);

      return res.status(200).json({
        success: true,
        status: 'pending',
        invitation: {
          id: invite.id,
          agentEmail: invite.agent_email,
          agentName: invite.agent_name,
          eventId: invite.event_id,
          eventTitle: eventMeta?.title || 'Événement LUMARÉEL',
          eventDate: eventMeta?.date || '',
          eventVenue: eventMeta?.venue || '',
          primaryGateName: primaryGate?.name || 'Porte assignée',
          allowedGates,
          expiresAt: invite.expires_at,
        },
      });
    }

    if (resource === 'invitations' && parts[1] === 'accept') {
      if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
      const rawToken = clean(body.token, 200);
      const password = String(body.password || '');
      const fullName = clean(body.name, 120);

      if (!rawToken || rawToken.length < 16) {
        return res.status(400).json({ success: false, error: 'Jeton d’invitation invalide.' });
      }
      const tokenHash = sha256Hex(rawToken);
      const { data: invite, error: invErr } = await db
        .from('access_agent_invitations')
        .select('*')
        .eq('token_hash', tokenHash)
        .maybeSingle();

      if (invErr) throw invErr;
      if (!invite) return res.status(404).json({ success: false, error: 'Invitation introuvable.' });
      if (invite.status === 'revoked') return res.status(410).json({ success: false, error: 'Invitation révoquée.' });
      if (invite.status === 'accepted') return res.status(409).json({ success: false, error: 'Invitation déjà utilisée.' });
      if (new Date(invite.expires_at).getTime() < Date.now() || invite.status === 'expired') {
        await db.from('access_agent_invitations').update({ status: 'expired' }).eq('id', invite.id);
        return res.status(410).json({ success: false, error: 'Invitation expirée.' });
      }

      const inviteEmail = String(invite.agent_email || '').trim().toLowerCase();
      const auth = await getAuthenticatedUser(req);
      let agentUserId = '';
      let createdAccount = false;

      if (auth?.user?.id && auth.user.email) {
        if (auth.user.email.trim().toLowerCase() !== inviteEmail) {
          return res.status(403).json({
            success: false,
            error: `Vous êtes connecté avec ${auth.user.email}, mais cette invitation est réservée à ${inviteEmail}. Déconnectez-vous ou utilisez le bon compte.`,
          });
        }
        agentUserId = auth.user.id;
      } else {
        if (!password || password.length < 8) {
          return res.status(400).json({
            success: false,
            error: 'Définissez un mot de passe d’au moins 8 caractères (ou connectez-vous avec votre compte existant).',
          });
        }
        // Créer ou récupérer le compte Supabase Auth correspondant à l'e-mail invité
        const { data: existingProfile } = await db
          .from('users')
          .select('id, email, role')
          .ilike('email', inviteEmail)
          .limit(1)
          .maybeSingle();

        if (existingProfile?.id) {
          return res.status(409).json({
            success: false,
            code: 'ACCOUNT_EXISTS',
            error: 'Un compte LUMARÉEL existe déjà avec cette adresse e-mail. Connectez-vous d’abord pour accepter cette invitation.',
          });
        }

        const { data: createdAuth, error: createAuthErr } = await db.auth.admin.createUser({
          email: inviteEmail,
          password,
          email_confirm: true,
          user_metadata: {
            name: fullName || invite.agent_name || inviteEmail.split('@')[0],
          },
        });
        if (createAuthErr || !createdAuth?.user?.id) {
          const alreadyExists = String(createAuthErr?.message || '').toLowerCase().includes('already');
          return res.status(alreadyExists ? 409 : 400).json({
            success: false,
            code: alreadyExists ? 'ACCOUNT_EXISTS' : undefined,
            error: alreadyExists
              ? 'Un compte existe déjà avec cet e-mail. Connectez-vous pour accepter l’invitation.'
              : createAuthErr?.message || 'Création du compte agent impossible.',
          });
        }
        agentUserId = createdAuth.user.id;
        createdAccount = true;
      }

      const resolvedName = fullName || invite.agent_name || inviteEmail.split('@')[0];

      // Upsert profil utilisateur sans jamais rétrograder un super_admin existant
      const { data: currentUserRow } = await db
        .from('users')
        .select('id, role')
        .eq('id', agentUserId)
        .maybeSingle();

      if (!currentUserRow) {
        await db.from('users').insert({
          id: agentUserId,
          email: inviteEmail,
          name: resolvedName,
          phone: invite.agent_phone || '',
          role: 'gate_agent',
          created_at: new Date().toISOString(),
        });
      } else if (currentUserRow.role !== 'super_admin' && currentUserRow.role !== 'gate_agent') {
        await db.from('users').update({ role: 'gate_agent' }).eq('id', agentUserId);
      }

      const allowedGateIds: string[] = Array.from(
        new Set([invite.primary_gate_id, ...(invite.allowed_gate_ids || [])].filter(Boolean))
      );

      // Activer / mettre à jour l'affectation pour l'événement
      const { error: assignErr } = await db.from('access_agent_assignments').upsert(
        {
          agent_user_id: agentUserId,
          agent_email: inviteEmail,
          agent_name: resolvedName,
          agent_phone: invite.agent_phone || null,
          event_id: invite.event_id,
          primary_gate_id: invite.primary_gate_id || allowedGateIds[0] || null,
          allowed_gate_ids: allowedGateIds,
          status: 'active',
          assigned_by: invite.invited_by || null,
          assigned_at: new Date().toISOString(),
          ended_at: null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'agent_user_id,event_id' }
      );
      if (assignErr) throw assignErr;

      // Marquer l'invitation à usage unique comme acceptée
      await db
        .from('access_agent_invitations')
        .update({
          status: 'accepted',
          accepted_at: new Date().toISOString(),
          accepted_user_id: agentUserId,
        })
        .eq('id', invite.id);

      const [eventMeta, gateMap] = await Promise.all([
        fetchEventMeta(db, invite.event_id),
        fetchGateMap(db, allowedGateIds),
      ]);
      const primaryGateName = invite.primary_gate_id ? gateMap.get(invite.primary_gate_id)?.name : 'Porte assignée';

      void sendAccessEmail({
        type: 'ACCESS_ACCOUNT_ACTIVATED',
        to: inviteEmail,
        agentName: resolvedName,
        eventTitle: eventMeta?.title,
        gateName: primaryGateName,
        accessUrl: `${baseUrl}/access`,
        idempotencyKey: `access_activated_${invite.id}`,
        db,
      }).catch(() => undefined);

      return res.status(200).json({
        success: true,
        createdAccount,
        agentEmail: inviteEmail,
        message: 'Votre accès LUMARÉEL ACCESS est activé.',
      });
    }

    // =========================================================================
    // B. AGENT ENDPOINTS (strictly scoped to active agent assignments)
    // =========================================================================
    if (resource === 'me' || resource === 'devices' || resource === 'scan' || resource === 'sync-offline') {
      // Admin device revocation route: POST /api/access/devices/:agentUserId/revoke
      if (resource === 'devices' && parts.length === 3 && parts[2] === 'revoke') {
        if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
        const adminCheck = await requireRole(req, ['super_admin']);
        if (!adminCheck.ok) return res.status(adminCheck.status).json({ success: false, error: adminCheck.error });
        const targetAgentId = clean(parts[1], 80);
        const nowIso = new Date().toISOString();
        const { error: revErr } = await db
          .from('access_agent_devices')
          .update({
            status: 'revoked',
            revoked_at: nowIso,
            revoked_by: adminCheck.user.id,
            revoke_reason: clean(body.reason || 'Réinitialisation par administrateur', 240),
          })
          .eq('agent_user_id', targetAgentId)
          .eq('status', 'active');
        if (revErr) throw revErr;
        return res.status(200).json({ success: true });
      }

      const auth = await getAuthenticatedUser(req);
      if (!auth?.user?.id || !auth.user.email) {
        return res.status(401).json({ success: false, error: 'Connexion requise sur LUMARÉEL ACCESS.' });
      }
      const agentUserId = auth.user.id;
      const agentEmail = auth.user.email.trim().toLowerCase();

      // Récupère les affectations de l'agent (jamais depuis user_metadata)
      const { data: assignments, error: assignLookupErr } = await db
        .from('access_agent_assignments')
        .select('*')
        .eq('agent_user_id', agentUserId)
        .order('assigned_at', { ascending: false });

      if (assignLookupErr) {
        if (assignLookupErr.code === '42P01') {
          return res.status(503).json({
            success: false,
            error: 'La migration SQL LUMARÉEL ACCESS doit être appliquée dans Supabase.',
          });
        }
        throw assignLookupErr;
      }

      const activeAssignments = (assignments || []).filter((a: any) => a.status === 'active');

      // GET /api/access/me
      if (resource === 'me') {
        if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
        const eventIds = Array.from(new Set(activeAssignments.map((a: any) => a.event_id).filter(Boolean)));
        const gateIds = Array.from(
          new Set(
            activeAssignments.flatMap((a: any) => [a.primary_gate_id, ...(a.allowed_gate_ids || [])]).filter(Boolean)
          )
        );

        const [eventsRes, gateMap, activeDeviceRes, logsRes] = await Promise.all([
          eventIds.length
            ? db.from('events').select('id, title, artist, date, time, venue, city, status').in('id', eventIds)
            : Promise.resolve({ data: [] }),
          fetchGateMap(db, gateIds),
          db
            .from('access_agent_devices')
            .select('id, device_id, device_label, platform, status, bound_at, last_seen_at')
            .eq('agent_user_id', agentUserId)
            .eq('status', 'active')
            .maybeSingle(),
          db
            .from('access_scan_logs')
            .select('id, event_id, gate_id, gate_name, ticket_serial, ticket_category, result, reason, scan_mode, created_at')
            .eq('agent_user_id', agentUserId)
            .order('created_at', { ascending: false })
            .limit(80),
        ]);

        const eventsMap = new Map<string, any>();
        for (const e of eventsRes.data || []) eventsMap.set(e.id, e);

        const mappedAssignments = activeAssignments.map((a: any) => {
          const ev = eventsMap.get(a.event_id);
          const allowedIds: string[] = Array.from(
            new Set([a.primary_gate_id, ...(a.allowed_gate_ids || [])].filter(Boolean))
          );
          const authorizedGates = allowedIds
            .map((gid) => gateMap.get(gid))
            .filter((g) => g && g.is_active !== false)
            .map(normalizeGateRow);

          return {
            id: a.id,
            eventId: a.event_id,
            eventTitle: ev?.title || 'Événement',
            eventArtist: ev?.artist || '',
            eventDate: ev?.date || '',
            eventTime: ev?.time || '',
            eventVenue: ev?.venue || '',
            primaryGateId: a.primary_gate_id,
            gates: authorizedGates,
            status: a.status,
            assignedAt: a.assigned_at,
          };
        });

        const logs = logsRes.data || [];
        return res.status(200).json({
          success: true,
          agent: {
            userId: agentUserId,
            email: agentEmail,
            name:
              activeAssignments[0]?.agent_name ||
              assignments?.[0]?.agent_name ||
              auth.user.user_metadata?.name ||
              agentEmail.split('@')[0],
            hasActiveAccess: activeAssignments.length > 0,
            inactiveStatuses: (assignments || [])
              .filter((a: any) => a.status !== 'active')
              .map((a: any) => ({ eventId: a.event_id, status: a.status })),
          },
          activeDevice: activeDeviceRes.data
            ? {
                id: activeDeviceRes.data.id,
                deviceId: activeDeviceRes.data.device_id,
                deviceLabel: activeDeviceRes.data.device_label,
                platform: activeDeviceRes.data.platform,
                boundAt: activeDeviceRes.data.bound_at,
                lastSeenAt: activeDeviceRes.data.last_seen_at,
              }
            : null,
          assignments: mappedAssignments,
          recentScans: logs,
          personalStats: {
            total: logs.length,
            accepted: logs.filter((l: any) => l.result === 'accepted').length,
            alreadyUsed: logs.filter((l: any) => l.result === 'already_used' || l.result === 'offline_conflict').length,
            refused: logs.filter((l: any) => !['accepted', 'already_used', 'offline_conflict'].includes(l.result)).length,
          },
        });
      }

      // POST /api/access/devices/bind (strictly 1 active device per agent)
      if (resource === 'devices' && parts[1] === 'bind') {
        if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
        if (activeAssignments.length === 0) {
          return res.status(403).json({
            success: false,
            error: 'Aucune mission active LUMARÉEL ACCESS pour ce compte.',
          });
        }
        const deviceId = clean(body.deviceId, 120);
        const deviceLabel = clean(body.deviceLabel || 'Appareil mobile', 120);
        const platform = clean(body.platform || 'web', 60);
        const publicKeyJwk = body.publicKeyJwk;

        if (!deviceId || !publicKeyJwk || typeof publicKeyJwk !== 'object') {
          return res.status(400).json({ success: false, error: 'Empreinte cryptographique de l’appareil requise.' });
        }

        const { data: currentDevice } = await db
          .from('access_agent_devices')
          .select('*')
          .eq('agent_user_id', agentUserId)
          .eq('status', 'active')
          .maybeSingle();

        if (currentDevice) {
          if (currentDevice.device_id === deviceId) {
            await db
              .from('access_agent_devices')
              .update({ last_seen_at: new Date().toISOString() })
              .eq('id', currentDevice.id);
            return res.status(200).json({ success: true, bound: true, deviceId });
          }
          return res.status(409).json({
            success: false,
            code: 'DEVICE_ALREADY_BOUND',
            error: `Votre compte agent est déjà lié à un autre appareil (${currentDevice.device_label || 'appareil enregistré'}). Un administrateur doit révoquer l’ancien appareil avant de lier celui-ci.`,
          });
        }

        const { error: bindErr } = await db.from('access_agent_devices').insert({
          agent_user_id: agentUserId,
          device_id: deviceId,
          device_label: deviceLabel,
          public_key_jwk: publicKeyJwk,
          platform,
          status: 'active',
        });
        if (bindErr) {
          if (bindErr.code === '23505') {
            return res.status(409).json({
              success: false,
              code: 'DEVICE_ALREADY_BOUND',
              error: 'Un autre appareil est déjà actif pour ce compte agent.',
            });
          }
          throw bindErr;
        }
        return res.status(201).json({ success: true, bound: true, deviceId });
      }

      // Helper: verify active assignment + bound device + authorized gate
      const verifyAgentAuthorization = async (eventId: string, gateId: string, deviceId: string) => {
        const assignment = activeAssignments.find((a: any) => a.event_id === eventId);
        if (!assignment) {
          return { ok: false as const, status: 403, error: 'Vous n’êtes pas autorisé sur cet événement.' };
        }
        const allowedGateIds = new Set(
          [assignment.primary_gate_id, ...(assignment.allowed_gate_ids || [])].filter(Boolean)
        );
        if (!gateId || !allowedGateIds.has(gateId)) {
          return { ok: false as const, status: 403, error: 'Vous n’êtes pas autorisé sur cette porte.' };
        }

        const { data: activeDevice } = await db
          .from('access_agent_devices')
          .select('*')
          .eq('agent_user_id', agentUserId)
          .eq('status', 'active')
          .maybeSingle();

        if (!activeDevice || activeDevice.device_id !== deviceId) {
          return {
            ok: false as const,
            status: 403,
            code: 'DEVICE_NOT_AUTHORIZED',
            error: 'Cet appareil n’est pas l’appareil autorisé pour votre compte agent.',
          };
        }

        const { data: gate } = await db
          .from('access_gates')
          .select('*')
          .eq('id', gateId)
          .eq('event_id', eventId)
          .maybeSingle();

        if (!gate || gate.is_active === false) {
          return { ok: false as const, status: 403, error: 'Cette porte est actuellement fermée ou désactivée.' };
        }

        await db
          .from('access_agent_devices')
          .update({ last_seen_at: new Date().toISOString() })
          .eq('id', activeDevice.id);

        return { ok: true as const, assignment, gate, activeDevice };
      };

      // POST /api/access/scan
      if (resource === 'scan') {
        if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
        const ticketCode = clean(body.ticketCode || body.token || body.qrData, 240);
        const eventId = clean(body.eventId, 100);
        const gateId = clean(body.gateId, 100);
        const deviceId = clean(body.deviceId, 120);
        const scanMode: 'online' | 'offline_synced' | 'manual' =
          body.scanMode === 'manual' ? 'manual' : body.scanMode === 'offline_synced' ? 'offline_synced' : 'online';
        const idempotencyKey =
          clean(body.idempotencyKey, 120) || `scan_${agentUserId}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
        const clientScannedAt = clean(body.clientScannedAt, 60) || new Date().toISOString();

        if (!ticketCode) return res.status(400).json({ valid: false, status: 'INVALID', error: 'Code billet requis.' });
        const check = await verifyAgentAuthorization(eventId, gateId, deviceId);
        if (!check.ok) {
          return res.status(check.status).json({
            valid: false,
            status: 'UNAUTHORIZED_AGENT',
            code: (check as any).code,
            error: check.error,
          });
        }

        const allowedCategories: string[] = Array.isArray(check.gate.allowed_categories)
          ? check.gate.allowed_categories
          : [];

        const { data: rpcData, error: rpcErr } = await db.rpc('verify_lumareel_access_ticket', {
          p_ticket_code: ticketCode,
          p_event_id: eventId,
          p_gate_id: gateId,
          p_gate_name: check.gate.name,
          p_allowed_categories: allowedCategories,
          p_agent_user_id: agentUserId,
          p_agent_name: check.assignment.agent_name,
          p_device_id: deviceId,
          p_idempotency_key: idempotencyKey,
          p_scan_mode: scanMode,
          p_client_scanned_at: clientScannedAt,
        });

        let resultPayload: any;
        if (rpcErr) {
          resultPayload = await executeScanFallback(db, {
            ticketCode,
            eventId,
            gateId,
            gateName: check.gate.name,
            allowedCategories,
            agentUserId,
            agentName: check.assignment.agent_name,
            deviceId,
            idempotencyKey,
            scanMode,
            clientScannedAt,
          });
        } else {
          resultPayload = rpcData;
        }

        const httpStatus = resultPayload?.valid ? 200 : resultPayload?.status === 'INVALID' ? 404 : 403;
        return res.status(httpStatus).json({ success: true, ...resultPayload });
      }

      // POST /api/access/sync-offline
      if (resource === 'sync-offline') {
        if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
        const deviceId = clean(body.deviceId, 120);
        const items = Array.isArray(body.items) ? body.items.slice(0, 100) : [];
        if (!deviceId || items.length === 0) {
          return res.status(400).json({ success: false, error: 'Aucun scan hors ligne à synchroniser.' });
        }

        const results: any[] = [];
        for (const item of items) {
          const eventId = clean(item.eventId, 100);
          const gateId = clean(item.gateId, 100);
          const ticketCode = clean(item.ticketCode, 240);
          const idempotencyKey = clean(item.idempotencyKey, 120);
          const clientScannedAt = clean(item.clientScannedAt, 60) || new Date().toISOString();

          if (!ticketCode || !idempotencyKey) {
            results.push({ idempotencyKey, status: 'INVALID', error: 'Entrée hors ligne incomplète.' });
            continue;
          }

          const check = await verifyAgentAuthorization(eventId, gateId, deviceId);
          if (!check.ok) {
            results.push({ idempotencyKey, status: 'UNAUTHORIZED_AGENT', error: check.error });
            continue;
          }
          if (check.gate.offline_enabled === false) {
            results.push({
              idempotencyKey,
              status: 'OFFLINE_DISABLED',
              error: 'Le mode hors ligne est désactivé sur cette porte.',
            });
            continue;
          }

          const allowedCategories: string[] = Array.isArray(check.gate.allowed_categories)
            ? check.gate.allowed_categories
            : [];

          const { data: rpcData, error: rpcErr } = await db.rpc('verify_lumareel_access_ticket', {
            p_ticket_code: ticketCode,
            p_event_id: eventId,
            p_gate_id: gateId,
            p_gate_name: check.gate.name,
            p_allowed_categories: allowedCategories,
            p_agent_user_id: agentUserId,
            p_agent_name: check.assignment.agent_name,
            p_device_id: deviceId,
            p_idempotency_key: idempotencyKey,
            p_scan_mode: 'offline_synced',
            p_client_scanned_at: clientScannedAt,
          });

          const out = rpcErr
            ? await executeScanFallback(db, {
                ticketCode,
                eventId,
                gateId,
                gateName: check.gate.name,
                allowedCategories,
                agentUserId,
                agentName: check.assignment.agent_name,
                deviceId,
                idempotencyKey,
                scanMode: 'offline_synced',
                clientScannedAt,
              })
            : rpcData;

          results.push({ idempotencyKey, ...out });
        }

        const syncedCount = results.filter((r) => r.valid).length;
        const conflictCount = results.filter((r) => r.status === 'OFFLINE_CONFLICT' || r.status === 'ALREADY_USED').length;

        return res.status(200).json({
          success: true,
          syncedCount,
          conflictCount,
          results,
        });
      }
    }

    // =========================================================================
    // C. ADMIN LUMARÉEL ACCESS MODULE (strictly super_admin)
    // =========================================================================
    const adminAuth = await requireRole(req, ['super_admin']);
    if (!adminAuth.ok) {
      return res.status(adminAuth.status).json({ success: false, error: adminAuth.error });
    }

    // 1. GET /api/access/overview
    if (resource === 'overview') {
      if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
      const [gatesRes, assignmentsRes, invitationsRes, devicesRes, logsRes, eventsRes] = await Promise.all([
        db.from('access_gates').select('*').order('created_at', { ascending: false }),
        db.from('access_agent_assignments').select('*').order('assigned_at', { ascending: false }),
        db.from('access_agent_invitations').select('*').order('created_at', { ascending: false }),
        db.from('access_agent_devices').select('*').eq('status', 'active'),
        db.from('access_scan_logs').select('*').order('created_at', { ascending: false }).limit(500),
        db.from('events').select('id, title, artist, date, time, venue, status, categories').order('date', { ascending: true }),
      ]);

      const migrationMissing = [gatesRes, assignmentsRes, invitationsRes, devicesRes, logsRes].some(
        (r) => isMissingAccessSchemaError(r.error)
      );
      if (migrationMissing) {
        return res.status(200).json({
          success: true,
          migrationRequired: true,
          stats: {
            totalGates: 0,
            activeGates: 0,
            activeAgents: 0,
            pendingInvitations: 0,
            boundDevices: 0,
            totalScans: 0,
            acceptedScans: 0,
            duplicateScans: 0,
            refusedScans: 0,
            offlineConflicts: 0,
          },
          events: eventsRes.data || [],
          gates: [],
          assignments: [],
          invitations: [],
          devices: [],
          recentLogs: [],
        });
      }

      const gates = (gatesRes.data || []).map(normalizeGateRow);
      const assignments = assignmentsRes.data || [];
      const invitations = invitationsRes.data || [];
      const devices = devicesRes.data || [];
      const logs = logsRes.data || [];

      return res.status(200).json({
        success: true,
        migrationRequired: false,
        stats: {
          totalGates: gates.length,
          activeGates: gates.filter((g: any) => g.isActive).length,
          activeAgents: assignments.filter((a: any) => a.status === 'active').length,
          pendingInvitations: invitations.filter((i: any) => i.status === 'pending').length,
          boundDevices: devices.length,
          totalScans: logs.length,
          acceptedScans: logs.filter((l: any) => l.result === 'accepted').length,
          duplicateScans: logs.filter((l: any) => l.result === 'already_used').length,
          offlineConflicts: logs.filter((l: any) => l.result === 'offline_conflict').length,
          refusedScans: logs.filter((l: any) => !['accepted', 'already_used', 'offline_conflict'].includes(l.result)).length,
        },
        events: eventsRes.data || [],
        gates,
        assignments,
        invitations,
        devices,
        recentLogs: logs.slice(0, 100),
      });
    }

    // 2. GATES CRUD: GET/POST /api/access/gates, PATCH/DELETE /api/access/gates/:id
    if (resource === 'gates') {
      if (req.method === 'GET') {
        const eventId = clean(Array.isArray(req.query?.eventId) ? req.query.eventId[0] : req.query?.eventId, 100);
        let q = db.from('access_gates').select('*').order('created_at', { ascending: false });
        if (eventId) q = q.eq('event_id', eventId);
        const { data, error } = await q;
        if (error) throw error;
        return res.status(200).json({ success: true, gates: (data || []).map(normalizeGateRow) });
      }

      if (req.method === 'POST') {
        const eventId = clean(body.eventId, 100);
        const name = clean(body.name, 120);
        const gateType = clean(body.gateType || 'standard', 40);
        const allowedCategories: string[] = Array.isArray(body.allowedCategories)
          ? body.allowedCategories.map((c: any) => clean(c, 80)).filter(Boolean)
          : [];
        const offlineEnabled = body.offlineEnabled !== false;
        const isActive = body.isActive !== false;

        if (!eventId || !name) {
          return res.status(400).json({ success: false, error: 'Événement et nom de porte requis.' });
        }

        const { data, error } = await db
          .from('access_gates')
          .insert({
            event_id: eventId,
            name,
            gate_type: gateType,
            allowed_categories: allowedCategories,
            opens_at: body.opensAt || null,
            closes_at: body.closesAt || null,
            offline_enabled: offlineEnabled,
            is_active: isActive,
            created_by: adminAuth.user.id,
          })
          .select('*')
          .single();
        if (error) throw error;
        return res.status(201).json({ success: true, gate: normalizeGateRow(data) });
      }

      const gateId = clean(parts[1], 80);
      if (!gateId) return res.status(400).json({ success: false, error: 'Identifiant de porte manquant.' });

      if (req.method === 'PATCH') {
        const patch: Record<string, any> = { updated_at: new Date().toISOString() };
        if (body.name !== undefined) patch.name = clean(body.name, 120);
        if (body.gateType !== undefined) patch.gate_type = clean(body.gateType, 40);
        if (Array.isArray(body.allowedCategories)) {
          patch.allowed_categories = body.allowedCategories.map((c: any) => clean(c, 80)).filter(Boolean);
        }
        if (body.offlineEnabled !== undefined) patch.offline_enabled = Boolean(body.offlineEnabled);
        if (body.isActive !== undefined) patch.is_active = Boolean(body.isActive);
        if (body.opensAt !== undefined) patch.opens_at = body.opensAt || null;
        if (body.closesAt !== undefined) patch.closes_at = body.closesAt || null;

        const { data, error } = await db.from('access_gates').update(patch).eq('id', gateId).select('*').single();
        if (error) throw error;
        return res.status(200).json({ success: true, gate: normalizeGateRow(data) });
      }

      if (req.method === 'DELETE') {
        const { error } = await db.from('access_gates').delete().eq('id', gateId);
        if (error) throw error;
        return res.status(200).json({ success: true });
      }

      return methodNotAllowed(res, ['GET', 'POST', 'PATCH', 'DELETE']);
    }

    // 3. AGENTS INVITE: POST /api/access/agents/invite
    if (resource === 'agents' && parts[1] === 'invite') {
      if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
      const agentEmail = clean(body.email, 160).toLowerCase();
      const agentName = clean(body.name, 120);
      const agentPhone = clean(body.phone, 40);
      const eventId = clean(body.eventId, 100);
      const primaryGateId = clean(body.primaryGateId, 80);
      const allowedGateIds: string[] = Array.from(
        new Set([primaryGateId, ...(Array.isArray(body.allowedGateIds) ? body.allowedGateIds : [])].filter(Boolean))
      );

      if (!EMAIL_REGEX.test(agentEmail) || !agentName || !eventId || !primaryGateId) {
        return res.status(400).json({
          success: false,
          error: 'Nom, e-mail valide, événement et porte principale sont requis.',
        });
      }

      const [eventMeta, gateMap] = await Promise.all([
        fetchEventMeta(db, eventId),
        fetchGateMap(db, allowedGateIds),
      ]);
      const primaryGate = gateMap.get(primaryGateId);
      if (!primaryGate) {
        return res.status(404).json({ success: false, error: 'Porte principale introuvable pour cet événement.' });
      }
      const allowedGateNames = allowedGateIds.map((id) => gateMap.get(id)?.name).filter(Boolean);

      // Si l'agent possède déjà un compte existant, l'affecter directement sans recréer de compte
      const { data: existingUser } = await db
        .from('users')
        .select('id, email, name, role')
        .ilike('email', agentEmail)
        .limit(1)
        .maybeSingle();

      if (existingUser?.id) {
        if (existingUser.role !== 'super_admin' && existingUser.role !== 'gate_agent') {
          await db.from('users').update({ role: 'gate_agent' }).eq('id', existingUser.id);
        }
        const { data: assignment, error: assignErr } = await db
          .from('access_agent_assignments')
          .upsert(
            {
              agent_user_id: existingUser.id,
              agent_email: agentEmail,
              agent_name: agentName || existingUser.name || agentEmail.split('@')[0],
              agent_phone: agentPhone || null,
              event_id: eventId,
              primary_gate_id: primaryGateId,
              allowed_gate_ids: allowedGateIds,
              status: 'active',
              assigned_by: adminAuth.user.id,
              assigned_at: new Date().toISOString(),
              ended_at: null,
              updated_at: new Date().toISOString(),
            },
            { onConflict: 'agent_user_id,event_id' }
          )
          .select('*')
          .single();
        if (assignErr) throw assignErr;

        const emailRes = await sendAccessEmail({
          type: 'ACCESS_EVENT_ASSIGNMENT',
          to: agentEmail,
          agentName: agentName || existingUser.name,
          eventTitle: eventMeta?.title,
          eventDate: eventMeta?.date,
          eventVenue: eventMeta?.venue,
          gateName: primaryGate.name,
          allowedGates: allowedGateNames,
          accessUrl: `${baseUrl}/access`,
          idempotencyKey: `access_assign_${assignment.id}_${Date.now()}`,
          db,
        });

        return res.status(201).json({
          success: true,
          mode: 'assigned_existing',
          assignment,
          emailSent: emailRes.sent,
          emailReason: emailRes.reason,
        });
      }

      // Sinon créer une invitation sécurisée à usage unique (SHA-256) valable 72h
      const rawToken = crypto.randomBytes(32).toString('hex');
      const tokenHash = sha256Hex(rawToken);
      const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString();

      const { data: invitation, error: invErr } = await db
        .from('access_agent_invitations')
        .insert({
          token_hash: tokenHash,
          agent_email: agentEmail,
          agent_name: agentName,
          agent_phone: agentPhone || null,
          event_id: eventId,
          primary_gate_id: primaryGateId,
          allowed_gate_ids: allowedGateIds,
          status: 'pending',
          invited_by: adminAuth.user.id,
          expires_at: expiresAt,
        })
        .select('*')
        .single();
      if (invErr) throw invErr;

      const inviteUrl = `${baseUrl}/access/invite?token=${encodeURIComponent(rawToken)}`;
      const emailRes = await sendAccessEmail({
        type: 'ACCESS_INVITATION',
        to: agentEmail,
        agentName,
        eventTitle: eventMeta?.title,
        eventDate: eventMeta?.date,
        eventVenue: eventMeta?.venue,
        gateName: primaryGate.name,
        allowedGates: allowedGateNames,
        inviteUrl,
        expiresAt: new Date(expiresAt).toLocaleString('fr-FR'),
        idempotencyKey: `access_inv_${invitation.id}`,
        db,
      });

      return res.status(201).json({
        success: true,
        mode: 'invited',
        invitation,
        inviteUrl,
        emailSent: emailRes.sent,
        emailReason: emailRes.reason,
      });
    }

    // 4. INVITATIONS RESEND / REVOKE
    if (resource === 'invitations' && parts.length === 3) {
      if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
      const inviteId = clean(parts[1], 80);
      const action = parts[2];

      const { data: existing, error: findErr } = await db
        .from('access_agent_invitations')
        .select('*')
        .eq('id', inviteId)
        .maybeSingle();
      if (findErr) throw findErr;
      if (!existing) return res.status(404).json({ success: false, error: 'Invitation introuvable.' });

      if (action === 'revoke') {
        await db
          .from('access_agent_invitations')
          .update({ status: 'revoked', revoked_at: new Date().toISOString() })
          .eq('id', inviteId);
        return res.status(200).json({ success: true });
      }

      if (action === 'resend') {
        const rawToken = crypto.randomBytes(32).toString('hex');
        const tokenHash = sha256Hex(rawToken);
        const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString();

        const { data: updated, error: updErr } = await db
          .from('access_agent_invitations')
          .update({ token_hash: tokenHash, status: 'pending', expires_at: expiresAt })
          .eq('id', inviteId)
          .select('*')
          .single();
        if (updErr) throw updErr;

        const [eventMeta, gateMap] = await Promise.all([
          fetchEventMeta(db, updated.event_id),
          fetchGateMap(db, [updated.primary_gate_id, ...(updated.allowed_gate_ids || [])].filter(Boolean)),
        ]);
        const inviteUrl = `${baseUrl}/access/invite?token=${encodeURIComponent(rawToken)}`;
        const emailRes = await sendAccessEmail({
          type: 'ACCESS_INVITATION',
          to: updated.agent_email,
          agentName: updated.agent_name,
          eventTitle: eventMeta?.title,
          eventDate: eventMeta?.date,
          eventVenue: eventMeta?.venue,
          gateName: gateMap.get(updated.primary_gate_id)?.name || 'Porte assignée',
          allowedGates: (updated.allowed_gate_ids || []).map((id: string) => gateMap.get(id)?.name).filter(Boolean),
          inviteUrl,
          expiresAt: new Date(expiresAt).toLocaleString('fr-FR'),
          idempotencyKey: `access_inv_resend_${updated.id}_${Date.now()}`,
          db,
        });

        return res.status(200).json({
          success: true,
          inviteUrl,
          emailSent: emailRes.sent,
          emailReason: emailRes.reason,
        });
      }
    }

    // 5. ASSIGNMENTS UPDATE (modify gates, suspend, reactivate, end mission, revoke)
    if (resource === 'assignments' && parts.length === 2) {
      if (req.method !== 'PATCH') return methodNotAllowed(res, ['PATCH']);
      const assignmentId = clean(parts[1], 80);

      const { data: current, error: findErr } = await db
        .from('access_agent_assignments')
        .select('*')
        .eq('id', assignmentId)
        .maybeSingle();
      if (findErr) throw findErr;
      if (!current) return res.status(404).json({ success: false, error: 'Affectation introuvable.' });

      const patch: Record<string, any> = { updated_at: new Date().toISOString() };
      let nextStatus = current.status;
      if (body.status && ['active', 'suspended', 'completed', 'revoked'].includes(String(body.status))) {
        nextStatus = String(body.status);
        patch.status = nextStatus;
        if (nextStatus === 'completed' || nextStatus === 'revoked') {
          patch.ended_at = new Date().toISOString();
        } else if (nextStatus === 'active') {
          patch.ended_at = null;
        }
      }
      if (body.primaryGateId) patch.primary_gate_id = clean(body.primaryGateId, 80);
      if (Array.isArray(body.allowedGateIds)) {
        patch.allowed_gate_ids = Array.from(
          new Set([patch.primary_gate_id || current.primary_gate_id, ...body.allowedGateIds].filter(Boolean))
        );
      }

      const { data: updated, error: updErr } = await db
        .from('access_agent_assignments')
        .update(patch)
        .eq('id', assignmentId)
        .select('*')
        .single();
      if (updErr) throw updErr;

      const [eventMeta, gateMap] = await Promise.all([
        fetchEventMeta(db, updated.event_id),
        fetchGateMap(db, [updated.primary_gate_id, ...(updated.allowed_gate_ids || [])].filter(Boolean)),
      ]);
      const primaryGateName = gateMap.get(updated.primary_gate_id)?.name || 'Porte assignée';
      const allowedNames = (updated.allowed_gate_ids || []).map((id: string) => gateMap.get(id)?.name).filter(Boolean);

      if (nextStatus === 'completed' && current.status !== 'completed') {
        void sendAccessEmail({
          type: 'ACCESS_MISSION_COMPLETED',
          to: updated.agent_email,
          agentName: updated.agent_name,
          eventTitle: eventMeta?.title,
          gateName: primaryGateName,
          idempotencyKey: `access_completed_${updated.id}_${Date.now()}`,
          db,
        }).catch(() => undefined);
      } else if ((nextStatus === 'suspended' || nextStatus === 'revoked') && current.status !== nextStatus) {
        void sendAccessEmail({
          type: 'ACCESS_ACCESS_REVOKED',
          to: updated.agent_email,
          agentName: updated.agent_name,
          eventTitle: eventMeta?.title,
          reason: clean(body.reason || (nextStatus === 'suspended' ? 'Accès temporairement suspendu' : 'Accès révoqué'), 200),
          idempotencyKey: `access_revoked_${updated.id}_${Date.now()}`,
          db,
        }).catch(() => undefined);
      } else if (body.primaryGateId || body.allowedGateIds) {
        void sendAccessEmail({
          type: 'ACCESS_ASSIGNMENT_UPDATED',
          to: updated.agent_email,
          agentName: updated.agent_name,
          eventTitle: eventMeta?.title,
          gateName: primaryGateName,
          allowedGates: allowedNames,
          accessUrl: `${baseUrl}/access`,
          idempotencyKey: `access_updated_${updated.id}_${Date.now()}`,
          db,
        }).catch(() => undefined);
      }

      return res.status(200).json({ success: true, assignment: updated });
    }

    // 6. LOGS & REPORTS
    if (resource === 'logs' || resource === 'reports') {
      if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
      const eventId = clean(Array.isArray(req.query?.eventId) ? req.query.eventId[0] : req.query?.eventId, 100);
      const gateId = clean(Array.isArray(req.query?.gateId) ? req.query.gateId[0] : req.query?.gateId, 100);
      const resultFilter = clean(Array.isArray(req.query?.result) ? req.query.result[0] : req.query?.result, 40);

      let q = db.from('access_scan_logs').select('*').order('created_at', { ascending: false }).limit(1000);
      if (eventId) q = q.eq('event_id', eventId);
      if (gateId) q = q.eq('gate_id', gateId);
      if (resultFilter && resultFilter !== 'all') q = q.eq('result', resultFilter);

      const { data: logs, error } = await q;
      if (error) {
        if (isMissingAccessSchemaError(error)) {
          return res.status(200).json({ success: true, migrationRequired: true, logs: [], report: null });
        }
        throw error;
      }

      if (resource === 'logs') {
        return res.status(200).json({ success: true, logs: logs || [] });
      }

      const rows = logs || [];
      const byGate: Record<string, { gateName: string; accepted: number; duplicates: number; refused: number; total: number }> = {};
      const byAgent: Record<string, { agentName: string; accepted: number; duplicates: number; refused: number; total: number }> = {};
      const byHour: Record<string, { hour: string; accepted: number; refused: number; total: number }> = {};

      for (const l of rows) {
        const gKey = l.gate_name || 'Porte non renseignée';
        if (!byGate[gKey]) byGate[gKey] = { gateName: gKey, accepted: 0, duplicates: 0, refused: 0, total: 0 };
        byGate[gKey].total += 1;

        const aKey = l.agent_name || 'Agent';
        if (!byAgent[aKey]) byAgent[aKey] = { agentName: aKey, accepted: 0, duplicates: 0, refused: 0, total: 0 };
        byAgent[aKey].total += 1;

        const hKey = l.created_at ? `${new Date(l.created_at).getHours().toString().padStart(2, '0')}h00` : '—';
        if (!byHour[hKey]) byHour[hKey] = { hour: hKey, accepted: 0, refused: 0, total: 0 };
        byHour[hKey].total += 1;

        if (l.result === 'accepted') {
          byGate[gKey].accepted += 1;
          byAgent[aKey].accepted += 1;
          byHour[hKey].accepted += 1;
        } else if (l.result === 'already_used' || l.result === 'offline_conflict') {
          byGate[gKey].duplicates += 1;
          byAgent[aKey].duplicates += 1;
          byHour[hKey].refused += 1;
        } else {
          byGate[gKey].refused += 1;
          byAgent[aKey].refused += 1;
          byHour[hKey].refused += 1;
        }
      }

      return res.status(200).json({
        success: true,
        report: {
          totalScans: rows.length,
          accepted: rows.filter((r: any) => r.result === 'accepted').length,
          alreadyUsed: rows.filter((r: any) => r.result === 'already_used').length,
          offlineConflicts: rows.filter((r: any) => r.result === 'offline_conflict').length,
          refused: rows.filter((r: any) => !['accepted', 'already_used', 'offline_conflict'].includes(r.result)).length,
          byGate: Object.values(byGate).sort((a, b) => b.total - a.total),
          byAgent: Object.values(byAgent).sort((a, b) => b.total - a.total),
          byHour: Object.values(byHour).sort((a, b) => a.hour.localeCompare(b.hour)),
        },
      });
    }

    return res.status(404).json({ success: false, error: 'Ressource LUMARÉEL ACCESS introuvable.' });
  } catch (err: any) {
    console.error('[api/access]', err?.message || err);
    if (isMissingAccessSchemaError(err)) {
      return res.status(503).json({
        success: false,
        migrationRequired: true,
        error:
          'Tables LUMARÉEL ACCESS non initialisées dans Supabase. Copiez et exécutez le script SQL dans Supabase → SQL Editor, puis actualisez.',
      });
    }
    return res.status(500).json({
      success: false,
      error: err?.message || 'Erreur serveur LUMARÉEL ACCESS.',
    });
  }
}

import crypto from 'crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  applyCors,
  methodNotAllowed,
  requireRole,
  serviceDb,
} from './_lib/supabase.js';
import { sendAccessEmail } from './_lib/emailService.js';
import {
  EMAIL_VERIFY_TTL_MS,
  INVITATION_TTL_MS,
  PASSWORD_RESET_TTL_MS,
  checkAccessRateLimit,
  clearAccessSessionCookie,
  createAccessSession,
  createDeviceBindChallenge,
  evaluatePasswordStrength,
  extractAccessSessionToken,
  extractIpHint,
  generateOpaqueToken,
  getAuthenticatedAccessAgent,
  hashAccessPassword,
  issueAccessActionToken,
  recordAccessAudit,
  revokeAllAccessSessions,
  sanitizeAccountForClient,
  setAccessSessionCookie,
  sha256Hex,
  verifyAccessPassword,
  verifyDeviceBindChallengeAndSignature,
} from './_lib/accessAuth.js';

const clean = (v: unknown, max = 180) => String(v ?? '').trim().slice(0, max);
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isSafeHttpsUrl(value: string): boolean {
  if (!value) return true;
  try {
    const u = new URL(value);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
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

function isMissingIdentitySchemaError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || '').toUpperCase();
  const msg = String(err.message || err.details || err.hint || '').toLowerCase();
  if (
    msg.includes('access_accounts') ||
    msg.includes('access_sessions') ||
    msg.includes('access_tokens') ||
    msg.includes('access_audit_logs') ||
    msg.includes('first_name') ||
    msg.includes('custom_message')
  ) {
    return true;
  }
  return ['42P01', '42703', 'PGRST205', 'PGRST204'].includes(code);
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

async function fetchEventMeta(db: SupabaseClient, eventId: string | null | undefined) {
  if (!eventId) return null;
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

function formatDateFr(iso: string): string {
  try {
    return new Date(iso).toLocaleString('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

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

export interface AccessHandlerDeps {
  getDb?: () => SupabaseClient | null;
  sendEmail?: typeof sendAccessEmail;
  requireAdmin?: (req: VercelRequest) => ReturnType<typeof requireRole>;
}

export function createAccessHandler(deps: AccessHandlerDeps = {}) {
  const getDb = deps.getDb || serviceDb;
  const dispatchEmail = deps.sendEmail || sendAccessEmail;
  const checkAdmin = deps.requireAdmin || ((req: VercelRequest) => requireRole(req, ['super_admin']));

  return async function handler(req: VercelRequest, res: VercelResponse) {
    applyCors(req, res);
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') return res.status(200).end();

    const db = getDb();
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
    const ipHint = extractIpHint(req);

    try {
      // =========================================================================
      // A. PUBLIC INVITATION VERIFICATION & ACCOUNT CREATION (ISOLATED IDENTITY)
      // =========================================================================
      if (resource === 'invitations' && parts[1] === 'verify') {
        if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
        const rl = checkAccessRateLimit('invite_verify', ipHint, 40, 10 * 60 * 1000);
        if (!rl.allowed) {
          return res.status(429).json({
            success: false,
            error: `Trop de tentatives. Réessayez dans ${rl.retryAfterSec}s.`,
          });
        }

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
          if (isMissingAccessSchemaError(error) || isMissingIdentitySchemaError(error)) {
            return res.status(503).json({
              success: false,
              status: 'migration_pending',
              error: 'Les tables LUMARÉEL ACCESS ne sont pas encore migrées dans Supabase.',
            });
          }
          throw error;
        }

        if (!invite) {
          return res.status(404).json({
            success: false,
            status: 'invalid',
            error: 'Cette invitation est introuvable ou le lien n’est plus valide.',
          });
        }
        if (invite.status === 'revoked') {
          return res.status(410).json({
            success: false,
            status: 'revoked',
            error: 'Cette invitation a été révoquée par l’administration LUMARÉEL.',
          });
        }
        if (invite.status === 'accepted' || invite.status === 'activated') {
          return res.status(409).json({
            success: false,
            status: invite.status,
            error: 'Cette invitation a déjà été utilisée. Connectez-vous directement avec votre compte LUMARÉEL ACCESS.',
            agentEmail: invite.agent_email,
          });
        }
        if (new Date(invite.expires_at).getTime() < Date.now() || invite.status === 'expired') {
          if (invite.status !== 'expired') {
            await db.from('access_agent_invitations').update({ status: 'expired' }).eq('id', invite.id);
            void dispatchEmail({
              type: 'ACCESS_INVITATION_EXPIRED',
              to: invite.agent_email,
              firstName: invite.first_name || undefined,
              agentName: invite.agent_name,
              idempotencyKey: `access_inv_expired_${invite.id}`,
              db,
            }).catch(() => undefined);
          }
          return res.status(410).json({
            success: false,
            status: 'expired',
            error: 'Ce lien d’invitation a expiré. Demandez un nouvel envoi à l’administration LUMARÉEL.',
          });
        }

        // Transition status to "started" ("Inscription commencée") on first valid link open
        if (['created', 'sent', 'pending'].includes(String(invite.status))) {
          await db
            .from('access_agent_invitations')
            .update({
              status: 'started',
              started_at: invite.started_at || new Date().toISOString(),
            })
            .eq('id', invite.id);
          await recordAccessAudit(db, {
            actorType: 'system',
            actorEmail: invite.agent_email,
            invitationId: invite.id,
            action: 'invitation_started',
            ipHint,
          });
        }

        const [eventMeta, gateMap] = await Promise.all([
          fetchEventMeta(db, invite.event_id),
          fetchGateMap(db, [invite.primary_gate_id, ...(invite.allowed_gate_ids || [])].filter(Boolean)),
        ]);
        const primaryGate = invite.primary_gate_id ? gateMap.get(invite.primary_gate_id) : null;
        const allowedGates = (invite.allowed_gate_ids || [])
          .map((id: string) => gateMap.get(id)?.name)
          .filter(Boolean);

        const nameParts = String(invite.agent_name || '').trim().split(/\s+/);
        const defaultFirst = invite.first_name || nameParts[0] || '';
        const defaultLast = invite.last_name || nameParts.slice(1).join(' ') || '';

        return res.status(200).json({
          success: true,
          status: 'valid',
          invitation: {
            id: invite.id,
            firstName: defaultFirst,
            lastName: defaultLast,
            agentName: invite.agent_name,
            agentEmail: invite.agent_email,
            agentPhone: invite.agent_phone || '',
            eventId: invite.event_id || null,
            eventTitle: eventMeta?.title || null,
            eventDate: eventMeta?.date || null,
            eventVenue: eventMeta?.venue || null,
            primaryGateName: primaryGate?.name || null,
            allowedGates,
            customMessage: invite.custom_message || null,
            expiresAt: invite.expires_at,
          },
        });
      }

      if (resource === 'invitations' && parts[1] === 'accept') {
        if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
        const rl = checkAccessRateLimit('invite_accept', ipHint, 15, 15 * 60 * 1000);
        if (!rl.allowed) {
          return res.status(429).json({
            success: false,
            error: `Trop de tentatives. Réessayez dans ${rl.retryAfterSec}s.`,
          });
        }

        const rawToken = clean(body.token, 200);
        const firstName = clean(body.firstName, 80);
        const lastName = clean(body.lastName, 80);
        const phone = clean(body.phone, 40);
        const password = String(body.password || '');
        const passwordConfirm = String(body.passwordConfirm ?? password);
        const acceptTerms = body.acceptTerms === true;

        if (!rawToken || rawToken.length < 16) {
          return res.status(400).json({ success: false, error: 'Jeton d’invitation invalide.' });
        }
        if (!firstName || !lastName) {
          return res.status(400).json({ success: false, error: 'Votre prénom et votre nom sont obligatoires.' });
        }
        if (!acceptTerms) {
          return res.status(400).json({
            success: false,
            error: 'Vous devez accepter les conditions d’utilisation et la politique de confidentialité.',
          });
        }
        const pwdCheck = evaluatePasswordStrength(password);
        if (!pwdCheck.valid) {
          return res.status(400).json({ success: false, error: pwdCheck.error });
        }
        if (password !== passwordConfirm) {
          return res.status(400).json({
            success: false,
            error: 'La confirmation du mot de passe ne correspond pas.',
          });
        }

        const tokenHash = sha256Hex(rawToken);
        const { data: invite, error: invErr } = await db
          .from('access_agent_invitations')
          .select('*')
          .eq('token_hash', tokenHash)
          .maybeSingle();

        if (invErr) throw invErr;
        if (!invite) return res.status(404).json({ success: false, error: 'Invitation introuvable ou invalide.' });
        if (invite.status === 'revoked') {
          return res.status(410).json({ success: false, error: 'Cette invitation a été révoquée.' });
        }
        if (invite.status === 'accepted' || invite.status === 'activated') {
          return res.status(409).json({
            success: false,
            code: 'INVITATION_ALREADY_USED',
            error: 'Cette invitation a déjà été utilisée. Connectez-vous sur LUMARÉEL ACCESS.',
          });
        }
        if (new Date(invite.expires_at).getTime() < Date.now() || invite.status === 'expired') {
          await db.from('access_agent_invitations').update({ status: 'expired' }).eq('id', invite.id);
          return res.status(410).json({ success: false, error: 'Ce lien d’invitation a expiré.' });
        }

        // STRICT ISOLATION: Only check `access_accounts` — NEVER block because a customer account exists in `public.users` / `auth.users`!
        const inviteEmail = String(invite.agent_email || '').trim().toLowerCase();
        const { data: existingAccessAccount } = await db
          .from('access_accounts')
          .select('id, email, status')
          .eq('email', inviteEmail)
          .maybeSingle();

        if (existingAccessAccount?.id) {
          return res.status(409).json({
            success: false,
            code: 'ACCESS_ACCOUNT_EXISTS',
            error: 'Un compte agent LUMARÉEL ACCESS existe déjà avec cette adresse email. Connectez-vous directement.',
          });
        }

        const fullName = `${firstName} ${lastName}`.trim();
        const passwordHash = await hashAccessPassword(password);
        const nowIso = new Date().toISOString();

        const { data: newAccount, error: accErr } = await db
          .from('access_accounts')
          .insert({
            email: inviteEmail,
            first_name: firstName,
            last_name: lastName,
            full_name: fullName,
            phone: phone || invite.agent_phone || null,
            password_hash: passwordHash,
            status: 'pending_verification',
            email_verified: false,
            created_by_invitation_id: invite.id,
            created_at: nowIso,
            updated_at: nowIso,
          })
          .select(
            'id, email, first_name, last_name, full_name, phone, avatar_url, status, status_reason, email_verified, email_verified_at, pending_email, activated_at, allow_multi_device, last_login_at, suspended_at, disabled_at, created_at, updated_at'
          )
          .single();

        if (accErr || !newAccount) {
          if (accErr?.code === '23505') {
            return res.status(409).json({
              success: false,
              code: 'ACCESS_ACCOUNT_EXISTS',
              error: 'Un compte agent LUMARÉEL ACCESS existe déjà pour cette adresse email.',
            });
          }
          throw accErr || new Error('Création du compte agent impossible.');
        }

        // Mark single-use invitation as accepted (will move to `activated` upon email verification)
        await db
          .from('access_agent_invitations')
          .update({
            status: 'accepted',
            accepted_at: nowIso,
            account_id: newAccount.id,
            accepted_user_id: newAccount.id,
            first_name: firstName,
            last_name: lastName,
            agent_name: fullName,
            agent_phone: phone || invite.agent_phone || null,
          })
          .eq('id', invite.id);

        // If the invitation included a pre-assigned mission/event, attach it to the new isolated account
        if (invite.event_id) {
          const allowedGateIds: string[] = Array.from(
            new Set([invite.primary_gate_id, ...(invite.allowed_gate_ids || [])].filter(Boolean))
          );
          await db.from('access_agent_assignments').upsert(
            {
              agent_user_id: newAccount.id,
              agent_email: inviteEmail,
              agent_name: fullName,
              agent_phone: phone || invite.agent_phone || null,
              event_id: invite.event_id,
              primary_gate_id: invite.primary_gate_id || allowedGateIds[0] || null,
              allowed_gate_ids: allowedGateIds,
              status: 'active',
              assigned_by: invite.invited_by || null,
              assigned_at: nowIso,
              ended_at: null,
              updated_at: nowIso,
            },
            { onConflict: 'agent_user_id,event_id' }
          );
        }

        const verifyToken = await issueAccessActionToken(db, {
          accountId: newAccount.id,
          tokenType: 'email_verify',
          targetEmail: inviteEmail,
          ttlMs: EMAIL_VERIFY_TTL_MS,
        });

        const verifyUrl = `${baseUrl}/access/verify-email?token=${encodeURIComponent(verifyToken.rawToken)}`;

        void dispatchEmail({
          type: 'ACCESS_ACCOUNT_CREATED',
          to: inviteEmail,
          firstName,
          agentName: fullName,
          idempotencyKey: `access_created_${newAccount.id}`,
          db,
        }).catch(() => undefined);

        const verifyEmailRes = await dispatchEmail({
          type: 'ACCESS_EMAIL_VERIFICATION',
          to: inviteEmail,
          firstName,
          agentName: fullName,
          verifyUrl,
          expiresAt: formatDateFr(verifyToken.expiresAt),
          idempotencyKey: `access_verify_${newAccount.id}_${Date.now()}`,
          db,
        });

        await recordAccessAudit(db, {
          actorType: 'agent',
          actorId: newAccount.id,
          actorEmail: inviteEmail,
          accountId: newAccount.id,
          invitationId: invite.id,
          action: 'account_created_pending_verification',
          details: { hasMission: Boolean(invite.event_id) },
          ipHint,
        });

        return res.status(201).json({
          success: true,
          emailVerificationRequired: true,
          emailSent: verifyEmailRes.sent,
          emailReason: verifyEmailRes.reason,
          account: sanitizeAccountForClient(newAccount as any),
          message:
            'Votre compte LUMARÉEL ACCESS est créé. Confirmez votre adresse email via le lien qui vient de vous être envoyé pour activer votre accès.',
        });
      }

      // =========================================================================
      // B. ISOLATED LUMARÉEL ACCESS AUTHENTICATION ROUTES
      // =========================================================================
      if (resource === 'auth') {
        const sub = parts[1] || '';

        // POST /api/access/auth/verify-email
        if (sub === 'verify-email') {
          if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
          const rl = checkAccessRateLimit('verify_email', ipHint, 25, 15 * 60 * 1000);
          if (!rl.allowed) {
            return res.status(429).json({
              success: false,
              error: `Trop de tentatives. Réessayez dans ${rl.retryAfterSec}s.`,
            });
          }

          const rawToken = clean(body.token, 200);
          if (!rawToken || rawToken.length < 16) {
            return res.status(400).json({ success: false, code: 'INVALID_TOKEN', error: 'Lien de confirmation invalide.' });
          }

          const tokenHash = sha256Hex(rawToken);
          const { data: tokenRow, error: tokErr } = await db
            .from('access_tokens')
            .select('*')
            .eq('token_hash', tokenHash)
            .in('token_type', ['email_verify', 'email_change'])
            .maybeSingle();

          if (tokErr) throw tokErr;
          if (!tokenRow) {
            return res.status(404).json({
              success: false,
              code: 'INVALID_TOKEN',
              error: 'Lien de confirmation introuvable ou invalide.',
            });
          }
          if (tokenRow.used_at) {
            return res.status(409).json({
              success: false,
              code: 'TOKEN_ALREADY_USED',
              error: 'Ce lien de confirmation a déjà été utilisé. Vous pouvez vous connecter à votre compte ACCESS.',
            });
          }
          if (tokenRow.revoked_at) {
            return res.status(410).json({
              success: false,
              code: 'TOKEN_REVOKED',
              error: 'Ce lien a été remplacé par un lien plus récent. Utilisez le dernier email reçu.',
            });
          }
          if (new Date(tokenRow.expires_at).getTime() < Date.now()) {
            return res.status(410).json({
              success: false,
              code: 'TOKEN_EXPIRED',
              error: 'Ce lien de confirmation a expiré. Demandez un nouvel email de confirmation.',
              email: tokenRow.target_email,
            });
          }

          const nowIso = new Date().toISOString();
          const { data: consumed, error: consumeErr } = await db
            .from('access_tokens')
            .update({ used_at: nowIso })
            .eq('id', tokenRow.id)
            .is('used_at', null)
            .select('id')
            .maybeSingle();

          if (consumeErr) throw consumeErr;
          if (!consumed) {
            return res.status(409).json({
              success: false,
              code: 'TOKEN_ALREADY_USED',
              error: 'Ce lien de confirmation a déjà été utilisé.',
            });
          }

          const { data: account, error: accErr } = await db
            .from('access_accounts')
            .select('*')
            .eq('id', tokenRow.account_id)
            .maybeSingle();

          if (accErr) throw accErr;
          if (!account) {
            return res.status(404).json({ success: false, error: 'Compte agent introuvable.' });
          }

          if (tokenRow.token_type === 'email_change') {
            const targetEmail = String(tokenRow.target_email || '').trim().toLowerCase();
            const { data: conflict } = await db
              .from('access_accounts')
              .select('id')
              .eq('email', targetEmail)
              .neq('id', account.id)
              .maybeSingle();
            if (conflict) {
              return res.status(409).json({
                success: false,
                error: 'Cette nouvelle adresse email est déjà utilisée par un autre compte ACCESS.',
              });
            }

            const { data: updated, error: updErr } = await db
              .from('access_accounts')
              .update({
                email: targetEmail,
                pending_email: null,
                email_verified: true,
                email_verified_at: nowIso,
                updated_at: nowIso,
              })
              .eq('id', account.id)
              .select(
                'id, email, first_name, last_name, full_name, phone, avatar_url, status, status_reason, email_verified, email_verified_at, pending_email, activated_at, allow_multi_device, last_login_at, suspended_at, disabled_at, created_at, updated_at'
              )
              .single();
            if (updErr) throw updErr;

            await db
              .from('access_agent_assignments')
              .update({ agent_email: targetEmail, updated_at: nowIso })
              .eq('agent_user_id', account.id);

            void dispatchEmail({
              type: 'ACCESS_EMAIL_VERIFIED',
              to: targetEmail,
              firstName: account.first_name,
              agentName: account.full_name,
              accessUrl: `${baseUrl}/access`,
              idempotencyKey: `access_email_change_verified_${tokenRow.id}`,
              db,
            }).catch(() => undefined);

            await recordAccessAudit(db, {
              actorType: 'agent',
              actorId: account.id,
              actorEmail: targetEmail,
              accountId: account.id,
              action: 'email_change_verified',
              details: { previousEmail: account.email, newEmail: targetEmail },
              ipHint,
            });

            return res.status(200).json({
              success: true,
              type: 'email_change',
              emailUpdated: true,
              account: sanitizeAccountForClient(updated as any),
            });
          }

          // Initial email verification + account activation
          if (account.status === 'disabled' || account.status === 'suspended') {
            return res.status(403).json({
              success: false,
              error: 'Ce compte agent a été suspendu ou désactivé par l’administration.',
            });
          }

          const { data: updatedAccount, error: updErr } = await db
            .from('access_accounts')
            .update({
              email_verified: true,
              email_verified_at: nowIso,
              status: 'active',
              activated_at: account.activated_at || nowIso,
              updated_at: nowIso,
            })
            .eq('id', account.id)
            .select(
              'id, email, first_name, last_name, full_name, phone, avatar_url, status, status_reason, email_verified, email_verified_at, pending_email, activated_at, allow_multi_device, last_login_at, suspended_at, disabled_at, created_at, updated_at'
            )
            .single();
          if (updErr) throw updErr;

          if (account.created_by_invitation_id) {
            await db
              .from('access_agent_invitations')
              .update({ status: 'activated', activated_at: nowIso })
              .eq('id', account.created_by_invitation_id);
          }

          void dispatchEmail({
            type: 'ACCESS_EMAIL_VERIFIED',
            to: updatedAccount.email,
            firstName: updatedAccount.first_name,
            agentName: updatedAccount.full_name,
            accessUrl: `${baseUrl}/access`,
            idempotencyKey: `access_email_verified_${account.id}`,
            db,
          }).catch(() => undefined);

          void dispatchEmail({
            type: 'ACCESS_ACCOUNT_ACTIVATED',
            to: updatedAccount.email,
            firstName: updatedAccount.first_name,
            agentName: updatedAccount.full_name,
            accessUrl: `${baseUrl}/access`,
            idempotencyKey: `access_activated_${account.id}`,
            db,
          }).catch(() => undefined);

          await recordAccessAudit(db, {
            actorType: 'agent',
            actorId: account.id,
            actorEmail: updatedAccount.email,
            accountId: account.id,
            invitationId: account.created_by_invitation_id || null,
            action: 'account_activated',
            ipHint,
          });

          return res.status(200).json({
            success: true,
            type: 'email_verify',
            activated: true,
            account: sanitizeAccountForClient(updatedAccount as any),
          });
        }

        // POST /api/access/auth/resend-verification
        if (sub === 'resend-verification') {
          if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
          const email = clean(body.email, 160).toLowerCase();
          if (!EMAIL_REGEX.test(email)) {
            return res.status(400).json({ success: false, error: 'Adresse email invalide.' });
          }

          const rlIp = checkAccessRateLimit('resend_verify_ip', ipHint, 8, 15 * 60 * 1000);
          const rlEmail = checkAccessRateLimit('resend_verify_email', email, 3, 15 * 60 * 1000);
          if (!rlIp.allowed || !rlEmail.allowed) {
            return res.status(429).json({
              success: false,
              error: `Veuillez patienter avant de redemander un email de confirmation.`,
            });
          }

          const { data: acc } = await db
            .from('access_accounts')
            .select('id, email, first_name, full_name, status, email_verified, pending_email')
            .or(`email.eq.${email},pending_email.eq.${email}`)
            .limit(1)
            .maybeSingle();

          if (acc && acc.status !== 'disabled' && acc.status !== 'suspended') {
            const isPendingChange = acc.pending_email === email;
            if (!acc.email_verified || isPendingChange) {
              const token = await issueAccessActionToken(db, {
                accountId: acc.id,
                tokenType: isPendingChange ? 'email_change' : 'email_verify',
                targetEmail: email,
                ttlMs: EMAIL_VERIFY_TTL_MS,
              });
              const verifyUrl = `${baseUrl}/access/verify-email?token=${encodeURIComponent(token.rawToken)}`;
              await dispatchEmail({
                type: 'ACCESS_EMAIL_VERIFICATION',
                to: email,
                firstName: acc.first_name,
                agentName: acc.full_name,
                verifyUrl,
                expiresAt: formatDateFr(token.expiresAt),
                idempotencyKey: `access_verify_resend_${acc.id}_${Date.now()}`,
                db,
              });
              await recordAccessAudit(db, {
                actorType: 'agent',
                actorId: acc.id,
                actorEmail: email,
                accountId: acc.id,
                action: 'verification_email_resent',
                ipHint,
              });
            }
          }

          return res.status(200).json({
            success: true,
            message:
              'Si un compte LUMARÉEL ACCESS en attente de vérification correspond à cette adresse, un nouvel email de confirmation vient d’être envoyé.',
          });
        }

        // POST /api/access/auth/login
        if (sub === 'login') {
          if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
          const email = clean(body.email, 160).toLowerCase();
          const password = String(body.password || '');
          const deviceId = clean(body.deviceId, 120) || null;
          const deviceLabel = clean(body.deviceLabel, 120) || null;

          if (!EMAIL_REGEX.test(email) || !password) {
            return res.status(400).json({ success: false, error: 'Adresse email et mot de passe requis.' });
          }

          const rlIp = checkAccessRateLimit('login_ip', ipHint, 20, 15 * 60 * 1000);
          const rlEmail = checkAccessRateLimit('login_email', email, 10, 15 * 60 * 1000);
          if (!rlIp.allowed || !rlEmail.allowed) {
            return res.status(429).json({
              success: false,
              error: `Trop de tentatives de connexion. Réessayez dans ${Math.max(rlIp.retryAfterSec, rlEmail.retryAfterSec)}s.`,
            });
          }

          const { data: account, error: accErr } = await db
            .from('access_accounts')
            .select('*')
            .eq('email', email)
            .maybeSingle();

          if (accErr) throw accErr;

          // Constant-work verification to avoid timing oracle on non-existent emails
          const passwordValid = account
            ? await verifyAccessPassword(password, account.password_hash)
            : await verifyAccessPassword(password, 'scrypt$16384$8$1$00000000000000000000000000000000$' + '00'.repeat(64));

          if (!account || !passwordValid) {
            await recordAccessAudit(db, {
              actorType: 'system',
              actorEmail: email,
              accountId: account?.id || null,
              action: 'login_failed',
              ipHint,
            });
            return res.status(401).json({
              success: false,
              code: 'INVALID_CREDENTIALS',
              error: 'Adresse email ou mot de passe LUMARÉEL ACCESS incorrect.',
            });
          }

          if (!account.email_verified || account.status === 'pending_verification') {
            return res.status(403).json({
              success: false,
              code: 'EMAIL_NOT_VERIFIED',
              email: account.email,
              error:
                'Votre adresse email n’est pas encore confirmée. Ouvrez l’email de confirmation reçu ou demandez un nouvel envoi.',
            });
          }

          if (account.status === 'suspended') {
            return res.status(403).json({
              success: false,
              code: 'ACCOUNT_SUSPENDED',
              error: account.status_reason
                ? `Votre compte LUMARÉEL ACCESS est suspendu : ${account.status_reason}`
                : 'Votre compte LUMARÉEL ACCESS est actuellement suspendu par l’administration.',
            });
          }

          if (account.status === 'disabled') {
            return res.status(403).json({
              success: false,
              code: 'ACCOUNT_DISABLED',
              error: 'Votre compte LUMARÉEL ACCESS a été désactivé par l’administration.',
            });
          }

          const nowIso = new Date().toISOString();
          const session = await createAccessSession(db, {
            accountId: account.id,
            deviceId,
            deviceLabel,
            req,
          });

          await db
            .from('access_accounts')
            .update({ last_login_at: nowIso, updated_at: nowIso })
            .eq('id', account.id);

          setAccessSessionCookie(res, session.rawToken);

          await recordAccessAudit(db, {
            actorType: 'agent',
            actorId: account.id,
            actorEmail: account.email,
            accountId: account.id,
            action: 'login_success',
            details: { deviceId, deviceLabel },
            ipHint,
          });

          return res.status(200).json({
            success: true,
            accessToken: session.rawToken,
            expiresAt: session.expiresAt,
            account: sanitizeAccountForClient({ ...account, last_login_at: nowIso }),
          });
        }

        // POST /api/access/auth/logout
        if (sub === 'logout') {
          if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
          const { token } = extractAccessSessionToken(req);
          if (token) {
            const tokenHash = sha256Hex(token);
            const { data: revokedSess } = await db
              .from('access_sessions')
              .update({
                revoked_at: new Date().toISOString(),
                revoke_reason: 'Déconnexion agent',
              })
              .eq('token_hash', tokenHash)
              .select('account_id')
              .maybeSingle();

            if (revokedSess?.account_id) {
              await recordAccessAudit(db, {
                actorType: 'agent',
                actorId: revokedSess.account_id,
                accountId: revokedSess.account_id,
                action: 'logout',
                ipHint,
              });
            }
          }
          clearAccessSessionCookie(res);
          return res.status(200).json({ success: true });
        }

        // POST /api/access/auth/forgot-password
        if (sub === 'forgot-password') {
          if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
          const email = clean(body.email, 160).toLowerCase();
          if (!EMAIL_REGEX.test(email)) {
            return res.status(400).json({ success: false, error: 'Adresse email invalide.' });
          }

          const rlIp = checkAccessRateLimit('forgot_ip', ipHint, 10, 15 * 60 * 1000);
          const rlEmail = checkAccessRateLimit('forgot_email', email, 4, 15 * 60 * 1000);
          if (!rlIp.allowed || !rlEmail.allowed) {
            return res.status(429).json({
              success: false,
              error: 'Trop de demandes de réinitialisation. Patientez quelques minutes.',
            });
          }

          const { data: acc } = await db
            .from('access_accounts')
            .select('id, email, first_name, full_name, status')
            .eq('email', email)
            .maybeSingle();

          if (acc && acc.status !== 'disabled') {
            const resetTok = await issueAccessActionToken(db, {
              accountId: acc.id,
              tokenType: 'password_reset',
              targetEmail: acc.email,
              ttlMs: PASSWORD_RESET_TTL_MS,
            });
            const resetUrl = `${baseUrl}/access/reset-password?token=${encodeURIComponent(resetTok.rawToken)}`;
            await dispatchEmail({
              type: 'ACCESS_PASSWORD_RESET',
              to: acc.email,
              firstName: acc.first_name,
              agentName: acc.full_name,
              resetUrl,
              expiresAt: formatDateFr(resetTok.expiresAt),
              idempotencyKey: `access_pwd_reset_${acc.id}_${Date.now()}`,
              db,
            });
            await recordAccessAudit(db, {
              actorType: 'agent',
              actorId: acc.id,
              actorEmail: acc.email,
              accountId: acc.id,
              action: 'password_reset_requested',
              ipHint,
            });
          }

          return res.status(200).json({
            success: true,
            message:
              'Si un compte agent LUMARÉEL ACCESS existe pour cette adresse email, un lien de réinitialisation indépendant vient de vous être envoyé.',
          });
        }

        // POST /api/access/auth/reset-password
        if (sub === 'reset-password') {
          if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
          const rl = checkAccessRateLimit('reset_pwd', ipHint, 12, 15 * 60 * 1000);
          if (!rl.allowed) {
            return res.status(429).json({
              success: false,
              error: `Trop de tentatives. Réessayez dans ${rl.retryAfterSec}s.`,
            });
          }

          const rawToken = clean(body.token, 200);
          const password = String(body.password || '');
          const passwordConfirm = String(body.passwordConfirm ?? password);

          if (!rawToken || rawToken.length < 16) {
            return res.status(400).json({ success: false, error: 'Lien de réinitialisation invalide.' });
          }
          const pwdCheck = evaluatePasswordStrength(password);
          if (!pwdCheck.valid) {
            return res.status(400).json({ success: false, error: pwdCheck.error });
          }
          if (password !== passwordConfirm) {
            return res.status(400).json({
              success: false,
              error: 'La confirmation du mot de passe ne correspond pas.',
            });
          }

          const tokenHash = sha256Hex(rawToken);
          const { data: tokenRow, error: tokErr } = await db
            .from('access_tokens')
            .select('*')
            .eq('token_hash', tokenHash)
            .eq('token_type', 'password_reset')
            .maybeSingle();

          if (tokErr) throw tokErr;
          if (!tokenRow || tokenRow.used_at || tokenRow.revoked_at) {
            return res.status(410).json({
              success: false,
              error: 'Ce lien de réinitialisation est invalide ou a déjà été utilisé.',
            });
          }
          if (new Date(tokenRow.expires_at).getTime() < Date.now()) {
            return res.status(410).json({
              success: false,
              error: 'Ce lien de réinitialisation a expiré. Effectuez une nouvelle demande.',
            });
          }

          const nowIso = new Date().toISOString();
          const { data: consumed } = await db
            .from('access_tokens')
            .update({ used_at: nowIso })
            .eq('id', tokenRow.id)
            .is('used_at', null)
            .select('id')
            .maybeSingle();
          if (!consumed) {
            return res.status(409).json({ success: false, error: 'Lien déjà utilisé.' });
          }

          const { data: account } = await db
            .from('access_accounts')
            .select('id, email, first_name, full_name, status')
            .eq('id', tokenRow.account_id)
            .maybeSingle();
          if (!account || account.status === 'disabled') {
            return res.status(403).json({ success: false, error: 'Compte agent introuvable ou désactivé.' });
          }

          const newHash = await hashAccessPassword(password);
          await db
            .from('access_accounts')
            .update({ password_hash: newHash, updated_at: nowIso })
            .eq('id', account.id);

          // Revoke all existing ACCESS sessions upon password reset
          await revokeAllAccessSessions(db, account.id, 'Mot de passe ACCESS réinitialisé');

          void dispatchEmail({
            type: 'ACCESS_PASSWORD_CHANGED',
            to: account.email,
            firstName: account.first_name,
            agentName: account.full_name,
            idempotencyKey: `access_pwd_changed_${tokenRow.id}`,
            db,
          }).catch(() => undefined);

          await recordAccessAudit(db, {
            actorType: 'agent',
            actorId: account.id,
            actorEmail: account.email,
            accountId: account.id,
            action: 'password_reset_completed',
            ipHint,
          });

          return res.status(200).json({
            success: true,
            message: 'Votre mot de passe LUMARÉEL ACCESS a été réinitialisé. Connectez-vous avec votre nouveau mot de passe.',
          });
        }

        return res.status(404).json({ success: false, error: 'Route d’authentification ACCESS introuvable.' });
      }

      // =========================================================================
      // C. AUTHENTICATED AGENT ENDPOINTS (STRICTLY ISOLATED ACCESS IDENTITY)
      // =========================================================================
      if (
        resource === 'me' ||
        resource === 'profile' ||
        resource === 'devices' ||
        resource === 'scan' ||
        resource === 'sync-offline'
      ) {
        // Admin device revocation route: POST /api/access/devices/:agentUserId/revoke
        if (resource === 'devices' && parts.length === 3 && parts[2] === 'revoke') {
          if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
          const adminCheck = await checkAdmin(req);
          if (!adminCheck.ok) return res.status(adminCheck.status).json({ success: false, error: adminCheck.error });
          const targetAgentId = clean(parts[1], 80);
          const reason = clean(body.reason || 'Réinitialisation par administrateur', 240);
          const nowIso = new Date().toISOString();

          const { data: revokedDevices, error: revErr } = await db
            .from('access_agent_devices')
            .update({
              status: 'revoked',
              revoked_at: nowIso,
              revoked_by: adminCheck.user.id,
              revoke_reason: reason,
            })
            .eq('agent_user_id', targetAgentId)
            .eq('status', 'active')
            .select('device_id, device_label');
          if (revErr) throw revErr;

          // Immediately revoke active ACCESS sessions bound to this account
          await revokeAllAccessSessions(db, targetAgentId, reason);

          const { data: targetAcc } = await db
            .from('access_accounts')
            .select('id, email, first_name, full_name')
            .eq('id', targetAgentId)
            .maybeSingle();

          if (targetAcc?.email) {
            void dispatchEmail({
              type: 'ACCESS_DEVICE_CHANGED',
              to: targetAcc.email,
              firstName: targetAcc.first_name,
              agentName: targetAcc.full_name,
              deviceLabel: revokedDevices?.[0]?.device_label || 'Appareil précédent',
              reason,
              idempotencyKey: `access_dev_revoked_${targetAgentId}_${Date.now()}`,
              db,
            }).catch(() => undefined);
          }

          await recordAccessAudit(db, {
            actorType: 'admin',
            actorId: adminCheck.user.id,
            actorEmail: adminCheck.user.email,
            accountId: targetAcc?.id || null,
            action: 'device_and_sessions_revoked',
            details: { reason, revokedCount: (revokedDevices || []).length },
            ipHint,
          });

          return res.status(200).json({ success: true });
        }

        // Authenticate strictly via isolated LUMARÉEL ACCESS session — NEVER Supabase customer session!
        const agentAuth = await getAuthenticatedAccessAgent(req, db);
        if (!agentAuth.ok) {
          return res.status(agentAuth.status).json({
            success: false,
            code: agentAuth.code,
            error: agentAuth.error,
          });
        }

        const { account, sessionId } = agentAuth.agent;
        const agentUserId = account.id;
        const agentEmail = account.email;

        // PATCH /api/access/profile
        if (resource === 'profile') {
          if (req.method !== 'PATCH') return methodNotAllowed(res, ['PATCH']);
          const nowIso = new Date().toISOString();
          const patch: Record<string, any> = { updated_at: nowIso };
          let emailChangeRequested = false;
          let passwordChanged = false;

          const nextFirst = body.firstName !== undefined ? clean(body.firstName, 80) : account.first_name;
          const nextLast = body.lastName !== undefined ? clean(body.lastName, 80) : account.last_name;
          if (!nextFirst || !nextLast) {
            return res.status(400).json({ success: false, error: 'Le prénom et le nom ne peuvent pas être vides.' });
          }
          if (body.firstName !== undefined || body.lastName !== undefined) {
            patch.first_name = nextFirst;
            patch.last_name = nextLast;
            patch.full_name = `${nextFirst} ${nextLast}`.trim();
          }
          if (body.phone !== undefined) {
            patch.phone = clean(body.phone, 40) || null;
          }
          if (body.avatarUrl !== undefined) {
            const av = clean(body.avatarUrl, 400);
            if (!isSafeHttpsUrl(av)) {
              return res.status(400).json({ success: false, error: 'URL de photo de profil invalide (https:// requis).' });
            }
            patch.avatar_url = av || null;
          }

          // Optional independent password update
          if (body.newPassword) {
            const currentPassword = String(body.currentPassword || '');
            const newPassword = String(body.newPassword || '');
            const newPasswordConfirm = String(body.newPasswordConfirm ?? newPassword);

            const { data: pwdRow } = await db
              .from('access_accounts')
              .select('password_hash')
              .eq('id', account.id)
              .single();

            const okCurr = pwdRow && (await verifyAccessPassword(currentPassword, pwdRow.password_hash));
            if (!okCurr) {
              return res.status(400).json({ success: false, error: 'Mot de passe actuel ACCESS incorrect.' });
            }
            const strength = evaluatePasswordStrength(newPassword);
            if (!strength.valid) {
              return res.status(400).json({ success: false, error: strength.error });
            }
            if (newPassword !== newPasswordConfirm) {
              return res.status(400).json({ success: false, error: 'La confirmation du nouveau mot de passe ne correspond pas.' });
            }
            patch.password_hash = await hashAccessPassword(newPassword);
            passwordChanged = true;
          }

          // Optional email change (strictly requires verification before switching `email`)
          const requestedNewEmail = body.newEmail !== undefined ? clean(body.newEmail, 160).toLowerCase() : '';
          if (requestedNewEmail && requestedNewEmail !== account.email) {
            if (!EMAIL_REGEX.test(requestedNewEmail)) {
              return res.status(400).json({ success: false, error: 'Nouvelle adresse email invalide.' });
            }
            const { data: existing } = await db
              .from('access_accounts')
              .select('id')
              .eq('email', requestedNewEmail)
              .neq('id', account.id)
              .maybeSingle();
            if (existing) {
              return res.status(409).json({
                success: false,
                error: 'Cette adresse email est déjà associée à un autre compte agent ACCESS.',
              });
            }
            patch.pending_email = requestedNewEmail;
            emailChangeRequested = true;
          }

          const { data: updated, error: updErr } = await db
            .from('access_accounts')
            .update(patch)
            .eq('id', account.id)
            .select(
              'id, email, first_name, last_name, full_name, phone, avatar_url, status, status_reason, email_verified, email_verified_at, pending_email, activated_at, allow_multi_device, last_login_at, suspended_at, disabled_at, created_at, updated_at'
            )
            .single();
          if (updErr) throw updErr;

          if (patch.full_name || patch.phone !== undefined) {
            await db
              .from('access_agent_assignments')
              .update({
                agent_name: updated.full_name,
                agent_phone: updated.phone || null,
                updated_at: nowIso,
              })
              .eq('agent_user_id', account.id);
          }

          if (passwordChanged) {
            await revokeAllAccessSessions(db, account.id, 'Mot de passe modifié par l’agent', {
              exceptSessionId: sessionId,
            });
            void dispatchEmail({
              type: 'ACCESS_PASSWORD_CHANGED',
              to: updated.email,
              firstName: updated.first_name,
              agentName: updated.full_name,
              idempotencyKey: `access_pwd_self_${account.id}_${Date.now()}`,
              db,
            }).catch(() => undefined);
          }

          if (emailChangeRequested && requestedNewEmail) {
            const tok = await issueAccessActionToken(db, {
              accountId: account.id,
              tokenType: 'email_change',
              targetEmail: requestedNewEmail,
              ttlMs: EMAIL_VERIFY_TTL_MS,
            });
            const verifyUrl = `${baseUrl}/access/verify-email?token=${encodeURIComponent(tok.rawToken)}`;
            await dispatchEmail({
              type: 'ACCESS_EMAIL_VERIFICATION',
              to: requestedNewEmail,
              firstName: updated.first_name,
              agentName: updated.full_name,
              verifyUrl,
              expiresAt: formatDateFr(tok.expiresAt),
              idempotencyKey: `access_email_chg_${account.id}_${Date.now()}`,
              db,
            });
          }

          await recordAccessAudit(db, {
            actorType: 'agent',
            actorId: account.id,
            actorEmail: updated.email,
            accountId: account.id,
            action: 'profile_updated',
            details: { passwordChanged, emailChangeRequested },
            ipHint,
          });

          return res.status(200).json({
            success: true,
            account: sanitizeAccountForClient(updated as any),
            emailChangeRequested,
            passwordChanged,
            message: emailChangeRequested
              ? 'Profil enregistré. Un email de confirmation a été envoyé à votre nouvelle adresse.'
              : passwordChanged
              ? 'Profil et mot de passe ACCESS mis à jour.'
              : 'Profil ACCESS mis à jour.',
          });
        }

        // POST /api/access/devices/challenge
        if (resource === 'devices' && parts[1] === 'challenge') {
          if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
          const deviceId = clean(body.deviceId, 120);
          if (!deviceId) {
            return res.status(400).json({ success: false, error: 'Identifiant d’appareil requis.' });
          }
          const ch = createDeviceBindChallenge(agentUserId, deviceId);
          return res.status(200).json({ success: true, ...ch });
        }

        // Fetch assignments for `me`, `devices/bind`, `scan`, `sync-offline`
        const { data: assignments, error: assignLookupErr } = await db
          .from('access_agent_assignments')
          .select('*')
          .eq('agent_user_id', agentUserId)
          .order('assigned_at', { ascending: false });

        if (assignLookupErr) throw assignLookupErr;
        const allAssignments = assignments || [];
        const activeAssignments = allAssignments.filter((a: any) => a.status === 'active');

        // GET /api/access/me
        if (resource === 'me') {
          if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
          const eventIds = Array.from(new Set(allAssignments.map((a: any) => a.event_id).filter(Boolean)));
          const gateIds = Array.from(
            new Set(
              allAssignments.flatMap((a: any) => [a.primary_gate_id, ...(a.allowed_gate_ids || [])]).filter(Boolean)
            )
          );

          const [eventsRes, gateMap, devicesRes, sessionsRes, logsRes] = await Promise.all([
            eventIds.length
              ? db.from('events').select('id, title, artist, date, time, venue, city, status').in('id', eventIds)
              : Promise.resolve({ data: [] }),
            fetchGateMap(db, gateIds),
            db
              .from('access_agent_devices')
              .select('id, device_id, device_label, platform, status, verified_signature, bound_at, last_seen_at, revoked_at')
              .eq('agent_user_id', agentUserId)
              .order('bound_at', { ascending: false }),
            db
              .from('access_sessions')
              .select('id, device_id, device_label, created_at, last_seen_at, expires_at')
              .eq('account_id', agentUserId)
              .is('revoked_at', null)
              .gt('expires_at', new Date().toISOString()),
            db
              .from('access_scan_logs')
              .select('id, event_id, gate_id, gate_name, ticket_serial, ticket_category, result, reason, scan_mode, created_at')
              .eq('agent_user_id', agentUserId)
              .order('created_at', { ascending: false })
              .limit(80),
          ]);

          const eventsMap = new Map<string, any>();
          for (const e of eventsRes.data || []) eventsMap.set(e.id, e);

          const mapAssignment = (a: any) => {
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
              endedAt: a.ended_at || null,
            };
          };

          const allDevices = devicesRes.data || [];
          const activeDevice = allDevices.find((d: any) => d.status === 'active') || null;
          const logs = logsRes.data || [];

          return res.status(200).json({
            success: true,
            account: sanitizeAccountForClient(account),
            agent: {
              userId: agentUserId,
              email: agentEmail,
              name: account.full_name,
              firstName: account.first_name,
              lastName: account.last_name,
              phone: account.phone || '',
              status: account.status,
              hasActiveAccess: activeAssignments.length > 0,
              inactiveStatuses: allAssignments
                .filter((a: any) => a.status !== 'active')
                .map((a: any) => ({ eventId: a.event_id, status: a.status })),
            },
            activeDevice: activeDevice
              ? {
                  id: activeDevice.id,
                  deviceId: activeDevice.device_id,
                  deviceLabel: activeDevice.device_label,
                  platform: activeDevice.platform,
                  verifiedSignature: Boolean(activeDevice.verified_signature),
                  boundAt: activeDevice.bound_at,
                  lastSeenAt: activeDevice.last_seen_at,
                }
              : null,
            devices: allDevices.map((d: any) => ({
              id: d.id,
              deviceId: d.device_id,
              deviceLabel: d.device_label,
              platform: d.platform,
              status: d.status,
              verifiedSignature: Boolean(d.verified_signature),
              boundAt: d.bound_at,
              lastSeenAt: d.last_seen_at,
              revokedAt: d.revoked_at || null,
            })),
            activeSessionsCount: (sessionsRes.data || []).length,
            assignments: activeAssignments.map(mapAssignment),
            missionHistory: allAssignments.map(mapAssignment),
            recentScans: logs,
            personalStats: {
              total: logs.length,
              accepted: logs.filter((l: any) => l.result === 'accepted').length,
              alreadyUsed: logs.filter((l: any) => l.result === 'already_used' || l.result === 'offline_conflict').length,
              refused: logs.filter((l: any) => !['accepted', 'already_used', 'offline_conflict'].includes(l.result)).length,
            },
          });
        }

        // POST /api/access/devices/bind (cryptographic ECDSA P-256 verification + 1-device rule)
        if (resource === 'devices' && parts[1] === 'bind') {
          if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
          const deviceId = clean(body.deviceId, 120);
          const deviceLabel = clean(body.deviceLabel || 'Appareil mobile', 120);
          const platform = clean(body.platform || 'web', 60);
          const publicKeyJwk = body.publicKeyJwk;
          const challenge = clean(body.challenge, 400);
          const signatureBase64 = clean(body.signatureBase64, 400);

          if (!deviceId || !publicKeyJwk || typeof publicKeyJwk !== 'object') {
            return res.status(400).json({ success: false, error: 'Empreinte cryptographique de l’appareil requise.' });
          }

          let verifiedSignature = false;
          const hasRealEcKey = Boolean(publicKeyJwk.kty === 'EC' && publicKeyJwk.x && publicKeyJwk.y);
          if (challenge || signatureBase64 || hasRealEcKey) {
            if (!challenge || !signatureBase64) {
              return res.status(400).json({
                success: false,
                error: 'Défi cryptographique et signature de l’appareil requis.',
              });
            }
            const sigCheck = verifyDeviceBindChallengeAndSignature({
              accountId: agentUserId,
              deviceId,
              challenge,
              signatureBase64,
              publicKeyJwk,
            });
            if (!sigCheck.ok) {
              return res.status(403).json({
                success: false,
                code: 'DEVICE_SIGNATURE_INVALID',
                error: sigCheck.error || 'Signature cryptographique de l’appareil invalide.',
              });
            }
            verifiedSignature = true;
          }

          const { data: existingDevices } = await db
            .from('access_agent_devices')
            .select('*')
            .eq('agent_user_id', agentUserId);

          const activeDevices = (existingDevices || []).filter((d: any) => d.status === 'active');
          const sameDevice = activeDevices.find((d: any) => d.device_id === deviceId);
          const nowIso = new Date().toISOString();

          if (sameDevice) {
            await db
              .from('access_agent_devices')
              .update({
                last_seen_at: nowIso,
                verified_signature: verifiedSignature || Boolean(sameDevice.verified_signature),
                last_challenge_verified_at: verifiedSignature ? nowIso : sameDevice.last_challenge_verified_at,
              })
              .eq('id', sameDevice.id);
            await db
              .from('access_sessions')
              .update({ device_id: deviceId, device_label: deviceLabel })
              .eq('id', sessionId);
            return res.status(200).json({ success: true, bound: true, deviceId, verifiedSignature });
          }

          if (activeDevices.length > 0 && !account.allow_multi_device) {
            return res.status(409).json({
              success: false,
              code: 'DEVICE_ALREADY_BOUND',
              error: `Votre compte agent est déjà lié à un autre appareil (${activeDevices[0].device_label || 'appareil enregistré'}). Un administrateur doit révoquer l’ancien appareil avant d’associer celui-ci.`,
            });
          }

          const hadPriorDevice = (existingDevices || []).length > 0;
          const { error: bindErr } = await db.from('access_agent_devices').insert({
            agent_user_id: agentUserId,
            device_id: deviceId,
            device_label: deviceLabel,
            public_key_jwk: publicKeyJwk,
            platform,
            status: 'active',
            verified_signature: verifiedSignature,
            last_challenge_verified_at: verifiedSignature ? nowIso : null,
            bound_at: nowIso,
            last_seen_at: nowIso,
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

          await db
            .from('access_sessions')
            .update({ device_id: deviceId, device_label: deviceLabel })
            .eq('id', sessionId);

          void dispatchEmail({
            type: hadPriorDevice ? 'ACCESS_DEVICE_CHANGED' : 'ACCESS_DEVICE_BOUND',
            to: agentEmail,
            firstName: account.first_name,
            agentName: account.full_name,
            deviceLabel,
            idempotencyKey: `access_dev_bind_${agentUserId}_${deviceId}`,
            db,
          }).catch(() => undefined);

          await recordAccessAudit(db, {
            actorType: 'agent',
            actorId: agentUserId,
            actorEmail: agentEmail,
            accountId: agentUserId,
            action: 'device_bound',
            details: { deviceId, deviceLabel, verifiedSignature },
            ipHint,
          });

          return res.status(201).json({ success: true, bound: true, deviceId, verifiedSignature });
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

          const { data: activeDevices } = await db
            .from('access_agent_devices')
            .select('*')
            .eq('agent_user_id', agentUserId)
            .eq('status', 'active');

          const matchedDevice = (activeDevices || []).find((d: any) => d.device_id === deviceId);
          if (!matchedDevice) {
            return {
              ok: false as const,
              status: 403,
              code: 'DEVICE_NOT_AUTHORIZED',
              error: 'Cet appareil n’est pas autorisé pour votre compte agent.',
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
            .eq('id', matchedDevice.id);

          return { ok: true as const, assignment, gate, activeDevice: matchedDevice };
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
            p_agent_name: account.full_name,
            p_device_id: deviceId,
            p_idempotency_key: idempotencyKey,
            p_scan_mode: scanMode,
            p_client_scanned_at: clientScannedAt,
          });

          const resultPayload = rpcErr
            ? await executeScanFallback(db, {
                ticketCode,
                eventId,
                gateId,
                gateName: check.gate.name,
                allowedCategories,
                agentUserId,
                agentName: account.full_name,
                deviceId,
                idempotencyKey,
                scanMode,
                clientScannedAt,
              })
            : rpcData;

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
              p_agent_name: account.full_name,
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
                  agentName: account.full_name,
                  deviceId,
                  idempotencyKey,
                  scanMode: 'offline_synced',
                  clientScannedAt,
                })
              : rpcData;

            results.push({ idempotencyKey, ...out });
          }

          return res.status(200).json({
            success: true,
            syncedCount: results.filter((r) => r.valid).length,
            conflictCount: results.filter((r) => r.status === 'OFFLINE_CONFLICT' || r.status === 'ALREADY_USED').length,
            results,
          });
        }
      }

      // =========================================================================
      // D. ADMIN LUMARÉEL ACCESS MODULE (strictly super_admin)
      // =========================================================================
      const adminAuth = await checkAdmin(req);
      if (!adminAuth.ok) {
        return res.status(adminAuth.status).json({ success: false, error: adminAuth.error });
      }

      // 1. GET /api/access/overview
      if (resource === 'overview') {
        if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
        const [gatesRes, assignmentsRes, invitationsRes, devicesRes, logsRes, eventsRes, accountsRes, auditRes] =
          await Promise.all([
            db.from('access_gates').select('*').order('created_at', { ascending: false }),
            db.from('access_agent_assignments').select('*').order('assigned_at', { ascending: false }),
            db.from('access_agent_invitations').select('*').order('created_at', { ascending: false }),
            db.from('access_agent_devices').select('*').eq('status', 'active'),
            db.from('access_scan_logs').select('*').order('created_at', { ascending: false }).limit(500),
            db.from('events').select('id, title, artist, date, time, venue, status, categories').order('date', { ascending: true }),
            db
              .from('access_accounts')
              .select(
                'id, email, first_name, last_name, full_name, phone, avatar_url, status, status_reason, email_verified, email_verified_at, pending_email, activated_at, allow_multi_device, last_login_at, suspended_at, disabled_at, created_at, updated_at'
              )
              .order('created_at', { ascending: false }),
            db.from('access_audit_logs').select('*').order('created_at', { ascending: false }).limit(120),
          ]);

        const baseMigrationMissing = [gatesRes, assignmentsRes, invitationsRes, devicesRes, logsRes].some((r) =>
          isMissingAccessSchemaError(r.error)
        );
        const identityMigrationMissing = [accountsRes, auditRes].some((r) => isMissingIdentitySchemaError(r.error));

        if (baseMigrationMissing) {
          return res.status(200).json({
            success: true,
            migrationRequired: true,
            identityMigrationRequired: true,
            stats: {
              totalGates: 0,
              activeGates: 0,
              activeAgents: 0,
              totalAccounts: 0,
              activeAccounts: 0,
              pendingVerificationAccounts: 0,
              suspendedAccounts: 0,
              disabledAccounts: 0,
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
            accounts: [],
            assignments: [],
            invitations: [],
            devices: [],
            recentLogs: [],
            auditLogs: [],
          });
        }

        const gates = (gatesRes.data || []).map(normalizeGateRow);
        const assignments = assignmentsRes.data || [];
        const invitations = invitationsRes.data || [];
        const devices = devicesRes.data || [];
        const logs = logsRes.data || [];
        const accounts = identityMigrationMissing
          ? []
          : (accountsRes.data || []).map((a: any) => sanitizeAccountForClient(a));
        const auditLogs = identityMigrationMissing ? [] : auditRes.data || [];

        return res.status(200).json({
          success: true,
          migrationRequired: false,
          identityMigrationRequired: identityMigrationMissing,
          stats: {
            totalGates: gates.length,
            activeGates: gates.filter((g: any) => g.isActive).length,
            activeAgents: assignments.filter((a: any) => a.status === 'active').length,
            totalAccounts: accounts.length,
            activeAccounts: accounts.filter((a: any) => a.status === 'active').length,
            pendingVerificationAccounts: accounts.filter((a: any) => a.status === 'pending_verification').length,
            suspendedAccounts: accounts.filter((a: any) => a.status === 'suspended').length,
            disabledAccounts: accounts.filter((a: any) => a.status === 'disabled').length,
            pendingInvitations: invitations.filter((i: any) =>
              ['created', 'sent', 'pending', 'started'].includes(String(i.status))
            ).length,
            boundDevices: devices.length,
            totalScans: logs.length,
            acceptedScans: logs.filter((l: any) => l.result === 'accepted').length,
            duplicateScans: logs.filter((l: any) => l.result === 'already_used').length,
            offlineConflicts: logs.filter((l: any) => l.result === 'offline_conflict').length,
            refusedScans: logs.filter((l: any) => !['accepted', 'already_used', 'offline_conflict'].includes(l.result)).length,
          },
          events: eventsRes.data || [],
          gates,
          accounts,
          assignments,
          invitations,
          devices,
          recentLogs: logs.slice(0, 100),
          auditLogs,
        });
      }

      // 2. GATES CRUD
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
      // Strictly decoupled from customer `public.users`! Missions/events are optional.
      if (resource === 'agents' && parts[1] === 'invite') {
        if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
        const agentEmail = clean(body.email, 160).toLowerCase();
        const rawFirst = clean(body.firstName, 80);
        const rawLast = clean(body.lastName, 80);
        const fallbackName = clean(body.name, 120);
        const firstName = rawFirst || fallbackName.split(/\s+/)[0] || '';
        const lastName = rawLast || fallbackName.split(/\s+/).slice(1).join(' ') || '';
        const agentName = `${firstName} ${lastName}`.trim() || fallbackName;
        const agentPhone = clean(body.phone, 40);
        const customMessage = clean(body.customMessage, 600);
        const eventId = clean(body.eventId, 100) || null;
        const primaryGateId = clean(body.primaryGateId, 80) || null;
        const allowedGateIds: string[] = Array.from(
          new Set([primaryGateId, ...(Array.isArray(body.allowedGateIds) ? body.allowedGateIds : [])].filter(Boolean))
        ) as string[];

        if (!EMAIL_REGEX.test(agentEmail) || !firstName) {
          return res.status(400).json({
            success: false,
            error: 'Prénom (ou nom) et adresse email valide sont requis.',
          });
        }

        if (eventId && !primaryGateId) {
          return res.status(400).json({
            success: false,
            error: 'Sélectionnez une porte principale lorsque vous pré-affectez un événement.',
          });
        }

        const [eventMeta, gateMap] = await Promise.all([
          fetchEventMeta(db, eventId),
          fetchGateMap(db, allowedGateIds),
        ]);
        const primaryGate = primaryGateId ? gateMap.get(primaryGateId) : null;
        if (eventId && !primaryGate) {
          return res.status(404).json({ success: false, error: 'Porte principale introuvable pour cet événement.' });
        }
        const allowedGateNames = allowedGateIds.map((id) => gateMap.get(id)?.name).filter(Boolean);

        // Check ONLY `access_accounts` — NEVER `public.users`!
        const { data: existingAccessAccount, error: accCheckErr } = await db
          .from('access_accounts')
          .select('id, email, first_name, full_name, status')
          .eq('email', agentEmail)
          .maybeSingle();

        if (accCheckErr && isMissingIdentitySchemaError(accCheckErr)) {
          return res.status(503).json({
            success: false,
            identityMigrationRequired: true,
            error:
              'La migration SQL d’identité isolée LUMARÉEL ACCESS (20261202050000) doit être exécutée dans Supabase avant d’inviter un agent.',
          });
        }

        if (existingAccessAccount?.id) {
          if (eventId && primaryGateId) {
            const nowIso = new Date().toISOString();
            const { data: assignment, error: assignErr } = await db
              .from('access_agent_assignments')
              .upsert(
                {
                  agent_user_id: existingAccessAccount.id,
                  agent_email: agentEmail,
                  agent_name: existingAccessAccount.full_name || agentName,
                  agent_phone: agentPhone || null,
                  event_id: eventId,
                  primary_gate_id: primaryGateId,
                  allowed_gate_ids: allowedGateIds,
                  status: 'active',
                  assigned_by: adminAuth.user.id,
                  assigned_at: nowIso,
                  ended_at: null,
                  updated_at: nowIso,
                },
                { onConflict: 'agent_user_id,event_id' }
              )
              .select('*')
              .single();
            if (assignErr) throw assignErr;

            const emailRes = await dispatchEmail({
              type: 'ACCESS_EVENT_ASSIGNMENT',
              to: agentEmail,
              firstName: existingAccessAccount.first_name,
              agentName: existingAccessAccount.full_name || agentName,
              eventTitle: eventMeta?.title,
              eventDate: eventMeta?.date,
              eventVenue: eventMeta?.venue,
              gateName: primaryGate?.name,
              allowedGates: allowedGateNames,
              customMessage: customMessage || undefined,
              accessUrl: `${baseUrl}/access`,
              idempotencyKey: `access_assign_${assignment.id}_${Date.now()}`,
              db,
            });

            await recordAccessAudit(db, {
              actorType: 'admin',
              actorId: adminAuth.user.id,
              actorEmail: adminAuth.user.email,
              accountId: existingAccessAccount.id,
              action: 'mission_assigned',
              details: { eventId, primaryGateId },
              ipHint,
            });

            return res.status(201).json({
              success: true,
              mode: 'assigned_existing',
              assignment,
              emailSent: emailRes.sent,
              emailReason: emailRes.reason,
            });
          }

          return res.status(409).json({
            success: false,
            code: 'ACCESS_ACCOUNT_EXISTS',
            error:
              'Un compte agent LUMARÉEL ACCESS existe déjà pour cette adresse email. Vous pouvez l’affecter directement à une mission depuis la liste des comptes agents.',
          });
        }

        // Prevent active duplicate invitation for same email
        const { data: existingInvites } = await db
          .from('access_agent_invitations')
          .select('id, status, expires_at')
          .eq('agent_email', agentEmail)
          .in('status', ['created', 'sent', 'pending', 'started']);

        const activeDup = (existingInvites || []).find(
          (i: any) => new Date(i.expires_at).getTime() > Date.now()
        );
        if (activeDup) {
          return res.status(409).json({
            success: false,
            code: 'DUPLICATE_INVITATION',
            error:
              'Une invitation active existe déjà pour cette adresse email. Utilisez « Renvoyer » ou « Révoquer » dans le suivi des invitations.',
          });
        }

        const { raw: rawToken, hash: tokenHash } = generateOpaqueToken('');
        const nowIso = new Date().toISOString();
        const expiresAt = new Date(Date.now() + INVITATION_TTL_MS).toISOString();

        const { data: invitation, error: invErr } = await db
          .from('access_agent_invitations')
          .insert({
            token_hash: tokenHash,
            first_name: firstName,
            last_name: lastName,
            agent_email: agentEmail,
            agent_name: agentName,
            agent_phone: agentPhone || null,
            event_id: eventId,
            primary_gate_id: primaryGateId,
            allowed_gate_ids: allowedGateIds,
            custom_message: customMessage || null,
            status: 'sent',
            sent_at: nowIso,
            invited_by: adminAuth.user.id,
            expires_at: expiresAt,
          })
          .select('*')
          .single();
        if (invErr) throw invErr;

        const inviteUrl = `${baseUrl}/access/invite?token=${encodeURIComponent(rawToken)}`;
        const emailRes = await dispatchEmail({
          type: 'ACCESS_INVITATION',
          to: agentEmail,
          firstName,
          agentName,
          eventTitle: eventMeta?.title,
          eventDate: eventMeta?.date,
          eventVenue: eventMeta?.venue,
          gateName: primaryGate?.name,
          allowedGates: allowedGateNames,
          customMessage: customMessage || undefined,
          inviteUrl,
          expiresAt: formatDateFr(expiresAt),
          idempotencyKey: `access_inv_${invitation.id}`,
          db,
        });

        await recordAccessAudit(db, {
          actorType: 'admin',
          actorId: adminAuth.user.id,
          actorEmail: adminAuth.user.email,
          invitationId: invitation.id,
          action: 'invitation_created',
          details: { agentEmail, eventId, emailSent: emailRes.sent },
          ipHint,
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
          if (existing.status === 'activated' || existing.status === 'accepted') {
            return res.status(409).json({
              success: false,
              error: 'Cette invitation a déjà abouti à la création d’un compte. Suspendez ou désactivez le compte agent à la place.',
            });
          }
          await db
            .from('access_agent_invitations')
            .update({ status: 'revoked', revoked_at: new Date().toISOString() })
            .eq('id', inviteId);
          await recordAccessAudit(db, {
            actorType: 'admin',
            actorId: adminAuth.user.id,
            actorEmail: adminAuth.user.email,
            invitationId: inviteId,
            action: 'invitation_revoked',
            details: { agentEmail: existing.agent_email },
            ipHint,
          });
          return res.status(200).json({ success: true });
        }

        if (action === 'resend') {
          if (existing.status === 'activated' || existing.status === 'accepted') {
            return res.status(409).json({
              success: false,
              error: 'Impossible de renvoyer une invitation déjà acceptée.',
            });
          }
          const { raw: rawToken, hash: tokenHash } = generateOpaqueToken('');
          const nowIso = new Date().toISOString();
          const expiresAt = new Date(Date.now() + INVITATION_TTL_MS).toISOString();

          const { data: updated, error: updErr } = await db
            .from('access_agent_invitations')
            .update({
              token_hash: tokenHash,
              status: 'sent',
              sent_at: nowIso,
              revoked_at: null,
              expires_at: expiresAt,
            })
            .eq('id', inviteId)
            .select('*')
            .single();
          if (updErr) throw updErr;

          const [eventMeta, gateMap] = await Promise.all([
            fetchEventMeta(db, updated.event_id),
            fetchGateMap(db, [updated.primary_gate_id, ...(updated.allowed_gate_ids || [])].filter(Boolean)),
          ]);
          const inviteUrl = `${baseUrl}/access/invite?token=${encodeURIComponent(rawToken)}`;
          const emailRes = await dispatchEmail({
            type: 'ACCESS_INVITATION_RESENT',
            to: updated.agent_email,
            firstName: updated.first_name || undefined,
            agentName: updated.agent_name,
            eventTitle: eventMeta?.title,
            eventDate: eventMeta?.date,
            eventVenue: eventMeta?.venue,
            gateName: updated.primary_gate_id ? gateMap.get(updated.primary_gate_id)?.name : undefined,
            allowedGates: (updated.allowed_gate_ids || []).map((id: string) => gateMap.get(id)?.name).filter(Boolean),
            customMessage: updated.custom_message || undefined,
            inviteUrl,
            expiresAt: formatDateFr(expiresAt),
            idempotencyKey: `access_inv_resend_${updated.id}_${Date.now()}`,
            db,
          });

          await recordAccessAudit(db, {
            actorType: 'admin',
            actorId: adminAuth.user.id,
            actorEmail: adminAuth.user.email,
            invitationId: inviteId,
            action: 'invitation_resent',
            details: { agentEmail: updated.agent_email, emailSent: emailRes.sent },
            ipHint,
          });

          return res.status(200).json({
            success: true,
            inviteUrl,
            emailSent: emailRes.sent,
            emailReason: emailRes.reason,
          });
        }
      }

      // 5. INDEPENDENT ACCESS ACCOUNTS LIFECYCLE & MISSION ASSIGNMENT
      if (resource === 'accounts' && parts.length >= 2) {
        const accountId = clean(parts[1], 80);
        const action = parts[2] || '';

        const { data: targetAcc, error: accFindErr } = await db
          .from('access_accounts')
          .select('*')
          .eq('id', accountId)
          .maybeSingle();
        if (accFindErr) throw accFindErr;
        if (!targetAcc) {
          return res.status(404).json({ success: false, error: 'Compte agent ACCESS introuvable.' });
        }

        // PATCH /api/access/accounts/:accountId/status
        if (action === 'status') {
          if (req.method !== 'PATCH') return methodNotAllowed(res, ['PATCH']);
          const nextStatus = body.status ? clean(body.status, 40) : null;
          const reason = clean(body.reason, 240);
          const nowIso = new Date().toISOString();
          const patch: Record<string, any> = { updated_at: nowIso };

          if (body.allowMultiDevice !== undefined) {
            patch.allow_multi_device = Boolean(body.allowMultiDevice);
          }

          if (nextStatus) {
            if (!['active', 'suspended', 'disabled'].includes(nextStatus)) {
              return res.status(400).json({ success: false, error: 'Statut de compte ACCESS invalide.' });
            }
            if (nextStatus === 'active' && !targetAcc.email_verified) {
              return res.status(400).json({
                success: false,
                error: 'L’agent doit d’abord confirmer son adresse email avant l’activation.',
              });
            }
            patch.status = nextStatus;
            patch.status_reason = nextStatus === 'active' ? null : reason || null;
            if (nextStatus === 'suspended') patch.suspended_at = nowIso;
            if (nextStatus === 'disabled') patch.disabled_at = nowIso;
            if (nextStatus === 'active') {
              patch.suspended_at = null;
              patch.disabled_at = null;
              patch.activated_at = targetAcc.activated_at || nowIso;
            }
          }

          const { data: updated, error: updErr } = await db
            .from('access_accounts')
            .update(patch)
            .eq('id', accountId)
            .select(
              'id, email, first_name, last_name, full_name, phone, avatar_url, status, status_reason, email_verified, email_verified_at, pending_email, activated_at, allow_multi_device, last_login_at, suspended_at, disabled_at, created_at, updated_at'
            )
            .single();
          if (updErr) throw updErr;

          if (nextStatus === 'suspended' || nextStatus === 'disabled') {
            await revokeAllAccessSessions(
              db,
              accountId,
              reason || (nextStatus === 'suspended' ? 'Compte ACCESS suspendu' : 'Compte ACCESS désactivé')
            );
            void dispatchEmail({
              type: nextStatus === 'suspended' ? 'ACCESS_ACCOUNT_SUSPENDED' : 'ACCESS_ACCOUNT_DISABLED',
              to: updated.email,
              firstName: updated.first_name,
              agentName: updated.full_name,
              reason: reason || undefined,
              idempotencyKey: `access_acc_${nextStatus}_${accountId}_${Date.now()}`,
              db,
            }).catch(() => undefined);
          } else if (nextStatus === 'active' && targetAcc.status !== 'active') {
            void dispatchEmail({
              type: 'ACCESS_ACCOUNT_REACTIVATED',
              to: updated.email,
              firstName: updated.first_name,
              agentName: updated.full_name,
              accessUrl: `${baseUrl}/access`,
              idempotencyKey: `access_acc_reactivated_${accountId}_${Date.now()}`,
              db,
            }).catch(() => undefined);
          }

          await recordAccessAudit(db, {
            actorType: 'admin',
            actorId: adminAuth.user.id,
            actorEmail: adminAuth.user.email,
            accountId,
            action: 'account_status_updated',
            details: { from: targetAcc.status, to: updated.status, reason, allowMultiDevice: updated.allow_multi_device },
            ipHint,
          });

          return res.status(200).json({
            success: true,
            account: sanitizeAccountForClient(updated as any),
          });
        }

        // POST /api/access/accounts/:accountId/assign
        if (action === 'assign') {
          if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
          if (targetAcc.status === 'disabled') {
            return res.status(409).json({
              success: false,
              error: 'Impossible d’affecter un compte désactivé. Réactivez-le d’abord.',
            });
          }
          const eventId = clean(body.eventId, 100);
          const primaryGateId = clean(body.primaryGateId, 80);
          const allowedGateIds: string[] = Array.from(
            new Set([primaryGateId, ...(Array.isArray(body.allowedGateIds) ? body.allowedGateIds : [])].filter(Boolean))
          );

          if (!eventId || !primaryGateId) {
            return res.status(400).json({ success: false, error: 'Événement et porte principale requis.' });
          }

          const [eventMeta, gateMap] = await Promise.all([
            fetchEventMeta(db, eventId),
            fetchGateMap(db, allowedGateIds),
          ]);
          const primaryGate = gateMap.get(primaryGateId);
          if (!primaryGate) {
            return res.status(404).json({ success: false, error: 'Porte principale introuvable.' });
          }

          const nowIso = new Date().toISOString();
          const { data: assignment, error: assignErr } = await db
            .from('access_agent_assignments')
            .upsert(
              {
                agent_user_id: targetAcc.id,
                agent_email: targetAcc.email,
                agent_name: targetAcc.full_name,
                agent_phone: targetAcc.phone || null,
                event_id: eventId,
                primary_gate_id: primaryGateId,
                allowed_gate_ids: allowedGateIds,
                status: 'active',
                assigned_by: adminAuth.user.id,
                assigned_at: nowIso,
                ended_at: null,
                updated_at: nowIso,
              },
              { onConflict: 'agent_user_id,event_id' }
            )
            .select('*')
            .single();
          if (assignErr) throw assignErr;

          const emailRes = await dispatchEmail({
            type: 'ACCESS_EVENT_ASSIGNMENT',
            to: targetAcc.email,
            firstName: targetAcc.first_name,
            agentName: targetAcc.full_name,
            eventTitle: eventMeta?.title,
            eventDate: eventMeta?.date,
            eventVenue: eventMeta?.venue,
            gateName: primaryGate.name,
            allowedGates: allowedGateIds.map((id) => gateMap.get(id)?.name).filter(Boolean),
            accessUrl: `${baseUrl}/access`,
            idempotencyKey: `access_assign_${assignment.id}_${Date.now()}`,
            db,
          });

          await recordAccessAudit(db, {
            actorType: 'admin',
            actorId: adminAuth.user.id,
            actorEmail: adminAuth.user.email,
            accountId: targetAcc.id,
            action: 'mission_assigned',
            details: { eventId, primaryGateId },
            ipHint,
          });

          return res.status(201).json({
            success: true,
            assignment,
            emailSent: emailRes.sent,
          });
        }
      }

      // 6. ASSIGNMENTS UPDATE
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
          void dispatchEmail({
            type: 'ACCESS_MISSION_COMPLETED',
            to: updated.agent_email,
            agentName: updated.agent_name,
            eventTitle: eventMeta?.title,
            gateName: primaryGateName,
            idempotencyKey: `access_completed_${updated.id}_${Date.now()}`,
            db,
          }).catch(() => undefined);
        } else if ((nextStatus === 'suspended' || nextStatus === 'revoked') && current.status !== nextStatus) {
          void dispatchEmail({
            type: 'ACCESS_ACCESS_REVOKED',
            to: updated.agent_email,
            agentName: updated.agent_name,
            eventTitle: eventMeta?.title,
            reason: clean(body.reason || (nextStatus === 'suspended' ? 'Accès temporairement suspendu' : 'Accès révoqué'), 200),
            idempotencyKey: `access_revoked_${updated.id}_${Date.now()}`,
            db,
          }).catch(() => undefined);
        } else if (body.primaryGateId || body.allowedGateIds) {
          void dispatchEmail({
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

      // 7. LOGS & REPORTS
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
      if (isMissingAccessSchemaError(err) || isMissingIdentitySchemaError(err)) {
        return res.status(503).json({
          success: false,
          migrationRequired: isMissingAccessSchemaError(err),
          identityMigrationRequired: isMissingIdentitySchemaError(err),
          error:
            'Tables LUMARÉEL ACCESS non initialisées dans Supabase. Copiez et exécutez le script SQL dans Supabase → SQL Editor, puis actualisez.',
        });
      }
      return res.status(500).json({
        success: false,
        error: err?.message || 'Erreur serveur LUMARÉEL ACCESS.',
      });
    }
  };
}

export default createAccessHandler();

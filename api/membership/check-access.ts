import crypto from 'crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getAuthenticatedUser, isServerAdminEmail, methodNotAllowed, serviceDb } from '../_lib/supabase.js';

const clean = (v: unknown, max = 200) => String(v ?? '').trim().slice(0, max);

function hashNfcUid(rawInput: string): string {
  const trimmed = clean(rawInput, 200);
  if (/^nfc_[a-f0-9]{48}$/i.test(trimmed)) return trimmed.toLowerCase();
  const canonical = trimmed.replace(/[\s:-]+/g, '').toUpperCase();
  const digest = crypto.createHash('sha256').update(`lumareel_nfc_v1:${canonical}`).digest('hex').slice(0, 48);
  return `nfc_${digest}`;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);

  const db = serviceDb();
  if (!db) {
    return res.status(503).json({
      success: false,
      authorized: false,
      reason: 'Service de vérification Black Card indisponible.',
    });
  }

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

  // Exiger un jeton scanner valide OU une session administrateur authentifiée
  const scannerToken = clean(body.scannerToken, 200);
  let authorizedActor = clean(body.operatorId || 'Agent LUMAREEL', 120);
  let isAuthorizedCaller = false;

  if (scannerToken) {
    const { data: tok } = await db
      .from('scanner_tokens')
      .select('id,event_id,is_active,expires_at')
      .eq('token', scannerToken)
      .maybeSingle();
    if (tok && tok.is_active !== false && (!tok.expires_at || new Date(tok.expires_at).getTime() > Date.now())) {
      isAuthorizedCaller = true;
    }
  }

  if (!isAuthorizedCaller) {
    const auth = await getAuthenticatedUser(req);
    if (auth?.user?.email) {
      if (isServerAdminEmail(auth.user.email)) {
        isAuthorizedCaller = true;
        authorizedActor = auth.user.email;
      } else {
        const { data: role } = await auth.db.rpc('lumareel_current_admin_role');
        if (role && ['super_admin', 'box_office', 'gate_agent'].includes(String(role))) {
          isAuthorizedCaller = true;
          authorizedActor = auth.user.email;
        }
      }
    }
  }

  if (!isAuthorizedCaller) {
    return res.status(401).json({
      success: false,
      authorized: false,
      reason: 'Accès scanner ou administrateur requis pour contrôler une Black Card.',
    });
  }

  const identifier = clean(body.cardIdentifier, 240);
  const scanMethodRaw = clean(body.scanMethod || 'qr_code', 40);
  const scanMethod =
    scanMethodRaw === 'chip_read' || scanMethodRaw === 'nfc_desfire'
      ? 'nfc_desfire'
      : scanMethodRaw === 'manual_override'
        ? 'manual_override'
        : 'qr_code';

  if (!identifier) {
    return res.status(400).json({
      success: false,
      authorized: false,
      reason: 'Identifiant de carte ou lecture NFC manquant.',
    });
  }

  try {
    let matchedCard: any = null;
    let matchedVia = 'card_number';

    // 1. Vérification par puce NFC enregistrée (empreinte SHA-256 ou référence directe)
    const hashedRef = hashNfcUid(identifier);
    const { data: credRows } = await db
      .from('membership_chip_credentials')
      .select('id,card_id,credential_status,chip_type')
      .or(`chip_reference.eq.${hashedRef},chip_reference.eq.${identifier}`)
      .order('created_at', { ascending: false })
      .limit(5);

    const activeCred = (credRows || []).find((c: any) => c.credential_status === 'active');
    const revokedCred = !activeCred ? (credRows || [])[0] : null;

    if (activeCred) {
      const { data: card } = await db.from('membership_cards').select('*').eq('id', activeCred.card_id).maybeSingle();
      if (card) {
        matchedCard = card;
        matchedVia = 'nfc_chip';
      }
    } else if (revokedCred && scanMethod === 'nfc_desfire') {
      return res.status(200).json({
        success: true,
        authorized: false,
        reason: 'Cette puce NFC physique a été révoquée ou remplacée.',
      });
    }

    // 2. Vérification par jeton QR révocable (SHA-256)
    if (!matchedCard) {
      const tokenHash = crypto.createHash('sha256').update(identifier).digest('hex');
      const { data: qrRow } = await db
        .from('membership_qr_tokens')
        .select('id,card_id,revoked_at')
        .eq('token_hash', tokenHash)
        .maybeSingle();

      if (qrRow) {
        if (qrRow.revoked_at) {
          return res.status(200).json({
            success: true,
            authorized: false,
            reason: 'Ce QR Code a été révoqué. Demandez au membre d’actualiser sa carte.',
          });
        }
        const { data: card } = await db.from('membership_cards').select('*').eq('id', qrRow.card_id).maybeSingle();
        if (card) {
          matchedCard = card;
          matchedVia = 'qr_token';
          await db.from('membership_qr_tokens').update({ last_verified_at: new Date().toISOString() }).eq('id', qrRow.id);
        }
      }
    }

    // 3. Vérification par numéro de carte LMR-BC-XXXX
    if (!matchedCard) {
      const { data: cardByNumber } = await db
        .from('membership_cards')
        .select('*')
        .ilike('card_number', identifier)
        .maybeSingle();
      if (cardByNumber) {
        matchedCard = cardByNumber;
        matchedVia = 'card_number';
      }
    }

    if (!matchedCard) {
      return res.status(200).json({
        success: true,
        authorized: false,
        reason:
          scanMethod === 'nfc_desfire'
            ? 'Puce NFC non reconnue ou non liée à un compte LUMAREEL Black Card.'
            : 'LUMAREEL Black Card introuvable.',
      });
    }

    const isExpired = matchedCard.expires_at ? new Date(matchedCard.expires_at).getTime() < Date.now() : false;
    const isActive = matchedCard.card_status === 'active' && !isExpired;
    const reason = isActive
      ? 'Accès membre LUMAREEL Black Card autorisé.'
      : isExpired
        ? 'Carte membre expirée.'
        : matchedCard.card_status === 'suspended'
          ? 'Carte membre suspendue.'
          : 'Carte membre révoquée.';

    try {
      await db.from('membership_scan_logs').insert({
        card_id: matchedCard.id,
        event_id: body.eventId && body.eventId !== 'all_events' ? String(body.eventId) : null,
        scan_method: scanMethod,
        verification_result: isActive ? 'AUTHORIZED' : 'DENIED',
        rejection_reason: isActive ? null : reason,
        operator_id: authorizedActor,
        metadata: { matchedVia, accessPointType: clean(body.accessPointType, 60) },
      });
    } catch {
      // Non-blocking audit log
    }

    return res.status(200).json({
      success: true,
      authorized: isActive,
      cardNumber: matchedCard.card_number,
      cardholderName: matchedCard.cardholder_name,
      cardStatus: matchedCard.card_status,
      matchedVia,
      reason,
      entitlement: isActive ? { benefitName: 'LUMAREEL Black Card · Membre actif' } : null,
    });
  } catch (err: any) {
    console.error('[membership/check-access]', err?.message || err);
    return res.status(500).json({
      success: false,
      authorized: false,
      reason: 'Erreur lors de la vérification Black Card.',
    });
  }
}

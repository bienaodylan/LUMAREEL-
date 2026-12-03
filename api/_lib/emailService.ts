import type { SupabaseClient } from '@supabase/supabase-js';
import { jsPDF } from 'jspdf';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import QRCode from 'qrcode';
import { resolveMx, resolve4 } from 'node:dns/promises';

export interface EmailSendResult {
  sent: boolean;
  provider: 'resend' | 'none';
  id?: string;
  reason?: string;
}

const DEFAULT_FROM = 'LUMAREEL CO. <billets@lumareel.co>';
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;


const emailDomainCache = new Map<string, { valid: boolean; checkedAt: number }>();
const EMAIL_DOMAIN_CACHE_TTL = 10 * 60 * 1000;

/** Vérifie le format de l'adresse et l'existence d'un serveur de réception du domaine. */
export async function isDeliverableEmailAddress(value: string): Promise<boolean> {
  const email = String(value || '').trim().toLowerCase();
  const strictFormat = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;
  if (!strictFormat.test(email) || email.length > 254) return false;
  const [local, domain] = email.split('@');
  if (!local || local.length > 64 || domain.length > 253 || domain.includes('..')) return false;
  const cached = emailDomainCache.get(domain);
  if (cached && Date.now() - cached.checkedAt < EMAIL_DOMAIN_CACHE_TTL) return cached.valid;
  let valid = false;
  try {
    const mxRecords = await resolveMx(domain);
    valid = mxRecords.length > 0;
    if (!valid) valid = (await resolve4(domain)).length > 0;
  } catch {
    try {
      valid = (await resolve4(domain)).length > 0;
    } catch {
      valid = false;
    }
  }
  emailDomainCache.set(domain, { valid, checkedAt: Date.now() });
  return valid;
}

function escapeHtml(input: unknown): string {
  return String(input ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}


async function loadOfficialLogo(): Promise<Buffer> {
  // Le fichier fait partie du dépôt et du déploiement : aucun téléchargement réseau.
  return readFile(join(process.cwd(), 'public', 'assets', 'logo-lumareel.png'));
}

async function loadOfficialAvatar(): Promise<Buffer> {
  try {
    return await readFile(join(process.cwd(), 'public', 'assets', 'logo-lumareel-avatar.png'));
  } catch {
    return readFile(join(process.cwd(), 'public', 'apple-touch-icon.png'));
  }
}

function getSenderEmailOnly(): string {
  const from = getResendFromAddress();
  const match = from.match(/<([^>]+)>/);
  return (match?.[1] || from || 'billets@lumareel.co').trim();
}

function renderLumareelProfileHeader(subtitle = 'Billetterie & Expériences Live'): string {
  const senderAddress = escapeHtml(getSenderEmailOnly());
  return `
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#080808;border-bottom:1px solid #222222;">
    <tr>
      <td style="padding:20px 24px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
          <tr>
            <td width="56" valign="middle" style="width:56px;padding-right:14px;">
              <img src="cid:lumareel-avatar" alt="LUMAREEL CO." width="48" height="48" style="display:block;width:48px;height:48px;border-radius:50%;border:1.5px solid rgba(255,255,255,0.24);background:#080808;object-fit:cover;outline:none;text-decoration:none;" />
            </td>
            <td valign="middle" align="left">
              <img src="cid:lumareel-logo" alt="LUMAREEL CO." width="148" style="display:block;width:148px;max-width:100%;height:auto;border:0;outline:none;text-decoration:none;margin-bottom:4px;" />
              <div style="font-size:10px;letter-spacing:0.14em;color:#b8b8b8;text-transform:uppercase;line-height:1.4;">${escapeHtml(subtitle)}</div>
              <div style="font-size:11px;color:#888888;line-height:1.3;margin-top:2px;">${senderAddress} · Expéditeur officiel</div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>`;
}

export function isResendConfigured(): boolean {
  return Boolean((process.env.RESEND_API_KEY || '').trim());
}

export function normalizeLumareelBrand(value: string): string {
  return String(value || '')
    .replace(/LUMAR[ÉÈÊË]EL/g, 'LUMAREEL')
    .replace(/Lumar[éèêë]el/g, 'Lumareel')
    .replace(/lumar[éèêë]el/g, 'lumareel');
}

export function getResendFromAddress(): string {
  const custom = normalizeLumareelBrand((process.env.RESEND_FROM_EMAIL || '').trim());
  return custom || DEFAULT_FROM;
}

async function logEmailToSupabase(
  db: SupabaseClient | null,
  record: {
    recipient: string;
    subject: string;
    type: string;
    orderRef?: string;
    status: string;
    providerId?: string;
    reason?: string;
  }
) {
  if (!db) return;
  try {
    const { error } = await db.from('transactional_emails').insert({
      id: `eml_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      recipient: record.recipient,
      subject: record.subject,
      type: record.type,
      order_ref: record.orderRef || null,
      status: record.status,
      content_preview: record.providerId
        ? `Resend ID: ${record.providerId}`
        : record.reason
        ? `Échec : ${record.reason}`.slice(0, 500)
        : record.subject,
      sent_at: new Date().toISOString(),
    });
    if (error) console.error('[email] Journal transactional_emails :', error.message);
  } catch (err: any) {
    // Journal non bloquant
    console.error('[email] Journal transactional_emails :', err?.message || err);
  }
}

export async function sendResendEmail(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
  type: string;
  orderRef?: string;
  attachments?: Array<{ filename: string; content: string; content_id?: string }>;
  db?: SupabaseClient | null;
}): Promise<EmailSendResult> {
  const recipient = String(params.to || '').trim().toLowerCase();
  if (!(await isDeliverableEmailAddress(recipient))) {
    return { sent: false, provider: 'none', reason: 'Adresse e-mail invalide ou domaine sans serveur de réception vérifiable.' };
  }
  // Identifiant interne des comptes « nom d'utilisateur » : aucune boîte de réception derrière.
  if (recipient.endsWith('@membres.lumareel.co')) {
    const reason = 'Adresse interne de compte membre (pas de boîte e-mail réelle).';
    console.warn(`[email] ${params.type} ignoré pour ${recipient} : ${reason}`);
    return { sent: false, provider: 'none', reason };
  }

  const normalizedSubject = normalizeLumareelBrand(params.subject);
  const rawNormalizedHtml = normalizeLumareelBrand(params.html);
  // Garantit que 100 % des e-mails sortants incluent la photo de profil officielle LUMAREEL CO.
  const normalizedHtml = rawNormalizedHtml.includes('cid:lumareel-avatar')
    ? rawNormalizedHtml
    : wrapLumareelEmailLayout(normalizedSubject, rawNormalizedHtml);
  const normalizedText = normalizeLumareelBrand(params.text);

  const apiKey = (process.env.RESEND_API_KEY || '').trim();
  if (!apiKey) {
    const reason = 'RESEND_API_KEY non configurée dans les variables d’environnement serveur.';
    console.error(`[email] ${params.type} non envoyé à ${recipient} : ${reason}`);
    await logEmailToSupabase(params.db || null, {
      recipient,
      subject: normalizedSubject,
      type: params.type,
      orderRef: params.orderRef,
      status: 'failed',
      reason,
    });
    return { sent: false, provider: 'none', reason };
  }

  const emailAttachments: Array<{ filename: string; content: string; content_id?: string; content_type?: string }> = [
    ...(params.attachments || []),
  ];
  if (normalizedHtml.includes('cid:lumareel-avatar') && !emailAttachments.some((item) => item.content_id === 'lumareel-avatar')) {
    try {
      const avatar = await loadOfficialAvatar();
      emailAttachments.push({
        filename: 'logo-lumareel-avatar.png',
        content: avatar.toString('base64'),
        content_id: 'lumareel-avatar',
        content_type: 'image/png',
      });
    } catch (avatarError: any) {
      console.warn('[email] Photo de profil LUMAREEL indisponible :', avatarError?.message || avatarError);
    }
  }
  if (normalizedHtml.includes('cid:lumareel-logo') && !emailAttachments.some((item) => item.content_id === 'lumareel-logo')) {
    try {
      const logo = await loadOfficialLogo();
      emailAttachments.push({
        filename: 'logo-lumareel.png',
        content: logo.toString('base64'),
        content_id: 'lumareel-logo',
        content_type: 'image/png',
      });
    } catch (logoError: any) {
      console.warn('[email] Logo LUMAREEL indisponible :', logoError?.message || logoError);
    }
  }

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        from: getResendFromAddress(),
        to: [recipient],
        subject: normalizedSubject,
        html: normalizedHtml,
        text: normalizedText,
        ...(emailAttachments.length ? { attachments: emailAttachments } : {}),
      }),
    });

    const raw = await response.text();
    let data: any = {};
    try {
      data = raw ? JSON.parse(raw) : {};
    } catch {
      data = { message: raw.slice(0, 300) };
    }

    if (!response.ok) {
      const reason = data?.message || `Erreur Resend HTTP ${response.status}`;
      console.error(`[email] Resend a refusé ${params.type} pour ${recipient} : ${reason}`);
      await logEmailToSupabase(params.db || null, {
        recipient,
        subject: normalizedSubject,
        type: params.type,
        orderRef: params.orderRef,
        status: 'failed',
        reason,
      });
      return { sent: false, provider: 'resend', reason };
    }

    await logEmailToSupabase(params.db || null, {
      recipient,
      subject: normalizedSubject,
      type: params.type,
      orderRef: params.orderRef,
      status: 'sent',
      providerId: data?.id,
    });

    return {
      sent: true,
      provider: 'resend',
      id: data?.id,
    };
  } catch (error: any) {
    const reason = error?.message || 'Erreur réseau Resend.';
    console.error(`[email] Erreur réseau ${params.type} pour ${recipient} : ${reason}`);
    await logEmailToSupabase(params.db || null, {
      recipient,
      subject: normalizedSubject,
      type: params.type,
      orderRef: params.orderRef,
      status: 'failed',
      reason,
    });
    return { sent: false, provider: 'resend', reason };
  }
}

function wrapLumareelEmailLayout(title: string, bodyHtml: string): string {
  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:0;background:#f5f5f4;color:#111111;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f5f5f4;padding:28px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#ffffff;border:1px solid #dddddd;border-radius:0;overflow:hidden;">
          <tr>
            <td style="padding:0;">
              ${renderLumareelProfileHeader('Billetterie & Expériences Live')}
            </td>
          </tr>
          <tr>
            <td style="padding:26px 24px;color:#111111;font-size:14px;line-height:1.65;">
              ${bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:18px 24px;text-align:center;border-top:1px solid #e5e5e5;font-size:11px;color:#777777;">
              LUMAREEL CO. · Abidjan, Côte d’Ivoire · Infoline : +225 01 53 508 210
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function wrapOrderConfirmationEmailLayout(title: string, bodyHtml: string): string {
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:0;background:#f5f5f4;color:#171717;font-family:Arial,Helvetica,sans-serif;">
<span style="display:none!important;visibility:hidden;opacity:0;color:transparent;height:0;width:0;overflow:hidden;">Votre réservation LUMAREEL est confirmée. Le rendez-vous est pris.</span>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f5f5f4;padding:24px 12px;"><tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:640px;background:#ffffff;border:1px solid #dddddd;">
<tr><td style="padding:0;">${renderLumareelProfileHeader('Confirmation officielle')}</td></tr>
<tr><td style="padding:0;">${bodyHtml}</td></tr>
<tr><td style="padding:24px 28px 28px;background:#080808;color:#ffffff;"><div style="font-size:10px;letter-spacing:.18em;color:#aaaaaa;margin-bottom:10px;">LUMAREEL CO.</div><div style="font-family:Georgia,serif;font-size:19px;line-height:1.35;color:#ffffff;">Certaines expériences ne se racontent pas. Elles se vivent.</div><div style="font-size:11px;line-height:1.7;color:#aaaaaa;margin-top:16px;">Assistance : +225 01 53 508 210<br>Abidjan, Côte d’Ivoire</div></td></tr>
</table></td></tr></table></body></html>`;
}

function wrapTicketDeliveryEmailLayout(title: string, bodyHtml: string): string {
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:0;background:#f5f5f4;color:#202020;font-family:Arial,Helvetica,sans-serif;">
<span style="display:none!important;visibility:hidden;opacity:0;color:transparent;height:0;width:0;overflow:hidden;">Vos billets officiels sont disponibles en ligne.</span>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f5f5f4;padding:24px 12px;"><tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#ffffff;border:1px solid #dddddd;">
<tr><td style="padding:0;">${renderLumareelProfileHeader('Billetterie officielle')}</td></tr>
<tr><td style="padding:28px 24px;color:#333;font-size:14px;line-height:1.7;">${bodyHtml}</td></tr>
<tr><td style="padding:17px 24px;text-align:center;border-top:1px solid #dddddd;font-size:11px;line-height:1.6;color:#85827c;">LUMAREEL CO. · Abidjan, Côte d’Ivoire<br>Assistance : +225 01 53 508 210</td></tr>
</table></td></tr></table></body></html>`;
}

export async function createOfficialTicketPdf(params: {
  eventTitle: string; eventDate: string; eventTime?: string; eventVenue: string;
  categoryName: string; holderName: string; serialNumber: string; ticketToken: string;
  artistName?: string; categoryPrice?: number;
}): Promise<string> {
  const qrDataUrl = await QRCode.toDataURL(params.ticketToken, { errorCorrectionLevel: 'H', margin: 1, width: 900 });
  const logoBuffer = await loadOfficialLogo();
  const logoDataUrl = 'data:image/png;base64,' + logoBuffer.toString('base64');
  const w = 180, h = 112;
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: [w, h], compress: true });
  pdf.setFillColor(255,255,255); pdf.rect(0,0,w,h,'F');
  pdf.setDrawColor(0,0,0); pdf.setLineWidth(0.35); pdf.rect(4,4,w-8,h-8,'S');
  pdf.setFillColor(8,8,8); pdf.rect(9,6.5,40,10,'F');
  pdf.addImage(logoDataUrl,'PNG',11.5,8.2,35,6.5);
  pdf.setTextColor(0,0,0); pdf.setFont('helvetica','normal'); pdf.setFontSize(6.5); pdf.text('BILLET OFFICIEL · ACCÈS ÉVÉNEMENT',9,21);
  pdf.setFont('helvetica','bold'); pdf.setFontSize(15);
  const titleLines = pdf.splitTextToSize(params.eventTitle || 'ÉVÉNEMENT LUMAREEL',112).slice(0,2);
  pdf.text(titleLines,9,30);
  let y = titleLines.length > 1 ? 41 : 37;
  const rows: Array<[string,string]> = [['ARTISTE',params.artistName || ''],['DATE / HEURE',[params.eventDate,params.eventTime].filter(Boolean).join(' · ')],['LIEU',params.eventVenue || ''],['CATÉGORIE',params.categoryName || ''],['PRIX',Number.isFinite(params.categoryPrice) ? Math.round(params.categoryPrice!).toLocaleString('fr-FR')+' FCFA' : '']];
  for (const [label,value] of rows.filter(([,v])=>String(v||'').trim())) {
    pdf.setFont('helvetica','bold'); pdf.setFontSize(5.5); pdf.setTextColor(100,100,100); pdf.text(label,9,y);
    pdf.setFont('helvetica','normal'); pdf.setFontSize(7); pdf.setTextColor(0,0,0);
    pdf.text(pdf.splitTextToSize(String(value),105).slice(0,1),9,y+3.5); y += 8;
  }
  pdf.setDrawColor(170,170,170); pdf.line(9,88,125,88);
  pdf.setFont('helvetica','bold'); pdf.setFontSize(5.5); pdf.setTextColor(90,90,90); pdf.text('TITULAIRE',9,95);
  pdf.setFont('helvetica','bold'); pdf.setFontSize(8); pdf.setTextColor(0,0,0); pdf.text(pdf.splitTextToSize(params.holderName || 'INVITÉ',72).slice(0,1),9,101);
  pdf.setFont('courier','bold'); pdf.setFontSize(6.5); pdf.text(String(params.serialNumber || ''),125,101,{align:'right',maxWidth:45});
  pdf.addImage(qrDataUrl,'PNG',133,31,37,37);
  pdf.setFont('helvetica','bold'); pdf.setFontSize(5.5); pdf.setTextColor(0,0,0); pdf.text('QR CODE D’ACCÈS',151.5,72,{align:'center'});
  pdf.setFont('helvetica','normal'); pdf.setFontSize(5); pdf.setTextColor(90,90,90); pdf.text('Billet individuel · QR code à présenter à l’entrée',151.5,77,{align:'center',maxWidth:42});
  return Buffer.from(pdf.output('arraybuffer')).toString('base64');
}
function wrapTicketTransferEmailLayout(title: string, bodyHtml: string): string {
  return `<!DOCTYPE html>
<html lang="fr"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:0;background:#f5f5f4;color:#202020;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f5f5f4;padding:28px 14px;"><tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#ffffff;border:1px solid #dddddd;border-radius:0;overflow:hidden;">
<tr><td style="padding:0;">${renderLumareelProfileHeader('Transfert de billet officiel')}</td></tr>
<tr><td style="padding:30px 28px 26px;color:#333;font-size:14px;line-height:1.7;">${bodyHtml}</td></tr>
<tr><td style="padding:18px 24px;text-align:center;border-top:1px solid #dddddd;font-size:11px;line-height:1.6;color:#85827c;">LUMAREEL CO. · Abidjan, Côte d’Ivoire<br/>Infoline : +225 01 53 508 210</td></tr>
</table><div style="max-width:560px;padding:14px 8px 0;font-size:10px;line-height:1.5;color:#99958e;text-align:center;">Cet e-mail concerne exclusivement le transfert d’un billet LUMAREEL.</div>
</td></tr></table></body></html>`;
}

export async function sendTicketConfirmationEmail(params: {
  to: string;
  customerName: string;
  orderReference: string;
  eventTitle: string;
  eventDate: string;
  eventVenue: string;
  categoryName: string;
  totalAmount: number;
  currency?: string;
  tickets: Array<{ serialNumber: string; holderName: string }>;
  eventDescription?: string;
  eventImage?: string;
  eventTime?: string;
  db?: SupabaseClient | null;
}): Promise<EmailSendResult> {
  const firstName = String(params.customerName || '').trim().split(/\\s+/)[0] || 'Bonjour';
  const quantity = params.tickets.length;
  const subject = `Vous y êtes. Votre réservation est confirmée — ${params.eventTitle}`;
  const poster = /^https:\/\//i.test(params.eventImage || '') ? params.eventImage : '';
  const hero = poster
    ? `<img src="${escapeHtml(poster)}" alt="Visuel officiel de ${escapeHtml(params.eventTitle)}" width="640" style="display:block;width:100%;height:auto;border:0;">`
    : `<div style="background:#080808;padding:34px 28px 38px;color:#ffffff;"><div style="font-size:10px;letter-spacing:.2em;color:#aaaaaa;margin-bottom:16px;">CONFIRMATION DE RÉSERVATION</div><div style="font-family:Georgia,serif;font-size:42px;line-height:1.05;letter-spacing:-.03em;color:#ffffff;">Vous y êtes.</div><div style="font-size:13px;line-height:1.5;color:#cccccc;margin-top:15px;">${escapeHtml(params.eventTitle)}</div></div>`;
  const detailRows = [
    ['DATE', params.eventDate], ['HEURE', params.eventTime], ['LIEU', params.eventVenue],
    ['CATÉGORIE', params.categoryName], ['BILLETS', quantity ? String(quantity) : '']
  ].filter(([,value]) => String(value || '').trim());
  const details = detailRows.map(([label,value]) => `<tr><td style="padding:12px 0;border-bottom:1px solid #e7e7e4;font-size:9px;letter-spacing:.14em;color:#888;width:30%;vertical-align:top;">${label}</td><td style="padding:12px 0;border-bottom:1px solid #e7e7e4;font-size:13px;color:#222;font-weight:600;">${escapeHtml(value)}</td></tr>`).join('');
  const description = String(params.eventDescription || '').trim();
  const bodyHtml = `
    ${hero}
    <div style="padding:28px 28px 10px;">
      <div style="font-size:10px;letter-spacing:.18em;color:#555555;margin-bottom:13px;">OFFICIAL CONFIRMATION</div>
      <h1 style="font-family:Georgia,serif;font-size:29px;line-height:1.15;font-weight:400;letter-spacing:-.02em;margin:0 0 20px;color:#171717;">Le rendez-vous est pris.</h1>
      <p style="font-size:14px;line-height:1.75;margin:0 0 12px;">Bonjour ${escapeHtml(firstName)},</p>
      <p style="font-size:14px;line-height:1.75;margin:0 0 24px;color:#444;">Votre réservation est confirmée. Nous sommes heureux de vous compter parmi les participants de <strong>${escapeHtml(params.eventTitle)}</strong>. Une expérience se prépare. Nous vous donnons rendez-vous pour un moment que nous espérons mémorable.</p>
      <div style="margin:24px 0 10px;font-size:10px;letter-spacing:.18em;color:#888;">LE RENDEZ-VOUS</div>
      <div style="font-family:Georgia,serif;font-size:23px;line-height:1.25;color:#171717;margin-bottom:10px;">${escapeHtml(params.eventTitle)}</div>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-top:1px solid #222;border-bottom:1px solid #e7e7e4;">${details}</table>
      ${description ? `<div style="padding:22px 0 8px;"><div style="font-size:10px;letter-spacing:.16em;color:#888;margin-bottom:9px;">À PROPOS DE L’EXPÉRIENCE</div><p style="font-family:Georgia,serif;font-size:16px;line-height:1.6;color:#444;margin:0;">${escapeHtml(description)}</p></div>` : ''}
      <div style="margin:24px 0 10px;padding:16px 0;border-top:1px solid #e7e7e4;border-bottom:1px solid #e7e7e4;">
        <div style="font-size:10px;letter-spacing:.15em;color:#888;margin-bottom:7px;">RÉFÉRENCE DE COMMANDE</div>
        <div style="font-size:13px;font-weight:700;color:#222;">${escapeHtml(params.orderReference)}</div>
      </div>
      <p style="font-size:12px;line-height:1.7;color:#666;margin:20px 0 25px;">Vos billets officiels vous sont transmis dans un e-mail de billetterie distinct. Conservez cet e-mail de confirmation pour retrouver les informations de votre réservation.</p>
    </div>`;
  const text = [
    'YOUR RESERVATION IS CONFIRMED', `Le rendez-vous est pris : ${params.eventTitle}`, '',
    `Bonjour ${firstName}, votre réservation est confirmée.`,
    `Date : ${params.eventDate || 'Non communiquée'}`,
    `Heure : ${params.eventTime || 'Non communiquée'}`,
    `Lieu : ${params.eventVenue || 'Non communiqué'}`,
    `Catégorie : ${params.categoryName || 'Non communiquée'}`,
    `Nombre de billets : ${quantity}`,
    `Référence : ${params.orderReference}`,
    '', 'Vos billets officiels vous sont transmis dans un e-mail de billetterie distinct.',
    'LUMAREEL CO. · Assistance : +225 01 53 508 210'
  ].join('\n');
  return sendResendEmail({
    to: params.to, subject, html: wrapOrderConfirmationEmailLayout(subject, bodyHtml), text,
    type: 'ticket_confirmation', orderRef: params.orderReference, db: params.db,
  });
}

export async function sendTicketDeliveryEmail(params: {
  to: string; customerName: string; orderReference: string; eventTitle: string;
  eventDate: string; eventTime?: string; eventVenue: string; categoryName: string;
  tickets: Array<{ serialNumber: string; holderName: string; token: string }>;
  ticketDesignUrl?: string; artistName?: string; categoryPrice?: number; db?: SupabaseClient | null;
}): Promise<EmailSendResult> {
  const subject = `Vos billets sont prêts — ${params.eventTitle}`;
  const validTickets = params.tickets.filter(t => t.serialNumber && t.token);
  if (!validTickets.length) return { sent: false, provider: 'none', reason: 'Aucun billet actif avec jeton QR disponible.' };
  const rows = [['Événement',params.eventTitle],['Date',params.eventDate],['Heure',params.eventTime],['Lieu',params.eventVenue],['Catégorie',params.categoryName],['Référence',params.orderReference],['Nombre de billets',String(validTickets.length)]].filter(([,v])=>String(v||'').trim()).map(([k,v])=>`<tr><td style="padding:9px 0;color:#777;font-size:12px;border-bottom:1px solid #dddddd;">${k}</td><td style="padding:9px 0;color:#222;font-size:12px;font-weight:600;border-bottom:1px solid #dddddd;">${escapeHtml(v)}</td></tr>`).join('');
  const firstName = String(params.customerName||'').trim().split(/\s+/)[0] || 'Bonjour';
  const cards = validTickets.map((ticket,index)=>{
    const token = encodeURIComponent(ticket.token);
    const online = `https://ticket.lumareel.co/api/tickets/online?token=${token}`;
    const pdf = `https://ticket.lumareel.co/api/tickets/pdf?token=${token}&download=1`;
    return `<div style="border:1px solid #dddddd;background:#fff;padding:14px 16px;margin:10px 0;"><div style="font-size:10px;letter-spacing:.12em;color:#555555;font-weight:700;">BILLET ${index+1}</div><div style="font-size:14px;font-weight:700;color:#222;margin:5px 0;">${escapeHtml(params.eventTitle)}</div><div style="font-size:12px;color:#777;">${escapeHtml(ticket.holderName||params.customerName)} · ${escapeHtml(ticket.serialNumber)}</div><a href="${online}" style="display:inline-block;margin:12px 7px 0 0;padding:12px 18px;background:#171717;color:#fff;text-decoration:none;font-size:11px;font-weight:700;">VOIR MON BILLET</a><a href="${pdf}" style="display:inline-block;margin-top:12px;padding:12px 18px;border:1px solid #555555;color:#555555;text-decoration:none;font-size:11px;font-weight:700;">TÉLÉCHARGER LE BILLET EN PDF</a></div>`;
  }).join('');
  const body = `<div style="font-size:10px;letter-spacing:.16em;color:#555555;font-weight:700;margin-bottom:12px;">BILLETTERIE OFFICIELLE</div><h1 style="font-size:25px;line-height:1.2;color:#171717;margin:0 0 18px;">Vos billets sont prêts.</h1><p>Bonjour <strong>${escapeHtml(firstName)}</strong>,</p><p style="color:#555;">Votre commande est confirmée. Vos billets sont accessibles depuis les liens sécurisés ci-dessous. Vous pouvez consulter chaque billet ou ouvrir directement son PDF personnalisé.</p><table role="presentation" width="100%" cellspacing="0" cellpadding="0">${rows}</table><div style="margin:22px 0 10px;font-size:11px;letter-spacing:.12em;color:#555555;font-weight:700;">VOS BILLETS — ACCÈS EN LIGNE</div>${cards}<p style="font-size:13px;line-height:1.7;color:#555;">Téléchargez le PDF personnalisé depuis le bouton dédié. Présentez le QR code correspondant lors de votre arrivée.</p><p style="font-size:12px;color:#777;">Assistance : +225 01 53 508 210</p><p style="font-weight:600;color:#333;">L’équipe LUMAREEL CO.</p>`;
  const text = [`Bonjour ${firstName},`,`Votre commande ${params.orderReference} est confirmée. Vos billets pour ${params.eventTitle} sont disponibles en ligne.`,...validTickets.map((t,i)=>`Billet ${i+1} : https://ticket.lumareel.co/api/tickets/online?token=${encodeURIComponent(t.token)}`),'Téléchargez le billet au format PDF depuis le lien dédié. Présentez le QR code à votre arrivée.','Assistance : +225 01 53 508 210'].join('\n');
  return sendResendEmail({to:params.to,subject,html:wrapTicketDeliveryEmailLayout(subject,body),text,type:'ticket_delivery',orderRef:params.orderReference,db:params.db});
}

export async function sendBlackCardActivationEmail(params: {
  to: string;
  cardholderName: string;
  cardNumber: string;
  expiresAt: string;
  orderReference?: string;
  db?: SupabaseClient | null;
}): Promise<EmailSendResult> {
  const subject = `Bienvenue au Club — Votre LUMAREEL Black Card (${params.cardNumber})`;
  const expiresFormatted = (() => {
    try {
      return new Date(params.expiresAt).toLocaleDateString('fr-FR', {
        day: '2-digit',
        month: 'long',
        year: 'numeric',
      });
    } catch {
      return params.expiresAt;
    }
  })();

  const bodyHtml = `
    <p style="margin:0 0 14px;">Bonjour <strong>${escapeHtml(params.cardholderName)}</strong>,</p>
    <p style="margin:0 0 18px;">Félicitations ! Votre <strong>LUMAREEL Black Card</strong> est activée. Tous vos accès privilégiés sont disponibles dès maintenant dans votre application.</p>
    <div style="background:#ffffff;border:1px solid rgba(0,0,0,0.18);border-radius:0;padding:18px;margin:18px 0;">
      <div style="font-size:11px;letter-spacing:0.2em;color:#555555;text-transform:uppercase;">LUMAREEL BLACK CARD</div>
      <div style="font-size:20px;font-weight:800;color:#111111;font-family:monospace;margin:8px 0;">${escapeHtml(params.cardNumber)}</div>
      <div style="font-size:13px;color:#555555;">Titulaire : <strong>${escapeHtml(params.cardholderName)}</strong></div>
      <div style="font-size:12px;color:#555555;margin-top:4px;">Valable jusqu’au ${escapeHtml(expiresFormatted)} (3 ans)</div>
    </div>
    <p style="margin:0;font-size:13px;color:#555555;">Votre carte physique noire LUMAREEL est en cours de préparation et sera livrée en moins de 24h.</p>
  `;

  const text = [
    `Bonjour ${params.cardholderName},`,
    ``,
    `Votre LUMAREEL Black Card est désormais active !`,
    `Référence membre : ${params.cardNumber}`,
    `Validité : jusqu'au ${expiresFormatted} (3 ans)`,
    `Livraison de votre carte physique : en moins de 24h.`,
    ``,
    `LUMAREEL CO.`,
  ].join('\n');

  return sendResendEmail({
    to: params.to,
    subject,
    html: wrapLumareelEmailLayout(subject, bodyHtml),
    text,
    type: 'black_card_activation',
    orderRef: params.orderReference || params.cardNumber,
    db: params.db,
  });
}

export async function sendTicketTransferEmail(params: {
  to: string;
  recipientName: string;
  senderName: string;
  eventTitle: string;
  eventDate: string;
  eventVenue: string;
  categoryName: string;
  serialNumber: string;
  ticketToken: string;
  db?: SupabaseClient | null;
}): Promise<EmailSendResult> {
  const subject = `${params.senderName} vous a transféré un billet — ${params.eventTitle}`;
  const bodyHtml = `
    <div style="font-size:11px;letter-spacing:.16em;text-transform:uppercase;color:#555555;font-weight:700;margin:0 0 10px;">Billetterie officielle</div>
    <h1 style="font-size:25px;line-height:1.2;letter-spacing:-.03em;color:#171717;margin:0 0 18px;font-weight:700;">Vous avez reçu un billet.</h1>
    <p style="margin:0 0 14px;">Bonjour <strong>${escapeHtml(params.recipientName)}</strong>,</p>
    <p style="margin:0 0 22px;"><strong>${escapeHtml(params.senderName)}</strong> vient de vous transférer un billet LUMAREEL. Le billet a été réémis à votre nom : vous êtes désormais le titulaire du nouvel accès.</p>
    <div style="border:1px solid #dddddd;background:#ffffff;padding:18px 20px;margin:20px 0;">
      <div style="font-size:17px;line-height:1.35;font-weight:700;color:#171717;margin-bottom:12px;">${escapeHtml(params.eventTitle)}</div>
      <div style="font-size:13px;color:#55534f;line-height:1.8;">Date : ${escapeHtml(params.eventDate)}<br/>Lieu : ${escapeHtml(params.eventVenue)}<br/>Catégorie : ${escapeHtml(params.categoryName)}</div>
      <div style="font-size:11px;letter-spacing:.04em;color:#555555;margin-top:13px;">RÉFÉRENCE DU BILLET · ${escapeHtml(params.serialNumber)}</div>
    </div>
    <div style="padding:17px 18px;border-left:3px solid #111111;background:#ffffff;margin:22px 0;">
      <div style="font-weight:700;color:#202020;margin-bottom:5px;">Votre billet officiel est disponible dans votre espace sécurisé.</div>
      <div style="font-size:13px;color:#55534f;">Consultez votre billet en ligne et ouvrez son PDF personnalisé depuis le bouton dédié. Présentez son QR code à l’entrée de l’événement.</div>
    </div>
    <div style="margin:22px 0;"><a href="https://ticket.lumareel.co/api/tickets/online?token=${encodeURIComponent(params.ticketToken)}" style="display:inline-block;padding:13px 18px;background:#171717;color:#fff;text-decoration:none;font-size:11px;font-weight:700;letter-spacing:.08em;">VOIR MON BILLET</a></div>\n    <p style="margin:20px 0 0;font-size:12px;color:#77736c;">Besoin d’aide ? Contactez l’équipe LUMAREEL CO. au +225 01 53 508 210.</p>
    <p style="margin:24px 0 0;color:#333;font-weight:600;">À très bientôt,<br/>L’équipe LUMAREEL CO.</p>
  `;
  const text = [
    `Bonjour ${params.recipientName},`, ``,
    `${params.senderName} vous a transféré un billet LUMAREEL pour ${params.eventTitle}.`,
    `Date : ${params.eventDate}`, `Lieu : ${params.eventVenue}`, `Catégorie : ${params.categoryName}`,
    `Référence du billet : ${params.serialNumber}`, ``,
    `Votre billet est accessible en ligne : https://ticket.lumareel.co/api/tickets/online?token=${encodeURIComponent(params.ticketToken)}`,
    `Le billet précédent a été désactivé.`, `Assistance : +225 01 53 508 210`, `L’équipe LUMAREEL CO.`,
  ].join('\n');
  return sendResendEmail({
    to: params.to,
    subject,
    html: wrapTicketTransferEmailLayout(subject, bodyHtml),
    text,
    type: 'ticket_transfer',
    orderRef: params.serialNumber,
    db: params.db,
  });
}


export async function sendTicketTransferSenderNoticeEmail(params: {
  to: string;
  senderName: string;
  recipientName: string;
  recipientEmail: string;
  eventTitle: string;
  serialNumber: string;
  db?: SupabaseClient | null;
}): Promise<EmailSendResult> {
  const subject = `Confirmation : votre billet a été transféré — ${params.eventTitle}`;
  const bodyHtml = `
    <div style="font-size:11px;letter-spacing:.16em;text-transform:uppercase;color:#555555;font-weight:700;margin:0 0 10px;">Confirmation de transfert</div>
    <h1 style="font-size:25px;line-height:1.2;letter-spacing:-.03em;color:#171717;margin:0 0 18px;font-weight:700;">Votre billet a été transféré.</h1>
    <p style="margin:0 0 14px;">Bonjour <strong>${escapeHtml(params.senderName)}</strong>,</p>
    <p style="margin:0 0 22px;">Le transfert de votre billet pour <strong>${escapeHtml(params.eventTitle)}</strong> a bien été effectué à destination de <strong>${escapeHtml(params.recipientName)}</strong>.</p>
    <div style="border:1px solid #dddddd;background:#ffffff;padding:18px 20px;margin:20px 0;">
      <div style="font-size:16px;font-weight:700;color:#171717;margin-bottom:12px;">Récapitulatif du transfert</div>
      <div style="font-size:13px;color:#55534f;line-height:1.9;">Événement : <strong>${escapeHtml(params.eventTitle)}</strong><br/>Destinataire : <strong>${escapeHtml(params.recipientName)}</strong><br/>E-mail : ${escapeHtml(params.recipientEmail)}<br/>Ancienne référence : ${escapeHtml(params.serialNumber)}</div>
      <div style="font-size:11px;letter-spacing:.05em;color:#555555;font-weight:700;margin-top:13px;">TRANSFERT EFFECTUÉ · ANCIEN BILLET DÉSACTIVÉ</div>
    </div>
    <div style="padding:17px 18px;border-left:3px solid #111111;background:#ffffff;margin:22px 0;">
      <div style="font-weight:700;color:#202020;margin-bottom:5px;">Votre ancien billet n’est plus valable.</div>
      <div style="font-size:13px;color:#55534f;">Son QR code a été désactivé et ne permettra plus d’accéder à l’événement. Un nouveau billet a été émis pour le destinataire indiqué ci-dessus.</div>
    </div>
    <p style="margin:20px 0 0;font-size:12px;color:#77736c;">Si vous n’êtes pas à l’origine de ce transfert, contactez immédiatement notre équipe au +225 01 53 508 210.</p>
    <p style="margin:24px 0 0;color:#333;font-weight:600;">L’équipe LUMAREEL CO.</p>
  `;
  const text = [
    `Bonjour ${params.senderName},`,
    `Votre billet pour ${params.eventTitle} a bien été transféré à ${params.recipientName} (${params.recipientEmail}).`,
    `Votre ancien billet (${params.serialNumber}) est désactivé ; son QR code ne permet plus l’accès.`,
    `Un nouveau billet a été émis au nom du destinataire.`,
    `Si vous n’êtes pas à l’origine de ce transfert, contactez le +225 01 53 508 210.`,
    `L’équipe LUMAREEL CO.`,
  ].join('\n');
  return sendResendEmail({
    to: params.to,
    subject,
    html: wrapTicketTransferEmailLayout(subject, bodyHtml),
    text,
    type: 'ticket_transfer_sender_notice',
    orderRef: params.serialNumber,
    db: params.db,
  });
}

export async function sendPasswordResetEmail(params: {
  to: string;
  username: string;
  resetCode: string;
  expiresMinutes?: number;
  db?: SupabaseClient | null;
}): Promise<EmailSendResult> {
  const expiresMinutes = params.expiresMinutes ?? 15;
  const subject = `Code de réinitialisation de mot de passe — LUMAREEL`;

  const bodyHtml = `
    <p style="margin:0 0 14px;">Bonjour <strong>${escapeHtml(params.username)}</strong>,</p>
    <p style="margin:0 0 18px;">Vous avez demandé la réinitialisation du mot de passe de votre compte LUMAREEL. Utilisez le code confidentiel ci-dessous pour définir un nouveau mot de passe :</p>
    <div style="background:#ffffff;border:1px solid rgba(255,255,255,0.18);border-radius:0;padding:20px;margin:18px 0;text-align:center;">
      <div style="font-size:11px;letter-spacing:0.22em;text-transform:uppercase;color:#999999;margin-bottom:8px;">Code de vérification à usage unique</div>
      <div style="font-size:32px;font-weight:800;letter-spacing:0.35em;color:#111111;font-family:monospace;">${escapeHtml(params.resetCode)}</div>
      <div style="font-size:12px;color:#888888;margin-top:10px;">Valable pendant ${escapeHtml(String(expiresMinutes))} minutes</div>
    </div>
    <p style="margin:0;font-size:13px;color:#555555;">Si vous n’êtes pas à l’origine de cette demande, ignorez simplement cet e-mail. Votre mot de passe actuel reste inchangé.</p>
  `;

  const text = [
    `Bonjour ${params.username},`,
    ``,
    `Code de réinitialisation LUMAREEL : ${params.resetCode}`,
    `Ce code est valable pendant ${expiresMinutes} minutes et ne peut être utilisé qu’une seule fois.`,
    ``,
    `Si vous n’êtes pas à l’origine de cette demande, ignorez simplement ce message.`,
  ].join('\n');

  return sendResendEmail({
    to: params.to,
    subject,
    html: wrapLumareelEmailLayout(subject, bodyHtml),
    text,
    type: 'password_reset',
    db: params.db,
  });
}

export async function sendRegistrationVerificationEmail(params: {
  to: string;
  username: string;
  verificationCode: string;
  expiresMinutes?: number;
  db?: SupabaseClient | null;
}): Promise<EmailSendResult> {
  const expiresMinutes = params.expiresMinutes ?? 15;
  const subject = `Confirmez votre adresse e-mail — LUMAREEL`;

  const bodyHtml = `
    <div style="font-size:10px;letter-spacing:0.2em;text-transform:uppercase;color:#666666;font-weight:700;margin-bottom:10px;">Confirmation d’inscription</div>
    <h1 style="font-size:24px;line-height:1.25;color:#111111;margin:0 0 16px;font-weight:700;">Finalisez votre compte LUMAREEL.</h1>
    <p style="margin:0 0 14px;">Bonjour <strong>${escapeHtml(params.username)}</strong>,</p>
    <p style="margin:0 0 18px;color:#333333;">Pour confirmer votre adresse e-mail et activer votre compte LUMAREEL, saisissez le code de confirmation à 6 chiffres ci-dessous sur la page d’inscription :</p>
    <div style="background:#fafafa;border:1px solid #d4d4d4;border-radius:0;padding:22px 20px;margin:20px 0;text-align:center;">
      <div style="font-size:10px;letter-spacing:0.22em;text-transform:uppercase;color:#777777;margin-bottom:10px;">Code de confirmation à usage unique</div>
      <div style="font-size:34px;font-weight:800;letter-spacing:0.35em;color:#111111;font-family:monospace;">${escapeHtml(params.verificationCode)}</div>
      <div style="font-size:12px;color:#666666;margin-top:10px;">Valable pendant ${escapeHtml(String(expiresMinutes))} minutes</div>
    </div>
    <p style="margin:0;font-size:12px;color:#666666;line-height:1.6;">Si vous n’êtes pas à l’origine de cette inscription, ignorez simplement cet e-mail : aucun compte ne sera créé sans ce code.</p>
  `;

  const text = [
    `Bonjour ${params.username},`,
    ``,
    `Code de confirmation d’inscription LUMAREEL : ${params.verificationCode}`,
    `Ce code est valable pendant ${expiresMinutes} minutes et ne peut être utilisé qu’une seule fois.`,
    ``,
    `Si vous n’êtes pas à l’origine de cette inscription, ignorez simplement ce message.`,
    `LUMAREEL CO.`,
  ].join('\n');

  return sendResendEmail({
    to: params.to,
    subject,
    html: wrapLumareelEmailLayout(subject, bodyHtml),
    text,
    type: 'registration_verification',
    db: params.db,
  });
}

// ============================================================================
// CENTRALIZED TRANSACTIONAL EMAILS — LUMARÉEL ACCESS & LUMARÉEL BLACK CARD
// ============================================================================

async function wasTransactionalEmailAlreadySent(
  db: SupabaseClient | null | undefined,
  type: string,
  idempotencyKey?: string
): Promise<boolean> {
  if (!db || !idempotencyKey) return false;
  try {
    const { data } = await db
      .from('transactional_emails')
      .select('id')
      .eq('type', type)
      .eq('order_ref', idempotencyKey)
      .eq('status', 'sent')
      .limit(1)
      .maybeSingle();
    return Boolean(data?.id);
  } catch {
    return false;
  }
}

function renderMonochromeCardBlock(rows: Array<{ label: string; value: string }>): string {
  const items = rows
    .filter((r) => Boolean(r.value))
    .map(
      (r) => `
      <tr>
        <td style="padding:10px 0;border-bottom:1px solid #e6e6e6;font-size:12px;color:#666666;width:42%;vertical-align:top;">${escapeHtml(r.label)}</td>
        <td style="padding:10px 0;border-bottom:1px solid #e6e6e6;font-size:13px;color:#111111;font-weight:700;text-align:right;vertical-align:top;">${escapeHtml(r.value)}</td>
      </tr>`
    )
    .join('');

  return `
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #dedede;background:#ffffff;margin:20px 0;padding:8px 18px;">
    ${items}
  </table>`;
}

function renderMonochromeEmailLayout(subtitle: string, title: string, bodyHtml: string): string {
  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:0;background:#f4f4f4;color:#141414;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f4f4;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background:#ffffff;border:1px solid #e2e2e2;">
          <tr>
            <td style="padding:0;">
              ${renderLumareelProfileHeader(subtitle)}
            </td>
          </tr>
          <tr>
            <td style="padding:28px 24px;color:#222222;font-size:14px;line-height:1.65;">
              ${bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:18px 24px;border-top:1px solid #eaeaea;background:#fafafa;font-size:11px;color:#666666;line-height:1.6;">
              Message officiel envoyé par LUMAREEL CO. — Support : +225 01 53 508 210.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export type AccessEmailType =
  | 'ACCESS_INVITATION'
  | 'ACCESS_INVITATION_RESENT'
  | 'ACCESS_INVITATION_EXPIRED'
  | 'ACCESS_ACCOUNT_CREATED'
  | 'ACCESS_EMAIL_VERIFICATION'
  | 'ACCESS_EMAIL_VERIFIED'
  | 'ACCESS_ACCOUNT_ACTIVATED'
  | 'ACCESS_DEVICE_BOUND'
  | 'ACCESS_DEVICE_CHANGED'
  | 'ACCESS_ACCOUNT_SUSPENDED'
  | 'ACCESS_ACCOUNT_REACTIVATED'
  | 'ACCESS_ACCOUNT_DISABLED'
  | 'ACCESS_PASSWORD_RESET'
  | 'ACCESS_PASSWORD_CHANGED'
  | 'ACCESS_EVENT_ASSIGNMENT'
  | 'ACCESS_ASSIGNMENT_UPDATED'
  | 'ACCESS_ACCESS_REVOKED'
  | 'ACCESS_MISSION_COMPLETED'
  | 'ACCESS_ADMIN_NOTIFICATION';

export async function sendAccessEmail(params: {
  type: AccessEmailType;
  to: string;
  firstName?: string;
  agentName?: string;
  eventTitle?: string;
  eventDate?: string;
  eventVenue?: string;
  gateName?: string;
  allowedGates?: string[];
  customMessage?: string;
  deviceLabel?: string;
  inviteUrl?: string;
  verifyUrl?: string;
  resetUrl?: string;
  accessUrl?: string;
  expiresAt?: string;
  reason?: string;
  summaryText?: string;
  contactEmail?: string;
  idempotencyKey?: string;
  db?: SupabaseClient | null;
}): Promise<EmailSendResult> {
  const emailType = params.type.toLowerCase();
  if (await wasTransactionalEmailAlreadySent(params.db, emailType, params.idempotencyKey)) {
    return { sent: true, provider: 'resend', reason: 'already_sent' };
  }

  const greetingName =
    (params.firstName || '').trim() ||
    (params.agentName || '').trim().split(/\s+/)[0] ||
    'Agent';
  const fullName = (params.agentName || greetingName).trim();
  const supportEmail = (params.contactEmail || process.env.ACCESS_SUPPORT_EMAIL || 'contact@lumareel.co').trim();
  const gatesDisplay =
    params.allowedGates && params.allowedGates.length > 0
      ? params.allowedGates.join(', ')
      : params.gateName || '';

  let subject = 'LUMARÉEL ACCESS — Notification';
  let heading = 'LUMARÉEL ACCESS';
  let lead = '';
  let secondaryParagraph = '';
  let securityNote = '';
  let ctaLabel = '';
  let ctaUrl = '';
  const details: Array<{ label: string; value: string }> = [];

  switch (params.type) {
    case 'ACCESS_INVITATION':
      subject = 'Invitation à rejoindre LUMARÉEL ACCESS';
      heading = 'Invitation à rejoindre LUMARÉEL ACCESS';
      lead =
        'Vous êtes invité(e) à rejoindre LUMARÉEL ACCESS en tant qu’agent de contrôle. LUMARÉEL ACCESS est notre espace professionnel dédié aux agents chargés des opérations de contrôle et d’accès lors de nos événements.';
      secondaryParagraph =
        'Pour rejoindre notre équipe, veuillez créer votre compte personnel indépendant à l’aide du bouton ci-dessous. Vous choisirez vous-même vos identifiants.';
      details.push({ label: 'Destinataire', value: fullName });
      if (params.eventTitle) details.push({ label: 'Événement / Mission', value: params.eventTitle });
      if (params.eventDate) details.push({ label: 'Date', value: params.eventDate });
      if (params.eventVenue) details.push({ label: 'Lieu', value: params.eventVenue });
      if (params.gateName) details.push({ label: 'Porte principale', value: params.gateName });
      if (gatesDisplay && gatesDisplay !== params.gateName) {
        details.push({ label: 'Portes autorisées', value: gatesDisplay });
      }
      if (params.expiresAt) details.push({ label: 'Validité du lien', value: `Jusqu’au ${params.expiresAt}` });
      ctaLabel = 'CRÉER MON COMPTE ACCESS';
      ctaUrl = params.inviteUrl || '';
      securityNote = `Cette invitation est strictement personnelle, à usage unique et valable jusqu’au ${params.expiresAt || 'sa date d’expiration'}. Pour toute difficulté, écrivez à ${supportEmail}.`;
      break;

    case 'ACCESS_INVITATION_RESENT':
      subject = 'Nouveau lien d’invitation — LUMARÉEL ACCESS';
      heading = 'Votre invitation LUMARÉEL ACCESS a été renvoyée.';
      lead =
        'Un nouveau lien personnel d’inscription à LUMARÉEL ACCESS vient d’être généré pour vous. L’ancien lien a été automatiquement invalidé par mesure de sécurité.';
      details.push({ label: 'Destinataire', value: fullName });
      if (params.eventTitle) details.push({ label: 'Événement / Mission', value: params.eventTitle });
      if (params.gateName) details.push({ label: 'Porte principale', value: params.gateName });
      if (params.expiresAt) details.push({ label: 'Nouvelle expiration', value: params.expiresAt });
      ctaLabel = 'CRÉER MON COMPTE ACCESS';
      ctaUrl = params.inviteUrl || '';
      securityNote = `Ce nouveau lien est personnel et à usage unique. En cas de problème, contactez ${supportEmail}.`;
      break;

    case 'ACCESS_INVITATION_EXPIRED':
      subject = 'Invitation expirée — LUMARÉEL ACCESS';
      heading = 'Votre lien d’invitation LUMARÉEL ACCESS a expiré.';
      lead =
        'Le lien personnel qui vous avait été envoyé pour créer votre compte agent LUMARÉEL ACCESS n’est plus valide.';
      if (params.eventTitle) details.push({ label: 'Événement / Mission', value: params.eventTitle });
      securityNote = `Contactez l’administration LUMARÉEL à ${supportEmail} si vous avez besoin d’un nouveau lien d’invitation.`;
      break;

    case 'ACCESS_ACCOUNT_CREATED':
      subject = 'Votre compte LUMARÉEL ACCESS a été créé';
      heading = 'Compte agent créé avec succès.';
      lead =
        'Votre identité professionnelle LUMARÉEL ACCESS a bien été enregistrée. Elle est totalement indépendante de votre éventuel compte client LUMARÉEL.';
      secondaryParagraph =
        'Il vous reste à confirmer votre adresse email pour activer votre compte et pouvoir vous connecter.';
      details.push({ label: 'Agent', value: fullName });
      details.push({ label: 'Adresse email ACCESS', value: params.to });
      break;

    case 'ACCESS_EMAIL_VERIFICATION':
      subject = 'Confirmez votre adresse email — LUMARÉEL ACCESS';
      heading = 'Confirmez votre adresse email.';
      lead =
        'Votre compte agent LUMARÉEL ACCESS a été créé. Pour finaliser son activation et sécuriser votre accès, confirmez votre adresse email en cliquant sur le bouton ci-dessous.';
      details.push({ label: 'Compte ACCESS', value: params.to });
      if (params.expiresAt) details.push({ label: 'Lien valable jusqu’au', value: params.expiresAt });
      ctaLabel = 'CONFIRMER MON ADRESSE EMAIL';
      ctaUrl = params.verifyUrl || '';
      securityNote = `Ce lien de vérification est à usage unique (valable 24 heures). Si le lien expire, vous pourrez demander un nouvel email depuis la page de connexion LUMARÉEL ACCESS ou contacter ${supportEmail}.`;
      break;

    case 'ACCESS_EMAIL_VERIFIED':
      subject = 'Adresse email confirmée — LUMARÉEL ACCESS';
      heading = 'Votre adresse email est confirmée.';
      lead =
        'La vérification de votre adresse email LUMARÉEL ACCESS a bien été validée côté serveur.';
      details.push({ label: 'Adresse confirmée', value: params.to });
      ctaLabel = 'ACCÉDER À MON COMPTE';
      ctaUrl = params.accessUrl || '';
      break;

    case 'ACCESS_ACCOUNT_ACTIVATED':
      subject = 'Votre compte LUMARÉEL ACCESS est activé';
      heading = 'Votre compte ACCESS est prêt.';
      lead =
        'Votre compte agent LUMARÉEL ACCESS est désormais actif. Vous pouvez vous connecter avec vos identifiants ACCESS personnels dès que vos autorisations opérationnelles sont disponibles.';
      if (params.eventTitle) details.push({ label: 'Mission attribuée', value: params.eventTitle });
      if (params.gateName) details.push({ label: 'Porte principale', value: params.gateName });
      ctaLabel = 'ACCÉDER À MON COMPTE';
      ctaUrl = params.accessUrl || '';
      securityNote = `Ce compte est strictement indépendant de votre compte client LUMARÉEL. Assistance : ${supportEmail}.`;
      break;

    case 'ACCESS_DEVICE_BOUND':
      subject = 'Nouvel appareil associé — LUMARÉEL ACCESS';
      heading = 'Un appareil a été associé à votre compte ACCESS.';
      lead =
        'Un appareil de contrôle a été lié cryptographiquement à votre compte agent LUMARÉEL ACCESS.';
      if (params.deviceLabel) details.push({ label: 'Appareil', value: params.deviceLabel });
      details.push({ label: 'Date', value: new Date().toLocaleString('fr-FR') });
      securityNote = `Si vous n’êtes pas à l’origine de cette association, contactez immédiatement l’administration à ${supportEmail}.`;
      break;

    case 'ACCESS_DEVICE_CHANGED':
      subject = 'Changement d’appareil — LUMARÉEL ACCESS';
      heading = 'L’appareil associé à votre compte ACCESS a été modifié.';
      lead =
        'L’association de votre appareil LUMARÉEL ACCESS a été mise à jour ou révoquée. Les sessions de l’ancien appareil ont été fermées.';
      if (params.deviceLabel) details.push({ label: 'Appareil concerné', value: params.deviceLabel });
      if (params.reason) details.push({ label: 'Motif', value: params.reason });
      securityNote = `Pour toute question de sécurité, écrivez à ${supportEmail}.`;
      break;

    case 'ACCESS_ACCOUNT_SUSPENDED':
      subject = 'Compte suspendu — LUMARÉEL ACCESS';
      heading = 'Votre compte LUMARÉEL ACCESS a été suspendu.';
      lead =
        'Votre accès professionnel LUMARÉEL ACCESS a été temporairement suspendu par l’administration et vos sessions actives ont été fermées. Votre éventuel compte client LUMARÉEL n’est pas affecté.';
      if (params.reason) details.push({ label: 'Motif', value: params.reason });
      securityNote = `Pour demander des précisions, contactez l’administration à ${supportEmail}.`;
      break;

    case 'ACCESS_ACCOUNT_REACTIVATED':
      subject = 'Compte réactivé — LUMARÉEL ACCESS';
      heading = 'Votre compte LUMARÉEL ACCESS est de nouveau actif.';
      lead =
        'L’administration a réactivé votre compte agent LUMARÉEL ACCESS. Vous pouvez de nouveau vous connecter avec vos identifiants ACCESS.';
      ctaLabel = 'ACCÉDER À MON COMPTE';
      ctaUrl = params.accessUrl || '';
      break;

    case 'ACCESS_ACCOUNT_DISABLED':
      subject = 'Compte désactivé — LUMARÉEL ACCESS';
      heading = 'Votre compte LUMARÉEL ACCESS a été désactivé.';
      lead =
        'Votre compte agent LUMARÉEL ACCESS a été désactivé par l’administration et toutes vos sessions ACCESS ont été révoquées. Vos historiques opérationnels restent archivés de manière sécurisée et votre éventuel compte client LUMARÉEL reste intact.';
      if (params.reason) details.push({ label: 'Motif', value: params.reason });
      securityNote = `Seule l’administration peut réactiver un compte désactivé. Contact : ${supportEmail}.`;
      break;

    case 'ACCESS_PASSWORD_RESET':
      subject = 'Réinitialisation de votre mot de passe — LUMARÉEL ACCESS';
      heading = 'Réinitialisez votre mot de passe ACCESS.';
      lead =
        'Une demande de réinitialisation du mot de passe de votre compte agent LUMARÉEL ACCESS a été reçue. Ce lien concerne uniquement votre compte ACCESS et ne modifie jamais votre compte client LUMARÉEL.';
      if (params.expiresAt) details.push({ label: 'Validité du lien', value: `Jusqu’au ${params.expiresAt}` });
      ctaLabel = 'RÉINITIALISER MON MOT DE PASSE';
      ctaUrl = params.resetUrl || '';
      securityNote = `Ce lien est personnel et à usage unique (valable 1 heure). Si vous n’êtes pas à l’origine de cette demande, ignorez cet email ou contactez ${supportEmail}.`;
      break;

    case 'ACCESS_PASSWORD_CHANGED':
      subject = 'Votre mot de passe LUMARÉEL ACCESS a été modifié';
      heading = 'Mot de passe ACCESS mis à jour.';
      lead =
        'Le mot de passe de votre compte agent LUMARÉEL ACCESS a bien été modifié. Toutes vos sessions ACCESS précédentes ont été révoquées par sécurité.';
      details.push({ label: 'Date', value: new Date().toLocaleString('fr-FR') });
      securityNote = `Ce changement n’affecte pas votre éventuel compte client LUMARÉEL. Si vous n’êtes pas à l’origine de cette action, contactez immédiatement ${supportEmail}.`;
      break;

    case 'ACCESS_EVENT_ASSIGNMENT':
      subject = `Nouvelle affectation — ${params.eventTitle || 'LUMARÉEL ACCESS'}`;
      heading = 'Vous avez été affecté(e) à une mission.';
      lead =
        'Votre compte agent LUMARÉEL ACCESS a été associé à une nouvelle mission de contrôle d’accès.';
      if (params.eventTitle) details.push({ label: 'Événement', value: params.eventTitle });
      if (params.eventDate) details.push({ label: 'Date', value: params.eventDate });
      if (params.eventVenue) details.push({ label: 'Lieu', value: params.eventVenue });
      if (params.gateName) details.push({ label: 'Porte principale', value: params.gateName });
      if (gatesDisplay) details.push({ label: 'Portes autorisées', value: gatesDisplay });
      ctaLabel = 'ACCÉDER À MA MISSION';
      ctaUrl = params.accessUrl || '';
      break;

    case 'ACCESS_ASSIGNMENT_UPDATED':
      subject = `Mise à jour de votre affectation — ${params.eventTitle || 'LUMARÉEL ACCESS'}`;
      heading = 'Votre affectation de porte a été mise à jour.';
      lead =
        'Vos paramètres d’affectation sur LUMARÉEL ACCESS ont été ajustés par l’administration.';
      if (params.eventTitle) details.push({ label: 'Événement', value: params.eventTitle });
      if (params.gateName) details.push({ label: 'Porte principale', value: params.gateName });
      if (gatesDisplay) details.push({ label: 'Portes autorisées', value: gatesDisplay });
      ctaLabel = 'CONSULTER MON ESPACE';
      ctaUrl = params.accessUrl || '';
      break;

    case 'ACCESS_ACCESS_REVOKED':
      subject = 'Affectation suspendue ou révoquée — LUMARÉEL ACCESS';
      heading = 'Votre affectation sur cet événement a été suspendue ou révoquée.';
      lead =
        'Vos autorisations de contrôle sur cet événement ne sont plus actives. Si vous pensez qu’il s’agit d’une erreur, contactez la direction des opérations LUMARÉEL.';
      if (params.eventTitle) details.push({ label: 'Événement', value: params.eventTitle });
      if (params.reason) details.push({ label: 'Motif', value: params.reason });
      break;

    case 'ACCESS_MISSION_COMPLETED':
      subject = `Mission clôturée — ${params.eventTitle || 'LUMARÉEL ACCESS'}`;
      heading = 'Votre mission de contrôle est clôturée.';
      lead =
        'Merci pour votre travail sur cet événement. Les droits de scan pour cette mission ont été désactivés, tout en conservant votre compte agent actif pour de futures affectations.';
      if (params.eventTitle) details.push({ label: 'Événement', value: params.eventTitle });
      if (params.gateName) details.push({ label: 'Porte', value: params.gateName });
      break;

    case 'ACCESS_ADMIN_NOTIFICATION':
      subject = `LUMARÉEL ACCESS — ${params.eventTitle || 'Notification opérationnelle'}`;
      heading = 'Notification opérationnelle LUMARÉEL ACCESS';
      lead = params.summaryText || 'Un événement opérationnel important a été enregistré sur LUMARÉEL ACCESS.';
      if (params.eventTitle) details.push({ label: 'Événement', value: params.eventTitle });
      if (params.agentName) details.push({ label: 'Agent', value: params.agentName });
      if (params.gateName) details.push({ label: 'Porte', value: params.gateName });
      break;
  }

  const customMsgHtml = params.customMessage
    ? `<div style="margin:16px 0;padding:14px 16px;border-left:3px solid #111111;background:#f7f7f7;color:#222222;font-size:13px;line-height:1.55;"><strong>Message de l’administration :</strong><br/>${escapeHtml(params.customMessage)}</div>`
    : '';

  const ctaHtml = ctaUrl
    ? `<div style="margin:24px 0;"><a href="${escapeHtml(ctaUrl)}" style="display:inline-block;padding:13px 22px;background:#111111;color:#ffffff;text-decoration:none;font-size:11px;font-weight:700;letter-spacing:0.12em;">${escapeHtml(ctaLabel)}</a></div>`
    : '';

  const securityHtml = securityNote
    ? `<p style="margin:18px 0 0;padding-top:14px;border-top:1px solid #e5e5e5;font-size:12px;line-height:1.55;color:#555555;">${escapeHtml(securityNote)}</p>`
    : '';

  const bodyHtml = `
    <div style="font-size:10px;letter-spacing:0.2em;text-transform:uppercase;color:#666666;font-weight:700;margin:0 0 8px;">LUMARÉEL ACCESS · ESPACE PROFESSIONNEL AGENTS</div>
    <h1 style="font-size:22px;line-height:1.25;letter-spacing:-0.02em;color:#111111;margin:0 0 16px;font-weight:800;">${escapeHtml(heading)}</h1>
    <p style="margin:0 0 12px;">Bonjour <strong>${escapeHtml(greetingName)}</strong>,</p>
    <p style="margin:0 0 14px;color:#222222;line-height:1.6;">${escapeHtml(lead)}</p>
    ${secondaryParagraph ? `<p style="margin:0 0 14px;color:#333333;line-height:1.6;">${escapeHtml(secondaryParagraph)}</p>` : ''}
    ${customMsgHtml}
    ${details.length > 0 ? renderMonochromeCardBlock(details) : ''}
    ${ctaHtml}
    ${ctaUrl ? `<p style="margin:10px 0 0;font-size:11px;color:#777777;word-break:break-all;">Lien direct : ${escapeHtml(ctaUrl)}</p>` : ''}
    ${securityHtml}
  `;

  const textLines = [
    `LUMARÉEL ACCESS`,
    ``,
    `Bonjour ${greetingName},`,
    lead,
    ...(secondaryParagraph ? [``, secondaryParagraph] : []),
    ...(params.customMessage ? [``, `Message de l’administration : ${params.customMessage}`] : []),
    ...(details.length ? [``, ...details.map((d) => `${d.label} : ${d.value}`)] : []),
    ...(ctaUrl ? [``, `${ctaLabel} : ${ctaUrl}`] : []),
    ...(securityNote ? [``, securityNote] : []),
    ``,
    `À bientôt,`,
    `L’équipe LUMARÉEL`,
  ];

  return sendResendEmail({
    to: params.to,
    subject,
    html: renderMonochromeEmailLayout('LUMARÉEL ACCESS · Espace Agents', subject, bodyHtml),
    text: textLines.join('\n'),
    type: emailType,
    orderRef: params.idempotencyKey,
    db: params.db,
  });
}

export type BlackCardLifecycleEmailType =
  | 'BLACKCARD_REQUEST_RECEIVED'
  | 'BLACKCARD_MEMBERSHIP_CONFIRMED'
  | 'BLACKCARD_PREPARING'
  | 'BLACKCARD_READY'
  | 'BLACKCARD_SHIPPED'
  | 'BLACKCARD_DELIVERED'
  | 'BLACKCARD_PAYMENT_FAILED';

export async function sendBlackCardLifecycleEmail(params: {
  type: BlackCardLifecycleEmailType;
  to: string;
  memberName: string;
  cardNumber?: string;
  orderReference?: string;
  amountFormatted?: string;
  expiresAt?: string;
  trackingNumber?: string;
  carrier?: string;
  shippingAddress?: string;
  idempotencyKey?: string;
  db?: SupabaseClient | null;
}): Promise<EmailSendResult> {
  const emailType = params.type.toLowerCase();
  if (await wasTransactionalEmailAlreadySent(params.db, emailType, params.idempotencyKey)) {
    return { sent: true, provider: 'resend', reason: 'already_sent' };
  }

  const name = params.memberName || 'Membre';
  let subject = 'LUMARÉEL Black Card — Mise à jour';
  let heading = 'LUMARÉEL Black Card';
  let lead = '';
  const details: Array<{ label: string; value: string }> = [];

  if (params.cardNumber) details.push({ label: 'Numéro de carte', value: params.cardNumber });
  if (params.orderReference) details.push({ label: 'Référence', value: params.orderReference });
  if (params.amountFormatted) details.push({ label: 'Montant', value: params.amountFormatted });
  if (params.expiresAt) details.push({ label: 'Validité', value: params.expiresAt });
  if (params.carrier) details.push({ label: 'Transporteur', value: params.carrier });
  if (params.trackingNumber) details.push({ label: 'Numéro de suivi', value: params.trackingNumber });
  if (params.shippingAddress) details.push({ label: 'Adresse de livraison', value: params.shippingAddress });

  switch (params.type) {
    case 'BLACKCARD_REQUEST_RECEIVED':
      subject = 'Demande LUMARÉEL Black Card enregistrée (en attente de paiement)';
      heading = 'Votre demande LUMARÉEL Black Card est enregistrée.';
      lead =
        'Votre demande a bien été reçue. Votre adhésion deviendra officiellement active dès la confirmation sécurisée de votre paiement.';
      break;

    case 'BLACKCARD_MEMBERSHIP_CONFIRMED':
      subject = `Adhésion confirmée — LUMARÉEL Black Card${params.cardNumber ? ` (${params.cardNumber})` : ''}`;
      heading = 'Vous êtes officiellement membre LUMARÉEL Black Card.';
      lead =
        'Votre paiement a été confirmé. Votre adhésion LUMARÉEL Black Card est désormais active sur votre compte, et notre équipe prépare votre carte physique pour son attribution et sa livraison.';
      break;

    case 'BLACKCARD_PREPARING':
      subject = 'Votre LUMARÉEL Black Card physique est en préparation';
      heading = 'Votre carte physique est en cours de préparation.';
      lead =
        'Votre LUMARÉEL Black Card physique est en cours de personnalisation et de préparation par notre équipe.';
      break;

    case 'BLACKCARD_READY':
      subject = 'Votre LUMARÉEL Black Card physique est prête';
      heading = 'Votre carte physique est prête pour l’expédition.';
      lead =
        'Votre LUMARÉEL Black Card physique a été associée à votre compte membre et est prête à être remise au transporteur.';
      break;

    case 'BLACKCARD_SHIPPED':
      subject = 'Votre LUMARÉEL Black Card physique a été expédiée';
      heading = 'Votre LUMARÉEL Black Card est en route.';
      lead =
        'Votre carte physique LUMARÉEL Black Card vient d’être expédiée vers l’adresse de livraison confirmée lors de votre inscription.';
      break;

    case 'BLACKCARD_DELIVERED':
      subject = 'Votre LUMARÉEL Black Card physique a été livrée';
      heading = 'Votre LUMARÉEL Black Card a été livrée.';
      lead =
        'La livraison de votre LUMARÉEL Black Card physique a été confirmée. Profitez pleinement de vos privilèges sur l’ensemble des événements LUMARÉEL.';
      break;

    case 'BLACKCARD_PAYMENT_FAILED':
      subject = 'Paiement non abouti — LUMARÉEL Black Card';
      heading = 'Le paiement de votre LUMARÉEL Black Card n’a pas abouti.';
      lead =
        'La transaction n’a pas pu être validée. Aucune adhésion n’a été activée pour cette tentative. Vous pouvez relancer votre règlement depuis votre espace LUMARÉEL.';
      break;
  }

  const bodyHtml = `
    <div style="font-size:10px;letter-spacing:0.2em;text-transform:uppercase;color:#666666;font-weight:700;margin:0 0 8px;">CLUB LUMARÉEL · LUMARÉEL BLACK CARD</div>
    <h1 style="font-size:22px;line-height:1.25;letter-spacing:-0.02em;color:#111111;margin:0 0 16px;font-weight:800;">${escapeHtml(heading)}</h1>
    <p style="margin:0 0 12px;">Bonjour <strong>${escapeHtml(name)}</strong>,</p>
    <p style="margin:0 0 16px;color:#333333;">${escapeHtml(lead)}</p>
    ${details.length > 0 ? renderMonochromeCardBlock(details) : ''}
  `;

  const textLines = [
    `LUMARÉEL BLACK CARD`,
    ``,
    `Bonjour ${name},`,
    lead,
    ``,
    ...details.map((d) => `${d.label} : ${d.value}`),
    ``,
    `L’équipe LUMAREEL CO.`,
  ];

  return sendResendEmail({
    to: params.to,
    subject,
    html: renderMonochromeEmailLayout('CLUB LUMARÉEL · LUMARÉEL Black Card', subject, bodyHtml),
    text: textLines.join('\n'),
    type: emailType,
    orderRef: params.idempotencyKey || params.orderReference,
    db: params.db,
  });
}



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

const DEFAULT_FROM = 'LUMARÉEL CO. <billets@lumareel.co>';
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

export function isResendConfigured(): boolean {
  return Boolean((process.env.RESEND_API_KEY || '').trim());
}

export function getResendFromAddress(): string {
  const custom = (process.env.RESEND_FROM_EMAIL || '').trim();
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

  const apiKey = (process.env.RESEND_API_KEY || '').trim();
  if (!apiKey) {
    const reason = 'RESEND_API_KEY non configurée dans les variables d’environnement serveur.';
    console.error(`[email] ${params.type} non envoyé à ${recipient} : ${reason}`);
    await logEmailToSupabase(params.db || null, {
      recipient,
      subject: params.subject,
      type: params.type,
      orderRef: params.orderRef,
      status: 'failed',
      reason,
    });
    return { sent: false, provider: 'none', reason };
  }

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: await (async () => {
        const logo = await loadOfficialLogo();
        return JSON.stringify({
          from: getResendFromAddress(),
          to: [recipient],
          subject: params.subject,
          html: params.html,
          text: params.text,
          attachments: [
            { filename: 'logo-lumareel.png', content: logo.toString('base64'), content_id: 'lumareel-logo' },
            ...(params.attachments || []),
          ],
        });
      })(),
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
        subject: params.subject,
        type: params.type,
        orderRef: params.orderRef,
        status: 'failed',
        reason,
      });
      return { sent: false, provider: 'resend', reason };
    }

    await logEmailToSupabase(params.db || null, {
      recipient,
      subject: params.subject,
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
      subject: params.subject,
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
<body style="margin:0;padding:0;background:#050505;color:#efefef;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#050505;padding:28px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#0d0d0d;border:1px solid rgba(212,175,55,0.28);border-radius:20px;overflow:hidden;">
          <tr>
            <td style="padding:28px 24px 18px;text-align:center;border-bottom:1px solid rgba(255,255,255,0.08);">
              <img src="cid:lumareel-logo" alt="LUMARÉEL CO." width="176" height="auto" style="display:block;width:176px;max-width:70%;height:auto;margin:0 auto 8px;border:0;outline:none;text-decoration:none;" /><div style="font-size:11px;letter-spacing:0.2em;color:#d4af37;text-transform:uppercase;margin-top:6px;">LUMARÉEL CO.</div>
              <div style="font-size:11px;letter-spacing:0.2em;color:#d4af37;text-transform:uppercase;margin-top:6px;">Billetterie &amp; Expériences Live</div>
            </td>
          </tr>
          <tr>
            <td style="padding:26px 24px;color:#e5e5e5;font-size:14px;line-height:1.65;">
              ${bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:18px 24px;text-align:center;border-top:1px solid rgba(255,255,255,0.08);font-size:11px;color:#888888;">
              LUMARÉEL CO. · Abidjan, Côte d’Ivoire · Infoline : +225 01 53 508 210
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function wrapTicketTransferEmailLayout(title: string, bodyHtml: string): string {
  return `<!DOCTYPE html>
<html lang="fr"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:0;background:#f3f2ef;color:#202020;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f3f2ef;padding:28px 14px;"><tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#fff;border:1px solid #e8e6e1;border-radius:8px;overflow:hidden;">
<tr><td style="padding:22px 24px;background:#111;text-align:center;"><img src="cid:lumareel-logo" alt="LUMARÉEL CO." width="168" style="display:block;width:168px;max-width:68%;height:auto;margin:0 auto;border:0;" /></td></tr>
<tr><td style="padding:30px 28px 26px;color:#333;font-size:14px;line-height:1.7;">${bodyHtml}</td></tr>
<tr><td style="padding:18px 24px;text-align:center;border-top:1px solid #eceae6;font-size:11px;line-height:1.6;color:#85827c;">LUMARÉEL CO. · Abidjan, Côte d’Ivoire<br/>Infoline : +225 01 53 508 210</td></tr>
</table><div style="max-width:560px;padding:14px 8px 0;font-size:10px;line-height:1.5;color:#99958e;text-align:center;">Cet e-mail concerne exclusivement le transfert d’un billet LUMARÉEL.</div>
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
  db?: SupabaseClient | null;
}): Promise<EmailSendResult> {
  const currency = params.currency || 'FCFA';
  const amountFormatted = `${Number(params.totalAmount || 0).toLocaleString('fr-FR')} ${currency}`;
  const subject = `Vos billets LUMARÉEL — ${params.eventTitle} (${params.orderReference})`;

  const ticketsHtml = params.tickets
    .map(
      (t, idx) =>
        `<li style="margin:6px 0;padding:10px 12px;background:#141414;border:1px solid rgba(255,255,255,0.1);border-radius:10px;">
          <strong style="color:#d4af37;">Billet ${idx + 1}</strong> ·
          <span style="font-family:monospace;color:#ffffff;">${escapeHtml(t.serialNumber)}</span>
          <div style="font-size:12px;color:#a3a3a3;margin-top:2px;">Titulaire : ${escapeHtml(t.holderName)}</div>
        </li>`
    )
    .join('');

  const bodyHtml = `
    <p style="margin:0 0 14px;">Bonjour <strong>${escapeHtml(params.customerName)}</strong>,</p>
    <p style="margin:0 0 18px;">Votre commande <strong>${escapeHtml(params.orderReference)}</strong> est confirmée. Vos billets officiels sont disponibles dans votre espace <strong>Mes billets</strong> sur l’application LUMARÉEL.</p>
    <div style="background:#121212;border:1px solid rgba(212,175,55,0.22);border-radius:14px;padding:16px;margin:18px 0;">
      <div style="font-size:16px;font-weight:700;color:#ffffff;margin-bottom:6px;">${escapeHtml(params.eventTitle)}</div>
      <div style="font-size:13px;color:#cccccc;">Date : ${escapeHtml(params.eventDate)}</div>
      <div style="font-size:13px;color:#cccccc;">Lieu : ${escapeHtml(params.eventVenue)}</div>
      <div style="font-size:13px;color:#cccccc;">Catégorie : ${escapeHtml(params.categoryName)}</div>
      <div style="font-size:13px;color:#d4af37;font-weight:700;margin-top:8px;">Montant réglé : ${escapeHtml(amountFormatted)}</div>
    </div>
    <ul style="list-style:none;padding:0;margin:16px 0;">${ticketsHtml}</ul>
    <p style="margin:18px 0 0;font-size:12px;color:#999999;">Présentez le QR code de votre billet directement depuis votre téléphone à l’entrée du concert.</p>
  `;

  const text = [
    `Bonjour ${params.customerName},`,
    ``,
    `Votre commande ${params.orderReference} pour ${params.eventTitle} est confirmée.`,
    `Date : ${params.eventDate}`,
    `Lieu : ${params.eventVenue}`,
    `Catégorie : ${params.categoryName}`,
    `Montant réglé : ${amountFormatted}`,
    ``,
    `Billets :`,
    ...params.tickets.map((t, i) => `- Billet ${i + 1}: ${t.serialNumber} (${t.holderName})`),
    ``,
    `Retrouvez vos QR codes dans l'application LUMARÉEL CO.`,
  ].join('\n');

  return sendResendEmail({
    to: params.to,
    subject,
    html: wrapLumareelEmailLayout(subject, bodyHtml),
    text,
    type: 'ticket_confirmation',
    orderRef: params.orderReference,
    db: params.db,
  });
}

export async function sendBlackCardActivationEmail(params: {
  to: string;
  cardholderName: string;
  cardNumber: string;
  expiresAt: string;
  orderReference?: string;
  db?: SupabaseClient | null;
}): Promise<EmailSendResult> {
  const subject = `Bienvenue au Club — Votre LUMARÉEL Black Card (${params.cardNumber})`;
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
    <p style="margin:0 0 18px;">Félicitations ! Votre <strong>LUMARÉEL Black Card</strong> est activée. Tous vos accès privilégiés sont disponibles dès maintenant dans votre application.</p>
    <div style="background:linear-gradient(135deg,#171717,#0a0a0a);border:1px solid rgba(212,175,55,0.45);border-radius:16px;padding:18px;margin:18px 0;">
      <div style="font-size:11px;letter-spacing:0.2em;color:#d4af37;text-transform:uppercase;">LUMARÉEL BLACK CARD</div>
      <div style="font-size:20px;font-weight:800;color:#ffffff;font-family:monospace;margin:8px 0;">${escapeHtml(params.cardNumber)}</div>
      <div style="font-size:13px;color:#d4d4d4;">Titulaire : <strong>${escapeHtml(params.cardholderName)}</strong></div>
      <div style="font-size:12px;color:#a3a3a3;margin-top:4px;">Valable jusqu’au ${escapeHtml(expiresFormatted)} (3 ans)</div>
    </div>
    <p style="margin:0;font-size:13px;color:#cccccc;">Votre carte physique noire LUMARÉEL est en cours de préparation et sera livrée en moins de 24h.</p>
  `;

  const text = [
    `Bonjour ${params.cardholderName},`,
    ``,
    `Votre LUMARÉEL Black Card est désormais active !`,
    `Référence membre : ${params.cardNumber}`,
    `Validité : jusqu'au ${expiresFormatted} (3 ans)`,
    `Livraison de votre carte physique : en moins de 24h.`,
    ``,
    `LUMARÉEL CO.`,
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
  const qrDataUrl = await QRCode.toDataURL(params.ticketToken, { errorCorrectionLevel: 'H', margin: 2, width: 720 });
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a6', compress: true });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  pdf.setFillColor(7, 7, 7); pdf.rect(0, 0, pageWidth, pageHeight, 'F');
  pdf.setDrawColor(212, 175, 55); pdf.setLineWidth(0.6); pdf.roundedRect(4, 4, pageWidth - 8, pageHeight - 8, 2, 2, 'S');
  const logoBuffer = await loadOfficialLogo();
  pdf.addImage(logoBuffer, 'PNG', 10, 8, 34, 5.46);
  pdf.setTextColor(212,175,55); pdf.setFont('helvetica','bold'); pdf.setFontSize(7); pdf.text('BILLET OFFICIEL · ACCÈS UNIQUE',10,20);
  pdf.setTextColor(255,255,255); pdf.setFontSize(12); pdf.text(pdf.splitTextToSize(params.eventTitle || 'ÉVÉNEMENT LUMARÉEL',80),10,29);
  pdf.setTextColor(205,205,205); pdf.setFont('helvetica','normal'); pdf.setFontSize(8);
  pdf.text(`Date : ${params.eventDate || 'À confirmer'}`,10,44); pdf.text(`Lieu : ${params.eventVenue || 'À confirmer'}`,10,51);
  pdf.text(`Catégorie : ${params.categoryName || 'Standard'}`,10,58); pdf.text(`Titulaire : ${params.recipientName}`,10,65);
  pdf.setTextColor(212,175,55); pdf.setFont('helvetica','bold'); pdf.text(`N° ${params.serialNumber}`,10,75);
  pdf.addImage(qrDataUrl,'PNG',pageWidth-53,28,43,43);
  pdf.setTextColor(180,180,180); pdf.setFont('helvetica','normal'); pdf.setFontSize(6);
  pdf.text('Présentez ce QR code à l’entrée. Chaque code ne peut être utilisé qu’une seule fois.',10,pageHeight-11);
  const pdfBase64 = Buffer.from(pdf.output('arraybuffer')).toString('base64');

  const bodyHtml = `
    <div style="font-size:11px;letter-spacing:.16em;text-transform:uppercase;color:#9a7b36;font-weight:700;margin:0 0 10px;">Billetterie officielle</div>
    <h1 style="font-size:25px;line-height:1.2;letter-spacing:-.03em;color:#171717;margin:0 0 18px;font-weight:700;">Vous avez reçu un billet.</h1>
    <p style="margin:0 0 14px;">Bonjour <strong>${escapeHtml(params.recipientName)}</strong>,</p>
    <p style="margin:0 0 22px;"><strong>${escapeHtml(params.senderName)}</strong> vient de vous transférer un billet LUMARÉEL. Le billet a été réémis à votre nom : vous êtes désormais le titulaire du nouvel accès.</p>
    <div style="border:1px solid #e8e4dc;background:#faf9f6;padding:18px 20px;margin:20px 0;">
      <div style="font-size:17px;line-height:1.35;font-weight:700;color:#171717;margin-bottom:12px;">${escapeHtml(params.eventTitle)}</div>
      <div style="font-size:13px;color:#55534f;line-height:1.8;">Date : ${escapeHtml(params.eventDate)}<br/>Lieu : ${escapeHtml(params.eventVenue)}<br/>Catégorie : ${escapeHtml(params.categoryName)}</div>
      <div style="font-size:11px;letter-spacing:.04em;color:#8a6d2f;margin-top:13px;">RÉFÉRENCE DU BILLET · ${escapeHtml(params.serialNumber)}</div>
    </div>
    <div style="padding:17px 18px;border-left:3px solid #b18d45;background:#f7f6f2;margin:22px 0;">
      <div style="font-weight:700;color:#202020;margin-bottom:5px;">Votre billet officiel est joint à cet e-mail.</div>
      <div style="font-size:13px;color:#55534f;">Téléchargez le PDF, conservez-le sur votre téléphone et présentez son QR code à l’entrée de l’événement. Le QR code contenu dans ce PDF est votre justificatif d’accès.</div>
    </div>
    <p style="margin:20px 0 0;font-size:12px;color:#77736c;">Besoin d’aide ? Contactez l’équipe LUMARÉEL CO. au +225 01 53 508 210.</p>
    <p style="margin:24px 0 0;color:#333;font-weight:600;">À très bientôt,<br/>L’équipe LUMARÉEL CO.</p>
  `;
  const text = [
    `Bonjour ${params.recipientName},`, ``,
    `${params.senderName} vous a transféré un billet LUMARÉEL pour ${params.eventTitle}.`,
    `Date : ${params.eventDate}`, `Lieu : ${params.eventVenue}`, `Catégorie : ${params.categoryName}`,
    `Référence du billet : ${params.serialNumber}`, ``,
    `Votre billet officiel est joint au format PDF. Téléchargez-le et présentez son QR code à l’entrée.`,
    `Le billet précédent a été désactivé.`, `Assistance : +225 01 53 508 210`, `L’équipe LUMARÉEL CO.`,
  ].join('\\n');
  return sendResendEmail({
    to: params.to,
    subject,
    html: wrapTicketTransferEmailLayout(subject, bodyHtml),
    text,
    attachments: [{ filename: `Billet-LUMAREEL-${params.serialNumber}.pdf`, content: pdfBase64 }],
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
    <div style="font-size:11px;letter-spacing:.16em;text-transform:uppercase;color:#9a7b36;font-weight:700;margin:0 0 10px;">Confirmation de transfert</div>
    <h1 style="font-size:25px;line-height:1.2;letter-spacing:-.03em;color:#171717;margin:0 0 18px;font-weight:700;">Votre billet a été transféré.</h1>
    <p style="margin:0 0 14px;">Bonjour <strong>${escapeHtml(params.senderName)}</strong>,</p>
    <p style="margin:0 0 22px;">Le transfert de votre billet pour <strong>${escapeHtml(params.eventTitle)}</strong> a bien été effectué à destination de <strong>${escapeHtml(params.recipientName)}</strong>.</p>
    <div style="border:1px solid #e8e4dc;background:#faf9f6;padding:18px 20px;margin:20px 0;">
      <div style="font-size:16px;font-weight:700;color:#171717;margin-bottom:12px;">Récapitulatif du transfert</div>
      <div style="font-size:13px;color:#55534f;line-height:1.9;">Événement : <strong>${escapeHtml(params.eventTitle)}</strong><br/>Destinataire : <strong>${escapeHtml(params.recipientName)}</strong><br/>E-mail : ${escapeHtml(params.recipientEmail)}<br/>Ancienne référence : ${escapeHtml(params.serialNumber)}</div>
      <div style="font-size:11px;letter-spacing:.05em;color:#8a6d2f;font-weight:700;margin-top:13px;">TRANSFERT EFFECTUÉ · ANCIEN BILLET DÉSACTIVÉ</div>
    </div>
    <div style="padding:17px 18px;border-left:3px solid #b18d45;background:#f7f6f2;margin:22px 0;">
      <div style="font-weight:700;color:#202020;margin-bottom:5px;">Votre ancien billet n’est plus valable.</div>
      <div style="font-size:13px;color:#55534f;">Son QR code a été désactivé et ne permettra plus d’accéder à l’événement. Un nouveau billet a été émis pour le destinataire indiqué ci-dessus.</div>
    </div>
    <p style="margin:20px 0 0;font-size:12px;color:#77736c;">Si vous n’êtes pas à l’origine de ce transfert, contactez immédiatement notre équipe au +225 01 53 508 210.</p>
    <p style="margin:24px 0 0;color:#333;font-weight:600;">L’équipe LUMARÉEL CO.</p>
  `;
  const text = [
    `Bonjour ${params.senderName},`,
    `Votre billet pour ${params.eventTitle} a bien été transféré à ${params.recipientName} (${params.recipientEmail}).`,
    `Votre ancien billet (${params.serialNumber}) est désactivé ; son QR code ne permet plus l’accès.`,
    `Un nouveau billet a été émis au nom du destinataire.`,
    `Si vous n’êtes pas à l’origine de ce transfert, contactez le +225 01 53 508 210.`,
    `L’équipe LUMARÉEL CO.`,
  ].join('\\n');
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
  const subject = `Code de réinitialisation de mot de passe — LUMARÉEL`;

  const bodyHtml = `
    <p style="margin:0 0 14px;">Bonjour <strong>${escapeHtml(params.username)}</strong>,</p>
    <p style="margin:0 0 18px;">Vous avez demandé la réinitialisation du mot de passe de votre compte LUMARÉEL. Utilisez le code confidentiel ci-dessous pour définir un nouveau mot de passe :</p>
    <div style="background:#121212;border:1px solid rgba(255,255,255,0.18);border-radius:14px;padding:20px;margin:18px 0;text-align:center;">
      <div style="font-size:11px;letter-spacing:0.22em;text-transform:uppercase;color:#999999;margin-bottom:8px;">Code de vérification à usage unique</div>
      <div style="font-size:32px;font-weight:800;letter-spacing:0.35em;color:#ffffff;font-family:monospace;">${escapeHtml(params.resetCode)}</div>
      <div style="font-size:12px;color:#888888;margin-top:10px;">Valable pendant ${escapeHtml(String(expiresMinutes))} minutes</div>
    </div>
    <p style="margin:0;font-size:13px;color:#aaaaaa;">Si vous n’êtes pas à l’origine de cette demande, ignorez simplement cet e-mail. Votre mot de passe actuel reste inchangé.</p>
  `;

  const text = [
    `Bonjour ${params.username},`,
    ``,
    `Code de réinitialisation LUMARÉEL : ${params.resetCode}`,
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


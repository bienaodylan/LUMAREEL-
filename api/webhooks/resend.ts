import type { VercelRequest, VercelResponse } from '@vercel/node';
import crypto from 'crypto';
import { serviceDb } from '../_lib/supabase.js';
import { normalizeLumareelBrand } from '../_lib/emailService.js';

export const config = { api: { bodyParser: false } };

async function readRawBody(req: VercelRequest): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString('utf8');
}

function safeEqual(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function verifyResendSignature(rawBody: string, req: VercelRequest): boolean {
  const secret = (process.env.RESEND_WEBHOOK_SECRET || '').trim();
  const id = String(req.headers['svix-id'] || '');
  const timestamp = String(req.headers['svix-timestamp'] || '');
  const signatures = String(req.headers['svix-signature'] || '');
  if (!secret || !id || !timestamp || !signatures) return false;

  const timestampNumber = Number(timestamp);
  if (!Number.isFinite(timestampNumber) || Math.abs(Date.now() / 1000 - timestampNumber) > 300) {
    return false;
  }

  const encodedSecret = secret.startsWith('whsec_') ? secret.slice(6) : secret;
  let key: Buffer;
  try {
    key = Buffer.from(encodedSecret, 'base64');
  } catch {
    return false;
  }
  const signedContent = `${id}.${timestamp}.${rawBody}`;
  const expected = crypto.createHmac('sha256', key).update(signedContent, 'utf8').digest();

  return signatures.split(' ').some((entry) => {
    const [version, value] = entry.split(',', 2);
    if (version !== 'v1' || !value) return false;
    try {
      return safeEqual(expected, Buffer.from(value, 'base64'));
    } catch {
      return false;
    }
  });
}

function stringArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((item) => normalizeLumareelBrand(String(item))).filter(Boolean);
  return value ? [normalizeLumareelBrand(String(value))] : [];
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ success: false, error: 'Méthode non autorisée.' });
  }

  const rawBody = await readRawBody(req);
  if (!verifyResendSignature(rawBody, req)) {
    return res.status(401).json({ success: false, error: 'Signature Resend invalide.' });
  }

  let event: any;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return res.status(400).json({ success: false, error: 'Payload JSON invalide.' });
  }

  if (event?.type !== 'email.received') {
    return res.status(200).json({ received: true, ignored: true, type: event?.type || 'unknown' });
  }

  const emailId = String(event?.data?.email_id || '').trim();
  const eventId = String(req.headers['svix-id'] || '').trim();
  if (!emailId || !eventId) {
    return res.status(400).json({ success: false, error: 'Identifiants de réception manquants.' });
  }

  const db = serviceDb();
  const apiKey = (process.env.RESEND_API_KEY || '').trim();
  if (!db || !apiKey) {
    console.error('[resend-inbound] Missing Supabase service configuration or RESEND_API_KEY.');
    return res.status(503).json({ success: false, error: 'Service de réception non configuré.' });
  }

  try {
    // The webhook contains metadata. Fetch the full inbound message from Resend.
    const response = await fetch(`https://api.resend.com/emails/receiving/${encodeURIComponent(emailId)}`, {
      headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
    });
    const responseText = await response.text();
    let received: any = {};
    try { received = responseText ? JSON.parse(responseText) : {}; } catch { received = {}; }
    if (!response.ok) {
      console.error('[resend-inbound] Unable to retrieve received email:', response.status, responseText.slice(0, 300));
      return res.status(502).json({ success: false, error: 'Impossible de récupérer le contenu du message auprès de Resend.' });
    }

    const message = received?.data || received;
    const metadata = event.data || {};
    const { error } = await db.from('inbound_emails').upsert({
      provider_event_id: eventId,
      provider_email_id: emailId,
      sender: normalizeLumareelBrand(String(message?.from || metadata?.from || '')),
      recipients: stringArray(message?.to || metadata?.to),
      cc: stringArray(message?.cc || metadata?.cc),
      bcc: stringArray(message?.bcc || metadata?.bcc),
      subject: normalizeLumareelBrand(String(message?.subject || metadata?.subject || '')),
      text_body: typeof message?.text === 'string' ? normalizeLumareelBrand(message.text) : null,
      html_body: typeof message?.html === 'string' ? normalizeLumareelBrand(message.html) : null,
      message_id: message?.message_id || metadata?.message_id || null,
      attachments: Array.isArray(message?.attachments) ? message.attachments : (Array.isArray(metadata?.attachments) ? metadata.attachments : []),
      raw_metadata: metadata,
      received_at: message?.created_at || event?.created_at || new Date().toISOString(),
    }, { onConflict: 'provider_event_id', ignoreDuplicates: true });

    if (error) {
      console.error('[resend-inbound] Supabase insert failed:', error.message);
      return res.status(500).json({ success: false, error: 'Enregistrement du message impossible.' });
    }

    return res.status(200).json({ received: true, stored: true });
  } catch (error: any) {
    console.error('[resend-inbound] Processing failed:', error?.message || error);
    return res.status(500).json({ success: false, error: 'Erreur lors du traitement du message entrant.' });
  }
}

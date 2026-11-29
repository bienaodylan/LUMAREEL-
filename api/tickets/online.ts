import type { VercelRequest, VercelResponse } from '@vercel/node';
import QRCode from 'qrcode';
import { serviceDb } from '../_lib/supabase.js';

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function page(title: string, body: string, status = 200) {
  return { status, html: `<!doctype html><html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${escapeHtml(title)} · LUMARÉEL</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f2f1ee;color:#181818;font-family:Arial,Helvetica,sans-serif;padding:28px 14px}
main{max-width:520px;margin:0 auto;background:#fff;border:1px solid #e5e2dc;padding:28px}
header{border-bottom:1px solid #e9e6e0;padding-bottom:18px;margin-bottom:24px}
.brand{font-size:18px;font-weight:800;letter-spacing:.18em}
.kicker{font-size:10px;letter-spacing:.18em;color:#8b7545;margin-top:8px}
h1{font-size:25px;line-height:1.2;margin:0 0 12px}
p{font-size:14px;line-height:1.65;color:#666}
dl{margin:22px 0;border-top:1px solid #e8e5df}
dl div{display:flex;justify-content:space-between;gap:16px;padding:11px 0;border-bottom:1px solid #e8e5df;font-size:13px}
dt{color:#777}dd{margin:0;text-align:right;font-weight:700}
.ticket-design{width:100%;aspect-ratio:1536/548;background:#080808;overflow:hidden;margin:0 0 20px}
.ticket-design img{display:block;width:100%;height:100%;object-fit:cover}
.ticket-design.contain img{object-fit:contain}
.ticket-back{border:1px solid #dedbd3;background:#fff;padding:20px;margin-top:16px}
.ticket-back-head{font-size:11px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;border-bottom:1px solid #e8e5df;padding-bottom:12px}
.ticket-back-meta{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:16px 0}
.ticket-back-meta div{min-width:0}
.ticket-back-meta small{display:block;color:#888;font-size:9px;letter-spacing:.1em;text-transform:uppercase;margin-bottom:4px}
.ticket-back-meta strong{display:block;font-size:12px;overflow-wrap:anywhere}
.qr{margin:16px auto 8px;width:210px;max-width:100%;text-align:center}
.qr img{width:100%;height:auto;display:block}
.serial{text-align:center;font-family:monospace;font-size:13px;font-weight:700;letter-spacing:.06em}
.status{margin-top:18px;padding:13px;background:#f7f6f2;font-size:12px;text-align:center;color:#65552e}
@media(max-width:420px){main{padding:18px}.ticket-back{padding:14px}.ticket-back-meta{gap:9px}}
footer{margin-top:24px;padding-top:16px;border-top:1px solid #e9e6e0;color:#999;font-size:11px;text-align:center}
</style></head><body><main><header><div class="brand">LUMARÉEL CO.</div><div class="kicker">BILLET OFFICIEL · ACCÈS ÉVÉNEMENT</div></header>${body}<footer>Conservez ce billet et présentez son QR code à l’entrée.<br>LUMARÉEL CO. · Abidjan, Côte d’Ivoire</footer></main></body></html>` };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store, private');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  if (req.method !== 'GET') return res.status(405).send('Méthode non autorisée.');
  const token = String(Array.isArray(req.query.token) ? req.query.token[0] : req.query.token || '').trim();
  if (!token || token.length < 24 || token.length > 256) {
    const result = page('Billet introuvable', '<h1>Ce lien de billet est invalide.</h1><p>Vérifiez le lien reçu par e-mail ou contactez l’assistance.</p>', 404);
    return res.status(result.status).setHeader('Content-Type','text/html; charset=utf-8').send(result.html);
  }
  const db = serviceDb();
  if (!db) return res.status(503).send('Le service de billetterie est temporairement indisponible.');
  try {
    const { data: ticket, error } = await db.from('tickets')
      .select('id,event_id,category_id,serial_number,token,holder_name,event_title,event_date,event_time,event_venue,category_name,status,checked_in_at')
      .eq('token', token).maybeSingle();
    if (error) throw error;
    if (!ticket) {
      const result = page('Billet introuvable', '<h1>Billet introuvable.</h1><p>Ce lien ne correspond à aucun billet enregistré.</p>', 404);
      return res.status(result.status).setHeader('Content-Type','text/html; charset=utf-8').send(result.html);
    }
    const isValid = ticket.status === 'valid';
    const qr = isValid ? await QRCode.toDataURL(ticket.token, { errorCorrectionLevel:'H', margin:2, width:720 }) : '';
    let ticketDesignUrl = '';
    let artistName = '';
    let categoryPrice: number | null = null;
    try {
      const { data: event } = await db.from('events')
        .select('artist,venue,date,time,categories')
        .eq('id', ticket.event_id).maybeSingle();
      artistName = String(event?.artist || '');
      const categories = Array.isArray(event?.categories) ? event.categories : [];
      const category = categories.find((item: any) => String(item?.id) === String(ticket.category_id));
      const candidateUrl = String(category?.ticketImageUrl || '').trim();
      if (candidateUrl.startsWith('https://') || candidateUrl.startsWith('http://')) ticketDesignUrl = candidateUrl;
      if (Number.isFinite(Number(category?.price))) categoryPrice = Number(category.price);
      if (!ticket.event_venue && event?.venue) ticket.event_venue = event.venue;
      if (!ticket.event_time && event?.time) ticket.event_time = event.time;
    } catch (designError: any) {
      console.warn('[online-ticket] Could not load event ticket design:', designError?.message || designError);
    }
    const details = [
      ['Événement',ticket.event_title],['Date',ticket.event_date],['Heure',ticket.event_time],
      ['Lieu',ticket.event_venue],['Titulaire',ticket.holder_name],['Catégorie',ticket.category_name]
    ].filter(([,value])=>String(value || '').trim()).map(([label,value])=>`<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join('');
    const statusMessage = isValid
      ? '<div class="status">BILLET VALIDE · Présentez ce QR code à l’entrée.</div>'
      : ticket.status === 'used'
        ? `<div class="status">BILLET DÉJÀ UTILISÉ${ticket.checked_in_at ? ' · '+escapeHtml(new Date(ticket.checked_in_at).toLocaleString('fr-FR')) : ''}</div>`
        : '<div class="status">BILLET ANNULÉ OU INVALIDÉ · Ce billet ne permet plus l’accès.</div>';
    const designBlock = ticketDesignUrl
      ? `<div class="ticket-design"><img src="${escapeHtml(ticketDesignUrl)}" alt="Visuel officiel du billet"></div>`
      : `<div class="ticket-design" style="display:flex;align-items:center;justify-content:center;color:#d4af37;letter-spacing:.18em;font-size:13px;font-weight:800;">LUMARÉEL CO. · BILLET OFFICIEL</div>`;
    const backDetails = [
      ['ARTISTE', artistName || ticket.event_title],
      ['CATÉGORIE', ticket.category_name],
      ['PRIX', categoryPrice !== null ? categoryPrice.toLocaleString('fr-FR') + ' FCFA' : ''],
      ['LIEU', ticket.event_venue],
      ['DATE', ticket.event_date],
      ['HEURE', ticket.event_time],
      ['TITULAIRE', ticket.holder_name]
    ].filter(([,value]) => String(value || '').trim())
      .map(([label,value]) => `<div><small>${escapeHtml(label)}</small><strong>${escapeHtml(value)}</strong></div>`).join('');
    const body = `<h1 style="font-size:18px;margin-bottom:8px;">${escapeHtml(ticket.event_title || 'Votre billet')}</h1>
<p style="margin-top:0;">Votre billet officiel LUMARÉEL. Le visuel ci-dessous reprend le design configuré pour cette catégorie.</p>
${designBlock}
<div class="ticket-back">
  <div class="ticket-back-head">LUMARÉEL CO. · Contrôle d’accès</div>
  <div class="ticket-back-meta">${backDetails}</div>
  ${isValid ? `<div class="qr"><img src="${qr}" alt="QR code officiel du billet"></div><div class="serial">${escapeHtml(ticket.serial_number)}</div>` : ''}
  ${statusMessage}
</div>`;
    const result = page('Billet officiel', body);
    return res.status(result.status).setHeader('Content-Type','text/html; charset=utf-8').send(result.html);
  } catch (error: any) {
    console.error('[online-ticket] failed:', error?.message || error);
    return res.status(500).send('Impossible d’afficher le billet pour le moment.');
  }
}

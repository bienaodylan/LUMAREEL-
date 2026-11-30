import type { VercelRequest, VercelResponse } from '@vercel/node';
import QRCode from 'qrcode';
import { serviceDb } from '../_lib/supabase.js';

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\"/g,'&quot;').replace(/'/g,'&#39;');
}

function page(title: string, body: string, status = 200) {
  return { status, html: `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${escapeHtml(title)} · LUMAREEL CO.</title>
  <style>*{box-sizing:border-box}body{margin:0;padding:28px 14px;background:#f5f5f4;color:#171717;font-family:Arial,Helvetica,sans-serif}main{max-width:560px;margin:0 auto;background:#fff;border:1px solid #dddddd;overflow:hidden}header{background:#080808;color:#ffffff;padding:20px 26px;display:flex;align-items:center;gap:14px;border-bottom:1px solid #222222}.avatar{width:46px;height:46px;border-radius:50%;border:1px solid rgba(255,255,255,0.24);background:#080808;object-fit:cover;flex-shrink:0}.brand img{display:block;width:155px;max-width:100%;height:auto}.kicker{font-size:10px;letter-spacing:.16em;color:#b8b8b8;margin-top:5px}.content{padding:26px 30px 30px}h1{font-size:25px;line-height:1.2;margin:0 0 10px}p{font-size:14px;line-height:1.65;color:#666}.event{font-size:19px;font-weight:700;margin:22px 0 8px}.details{border-top:1px solid #dddddd;margin:22px 0}.details div{display:flex;justify-content:space-between;gap:16px;padding:12px 0;border-bottom:1px solid #dddddd;font-size:13px}.details span{color:#777}.details strong{text-align:right}.qr{width:220px;max-width:100%;margin:22px auto 10px;text-align:center}.qr img{display:block;width:100%;height:auto}.serial{text-align:center;font-family:monospace;font-weight:700;letter-spacing:.08em}.status{margin-top:18px;padding:13px;background:#f7f7f6;border:1px solid #e5e5e5;font-size:12px;text-align:center;color:#333333}.actions{display:flex;flex-wrap:wrap;gap:10px;margin-top:24px}.button{display:inline-block;padding:14px 18px;background:#171717;color:#fff;text-decoration:none;font-size:11px;font-weight:700;letter-spacing:.08em}.button.secondary{background:#fff;color:#111111;border:1px solid #111111}footer{margin-top:26px;padding-top:16px;border-top:1px solid #dddddd;color:#999;font-size:11px;text-align:center}@media(max-width:430px){.content{padding:20px}.actions{flex-direction:column}.button{text-align:center}}</style></head>
  <body><main><header><img class="avatar" src="/assets/logo-lumareel-avatar.png" alt="LUMAREEL CO."><div><div class="brand"><img src="/assets/logo-lumareel.png" alt="LUMAREEL CO."></div><div class="kicker">BILLET OFFICIEL · ACCÈS ÉVÉNEMENT</div></div></header><div class="content">${body}<footer>Conservez ce billet et présentez son QR code à l’entrée.<br>LUMAREEL CO. · Abidjan, Côte d’Ivoire</footer></div></main></body></html>` };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control','no-store, private');
  res.setHeader('X-Robots-Tag','noindex, nofollow, noarchive');
  if (req.method !== 'GET') return res.status(405).send('Méthode non autorisée.');
  const token = String(Array.isArray(req.query.token) ? req.query.token[0] : req.query.token || '').trim();
  if (!token || token.length < 24 || token.length > 256) { const result=page('Billet introuvable','<h1>Ce lien de billet est invalide.</h1><p>Vérifiez le lien reçu ou contactez l’assistance.</p>',404); return res.status(404).setHeader('Content-Type','text/html; charset=utf-8').send(result.html); }
  const db=serviceDb(); if(!db) return res.status(503).send('Service temporairement indisponible.');
  try {
    const {data:ticket,error}=await db.from('tickets').select('id,event_id,category_id,serial_number,token,holder_name,event_title,event_date,event_time,event_venue,category_name,status,checked_in_at').eq('token',token).maybeSingle();
    if(error) throw error;
    if(!ticket){const result=page('Billet introuvable','<h1>Billet introuvable.</h1><p>Ce lien ne correspond à aucun billet enregistré.</p>',404);return res.status(404).setHeader('Content-Type','text/html; charset=utf-8').send(result.html);}
    const {data:event}=await db.from('events').select('title,subtitle,artist,date,time,doors_open,venue,city,country,address,description,official_poster,organizer_name,categories').eq('id',ticket.event_id).maybeSingle();
    const officialCategories=Array.isArray(event?.categories)?event.categories:[];
    const officialCategory=officialCategories.find((item:any)=>String(item?.id)===String(ticket.category_id));
    const valid=ticket.status==='valid';
    const qr=valid?await QRCode.toDataURL(ticket.token,{errorCorrectionLevel:'H',margin:2,width:720}):'';
    const details=[['Date',event?.date||ticket.event_date],['Heure',event?.time||ticket.event_time],['Ouverture des portes',event?.doors_open],['Lieu',[event?.venue||ticket.event_venue,event?.city,event?.country].filter(Boolean).join(', ')],['Adresse',event?.address],['Titulaire',ticket.holder_name],['Catégorie',officialCategory?.name||ticket.category_name],['Tarif',Number.isFinite(Number(officialCategory?.price))?Number(officialCategory.price).toLocaleString('fr-FR')+' FCFA':'']].filter(([,v])=>String(v||'').trim()).map(([k,v])=>`<div><span>${escapeHtml(k)}</span><strong>${escapeHtml(v)}</strong></div>`).join('');
    const status=valid?'<div class="status">BILLET VALIDE · Présentez ce QR code à l’entrée.</div>':ticket.status==='used'?`<div class="status">BILLET DÉJÀ UTILISÉ${ticket.checked_in_at?' · '+escapeHtml(new Date(ticket.checked_in_at).toLocaleString('fr-FR')):''}</div>`:'<div class="status">BILLET ANNULÉ OU INVALIDÉ · Ce billet ne permet plus l’accès.</div>';
    const pdfUrl=`/api/tickets/pdf?token=${encodeURIComponent(ticket.token)}`; const downloadUrl=`${pdfUrl}&download=1`;
    const body=`<h1>Votre billet officiel</h1><p>Présentez votre QR code à l’entrée de l’événement.</p><div class="event">${escapeHtml(event?.title||ticket.event_title||'Événement LUMAREEL')}</div><div class="details">${details}</div>${valid?`<div class="qr"><img src="${qr}" alt="QR code officiel du billet"></div><div class="serial">${escapeHtml(ticket.serial_number)}</div><div class="actions"><a class="button" href="${pdfUrl}">OUVRIR LE PDF</a><a class="button secondary" href="${downloadUrl}">TÉLÉCHARGER LE PDF</a></div>`:''}${status}`;
    const result=page('Billet officiel',body);
    return res.status(200).setHeader('Content-Type','text/html; charset=utf-8').send(result.html);
  } catch(error:any) { console.error('[online-ticket] failed:',error?.message||error); return res.status(500).send('Impossible d’afficher le billet pour le moment.'); }
}
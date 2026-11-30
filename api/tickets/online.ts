import type { VercelRequest, VercelResponse } from '@vercel/node';
import QRCode from 'qrcode';
import { serviceDb } from '../_lib/supabase.js';

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\"/g,'&quot;').replace(/'/g,'&#39;');
}

function page(title: string, body: string, status = 200) {
  return { status, html: `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${escapeHtml(title)} · LUMAREEL CO.</title>
  <style>*{box-sizing:border-box}body{margin:0;padding:28px 14px;background:#ffffff;color:#171717;font-family:Arial,Helvetica,sans-serif}main{max-width:560px;margin:0 auto;background:#fff;border:1px solid #dddddd;padding:30px}header{border-bottom:1px solid #dddddd;padding-bottom:18px;margin-bottom:26px}.brand{font-size:19px;font-weight:800;letter-spacing:.17em}.kicker{font-size:10px;letter-spacing:.18em;color:#555555;margin-top:8px}h1{font-size:25px;line-height:1.2;margin:0 0 10px}p{font-size:14px;line-height:1.65;color:#666}.event{font-size:19px;font-weight:700;margin:22px 0 8px}.details{border-top:1px solid #dddddd;margin:22px 0}.details div{display:flex;justify-content:space-between;gap:16px;padding:12px 0;border-bottom:1px solid #dddddd;font-size:13px}.details span{color:#777}.details strong{text-align:right}.qr{width:220px;max-width:100%;margin:22px auto 10px;text-align:center}.qr img{display:block;width:100%;height:auto}.serial{text-align:center;font-family:monospace;font-weight:700;letter-spacing:.08em}.status{margin-top:18px;padding:13px;background:#ffffff;font-size:12px;text-align:center;color:#333333}.actions{display:flex;flex-wrap:wrap;gap:10px;margin-top:24px}.button{display:inline-block;padding:14px 18px;background:#171717;color:#fff;text-decoration:none;font-size:11px;font-weight:700;letter-spacing:.08em}.button.secondary{background:#fff;color:#111111;border:1px solid #111111}button.button{font-family:inherit;cursor:pointer}footer{margin-top:26px;padding-top:16px;border-top:1px solid #dddddd;color:#999;font-size:11px;text-align:center}@media(max-width:430px){main{padding:20px}.actions{flex-direction:column}.button{text-align:center}}</style></head>
  <body><main><header><div class="brand">LUMAREEL CO.</div><div class="kicker">BILLET OFFICIEL · ACCÈS ÉVÉNEMENT</div></header>${body}<footer>Conservez ce billet et présentez son QR code à l’entrée.<br>LUMAREEL CO. · Abidjan, Côte d’Ivoire</footer></main></body></html>` };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control','no-store, private');
  res.setHeader('X-Robots-Tag','noindex, nofollow, noarchive');
  if (req.method !== 'GET') return res.status(405).send('Méthode non autorisée.');
  const token = String(Array.isArray(req.query.token) ? req.query.token[0] : req.query.token || '').trim();
  if (!token || token.length < 24 || token.length > 256) { const result=page('Billet introuvable','<h1>Ce lien de billet est invalide.</h1><p>Vérifiez le lien reçu ou contactez l’assistance.</p>',404); return res.status(404).setHeader('Content-Type','text/html; charset=utf-8').send(result.html); }
  const db=serviceDb(); if(!db) return res.status(503).send('Service temporairement indisponible.');
  try {
    const {data:ticket,error}=await db.from('tickets').select('id,event_id,serial_number,token,holder_name,event_title,event_date,event_time,event_venue,category_name,status,checked_in_at').eq('token',token).maybeSingle();
    if(error) throw error;
    if(!ticket){const result=page('Billet introuvable','<h1>Billet introuvable.</h1><p>Ce lien ne correspond à aucun billet enregistré.</p>',404);return res.status(404).setHeader('Content-Type','text/html; charset=utf-8').send(result.html);}
    const valid=ticket.status==='valid';
    const qr=valid?await QRCode.toDataURL(ticket.token,{errorCorrectionLevel:'H',margin:2,width:720}):'';
    const details=[['Date',ticket.event_date],['Heure',ticket.event_time],['Lieu',ticket.event_venue],['Titulaire',ticket.holder_name],['Catégorie',ticket.category_name]].filter(([,v])=>String(v||'').trim()).map(([k,v])=>`<div><span>${escapeHtml(k)}</span><strong>${escapeHtml(v)}</strong></div>`).join('');
    const status=valid?'<div class="status">BILLET VALIDE · Présentez ce QR code à l’entrée.</div>':ticket.status==='used'?`<div class="status">BILLET DÉJÀ UTILISÉ${ticket.checked_in_at?' · '+escapeHtml(new Date(ticket.checked_in_at).toLocaleString('fr-FR')):''}</div>`:'<div class="status">BILLET ANNULÉ OU INVALIDÉ · Ce billet ne permet plus l’accès.</div>';
    const pdfUrl=`/api/tickets/pdf?token=${encodeURIComponent(ticket.token)}`;
    const downloadUrl=`${pdfUrl}&download=1`;
    const body=`<h1>Votre billet officiel</h1><p>Présentez votre QR code à l’entrée de l’événement.</p><div class="event">${escapeHtml(ticket.event_title||'Événement LUMAREEL')}</div><div class="details">${details}</div>${valid?`<div class="qr"><img src="${qr}" alt="QR code officiel du billet"></div><div class="serial">${escapeHtml(ticket.serial_number)}</div><div class="actions"><button class="button" type="button" id="open-pdf">OUVRIR LE PDF</button><a class="button secondary" href="${downloadUrl}">TÉLÉCHARGER LE BILLET EN PDF</a></div><section id="pdf-viewer" hidden style="margin-top:24px;border-top:1px solid #ddd;padding-top:20px"><div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:12px"><strong>Votre billet PDF</strong><button class="button secondary" type="button" id="close-pdf">FERMER</button></div><iframe title="Aperçu du billet PDF" src="${pdfUrl}" style="width:100%;height:75vh;border:1px solid #ddd;background:#fff"></iframe></section>`:''}${status}<script>const open=document.getElementById('open-pdf');const viewer=document.getElementById('pdf-viewer');const close=document.getElementById('close-pdf');if(open&&viewer)open.addEventListener('click',()=>{viewer.hidden=false;viewer.scrollIntoView({behavior:'smooth',block:'start'});});if(close&&viewer)close.addEventListener('click',()=>{viewer.hidden=true;open.focus();});</script>`;
    const result=page('Billet officiel',body);
    return res.status(200).setHeader('Content-Type','text/html; charset=utf-8').send(result.html);
  } catch(error:any) { console.error('[online-ticket] failed:',error?.message||error); return res.status(500).send('Impossible d’afficher le billet pour le moment.'); }
}
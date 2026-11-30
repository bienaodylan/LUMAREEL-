import type { VercelRequest, VercelResponse } from '@vercel/node';
import { serviceDb } from '../_lib/supabase.js';
import { createOfficialTicketPdf } from '../_lib/emailService.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store, private');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  if (req.method !== 'GET') return res.status(405).send('Méthode non autorisée.');
  const token = String(Array.isArray(req.query.token) ? req.query.token[0] : req.query.token || '').trim();
  if (!token || token.length < 24 || token.length > 256) return res.status(404).send('Billet introuvable.');
  const db = serviceDb();
  if (!db) return res.status(503).send('Service temporairement indisponible.');
  try {
    const { data: ticket, error } = await db.from('tickets')
      .select('id,event_id,category_id,serial_number,token,holder_name,event_title,event_date,event_time,event_venue,category_name,status')
      .eq('token', token).maybeSingle();
    if (error) throw error;
    if (!ticket) return res.status(404).send('Billet introuvable.');
    if (ticket.status !== 'valid') return res.status(410).send('Ce billet n’est plus valide.');
    let artistName = ''; let categoryPrice: number | undefined;
    const { data: event } = await db.from('events').select('title,subtitle,artist,venue,date,time,doors_open,city,country,address,description,official_poster,organizer_name,categories').eq('id',ticket.event_id).maybeSingle();
    artistName = String(event?.artist || '');
    const categories = Array.isArray(event?.categories) ? event.categories : [];
    const category = categories.find((item: any) => String(item?.id) === String(ticket.category_id));
    if (Number.isFinite(Number(category?.price))) categoryPrice = Number(category.price);
    const pdfBase64 = await createOfficialTicketPdf({
      eventTitle: event?.title || ticket.event_title || 'Événement LUMAREEL',
      eventDate: event?.date || ticket.event_date || '',
      eventTime: [event?.time,event?.doors_open ? 'Ouverture ' + event.doors_open : ''].filter(Boolean).join(' · ') || ticket.event_time || '',
      eventVenue: [event?.venue,event?.city,event?.country,event?.address].filter(Boolean).join(' · ') || ticket.event_venue || '',
      categoryName: category?.name || ticket.category_name || 'Standard',
      holderName: ticket.holder_name || 'Invité',
      serialNumber: ticket.serial_number,
      ticketToken: ticket.token, artistName, categoryPrice
    });
    const pdf = Buffer.from(pdfBase64, 'base64');
    res.setHeader('Content-Type', 'application/pdf');
    const disposition = String(req.query.download || '') === '1' ? 'attachment' : 'inline';
    res.setHeader('Content-Disposition', `${disposition}; filename="Billet-LUMAREEL-${String(ticket.serial_number).replace(/[^a-zA-Z0-9_-]/g,'')}.pdf"`);
    res.setHeader('Content-Length', String(pdf.length));
    return res.status(200).send(pdf);
  } catch (error: any) {
    console.error('[ticket-pdf] failed:', error?.message || error);
    return res.status(500).send('Impossible de générer le billet PDF.');
  }
}
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';
import { requireRole } from './_lib/supabase.js';

const fallbackEvents = [
  {
    id: 'evt_jeune_lion',
    slug: 'jeune-lion-en-concert',
    title: 'JEUNE LION EN CONCERT',
    subtitle: 'La grande messe scénique d’Abidjan · Esplanade Palais de la Culture',
    artist: 'JEUNE LION',
    date: '2026-12-19',
    time: '15:00',
    doorsOpen: '13:30',
    venue: 'Esplanade du Palais de la Culture',
    city: 'Abidjan',
    country: 'Côte d’Ivoire',
    address: 'Palais de la Culture Bernard Binlin-Dadié, Treichville, Abidjan',
    description: 'Une communion scénique monumentale. Jeune Lion investit l’Esplanade du Palais de la Culture avec une direction artistique et une scénographie d’ombres et de faisceaux d’exception.',
    artistPortrait: '/assets/aistudio/WhatsApp_Image_2026-10-28_at_15.46.36__3__e428cb5c.jpeg',
    officialPoster: '/assets/aistudio/WhatsApp_Image_2026-10-28_at_16.54.31__2__4a5b834d.jpeg',
    bannerImage: '/assets/aistudio/WhatsApp_Image_2026-10-28_at_16.54.31__2__4a5b834d.jpeg',
    status: 'published',
    isFeatured: true,
    organizerType: 'lumareel',
    organizerName: 'LUMAREEL CO.',
    genre: '',
    platformFeePercent: 0,
    infoline: '+225 07 03 847 316 / +225 05 05 227 122',
    categories: [
      {
        id: 'cat_jl_gp',
        name: 'PASS GP',
        price: 10000,
        currency: 'FCFA',
        quota: 3500,
        sold: 0,
        description: 'Accès Fosse Générale Esplanade plein-pied au pied de la scène.',
        perks: ['Entrée Fosse GP', 'Accès buvettes & stands'],
      },
      {
        id: 'cat_jl_vip',
        name: 'PASS VIP',
        price: 20000,
        currency: 'FCFA',
        quota: 1000,
        sold: 0,
        description: 'Emplacement privilégié surélevé, vue panoramique et acoustique renforcée.',
        perks: ['Entrée prioritaire VIP', 'Vue centrale surélevée', 'Badge collector'],
      },
      {
        id: 'cat_jl_vvip',
        name: 'PASS VVIP',
        price: 40000,
        currency: 'FCFA',
        quota: 300,
        sold: 0,
        description: 'Salon prestige privatif, cocktail dînatoire & coupe-file officiel.',
        perks: ['Accès salon VIP', 'Cocktail prestige', 'Place premier rang', 'Hôte dédié'],
      },
    ],
  },
  {
    id: 'evt_nocturne_v',
    slug: 'nocturne-v-anomalie-acoustique',
    title: 'NOCTURNE V : ANOMALIE ACOUSTIQUE',
    subtitle: 'Création originale scénique immersive · Parc des Expositions Abidjan',
    artist: 'NOCTURNE V',
    date: '2026-11-14',
    time: '20:30',
    doorsOpen: '19:00',
    venue: 'Parc des Expositions',
    city: 'Abidjan',
    country: 'Côte d’Ivoire',
    address: 'Route de l’Aéroport, Port-Bouët, Abidjan',
    description: 'Une installation sonore et lumineuse à 360 degrés conçue par LUMAREEL CO.',
    artistPortrait: '/assets/aistudio/WhatsApp_Image_2026-10-28_at_16.54.31_ef0db41e.jpeg',
    officialPoster: '/assets/aistudio/WhatsApp_Image_2026-10-28_at_16.54.31_ef0db41e.jpeg',
    bannerImage: '/assets/aistudio/WhatsApp_Image_2026-10-28_at_16.54.31_ef0db41e.jpeg',
    status: 'published',
    isFeatured: true,
    organizerType: 'lumareel',
    organizerName: 'LUMAREEL CO.',
    genre: '',
    platformFeePercent: 0,
    infoline: '+225 01 53 508 210',
    categories: [
      {
        id: 'cat_noc_standard',
        name: 'EXPÉRIENCE STANDARD',
        price: 15000,
        currency: 'FCFA',
        quota: 2500,
        sold: 0,
        description: 'Accès arène centrale 360°',
        perks: ['Immersion acoustique', 'Bracelet lumineux connecté'],
      },
      {
        id: 'cat_noc_spatial',
        name: 'PASSERELLE SPATIALE VIP',
        price: 35000,
        currency: 'FCFA',
        quota: 500,
        sold: 0,
        description: 'Zone surélevée acoustique haute définition',
        perks: ['Casque spatialisé individuel', 'Bar dédié'],
      },
    ],
  },
];

function getSupabase() {
  const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const key = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key);
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  // Add CORS headers so AI Studio preview and Vercel domains can sync seamlessly
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const supabase = getSupabase();

  if (req.method === 'GET') {
    try {
      if (supabase) {
        const { data, error } = await supabase
          .from('events')
          .select('*')
          .order('date', { ascending: true });

        if (!error && data && data.length > 0) {
          const events = data.map((row: any) => ({
            id: row.id,
            slug: row.slug,
            title: row.title,
            subtitle: row.subtitle || '',
            artist: row.artist,
            date: row.date,
            time: row.time,
            doorsOpen: row.doors_open || row.doorsOpen || '',
            venue: row.venue,
            city: row.city,
            country: row.country,
            address: row.address || '',
            description: row.description || '',
            artistPortrait: row.artist_portrait || row.artistPortrait || '',
            officialPoster: row.official_poster || row.officialPoster || '',
            bannerImage: row.banner_image || row.bannerImage || '',
            coverImage: row.cover_image || row.coverImage || '',
            status: row.status || 'published',
            isFeatured: Boolean(row.is_featured ?? row.isFeatured),
            organizerType: row.organizer_type || row.organizerType || 'lumareel',
            organizerName: row.organizer_name || row.organizerName || 'LUMAREEL CO.',
            genre: '',
            platformFeePercent: row.platform_fee_percent ? Number(row.platform_fee_percent) : 0,
            infoline: row.infoline || '+225 01 53 508 210',
            categories: Array.isArray(row.categories) ? row.categories : [],
          }));
          return res.status(200).json({ success: true, events });
        }
      }
    } catch (e) {
      console.warn('Supabase fetch failed in /api/events:', e);
    }
    return res.status(200).json({ success: true, events: fallbackEvents });
  }

  if (req.method === 'POST' || req.method === 'PUT') {
    const auth = await requireRole(req, ['super_admin']);
    if (!auth.ok) return res.status(auth.status).json({ success: false, error: auth.error });
    const event = req.body;
    if (!event || !event.id) {
      return res.status(400).json({ success: false, error: 'Données d’événement invalides.' });
    }

    const incomingCategories = Array.isArray(event.categories) ? event.categories : [];
    for (const cat of incomingCategories) {
      const priceNum = Number(cat?.price);
      if (!Number.isFinite(priceNum) || priceNum < 500 || priceNum > 5000000 || Math.abs(priceNum - Math.round(priceNum)) > 0.001) {
        return res.status(400).json({
          success: false,
          error: `Tarif invalide pour « ${String(cat?.name || 'Catégorie')} » : montant entier requis entre 500 et 5 000 000 FCFA.`,
        });
      }
      cat.price = Math.round(priceNum);
    }

    const priceAuth = event.priceChangeAuthorization;
    const priceReason = String(priceAuth?.reason || '').trim();
    const isPriceAuthorized = Boolean(priceAuth?.confirmed === true && priceReason.length >= 5);

    try {
      if (auth.db) {
        const { data: existingRow } = await auth.db
          .from('events')
          .select('id,title,categories')
          .eq('id', event.id)
          .maybeSingle();

        const existingCategories = Array.isArray(existingRow?.categories) ? existingRow.categories : [];
        const priceDiffs: Array<{ label: string; oldPrice: number; newPrice: number; deltaPercent: number }> = [];
        if (existingRow && existingCategories.length > 0) {
          const byId = new Map<string, any>(existingCategories.map((c: any) => [String(c.id), c]));
          incomingCategories.forEach((cat: any, idx: number) => {
            const prev = (cat?.id && byId.get(String(cat.id))) || existingCategories[idx];
            if (!prev) return;
            const oldP = Math.round(Number(prev.price || 0));
            const newP = Math.round(Number(cat.price || 0));
            if (oldP !== newP) {
              const deltaPercent = oldP > 0 ? Number((((newP - oldP) / oldP) * 100).toFixed(2)) : 0;
              priceDiffs.push({
                label: String(cat.name || prev.name || `Catégorie ${idx + 1}`),
                oldPrice: oldP,
                newPrice: newP,
                deltaPercent,
              });
            }
          });
        }

        if (priceDiffs.length > 0 && !isPriceAuthorized) {
          return res.status(409).json({
            success: false,
            code: 'PRICE_CHANGE_LOCKED',
            error: 'Modification tarifaire verrouillée. Déverrouillez la grille tarifaire et renseignez un motif pour modifier un prix.',
            diffs: priceDiffs,
          });
        }

        const dbRow = {
          id: event.id,
          slug: event.slug,
          title: event.title,
          subtitle: event.subtitle || '',
          artist: event.artist,
          date: event.date,
          time: event.time,
          doors_open: event.doorsOpen,
          venue: event.venue,
          city: event.city,
          country: event.country,
          address: event.address || '',
          description: event.description || '',
          artist_portrait: event.artistPortrait || '',
          official_poster: event.officialPoster || '',
          banner_image: event.bannerImage || '',
          cover_image: event.coverImage || '',
          status: event.status,
          is_featured: event.isFeatured,
          organizer_type: event.organizerType,
          organizer_name: event.organizerName,
          genre: '',
          platform_fee_percent: event.platformFeePercent || 0,
          infoline: event.infoline || '+225 01 53 508 210',
          categories: incomingCategories,
          updated_at: new Date().toISOString(),
        };
        const { error } = await auth.db.from('events').upsert(dbRow, { onConflict: 'id' });
        if (error) throw error;

        if (priceDiffs.length > 0) {
          const auditRows = priceDiffs.map((d) => ({
            entity_type: 'event_ticket',
            entity_id: String(event.id),
            item_label: `${String(event.title || event.id)} · ${d.label}`,
            old_price: d.oldPrice,
            new_price: d.newPrice,
            currency: 'FCFA',
            delta_percent: d.deltaPercent,
            reason: priceReason,
            actor_email: String(auth.user.email || 'admin@lumareel.com'),
          }));
          await auth.db.from('price_change_audit_logs').insert(auditRows).then(() => undefined, () => undefined);
        }
      }
    } catch (e) {
      console.warn('Supabase upsert failed in /api/events:', e);
    }

    return res.status(200).json({ success: true, event });
  }

  return res.status(405).json({ success: false, error: 'Méthode non autorisée.' });
}

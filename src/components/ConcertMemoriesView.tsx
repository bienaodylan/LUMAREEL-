import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  Camera,
  ChevronRight,
  MapPin,
  Search,
  User,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { getAuthHeaders } from '../lib/apiClient';
import { LightboxPhoto, PhotoLightbox } from './ui/PhotoLightbox';
import { NotFoundView } from './NotFoundView';
import imgArtist1 from '../assets/images/black_card_hero_portrait_left_1794694901752.jpg';
import imgArtist2 from '../assets/images/backstage_artist_dressing_1795857144421.jpg';
import imgArtist3 from '../assets/images/backstage_studio_booth_1795857146499.jpg';
import imgArtist4 from '../assets/images/black_card_hero_night_tall_1794694902515.jpg';
import imgConcert1 from '../assets/images/concert_memories_crowd_1795735706315.jpg';
import imgConcert2 from '../assets/images/black_card_concerts_crowd_1794694902084.jpg';
import imgConcert3 from '../assets/images/backstage_stage_beams_1795857146120.jpg';
import imgVenue1 from '../assets/images/vip_lounge_empty_stage_1795099845090.jpg';
import imgVenue2 from '../assets/images/black_card_vip_mezzanine_1794694903429.jpg';
import imgVenue3 from '../assets/images/black_card_hero_lounge_top_1794694901310.jpg';
import imgExtra1 from '../assets/images/backstage_soundcheck_1795735706175.jpg';
import imgExtra2 from '../assets/images/backstage_studio_session_1795735706831.jpg';

interface SouvenirArtistItem {
  id: string;
  slug: string;
  name: string;
  coverUrl: string;
  bio: string;
  concertIds: string[];
  photoIds: string[];
}

interface SouvenirConcertItem {
  id: string;
  slug: string;
  title: string;
  description: string;
  date: string;
  coverUrl: string;
  venueSlug: string;
  venueName: string;
  location: string;
  artistSlugs: string[];
  artistNames: string[];
  photoIds: string[];
  publishedAt: string;
}

interface SouvenirVenueItem {
  id: string;
  slug: string;
  name: string;
  city: string;
  country: string;
  address: string;
  coverUrl: string;
  description: string;
  concertIds: string[];
  photoIds: string[];
}

interface SouvenirPhotoItem {
  id: string;
  photoKey: string;
  photoUrl: string;
  title: string;
  caption: string;
  concertId: string;
  concertTitle: string;
  concertDate: string;
  venueSlug: string;
  venueName: string;
  artistSlugs: string[];
  artistNames: string[];
  downloadable: boolean;
  createdAt: string;
}

type SouvenirMainTab = 'artists' | 'concerts' | 'venues';

const FICTIONAL_SOUVENIRS_FEED: {
  artists: SouvenirArtistItem[];
  concerts: SouvenirConcertItem[];
  venues: SouvenirVenueItem[];
  photos: SouvenirPhotoItem[];
} = {
  artists: [
    {
      id: 'demo-art-1',
      slug: 'didi-b',
      name: 'Didi B',
      coverUrl: imgArtist1,
      bio: 'Performance mémorable sur la grande scène LUMAREEL à Abidjan devant une salle comble.',
      concertIds: ['demo-con-1', 'demo-con-3'],
      photoIds: ['demo-ph-1', 'demo-ph-2', 'demo-ph-7'],
    },
    {
      id: 'demo-art-2',
      slug: 'josey',
      name: 'Josey',
      coverUrl: imgArtist2,
      bio: 'Session live acoustique et moments d’émotion partagés au cœur du Plateau.',
      concertIds: ['demo-con-1', 'demo-con-2'],
      photoIds: ['demo-ph-3', 'demo-ph-4', 'demo-ph-5'],
    },
    {
      id: 'demo-art-3',
      slug: 'himra',
      name: 'Himra',
      coverUrl: imgArtist3,
      bio: 'Énergie brute et scénographie sur-mesure lors de la soirée LUMAREEL Night.',
      concertIds: ['demo-con-2'],
      photoIds: ['demo-ph-5', 'demo-ph-6'],
    },
    {
      id: 'demo-art-4',
      slug: 'tems',
      name: 'Tems',
      coverUrl: imgArtist4,
      bio: 'Apparition spéciale et set coucher de soleil face à la lagune.',
      concertIds: ['demo-con-3'],
      photoIds: ['demo-ph-7', 'demo-ph-8', 'demo-ph-9'],
    },
  ],
  concerts: [
    {
      id: 'demo-con-1',
      slug: 'nuit-lumareel-palais-culture',
      title: 'Nuit LUMAREEL — Édition Abidjan',
      description:
        'Une soirée de concerts live réunissant la scène ivoirienne et internationale au Palais de la Culture.',
      date: '14 Nov 2026',
      coverUrl: imgConcert1,
      venueSlug: 'palais-de-la-culture',
      venueName: 'Palais de la Culture',
      location: 'Treichville, Abidjan',
      artistSlugs: ['didi-b', 'josey'],
      artistNames: ['Didi B', 'Josey'],
      photoIds: ['demo-ph-1', 'demo-ph-2', 'demo-ph-3'],
      publishedAt: '2026-11-16T12:00:00Z',
    },
    {
      id: 'demo-con-2',
      slug: 'session-sunset-rooftop-plateau',
      title: 'Session Sunset — Rooftop Plateau',
      description:
        'Format intimiste au coucher du soleil réservé aux membres LUMAREEL.',
      date: '25 Oct 2026',
      coverUrl: imgConcert2,
      venueSlug: 'rooftop-du-plateau',
      venueName: 'Le Rooftop du Plateau',
      location: 'Le Plateau, Abidjan',
      artistSlugs: ['josey', 'himra'],
      artistNames: ['Josey', 'Himra'],
      photoIds: ['demo-ph-4', 'demo-ph-5', 'demo-ph-6'],
      publishedAt: '2026-10-27T12:00:00Z',
    },
    {
      id: 'demo-con-3',
      slug: 'edition-plage-assinie',
      title: 'LUMAREEL Plage — Assinie',
      description:
        'Scène en plein air face à l’océan, installations lumineuses et live exclusifs.',
      date: '04 Oct 2026',
      coverUrl: imgConcert3,
      venueSlug: 'baie-d-assinie',
      venueName: 'Baie d’Assinie',
      location: 'Assinie-Mafia, Côte d’Ivoire',
      artistSlugs: ['didi-b', 'tems'],
      artistNames: ['Didi B', 'Tems'],
      photoIds: ['demo-ph-7', 'demo-ph-8', 'demo-ph-9'],
      publishedAt: '2026-10-06T12:00:00Z',
    },
  ],
  venues: [
    {
      id: 'demo-ven-1',
      slug: 'palais-de-la-culture',
      name: 'Palais de la Culture',
      city: 'Abidjan',
      country: 'Côte d’Ivoire',
      address: 'Treichville, Bord de lagune',
      coverUrl: imgVenue1,
      description: 'Grande scène emblématique des rendez-vous majeurs LUMAREEL à Abidjan.',
      concertIds: ['demo-con-1'],
      photoIds: ['demo-ph-1', 'demo-ph-2', 'demo-ph-3'],
    },
    {
      id: 'demo-ven-2',
      slug: 'rooftop-du-plateau',
      name: 'Le Rooftop du Plateau',
      city: 'Abidjan',
      country: 'Côte d’Ivoire',
      address: 'Quartier du Plateau',
      coverUrl: imgVenue2,
      description: 'Vue panoramique sur la skyline pour nos sessions privées et showcases.',
      concertIds: ['demo-con-2'],
      photoIds: ['demo-ph-4', 'demo-ph-5', 'demo-ph-6'],
    },
    {
      id: 'demo-ven-3',
      slug: 'baie-d-assinie',
      name: 'Baie d’Assinie',
      city: 'Assinie-Mafia',
      country: 'Côte d’Ivoire',
      address: 'Littoral Est',
      coverUrl: imgVenue3,
      description: 'Écrin naturel en bord de mer accueillant nos festivals de plage.',
      concertIds: ['demo-con-3'],
      photoIds: ['demo-ph-7', 'demo-ph-8', 'demo-ph-9'],
    },
  ],
  photos: [
    {
      id: 'demo-ph-1',
      photoKey: 'demo-ph-1',
      photoUrl: imgConcert1,
      title: 'Ouverture Nuit LUMAREEL',
      caption: 'Le public réuni dès les premières notes.',
      concertId: 'demo-con-1',
      concertTitle: 'Nuit LUMAREEL — Édition Abidjan',
      concertDate: '14 Nov 2026',
      venueSlug: 'palais-de-la-culture',
      venueName: 'Palais de la Culture',
      artistSlugs: ['didi-b'],
      artistNames: ['Didi B'],
      downloadable: true,
      createdAt: '2026-11-16T12:00:00Z',
    },
    {
      id: 'demo-ph-2',
      photoKey: 'demo-ph-2',
      photoUrl: imgExtra1,
      title: 'Entrée sur scène',
      caption: 'Jeux de lumières sur la grande scène.',
      concertId: 'demo-con-1',
      concertTitle: 'Nuit LUMAREEL — Édition Abidjan',
      concertDate: '14 Nov 2026',
      venueSlug: 'palais-de-la-culture',
      venueName: 'Palais de la Culture',
      artistSlugs: ['didi-b'],
      artistNames: ['Didi B'],
      downloadable: true,
      createdAt: '2026-11-16T12:05:00Z',
    },
    {
      id: 'demo-ph-3',
      photoKey: 'demo-ph-3',
      photoUrl: imgArtist2,
      title: 'Avant le rappel',
      caption: 'Instant suspendu côté coulisses.',
      concertId: 'demo-con-1',
      concertTitle: 'Nuit LUMAREEL — Édition Abidjan',
      concertDate: '14 Nov 2026',
      venueSlug: 'palais-de-la-culture',
      venueName: 'Palais de la Culture',
      artistSlugs: ['josey'],
      artistNames: ['Josey'],
      downloadable: true,
      createdAt: '2026-11-16T12:10:00Z',
    },
    {
      id: 'demo-ph-4',
      photoKey: 'demo-ph-4',
      photoUrl: imgConcert2,
      title: 'Foule au coucher du soleil',
      caption: 'Ambiance chaleureuse sur le toit-terrasse.',
      concertId: 'demo-con-2',
      concertTitle: 'Session Sunset — Rooftop Plateau',
      concertDate: '25 Oct 2026',
      venueSlug: 'rooftop-du-plateau',
      venueName: 'Le Rooftop du Plateau',
      artistSlugs: ['josey'],
      artistNames: ['Josey'],
      downloadable: true,
      createdAt: '2026-10-27T12:00:00Z',
    },
    {
      id: 'demo-ph-5',
      photoKey: 'demo-ph-5',
      photoUrl: imgExtra2,
      title: 'Set acoustique',
      caption: 'Session intimiste au plus près du public.',
      concertId: 'demo-con-2',
      concertTitle: 'Session Sunset — Rooftop Plateau',
      concertDate: '25 Oct 2026',
      venueSlug: 'rooftop-du-plateau',
      venueName: 'Le Rooftop du Plateau',
      artistSlugs: ['josey', 'himra'],
      artistNames: ['Josey', 'Himra'],
      downloadable: true,
      createdAt: '2026-10-27T12:05:00Z',
    },
    {
      id: 'demo-ph-6',
      photoKey: 'demo-ph-6',
      photoUrl: imgVenue2,
      title: 'Mezzanine membres',
      caption: 'Vue dégagée sur la scène principale.',
      concertId: 'demo-con-2',
      concertTitle: 'Session Sunset — Rooftop Plateau',
      concertDate: '25 Oct 2026',
      venueSlug: 'rooftop-du-plateau',
      venueName: 'Le Rooftop du Plateau',
      artistSlugs: ['himra'],
      artistNames: ['Himra'],
      downloadable: true,
      createdAt: '2026-10-27T12:10:00Z',
    },
    {
      id: 'demo-ph-7',
      photoKey: 'demo-ph-7',
      photoUrl: imgConcert3,
      title: 'Faisceaux sur la plage',
      caption: 'Scénographie nocturne à Assinie.',
      concertId: 'demo-con-3',
      concertTitle: 'LUMAREEL Plage — Assinie',
      concertDate: '04 Oct 2026',
      venueSlug: 'baie-d-assinie',
      venueName: 'Baie d’Assinie',
      artistSlugs: ['didi-b', 'tems'],
      artistNames: ['Didi B', 'Tems'],
      downloadable: true,
      createdAt: '2026-10-06T12:00:00Z',
    },
    {
      id: 'demo-ph-8',
      photoKey: 'demo-ph-8',
      photoUrl: imgArtist4,
      title: 'Clôture en bord de mer',
      caption: 'Dernier rappel sous les étoiles.',
      concertId: 'demo-con-3',
      concertTitle: 'LUMAREEL Plage — Assinie',
      concertDate: '04 Oct 2026',
      venueSlug: 'baie-d-assinie',
      venueName: 'Baie d’Assinie',
      artistSlugs: ['tems'],
      artistNames: ['Tems'],
      downloadable: true,
      createdAt: '2026-10-06T12:05:00Z',
    },
    {
      id: 'demo-ph-9',
      photoKey: 'demo-ph-9',
      photoUrl: imgVenue3,
      title: 'Lounge face à l’océan',
      caption: 'Espace détente entre deux sets.',
      concertId: 'demo-con-3',
      concertTitle: 'LUMAREEL Plage — Assinie',
      concertDate: '04 Oct 2026',
      venueSlug: 'baie-d-assinie',
      venueName: 'Baie d’Assinie',
      artistSlugs: ['tems'],
      artistNames: ['Tems'],
      downloadable: true,
      createdAt: '2026-10-06T12:10:00Z',
    },
  ],
};

export const ConcertMemoriesView: React.FC = () => {
  const {
    currentUser,
    souvenirRoute,
    setSouvenirRoute,
    markSectionSeen,
    language,
  } = useApp();

  const isEn = language === 'en';
  const [loading, setLoading] = useState(true);
  const [artists, setArtists] = useState<SouvenirArtistItem[]>([]);
  const [concerts, setConcerts] = useState<SouvenirConcertItem[]>([]);
  const [venues, setVenues] = useState<SouvenirVenueItem[]>([]);
  const [photos, setPhotos] = useState<SouvenirPhotoItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');

  // Fullscreen photo lightbox state
  const [lightboxPhotos, setLightboxPhotos] = useState<LightboxPhoto[]>([]);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const loadFeed = useCallback(async () => {
    setLoading(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/souvenirs/feed', { headers });
      const data = await res.json();
      if (res.ok && data?.success) {
        const hasLive =
          (Array.isArray(data.concerts) && data.concerts.length > 0) ||
          (Array.isArray(data.artists) && data.artists.length > 0) ||
          (Array.isArray(data.venues) && data.venues.length > 0);
        if (hasLive) {
          setArtists(Array.isArray(data.artists) ? data.artists : []);
          setConcerts(Array.isArray(data.concerts) ? data.concerts : []);
          setVenues(Array.isArray(data.venues) ? data.venues : []);
          setPhotos(Array.isArray(data.photos) ? data.photos : []);
        } else {
          setArtists(FICTIONAL_SOUVENIRS_FEED.artists);
          setConcerts(FICTIONAL_SOUVENIRS_FEED.concerts);
          setVenues(FICTIONAL_SOUVENIRS_FEED.venues);
          setPhotos(FICTIONAL_SOUVENIRS_FEED.photos);
        }
      } else {
        setArtists(FICTIONAL_SOUVENIRS_FEED.artists);
        setConcerts(FICTIONAL_SOUVENIRS_FEED.concerts);
        setVenues(FICTIONAL_SOUVENIRS_FEED.venues);
        setPhotos(FICTIONAL_SOUVENIRS_FEED.photos);
      }
    } catch {
      setArtists(FICTIONAL_SOUVENIRS_FEED.artists);
      setConcerts(FICTIONAL_SOUVENIRS_FEED.concerts);
      setVenues(FICTIONAL_SOUVENIRS_FEED.venues);
      setPhotos(FICTIONAL_SOUVENIRS_FEED.photos);
    } finally {
      setLoading(false);
    }
  }, [currentUser?.email]);

  useEffect(() => {
    void loadFeed();
  }, [loadFeed]);

  // Clear Souvenirs novelty badge when visiting
  useEffect(() => {
    if (!currentUser) return;
    void markSectionSeen('souvenirs');
  }, [currentUser, markSectionSeen]);

  // Live sync when admin publishes albums / artists / venues
  useEffect(() => {
    const onSync = () => void loadFeed();
    window.addEventListener('lumareel-store-sync', onSync);
    let bc: BroadcastChannel | null = null;
    try {
      if ('BroadcastChannel' in window) {
        bc = new BroadcastChannel('lumareel_live_sync');
        bc.onmessage = () => void loadFeed();
      }
    } catch {
      // ignore
    }
    return () => {
      window.removeEventListener('lumareel-store-sync', onSync);
      if (bc) bc.close();
    };
  }, [loadFeed]);

  const photosById = useMemo(() => {
    const map = new Map<string, SouvenirPhotoItem>();
    for (const p of photos) map.set(p.id, p);
    return map;
  }, [photos]);

  const concertsById = useMemo(() => {
    const map = new Map<string, SouvenirConcertItem>();
    for (const c of concerts) map.set(c.id, c);
    return map;
  }, [concerts]);

  const artistsBySlug = useMemo(() => {
    const map = new Map<string, SouvenirArtistItem>();
    for (const a of artists) map.set(a.slug, a);
    return map;
  }, [artists]);

  const venuesBySlug = useMemo(() => {
    const map = new Map<string, SouvenirVenueItem>();
    for (const v of venues) map.set(v.slug, v);
    return map;
  }, [venues]);

  const openLightbox = (list: SouvenirPhotoItem[], index: number) => {
    const mapped: LightboxPhoto[] = list.map((p) => ({
      id: p.id,
      url: p.photoUrl,
      title: p.title || p.concertTitle,
      caption: p.caption,
      subtitle: [p.concertTitle, p.venueName, p.concertDate].filter(Boolean).join(' · '),
      downloadable: p.downloadable,
    }));
    setLightboxPhotos(mapped);
    setLightboxIndex(index);
  };

  const handleSelectTab = (tab: SouvenirMainTab) => {
    setSearchQuery('');
    setSouvenirRoute({ tab, entityId: null });
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const openArtist = (slug: string) => {
    setSouvenirRoute({ tab: 'artists', entityId: slug });
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openConcert = (id: string) => {
    setSouvenirRoute({ tab: 'concerts', entityId: id });
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openVenue = (slug: string) => {
    setSouvenirRoute({ tab: 'venues', entityId: slug });
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const q = searchQuery.trim().toLowerCase();

  const filteredArtists = useMemo(() => {
    if (!q) return artists;
    return artists.filter((a) =>
      [a.name, a.bio].join(' ').toLowerCase().includes(q)
    );
  }, [artists, q]);

  const filteredConcerts = useMemo(() => {
    if (!q) return concerts;
    return concerts.filter((c) =>
      [c.title, c.venueName, c.location, c.date, ...c.artistNames]
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }, [concerts, q]);

  const filteredVenues = useMemo(() => {
    if (!q) return venues;
    return venues.filter((v) =>
      [v.name, v.city, v.country, v.address, v.description]
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }, [venues, q]);

  // =========================================================================
  // VUE DÉTAIL : ARTISTE (/souvenirs/artistes/:slug)
  // =========================================================================
  if (souvenirRoute.tab === 'artists' && souvenirRoute.entityId) {
    if (loading) {
      return (
        <div className="min-h-screen w-full bg-[#FBFBFD] dark:bg-[#050505] pt-8 pb-28 px-4 sm:px-6 lg:px-10">
          <div className="max-w-5xl mx-auto space-y-6">
            <div className="h-6 w-32 rounded bg-black/[0.06] dark:bg-white/[0.06] animate-pulse" />
            <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
              <div className="md:col-span-4 aspect-[3/4] rounded-xl bg-black/[0.06] dark:bg-white/[0.06] animate-pulse" />
              <div className="md:col-span-8 space-y-3">
                <div className="h-8 w-56 rounded bg-black/[0.06] dark:bg-white/[0.06] animate-pulse" />
                <div className="h-4 w-72 rounded bg-black/[0.05] dark:bg-white/[0.05] animate-pulse" />
              </div>
            </div>
          </div>
        </div>
      );
    }

    const artist =
      artistsBySlug.get(souvenirRoute.entityId) ||
      artists.find((a) => a.id === souvenirRoute.entityId);

    if (!artist) {
      return (
        <NotFoundView
          title={isEn ? 'Artist not found' : 'Artiste introuvable'}
          description={
            isEn
              ? 'This artist page does not exist in LUMAREEL Souvenirs.'
              : 'Cette fiche artiste n’existe pas dans les Souvenirs LUMAREEL.'
          }
        />
      );
    }

    const linkedConcerts = artist.concertIds
      .map((id) => concertsById.get(id))
      .filter((c): c is SouvenirConcertItem => Boolean(c));

    const artistPhotos = artist.photoIds
      .map((id) => photosById.get(id))
      .filter((p): p is SouvenirPhotoItem => Boolean(p));

    return (
      <div className="min-h-screen w-full bg-[#FBFBFD] text-[#111111] dark:bg-[#050505] dark:text-white pt-6 sm:pt-10 pb-28 sm:pb-20 px-4 sm:px-6 lg:px-10 font-agrandir-regular transition-colors duration-200">
        <div className="max-w-5xl mx-auto space-y-8">
          <button
            type="button"
            onClick={() => handleSelectTab('artists')}
            className="inline-flex items-center gap-2 text-xs font-agrandir-semibold text-black/60 dark:text-white/60 hover:text-black dark:hover:text-white transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" strokeWidth={1.7} />
            <span>{isEn ? 'Artists' : 'Artistes'}</span>
          </button>

          {/* En-tête Artiste portrait 3:4 */}
          <header className="grid grid-cols-1 md:grid-cols-12 gap-6 sm:gap-8 items-start pb-8 border-b border-black/10 dark:border-white/10">
            <div className="md:col-span-4 max-w-[280px] w-full aspect-[3/4] overflow-hidden rounded-xl bg-black/[0.06] dark:bg-white/[0.06] border border-black/10 dark:border-white/10">
              {artist.coverUrl ? (
                <img
                  src={artist.coverUrl}
                  alt={artist.name}
                  className="w-full h-full object-cover object-top"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-black/30 dark:text-white/30">
                  <User className="w-10 h-10" strokeWidth={1.4} />
                </div>
              )}
            </div>

            <div className="md:col-span-8 space-y-4">
              <div className="space-y-1.5">
                <p className="text-[11px] uppercase tracking-[0.18em] text-black/45 dark:text-white/45 font-agrandir-semibold">
                  Souvenirs · {isEn ? 'Artist' : 'Artiste'}
                </p>
                <h1 className="font-agrandir-extrabold text-3xl sm:text-4xl tracking-tight">
                  {artist.name}
                </h1>
                <p className="text-xs text-black/50 dark:text-white/50 tabular-nums">
                  {linkedConcerts.length}{' '}
                  {linkedConcerts.length > 1 ? 'concerts' : 'concert'} · {artistPhotos.length}{' '}
                  {artistPhotos.length > 1 ? 'photos' : 'photo'}
                </p>
              </div>

              {artist.bio && (
                <p className="text-sm text-black/70 dark:text-white/70 leading-relaxed max-w-xl">
                  {artist.bio}
                </p>
              )}

              {/* Concerts liés cliquables */}
              {linkedConcerts.length > 0 && (
                <div className="pt-2 space-y-2.5">
                  <h2 className="text-[11px] uppercase tracking-[0.16em] text-black/45 dark:text-white/45 font-agrandir-semibold">
                    {isEn ? 'Associated concerts' : 'Concerts associés'}
                  </h2>
                  <div className="divide-y divide-black/10 dark:divide-white/10 border-t border-b border-black/10 dark:border-white/10">
                    {linkedConcerts.map((concert) => (
                      <button
                        key={concert.id}
                        type="button"
                        onClick={() => openConcert(concert.id)}
                        className="w-full py-3 flex items-center justify-between gap-3 text-left hover:opacity-75 transition-opacity cursor-pointer"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-agrandir-semibold truncate">
                            {concert.title}
                          </p>
                          <p className="text-xs text-black/50 dark:text-white/50 truncate">
                            {[concert.date, concert.venueName].filter(Boolean).join(' · ')}
                          </p>
                        </div>
                        <ChevronRight className="w-4 h-4 text-black/35 dark:text-white/35 shrink-0" />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </header>

          {/* Galerie photo de l'artiste */}
          <section className="space-y-4">
            <h2 className="text-[11px] uppercase tracking-[0.16em] text-black/45 dark:text-white/45 font-agrandir-semibold">
              {isEn ? 'Photo gallery' : 'Galerie photo'} ({artistPhotos.length})
            </h2>

            {artistPhotos.length === 0 ? (
              <p className="py-10 text-xs text-black/50 dark:text-white/50">
                {isEn ? 'No photos available yet.' : 'Aucune photo disponible pour le moment.'}
              </p>
            ) : (
              <div className="columns-2 sm:columns-3 lg:columns-4 gap-3 sm:gap-4">
                {artistPhotos.map((photo, idx) => (
                  <figure
                    key={photo.id}
                    onClick={() => openLightbox(artistPhotos, idx)}
                    className="mb-3 sm:mb-4 break-inside-avoid overflow-hidden rounded-lg bg-black/[0.06] dark:bg-white/[0.06] cursor-zoom-in group"
                  >
                    <img
                      src={photo.photoUrl}
                      alt={photo.title}
                      loading="lazy"
                      className="w-full h-auto block object-cover transition-transform duration-500 group-hover:scale-[1.02]"
                    />
                  </figure>
                ))}
              </div>
            )}
          </section>
        </div>

        <PhotoLightbox
          photos={lightboxPhotos}
          currentIndex={lightboxIndex}
          onClose={() => setLightboxIndex(null)}
          onNavigate={setLightboxIndex}
        />
      </div>
    );
  }

  // =========================================================================
  // VUE DÉTAIL : CONCERT (/souvenirs/concerts/:id)
  // =========================================================================
  if (souvenirRoute.tab === 'concerts' && souvenirRoute.entityId) {
    if (loading) {
      return (
        <div className="min-h-screen w-full bg-[#FBFBFD] dark:bg-[#050505] pt-8 pb-28 px-4 sm:px-6 lg:px-10">
          <div className="max-w-5xl mx-auto space-y-6">
            <div className="h-6 w-32 rounded bg-black/[0.06] dark:bg-white/[0.06] animate-pulse" />
            <div className="h-64 w-full rounded-xl bg-black/[0.06] dark:bg-white/[0.06] animate-pulse" />
          </div>
        </div>
      );
    }

    const concert =
      concertsById.get(souvenirRoute.entityId) ||
      concerts.find((c) => c.slug === souvenirRoute.entityId);

    if (!concert) {
      return (
        <NotFoundView
          title={isEn ? 'Concert not found' : 'Concert introuvable'}
          description={
            isEn
              ? 'This concert memory does not exist or is no longer published.'
              : 'Ce souvenir de concert n’existe pas ou n’est plus publié.'
          }
        />
      );
    }

    const concertPhotos = concert.photoIds
      .map((id) => photosById.get(id))
      .filter((p): p is SouvenirPhotoItem => Boolean(p));

    const linkedVenue = concert.venueSlug ? venuesBySlug.get(concert.venueSlug) : null;
    const linkedArtists = concert.artistSlugs
      .map((slug) => artistsBySlug.get(slug))
      .filter((a): a is SouvenirArtistItem => Boolean(a));

    return (
      <div className="min-h-screen w-full bg-[#FBFBFD] text-[#111111] dark:bg-[#050505] dark:text-white pt-6 sm:pt-10 pb-28 sm:pb-20 px-4 sm:px-6 lg:px-10 font-agrandir-regular transition-colors duration-200">
        <div className="max-w-5xl mx-auto space-y-8">
          <button
            type="button"
            onClick={() => handleSelectTab('concerts')}
            className="inline-flex items-center gap-2 text-xs font-agrandir-semibold text-black/60 dark:text-white/60 hover:text-black dark:hover:text-white transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" strokeWidth={1.7} />
            <span>Concerts</span>
          </button>

          <header className="grid grid-cols-1 md:grid-cols-12 gap-6 sm:gap-8 items-start pb-8 border-b border-black/10 dark:border-white/10">
            {concert.coverUrl && (
              <div className="md:col-span-5 overflow-hidden rounded-xl bg-black/[0.06] dark:bg-white/[0.06] border border-black/10 dark:border-white/10">
                <img
                  src={concert.coverUrl}
                  alt={concert.title}
                  className="w-full h-auto max-h-[420px] object-cover"
                />
              </div>
            )}

            <div className={`${concert.coverUrl ? 'md:col-span-7' : 'md:col-span-12'} space-y-4`}>
              <div className="space-y-1.5">
                <p className="text-[11px] uppercase tracking-[0.18em] text-black/45 dark:text-white/45 font-agrandir-semibold">
                  Souvenirs · Concert
                </p>
                <h1 className="font-agrandir-extrabold text-2xl sm:text-4xl tracking-tight leading-tight">
                  {concert.title}
                </h1>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-black/60 dark:text-white/60">
                {concert.date && (
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5" strokeWidth={1.7} />
                    <span>{concert.date}</span>
                  </span>
                )}
                {concert.venueName && (
                  <button
                    type="button"
                    onClick={() => linkedVenue && openVenue(linkedVenue.slug)}
                    disabled={!linkedVenue}
                    className={`inline-flex items-center gap-1.5 ${
                      linkedVenue
                        ? 'underline underline-offset-4 hover:text-black dark:hover:text-white cursor-pointer'
                        : ''
                    }`}
                  >
                    <MapPin className="w-3.5 h-3.5" strokeWidth={1.7} />
                    <span>
                      {concert.venueName}
                      {concert.location && !concert.venueName.includes(concert.location)
                        ? ` · ${concert.location}`
                        : ''}
                    </span>
                  </button>
                )}
              </div>

              {concert.description && (
                <p className="text-sm text-black/70 dark:text-white/70 leading-relaxed max-w-2xl">
                  {concert.description}
                </p>
              )}

              {/* Artistes liés cliquables */}
              {linkedArtists.length > 0 && (
                <div className="pt-2 space-y-2">
                  <p className="text-[11px] uppercase tracking-[0.16em] text-black/45 dark:text-white/45 font-agrandir-semibold">
                    {isEn ? 'Artists' : 'Artistes'}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {linkedArtists.map((artist) => (
                      <button
                        key={artist.slug}
                        type="button"
                        onClick={() => openArtist(artist.slug)}
                        className="inline-flex items-center gap-2 pr-3 pl-1.5 py-1.5 rounded-md border border-black/15 dark:border-white/15 hover:border-black dark:hover:border-white text-xs font-agrandir-semibold transition-colors cursor-pointer"
                      >
                        {artist.coverUrl ? (
                          <img
                            src={artist.coverUrl}
                            alt={artist.name}
                            className="w-6 h-6 rounded object-cover object-top"
                          />
                        ) : (
                          <User className="w-3.5 h-3.5 opacity-60 ml-1" />
                        )}
                        <span>{artist.name}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </header>

          {/* Galerie complète du concert */}
          <section className="space-y-4">
            <h2 className="text-[11px] uppercase tracking-[0.16em] text-black/45 dark:text-white/45 font-agrandir-semibold">
              {isEn ? 'Concert gallery' : 'Galerie du concert'} ({concertPhotos.length})
            </h2>

            {concertPhotos.length === 0 ? (
              <p className="py-10 text-xs text-black/50 dark:text-white/50">
                {isEn
                  ? 'No photos published for this concert yet.'
                  : 'Aucune photo publiée pour ce concert pour le moment.'}
              </p>
            ) : (
              <div className="columns-2 sm:columns-3 lg:columns-4 gap-3 sm:gap-4">
                {concertPhotos.map((photo, idx) => (
                  <figure
                    key={photo.id}
                    onClick={() => openLightbox(concertPhotos, idx)}
                    className="mb-3 sm:mb-4 break-inside-avoid overflow-hidden rounded-lg bg-black/[0.06] dark:bg-white/[0.06] cursor-zoom-in group"
                  >
                    <img
                      src={photo.photoUrl}
                      alt={photo.caption || photo.title}
                      loading="lazy"
                      className="w-full h-auto block object-cover transition-transform duration-500 group-hover:scale-[1.02]"
                    />
                  </figure>
                ))}
              </div>
            )}
          </section>
        </div>

        <PhotoLightbox
          photos={lightboxPhotos}
          currentIndex={lightboxIndex}
          onClose={() => setLightboxIndex(null)}
          onNavigate={setLightboxIndex}
        />
      </div>
    );
  }

  // =========================================================================
  // VUE DÉTAIL : LIEU (/souvenirs/lieux/:slug)
  // =========================================================================
  if (souvenirRoute.tab === 'venues' && souvenirRoute.entityId) {
    if (loading) {
      return (
        <div className="min-h-screen w-full bg-[#FBFBFD] dark:bg-[#050505] pt-8 pb-28 px-4 sm:px-6 lg:px-10">
          <div className="max-w-5xl mx-auto space-y-6">
            <div className="h-6 w-32 rounded bg-black/[0.06] dark:bg-white/[0.06] animate-pulse" />
            <div className="h-64 w-full rounded-xl bg-black/[0.06] dark:bg-white/[0.06] animate-pulse" />
          </div>
        </div>
      );
    }

    const venue =
      venuesBySlug.get(souvenirRoute.entityId) ||
      venues.find((v) => v.id === souvenirRoute.entityId);

    if (!venue) {
      return (
        <NotFoundView
          title={isEn ? 'Venue not found' : 'Lieu introuvable'}
          description={
            isEn
              ? 'This venue page does not exist in LUMAREEL Souvenirs.'
              : 'Cette fiche lieu n’existe pas dans les Souvenirs LUMAREEL.'
          }
        />
      );
    }

    const linkedConcerts = venue.concertIds
      .map((id) => concertsById.get(id))
      .filter((c): c is SouvenirConcertItem => Boolean(c));

    const venuePhotos = venue.photoIds
      .map((id) => photosById.get(id))
      .filter((p): p is SouvenirPhotoItem => Boolean(p));

    const locationStr = [venue.city, venue.country].filter(Boolean).join(', ');

    return (
      <div className="min-h-screen w-full bg-[#FBFBFD] text-[#111111] dark:bg-[#050505] dark:text-white pt-6 sm:pt-10 pb-28 sm:pb-20 px-4 sm:px-6 lg:px-10 font-agrandir-regular transition-colors duration-200">
        <div className="max-w-5xl mx-auto space-y-8">
          <button
            type="button"
            onClick={() => handleSelectTab('venues')}
            className="inline-flex items-center gap-2 text-xs font-agrandir-semibold text-black/60 dark:text-white/60 hover:text-black dark:hover:text-white transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" strokeWidth={1.7} />
            <span>{isEn ? 'Venues' : 'Lieux'}</span>
          </button>

          <header className="grid grid-cols-1 md:grid-cols-12 gap-6 sm:gap-8 items-start pb-8 border-b border-black/10 dark:border-white/10">
            {venue.coverUrl && (
              <div className="md:col-span-5 aspect-[4/3] overflow-hidden rounded-xl bg-black/[0.06] dark:bg-white/[0.06] border border-black/10 dark:border-white/10">
                <img
                  src={venue.coverUrl}
                  alt={venue.name}
                  className="w-full h-full object-cover"
                />
              </div>
            )}

            <div className={`${venue.coverUrl ? 'md:col-span-7' : 'md:col-span-12'} space-y-4`}>
              <div className="space-y-1.5">
                <p className="text-[11px] uppercase tracking-[0.18em] text-black/45 dark:text-white/45 font-agrandir-semibold">
                  Souvenirs · {isEn ? 'Venue' : 'Lieu'}
                </p>
                <h1 className="font-agrandir-extrabold text-3xl sm:text-4xl tracking-tight">
                  {venue.name}
                </h1>
                {(locationStr || venue.address) && (
                  <p className="text-xs text-black/55 dark:text-white/55 inline-flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5" strokeWidth={1.7} />
                    <span>{[venue.address, locationStr].filter(Boolean).join(' · ')}</span>
                  </p>
                )}
              </div>

              {venue.description && (
                <p className="text-sm text-black/70 dark:text-white/70 leading-relaxed max-w-xl">
                  {venue.description}
                </p>
              )}

              {linkedConcerts.length > 0 && (
                <div className="pt-2 space-y-2.5">
                  <h2 className="text-[11px] uppercase tracking-[0.16em] text-black/45 dark:text-white/45 font-agrandir-semibold">
                    {isEn ? 'Concerts at this venue' : 'Concerts dans ce lieu'}
                  </h2>
                  <div className="divide-y divide-black/10 dark:divide-white/10 border-t border-b border-black/10 dark:border-white/10">
                    {linkedConcerts.map((concert) => (
                      <button
                        key={concert.id}
                        type="button"
                        onClick={() => openConcert(concert.id)}
                        className="w-full py-3 flex items-center justify-between gap-3 text-left hover:opacity-75 transition-opacity cursor-pointer"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-agrandir-semibold truncate">
                            {concert.title}
                          </p>
                          <p className="text-xs text-black/50 dark:text-white/50 truncate">
                            {[concert.date, concert.artistNames.join(', ')]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        </div>
                        <ChevronRight className="w-4 h-4 text-black/35 dark:text-white/35 shrink-0" />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </header>

          {/* Galerie photo associée au lieu */}
          <section className="space-y-4">
            <h2 className="text-[11px] uppercase tracking-[0.16em] text-black/45 dark:text-white/45 font-agrandir-semibold">
              {isEn ? 'Associated photos' : 'Galerie photo'} ({venuePhotos.length})
            </h2>

            {venuePhotos.length === 0 ? (
              <p className="py-10 text-xs text-black/50 dark:text-white/50">
                {isEn
                  ? 'No photos associated with this venue yet.'
                  : 'Aucune photo associée à ce lieu pour le moment.'}
              </p>
            ) : (
              <div className="columns-2 sm:columns-3 lg:columns-4 gap-3 sm:gap-4">
                {venuePhotos.map((photo, idx) => (
                  <figure
                    key={photo.id}
                    onClick={() => openLightbox(venuePhotos, idx)}
                    className="mb-3 sm:mb-4 break-inside-avoid overflow-hidden rounded-lg bg-black/[0.06] dark:bg-white/[0.06] cursor-zoom-in group"
                  >
                    <img
                      src={photo.photoUrl}
                      alt={photo.title}
                      loading="lazy"
                      className="w-full h-auto block object-cover transition-transform duration-500 group-hover:scale-[1.02]"
                    />
                  </figure>
                ))}
              </div>
            )}
          </section>
        </div>

        <PhotoLightbox
          photos={lightboxPhotos}
          currentIndex={lightboxIndex}
          onClose={() => setLightboxIndex(null)}
          onNavigate={setLightboxIndex}
        />
      </div>
    );
  }

  // =========================================================================
  // VUE PRINCIPALE SOUVENIRS : UNIQUEMENT ARTISTES | CONCERTS | LIEUX
  // =========================================================================
  const mainTabs: Array<{ id: SouvenirMainTab; label: string }> = [
    { id: 'artists', label: isEn ? 'Artists' : 'Artistes' },
    { id: 'concerts', label: 'Concerts' },
    { id: 'venues', label: isEn ? 'Venues' : 'Lieux' },
  ];

  const activeTab = souvenirRoute.tab;

  return (
    <div className="min-h-screen w-full bg-[#FBFBFD] text-[#111111] dark:bg-[#050505] dark:text-white pt-6 sm:pt-10 pb-28 sm:pb-20 px-4 sm:px-6 lg:px-10 font-agrandir-regular transition-colors duration-200">
      <div className="max-w-6xl mx-auto space-y-8">
        {/* En-tête + Navigation principale UNIQUEMENT Artistes | Concerts | Lieux */}
        <header className="space-y-5 pb-5 border-b border-black/10 dark:border-white/10">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <h1 className="font-agrandir-extrabold text-2xl sm:text-3xl tracking-tight">
              Souvenirs
            </h1>

            <label className="relative flex items-center w-full sm:w-72">
              <Search className="pointer-events-none absolute left-3 w-4 h-4 text-black/40 dark:text-white/40" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  activeTab === 'artists'
                    ? isEn
                      ? 'Search an artist…'
                      : 'Rechercher un artiste…'
                    : activeTab === 'venues'
                      ? isEn
                        ? 'Search a venue…'
                        : 'Rechercher un lieu…'
                      : isEn
                        ? 'Search a concert…'
                        : 'Rechercher un concert…'
                }
                className="w-full h-10 rounded-md border border-black/12 dark:border-white/12 bg-white dark:bg-[#0B0B0B] pl-9 pr-8 text-xs sm:text-sm outline-none focus:border-black dark:focus:border-white transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label={isEn ? 'Clear search' : 'Effacer la recherche'}
                  className="absolute right-2.5 w-6 h-6 flex items-center justify-center text-black/45 dark:text-white/45 hover:text-black dark:hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </label>
          </div>

          <nav
            aria-label="Navigation Souvenirs"
            className="flex items-center gap-6 border-t border-black/[0.06] dark:border-white/[0.06] pt-3"
          >
            {mainTabs.map((t) => {
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => handleSelectTab(t.id)}
                  className={`relative pb-2 text-sm transition-colors cursor-pointer ${
                    active
                      ? 'font-agrandir-extrabold text-[#111111] dark:text-white'
                      : 'font-agrandir-semibold text-black/45 hover:text-black/80 dark:text-white/45 dark:hover:text-white/80'
                  }`}
                >
                  {t.label}
                  {active && (
                    <span className="absolute left-0 right-0 bottom-0 h-[2px] bg-[#111111] dark:bg-white" />
                  )}
                </button>
              );
            })}
          </nav>
        </header>

        {/* Contenu selon l'onglet actif */}
        {loading ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
            {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
              <div
                key={i}
                className="aspect-[3/4] rounded-xl bg-black/[0.06] dark:bg-white/[0.06] animate-pulse"
              />
            ))}
          </div>
        ) : activeTab === 'artists' ? (
          filteredArtists.length === 0 ? (
            <div className="py-20 text-center space-y-2 border-t border-b border-black/10 dark:border-white/10">
              <Camera className="w-6 h-6 mx-auto text-black/35 dark:text-white/35" strokeWidth={1.5} />
              <p className="text-sm font-agrandir-semibold">
                {isEn ? 'No artists available yet' : 'Aucun artiste publié pour le moment'}
              </p>
            </div>
          ) : (
            /* ARTISTES : Cartes portrait verticales 3:4 orientées photographie */
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-5">
              {filteredArtists.map((artist) => (
                <button
                  key={artist.slug}
                  type="button"
                  onClick={() => openArtist(artist.slug)}
                  className="group text-left space-y-2.5 cursor-pointer"
                >
                  <div className="aspect-[3/4] w-full overflow-hidden rounded-xl bg-black/[0.06] dark:bg-[#111111] border border-black/10 dark:border-white/10">
                    {artist.coverUrl ? (
                      <img
                        src={artist.coverUrl}
                        alt={artist.name}
                        loading="lazy"
                        className="w-full h-full object-cover object-top transition-transform duration-500 group-hover:scale-[1.03]"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-black/25 dark:text-white/25">
                        <User className="w-8 h-8" strokeWidth={1.4} />
                      </div>
                    )}
                  </div>
                  <div className="px-0.5 space-y-0.5">
                    <h2 className="font-agrandir-extrabold text-sm sm:text-base tracking-tight truncate">
                      {artist.name}
                    </h2>
                    <p className="text-[11px] text-black/50 dark:text-white/50 tabular-nums">
                      {artist.concertIds.length}{' '}
                      {artist.concertIds.length > 1 ? 'concerts' : 'concert'} ·{' '}
                      {artist.photoIds.length}{' '}
                      {artist.photoIds.length > 1 ? 'photos' : 'photo'}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )
        ) : activeTab === 'concerts' ? (
          filteredConcerts.length === 0 ? (
            <div className="py-20 text-center space-y-2 border-t border-b border-black/10 dark:border-white/10">
              <Camera className="w-6 h-6 mx-auto text-black/35 dark:text-white/35" strokeWidth={1.5} />
              <p className="text-sm font-agrandir-semibold">
                {isEn ? 'No concerts available yet' : 'Aucun concert publié pour le moment'}
              </p>
            </div>
          ) : (
            /* CONCERTS : Visuels photographiques adaptables (4:5, non forcés en 16:9) */
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
              {filteredConcerts.map((concert) => (
                <button
                  key={concert.id}
                  type="button"
                  onClick={() => openConcert(concert.id)}
                  className="group text-left space-y-2.5 cursor-pointer"
                >
                  <div className="aspect-[4/5] w-full overflow-hidden rounded-xl bg-black/[0.06] dark:bg-[#111111] border border-black/10 dark:border-white/10">
                    {concert.coverUrl ? (
                      <img
                        src={concert.coverUrl}
                        alt={concert.title}
                        loading="lazy"
                        className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-black/25 dark:text-white/25">
                        <Camera className="w-8 h-8" strokeWidth={1.4} />
                      </div>
                    )}
                  </div>
                  <div className="px-0.5 space-y-0.5">
                    <h2 className="font-agrandir-extrabold text-base tracking-tight leading-snug line-clamp-2">
                      {concert.title}
                    </h2>
                    <p className="text-xs text-black/55 dark:text-white/55 truncate">
                      {[concert.date, concert.venueName].filter(Boolean).join(' · ')}
                    </p>
                    <p className="text-[11px] text-black/45 dark:text-white/45 tabular-nums">
                      {concert.photoIds.length}{' '}
                      {concert.photoIds.length > 1 ? 'photos' : 'photo'}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )
        ) : filteredVenues.length === 0 ? (
          <div className="py-20 text-center space-y-2 border-t border-b border-black/10 dark:border-white/10">
            <MapPin className="w-6 h-6 mx-auto text-black/35 dark:text-white/35" strokeWidth={1.5} />
            <p className="text-sm font-agrandir-semibold">
              {isEn ? 'No venues available yet' : 'Aucun lieu publié pour le moment'}
            </p>
          </div>
        ) : (
          /* LIEUX : Image de couverture, nom du lieu, localisation, nombre de concerts */
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
            {filteredVenues.map((venue) => {
              const loc = [venue.city, venue.country].filter(Boolean).join(', ');
              return (
                <button
                  key={venue.slug}
                  type="button"
                  onClick={() => openVenue(venue.slug)}
                  className="group text-left space-y-2.5 cursor-pointer"
                >
                  <div className="aspect-[4/3] w-full overflow-hidden rounded-xl bg-black/[0.06] dark:bg-[#111111] border border-black/10 dark:border-white/10">
                    {venue.coverUrl ? (
                      <img
                        src={venue.coverUrl}
                        alt={venue.name}
                        loading="lazy"
                        className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-black/25 dark:text-white/25">
                        <MapPin className="w-8 h-8" strokeWidth={1.4} />
                      </div>
                    )}
                  </div>
                  <div className="px-0.5 space-y-0.5">
                    <h2 className="font-agrandir-extrabold text-base tracking-tight truncate">
                      {venue.name}
                    </h2>
                    {loc && (
                      <p className="text-xs text-black/55 dark:text-white/55 truncate">{loc}</p>
                    )}
                    <p className="text-[11px] text-black/45 dark:text-white/45 tabular-nums">
                      {venue.concertIds.length}{' '}
                      {venue.concertIds.length > 1 ? 'concerts' : 'concert'}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <PhotoLightbox
        photos={lightboxPhotos}
        currentIndex={lightboxIndex}
        onClose={() => setLightboxIndex(null)}
        onNavigate={setLightboxIndex}
      />
    </div>
  );
};

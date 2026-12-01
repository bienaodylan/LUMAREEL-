import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ChevronRight, Film, Images } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { convertToYouTubeEmbed } from '../utils/mediaUtils';
import { LightboxPhoto, PhotoLightbox } from './ui/PhotoLightbox';
import { NotFoundView } from './NotFoundView';
import imgSoundcheck from '../assets/images/backstage_soundcheck_1795735706175.jpg';
import imgStudioSession from '../assets/images/backstage_studio_session_1795735706831.jpg';
import imgStageBeams from '../assets/images/backstage_stage_beams_1795857146120.jpg';
import imgDressing from '../assets/images/backstage_artist_dressing_1795857144421.jpg';
import imgStudioBooth from '../assets/images/backstage_studio_booth_1795857146499.jpg';
import imgPitch from '../assets/images/backstage_ballon_pitch_1795857143980.jpg';
import imgCrowd from '../assets/images/concert_memories_crowd_1795735706315.jpg';
import imgVipStage from '../assets/images/vip_lounge_empty_stage_1795099845090.jpg';

interface BackstageGalleryPhoto {
  id: string;
  videoId: string;
  photoUrl: string;
  storagePath: string | null;
  caption: string;
  sortOrder: number;
  isCover: boolean;
}

interface BackstageVideoItem {
  id: string;
  title: string;
  description: string;
  artistName: string;
  duration: string;
  videoUrl: string;
  externalUrl: string;
  thumbnailUrl: string;
  visibility: string;
  sortOrder: number;
  publishedAt: string;
  createdAt: string;
  gallery: BackstageGalleryPhoto[];
}

const isDirectVideoUrl = (url: string): boolean => {
  if (!url) return false;
  return (
    /\.(mp4|webm|mov|m4v|ogg)(\?|$)/i.test(url) ||
    url.includes('/storage/v1/object/') ||
    url.startsWith('/')
  );
};

const isEmbeddableVideoUrl = (url: string): boolean => {
  if (!url) return false;
  return /youtube\.com|youtu\.be|vimeo\.com/i.test(url);
};

const toEmbedUrl = (url: string): string => {
  if (!url) return '';
  if (/vimeo\.com/i.test(url)) {
    const match = url.match(/vimeo\.com\/(?:video\/)?(\d+)/i);
    if (match?.[1]) return `https://player.vimeo.com/video/${match[1]}`;
  }
  return convertToYouTubeEmbed(url) || url;
};

const formatDate = (iso?: string, isEn?: boolean): string => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(isEn ? 'en-US' : 'fr-FR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
};

const FICTIONAL_BACKSTAGE_VIDEOS: BackstageVideoItem[] = [
  {
    id: 'demo-bs-1',
    title: 'Balances & répétitions — Nuit LUMAREEL Abidjan',
    description:
      'Immersion en coulisses quelques heures avant l’ouverture des portes au Palais de la Culture : réglages sonores, lumières et arrivée de l’équipe artistique.',
    artistName: 'Didi B · Équipe LUMAREEL',
    duration: '04:18',
    videoUrl: '',
    externalUrl: 'https://www.youtube.com/watch?v=jfKfPfyJRdk',
    thumbnailUrl: imgSoundcheck,
    visibility: 'members',
    sortOrder: 1,
    publishedAt: '2026-11-24T19:00:00Z',
    createdAt: '2026-11-24T19:00:00Z',
    gallery: [
      { id: 'bs1-g1', videoId: 'demo-bs-1', photoUrl: imgSoundcheck, storagePath: null, caption: 'Balances sur scène', sortOrder: 0, isCover: true },
      { id: 'bs1-g2', videoId: 'demo-bs-1', photoUrl: imgStageBeams, storagePath: null, caption: 'Tests faisceaux lumineux', sortOrder: 1, isCover: false },
      { id: 'bs1-g3', videoId: 'demo-bs-1', photoUrl: imgDressing, storagePath: null, caption: 'Préparation en loge', sortOrder: 2, isCover: false },
      { id: 'bs1-g4', videoId: 'demo-bs-1', photoUrl: imgVipStage, storagePath: null, caption: 'Salle avant ouverture', sortOrder: 3, isCover: false },
      { id: 'bs1-g5', videoId: 'demo-bs-1', photoUrl: imgCrowd, storagePath: null, caption: 'Entrée du public', sortOrder: 4, isCover: false },
    ],
  },
  {
    id: 'demo-bs-2',
    title: 'Dans le studio — Création de la session acoustique',
    description:
      'Captation privée de l’enregistrement des arrangements live préparés spécialement pour les membres du Club LUMAREEL.',
    artistName: 'Josey & Orchestre Live',
    duration: '06:05',
    videoUrl: '',
    externalUrl: 'https://www.youtube.com/watch?v=5qap5aO4i9A',
    thumbnailUrl: imgStudioSession,
    visibility: 'members',
    sortOrder: 2,
    publishedAt: '2026-11-16T17:30:00Z',
    createdAt: '2026-11-16T17:30:00Z',
    gallery: [
      { id: 'bs2-g1', videoId: 'demo-bs-2', photoUrl: imgStudioSession, storagePath: null, caption: 'Enregistrement cabine', sortOrder: 0, isCover: true },
      { id: 'bs2-g2', videoId: 'demo-bs-2', photoUrl: imgStudioBooth, storagePath: null, caption: 'Prise voix', sortOrder: 1, isCover: false },
      { id: 'bs2-g3', videoId: 'demo-bs-2', photoUrl: imgDressing, storagePath: null, caption: 'Pause entre deux prises', sortOrder: 2, isCover: false },
      { id: 'bs2-g4', videoId: 'demo-bs-2', photoUrl: imgSoundcheck, storagePath: null, caption: 'Console de mixage', sortOrder: 3, isCover: false },
    ],
  },
  {
    id: 'demo-bs-3',
    title: 'Scénographie & lumières — Édition Rooftop Plateau',
    description:
      'Comment nos équipes techniques transforment un toit-terrasse d’Abidjan en scène panoramique au coucher du soleil.',
    artistName: 'Direction Artistique LUMAREEL',
    duration: '03:42',
    videoUrl: '',
    externalUrl: 'https://www.youtube.com/watch?v=DWcJFNfaw9c',
    thumbnailUrl: imgStageBeams,
    visibility: 'members',
    sortOrder: 3,
    publishedAt: '2026-11-08T18:15:00Z',
    createdAt: '2026-11-08T18:15:00Z',
    gallery: [
      { id: 'bs3-g1', videoId: 'demo-bs-3', photoUrl: imgStageBeams, storagePath: null, caption: 'Installation scène', sortOrder: 0, isCover: true },
      { id: 'bs3-g2', videoId: 'demo-bs-3', photoUrl: imgPitch, storagePath: null, caption: 'Repérage extérieur', sortOrder: 1, isCover: false },
      { id: 'bs3-g3', videoId: 'demo-bs-3', photoUrl: imgVipStage, storagePath: null, caption: 'Espace membres', sortOrder: 2, isCover: false },
      { id: 'bs3-g4', videoId: 'demo-bs-3', photoUrl: imgCrowd, storagePath: null, caption: 'Ambiance nocturne', sortOrder: 3, isCover: false },
    ],
  },
];

export const BackstageView: React.FC<{ embedded?: boolean }> = () => {
  const {
    currentUser,
    backstageRoute,
    setBackstageRoute,
    markSectionSeen,
    language,
    goBack,
  } = useApp();

  const isEn = language === 'en';
  const [videos, setVideos] = useState<BackstageVideoItem[]>([]);
  const [singleVideo, setSingleVideo] = useState<BackstageVideoItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingSingle, setLoadingSingle] = useState(false);

  // Fullscreen photo lightbox state
  const [lightboxPhotos, setLightboxPhotos] = useState<LightboxPhoto[]>([]);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const loadVideos = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/backstage/videos');
      const data = await res.json();
      if (res.ok && data?.success && Array.isArray(data.videos) && data.videos.length > 0) {
        setVideos(data.videos);
      } else {
        setVideos(FICTIONAL_BACKSTAGE_VIDEOS);
      }
    } catch {
      setVideos(FICTIONAL_BACKSTAGE_VIDEOS);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadVideos();
  }, [loadVideos]);

  // Mark Backstage as visited to clear novelty badge
  useEffect(() => {
    if (!currentUser) return;
    void markSectionSeen('backstage');
  }, [currentUser, markSectionSeen]);

  // Live sync when admin publishes/updates backstage content
  useEffect(() => {
    const onSync = () => void loadVideos();
    window.addEventListener('lumareel-store-sync', onSync);
    let bc: BroadcastChannel | null = null;
    try {
      if ('BroadcastChannel' in window) {
        bc = new BroadcastChannel('lumareel_live_sync');
        bc.onmessage = () => void loadVideos();
      }
    } catch {
      // ignore BroadcastChannel failures
    }
    return () => {
      window.removeEventListener('lumareel-store-sync', onSync);
      if (bc) bc.close();
    };
  }, [loadVideos]);

  // Direct deep-link fallback if a specific videoId isn't in the list yet
  useEffect(() => {
    const targetId = backstageRoute.videoId;
    if (!targetId || backstageRoute.mode === 'list') {
      setSingleVideo(null);
      return;
    }
    const existing = videos.find((v) => v.id === targetId);
    if (existing) {
      setSingleVideo(existing);
      return;
    }
    if (loading) return;

    let cancelled = false;
    setLoadingSingle(true);
    fetch(`/api/backstage/videos/${encodeURIComponent(targetId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled) {
          setSingleVideo(data?.success && data.video ? data.video : null);
        }
      })
      .catch(() => {
        if (!cancelled) setSingleVideo(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingSingle(false);
      });

    return () => {
      cancelled = true;
    };
  }, [backstageRoute.videoId, backstageRoute.mode, videos, loading]);

  const activeVideo = useMemo(() => {
    if (!backstageRoute.videoId) return null;
    return videos.find((v) => v.id === backstageRoute.videoId) || singleVideo;
  }, [backstageRoute.videoId, videos, singleVideo]);

  const openPhotoLightbox = (video: BackstageVideoItem, index: number) => {
    const items: LightboxPhoto[] = video.gallery.map((photo, idx) => ({
      id: photo.id,
      url: photo.photoUrl,
      title: photo.caption || video.title,
      subtitle: `${video.title} · ${idx + 1}/${video.gallery.length}`,
      downloadable: true,
    }));
    setLightboxPhotos(items);
    setLightboxIndex(index);
  };

  // =========================================================================
  // MODE 1 : LECTEUR VIDÉO DÉDIÉ (/backstage/:id)
  // =========================================================================
  if (backstageRoute.mode === 'player' && backstageRoute.videoId) {
    if (loading || loadingSingle) {
      return (
        <div className="min-h-screen w-full bg-[#FBFBFD] text-[#111111] dark:bg-[#050505] dark:text-white pt-8 pb-28 px-4 sm:px-6 lg:px-10 font-agrandir-regular">
          <div className="max-w-4xl mx-auto space-y-5">
            <div className="h-5 w-28 rounded bg-black/[0.06] dark:bg-white/[0.06] animate-pulse" />
            <div className="aspect-video w-full rounded-xl bg-black/[0.06] dark:bg-white/[0.06] animate-pulse" />
          </div>
        </div>
      );
    }

    if (!activeVideo) {
      return (
        <NotFoundView
          title={isEn ? 'Video not found' : 'Vidéo introuvable'}
          description={
            isEn
              ? 'This Backstage video does not exist or is no longer published.'
              : 'Cette vidéo Backstage n’existe pas ou n’est plus publiée.'
          }
        />
      );
    }

    const playSrc = activeVideo.videoUrl || activeVideo.externalUrl;
    const isDirect = isDirectVideoUrl(playSrc) && !isEmbeddableVideoUrl(playSrc);

    return (
      <div className="min-h-screen w-full bg-[#FBFBFD] text-[#111111] dark:bg-[#050505] dark:text-white pt-6 sm:pt-10 pb-28 sm:pb-20 px-4 sm:px-6 lg:px-10 font-agrandir-regular transition-colors duration-200">
        <div className="max-w-4xl mx-auto space-y-6">
          <div className="flex items-center justify-between gap-4">
            <button
              type="button"
              onClick={() => setBackstageRoute({ videoId: null, mode: 'list' })}
              className="inline-flex items-center gap-2 text-xs font-agrandir-semibold text-black/60 dark:text-white/60 hover:text-black dark:hover:text-white transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" strokeWidth={1.7} />
              <span>Backstage</span>
            </button>

            {activeVideo.gallery.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  setBackstageRoute({ videoId: activeVideo.id, mode: 'gallery' })
                }
                className="inline-flex items-center gap-1.5 text-xs font-agrandir-semibold text-black/70 dark:text-white/75 hover:text-black dark:hover:text-white transition-colors cursor-pointer"
              >
                <Images className="w-3.5 h-3.5" strokeWidth={1.7} />
                <span>
                  {isEn ? 'Photo gallery' : 'Galerie photo'} ({activeVideo.gallery.length})
                </span>
              </button>
            )}
          </div>

          <header className="space-y-1.5">
            <h1 className="font-agrandir-extrabold text-xl sm:text-3xl tracking-tight leading-tight">
              {activeVideo.title}
            </h1>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-black/50 dark:text-white/50">
              {activeVideo.artistName && <span>{activeVideo.artistName}</span>}
              {activeVideo.duration && (
                <>
                  {activeVideo.artistName && <span>·</span>}
                  <span className="tabular-nums">{activeVideo.duration}</span>
                </>
              )}
              {activeVideo.publishedAt && (
                <>
                  {(activeVideo.artistName || activeVideo.duration) && <span>·</span>}
                  <span>{formatDate(activeVideo.publishedAt, isEn)}</span>
                </>
              )}
            </div>
          </header>

          {/* Lecteur vidéo 16:9 */}
          <div className="aspect-video w-full overflow-hidden rounded-xl bg-black border border-black/10 dark:border-white/10">
            {playSrc ? (
              isDirect ? (
                <video
                  src={playSrc}
                  poster={activeVideo.thumbnailUrl || undefined}
                  controls
                  autoPlay
                  playsInline
                  className="w-full h-full object-contain bg-black"
                />
              ) : (
                <iframe
                  src={toEmbedUrl(playSrc)}
                  title={activeVideo.title}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
                  allowFullScreen
                  className="w-full h-full border-0"
                />
              )
            ) : (
              <div className="w-full h-full flex items-center justify-center text-xs text-white/50">
                {isEn ? 'Video source unavailable.' : 'Source vidéo indisponible.'}
              </div>
            )}
          </div>

          {activeVideo.description && (
            <p className="text-sm text-black/70 dark:text-white/70 leading-relaxed max-w-2xl">
              {activeVideo.description}
            </p>
          )}

          {/* Galerie photo associée sous le lecteur */}
          {activeVideo.gallery.length > 0 && (
            <section className="pt-4 border-t border-black/10 dark:border-white/10 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-[11px] uppercase tracking-[0.16em] font-agrandir-semibold text-black/45 dark:text-white/45">
                  {isEn ? 'Associated photos' : 'Photos associées'}
                </h2>
                <button
                  type="button"
                  onClick={() =>
                    setBackstageRoute({ videoId: activeVideo.id, mode: 'gallery' })
                  }
                  className="inline-flex items-center gap-1 text-xs font-agrandir-semibold text-black/70 dark:text-white/75 hover:text-black dark:hover:text-white transition-colors cursor-pointer"
                >
                  <span>{isEn ? 'View more' : 'Voir plus'}</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                {activeVideo.gallery.slice(0, 10).map((photo, idx) => (
                  <button
                    key={photo.id}
                    type="button"
                    onClick={() => openPhotoLightbox(activeVideo, idx)}
                    className="shrink-0 w-20 h-20 sm:w-24 sm:h-24 aspect-square rounded-md overflow-hidden bg-black/[0.06] dark:bg-white/[0.06] border border-black/10 dark:border-white/10 hover:opacity-85 transition-opacity cursor-pointer"
                  >
                    <img
                      src={photo.photoUrl}
                      alt={photo.caption || activeVideo.title}
                      loading="lazy"
                      className="w-full h-full object-cover"
                    />
                  </button>
                ))}
              </div>
            </section>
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
  }

  // =========================================================================
  // MODE 2 : GALERIE PHOTO DÉDIÉE BACKSTAGE (/backstage/:id/galerie)
  // (NE REDIRIGE JAMAIS VERS SOUVENIRS)
  // =========================================================================
  if (backstageRoute.mode === 'gallery' && backstageRoute.videoId) {
    if (loading || loadingSingle) {
      return (
        <div className="min-h-screen w-full bg-[#FBFBFD] text-[#111111] dark:bg-[#050505] dark:text-white pt-8 pb-28 px-4 sm:px-6 lg:px-10 font-agrandir-regular">
          <div className="max-w-5xl mx-auto grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div
                key={i}
                className="aspect-square rounded-lg bg-black/[0.06] dark:bg-white/[0.06] animate-pulse"
              />
            ))}
          </div>
        </div>
      );
    }

    if (!activeVideo) {
      return (
        <NotFoundView
          title={isEn ? 'Gallery not found' : 'Galerie introuvable'}
          description={
            isEn
              ? 'This Backstage photo gallery does not exist or is no longer available.'
              : 'Cette galerie Backstage n’existe pas ou n’est plus disponible.'
          }
        />
      );
    }

    return (
      <div className="min-h-screen w-full bg-[#FBFBFD] text-[#111111] dark:bg-[#050505] dark:text-white pt-6 sm:pt-10 pb-28 sm:pb-20 px-4 sm:px-6 lg:px-10 font-agrandir-regular transition-colors duration-200">
        <div className="max-w-5xl mx-auto space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setBackstageRoute({ videoId: null, mode: 'list' })}
              className="inline-flex items-center gap-2 text-xs font-agrandir-semibold text-black/60 dark:text-white/60 hover:text-black dark:hover:text-white transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" strokeWidth={1.7} />
              <span>Backstage</span>
            </button>

            <button
              type="button"
              onClick={() => setBackstageRoute({ videoId: activeVideo.id, mode: 'player' })}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-black/15 dark:border-white/15 hover:border-black dark:hover:border-white text-xs font-agrandir-semibold transition-colors cursor-pointer"
            >
              <Film className="w-3.5 h-3.5" strokeWidth={1.7} />
              <span>{isEn ? 'Watch video' : 'Voir la vidéo'}</span>
            </button>
          </div>

          <header className="pb-5 border-b border-black/10 dark:border-white/10 space-y-1">
            <p className="text-[11px] uppercase tracking-[0.18em] text-black/45 dark:text-white/45 font-agrandir-semibold">
              Backstage · {isEn ? 'Gallery' : 'Galerie photo'}
            </p>
            <h1 className="font-agrandir-extrabold text-2xl sm:text-3xl tracking-tight">
              {activeVideo.title}
            </h1>
            <p className="text-xs text-black/50 dark:text-white/50 tabular-nums">
              {activeVideo.gallery.length}{' '}
              {activeVideo.gallery.length > 1 ? 'photos' : 'photo'}
              {activeVideo.publishedAt ? ` · ${formatDate(activeVideo.publishedAt, isEn)}` : ''}
            </p>
          </header>

          {activeVideo.gallery.length === 0 ? (
            <div className="py-16 text-center space-y-2 border-t border-b border-black/10 dark:border-white/10">
              <p className="text-sm font-agrandir-semibold">
                {isEn
                  ? 'No photos associated with this video yet.'
                  : 'Aucune photo associée à cette vidéo pour le moment.'}
              </p>
            </div>
          ) : (
            <div className="columns-2 sm:columns-3 lg:columns-4 gap-3 sm:gap-4">
              {activeVideo.gallery.map((photo, idx) => (
                <figure
                  key={photo.id}
                  onClick={() => openPhotoLightbox(activeVideo, idx)}
                  className="mb-3 sm:mb-4 break-inside-avoid overflow-hidden rounded-lg bg-black/[0.06] dark:bg-white/[0.06] cursor-zoom-in group"
                >
                  <img
                    src={photo.photoUrl}
                    alt={photo.caption || `${activeVideo.title} #${idx + 1}`}
                    loading="lazy"
                    className="w-full h-auto block object-cover transition-transform duration-500 group-hover:scale-[1.02]"
                  />
                  {photo.caption && (
                    <figcaption className="px-2.5 py-2 text-[11px] text-black/60 dark:text-white/60 bg-white dark:bg-[#0B0B0B] border-t border-black/5 dark:border-white/5">
                      {photo.caption}
                    </figcaption>
                  )}
                </figure>
              ))}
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
  }

  // =========================================================================
  // MODE 3 : LISTE VERTICALE BACKSTAGE (/backstage) — EXCLUSIVEMENT VIDÉOS
  // =========================================================================
  return (
    <div className="min-h-screen w-full bg-[#FBFBFD] text-[#111111] dark:bg-[#050505] dark:text-white pt-6 sm:pt-10 pb-28 sm:pb-20 px-4 sm:px-6 lg:px-10 font-agrandir-regular transition-colors duration-200">
      <div className="max-w-4xl mx-auto space-y-10">
        {/* En-tête sobre sans onglets ni slogan ni hero */}
        <header className="flex items-center justify-between gap-3 pb-4 border-b border-black/10 dark:border-white/10">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={goBack}
              aria-label={isEn ? 'Back' : 'Retour'}
              className="md:hidden shrink-0 w-9 h-9 -ml-1.5 flex items-center justify-center rounded-full text-black/75 hover:text-black dark:text-white/80 dark:hover:text-white transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h1 className="font-agrandir-extrabold text-2xl sm:text-3xl tracking-tight">
              Backstage
            </h1>
          </div>
          {!loading && videos.length > 0 && (
            <span className="text-xs text-black/45 dark:text-white/45 tabular-nums">
              {videos.length} {videos.length > 1 ? (isEn ? 'videos' : 'vidéos') : isEn ? 'video' : 'vidéo'}
            </span>
          )}
        </header>

        {loading ? (
          <div className="space-y-10">
            {[0, 1].map((i) => (
              <div key={i} className="space-y-3">
                <div className="h-5 w-52 rounded bg-black/[0.06] dark:bg-white/[0.06] animate-pulse" />
                <div className="aspect-video w-full rounded-xl bg-black/[0.06] dark:bg-white/[0.06] animate-pulse" />
                <div className="flex gap-2">
                  {[0, 1, 2, 3].map((j) => (
                    <div
                      key={j}
                      className="w-16 h-16 sm:w-20 sm:h-20 rounded-md bg-black/[0.05] dark:bg-white/[0.05] animate-pulse"
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : videos.length === 0 ? (
          <div className="py-20 text-center space-y-2.5 border-t border-b border-black/10 dark:border-white/10">
            <Film className="w-6 h-6 mx-auto text-black/35 dark:text-white/35" strokeWidth={1.5} />
            <p className="text-sm font-agrandir-semibold">
              {isEn ? 'No Backstage videos published yet' : 'Aucune vidéo Backstage publiée pour le moment'}
            </p>
            <p className="text-xs text-black/50 dark:text-white/50 max-w-sm mx-auto">
              {isEn
                ? 'Published Backstage videos will appear here automatically.'
                : 'Les vidéos publiées par LUMAREEL CO. apparaîtront automatiquement ici.'}
            </p>
          </div>
        ) : (
          <div className="space-y-12">
            {videos.map((video) => (
              <article key={video.id} className="space-y-3">
                {/* 1. Titre au-dessus de la miniature */}
                <div className="flex items-baseline justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setBackstageRoute({ videoId: video.id, mode: 'player' })}
                    className="text-left group cursor-pointer min-w-0"
                  >
                    <h2 className="font-agrandir-extrabold text-lg sm:text-xl tracking-tight text-[#111111] dark:text-white group-hover:opacity-75 transition-opacity truncate">
                      {video.title}
                    </h2>
                  </button>
                  <div className="flex items-center gap-2 text-[11px] text-black/45 dark:text-white/45 shrink-0 tabular-nums">
                    {video.duration && <span>{video.duration}</span>}
                    {video.publishedAt && (
                      <span>{formatDate(video.publishedAt, isEn)}</span>
                    )}
                  </div>
                </div>

                {/* 2. Miniature vidéo 16:9 cliquable — AUCUN bouton Play décoratif */}
                <button
                  type="button"
                  onClick={() => setBackstageRoute({ videoId: video.id, mode: 'player' })}
                  aria-label={video.title}
                  className="group block w-full aspect-video overflow-hidden rounded-xl bg-black/[0.06] dark:bg-[#0D0D0F] border border-black/10 dark:border-white/10 cursor-pointer"
                >
                  {video.thumbnailUrl ? (
                    <img
                      src={video.thumbnailUrl}
                      alt={video.title}
                      loading="lazy"
                      className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.015]"
                    />
                  ) : video.videoUrl && isDirectVideoUrl(video.videoUrl) ? (
                    <video
                      src={video.videoUrl}
                      preload="metadata"
                      muted
                      playsInline
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-black/30 dark:text-white/30">
                      <Film className="w-8 h-8" strokeWidth={1.4} />
                    </div>
                  )}
                </button>

                {/* 3. Rangée horizontale de petites photos carrées associées + lien "Voir plus" */}
                {video.gallery.length > 0 && (
                  <div className="flex items-center gap-2.5 pt-0.5">
                    <div className="flex-1 flex items-center gap-2 overflow-x-auto no-scrollbar">
                      {video.gallery.slice(0, 8).map((photo, idx) => (
                        <button
                          key={photo.id}
                          type="button"
                          onClick={() => openPhotoLightbox(video, idx)}
                          aria-label={photo.caption || `${video.title} — photo ${idx + 1}`}
                          className="shrink-0 w-16 h-16 sm:w-20 sm:h-20 aspect-square rounded-md overflow-hidden bg-black/[0.06] dark:bg-white/[0.06] border border-black/10 dark:border-white/10 hover:opacity-80 transition-opacity cursor-pointer"
                        >
                          <img
                            src={photo.photoUrl}
                            alt={photo.caption || `${video.title} #${idx + 1}`}
                            loading="lazy"
                            className="w-full h-full object-cover"
                          />
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => setBackstageRoute({ videoId: video.id, mode: 'gallery' })}
                      className="shrink-0 inline-flex items-center gap-1 px-2.5 py-2 text-xs font-agrandir-semibold text-black/70 dark:text-white/75 hover:text-black dark:hover:text-white transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <span>{isEn ? 'View more' : 'Voir plus'}</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </article>
            ))}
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

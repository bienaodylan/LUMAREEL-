import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import { User, ConcertEvent, Order, Ticket, ArchiveProduction, PlatformSettings, NewsArticle, ActiveFlashCheckoutOffer } from '../types';
import { INITIAL_EVENTS, INITIAL_ORDERS, INITIAL_ARCHIVES, INITIAL_NEWS } from '../data/initialData';
import type { DiscoverDetailPayload } from '../utils/discoverCatalog';
import { convertToYouTubeEmbed } from '../utils/mediaUtils';
import { supabase, isSupabaseConfigured, configureSupabase, testSupabaseConnection } from '../lib/supabaseClient';
import {
  apiFetchJson,
  captureReferralCodeFromUrl,
  clearStoredPendingReferralCode,
  emitStoreSync,
  getAuthHeaders,
  getLocalAuthToken,
  getStoredPendingReferralCode,
  setAdminApiKey,
  setLocalAuthToken,
} from '../lib/apiClient';
import { SupportedLanguage, getTranslation } from '../i18n/translations';
import { generateReferralCode } from '../utils/communityStorage';
import { clearStoredMemberCard } from '../utils/memberCardStorage';
import { isSuperAdminEmail, normalizeAccountRole } from '../utils/adminAccess';

export type AppTheme = 'light' | 'dark';

export type PageView =
  | 'splash'
  | 'home'
  | 'discover'
  | 'explore'
  | 'discover_detail'
  | 'privileged_access'
  | 'lumareel_tv'
  | 'event_detail'
  | 'client_space'
  | 'profile'
  | 'organizers'
  | 'gate_scanner'
  | 'access_app'
  | 'admin'
  | 'card'
  | 'member_card'
  | 'card_verify'
  | 'rewards'
  | 'backstage'
  | 'media_detail'
  | 'flash_drops'
  | 'memories'
  | 'suggestions'
  | 'contact'
  | 'about'
  | 'partners'
  | 'archive'
  | 'archives'
  | 'news'
  | 'not_found';

export type RewardsSubSection =
  | 'hub'
  | 'points'
  | 'rewards'
  | 'challenges'
  | 'referral'
  | 'surprises'
  | 'flash_sales';

export interface BackstageRouteState {
  videoId: string | null;
  mode: 'list' | 'player' | 'gallery';
}

export interface SouvenirRouteState {
  tab: 'artists' | 'concerts' | 'venues';
  entityId: string | null;
}

export interface NoveltyBadges {
  challenges: number;
  surprises: number;
  flash_sales: number;
  backstage: number;
  souvenirs: number;
  unreadNotifications: number;
}

export type NoveltySectionKey = 'challenges' | 'surprises' | 'flash_sales' | 'backstage' | 'souvenirs';

interface AppContextType {
  currentPage: PageView;
  previousPage: PageView;
  canGoBack: boolean;
  setCurrentPage: (page: PageView) => void;
  adminInitialSection: string | null;
  openAdminSection: (section?: string) => void;
  goBack: () => void;
  hasEnteredPlatform: boolean;
  enterPlatform: () => void;
  currentUser: User | null;
  setCurrentUser: (user: User | null) => void;
  selectedEventSlug: string | null;
  setSelectedEventSlug: (slug: string | null) => void;
  selectedArchiveId: string | null;
  setSelectedArchiveId: (id: string | null) => void;
  selectedMediaId: string | null;
  setSelectedMediaId: (id: string | null) => void;
  selectedMemoryAlbumId: string | null;
  setSelectedMemoryAlbumId: (id: string | null) => void;
  selectedDiscoverItem: DiscoverDetailPayload | null;
  setSelectedDiscoverItem: (item: DiscoverDetailPayload | null) => void;
  rewardsSubSection: RewardsSubSection;
  setRewardsSubSection: (section: RewardsSubSection) => void;
  backstageRoute: BackstageRouteState;
  setBackstageRoute: (next: BackstageRouteState) => void;
  souvenirRoute: SouvenirRouteState;
  setSouvenirRoute: (next: SouvenirRouteState) => void;
  noveltyBadges: NoveltyBadges;
  refreshNoveltyBadges: () => Promise<void>;
  markSectionSeen: (sectionKey: NoveltySectionKey) => Promise<void>;
  navigateToNotification: (item: {
    id?: string;
    type?: string;
    linkPage?: string;
    linkParams?: Record<string, string>;
  }) => void;
  news: NewsArticle[];
  events: ConcertEvent[];
  featuredEvent: ConcertEvent | null;
  saveEvent: (event: ConcertEvent) => Promise<void>;
  deleteEvent: (eventId: string) => Promise<void>;
  archives: ArchiveProduction[];
  saveArchive: (archive: Partial<ArchiveProduction> & { title: string; coverImage: string }) => Promise<void>;
  deleteArchive: (id: string) => Promise<void>;
  refreshArchives: (force?: boolean) => Promise<void>;
  refreshEvents: (force?: boolean) => Promise<void>;
  customerOrders: Order[];
  refreshCustomerOrders: () => Promise<void>;
  addLocalOrder: (order: Order) => Promise<void>;
  isAuthModalOpen: boolean;
  setIsAuthModalOpen: (open: boolean) => void;
  checkoutEvent: ConcertEvent | null;
  setCheckoutEvent: (event: ConcertEvent | null) => void;
  checkoutFlashOffer: ActiveFlashCheckoutOffer | null;
  setCheckoutFlashOffer: (offer: ActiveFlashCheckoutOffer | null) => void;
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  toast: { message: string; type: 'info' | 'success' | 'error' } | null;
  showToast: (message: string, type?: 'info' | 'success' | 'error') => void;
  platformSettings: PlatformSettings;
  updatePlatformSettings: (settings: Partial<PlatformSettings>) => Promise<void>;
  
  // Internationalisation & Apparence
  language: SupportedLanguage;
  setLanguage: (lang: SupportedLanguage) => void;
  t: (key: string, fallback?: string) => string;
  theme: AppTheme;
  setTheme: (theme: AppTheme) => void;
  toggleTheme: () => void;

  // Favoris événements
  favoriteEventIds: string[];
  toggleFavoriteEvent: (eventId: string) => void;
  isFavoriteEvent: (eventId: string) => boolean;

  // États de scalabilité et base de données Cloud
  isLoadingEvents: boolean;
  isLoadingOrders: boolean;
  isCloudDbActive: boolean;
  cloudSyncError: string | null;
  connectSupabaseDirectly: (url: string, key: string) => Promise<{ success: boolean; message: string; latencyMs?: number }>;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

// Paramètres par défaut de la plateforme
const DEFAULT_PLATFORM_SETTINGS: PlatformSettings = {
  platformName: 'LUMAREEL',
  tagline: 'CO.',
  logoMonogram: 'LR',
  logoUrl: '/assets/logo-lumareel.png',
  currency: 'FCFA',
  infoline: '+225 01 53 508 210',
  gateToken: 'VIGILE_AUTH_LMR_2026',
  githubRepoUrl: 'https://github.com/bienaodylan/LUMAREEL-',
  socialLinks: {
    tiktok: 'https://www.tiktok.com/@lumareelco',
    instagram: 'https://www.instagram.com/lumareelco/',
    snapchat: 'https://www.snapchat.com/add/lumareelco',
    youtube: '',
    facebook: 'https://www.facebook.com/share/19oZK7vQvR/?mibextid=wwXIfr',
  },
};

// ============================================================================
// CONVERTISSEURS / MAPPERS SQL (snake_case) <-> FRONTEND (camelCase)
// ============================================================================

function mapDbRowToEvent(row: any): ConcertEvent {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    subtitle: row.subtitle || '',
    artist: row.artist,
    date: row.date,
    time: row.time,
    doorsOpen: row.doors_open || row.doorsOpen || '19:30',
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
    organizerId: row.organizer_id || row.organizerId,
    genre: '',
    platformFeePercent: row.platform_fee_percent ? Number(row.platform_fee_percent) : 0,
    infoline: row.infoline || '+225 01 53 508 210',
    categories: Array.isArray(row.categories) ? row.categories : [],
  };
}

function mapEventToDbRow(event: ConcertEvent): any {
  return {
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
    organizer_id: event.organizerId || null,
    genre: '',
    platform_fee_percent: event.platformFeePercent || 0,
    infoline: event.infoline || '+225 01 53 508 210',
    categories: (event.categories || []).map(({ ticketImageFile, ...category }: any) => category),
    updated_at: new Date().toISOString(),
  };
}

function mapDbRowToArchive(row: any): ArchiveProduction {
  return {
    id: row.id,
    title: row.title,
    year: row.year,
    date: row.date || '',
    city: row.city,
    country: row.country,
    venue: row.venue,
    artists: Array.isArray(row.artists) ? row.artists : [],
    coverImage: row.cover_image || row.coverImage,
    description: row.description || '',
    youtubeUrl: row.youtube_url || row.youtubeUrl || '',
    youtubeEmbedUrl: row.youtube_embed_url || row.youtubeEmbedUrl || '',
    duration: row.duration || 'Live HD',
    photos: Array.isArray(row.photos) ? row.photos : [],
    isPublished: Boolean(row.is_published ?? row.isPublished ?? true),
    orderIndex: row.order_index ?? row.orderIndex ?? 1,
  };
}

function mapArchiveToDbRow(arch: ArchiveProduction): any {
  return {
    id: arch.id,
    title: arch.title,
    year: arch.year,
    date: arch.date || '',
    city: arch.city,
    country: arch.country,
    venue: arch.venue,
    artists: arch.artists || [],
    cover_image: arch.coverImage,
    description: arch.description || '',
    youtube_url: arch.youtubeUrl || '',
    youtube_embed_url: arch.youtubeEmbedUrl || '',
    duration: arch.duration || 'Live HD',
    photos: arch.photos || [],
    is_published: arch.isPublished,
    order_index: arch.orderIndex,
    updated_at: new Date().toISOString(),
  };
}

interface ParsedUrlRoute {
  page: PageView;
  eventSlug?: string | null;
  rewardsSubSection?: RewardsSubSection;
  backstageRoute?: BackstageRouteState;
  souvenirRoute?: SouvenirRouteState;
}

function parseUrlToRoute(pathname: string, search: string): ParsedUrlRoute {
  const params = new URLSearchParams(search || '');
  const cleanPath = (pathname || '/').replace(/\/+$/, '') || '/';
  const segments = cleanPath.split('/').filter(Boolean);
  const firstSeg = (segments[0] || '').toLowerCase();

  if (
    firstSeg === 'access' ||
    cleanPath.toLowerCase().includes('/access/invite') ||
    params.get('page') === 'access_app' ||
    Boolean(params.get('access_invite'))
  ) {
    return { page: 'access_app' };
  }
  if (params.get('token') || params.get('page') === 'gate_scanner' || firstSeg === 'scanner') {
    return { page: 'gate_scanner' };
  }
  if (
    params.get('page') === 'admin' ||
    params.get('admin') === 'true' ||
    params.get('admin') === '1' ||
    segments[0] === 'admin'
  ) {
    return { page: 'admin' };
  }

  if (cleanPath === '/' || cleanPath === '/accueil' || cleanPath === '/auth/callback') {
    return { page: 'home' };
  }

  const head = segments[0]?.toLowerCase() || '';
  // Canonical aliases used by the Club Explorer links and shared links.
  if (head === 'explorer-club' || head === 'club' || head === 'explorer') {
    const sub = segments[1]?.toLowerCase();
    if (sub === 'defis' || sub === 'challenges') {
      return { page: 'rewards', rewardsSubSection: 'challenges' };
    }
    if (sub === 'parrainage' || sub === 'referral') {
      return { page: 'rewards', rewardsSubSection: 'referral' };
    }
    return { page: 'rewards', rewardsSubSection: 'hub' };
  }

  if (head === 'backstage') {
    if (segments[1]) {
      const vid = decodeURIComponent(segments[1]);
      if (segments[2]?.toLowerCase() === 'galerie' || segments[2]?.toLowerCase() === 'gallery') {
        return { page: 'backstage', backstageRoute: { videoId: vid, mode: 'gallery' } };
      }
      return { page: 'backstage', backstageRoute: { videoId: vid, mode: 'player' } };
    }
    return { page: 'backstage', backstageRoute: { videoId: null, mode: 'list' } };
  }

  if (head === 'souvenirs') {
    const sub = segments[1]?.toLowerCase();
    const entity = segments[2] ? decodeURIComponent(segments[2]) : null;
    if (sub === 'artistes' || sub === 'artists') {
      return { page: 'memories', souvenirRoute: { tab: 'artists', entityId: entity } };
    }
    if (sub === 'concerts') {
      return { page: 'memories', souvenirRoute: { tab: 'concerts', entityId: entity } };
    }
    if (sub === 'lieux' || sub === 'venues') {
      return { page: 'memories', souvenirRoute: { tab: 'venues', entityId: entity } };
    }
    if (!sub) {
      return { page: 'memories', souvenirRoute: { tab: 'artists', entityId: null } };
    }
    return { page: 'not_found' };
  }

  if (head === 'privileges' || head === 'gift-points' || head === 'rewards' || head === 'parrainage') {
    const sub = segments[1]?.toLowerCase();
    if (!sub) return { page: 'rewards', rewardsSubSection: head === 'parrainage' ? 'referral' : 'hub' };
    if (sub === 'gift-points' || sub === 'solde' || sub === 'points') return { page: 'rewards', rewardsSubSection: 'points' };
    if (sub === 'catalogue' || sub === 'rewards' || sub === 'recompenses') return { page: 'rewards', rewardsSubSection: 'rewards' };
    if (sub === 'defis' || sub === 'challenges') return { page: 'rewards', rewardsSubSection: 'challenges' };
    if (sub === 'parrainage' || sub === 'referral') return { page: 'rewards', rewardsSubSection: 'referral' };
    if (sub === 'surprises') return { page: 'rewards', rewardsSubSection: 'surprises' };
    if (sub === 'ventes-flash' || sub === 'flash-sales' || sub === 'flash-rewards') return { page: 'rewards', rewardsSubSection: 'flash_sales' };
    return { page: 'not_found' };
  }

  if (head === 'billets' || head === 'mes-billets' || head === 'tickets') {
    return { page: 'client_space' };
  }
  if (head === 'carte' || head === 'black-card' || head === 'card') {
    return { page: 'member_card' };
  }
  if (head === 'mon-compte' || head === 'compte' || head === 'profil' || head === 'profile') {
    return { page: 'profile' };
  }
  if (head === 'concerts' && segments[1]) {
    return { page: 'event_detail', eventSlug: decodeURIComponent(segments[1]) };
  }
  if (head === 'propositions' || head === 'suggestions') {
    return { page: 'suggestions' };
  }
  if (head === 'decouvrir' || head === 'discover') {
    return { page: 'discover' };
  }
  if (head === 'organisateurs' || head === 'organizers') {
    return { page: 'organizers' };
  }
  if (head === 'archives') {
    return { page: 'archives' };
  }
  if (head === 'contact') {
    return { page: 'contact' };
  }
  if (head === 'a-propos' || head === 'about') {
    return { page: 'about' };
  }
  if (head === 'partenaires' || head === 'partners') {
    return { page: 'partners' };
  }
  if (head === 'actualites' || head === 'news') {
    return { page: 'news' };
  }
  if (head === 'verify-card' || head === 'card-verify') {
    return { page: 'card_verify' };
  }

  return { page: 'not_found' };
}

function buildPathForPage(page: PageView): string | null {
  switch (page) {
    case 'home':
    case 'splash':
      return '/';
    case 'backstage':
    case 'lumareel_tv':
      return '/backstage';
    case 'memories':
      return '/souvenirs';
    case 'rewards':
      return '/privileges';
    case 'flash_drops':
      return '/privileges/ventes-flash';
    case 'client_space':
      return '/billets';
    case 'member_card':
    case 'card':
      return '/carte';
    case 'profile':
      return '/mon-compte';
    case 'suggestions':
      return '/propositions';
    case 'discover':
    case 'explore':
      return '/decouvrir';
    case 'organizers':
      return '/organisateurs';
    case 'archives':
    case 'archive':
      return '/archives';
    case 'contact':
      return '/contact';
    case 'about':
      return '/a-propos';
    case 'partners':
      return '/partenaires';
    case 'news':
      return '/actualites';
    case 'admin':
      return '/admin';
    case 'gate_scanner':
      return '/scanner';
    case 'access_app':
      return '/access';
    default:
      return null;
  }
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initialRoute =
    typeof window !== 'undefined'
      ? parseUrlToRoute(window.location.pathname, window.location.search)
      : { page: 'home' as PageView };

  const [hasEnteredPlatform, setHasEnteredPlatform] = useState<boolean>(true);
  const [currentPage, setCurrentPageState] = useState<PageView>(initialRoute.page);
  const [previousPage, setPreviousPage] = useState<PageView>('home');
  const [adminInitialSection, setAdminInitialSection] = useState<string | null>(null);
  const pageHistoryRef = useRef<PageView[]>([]);
  const isPoppingHistoryRef = useRef(false);

  const [selectedEventSlug, setSelectedEventSlug] = useState<string | null>(
    initialRoute.eventSlug || null
  );
  const [selectedArchiveId, setSelectedArchiveId] = useState<string | null>(null);
  const [selectedMediaId, setSelectedMediaId] = useState<string | null>(null);
  const [selectedMemoryAlbumId, setSelectedMemoryAlbumId] = useState<string | null>(null);
  const [selectedDiscoverItem, setSelectedDiscoverItem] = useState<DiscoverDetailPayload | null>(null);
  const [rewardsSubSection, setRewardsSubSectionState] = useState<RewardsSubSection>(
    initialRoute.rewardsSubSection || 'hub'
  );
  const [backstageRoute, setBackstageRouteState] = useState<BackstageRouteState>(
    initialRoute.backstageRoute || { videoId: null, mode: 'list' }
  );
  const [souvenirRoute, setSouvenirRouteState] = useState<SouvenirRouteState>(
    initialRoute.souvenirRoute || { tab: 'artists', entityId: null }
  );

  const pushSafeHistory = useCallback((stateObj: Record<string, unknown>, targetPath?: string | null) => {
    if (typeof window === 'undefined' || isPoppingHistoryRef.current) return;
    try {
      const nextUrl = targetPath || window.location.pathname + window.location.search;
      window.history.pushState(stateObj, '', nextUrl);
    } catch {
      // ignore sandbox history errors
    }
  }, []);

  const setRewardsSubSection = useCallback(
    (section: RewardsSubSection) => {
      setRewardsSubSectionState(section);
      const pathMap: Record<RewardsSubSection, string> = {
        hub: '/privileges',
        points: '/privileges/gift-points',
        rewards: '/privileges/rewards',
        challenges: '/privileges/defis',
        referral: '/privileges/parrainage',
        surprises: '/privileges/surprises',
        flash_sales: '/privileges/ventes-flash',
      };
      pushSafeHistory({ lumareelPage: 'rewards', rewardsSubSection: section }, pathMap[section]);
    },
    [pushSafeHistory]
  );

  const setBackstageRoute = useCallback(
    (next: BackstageRouteState) => {
      setBackstageRouteState(next);
      const nextPath =
        next.videoId && next.mode === 'gallery'
          ? `/backstage/${encodeURIComponent(next.videoId)}/galerie`
          : next.videoId && next.mode === 'player'
            ? `/backstage/${encodeURIComponent(next.videoId)}`
            : '/backstage';
      pushSafeHistory({ lumareelPage: 'backstage', backstageRoute: next }, nextPath);
    },
    [pushSafeHistory]
  );

  const setSouvenirRoute = useCallback(
    (next: SouvenirRouteState) => {
      setSouvenirRouteState(next);
      const seg =
        next.tab === 'artists' ? 'artistes' : next.tab === 'venues' ? 'lieux' : 'concerts';
      const nextPath = next.entityId
        ? `/souvenirs/${seg}/${encodeURIComponent(next.entityId)}`
        : `/souvenirs/${seg}`;
      pushSafeHistory({ lumareelPage: 'memories', souvenirRoute: next }, nextPath);
    },
    [pushSafeHistory]
  );

  const setCurrentPage = useCallback(
    (nextPage: PageView) => {
      const normalizedPage: PageView = nextPage === 'lumareel_tv' ? 'backstage' : nextPage;
      if (normalizedPage === 'backstage') {
        setBackstageRouteState({ videoId: null, mode: 'list' });
      }
      if (normalizedPage === 'rewards') {
        setRewardsSubSectionState('hub');
      }
      if (normalizedPage === 'flash_drops') {
        setRewardsSubSectionState('flash_sales');
      }
      setCurrentPageState((prev) => {
        if (prev === normalizedPage) return prev;
        if (prev !== 'splash') {
          pageHistoryRef.current = [...pageHistoryRef.current.slice(-24), prev];
          setPreviousPage(prev);
        }
        const currentPathname = typeof window !== 'undefined' ? window.location.pathname : '';
        const targetPath =
          normalizedPage === 'access_app' && currentPathname.toLowerCase().startsWith('/access')
            ? `${currentPathname}${window.location.search || ''}`
            : buildPathForPage(normalizedPage);
        pushSafeHistory({ lumareelPage: normalizedPage }, targetPath);
        return normalizedPage;
      });
    },
    [pushSafeHistory]
  );

  const openAdminSection = useCallback((section?: string) => {
    setAdminInitialSection(section || 'overview');
    setCurrentPage('admin');
  }, [setCurrentPage]);

  const goBack = useCallback(() => {
    const history = pageHistoryRef.current;
    if (history.length > 0) {
      const target = history[history.length - 1];
      pageHistoryRef.current = history.slice(0, -1);
      setPreviousPage(pageHistoryRef.current[pageHistoryRef.current.length - 1] || 'home');
      setCurrentPageState(target);
      return;
    }
    setCurrentPageState('home');
  }, []);

  // Synchronise le bouton Retour navigateur / geste retour mobile avec l'historique applicatif
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      if (!window.history.state?.lumareelPage) {
        window.history.replaceState({ lumareelPage: currentPage }, '', window.location.pathname + window.location.search);
      }
    } catch {
      // ignore
    }

    const handlePopState = (event: PopStateEvent) => {
      const parsed = parseUrlToRoute(window.location.pathname, window.location.search);
      const statePage = (event.state?.lumareelPage as PageView | undefined) || parsed.page;
      isPoppingHistoryRef.current = true;
      if (event.state?.backstageRoute) {
        setBackstageRouteState(event.state.backstageRoute);
      } else if (parsed.backstageRoute) {
        setBackstageRouteState(parsed.backstageRoute);
      }
      if (event.state?.souvenirRoute) {
        setSouvenirRouteState(event.state.souvenirRoute);
      } else if (parsed.souvenirRoute) {
        setSouvenirRouteState(parsed.souvenirRoute);
      }
      if (event.state?.rewardsSubSection) {
        setRewardsSubSectionState(event.state.rewardsSubSection);
      } else if (parsed.rewardsSubSection) {
        setRewardsSubSectionState(parsed.rewardsSubSection);
      }
      if (parsed.eventSlug) {
        setSelectedEventSlug(parsed.eventSlug);
      }
      if (statePage) {
        const hist = pageHistoryRef.current;
        if (hist.length > 0 && hist[hist.length - 1] === statePage) {
          pageHistoryRef.current = hist.slice(0, -1);
        }
        setPreviousPage(pageHistoryRef.current[pageHistoryRef.current.length - 1] || 'home');
        setCurrentPageState(statePage);
      } else {
        goBack();
      }
      setTimeout(() => {
        isPoppingHistoryRef.current = false;
      }, 0);
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [goBack]);

  const canGoBack = currentPage !== 'home' && currentPage !== 'discover' && currentPage !== 'splash';
  const [news] = useState<NewsArticle[]>(INITIAL_NEWS);

  // Badges de nouveauté réels (Défis, Surprises, Ventes flash, Backstage, Souvenirs, Notifications non lues)
  const [noveltyBadges, setNoveltyBadges] = useState<NoveltyBadges>({
    challenges: 0,
    surprises: 0,
    flash_sales: 0,
    backstage: 0,
    souvenirs: 0,
    unreadNotifications: 0,
  });

  const refreshNoveltyBadges = useCallback(async () => {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/member/novelty-badges', {
        credentials: 'include',
        headers,
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = await res.json().catch(() => null);
      if (data?.success && data.badges) {
        setNoveltyBadges({
          challenges: Number(data.badges.challenges || 0),
          surprises: Number(data.badges.surprises || 0),
          flash_sales: Number(data.badges.flash_sales || 0),
          backstage: Number(data.badges.backstage || 0),
          souvenirs: Number(data.badges.souvenirs || 0),
          unreadNotifications: Number(data.badges.unreadNotifications || 0),
        });
      }
    } catch {
      // silent non-blocking refresh
    }
  }, []);

  const markSectionSeen = useCallback(async (sectionKey: NoveltySectionKey) => {
    setNoveltyBadges((prev) => ({
      ...prev,
      [sectionKey]: 0,
    }));
    try {
      await apiFetchJson('/api/member/section-seen', {
        method: 'POST',
        body: JSON.stringify({ sectionKey }),
      });
    } catch {
      // non-blocking
    }
  }, []);

  const navigateToNotification = useCallback(
    (item: { id?: string; type?: string; linkPage?: string; linkParams?: Record<string, string> }) => {
      if (item.id) {
        void apiFetchJson('/api/member/notifications/read', {
          method: 'POST',
          body: JSON.stringify({ notificationId: item.id }),
        }).then(() => {
          void refreshNoveltyBadges();
        }).catch(() => {});
      }

      const params = item.linkParams || {};
      const target = item.linkPage || '';

      if (target === 'backstage' || item.type === 'backstage') {
        setCurrentPageState('backstage');
        const nextRoute: BackstageRouteState = params.videoId
          ? { videoId: params.videoId, mode: params.mode === 'gallery' ? 'gallery' : 'player' }
          : { videoId: null, mode: 'list' };
        setBackstageRoute(nextRoute);
        return;
      }

      if (target === 'memories' || target === 'souvenirs' || item.type === 'souvenir') {
        setCurrentPageState('memories');
        const tab =
          params.tab === 'artists' || params.tab === 'venues' || params.tab === 'concerts'
            ? params.tab
            : 'concerts';
        setSouvenirRoute({ tab, entityId: params.entityId || null });
        return;
      }

      if (
        target === 'rewards' ||
        target === 'flash_drops' ||
        item.type === 'points' ||
        item.type === 'referral' ||
        item.type === 'challenge' ||
        item.type === 'surprise' ||
        item.type === 'flash_sale'
      ) {
        const sub: RewardsSubSection =
          params.section === 'rewards'
            ? 'rewards'
            : params.section === 'points'
              ? 'points'
              : params.section === 'challenges' || item.type === 'challenge'
                ? 'challenges'
                : params.section === 'surprises' || item.type === 'surprise'
                  ? 'surprises'
                  : params.section === 'flash_sales' || target === 'flash_drops' || item.type === 'flash_sale'
                    ? 'flash_sales'
                    : params.section === 'referral' || item.type === 'referral'
                      ? 'referral'
                      : 'hub';
        setCurrentPageState('rewards');
        setRewardsSubSection(sub);
        return;
      }

      if (target === 'member_card' || target === 'card' || item.type === 'card') {
        setCurrentPage('member_card');
        return;
      }

      if (target === 'client_space' || item.type === 'order') {
        setCurrentPage('client_space');
        return;
      }

      if (target) {
        setCurrentPage(target as PageView);
        return;
      }

      setCurrentPage('home');
    },
    [refreshNoveltyBadges, setBackstageRoute, setCurrentPage, setRewardsSubSection, setSouvenirRoute]
  );

  // Storage keys pour persistance indestructible (résout le problème d'images qui quittent)
  const STORAGE_KEYS = {
    EVENTS: 'lumareel_persisted_events_v5',
    ORDERS: 'lumareel_persisted_orders_v5',
    ARCHIVES: 'lumareel_persisted_archives_v5',
    SETTINGS: 'lumareel_persisted_settings_v5',
    CURRENT_USER: 'lumareel_persisted_user_v5',
  };

  const readLocal = <T,>(key: string, fallback: T): T => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const item = localStorage.getItem(key);
        if (item) {
          const parsed = JSON.parse(item);
          if (parsed) return parsed;
        }
      }
    } catch {}
    return fallback;
  };

  const writeLocal = <T,>(key: string, val: T) => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        localStorage.setItem(key, JSON.stringify(val));
      }
    } catch {}
  };

  // Données initialisées avec persistance locale automatique
  const [events, setEvents] = useState<ConcertEvent[]>(() =>
    readLocal<ConcertEvent[]>(STORAGE_KEYS.EVENTS, INITIAL_EVENTS)
  );
  const [featuredEvent, setFeaturedEvent] = useState<ConcertEvent | null>(() => {
    const list = readLocal<ConcertEvent[]>(STORAGE_KEYS.EVENTS, INITIAL_EVENTS);
    return list.find((e) => e.isFeatured) || list[0] || null;
  });
  const [archives, setArchives] = useState<ArchiveProduction[]>(() =>
    readLocal<ArchiveProduction[]>(STORAGE_KEYS.ARCHIVES, INITIAL_ARCHIVES)
  );
  // Les commandes sont des données privées : elles sont toujours rechargées depuis le compte connecté.
  const [customerOrders, setCustomerOrders] = useState<Order[]>([]);
  const normalizeSettingsBrand = (settings: PlatformSettings): PlatformSettings => ({
    ...settings,
    platformName: String(settings.platformName || 'LUMAREEL')
      .replace(/LUMAR[ÉÈÊË]EL/g, 'LUMAREEL')
      .replace(/Lumar[éèêë]el/g, 'Lumareel')
      .replace(/lumar[éèêë]el/g, 'lumareel'),
    tagline: String(settings.tagline || 'CO.')
      .replace(/LUMAR[ÉÈÊË]EL/g, 'LUMAREEL')
      .replace(/Lumar[éèêë]el/g, 'Lumareel')
      .replace(/lumar[éèêë]el/g, 'lumareel'),
  });

  const [platformSettings, setPlatformSettings] = useState<PlatformSettings>(() =>
    normalizeSettingsBrand(readLocal<PlatformSettings>(STORAGE_KEYS.SETTINGS, DEFAULT_PLATFORM_SETTINGS))
  );

  // Modals & Navigation
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [checkoutEvent, setCheckoutEventState] = useState<ConcertEvent | null>(null);
  const [checkoutFlashOffer, setCheckoutFlashOffer] = useState<ActiveFlashCheckoutOffer | null>(null);
  const setCheckoutEvent = useCallback((event: ConcertEvent | null) => {
    setCheckoutEventState(event);
    if (!event) {
      setCheckoutFlashOffer(null);
    }
  }, []);
  const [searchQuery, setSearchQuery] = useState('');
  const [toast, setToast] = useState<{ message: string; type: 'info' | 'success' | 'error' } | null>(null);

  // Favoris événements persistés localement
  const [favoriteEventIds, setFavoriteEventIds] = useState<string[]>(() =>
    readLocal<string[]>('lumareel_favorite_events_v1', [])
  );

  // Thème global (mode sombre / mode clair) persisté dans localStorage
  const [theme, setThemeState] = useState<AppTheme>(() => {
    try {
      if (typeof window !== 'undefined') {
        const saved = localStorage.getItem('lumareel_theme');
        if (saved === 'light' || saved === 'dark') return saved;
      }
    } catch {}
    return 'dark';
  });

  const setTheme = useCallback((next: AppTheme) => {
    setThemeState(next);
    try {
      localStorage.setItem('lumareel_theme', next);
    } catch {}
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => {
      const next: AppTheme = prev === 'dark' ? 'light' : 'dark';
      try {
        localStorage.setItem('lumareel_theme', next);
      } catch {}
      return next;
    });
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    root.style.colorScheme = theme;
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'dark' ? '#000000' : '#FBFBFD');
    }
  }, [theme]);

  // Internationalisation (Français / Anglais)
  const [language, setLanguageState] = useState<SupportedLanguage>(() => {
    if (typeof window !== 'undefined') {
      return (localStorage.getItem('lumareel_lang') as SupportedLanguage) || 'fr';
    }
    return 'fr';
  });

  const setLanguage = (lang: SupportedLanguage) => {
    setLanguageState(lang);
    if (typeof window !== 'undefined') {
      localStorage.setItem('lumareel_lang', lang);
      document.documentElement.lang = lang;
    }
  };

  const t = (key: string, fallback?: string): string => {
    return getTranslation(language, key, fallback);
  };

  // Indicateurs de performance & Cloud DB
  const [isLoadingEvents, setIsLoadingEvents] = useState(false);
  const [isLoadingOrders, setIsLoadingOrders] = useState(false);
  const [isCloudDbActive, setIsCloudDbActive] = useState(isSupabaseConfigured);
  const [cloudSyncError, setCloudSyncError] = useState<string | null>(null);

  // Cache mémoire côté client & In-flight request deduplication (évite les sur-sollicitations lors de rechargements)
  const cacheTimestamps = useRef<{
    events: number;
    archives: number;
    settings: number;
    orders: number;
  }>({
    events: 0,
    archives: 0,
    settings: 0,
    orders: 0,
  });

  const inFlightPromises = useRef<{
    events: Promise<void> | null;
    archives: Promise<void> | null;
    settings: Promise<void> | null;
    orders: Promise<void> | null;
  }>({
    events: null,
    archives: null,
    settings: null,
    orders: null,
  });

  const CACHE_TTL_MS = {
    events: 20000,    // 20 secondes de cache mémoire pour les événements
    archives: 60000,  // 60 secondes pour les archives vidéo
    settings: 60000,  // 60 secondes pour les réglages globaux
    orders: 10000,    // 10 secondes pour les commandes du compte
  };

  // Session utilisateur persistante (chargée depuis localStorage avec normalisation unifiée des rôles admin)
  const [currentUser, setCurrentUserState] = useState<User | null>(() => {
    const saved = readLocal<User | null>(STORAGE_KEYS.CURRENT_USER, null);
    if (!saved) return null;
    const savedEmail = String(saved.email || '').trim().toLowerCase();
    const normalizedRole = normalizeAccountRole(saved.role, savedEmail);
    return { ...saved, role: normalizedRole };
  });

  // Capture ?ref=CODE immediately on mount so it survives OAuth redirects & navigation
  useEffect(() => {
    captureReferralCodeFromUrl();
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let active = true;

    const applyPendingReferral = async () => {
      if (typeof window === 'undefined') return;
      const referralCode = captureReferralCodeFromUrl() || getStoredPendingReferralCode();
      if (!referralCode) return;

      try {
        await supabase.rpc('club_apply_referral_code', { p_code: referralCode });
      } catch {
        // Ignore if already applied or RPC unavailable
      }
      try {
        await apiFetchJson('/api/member/referrals/apply', {
          method: 'POST',
          body: JSON.stringify({ code: referralCode }),
        });
      } catch {
        // Ignore self-referral or already applied
      }
      clearStoredPendingReferralCode();
      try {
        const cleanUrl = new URL(window.location.href);
        if (cleanUrl.searchParams.has('ref') || cleanUrl.searchParams.has('referral')) {
          cleanUrl.searchParams.delete('ref');
          cleanUrl.searchParams.delete('referral');
          window.history.replaceState(window.history.state, '', cleanUrl.toString());
        }
      } catch {
        // ignore history error
      }
    };

    const syncUser = async (userId?: string) => {
      if (!userId) return;
      try {
        const { data: authData } = await supabase.auth.getUser();
        const authUser = authData.user;
        if (!authUser || authUser.id !== userId) return;

        const email = (authUser.email || '').toLowerCase();
        const isSuperAdmin = isSuperAdminEmail(email);
        const { data: profile } = await supabase
          .from('users')
          .select('*')
          .eq('email', email)
          .maybeSingle();
        if (!active) return;

        const role = normalizeAccountRole(
          profile?.role || (authUser.user_metadata?.role as string | undefined),
          email
        );
        const emailBase = email.split('@')[0].toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 14) || 'membre';
        const generatedUsername = emailBase + '_' + authUser.id.slice(0, 5).toLowerCase();
        const username = profile?.username || (authUser.user_metadata?.username as string) || generatedUsername;
        const meta = (authUser.user_metadata || {}) as Record<string, any>;
        const displayName =
          String(
            profile?.display_name ||
              meta.display_name ||
              profile?.name ||
              meta.name ||
              meta.full_name ||
              username ||
              (email === 'bienaodylan428@gmail.com' ? 'Dylan B.' : email.split('@')[0])
          ).trim();
        const avatarUrl =
          (typeof profile?.avatar_url === 'string' && profile.avatar_url.trim()) ||
          (typeof meta.avatar_url === 'string' && meta.avatar_url.trim()) ||
          null;

        if (!profile?.username) {
          try {
            await supabase.rpc('create_lumareel_member_profile', {
              p_username: username,
              p_name: displayName,
            });
          } catch {
            // The AuthModal signup flow performs the authoritative profile write and reports errors.
          }
        }

        const baseUser: User = {
          id: authUser.id,
          email,
          name: displayName,
          displayName,
          firstName: (profile?.first_name as string) || (meta.first_name as string) || '',
          lastName: (profile?.last_name as string) || (meta.last_name as string) || '',
          avatarUrl,
          bio: (profile?.bio as string) || (meta.bio as string) || '',
          phone: (profile?.phone as string) || (meta.phone as string) || '',
          city: (profile?.city as string) || (meta.city as string) || '',
          birthDate: (profile?.birth_date as string) || (meta.birth_date as string) || null,
          username,
          role,
          emailVerified: Boolean(authUser.email_confirmed_at) || isSuperAdmin,
          createdAt: authUser.created_at,
        };
        const user: User = {
          ...baseUser,
          referralCode:
            (profile?.referral_code as string) ||
            (meta.referral_code as string) ||
            generateReferralCode(baseUser),
        };

        setCurrentUserState(user);
        writeLocal(STORAGE_KEYS.CURRENT_USER, user);

        // Sync member profile & hydrate any server-persisted display name / avatar / referralCode
        void apiFetchJson<{ success?: boolean; profile?: Record<string, any> }>('/api/member/profile')
          .then((res) => {
            if (!active || !res?.success || !res.profile) return;
            const syncedName =
              String(res.profile.displayName || res.profile.name || '').trim() || user.name;
            const syncedAvatar =
              res.profile.avatarUrl !== undefined ? res.profile.avatarUrl : user.avatarUrl;
            const nextUser: User = {
              ...user,
              name: syncedName,
              displayName: syncedName,
              firstName: typeof res.profile.firstName === 'string' ? res.profile.firstName : user.firstName,
              lastName: typeof res.profile.lastName === 'string' ? res.profile.lastName : user.lastName,
              bio: typeof res.profile.bio === 'string' ? res.profile.bio : user.bio,
              phone: typeof res.profile.phone === 'string' ? res.profile.phone : user.phone,
              city: typeof res.profile.city === 'string' ? res.profile.city : user.city,
              birthDate: res.profile.birthDate !== undefined ? res.profile.birthDate : user.birthDate,
              avatarUrl: syncedAvatar,
              referralCode:
                typeof res.profile.referralCode === 'string' && res.profile.referralCode.trim()
                  ? res.profile.referralCode.trim()
                  : user.referralCode,
            };
            setCurrentUserState(nextUser);
            writeLocal(STORAGE_KEYS.CURRENT_USER, nextUser);
          })
          .catch(() => {});
        void applyPendingReferral();
      } catch (err) {
        console.warn('[Auth Sync]', err);
      }
    };

    const clearStaleLocalUser = () => {
      // Do not clear if an active Express session token or HttpOnly cookie is present
      if (getLocalAuthToken()) return;
      void fetch('/api/auth/me', {
        credentials: 'include',
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (!active) return;
          if (data?.success && data.user?.email) {
            if (typeof data.adminApiKey === 'string' && data.adminApiKey.trim()) {
              setAdminApiKey(data.adminApiKey);
            }
            setCurrentUserState(data.user);
            writeLocal(STORAGE_KEYS.CURRENT_USER, data.user);
            return;
          }
          setCurrentUserState(null);
          clearStoredMemberCard();
          try {
            localStorage.removeItem(STORAGE_KEYS.CURRENT_USER);
          } catch {
            /* ignore */
          }
        })
        .catch(() => {
          if (!active) return;
          setCurrentUserState(null);
          try {
            localStorage.removeItem(STORAGE_KEYS.CURRENT_USER);
          } catch {
            /* ignore */
          }
        });
    };

    // Listen for OAuth popup callback bridge messages (/auth/callback)
    const onOAuthMessage = async (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data;
      if (!data || data.type !== 'LUMAREEL_SUPABASE_OAUTH_CALLBACK') return;
      if (data.error) {
        showToast(data.errorDescription || data.error, 'error');
        return;
      }
      if (data.code) {
        const { error } = await supabase.auth.exchangeCodeForSession(String(data.code));
        if (error) showToast(error.message, 'error');
      } else if (data.accessToken && data.refreshToken) {
        const { error } = await supabase.auth.setSession({
          access_token: String(data.accessToken),
          refresh_token: String(data.refreshToken),
        });
        if (error) showToast(error.message, 'error');
      }
    };
    window.addEventListener('message', onOAuthMessage);

    supabase.auth.getSession().then(({ data }) => {
      if (data.session?.user?.id) void syncUser(data.session.user.id);
      else if (active) clearStaleLocalUser();
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user?.id) void syncUser(session.user.id);
      else if (active) clearStaleLocalUser();
    });

    return () => {
      active = false;
      window.removeEventListener('message', onOAuthMessage);
      listener.subscription.unsubscribe();
    };
  }, []);

  // Hydratation fiable de la session serveur (cookie HttpOnly persistant après rechargement F5)
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const headers = await getAuthHeaders();
        const res = await fetch('/api/auth/me', {
          credentials: 'include',
          headers,
          cache: 'no-store',
        });
        if (!active) return;
        if (res.ok) {
          const data = await res.json().catch(() => ({}));
          if (data?.success && data.user?.email) {
            const effectiveDisplayName =
              data.user.displayName || data.user.name || data.user.username || String(data.user.email).split('@')[0];
            const baseHydrated: User = {
              id: data.user.id,
              email: String(data.user.email).toLowerCase(),
              name: effectiveDisplayName,
              displayName: effectiveDisplayName,
              firstName: data.user.firstName || '',
              lastName: data.user.lastName || '',
              bio: data.user.bio || '',
              phone: data.user.phone || '',
              city: data.user.city || '',
              birthDate: data.user.birthDate || null,
              avatarUrl: data.user.avatarUrl ?? null,
              username: data.user.username || effectiveDisplayName,
              role: normalizeAccountRole(data.user.role, data.user.email),
              emailVerified: Boolean(data.user.emailVerified ?? true),
              createdAt: data.user.createdAt || new Date().toISOString(),
            };
            const hydrated: User = {
              ...baseHydrated,
              referralCode:
                typeof data.user.referralCode === 'string' && data.user.referralCode.trim()
                  ? data.user.referralCode.trim()
                  : generateReferralCode(baseHydrated),
            };
            if (typeof data.adminApiKey === 'string' && data.adminApiKey.trim()) {
              setAdminApiKey(data.adminApiKey);
            }
            setCurrentUserState(hydrated);
            writeLocal(STORAGE_KEYS.CURRENT_USER, hydrated);
          }
        } else if (res.status === 401 && !isSupabaseConfigured) {
          setLocalAuthToken(null);
          setAdminApiKey(null);
          setCurrentUserState(null);
          try {
            localStorage.removeItem(STORAGE_KEYS.CURRENT_USER);
          } catch {
            /* ignore */
          }
        }
      } catch {
        // Keep current state offline/transient error
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const setCurrentUser = (user: User | null) => {
    const prevEmail = (currentUser?.email || '').trim().toLowerCase();
    const nextEmail = (user?.email || '').trim().toLowerCase();
    if (!user || currentUser?.id !== user.id || prevEmail !== nextEmail) {
      clearStoredMemberCard();
      setCustomerOrders([]);
      cacheTimestamps.current.orders = 0;
      try {
        localStorage.removeItem(STORAGE_KEYS.ORDERS);
      } catch {}
    }
    const normalizedUser: User | null = user
      ? {
          ...user,
          referralCode:
            user.referralCode && user.referralCode.trim()
              ? user.referralCode.trim()
              : generateReferralCode(user),
        }
      : null;
    setCurrentUserState(normalizedUser);
    if (normalizedUser) {
      writeLocal(STORAGE_KEYS.CURRENT_USER, normalizedUser);
    } else {
      setLocalAuthToken(null);
      setAdminApiKey(null);
      try {
        localStorage.removeItem(STORAGE_KEYS.CURRENT_USER);
        if (isSupabaseConfigured) {
          supabase.auth.signOut().catch(() => {});
        }
      } catch {}
      fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
      }).catch(() => {});
    }
  };

  const enterPlatform = () => {
    setHasEnteredPlatform(true);
    setCurrentPage('home');
  };

  const showToast = (message: string, type: 'info' | 'success' | 'error' = 'info') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4500);
  };

  const toggleFavoriteEvent = useCallback((eventId: string) => {
    setFavoriteEventIds((prev) => {
      const exists = prev.includes(eventId);
      const next = exists ? prev.filter((id) => id !== eventId) : [eventId, ...prev];
      writeLocal('lumareel_favorite_events_v1', next);
      return next;
    });
  }, []);

  const isFavoriteEvent = useCallback(
    (eventId: string) => favoriteEventIds.includes(eventId),
    [favoriteEventIds]
  );

  // ============================================================================
  // 1. GESTION DES ÉVÉNEMENTS (SUPABASE CLOUD AVEC CACHE & DEDUPLICATION)
  // ============================================================================

  const refreshEvents = useCallback(async (force = false) => {
    const now = Date.now();
    // Cache check : ne pas requêter si le cache est encore frais (sauf force refresh)
    if (!force && now - cacheTimestamps.current.events < CACHE_TTL_MS.events && events.length > 0) {
      return;
    }

    // Requête déjà en cours : mutualisation pour éviter les requêtes doublons
    if (inFlightPromises.current.events) {
      return inFlightPromises.current.events;
    }

    const fetchTask = async () => {
      setIsLoadingEvents(true);
      try {
        // 1. Source prioritaire : API Express (base synchronisée en direct avec l'Administration)
        const loadedFromBackend = await fetchEventsFromBackend();
        if (loadedFromBackend) {
          setCloudSyncError(null);
          return;
        }

        // 2. Fallback Supabase si l'API Express est indisponible
        if (isSupabaseConfigured) {
          const { data, error } = await supabase
            .from('events')
            .select('*')
            .order('date', { ascending: true });

          if (error) {
            console.warn('[Supabase] Erreur lecture events:', error.message);
            setCloudSyncError(`Supabase: ${error.message}`);
          } else if (data) {
            const mapped = data.map(mapDbRowToEvent);
            setEvents(mapped);
            writeLocal(STORAGE_KEYS.EVENTS, mapped);
            const feat = mapped.find((e) => e.isFeatured && e.status === 'published') || mapped.find((e) => e.status === 'published') || mapped[0];
            setFeaturedEvent(feat || null);
            cacheTimestamps.current.events = Date.now();
            setIsCloudDbActive(true);
            setCloudSyncError(null);
          }
        }
      } catch (err: any) {
        console.warn('[Events] Erreur réseau:', err.message);
      } finally {
        setIsLoadingEvents(false);
        inFlightPromises.current.events = null;
      }
    };

    inFlightPromises.current.events = fetchTask();
    return inFlightPromises.current.events;
  }, [events.length]);

  const fetchEventsFromBackend = async (): Promise<boolean> => {
    try {
      const res = await fetch('/api/events?all=true', { cache: 'no-store' });
      if (!res.ok) return false;
      const data = await res.json();
      if (data.success && Array.isArray(data.events)) {
        const serverEvents = data.events as ConcertEvent[];
        setEvents(serverEvents);
        writeLocal(STORAGE_KEYS.EVENTS, serverEvents);
        const feat =
          serverEvents.find((e) => e.isFeatured && e.status === 'published') ||
          serverEvents.find((e) => e.status === 'published') ||
          serverEvents[0];
        setFeaturedEvent(feat || null);
        cacheTimestamps.current.events = Date.now();
        return true;
      }
      return false;
    } catch {
      return false;
    }
  };

  const seedInitialEventsToSupabase = async () => {
    if (!isSupabaseConfigured) return;
    try {
      const rows = INITIAL_EVENTS.map(mapEventToDbRow);
      const { error } = await supabase.from('events').upsert(rows, { onConflict: 'id' });
      if (!error) {
        setEvents(INITIAL_EVENTS);
        setFeaturedEvent(INITIAL_EVENTS[0]);
      }
    } catch (e) {
      console.warn('Seeding initial events skipped:', e);
    }
  };

  const notifyCrossTabSync = (reason = 'data') => {
    emitStoreSync(reason);
  };

  const saveEvent = async (updatedEvent: ConcertEvent) => {
    const previousEvents = events;
    const previousFeatured = featuredEvent;
    try {
      let confirmedEvent: ConcertEvent | null = null;

      // 1. Persistance prioritaire sur le serveur Express (source partagée Administration <-> App publique)
      const authHeaders = await getAuthHeaders(
        { 'Content-Type': 'application/json' },
        { requireAdminKey: true }
      );
      const response = await fetch(`/api/events/${encodeURIComponent(updatedEvent.id)}`, {
        method: 'PUT',
        credentials: 'include',
        headers: authHeaders,
        body: JSON.stringify(updatedEvent),
      });
      if (response.ok) {
        const payload = await response.json().catch(() => ({}));
        confirmedEvent = (payload?.event as ConcertEvent) || updatedEvent;
      } else {
        const payload = await response.json().catch(() => ({}));
        if (response.status === 400 || response.status === 401 || response.status === 403 || response.status === 409 || !isSupabaseConfigured) {
          throw new Error(payload?.error || `API événements : HTTP ${response.status}`);
        }
      }

      // 2. Miroir optionnel vers Supabase (non bloquant si Express a confirmé)
      if (isSupabaseConfigured) {
        try {
          const dbRow = mapEventToDbRow(confirmedEvent || updatedEvent);
          const { data, error } = await supabase
            .from('events')
            .upsert(dbRow, { onConflict: 'id' })
            .select('*')
            .single();
          if (!error && data && !confirmedEvent) {
            confirmedEvent = mapDbRowToEvent(data);
          }
        } catch {
          // non-blocking mirror
        }
      }

      if (!confirmedEvent) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload?.error || `API événements : HTTP ${response.status}`);
      }

      const next = previousEvents.some((event) => event.id === confirmedEvent!.id)
        ? previousEvents.map((event) => (event.id === confirmedEvent!.id ? confirmedEvent! : event))
        : [confirmedEvent!, ...previousEvents];
      setEvents(next);
      writeLocal(STORAGE_KEYS.EVENTS, next);
      setFeaturedEvent(
        confirmedEvent.isFeatured
          ? confirmedEvent
          : previousFeatured?.id === confirmedEvent.id
            ? next.find((event) => event.isFeatured && event.status === 'published') || next.find((event) => event.status === 'published') || null
            : previousFeatured
      );
      setCloudSyncError(null);
      setIsCloudDbActive(isSupabaseConfigured);
      cacheTimestamps.current.events = Date.now();
      notifyCrossTabSync('events');
    } catch (err: any) {
      setEvents(previousEvents);
      writeLocal(STORAGE_KEYS.EVENTS, previousEvents);
      setFeaturedEvent(previousFeatured);
      setCloudSyncError(`Événement : ${err.message}`);
      throw err;
    }
  };

  const deleteEvent = async (eventId: string) => {
    const previousEvents = events;
    const authHeaders = await getAuthHeaders({}, { requireAdminKey: true });
    const response = await fetch(`/api/events/${encodeURIComponent(eventId)}`, {
      method: 'DELETE',
      credentials: 'include',
      headers: authHeaders,
    });
    let deleted = response.ok;

    if (isSupabaseConfigured) {
      try {
        const { error } = await supabase.from('events').delete().eq('id', eventId);
        if (!error) deleted = true;
      } catch {
        // non-blocking mirror
      }
    }

    if (!deleted) {
      const payload = await response.json().catch(() => ({}));
      throw new Error(payload?.error || `API événements : HTTP ${response.status}`);
    }

    const next = previousEvents.filter((event) => event.id !== eventId);
    setEvents(next);
    writeLocal(STORAGE_KEYS.EVENTS, next);
    if (featuredEvent?.id === eventId) setFeaturedEvent(next.find((event) => event.isFeatured) || next[0] || null);
    cacheTimestamps.current.events = Date.now();
    notifyCrossTabSync('events');
  };

  // ============================================================================
  // 2. GESTION DES ARCHIVES & MÉMOIRE D'ESSAI (SUPABASE CLOUD)
  // ============================================================================

  const refreshArchives = useCallback(async (force = false) => {
    const now = Date.now();
    if (!force && now - cacheTimestamps.current.archives < CACHE_TTL_MS.archives && archives.length > 0) {
      return;
    }

    if (inFlightPromises.current.archives) {
      return inFlightPromises.current.archives;
    }

    const task = async () => {
      try {
        // 1. Source prioritaire : API Express (synchronisée en direct avec l'Administration)
        const loadedFromBackend = await fetchArchivesFromBackend();
        if (loadedFromBackend) return;

        // 2. Fallback Supabase
        if (isSupabaseConfigured) {
          const { data, error } = await supabase
            .from('archives')
            .select('*')
            .order('order_index', { ascending: true });

          if (error) {
            console.warn('[Supabase] Erreur lecture archives:', error.message);
            setCloudSyncError(`Supabase archives: ${error.message}`);
            return;
          }

          const mappedArchives = (data || []).map(mapDbRowToArchive);
          setArchives(mappedArchives);
          writeLocal(STORAGE_KEYS.ARCHIVES, mappedArchives);
          cacheTimestamps.current.archives = Date.now();
          setIsCloudDbActive(true);
        }
      } catch (err) {
        console.warn('[Archives] Fetch error:', err);
      } finally {
        inFlightPromises.current.archives = null;
      }
    };

    inFlightPromises.current.archives = task();
    return inFlightPromises.current.archives;
  }, [archives.length]);

  const fetchArchivesFromBackend = async (): Promise<boolean> => {
    try {
      const res = await fetch('/api/archives?all=true', { cache: 'no-store' });
      if (!res.ok) return false;
      const data = await res.json();
      if (data.success && Array.isArray(data.archives)) {
        setArchives(data.archives);
        writeLocal(STORAGE_KEYS.ARCHIVES, data.archives);
        cacheTimestamps.current.archives = Date.now();
        return true;
      }
      return false;
    } catch {
      return false;
    }
  };

  const saveArchive = async (archiveData: Partial<ArchiveProduction> & { title: string; coverImage: string }) => {
    const id = archiveData.id || `arch_${Date.now()}`;
    const embedUrl = archiveData.youtubeUrl ? convertToYouTubeEmbed(archiveData.youtubeUrl) : archiveData.youtubeEmbedUrl;

    const newArchive: ArchiveProduction = {
      id,
      title: archiveData.title,
      year: archiveData.year || '2026',
      date: archiveData.date || '2026',
      city: archiveData.city || 'Abidjan',
      country: archiveData.country || 'Côte d’Ivoire',
      venue: archiveData.venue || 'Palais de la Culture',
      artists: archiveData.artists || ['LUMAREEL CO.'],
      coverImage: archiveData.coverImage,
      description: archiveData.description || '',
      youtubeUrl: archiveData.youtubeUrl || '',
      youtubeEmbedUrl: embedUrl || '',
      duration: archiveData.duration || 'Live HD',
      photos: archiveData.photos || [],
      isPublished: archiveData.isPublished !== undefined ? archiveData.isPublished : true,
      orderIndex: archiveData.orderIndex || 1,
    };

    const previousArchives = archives;
    setArchives((prev) => [newArchive, ...prev.filter((a) => a.id !== id)]);
    cacheTimestamps.current.archives = 0;

    try {
      let confirmedArchive: ArchiveProduction | null = null;
      const authHeaders = await getAuthHeaders(
        { 'Content-Type': 'application/json' },
        { requireAdminKey: true }
      );
      const response = await fetch('/api/archives', {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders,
        body: JSON.stringify(newArchive),
      });
      if (response.ok) {
        const data = await response.json().catch(() => ({}));
        if (data.success !== false) {
          confirmedArchive = (data.archive as ArchiveProduction) || newArchive;
        }
      }

      if (isSupabaseConfigured) {
        try {
          const row = mapArchiveToDbRow(confirmedArchive || newArchive);
          const { data, error } = await supabase
            .from('archives')
            .upsert(row, { onConflict: 'id' })
            .select('*')
            .single();
          if (!error && data && !confirmedArchive) {
            confirmedArchive = mapDbRowToArchive(data);
          }
        } catch {
          // non-blocking mirror
        }
      }

      if (!confirmedArchive) {
        const errPayload = await response.json().catch(() => ({}));
        throw new Error(errPayload?.error || `API archives : HTTP ${response.status}`);
      }

      setArchives((prev) => {
        const next = [confirmedArchive!, ...prev.filter((a) => a.id !== confirmedArchive!.id)];
        writeLocal(STORAGE_KEYS.ARCHIVES, next);
        return next;
      });
      setCloudSyncError(null);
      showToast('Archive enregistrée et synchronisée.', 'success');
      cacheTimestamps.current.archives = Date.now();
      notifyCrossTabSync('archives');
    } catch (err: any) {
      setArchives(previousArchives);
      writeLocal(STORAGE_KEYS.ARCHIVES, previousArchives);
      cacheTimestamps.current.archives = 0;
      showToast(`Échec de synchronisation de l’archive : ${err.message}`, 'error');
      throw err;
    }
  };

  const deleteArchive = async (id: string) => {
    const previousArchives = archives;
    setArchives((prev) => prev.filter((a) => a.id !== id));
    cacheTimestamps.current.archives = 0;

    try {
      const authHeaders = await getAuthHeaders({}, { requireAdminKey: true });
      const response = await fetch(`/api/archives/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: authHeaders,
      });
      let deleted = response.ok;

      if (isSupabaseConfigured) {
        try {
          const { error } = await supabase.from('archives').delete().eq('id', id);
          if (!error) deleted = true;
        } catch {
          // non-blocking mirror
        }
      }

      if (!deleted) {
        const errPayload = await response.json().catch(() => ({}));
        throw new Error(errPayload?.error || `API archives : HTTP ${response.status}`);
      }

      setArchives((prev) => {
        const next = prev.filter((a) => a.id !== id);
        writeLocal(STORAGE_KEYS.ARCHIVES, next);
        return next;
      });
      showToast('Archive supprimée.', 'success');
      cacheTimestamps.current.archives = Date.now();
      notifyCrossTabSync('archives');
    } catch (err: any) {
      setArchives(previousArchives);
      writeLocal(STORAGE_KEYS.ARCHIVES, previousArchives);
      cacheTimestamps.current.archives = 0;
      showToast(`Échec de suppression de l’archive : ${err.message}`, 'error');
      throw err;
    }
  };

  // ============================================================================
  // 3. GESTION DES COMMANDES & BILLETS (SUPABASE POSTGRESQL MULTI-UTILISATEURS)
  // ============================================================================

  const refreshCustomerOrders = useCallback(async () => {
    if (!currentUser?.id) {
      setCustomerOrders([]);
      return;
    }

    const userId = String(currentUser.id);
    setIsLoadingOrders(true);

    try {
      if (isSupabaseConfigured) {
        // Recherche stricte par identifiant du compte authentifié.
        const { data: ordersData, error: ordersErr } = await supabase
          .from('orders')
          .select('*')
          .eq('customer_id', userId)
          .eq('payment_status', 'completed')
          .order('created_at', { ascending: false });

        if (!ordersErr && ordersData) {
          const normalizedUserEmail = String(currentUser.email || '').trim().toLowerCase();
          const orderIds = ordersData.map((o) => o.id);
          const { data: ticketsData } = orderIds.length > 0
            ? await supabase
                .from('tickets')
                .select('*')
                .in('order_id', orderIds)
            : { data: [] as any[] };

          // Toujours récupérer les billets reçus par transfert même si le compte n'a aucune commande directe.
          const { data: heldTicketsData } = normalizedUserEmail
            ? await supabase
                .from('tickets')
                .select('*')
                .eq('holder_email', normalizedUserEmail)
                .in('status', ['valid', 'used'])
            : { data: [] as any[] };

          // Pour chaque commande achetée par l'utilisateur, ne jamais inclure un billet réémis
          // au nom d'un autre titulaire (destinataire d'un transfert) : seuls ses propres billets
          // actifs/utilisés et ses anciens billets révoqués (status = 'cancelled') restent attachés.
          const ownedTickets = (ticketsData || []).filter((t) => {
            const holderEmail = String(t.holder_email || '').trim().toLowerCase();
            if (!normalizedUserEmail || !holderEmail) return true;
            return holderEmail === normalizedUserEmail;
          });

          const ownedTicketIds = new Set(ownedTickets.map((ticket) => ticket.id));
          const incomingTransferOrders: Order[] = (heldTicketsData || [])
            .filter((ticket) => !ownedTicketIds.has(ticket.id))
            .map((ticket) => ({
              id: `transfer_${ticket.id}`,
              reference: ticket.order_ref || ticket.serial_number,
              customerId: userId,
              customerName: ticket.holder_name || currentUser.name,
              customerEmail: currentUser.email,
              customerPhone: '',
              eventId: ticket.event_id,
              eventTitle: ticket.event_title,
              eventDate: ticket.event_date,
              eventVenue: ticket.event_venue,
              categoryId: ticket.category_id,
              categoryName: ticket.category_name,
              quantity: 1,
              unitPrice: 0,
              totalAmount: 0,
              currency: 'FCFA',
              paymentStatus: 'completed',
              paymentProvider: 'transfer',
              paymentRef: ticket.order_ref || ticket.serial_number,
              createdAt: ticket.issued_at || new Date().toISOString(),
              paidAt: ticket.issued_at || new Date().toISOString(),
              tickets: [{
                id: ticket.id,
                orderId: ticket.order_id,
                orderRef: ticket.order_ref,
                eventId: ticket.event_id,
                eventTitle: ticket.event_title,
                eventDate: ticket.event_date,
                eventTime: ticket.event_time,
                eventVenue: ticket.event_venue,
                categoryId: ticket.category_id,
                categoryName: ticket.category_name,
                serialNumber: ticket.serial_number,
                token: ticket.token,
                holderName: ticket.holder_name,
                holderEmail: ticket.holder_email,
                status: ticket.status,
                issuedAt: ticket.issued_at,
                checkedInAt: ticket.checked_in_at,
                checkedInBy: ticket.checked_in_by,
              }],
            }));

          const formattedOrders: Order[] = ordersData.map((row) => {
            const rawTickets = ownedTickets.filter((t) => t.order_id === row.id);
            const mappedTickets: Ticket[] = rawTickets.map((t) => ({
              id: t.id,
              orderId: t.order_id,
              orderRef: t.order_ref,
              eventId: t.event_id,
              eventTitle: t.event_title,
              eventDate: t.event_date,
              eventTime: t.event_time,
              eventVenue: t.event_venue,
              categoryId: t.category_id,
              categoryName: t.category_name,
              serialNumber: t.serial_number,
              token: t.token,
              holderName: t.holder_name,
              holderEmail: t.holder_email,
              status: t.status,
              issuedAt: t.issued_at,
              checkedInAt: t.checked_in_at,
              checkedInBy: t.checked_in_by,
            }));

            return {
              id: row.id,
              reference: row.reference,
              customerId: row.customer_id,
              customerName: row.customer_name,
              customerEmail: row.customer_email,
              customerPhone: row.customer_phone,
              eventId: row.event_id,
              eventTitle: row.event_title,
              eventDate: row.event_date,
              eventVenue: row.event_venue,
              categoryId: row.category_id,
              categoryName: row.category_name,
              quantity: row.quantity,
              unitPrice: Number(row.unit_price),
              totalAmount: Number(row.total_amount),
              currency: row.currency || 'FCFA',
              paymentStatus: row.payment_status || 'completed',
              paymentProvider: row.payment_provider || 'jekopay',
              paymentRef: row.payment_ref,
              createdAt: row.created_at,
              paidAt: row.paid_at,
              tickets: mappedTickets,
            };
          });

          setCustomerOrders([...incomingTransferOrders, ...formattedOrders]);
          cacheTimestamps.current.orders = Date.now();
        } else {
          await fetchCustomerOrdersFromBackend();
        }
      } else {
        await fetchCustomerOrdersFromBackend();
      }
    } catch (err) {
      console.warn('[Orders] Fetch error:', err);
    } finally {
      setIsLoadingOrders(false);
    }
  }, [currentUser?.id, currentUser?.email]);

  const fetchCustomerOrdersFromBackend = async () => {
    try {
      const headers: Record<string, string> = {};
      if (isSupabaseConfigured) {
        const { data: { session } } = await supabase.auth.getSession();
        if (session?.access_token) {
          headers['Authorization'] = `Bearer ${session.access_token}`;
        }
      }
      const res = await fetch('/api/customer/orders', { headers, cache: 'no-store' });
      if (!res.ok) {
        setCustomerOrders([]);
        return;
      }
      const data = await res.json();
      if (data.success && Array.isArray(data.orders)) {
        setCustomerOrders(data.orders);
      } else {
        setCustomerOrders([]);
      }
    } catch {
      setCustomerOrders([]);
    }
  };

  const addLocalOrder = async (newOrder: Order) => {
    // 1. Mise à jour instantanée de l'état mémoire et persistance locale
    setCustomerOrders((prev) => {
      const next = [newOrder, ...prev.filter((o) => o.id !== newOrder.id)];
      return next;
    });

    // Incrémente automatiquement les ventes réelles de la catégorie concernée
    setEvents((prev) => {
      const next = prev.map((ev) => {
        if (ev.id === newOrder.eventId) {
          const updatedCategories = ev.categories.map((c) =>
            c.id === newOrder.categoryId
              ? { ...c, sold: c.sold + newOrder.quantity }
              : c
          );
          return { ...ev, categories: updatedCategories };
        }
        return ev;
      });
      writeLocal(STORAGE_KEYS.EVENTS, next);
      return next;
    });

    // 2. Écriture sécurisée dans Supabase Cloud
    if (isSupabaseConfigured) {
      try {
        // Enregistre la commande
        const orderRow = {
          id: newOrder.id,
          reference: newOrder.reference,
          customer_id: newOrder.customerId,
          customer_name: newOrder.customerName,
          customer_email: newOrder.customerEmail,
          customer_phone: newOrder.customerPhone || null,
          event_id: newOrder.eventId,
          event_title: newOrder.eventTitle,
          event_date: newOrder.eventDate,
          event_venue: newOrder.eventVenue,
          category_id: newOrder.categoryId,
          category_name: newOrder.categoryName,
          quantity: newOrder.quantity,
          unit_price: newOrder.unitPrice,
          total_amount: newOrder.totalAmount,
          currency: newOrder.currency,
          payment_status: newOrder.paymentStatus,
          payment_provider: newOrder.paymentProvider,
          payment_ref: newOrder.paymentRef,
          created_at: newOrder.createdAt,
          paid_at: newOrder.paidAt || new Date().toISOString(),
        };

        const { error: orderErr } = await supabase.from('orders').upsert(orderRow, { onConflict: 'id' });
        if (orderErr) throw new Error(orderErr.message);

        // Enregistre les billets individuels avec leurs tokens cryptographiques
        if (newOrder.tickets && newOrder.tickets.length > 0) {
          const ticketRows = newOrder.tickets.map((t) => ({
            id: t.id,
            order_id: newOrder.id,
            order_ref: newOrder.reference,
            event_id: t.eventId,
            event_title: t.eventTitle,
            event_date: t.eventDate,
            event_time: t.eventTime,
            event_venue: t.eventVenue,
            category_id: t.categoryId,
            category_name: t.categoryName,
            serial_number: t.serialNumber,
            token: t.token,
            holder_name: t.holderName,
            holder_email: t.holderEmail,
            status: t.status,
            issued_at: t.issuedAt,
          }));

          const { error: tktErr } = await supabase.from('tickets').upsert(ticketRows, { onConflict: 'id' });
          if (tktErr) console.warn('Supabase tickets error:', tktErr.message);
        }

        showToast('Commande et billets enregistrés dans la base centrale Supabase !', 'success');
      } catch (err: any) {
        console.error('[Supabase Order Insert Error]', err);
      }
    }

    // 3. Envoi au backend pour persistance miroir & déclenchement e-mail Resend
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (isSupabaseConfigured) {
        const { data: { session } } = await supabase.auth.getSession();
        if (session?.access_token) {
          headers['Authorization'] = `Bearer ${session.access_token}`;
        }
      }
      await fetch('/api/orders', {
        method: 'POST',
        headers,
        body: JSON.stringify(newOrder),
      });
    } catch {}
  };

  // ============================================================================
  // 4. RÉGLAGES DE LA PLATEFORME (LOGO, MONOGRAMME, DEVISE DANS LE CLOUD)
  // ============================================================================

  const refreshPlatformSettings = useCallback(async (force = false) => {
    const now = Date.now();
    if (!force && now - cacheTimestamps.current.settings < CACHE_TTL_MS.settings) {
      return;
    }

    if (inFlightPromises.current.settings) {
      return inFlightPromises.current.settings;
    }

    const task = async () => {
      try {
        // 1. Source prioritaire : API publique Express (reflète immédiatement les réglages Admin)
        const loadedFromBackend = await fetchSettingsFromBackend();
        if (loadedFromBackend) return;

        // 2. Fallback Supabase
        if (isSupabaseConfigured) {
          const { data, error } = await supabase
            .from('platform_settings')
            .select('*')
            .eq('id', 1)
            .single();

          if (!error && data) {
            setPlatformSettings(normalizeSettingsBrand({
              platformName: data.platform_name || 'LUMAREEL',
              tagline: data.tagline || 'CO.',
              logoMonogram: data.logo_monogram || 'LR',
              logoUrl: data.logo_url || '',
              currency: data.currency || 'FCFA',
              infoline: data.infoline || '+225 01 53 508 210',
              gateToken: data.gate_token || 'VIGILE_AUTH_LMR_2026',
              githubRepoUrl: data.github_repo_url || '',
              socialLinks: data.social_links || {},
            }));
            cacheTimestamps.current.settings = Date.now();
          }
        }
      } catch (e) {
        console.warn('[Settings] Fetch error:', e);
      } finally {
        inFlightPromises.current.settings = null;
      }
    };

    inFlightPromises.current.settings = task();
    return inFlightPromises.current.settings;
  }, []);

  const fetchSettingsFromBackend = async (): Promise<boolean> => {
    try {
      const res = await fetch('/api/settings/public', { cache: 'no-store' });
      if (!res.ok) return false;
      const data = await res.json();
      if (data.success && data.settings) {
        setPlatformSettings((prev) => {
          const merged = normalizeSettingsBrand({ ...prev, ...data.settings });
          writeLocal(STORAGE_KEYS.SETTINGS, merged);
          return merged;
        });
        cacheTimestamps.current.settings = Date.now();
        return true;
      }
      return false;
    } catch {
      return false;
    }
  };

  const updatePlatformSettings = async (newSettings: Partial<PlatformSettings>) => {
    const previousSettings = platformSettings;
    const mergedSettings = normalizeSettingsBrand({ ...previousSettings, ...newSettings });

    // 1. Sauvegarde locale et mémoire immédiate
    setPlatformSettings(mergedSettings);
    writeLocal(STORAGE_KEYS.SETTINGS, mergedSettings);

    // 2. Sauvegarde authentifiée sur le serveur Express et disque data/settings.json
    try {
      const authHeaders = await getAuthHeaders(
        { 'Content-Type': 'application/json' },
        { requireAdminKey: true }
      );
      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        credentials: 'include',
        headers: authHeaders,
        body: JSON.stringify(mergedSettings),
      });
      if (!res.ok) {
        const errPayload = await res.json().catch(() => ({}));
        console.warn('[Settings Disk Save Warning]', errPayload?.error || res.status);
      }
    } catch (serverErr) {
      console.warn('[Settings Disk Save Warning]', serverErr);
    }

    // 3. Synchronisation optionnelle avec Supabase
    if (isSupabaseConfigured) {
      try {
        const dbRow: any = {
          id: 1,
          platform_name: mergedSettings.platformName,
          tagline: mergedSettings.tagline,
          logo_monogram: mergedSettings.logoMonogram,
          logo_url: mergedSettings.logoUrl,
          currency: mergedSettings.currency,
          infoline: mergedSettings.infoline,
          gate_token: mergedSettings.gateToken,
          github_repo_url: mergedSettings.githubRepoUrl,
          updated_at: new Date().toISOString(),
        };
        await supabase.from('platform_settings').upsert(dbRow, { onConflict: 'id' });
        setCloudSyncError(null);
        setIsCloudDbActive(true);
      } catch (sbErr) {
        console.warn('[Settings Supabase Sync Notice]', sbErr);
      }
    }

    cacheTimestamps.current.settings = Date.now();
    notifyCrossTabSync('settings');
  };

  // Connexion directe à Supabase en 1 clic
  const connectSupabaseDirectly = async (url: string, key: string) => {
    const cleanUrl = url.trim();
    const cleanKey = key.trim();

    try {
      const authHeaders = await getAuthHeaders(
        { 'Content-Type': 'application/json' },
        { requireAdminKey: true }
      );
      const res = await fetch('/api/admin/supabase-config', {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders,
        body: JSON.stringify({ supabaseUrl: cleanUrl, supabaseAnonKey: cleanKey }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Erreur enregistrement config');
      }

      // Reconfigure le client Supabase en mémoire
      configureSupabase(cleanUrl, cleanKey);
      setIsCloudDbActive(true);

      // Mesure de latence
      const diag = await testSupabaseConnection(cleanUrl, cleanKey);

      // Seeding des concerts initiaux si besoin
      await seedInitialEventsToSupabase();

      // Recharge tous les états
      await refreshEvents(true);
      await refreshArchives(true);
      await refreshPlatformSettings(true);

      notifyCrossTabSync();

      return {
        success: true,
        message: `Base Supabase connectée avec succès ! (${diag.latencyMs}ms)`,
        latencyMs: diag.latencyMs,
      };
    } catch (err: any) {
      return {
        success: false,
        message: err.message || 'Échec de connexion Supabase.',
      };
    }
  };

  // Chargement initial au montage de l'application
  useEffect(() => {
    refreshEvents();
    refreshArchives();
    refreshPlatformSettings();
  }, [refreshEvents, refreshArchives, refreshPlatformSettings]);

  // Synchronisation en direct multi-onglets (Lien externe <-> Aperçu Google AI Studio)
  useEffect(() => {
    // 1. BroadcastChannel inter-onglets (synchronisation instantanée < 50ms)
    let bc: BroadcastChannel | null = null;
    try {
      if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
        bc = new BroadcastChannel('lumareel_live_sync');
        bc.onmessage = (msg) => {
          if (msg.data?.type === 'DATA_CHANGED') {
            refreshEvents(true);
            refreshArchives(true);
            refreshPlatformSettings(true);
          }
        };
      }
    } catch {}

    // 1b. Same-tab Store <-> Admin live sync custom event
    const onStoreSyncEvent = () => {
      refreshEvents(true);
      refreshArchives(true);
      refreshPlatformSettings(true);
    };
    window.addEventListener('lumareel-store-sync', onStoreSyncEvent);

    // 2. Focus & Visibilité (rechargement automatique quand l'onglet redevient actif)
    const onWindowFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        refreshEvents(true);
        refreshArchives(true);
        refreshPlatformSettings(true);
      }
    };

    window.addEventListener('focus', onWindowFocusOrVisible);
    document.addEventListener('visibilitychange', onWindowFocusOrVisible);

    // 3. Polling en arrière-plan toutes les 3.5 secondes pour synchronisation en parallèle automatique
    const pollInterval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        refreshEvents();
        refreshPlatformSettings();
      }
    }, 3500);

    return () => {
      if (bc) bc.close();
      window.removeEventListener('lumareel-store-sync', onStoreSyncEvent);
      window.removeEventListener('focus', onWindowFocusOrVisible);
      document.removeEventListener('visibilitychange', onWindowFocusOrVisible);
      clearInterval(pollInterval);
    };
  }, [refreshEvents, refreshArchives, refreshPlatformSettings]);

  // Synchronisation des commandes & badges de nouveauté lorsque l'utilisateur connecté change
  useEffect(() => {
    setCustomerOrders([]);
    cacheTimestamps.current.orders = 0;
    if (currentUser?.id) {
      refreshCustomerOrders();
    }
    void refreshNoveltyBadges();
  }, [currentUser?.id, refreshCustomerOrders, refreshNoveltyBadges]);

  // Rafraîchissement régulier des badges de nouveauté réels
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void refreshNoveltyBadges();
      }
    };
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshNoveltyBadges();
      }
    }, 30000);
    return () => {
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(interval);
    };
  }, [refreshNoveltyBadges]);

  return (
    <AppContext.Provider
      value={{
        currentPage,
        previousPage,
        canGoBack,
        setCurrentPage,
        adminInitialSection,
        openAdminSection,
        goBack,
        hasEnteredPlatform,
        enterPlatform,
        currentUser,
        setCurrentUser,
        selectedEventSlug,
        setSelectedEventSlug,
        selectedArchiveId,
        setSelectedArchiveId,
        selectedMediaId,
        setSelectedMediaId,
        selectedMemoryAlbumId,
        setSelectedMemoryAlbumId,
        selectedDiscoverItem,
        setSelectedDiscoverItem,
        rewardsSubSection,
        setRewardsSubSection,
        backstageRoute,
        setBackstageRoute,
        souvenirRoute,
        setSouvenirRoute,
        noveltyBadges,
        refreshNoveltyBadges,
        markSectionSeen,
        navigateToNotification,
        news,
        events,
        featuredEvent,
        saveEvent,
        deleteEvent,
        archives,
        saveArchive,
        deleteArchive,
        refreshArchives,
        refreshEvents,
        customerOrders,
        refreshCustomerOrders,
        addLocalOrder,
        isAuthModalOpen,
        setIsAuthModalOpen,
        checkoutEvent,
        setCheckoutEvent,
        checkoutFlashOffer,
        setCheckoutFlashOffer,
        searchQuery,
        setSearchQuery,
        toast,
        showToast,
        platformSettings,
        updatePlatformSettings,
        language,
        setLanguage,
        t,
        theme,
        setTheme,
        toggleTheme,
        favoriteEventIds,
        toggleFavoriteEvent,
        isFavoriteEvent,
        isLoadingEvents,
        isLoadingOrders,
        isCloudDbActive,
        cloudSyncError,
        connectSupabaseDirectly,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) throw new Error('useApp must be used within an AppProvider');
  return context;
};
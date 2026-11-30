import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Camera,
  ExternalLink,
  Film,
  Inbox,
  Layers,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { supabase } from '../lib/supabaseClient';
import { PageView, useApp } from '../context/AppContext';
import { BackstageSection } from './admin/views/club/BackstageSection';
import { SouvenirsSection } from './admin/views/club/SouvenirsSection';
import { CollectionsSection } from './admin/views/club/CollectionsSection';
import { ReceptionSection } from './admin/views/club/ReceptionSection';
import {
  BackstageVideo,
  ClubAdminTab,
  ClubEventOption,
  EditorialCollection,
  MemberLookup,
  MomentAlbum,
  MomentPhoto,
  ReceptionMessage,
  getSignedMediaUrls,
  isMessageUnread,
} from './admin/views/club/types';

export interface ClubAdminDashboardProps {
  onUnreadCountChange?: (count: number) => void;
}

export const ClubAdminDashboard: React.FC<ClubAdminDashboardProps> = ({
  onUnreadCountChange,
}) => {
  const { events: appEvents, showToast, setCurrentPage } = useApp();

  const [activeTab, setActiveTab] = useState<ClubAdminTab>('backstage');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [dbEvents, setDbEvents] = useState<ClubEventOption[]>([]);
  const [videos, setVideos] = useState<BackstageVideo[]>([]);
  const [albums, setAlbums] = useState<MomentAlbum[]>([]);
  const [photos, setPhotos] = useState<MomentPhoto[]>([]);
  const [collections, setCollections] = useState<EditorialCollection[]>([]);
  const [messages, setMessages] = useState<ReceptionMessage[]>([]);
  const [memberMap, setMemberMap] = useState<Record<string, MemberLookup>>({});
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({});

  const mergedEvents = useMemo<ClubEventOption[]>(() => {
    const byId = new Map<string, ClubEventOption>();
    dbEvents.forEach((ev) => byId.set(ev.id, ev));
    appEvents.forEach((ev) => {
      if (!byId.has(ev.id)) {
        byId.set(ev.id, {
          id: ev.id,
          title: ev.title,
          date: ev.date || null,
          venue: ev.venue || null,
          artist: ev.artist || null,
        });
      }
    });
    return Array.from(byId.values());
  }, [dbEvents, appEvents]);

  const unreadCount = useMemo(
    () => messages.filter(isMessageUnread).length,
    [messages]
  );

  useEffect(() => {
    onUnreadCountChange?.(unreadCount);
  }, [unreadCount, onUnreadCountChange]);

  const loadWorkspaceData = useCallback(async (isSilentRefresh = false) => {
    if (!supabase) {
      setLoadError('Connexion Supabase non configurée.');
      setLoading(false);
      return;
    }

    if (isSilentRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setLoadError(null);

    try {
      const [
        eventsRes,
        mediaRes,
        albumsRes,
        photosRes,
        collectionsRes,
        suggestionsRes,
      ] = await Promise.all([
        supabase
          .from('events')
          .select('id, title, artist, date, venue')
          .order('created_at', { ascending: false }),
        supabase
          .from('club_backstage_media')
          .select('*')
          .order('created_at', { ascending: false }),
        supabase
          .from('club_moment_albums')
          .select('*')
          .order('created_at', { ascending: false }),
        supabase
          .from('club_moment_media')
          .select('*')
          .order('sort_order', { ascending: true }),
        supabase
          .from('club_backstage_collections')
          .select('*')
          .order('sort_order', { ascending: true }),
        supabase
          .from('club_suggestions')
          .select('*')
          .order('created_at', { ascending: false }),
      ]);

      const nextEvents = (eventsRes.data || []) as ClubEventOption[];
      const allMedia = (mediaRes.data || []) as BackstageVideo[];
      const nextVideos = allMedia.filter(
        (item) => item.media_type === 'video' || !item.media_type
      );
      const nextAlbums = (albumsRes.data || []) as MomentAlbum[];
      const nextPhotos = (photosRes.data || []) as MomentPhoto[];
      const nextCollections = (collectionsRes.data || []) as EditorialCollection[];
      const nextMessages = (suggestionsRes.data || []) as ReceptionMessage[];

      setDbEvents(nextEvents);
      setVideos(nextVideos);
      setAlbums(nextAlbums);
      setPhotos(nextPhotos);
      setCollections(nextCollections);
      setMessages(nextMessages);

      const userIds = Array.from(
        new Set(
          nextMessages
            .map((m) => m.user_id)
            .filter((id): id is string => typeof id === 'string' && id.length > 0)
        )
      );

      if (userIds.length > 0) {
        try {
          const { data: profiles } = await supabase
            .from('profiles')
            .select('id, full_name, name, email')
            .in('id', userIds);

          if (Array.isArray(profiles) && profiles.length > 0) {
            const lookup: Record<string, MemberLookup> = {};
            profiles.forEach((p: Record<string, unknown>) => {
              const id = String(p.id || '');
              if (!id) return;
              const name =
                String(p.full_name || p.name || '').trim() ||
                (p.email
                  ? String(p.email).split('@')[0]
                  : `Membre #${id.slice(0, 8).toUpperCase()}`);
              lookup[id] = {
                id,
                name,
                email: p.email ? String(p.email) : undefined,
              };
            });
            setMemberMap(lookup);
          }
        } catch {
          // Optional lookup fallback
        }
      }

      const allStoragePaths: Array<string | null | undefined> = [
        ...nextVideos.flatMap((v) => [v.storage_path, v.thumbnail_path]),
        ...nextAlbums.map((a) => a.cover_path),
        ...nextPhotos.map((p) => p.storage_path),
        ...nextCollections.map((c) => c.cover_path),
      ];
      const signed = await getSignedMediaUrls(allStoragePaths);
      setSignedUrls(signed);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Impossible de charger les données Club, Communauté & Backstage.'
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadWorkspaceData(false);
  }, [loadWorkspaceData]);

  useEffect(() => {
    if (!supabase) return;
    const channel = supabase
      .channel('club-admin-dashboard-reception-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'club_suggestions' },
        () => {
          loadWorkspaceData(true);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [loadWorkspaceData]);

  const handleNotify = useCallback(
    (message: string, type: 'success' | 'error' | 'info' = 'info') => {
      showToast(message, type);
    },
    [showToast]
  );

  const publicLinkMeta: Record<ClubAdminTab, { label: string; page: PageView }> = {
    backstage: { label: 'Voir Backstage public', page: 'backstage' },
    souvenirs: { label: 'Voir Souvenirs publics', page: 'memories' },
    collections: { label: 'Voir Souvenirs publics', page: 'memories' },
    reception: { label: 'Voir espace membres', page: 'suggestions' },
  };

  const tabs: Array<{
    id: ClubAdminTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    { id: 'backstage', label: 'Backstage', icon: Film },
    { id: 'souvenirs', label: 'Souvenirs & Albums', icon: Camera },
    { id: 'collections', label: 'Collections', icon: Layers },
    { id: 'reception', label: 'Réception', icon: Inbox, badge: unreadCount },
  ];

  const activePublicLink = publicLinkMeta[activeTab];

  return (
    <div className="space-y-6">
      {/* Workspace Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-5">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#D4AF37]">
            Club & Fidélité · Gestion des contenus membres
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-white">
            Club, Communauté & Backstage
          </h1>
          <p className="text-sm text-[#a3a3a3]">
            Publiez vos vidéos Backstage, gérez vos albums Souvenirs, organisez vos collections et répondez à vos membres.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setCurrentPage(activePublicLink.page)}
            className="inline-flex items-center justify-center gap-2 rounded-md border border-white/15 bg-[#121212] px-3.5 py-2 text-xs font-medium text-white transition hover:border-white/30 hover:bg-[#1a1a1a] whitespace-nowrap shrink-0"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            {activePublicLink.label}
          </button>

          <button
            type="button"
            disabled={refreshing || loading}
            onClick={() => loadWorkspaceData(true)}
            className="inline-flex items-center justify-center gap-2 rounded-md border border-white/15 bg-[#121212] px-3.5 py-2 text-xs font-medium text-white transition hover:border-white/30 hover:bg-[#1a1a1a] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Actualiser
          </button>
        </div>
      </div>

      {/* Internal Section Navigation */}
      <nav
        aria-label="Navigation Club, Communauté & Backstage"
        className="flex flex-wrap items-center gap-2 border-b border-white/10 pb-4"
      >
        {tabs.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          const showUnreadBadge = item.id === 'reception' && (item.badge ?? 0) > 0;

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`inline-flex items-center gap-2 rounded-md px-4 py-2 text-xs font-semibold transition whitespace-nowrap shrink-0 ${
                isActive
                  ? 'bg-white text-black'
                  : 'border border-white/10 bg-[#0d0d0d] text-[#a3a3a3] hover:border-white/25 hover:text-white'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{item.label}</span>
              {showUnreadBadge && (
                <span
                  aria-label={`${item.badge} messages non lus`}
                  className={`inline-flex min-w-[1.25rem] items-center justify-center rounded px-1.5 py-0.5 text-[11px] font-bold tabular-nums leading-none ${
                    isActive ? 'bg-black text-[#D4AF37]' : 'bg-[#D4AF37] text-black'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Error state */}
      {loadError && (
        <div className="flex items-start gap-2.5 rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-xs text-red-200">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-400" />
          <div className="space-y-1">
            <p className="font-medium text-red-100">Erreur de chargement</p>
            <p>{loadError}</p>
          </div>
        </div>
      )}

      {/* Content Area */}
      {loading ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-white/10 bg-[#0b0b0b] py-16">
          <Loader2 className="h-6 w-6 animate-spin text-[#D4AF37]" />
          <p className="text-xs text-[#a3a3a3]">Chargement de l’espace Club & Backstage…</p>
        </div>
      ) : (
        <div>
          {activeTab === 'backstage' && (
            <BackstageSection
              videos={videos}
              events={mergedEvents}
              signedUrls={signedUrls}
              onRefresh={() => loadWorkspaceData(true)}
              onNotify={handleNotify}
            />
          )}

          {activeTab === 'souvenirs' && (
            <SouvenirsSection
              albums={albums}
              photos={photos}
              events={mergedEvents}
              signedUrls={signedUrls}
              onRefresh={() => loadWorkspaceData(true)}
              onNotify={handleNotify}
            />
          )}

          {activeTab === 'collections' && (
            <CollectionsSection
              collections={collections}
              albums={albums}
              photos={photos}
              videos={videos}
              signedUrls={signedUrls}
              onRefresh={() => loadWorkspaceData(true)}
              onNotify={handleNotify}
            />
          )}

          {activeTab === 'reception' && (
            <ReceptionSection
              messages={messages}
              memberMap={memberMap}
              onRefresh={() => loadWorkspaceData(true)}
              onNotify={handleNotify}
            />
          )}
        </div>
      )}
    </div>
  );
};

export default ClubAdminDashboard;

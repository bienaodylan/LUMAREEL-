import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabaseClient';
import {
  BackstageVideo,
  PublishStatus,
  getSignedMediaUrls,
  removeClubStorageFile,
  uploadClubFile,
} from '../components/admin/views/club/types';

export interface SaveBackstageVideoInput {
  id?: string | null;
  title: string;
  description?: string;
  artist_name?: string;
  event_id?: string;
  duration?: string;
  videoFile?: File | null;
  thumbnailFile?: File | null;
  existingVideoPath?: string | null;
  existingExternalUrl?: string | null;
  existingThumbPath?: string | null;
  status: PublishStatus;
  onVideoProgress?: (percent: number) => void;
  onThumbProgress?: (percent: number) => void;
}

export interface UseBackstageVideosOptions {
  initialVideos?: BackstageVideo[];
  initialSignedUrls?: Record<string, string>;
  onMutated?: () => Promise<void> | void;
}

export interface UseBackstageVideosReturn {
  videos: BackstageVideo[];
  signedUrls: Record<string, string>;
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  busyId: string | null;
  counts: {
    all: number;
    draft: number;
    published: number;
    archived: number;
  };
  refresh: (silent?: boolean) => Promise<void>;
  saveVideo: (input: SaveBackstageVideoInput) => Promise<{ ok: boolean; error?: string }>;
  updateVideoStatus: (
    video: BackstageVideo,
    nextStatus: PublishStatus
  ) => Promise<{ ok: boolean; error?: string }>;
  deleteVideo: (video: BackstageVideo) => Promise<{ ok: boolean; error?: string }>;
}

const BACKSTAGE_TABLE = 'club_backstage_media';

export function useBackstageVideos(
  options: UseBackstageVideosOptions = {}
): UseBackstageVideosReturn {
  const { initialVideos, initialSignedUrls, onMutated } = options;

  const [videos, setVideos] = useState<BackstageVideo[]>(initialVideos ?? []);
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>(initialSignedUrls ?? {});
  const [loading, setLoading] = useState<boolean>(!initialVideos);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Sync external parent refresh updates cleanly when provided
  useEffect(() => {
    if (initialVideos) {
      setVideos(initialVideos);
      setLoading(false);
    }
  }, [initialVideos]);

  useEffect(() => {
    if (initialSignedUrls) {
      setSignedUrls((prev) => ({ ...prev, ...initialSignedUrls }));
    }
  }, [initialSignedUrls]);

  const fetchVideos = useCallback(async (silent = false) => {
    if (!supabase) {
      setError('Connexion Supabase indisponible.');
      setLoading(false);
      return;
    }

    if (silent) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);

    try {
      const { data, error: fetchError } = await supabase
        .from(BACKSTAGE_TABLE)
        .select('*')
        .order('created_at', { ascending: false });

      if (fetchError) throw fetchError;

      const rows = ((data || []) as BackstageVideo[]).filter(
        (item) => item.media_type === 'video' || !item.media_type
      );
      setVideos(rows);

      const storagePaths = rows.flatMap((v) => [v.storage_path, v.thumbnail_path]);
      const signed = await getSignedMediaUrls(storagePaths);
      setSignedUrls((prev) => ({ ...prev, ...signed }));
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Impossible de charger les vidéos Backstage depuis la base de données.'
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  // Fetch on mount when not pre-hydrated by parent
  useEffect(() => {
    if (!initialVideos) {
      void fetchVideos(false);
    }
  }, [initialVideos, fetchVideos]);

  // Real-time subscription to club_backstage_media table
  useEffect(() => {
    if (!supabase) return;
    const channel = supabase
      .channel('club-admin-backstage-videos-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: BACKSTAGE_TABLE },
        () => {
          void fetchVideos(true);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [fetchVideos]);

  const counts = useMemo(
    () => ({
      all: videos.length,
      draft: videos.filter((v) => v.status === 'draft').length,
      published: videos.filter((v) => v.status === 'published').length,
      archived: videos.filter((v) => v.status === 'archived').length,
    }),
    [videos]
  );

  const saveVideo = useCallback(
    async (input: SaveBackstageVideoInput): Promise<{ ok: boolean; error?: string }> => {
      if (!supabase) {
        return { ok: false, error: 'Connexion à la base de données indisponible.' };
      }

      const trimmedTitle = input.title.trim();
      if (!trimmedTitle) {
        return { ok: false, error: 'Veuillez renseigner un titre pour cette vidéo.' };
      }

      const hasSource = Boolean(
        input.videoFile || input.existingVideoPath || input.existingExternalUrl
      );
      if (!hasSource) {
        return { ok: false, error: 'Veuillez importer un fichier vidéo avant d’enregistrer.' };
      }

      try {
        let storagePath = input.existingVideoPath ?? null;
        let thumbnailPath = input.existingThumbPath ?? null;

        if (input.videoFile) {
          const uploadedVideo = await uploadClubFile(
            input.videoFile,
            'backstage/videos',
            input.onVideoProgress
          );
          if (uploadedVideo.error) {
            return { ok: false, error: uploadedVideo.error };
          }
          storagePath = uploadedVideo.path;
        }

        if (input.thumbnailFile) {
          const uploadedThumb = await uploadClubFile(
            input.thumbnailFile,
            'backstage/thumbnails',
            input.onThumbProgress
          );
          if (!uploadedThumb.error && uploadedThumb.path) {
            thumbnailPath = uploadedThumb.path;
          }
        }

        const nowIso = new Date().toISOString();
        const payload = {
          title: trimmedTitle,
          description: input.description?.trim() || null,
          category: 'backstage',
          media_type: 'video' as const,
          storage_path: storagePath,
          thumbnail_path: thumbnailPath,
          external_url: storagePath ? null : input.existingExternalUrl ?? null,
          duration: input.duration?.trim() || null,
          artist_name: input.artist_name?.trim() || null,
          event_id: input.event_id || null,
          access_tier: 'free',
          status: input.status,
          published_at: input.status === 'published' ? nowIso : null,
          updated_at: nowIso,
        };

        if (input.id) {
          const { error: updateError } = await supabase
            .from(BACKSTAGE_TABLE)
            .update(payload)
            .eq('id', input.id);
          if (updateError) throw updateError;
        } else {
          const { error: insertError } = await supabase.from(BACKSTAGE_TABLE).insert(payload);
          if (insertError) throw insertError;
        }

        await fetchVideos(true);
        await onMutated?.();
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : 'Impossible d’enregistrer cette vidéo Backstage.',
        };
      }
    },
    [fetchVideos, onMutated]
  );

  const updateVideoStatus = useCallback(
    async (
      video: BackstageVideo,
      nextStatus: PublishStatus
    ): Promise<{ ok: boolean; error?: string }> => {
      if (!supabase) {
        return { ok: false, error: 'Connexion à la base de données indisponible.' };
      }
      if (video.status === nextStatus) {
        return { ok: true };
      }

      const previousVideos = videos;
      const nowIso = new Date().toISOString();
      const nextPublishedAt =
        nextStatus === 'published' ? video.published_at || nowIso : video.published_at || null;

      // Optimistic status update for crisp UI responsiveness
      setBusyId(video.id);
      setVideos((prev) =>
        prev.map((item) =>
          item.id === video.id
            ? {
                ...item,
                status: nextStatus,
                published_at: nextPublishedAt,
                updated_at: nowIso,
              }
            : item
        )
      );

      try {
        const { error: updateError } = await supabase
          .from(BACKSTAGE_TABLE)
          .update({
            status: nextStatus,
            published_at: nextPublishedAt,
            updated_at: nowIso,
          })
          .eq('id', video.id);

        if (updateError) throw updateError;

        await onMutated?.();
        return { ok: true };
      } catch (err) {
        // Roll back on failure
        setVideos(previousVideos);
        return {
          ok: false,
          error:
            err instanceof Error ? err.message : 'Impossible de mettre à jour le statut.',
        };
      } finally {
        setBusyId(null);
      }
    },
    [videos, onMutated]
  );

  const deleteVideo = useCallback(
    async (video: BackstageVideo): Promise<{ ok: boolean; error?: string }> => {
      if (!supabase) {
        return { ok: false, error: 'Connexion à la base de données indisponible.' };
      }

      setBusyId(video.id);
      try {
        const { error: deleteError } = await supabase
          .from(BACKSTAGE_TABLE)
          .delete()
          .eq('id', video.id);
        if (deleteError) throw deleteError;

        // Clean up associated files from Supabase Storage
        if (video.storage_path) await removeClubStorageFile(video.storage_path);
        if (video.thumbnail_path) await removeClubStorageFile(video.thumbnail_path);

        setVideos((prev) => prev.filter((item) => item.id !== video.id));
        await onMutated?.();
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error:
            err instanceof Error ? err.message : 'Impossible de supprimer cette vidéo.',
        };
      } finally {
        setBusyId(null);
      }
    },
    [onMutated]
  );

  return {
    videos,
    signedUrls,
    loading,
    refreshing,
    error,
    busyId,
    counts,
    refresh: fetchVideos,
    saveVideo,
    updateVideoStatus,
    deleteVideo,
  };
}

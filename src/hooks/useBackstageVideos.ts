import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabaseClient';
import {
  BackstageVideo,
  PublishStatus,
  getSignedMediaUrls,
  resilientSupabaseWrite,
  uploadClubFile,
} from '../components/admin/views/club/types';

export interface SaveBackstageVideoInput {
  id?: string | null;
  title: string;
  description?: string;
  artist_name?: string;
  event_id?: string;
  duration?: string;
  sort_order?: number;
  visibility?: string;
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
  saveVideo: (
    input: SaveBackstageVideoInput
  ) => Promise<{ ok: boolean; id?: string; error?: string }>;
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

      const rows = ((data || []) as BackstageVideo[])
        .filter((item) => item.media_type === 'video' || !item.media_type)
        .sort((a, b) => {
          const ao = Number(a.sort_order ?? 0);
          const bo = Number(b.sort_order ?? 0);
          if (ao !== bo) return ao - bo;
          return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
        });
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

  useEffect(() => {
    if (!initialVideos) {
      void fetchVideos(false);
    }
  }, [initialVideos, fetchVideos]);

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
    async (
      input: SaveBackstageVideoInput
    ): Promise<{ ok: boolean; id?: string; error?: string }> => {
      if (!supabase) {
        return { ok: false, error: 'Connexion à la base de données indisponible.' };
      }

      const trimmedTitle = input.title.trim();
      if (!trimmedTitle) {
        return { ok: false, error: 'Veuillez renseigner un titre pour cette vidéo.' };
      }

      const trimmedExternalUrl = (input.existingExternalUrl || '').trim() || null;
      const hasSource = Boolean(input.videoFile || input.existingVideoPath || trimmedExternalUrl);
      if (!hasSource) {
        return {
          ok: false,
          error: 'Veuillez importer un fichier vidéo ou renseigner un lien vidéo externe.',
        };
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
        const basePayload = {
          title: trimmedTitle,
          description: input.description?.trim() || null,
          category: 'backstage',
          media_type: 'video' as const,
          storage_path: storagePath,
          thumbnail_path: thumbnailPath,
          external_url: storagePath ? trimmedExternalUrl : trimmedExternalUrl,
          duration: input.duration?.trim() || null,
          artist_name: input.artist_name?.trim() || null,
          event_id: input.event_id || null,
          access_tier: input.visibility === 'members' ? 'club' : 'free',
          status: input.status,
          published_at: input.status === 'published' ? nowIso : null,
          updated_at: nowIso,
        };

        const fullPayload = {
          ...basePayload,
          sort_order: Number.isFinite(Number(input.sort_order)) ? Number(input.sort_order) : 0,
          visibility: input.visibility === 'members' ? 'members' : 'public',
        };

        let savedId = input.id || undefined;
        if (input.id) {
          const { data, error: updateError } = await resilientSupabaseWrite<{ id: string }>(
            async (useBaseOnly) =>
              supabase
                .from(BACKSTAGE_TABLE)
                .update(useBaseOnly ? basePayload : fullPayload)
                .eq('id', input.id!)
                .select('id')
                .single()
          );
          if (updateError) throw updateError;
          if (data?.id) savedId = String(data.id);
        } else {
          const { data, error: insertError } = await resilientSupabaseWrite<{ id: string }>(
            async (useBaseOnly) =>
              supabase
                .from(BACKSTAGE_TABLE)
                .insert(useBaseOnly ? basePayload : fullPayload)
                .select('id')
                .single()
          );
          if (insertError) throw insertError;
          if (data?.id) savedId = String(data.id);
        }

        await fetchVideos(true);
        await onMutated?.();
        return { ok: true, id: savedId };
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

        // Ne jamais supprimer physiquement les fichiers partagés de la médiathèque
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

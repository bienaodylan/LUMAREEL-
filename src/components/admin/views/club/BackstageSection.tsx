import React, { useEffect, useMemo, useState } from 'react';
import {
  Film,
  Plus,
  Search,
  Eye,
  Pencil,
  Archive,
  Trash2,
  CheckCircle2,
  X,
  Play,
  RotateCcw,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import { supabase } from '../../../../lib/supabaseClient';
import { SingleMediaDropzone } from './MediaDropzone';
import {
  BackstageVideo,
  ClubEventOption,
  PublishStatus,
  STATUS_LABELS,
  extractVideoMetadata,
  formatFrDate,
  removeClubStorageFile,
  resolveMediaUrl,
  uploadClubFile,
} from './types';

interface BackstageSectionProps {
  videos: BackstageVideo[];
  events: ClubEventOption[];
  signedUrls: Record<string, string>;
  onRefresh: () => Promise<void>;
  onNotify: (message: string, type?: 'success' | 'error' | 'info') => void;
}

type StatusFilter = 'all' | PublishStatus;

interface VideoFormState {
  id: string | null;
  title: string;
  description: string;
  artist_name: string;
  event_id: string;
  duration: string;
  existingVideoPath: string | null;
  existingExternalUrl: string | null;
  existingThumbPath: string | null;
}

const EMPTY_FORM: VideoFormState = {
  id: null,
  title: '',
  description: '',
  artist_name: '',
  event_id: '',
  duration: '',
  existingVideoPath: null,
  existingExternalUrl: null,
  existingThumbPath: null,
};

export const BackstageSection: React.FC<BackstageSectionProps> = ({
  videos,
  events,
  signedUrls,
  onRefresh,
  onNotify,
}) => {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Create / Edit modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [form, setForm] = useState<VideoFormState>(EMPTY_FORM);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [thumbFile, setThumbFile] = useState<File | null>(null);
  const [autoThumbPreview, setAutoThumbPreview] = useState<string | null>(null);
  const [videoUploadProgress, setVideoUploadProgress] = useState<number | null>(null);
  const [thumbUploadProgress, setThumbUploadProgress] = useState<number | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [savingTarget, setSavingTarget] = useState<'draft' | 'published' | null>(null);

  // Preview modal state
  const [previewItem, setPreviewItem] = useState<{
    title: string;
    description: string;
    artistName: string;
    eventTitle: string;
    duration: string;
    videoUrl: string | null;
    posterUrl: string | null;
    statusLabel: string;
  } | null>(null);
  const [previewBlobUrl, setPreviewBlobUrl] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (autoThumbPreview) URL.revokeObjectURL(autoThumbPreview);
    };
  }, [autoThumbPreview]);

  useEffect(() => {
    return () => {
      if (previewBlobUrl) URL.revokeObjectURL(previewBlobUrl);
    };
  }, [previewBlobUrl]);

  const eventMap = useMemo(() => {
    const map: Record<string, ClubEventOption> = {};
    events.forEach((ev) => {
      map[ev.id] = ev;
    });
    return map;
  }, [events]);

  const counts = useMemo(() => {
    return {
      all: videos.length,
      published: videos.filter((v) => v.status === 'published').length,
      draft: videos.filter((v) => v.status === 'draft').length,
      archived: videos.filter((v) => v.status === 'archived').length,
    };
  }, [videos]);

  const filteredVideos = useMemo(() => {
    const q = search.trim().toLowerCase();
    return videos.filter((v) => {
      if (statusFilter !== 'all' && v.status !== statusFilter) return false;
      if (!q) return true;
      const evTitle = v.event_id ? eventMap[v.event_id]?.title || '' : '';
      return (
        v.title.toLowerCase().includes(q) ||
        (v.artist_name || '').toLowerCase().includes(q) ||
        (v.description || '').toLowerCase().includes(q) ||
        evTitle.toLowerCase().includes(q)
      );
    });
  }, [videos, statusFilter, search, eventMap]);

  const resetModal = () => {
    setForm(EMPTY_FORM);
    setVideoFile(null);
    setThumbFile(null);
    if (autoThumbPreview) {
      URL.revokeObjectURL(autoThumbPreview);
      setAutoThumbPreview(null);
    }
    setVideoUploadProgress(null);
    setThumbUploadProgress(null);
    setFormError(null);
    setSavingTarget(null);
  };

  const openCreateModal = () => {
    resetModal();
    setIsModalOpen(true);
  };

  const openEditModal = (video: BackstageVideo) => {
    resetModal();
    setForm({
      id: video.id,
      title: video.title || '',
      description: video.description || '',
      artist_name: video.artist_name || '',
      event_id: video.event_id || '',
      duration: video.duration || '',
      existingVideoPath: video.storage_path || null,
      existingExternalUrl: video.external_url || null,
      existingThumbPath: video.thumbnail_path || null,
    });
    setIsModalOpen(true);
  };

  const handleVideoFileSelected = async (file: File | null) => {
    setVideoFile(file);
    setFormError(null);
    setVideoUploadProgress(null);

    if (!file) return;

    const meta = await extractVideoMetadata(file);
    if (meta.duration) {
      setForm((prev) => ({ ...prev, duration: meta.duration }));
    }
    if (meta.thumbnailFile && !thumbFile) {
      setThumbFile(meta.thumbnailFile);
      if (autoThumbPreview) URL.revokeObjectURL(autoThumbPreview);
      setAutoThumbPreview(meta.previewThumbUrl);
    }
    if (!form.title.trim()) {
      const cleanedName = file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim();
      if (cleanedName) {
        setForm((prev) => (prev.title.trim() ? prev : { ...prev, title: cleanedName }));
      }
    }
  };

  const openPreviewFromRow = (video: BackstageVideo) => {
    if (previewBlobUrl) {
      URL.revokeObjectURL(previewBlobUrl);
      setPreviewBlobUrl(null);
    }
    const videoUrl =
      resolveMediaUrl(video.storage_path, signedUrls) || video.external_url || null;
    const posterUrl = resolveMediaUrl(video.thumbnail_path, signedUrls);
    setPreviewItem({
      title: video.title,
      description: video.description || '',
      artistName: video.artist_name || '',
      eventTitle: video.event_id ? eventMap[video.event_id]?.title || '' : '',
      duration: video.duration || '',
      videoUrl,
      posterUrl,
      statusLabel: STATUS_LABELS[video.status] || video.status,
    });
  };

  const openPreviewFromForm = () => {
    if (previewBlobUrl) {
      URL.revokeObjectURL(previewBlobUrl);
      setPreviewBlobUrl(null);
    }
    let videoUrl: string | null = null;
    if (videoFile) {
      const localUrl = URL.createObjectURL(videoFile);
      setPreviewBlobUrl(localUrl);
      videoUrl = localUrl;
    } else {
      videoUrl =
        resolveMediaUrl(form.existingVideoPath, signedUrls) || form.existingExternalUrl || null;
    }

    const posterUrl = thumbFile
      ? autoThumbPreview || URL.createObjectURL(thumbFile)
      : resolveMediaUrl(form.existingThumbPath, signedUrls);

    setPreviewItem({
      title: form.title.trim() || 'Aperçu de la vidéo Backstage',
      description: form.description.trim(),
      artistName: form.artist_name.trim(),
      eventTitle: form.event_id ? eventMap[form.event_id]?.title || '' : '',
      duration: form.duration.trim(),
      videoUrl,
      posterUrl,
      statusLabel: 'Aperçu avant publication',
    });
  };

  const handleSave = async (targetStatus: 'draft' | 'published') => {
    if (!supabase) {
      setFormError('Connexion à la base de données indisponible.');
      return;
    }
    if (!form.title.trim()) {
      setFormError('Veuillez renseigner un titre pour cette vidéo.');
      return;
    }
    const hasVideoSource = Boolean(
      videoFile || form.existingVideoPath || form.existingExternalUrl
    );
    if (!hasVideoSource) {
      setFormError('Veuillez importer un fichier vidéo avant d’enregistrer.');
      return;
    }

    setFormError(null);
    setSavingTarget(targetStatus);

    try {
      let storagePath = form.existingVideoPath;
      let thumbnailPath = form.existingThumbPath;

      if (videoFile) {
        const uploaded = await uploadClubFile(videoFile, 'backstage/videos', (p) =>
          setVideoUploadProgress(p)
        );
        if (uploaded.error) {
          setFormError(uploaded.error);
          setSavingTarget(null);
          return;
        }
        storagePath = uploaded.path;
      }

      if (thumbFile) {
        const uploadedThumb = await uploadClubFile(thumbFile, 'backstage/thumbnails', (p) =>
          setThumbUploadProgress(p)
        );
        if (!uploadedThumb.error && uploadedThumb.path) {
          thumbnailPath = uploadedThumb.path;
        }
      }

      const nowIso = new Date().toISOString();
      const payload = {
        title: form.title.trim(),
        description: form.description.trim() || null,
        category: 'backstage',
        media_type: 'video',
        storage_path: storagePath,
        thumbnail_path: thumbnailPath,
        external_url: storagePath ? null : form.existingExternalUrl,
        duration: form.duration.trim() || null,
        artist_name: form.artist_name.trim() || null,
        event_id: form.event_id || null,
        access_tier: 'free',
        status: targetStatus,
        published_at: targetStatus === 'published' ? nowIso : null,
        updated_at: nowIso,
      };

      if (form.id) {
        const { error } = await supabase
          .from('club_backstage_media')
          .update(payload)
          .eq('id', form.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('club_backstage_media').insert(payload);
        if (error) throw error;
      }

      await onRefresh();
      setIsModalOpen(false);
      resetModal();
      onNotify(
        targetStatus === 'published'
          ? 'La vidéo est désormais publiée dans l’espace Backstage.'
          : 'La vidéo a été enregistrée en brouillon.',
        'success'
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Impossible d’enregistrer cette vidéo Backstage.';
      setFormError(msg);
      setSavingTarget(null);
    }
  };

  const handleStatusChange = async (video: BackstageVideo, nextStatus: PublishStatus) => {
    if (!supabase) return;
    setBusyId(video.id);
    try {
      const nowIso = new Date().toISOString();
      const { error } = await supabase
        .from('club_backstage_media')
        .update({
          status: nextStatus,
          published_at: nextStatus === 'published' ? video.published_at || nowIso : video.published_at,
          updated_at: nowIso,
        })
        .eq('id', video.id);
      if (error) throw error;
      await onRefresh();
      const label =
        nextStatus === 'published'
          ? 'Vidéo publiée dans Backstage.'
          : nextStatus === 'draft'
            ? 'Vidéo dépubliée et replacée en brouillon.'
            : 'Vidéo archivée.';
      onNotify(label, 'success');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Impossible de mettre à jour le statut.',
        'error'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (video: BackstageVideo) => {
    if (!supabase) return;
    setBusyId(video.id);
    try {
      const { error } = await supabase.from('club_backstage_media').delete().eq('id', video.id);
      if (error) throw error;
      if (video.storage_path) await removeClubStorageFile(video.storage_path);
      if (video.thumbnail_path) await removeClubStorageFile(video.thumbnail_path);
      setConfirmDeleteId(null);
      await onRefresh();
      onNotify('Vidéo Backstage supprimée.', 'success');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Impossible de supprimer cette vidéo.',
        'error'
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & primary CTA */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold text-white tracking-tight">
            Backstage — Vidéos membres
          </h2>
          <p className="text-sm text-[#a3a3a3]">
            Toute vidéo publiée ici apparaît directement dans la rubrique Backstage de l’espace membre LUMAREEL.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center justify-center gap-2 rounded-md bg-[#D4AF37] px-4 py-2.5 text-xs font-semibold text-black transition hover:bg-[#e3c04f] whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          Nouvelle vidéo Backstage
        </button>
      </div>

      {/* Filter bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-white/10 pb-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: 'Tous', count: counts.all },
              { id: 'published', label: 'Publiés', count: counts.published },
              { id: 'draft', label: 'Brouillons', count: counts.draft },
              { id: 'archived', label: 'Archivés', count: counts.archived },
            ] as const
          ).map((tab) => {
            const active = statusFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-xs font-medium transition whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white text-black'
                    : 'border border-white/10 bg-[#0d0d0d] text-[#a3a3a3] hover:border-white/25 hover:text-white'
                }`}
              >
                <span>{tab.label}</span>
                <span className={`tabular-nums ${active ? 'text-black/70' : 'text-[#737373]'}`}>
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full md:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#737373]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher une vidéo, un artiste…"
            className="w-full rounded-md border border-white/10 bg-[#0c0c0c] py-2 pl-9 pr-3 text-xs text-white placeholder-[#737373] focus:border-[#D4AF37]/60 focus:outline-none"
          />
        </div>
      </div>

      {/* Videos list */}
      {filteredVideos.length === 0 ? (
        <div className="rounded-lg border border-white/10 bg-[#0b0b0b] p-10 text-center space-y-3">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-lg border border-white/10 bg-[#141414] text-[#a3a3a3]">
            <Film className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-medium text-white">
              {videos.length === 0
                ? 'Aucune vidéo Backstage pour le moment'
                : 'Aucune vidéo ne correspond à votre filtre'}
            </p>
            <p className="text-xs text-[#737373]">
              {videos.length === 0
                ? 'Importez votre première vidéo pour alimenter l’espace Backstage des membres.'
                : 'Modifiez votre recherche ou changez de statut pour afficher vos contenus.'}
            </p>
          </div>
          {videos.length === 0 && (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-2 rounded-md bg-white px-4 py-2 text-xs font-semibold text-black transition hover:bg-[#e5e5e5] whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              Importer une vidéo
            </button>
          )}
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border border-white/10 bg-[#0b0b0b]">
          <div className="divide-y divide-white/10">
            {filteredVideos.map((video) => {
              const thumbUrl = resolveMediaUrl(video.thumbnail_path, signedUrls);
              const videoUrl =
                resolveMediaUrl(video.storage_path, signedUrls) || video.external_url || null;
              const linkedEvent = video.event_id ? eventMap[video.event_id] : null;
              const isBusy = busyId === video.id;
              const isConfirmingDelete = confirmDeleteId === video.id;

              return (
                <div
                  key={video.id}
                  className="flex flex-col lg:flex-row lg:items-center gap-4 p-4 transition hover:bg-white/[0.02]"
                >
                  {/* Thumbnail / Video preview */}
                  <button
                    type="button"
                    onClick={() => openPreviewFromRow(video)}
                    className="group relative aspect-video w-full lg:w-44 shrink-0 overflow-hidden rounded-md border border-white/10 bg-black text-left"
                    title="Prévisualiser la vidéo"
                  >
                    {thumbUrl ? (
                      <img
                        src={thumbUrl}
                        alt={video.title}
                        className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                      />
                    ) : videoUrl ? (
                      <video
                        src={videoUrl}
                        preload="metadata"
                        muted
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center bg-[#121212] text-[#525252]">
                        <Film className="h-6 w-6" />
                      </div>
                    )}
                    <div className="absolute inset-0 flex items-center justify-center bg-black/35 opacity-80 transition group-hover:bg-black/50 group-hover:opacity-100">
                      <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white/90 text-black">
                        <Play className="h-4 w-4 ml-0.5 fill-current" />
                      </span>
                    </div>
                    {video.duration && (
                      <span className="absolute bottom-1.5 right-1.5 rounded bg-black/85 px-1.5 py-0.5 text-[11px] font-medium text-white tabular-nums">
                        {video.duration}
                      </span>
                    )}
                  </button>

                  {/* Info */}
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                      <h3 className="text-sm font-semibold text-white truncate max-w-full">
                        {video.title}
                      </h3>
                      <span
                        className={`text-xs font-medium ${
                          video.status === 'published'
                            ? 'text-emerald-400'
                            : video.status === 'draft'
                              ? 'text-[#D4AF37]'
                              : 'text-[#737373]'
                        }`}
                      >
                        {STATUS_LABELS[video.status] || video.status}
                      </span>
                    </div>

                    {video.description && (
                      <p className="line-clamp-1 text-xs text-[#a3a3a3]">{video.description}</p>
                    )}

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#737373] tabular-nums">
                      <span>Destination : Backstage</span>
                      {(video.artist_name || linkedEvent) && (
                        <>
                          <span>·</span>
                          <span className="text-[#d4d4d4]">
                            {[video.artist_name, linkedEvent?.title].filter(Boolean).join(' — ')}
                          </span>
                        </>
                      )}
                      {video.duration && (
                        <>
                          <span>·</span>
                          <span>Durée {video.duration}</span>
                        </>
                      )}
                      <span>·</span>
                      <span>Créée le {formatFrDate(video.created_at)}</span>
                      {video.published_at && (
                        <>
                          <span>·</span>
                          <span>Publiée le {formatFrDate(video.published_at)}</span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {isConfirmingDelete ? (
                      <div className="flex items-center gap-2 rounded-md border border-red-500/30 bg-red-500/10 px-3 py-1.5">
                        <span className="text-xs text-red-200">Confirmer la suppression ?</span>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDelete(video)}
                          className="rounded bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-500 disabled:opacity-50 whitespace-nowrap shrink-0"
                        >
                          Supprimer
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded border border-white/15 px-2.5 py-1 text-xs text-white hover:bg-white/10 whitespace-nowrap shrink-0"
                        >
                          Annuler
                        </button>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => openPreviewFromRow(video)}
                          className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#141414] px-2.5 py-1.5 text-xs font-medium text-white transition hover:border-white/30 hover:bg-[#1c1c1c] whitespace-nowrap shrink-0"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Prévisualiser
                        </button>

                        <button
                          type="button"
                          onClick={() => openEditModal(video)}
                          className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#141414] px-2.5 py-1.5 text-xs font-medium text-white transition hover:border-white/30 hover:bg-[#1c1c1c] whitespace-nowrap shrink-0"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Modifier
                        </button>

                        {video.status === 'published' ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleStatusChange(video, 'draft')}
                            className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#141414] px-2.5 py-1.5 text-xs font-medium text-[#d4d4d4] transition hover:border-white/30 hover:text-white disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            Dépublier
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleStatusChange(video, 'published')}
                            className="inline-flex items-center gap-1.5 rounded-md bg-[#D4AF37] px-2.5 py-1.5 text-xs font-semibold text-black transition hover:bg-[#e3c04f] disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Publier
                          </button>
                        )}

                        {video.status !== 'archived' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleStatusChange(video, 'archived')}
                            className="inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-[#141414] px-2.5 py-1.5 text-xs font-medium text-[#a3a3a3] transition hover:border-white/25 hover:text-white disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            <Archive className="h-3.5 w-3.5" />
                            Archiver
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmDeleteId(video.id)}
                          className="inline-flex items-center gap-1.5 rounded-md border border-red-500/25 bg-red-500/10 px-2.5 py-1.5 text-xs font-medium text-red-300 transition hover:bg-red-500/20 disabled:opacity-50 whitespace-nowrap shrink-0"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Supprimer
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Create / Edit Video Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-white/15 bg-[#0b0b0b] shadow-2xl">
            <div className="flex items-center justify-between gap-4 border-b border-white/10 px-6 py-4">
              <div>
                <h3 className="text-base font-semibold text-white">
                  {form.id ? 'Modifier la vidéo Backstage' : 'Nouvelle vidéo Backstage'}
                </h3>
                <p className="text-xs text-[#a3a3a3] mt-0.5">
                  Destination fixe : rubrique Backstage de l’espace membre LUMAREEL
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsModalOpen(false);
                  resetModal();
                }}
                className="rounded-md border border-white/10 p-1.5 text-[#a3a3a3] hover:border-white/25 hover:text-white"
                aria-label="Fermer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
              {/* Video upload */}
              <SingleMediaDropzone
                mode="video"
                label="Fichier vidéo *"
                helperText="Durée détectée automatiquement"
                buttonLabel="Importer une vidéo"
                file={videoFile}
                existingPreviewUrl={
                  resolveMediaUrl(form.existingVideoPath, signedUrls) || form.existingExternalUrl
                }
                existingFileName={
                  form.existingVideoPath
                    ? form.existingVideoPath.split('/').pop() || 'video-backstage.mp4'
                    : form.existingExternalUrl
                      ? 'Vidéo enregistrée'
                      : null
                }
                uploadProgress={videoUploadProgress}
                onSelectFile={handleVideoFileSelected}
                onRemoveExisting={() =>
                  setForm((prev) => ({
                    ...prev,
                    existingVideoPath: null,
                    existingExternalUrl: null,
                  }))
                }
              />

              {/* Optional custom thumbnail */}
              <SingleMediaDropzone
                mode="image"
                label="Miniature de couverture (optionnel)"
                helperText="Capture automatique depuis la vidéo si non renseignée"
                buttonLabel="Choisir une miniature"
                file={thumbFile}
                existingPreviewUrl={
                  autoThumbPreview || resolveMediaUrl(form.existingThumbPath, signedUrls)
                }
                existingFileName={
                  form.existingThumbPath ? form.existingThumbPath.split('/').pop() || null : null
                }
                uploadProgress={thumbUploadProgress}
                onSelectFile={(f) => {
                  if (autoThumbPreview) {
                    URL.revokeObjectURL(autoThumbPreview);
                    setAutoThumbPreview(null);
                  }
                  setThumbFile(f);
                }}
                onRemoveExisting={() =>
                  setForm((prev) => ({ ...prev, existingThumbPath: null }))
                }
              />

              {/* Informations */}
              <div className="space-y-4 border-t border-white/10 pt-5">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#a3a3a3]">
                  Informations de publication
                </p>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#d4d4d4]">
                    Titre de la vidéo *
                  </label>
                  <input
                    type="text"
                    value={form.title}
                    onChange={(e) => setForm((prev) => ({ ...prev, title: e.target.value }))}
                    placeholder="Ex. Coulisses de la répétition à Paris"
                    className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#737373] focus:border-[#D4AF37]/60 focus:outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#d4d4d4]">Description</label>
                  <textarea
                    rows={3}
                    value={form.description}
                    onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
                    placeholder="Présentez brièvement le contexte de cette vidéo pour vos membres…"
                    className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#737373] focus:border-[#D4AF37]/60 focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-[#d4d4d4]">
                      Artiste associé (optionnel)
                    </label>
                    <input
                      type="text"
                      value={form.artist_name}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, artist_name: e.target.value }))
                      }
                      placeholder="Nom de l’artiste"
                      className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#737373] focus:border-[#D4AF37]/60 focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-[#d4d4d4]">
                      Durée (auto-détectée)
                    </label>
                    <input
                      type="text"
                      value={form.duration}
                      onChange={(e) => setForm((prev) => ({ ...prev, duration: e.target.value }))}
                      placeholder="Ex. 03:45"
                      className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#737373] tabular-nums focus:border-[#D4AF37]/60 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#d4d4d4]">
                    Événement associé (optionnel)
                  </label>
                  <select
                    value={form.event_id}
                    onChange={(e) => setForm((prev) => ({ ...prev, event_id: e.target.value }))}
                    className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#D4AF37]/60 focus:outline-none"
                  >
                    <option value="">Aucun événement associé</option>
                    {events.map((ev) => (
                      <option key={ev.id} value={ev.id}>
                        {ev.title}
                        {ev.date ? ` (${ev.date})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {formError && (
                <div className="flex items-start gap-2 rounded-md border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-400" />
                  <span>{formError}</span>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 bg-[#080808] px-6 py-4">
              <button
                type="button"
                disabled={savingTarget !== null}
                onClick={openPreviewFromForm}
                className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#141414] px-3.5 py-2 text-xs font-medium text-white transition hover:border-white/30 hover:bg-[#1c1c1c] disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Eye className="h-3.5 w-3.5" />
                Prévisualiser
              </button>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={savingTarget !== null}
                  onClick={() => handleSave('draft')}
                  className="inline-flex items-center gap-2 rounded-md border border-white/20 bg-[#141414] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#1f1f1f] disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {savingTarget === 'draft' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Enregistrer en brouillon
                </button>
                <button
                  type="button"
                  disabled={savingTarget !== null}
                  onClick={() => handleSave('published')}
                  className="inline-flex items-center gap-2 rounded-md bg-[#D4AF37] px-4 py-2 text-xs font-semibold text-black transition hover:bg-[#e3c04f] disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {savingTarget === 'published' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Publier dans Backstage
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Video Preview Modal */}
      {previewItem && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm">
          <div className="w-full max-w-3xl overflow-hidden rounded-xl border border-white/15 bg-[#0b0b0b] shadow-2xl">
            <div className="flex items-center justify-between gap-4 border-b border-white/10 px-5 py-3.5">
              <div className="min-w-0">
                <p className="text-[11px] uppercase tracking-[0.14em] text-[#D4AF37]">
                  Aperçu · Espace Backstage
                </p>
                <h3 className="truncate text-sm font-semibold text-white mt-0.5">
                  {previewItem.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (previewBlobUrl) {
                    URL.revokeObjectURL(previewBlobUrl);
                    setPreviewBlobUrl(null);
                  }
                  setPreviewItem(null);
                }}
                className="rounded-md border border-white/10 p-1.5 text-[#a3a3a3] hover:text-white"
                aria-label="Fermer l’aperçu"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="bg-black">
              {previewItem.videoUrl ? (
                <video
                  src={previewItem.videoUrl}
                  poster={previewItem.posterUrl || undefined}
                  controls
                  autoPlay
                  className="max-h-[60vh] w-full bg-black object-contain"
                />
              ) : (
                <div className="flex h-64 items-center justify-center text-sm text-[#737373]">
                  Aucune source vidéo disponible pour la lecture.
                </div>
              )}
            </div>

            <div className="space-y-2 p-5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#a3a3a3] tabular-nums">
                <span>{previewItem.statusLabel}</span>
                {previewItem.artistName && (
                  <>
                    <span>·</span>
                    <span className="text-white">{previewItem.artistName}</span>
                  </>
                )}
                {previewItem.eventTitle && (
                  <>
                    <span>·</span>
                    <span>{previewItem.eventTitle}</span>
                  </>
                )}
                {previewItem.duration && (
                  <>
                    <span>·</span>
                    <span>Durée {previewItem.duration}</span>
                  </>
                )}
              </div>
              {previewItem.description && (
                <p className="text-sm text-[#d4d4d4] leading-relaxed">{previewItem.description}</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

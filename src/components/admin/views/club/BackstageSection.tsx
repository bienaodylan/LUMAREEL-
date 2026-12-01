import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bell,
  ChevronDown,
  ChevronUp,
  Eye,
  Film,
  Image as ImageIcon,
  Images,
  Link2,
  Loader2,
  Pencil,
  Play,
  Plus,
  Search,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useBackstageVideos } from '../../../../hooks/useBackstageVideos';
import { apiFetchJson, emitStoreSync } from '../../../../lib/apiClient';
import { MediaPickerModal } from '../../MediaPickerModal';
import { SingleMediaDropzone } from './MediaDropzone';
import {
  BackstageVideo,
  ClubEventOption,
  PublishStatus,
  STATUS_LABELS,
  extractVideoMetadata,
  formatFrDate,
  resolveMediaUrl,
  uploadClubFile,
  validateClubFile,
} from './types';

export interface BackstageSectionProps {
  videos?: BackstageVideo[];
  events: ClubEventOption[];
  signedUrls?: Record<string, string>;
  onRefresh?: () => Promise<void>;
  onNotify: (message: string, type?: 'success' | 'error' | 'info') => void;
}

type StatusFilter = 'all' | PublishStatus;

interface GalleryDraftPhoto {
  id: string;
  storagePath: string | null;
  photoUrl: string;
  resolvedUrl: string;
  caption: string;
  isCover: boolean;
}

interface VideoFormState {
  id: string | null;
  title: string;
  description: string;
  artist_name: string;
  event_id: string;
  duration: string;
  sort_order: number;
  visibility: 'public' | 'members';
  status: PublishStatus;
  existingVideoPath: string | null;
  existingExternalUrl: string;
  existingThumbPath: string | null;
}

const EMPTY_FORM: VideoFormState = {
  id: null,
  title: '',
  description: '',
  artist_name: '',
  event_id: '',
  duration: '',
  sort_order: 0,
  visibility: 'public',
  status: 'draft',
  existingVideoPath: null,
  existingExternalUrl: '',
  existingThumbPath: null,
};

const STATUS_OPTIONS: Array<{ value: PublishStatus; label: string }> = [
  { value: 'draft', label: 'Brouillon' },
  { value: 'published', label: 'Publié' },
  { value: 'archived', label: 'Archivé' },
];

export const BackstageSection: React.FC<BackstageSectionProps> = ({
  videos: initialVideos,
  events,
  signedUrls: initialSignedUrls,
  onRefresh,
  onNotify,
}) => {
  const {
    videos,
    signedUrls,
    loading,
    error: dbError,
    busyId,
    counts,
    saveVideo,
    updateVideoStatus,
    deleteVideo,
  } = useBackstageVideos({
    initialVideos,
    initialSignedUrls,
    onMutated: onRefresh,
  });

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [search, setSearch] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Quick inline drag-and-drop uploader state
  const quickInputRef = useRef<HTMLInputElement>(null);
  const galleryFileInputRef = useRef<HTMLInputElement>(null);
  const [isQuickDragging, setIsQuickDragging] = useState(false);
  const [quickDropError, setQuickDropError] = useState<string | null>(null);

  // Create / Edit modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [form, setForm] = useState<VideoFormState>(EMPTY_FORM);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [thumbFile, setThumbFile] = useState<File | null>(null);
  const [autoThumbPreview, setAutoThumbPreview] = useState<string | null>(null);
  const [videoUploadProgress, setVideoUploadProgress] = useState<number | null>(null);
  const [thumbUploadProgress, setThumbUploadProgress] = useState<number | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [savingTarget, setSavingTarget] = useState<PublishStatus | null>(null);

  // Associated photo gallery manager state
  const [galleryPhotos, setGalleryPhotos] = useState<GalleryDraftPhoto[]>([]);
  const [loadingGallery, setLoadingGallery] = useState(false);
  const [uploadingGallery, setUploadingGallery] = useState(false);
  const [pickerTarget, setPickerTarget] = useState<'thumbnail' | 'gallery' | null>(null);

  // Optional non-blocking member notification on publish
  const [notifyMembers, setNotifyMembers] = useState(false);
  const [notifyTitle, setNotifyTitle] = useState('');
  const [notifyMessage, setNotifyMessage] = useState('');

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
    setGalleryPhotos([]);
    setLoadingGallery(false);
    setUploadingGallery(false);
    setNotifyMembers(false);
    setNotifyTitle('');
    setNotifyMessage('');
  };

  const openCreateModal = () => {
    resetModal();
    setQuickDropError(null);
    setIsModalOpen(true);
  };

  const openEditModal = async (video: BackstageVideo) => {
    resetModal();
    setForm({
      id: video.id,
      title: video.title || '',
      description: video.description || '',
      artist_name: video.artist_name || '',
      event_id: video.event_id || '',
      duration: video.duration || '',
      sort_order: Number(video.sort_order ?? 0),
      visibility:
        video.visibility === 'members' || video.access_tier === 'club' ? 'members' : 'public',
      status: video.status || 'draft',
      existingVideoPath: video.storage_path || null,
      existingExternalUrl: video.external_url || '',
      existingThumbPath: video.thumbnail_path || null,
    });
    setIsModalOpen(true);
    setLoadingGallery(true);
    try {
      const res = await apiFetchJson<{
        success: boolean;
        photos: Array<{
          id: string;
          storagePath: string | null;
          photoUrl: string;
          resolvedUrl: string;
          caption: string;
          isCover: boolean;
        }>;
      }>(`/api/admin/backstage/videos/${encodeURIComponent(video.id)}/gallery`, {
        requireAdminKey: true,
      });
      if (res?.success && Array.isArray(res.photos)) {
        setGalleryPhotos(
          res.photos.map((p) => ({
            id: p.id,
            storagePath: p.storagePath || null,
            photoUrl: p.photoUrl || '',
            resolvedUrl: p.resolvedUrl || p.photoUrl || '',
            caption: p.caption || '',
            isCover: Boolean(p.isCover),
          }))
        );
      }
    } catch {
      // non-blocking
    } finally {
      setLoadingGallery(false);
    }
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
    const cleanedName = file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim();
    if (cleanedName) {
      setForm((prev) => (prev.title.trim() ? prev : { ...prev, title: cleanedName }));
    }
  };

  const handleQuickDropFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const picked = fileList[0];
    const validationErr = validateClubFile(picked, 'video');
    if (validationErr) {
      setQuickDropError(validationErr);
      return;
    }
    setQuickDropError(null);
    resetModal();
    setIsModalOpen(true);
    await handleVideoFileSelected(picked);
  };

  const handleUploadGalleryFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploadingGallery(true);
    setFormError(null);
    const added: GalleryDraftPhoto[] = [];
    for (const file of Array.from(files)) {
      const err = validateClubFile(file, 'image');
      if (err) {
        onNotify(err, 'error');
        continue;
      }
      const up = await uploadClubFile(file, 'backstage/gallery');
      if (up.error || !up.path) {
        onNotify(up.error || 'Échec de l’import photo.', 'error');
        continue;
      }
      const previewUrl = URL.createObjectURL(file);
      added.push({
        id: `g-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        storagePath: up.path,
        photoUrl: '',
        resolvedUrl: previewUrl,
        caption: '',
        isCover: false,
      });
    }
    if (added.length > 0) {
      setGalleryPhotos((prev) => [...prev, ...added]);
      onNotify(
        `${added.length} photo${added.length > 1 ? 's ajoutées' : ' ajoutée'} à la galerie associée.`,
        'success'
      );
    }
    setUploadingGallery(false);
  };

  const moveGalleryPhoto = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= galleryPhotos.length) return;
    setGalleryPhotos((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const setGalleryCover = (id: string) => {
    setGalleryPhotos((prev) => prev.map((p) => ({ ...p, isCover: p.id === id })));
  };

  const removeGalleryPhoto = (id: string) => {
    // Disassociation uniquement : ne supprime jamais les fichiers partagés du stockage
    setGalleryPhotos((prev) => prev.filter((p) => p.id !== id));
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
        resolveMediaUrl(form.existingVideoPath, signedUrls) ||
        form.existingExternalUrl.trim() ||
        null;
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

  const handleSave = async (targetStatus: PublishStatus) => {
    setFormError(null);
    setSavingTarget(targetStatus);

    const result = await saveVideo({
      id: form.id,
      title: form.title,
      description: form.description,
      artist_name: form.artist_name,
      event_id: form.event_id,
      duration: form.duration,
      sort_order: form.sort_order,
      visibility: form.visibility,
      videoFile,
      thumbnailFile: thumbFile,
      existingVideoPath: form.existingVideoPath,
      existingExternalUrl: form.existingExternalUrl.trim() || null,
      existingThumbPath: form.existingThumbPath,
      status: targetStatus,
      onVideoProgress: (p) => setVideoUploadProgress(p),
      onThumbProgress: (p) => setThumbUploadProgress(p),
    });

    if (!result.ok) {
      setFormError(result.error || 'Impossible d’enregistrer cette vidéo Backstage.');
      setSavingTarget(null);
      return;
    }

    const videoId = result.id || form.id;

    // Persist associated photo gallery non-destructively
    if (videoId) {
      try {
        await apiFetchJson(
          `/api/admin/backstage/videos/${encodeURIComponent(videoId)}/gallery`,
          {
            method: 'POST',
            requireAdminKey: true,
            body: JSON.stringify({
              photos: galleryPhotos.map((p, idx) => ({
                id: p.id,
                storagePath: p.storagePath,
                photoUrl: p.photoUrl || (!p.storagePath ? p.resolvedUrl : ''),
                caption: p.caption,
                sortOrder: idx,
                isCover: p.isCover,
              })),
            }),
          }
        );
      } catch {
        onNotify(
          'Vidéo enregistrée, mais la synchronisation de la galerie photo a rencontré une erreur.',
          'info'
        );
      }

      // Optional non-blocking member notification when publishing
      if (targetStatus === 'published' && notifyMembers) {
        try {
          await apiFetchJson('/api/admin/club/notify-publication', {
            method: 'POST',
            requireAdminKey: true,
            body: JSON.stringify({
              sectionKey: 'backstage',
              entityId: videoId,
              title: notifyTitle.trim() || `Nouvelle vidéo Backstage : ${form.title.trim()}`,
              message:
                notifyMessage.trim() ||
                `Découvrez « ${form.title.trim()} » dès maintenant dans votre espace Backstage LUMAREEL.`,
              linkPage: 'backstage',
              linkParams: { videoId },
            }),
          });
        } catch {
          // non-blocking
        }
      }
    }

    emitStoreSync('backstage');
    setIsModalOpen(false);
    resetModal();
    const message =
      targetStatus === 'published'
        ? 'La vidéo est désormais publiée dans l’espace Backstage.'
        : targetStatus === 'archived'
          ? 'La vidéo a été enregistrée dans les archives.'
          : 'La vidéo a été enregistrée en brouillon.';
    onNotify(message, 'success');
  };

  const handleStatusChange = async (video: BackstageVideo, nextStatus: PublishStatus) => {
    if (video.status === nextStatus) return;
    const result = await updateVideoStatus(video, nextStatus);
    if (!result.ok) {
      onNotify(result.error || 'Impossible de mettre à jour le statut.', 'error');
      return;
    }
    emitStoreSync('backstage');
    const label =
      nextStatus === 'published'
        ? 'Vidéo publiée dans Backstage.'
        : nextStatus === 'draft'
          ? 'Vidéo replacée en brouillon.'
          : 'Vidéo archivée.';
    onNotify(label, 'success');
  };

  const handleDelete = async (video: BackstageVideo) => {
    const result = await deleteVideo(video);
    if (!result.ok) {
      onNotify(result.error || 'Impossible de supprimer cette vidéo.', 'error');
      return;
    }
    emitStoreSync('backstage');
    setConfirmDeleteId(null);
    onNotify('Vidéo Backstage supprimée.', 'success');
  };

  return (
    <div className="space-y-6">
      {/* Header & primary CTA */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold text-white tracking-tight">
            Backstage — Vidéos &amp; galeries associées
          </h2>
          <p className="text-sm text-[#a3a3a3]">
            Publiez vos vidéos Backstage (fichier ou lien externe), gérez leurs miniatures et associez leur galerie photo dédiée.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center justify-center gap-2 rounded-md bg-[#D4AF37] px-4 py-2.5 text-xs font-semibold text-black transition hover:bg-[#e3c04f] whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          Nouvelle vidéo Backstage
        </button>
      </div>

      {/* Inline Drag-and-Drop Video Upload Interface */}
      <div className="space-y-2">
        <input
          ref={quickInputRef}
          type="file"
          accept="video/mp4,video/webm,.mp4,.webm"
          className="hidden"
          onChange={(e) => {
            void handleQuickDropFiles(e.target.files);
            e.target.value = '';
          }}
        />

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsQuickDragging(true);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              setIsQuickDragging(false);
            }
          }}
          onDrop={(e) => {
            e.preventDefault();
            setIsQuickDragging(false);
            void handleQuickDropFiles(e.dataTransfer.files);
          }}
          className={`rounded-lg border border-dashed p-5 transition-colors ${
            isQuickDragging
              ? 'border-[#D4AF37] bg-[#D4AF37]/10'
              : 'border-white/15 bg-[#0b0b0b] hover:border-white/30'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-white/10 bg-[#141414] text-[#D4AF37]">
                <Film className="h-5 w-5" />
              </div>
              <div className="space-y-0.5">
                <p className="text-sm font-medium text-white">
                  {isQuickDragging
                    ? 'Relâchez pour préparer cette vidéo Backstage'
                    : 'Glissez-déposez une vidéo Backstage ici'}
                </p>
                <p className="text-xs text-[#737373]">
                  MP4 ou WebM (50 Mo max) · Vous pouvez également utiliser un lien vidéo externe dans le formulaire.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => quickInputRef.current?.click()}
              className="inline-flex items-center justify-center gap-2 rounded-md border border-white/20 bg-white px-4 py-2 text-xs font-semibold text-black transition hover:bg-[#e5e5e5] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" />
              Importer une vidéo
            </button>
          </div>
        </div>

        {quickDropError && (
          <div className="flex items-start gap-2 rounded-md border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-400" />
            <span>{quickDropError}</span>
          </div>
        )}
      </div>

      {dbError && (
        <div className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-200">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-400" />
          <span>{dbError}</span>
        </div>
      )}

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
                className={`inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-xs font-medium transition whitespace-nowrap shrink-0 cursor-pointer ${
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
      {loading ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-white/10 bg-[#0b0b0b] py-14">
          <Loader2 className="h-5 w-5 animate-spin text-[#D4AF37]" />
          <p className="text-xs text-[#a3a3a3]">Chargement des vidéos Backstage…</p>
        </div>
      ) : filteredVideos.length === 0 ? (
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
                ? 'Déposez un fichier ci-dessus ou cliquez sur « Nouvelle vidéo Backstage » pour alimenter l’espace membres.'
                : 'Modifiez votre recherche ou changez de statut pour afficher vos contenus.'}
            </p>
          </div>
          {videos.length === 0 && (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-2 rounded-md bg-white px-4 py-2 text-xs font-semibold text-black transition hover:bg-[#e5e5e5] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Ajouter une vidéo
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
                  className="flex flex-col xl:flex-row xl:items-center gap-4 p-4 transition hover:bg-white/[0.02]"
                >
                  {/* Thumbnail preview */}
                  <button
                    type="button"
                    onClick={() => openPreviewFromRow(video)}
                    className="group relative aspect-video w-full sm:w-52 xl:w-44 shrink-0 overflow-hidden rounded-md border border-white/10 bg-black text-left cursor-pointer"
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

                  {/* Metadata */}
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
                      {typeof video.sort_order === 'number' && video.sort_order > 0 && (
                        <span className="text-[11px] text-[#737373] tabular-nums">
                          Ordre #{video.sort_order}
                        </span>
                      )}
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

                  {/* Status controls + Row Actions */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {isConfirmingDelete ? (
                      <div className="flex items-center gap-2 rounded-md border border-red-500/30 bg-red-500/10 px-3 py-1.5">
                        <span className="text-xs text-red-200">Confirmer la suppression ?</span>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDelete(video)}
                          className="rounded bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-500 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          {isBusy ? 'Suppression…' : 'Supprimer'}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded border border-white/15 px-2.5 py-1 text-xs text-white hover:bg-white/10 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Annuler
                        </button>
                      </div>
                    ) : (
                      <>
                        <div
                          role="group"
                          aria-label={`Statut de ${video.title}`}
                          className="inline-flex items-center rounded-md border border-white/10 bg-[#050505] p-0.5"
                        >
                          {STATUS_OPTIONS.map((opt) => {
                            const isCurrent = video.status === opt.value;
                            const activeStyle =
                              opt.value === 'published'
                                ? 'bg-[#D4AF37] text-black font-semibold'
                                : opt.value === 'draft'
                                  ? 'bg-white text-black font-semibold'
                                  : 'bg-white/15 text-white font-semibold';

                            return (
                              <button
                                key={opt.value}
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleStatusChange(video, opt.value)}
                                className={`rounded px-2.5 py-1 text-[11px] transition disabled:opacity-50 whitespace-nowrap cursor-pointer ${
                                  isCurrent
                                    ? activeStyle
                                    : 'text-[#8a8a8a] hover:text-white'
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>

                        <button
                          type="button"
                          onClick={() => openPreviewFromRow(video)}
                          className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#141414] px-2.5 py-1.5 text-xs font-medium text-white transition hover:border-white/30 hover:bg-[#1c1c1c] whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Aperçu
                        </button>

                        <button
                          type="button"
                          onClick={() => void openEditModal(video)}
                          className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#141414] px-2.5 py-1.5 text-xs font-medium text-white transition hover:border-white/30 hover:bg-[#1c1c1c] whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Modifier &amp; Galerie
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmDeleteId(video.id)}
                          aria-label={`Supprimer ${video.title}`}
                          className="inline-flex items-center gap-1.5 rounded-md border border-red-500/25 bg-red-500/10 px-2.5 py-1.5 text-xs font-medium text-red-300 transition hover:bg-red-500/20 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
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

      {/* Create / Edit Video & Associated Gallery Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-white/15 bg-[#0b0b0b] shadow-2xl">
            <div className="flex items-center justify-between gap-4 border-b border-white/10 px-6 py-4">
              <div>
                <h3 className="text-base font-semibold text-white">
                  {form.id ? 'Modifier la vidéo Backstage' : 'Nouvelle vidéo Backstage'}
                </h3>
                <p className="text-xs text-[#a3a3a3] mt-0.5">
                  Vidéo principale, miniature 16:9 et galerie photo associée Backstage
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsModalOpen(false);
                  resetModal();
                }}
                className="rounded-md border border-white/10 p-1.5 text-[#a3a3a3] hover:border-white/25 hover:text-white cursor-pointer"
                aria-label="Fermer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
              {/* Video upload drag-and-drop */}
              <SingleMediaDropzone
                mode="video"
                label="Fichier vidéo (ou lien externe ci-dessous)"
                helperText="MP4 / WebM · Durée et miniature extraites automatiquement"
                buttonLabel="Importer une vidéo"
                file={videoFile}
                existingPreviewUrl={
                  resolveMediaUrl(form.existingVideoPath, signedUrls) ||
                  form.existingExternalUrl ||
                  null
                }
                existingFileName={
                  form.existingVideoPath
                    ? form.existingVideoPath.split('/').pop() || 'video-backstage.mp4'
                    : form.existingExternalUrl
                      ? 'Lien vidéo externe configuré'
                      : null
                }
                uploadProgress={videoUploadProgress}
                onSelectFile={handleVideoFileSelected}
                onRemoveExisting={() =>
                  setForm((prev) => ({
                    ...prev,
                    existingVideoPath: null,
                    existingExternalUrl: '',
                  }))
                }
              />

              {/* External Video URL */}
              <div className="space-y-1.5">
                <label className="flex items-center gap-1.5 text-xs font-medium text-[#d4d4d4]">
                  <Link2 className="w-3.5 h-3.5 text-[#8a8a8a]" />
                  <span>Ou lien vidéo externe (MP4, YouTube, Vimeo)</span>
                </label>
                <input
                  type="url"
                  value={form.existingExternalUrl}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, existingExternalUrl: e.target.value }))
                  }
                  placeholder="https://… (optionnel si un fichier vidéo est importé)"
                  className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-xs font-mono text-white placeholder-[#737373] focus:border-[#D4AF37]/60 focus:outline-none"
                />
              </div>

              {/* Thumbnail (upload OR pick from Media Library) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#d4d4d4]">
                    Miniature de couverture (16:9)
                  </span>
                  <button
                    type="button"
                    onClick={() => setPickerTarget('thumbnail')}
                    className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#141414] px-2.5 py-1 text-[11px] font-medium text-white hover:border-white/30 cursor-pointer"
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    <span>Choisir dans la médiathèque</span>
                  </button>
                </div>
                <SingleMediaDropzone
                  mode="image"
                  label=""
                  helperText="Capture automatique depuis la vidéo si non renseignée"
                  buttonLabel="Importer une miniature"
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
              </div>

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
                    placeholder="Ex. Coulisses de la répétition à Abidjan"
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

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-[#d4d4d4]">
                      Artiste associé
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
                    <label className="block text-xs font-medium text-[#d4d4d4]">Durée</label>
                    <input
                      type="text"
                      value={form.duration}
                      onChange={(e) => setForm((prev) => ({ ...prev, duration: e.target.value }))}
                      placeholder="Ex. 03:45"
                      className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#737373] tabular-nums focus:border-[#D4AF37]/60 focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-[#d4d4d4]">
                      Ordre d’affichage
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={form.sort_order}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          sort_order: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-sm text-white tabular-nums focus:border-[#D4AF37]/60 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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

                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-[#d4d4d4]">Visibilité</label>
                    <select
                      value={form.visibility}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          visibility: e.target.value === 'members' ? 'members' : 'public',
                        }))
                      }
                      className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#D4AF37]/60 focus:outline-none"
                    >
                      <option value="public">Public (tous les visiteurs)</option>
                      <option value="members">Membres connectés</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* GALERIE PHOTO ASSOCIÉE À CETTE VIDÉO BACKSTAGE */}
              <div className="space-y-3 border-t border-white/10 pt-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#a3a3a3] flex items-center gap-1.5">
                      <Images className="w-3.5 h-3.5" />
                      <span>Galerie photo associée ({galleryPhotos.length})</span>
                    </p>
                    <p className="text-[11px] text-[#737373] mt-0.5">
                      Ces photos s’affichent sous la vidéo et dans sa galerie dédiée Backstage (jamais redirigées vers Souvenirs).
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      ref={galleryFileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif"
                      multiple
                      className="hidden"
                      onChange={(e) => {
                        void handleUploadGalleryFiles(e.target.files);
                        e.target.value = '';
                      }}
                    />
                    <button
                      type="button"
                      disabled={uploadingGallery}
                      onClick={() => galleryFileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#141414] px-3 py-1.5 text-xs font-medium text-white hover:border-white/30 disabled:opacity-50 cursor-pointer"
                    >
                      {uploadingGallery ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Upload className="w-3.5 h-3.5" />
                      )}
                      <span>Importer photos</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPickerTarget('gallery')}
                      className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#141414] px-3 py-1.5 text-xs font-medium text-white hover:border-white/30 cursor-pointer"
                    >
                      <ImageIcon className="w-3.5 h-3.5" />
                      <span>Médiathèque</span>
                    </button>
                  </div>
                </div>

                {loadingGallery ? (
                  <div className="py-6 flex items-center justify-center gap-2 text-xs text-[#8a8a8a]">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Chargement de la galerie associée…</span>
                  </div>
                ) : galleryPhotos.length === 0 ? (
                  <div className="rounded-md border border-dashed border-white/10 bg-[#080808] py-6 text-center text-xs text-[#737373]">
                    Aucune photo associée. Importez des photos ou sélectionnez des médias existants sans duplication.
                  </div>
                ) : (
                  <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                    {galleryPhotos.map((photo, idx) => (
                      <div
                        key={photo.id}
                        className={`flex items-center gap-3 rounded-md border p-2 bg-[#121212] ${
                          photo.isCover ? 'border-[#D4AF37]/70' : 'border-white/10'
                        }`}
                      >
                        <img
                          src={photo.resolvedUrl || photo.photoUrl}
                          alt={photo.caption || `Photo ${idx + 1}`}
                          className="w-12 h-12 rounded object-cover shrink-0 bg-black"
                        />
                        <input
                          type="text"
                          value={photo.caption}
                          onChange={(e) =>
                            setGalleryPhotos((prev) =>
                              prev.map((p) =>
                                p.id === photo.id ? { ...p, caption: e.target.value } : p
                              )
                            )
                          }
                          placeholder="Légende (optionnel)"
                          className="flex-1 min-w-0 rounded border border-white/10 bg-[#181818] px-2.5 py-1.5 text-xs text-white placeholder-[#666] focus:border-white/30 focus:outline-none"
                        />
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveGalleryPhoto(idx, -1)}
                            className="p-1 rounded border border-white/10 text-[#b5b5b5] hover:text-white disabled:opacity-30 cursor-pointer"
                            title="Monter"
                          >
                            <ChevronUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === galleryPhotos.length - 1}
                            onClick={() => moveGalleryPhoto(idx, 1)}
                            className="p-1 rounded border border-white/10 text-[#b5b5b5] hover:text-white disabled:opacity-30 cursor-pointer"
                            title="Descendre"
                          >
                            <ChevronDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setGalleryCover(photo.id)}
                            className={`p-1 rounded border cursor-pointer ${
                              photo.isCover
                                ? 'border-[#D4AF37] text-[#D4AF37] bg-[#D4AF37]/10'
                                : 'border-white/10 text-[#b5b5b5] hover:text-[#D4AF37]'
                            }`}
                            title="Définir comme photo principale de la galerie"
                          >
                            <Star className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeGalleryPhoto(photo.id)}
                            className="p-1 rounded border border-red-500/25 text-red-300 hover:bg-red-500/15 cursor-pointer"
                            title="Retirer de cette galerie (le fichier reste en médiathèque)"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* NOTIFICATION MEMBRES OPTIONNELLE (NON BLOQUANTE) */}
              <div className="rounded-lg border border-white/10 bg-[#101010] p-4 space-y-3">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={notifyMembers}
                    onChange={(e) => setNotifyMembers(e.target.checked)}
                    className="mt-0.5 rounded border-white/25 bg-[#181818]"
                  />
                  <div className="space-y-0.5">
                    <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                      <Bell className="w-3.5 h-3.5 text-[#D4AF37]" />
                      Notifier les membres lors de la publication
                    </span>
                    <p className="text-[11px] text-[#8a8a8a]">
                      Envoie une alerte dans l’application aux membres abonnés (optionnel, n’empêche jamais la publication).
                    </p>
                  </div>
                </label>

                {notifyMembers && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <input
                      type="text"
                      value={notifyTitle}
                      onChange={(e) => setNotifyTitle(e.target.value)}
                      placeholder={`Titre : Nouvelle vidéo Backstage`}
                      className="rounded-md border border-white/10 bg-[#161616] px-3 py-2 text-xs text-white placeholder-[#666] focus:border-white/30 focus:outline-none"
                    />
                    <input
                      type="text"
                      value={notifyMessage}
                      onChange={(e) => setNotifyMessage(e.target.value)}
                      placeholder="Message personnalisé (optionnel)"
                      className="rounded-md border border-white/10 bg-[#161616] px-3 py-2 text-xs text-white placeholder-[#666] focus:border-white/30 focus:outline-none"
                    />
                  </div>
                )}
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
                className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#141414] px-3.5 py-2 text-xs font-medium text-white transition hover:border-white/30 hover:bg-[#1c1c1c] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Eye className="h-3.5 w-3.5" />
                Prévisualiser
              </button>

              <div className="flex flex-wrap items-center gap-2">
                {form.id && (
                  <button
                    type="button"
                    disabled={savingTarget !== null}
                    onClick={() => handleSave('archived')}
                    className="inline-flex items-center gap-2 rounded-md border border-white/15 bg-[#101010] px-3.5 py-2 text-xs font-medium text-[#a3a3a3] transition hover:border-white/30 hover:text-white disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {savingTarget === 'archived' && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    )}
                    Archiver
                  </button>
                )}
                <button
                  type="button"
                  disabled={savingTarget !== null}
                  onClick={() => handleSave('draft')}
                  className="inline-flex items-center gap-2 rounded-md border border-white/20 bg-[#141414] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#1f1f1f] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {savingTarget === 'draft' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Enregistrer en brouillon
                </button>
                <button
                  type="button"
                  disabled={savingTarget !== null}
                  onClick={() => handleSave('published')}
                  className="inline-flex items-center gap-2 rounded-md bg-[#D4AF37] px-4 py-2 text-xs font-semibold text-black transition hover:bg-[#e3c04f] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {savingTarget === 'published' && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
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
                className="rounded-md border border-white/10 p-1.5 text-[#a3a3a3] hover:text-white cursor-pointer"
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

      {/* Media Picker for thumbnail or associated gallery */}
      <MediaPickerModal
        isOpen={pickerTarget !== null}
        onClose={() => setPickerTarget(null)}
        defaultFolder="souvenirs"
        title={
          pickerTarget === 'thumbnail'
            ? 'Choisir une miniature depuis la médiathèque'
            : 'Ajouter une photo existante à la galerie Backstage'
        }
        onSelect={(fileUrl, item) => {
          if (pickerTarget === 'thumbnail') {
            setThumbFile(null);
            if (autoThumbPreview) {
              URL.revokeObjectURL(autoThumbPreview);
              setAutoThumbPreview(null);
            }
            setForm((prev) => ({ ...prev, existingThumbPath: fileUrl }));
          } else if (pickerTarget === 'gallery') {
            setGalleryPhotos((prev) => [
              ...prev,
              {
                id: `pick-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                storagePath: null,
                photoUrl: fileUrl,
                resolvedUrl: fileUrl,
                caption: item?.title || '',
                isCover: false,
              },
            ]);
          }
          setPickerTarget(null);
        }}
      />
    </div>
  );
};

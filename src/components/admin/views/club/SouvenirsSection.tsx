import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  Plus,
  Archive,
  RotateCcw,
  Search,
  Star,
  Trash2,
  Upload,
  X,
  AlertCircle,
} from 'lucide-react';
import { supabase } from '../../../../lib/supabaseClient';
import {
  MultiPhotoDropzone,
  QueuedPhotoItem,
  SingleMediaDropzone,
} from './MediaDropzone';
import {
  ClubEventOption,
  MomentAlbum,
  MomentPhoto,
  PublishStatus,
  STATUS_LABELS,
  formatFrDate,
  removeClubStorageFile,
  resilientSupabaseWrite,
  resolveMediaUrl,
  uploadClubFile,
} from './types';

interface SouvenirsSectionProps {
  albums: MomentAlbum[];
  photos: MomentPhoto[];
  events: ClubEventOption[];
  signedUrls: Record<string, string>;
  onRefresh: () => Promise<void>;
  onNotify: (message: string, type?: 'success' | 'error' | 'info') => void;
}

type StatusFilter = 'all' | PublishStatus;

interface CreateAlbumFormState {
  title: string;
  description: string;
  artist_name: string;
  event_id: string;
  event_date: string;
}

const EMPTY_ALBUM_FORM: CreateAlbumFormState = {
  title: '',
  description: '',
  artist_name: '',
  event_id: '',
  event_date: '',
};

export const SouvenirsSection: React.FC<SouvenirsSectionProps> = ({
  albums,
  photos,
  events,
  signedUrls,
  onRefresh,
  onNotify,
}) => {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [search, setSearch] = useState('');
  const [selectedAlbumId, setSelectedAlbumId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteAlbumId, setConfirmDeleteAlbumId] = useState<string | null>(null);

  // Create Album modal
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState<CreateAlbumFormState>(EMPTY_ALBUM_FORM);
  const [createCoverFile, setCreateCoverFile] = useState<File | null>(null);
  const [createCoverProgress, setCreateCoverProgress] = useState<number | null>(null);
  const [createPhotosQueue, setCreatePhotosQueue] = useState<QueuedPhotoItem[]>([]);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createSavingTarget, setCreateSavingTarget] = useState<'draft' | 'published' | null>(null);
  const [previewNewAlbumOpen, setPreviewNewAlbumOpen] = useState(false);

  // Album Detail Workspace state
  const [editTitle, setEditTitle] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editArtist, setEditArtist] = useState('');
  const [editEventId, setEditEventId] = useState('');
  const [editEventDate, setEditEventDate] = useState('');
  const [editStatus, setEditStatus] = useState<PublishStatus>('draft');
  const [newCoverFile, setNewCoverFile] = useState<File | null>(null);
  const [newCoverProgress, setNewCoverProgress] = useState<number | null>(null);
  const [savingAlbumMeta, setSavingAlbumMeta] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  // Add photos directly to existing album
  const [addPhotosQueue, setAddPhotosQueue] = useState<QueuedPhotoItem[]>([]);
  const [uploadingPhotos, setUploadingPhotos] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<{ url: string; caption?: string } | null>(null);

  const eventMap = useMemo(() => {
    const map: Record<string, ClubEventOption> = {};
    events.forEach((ev) => {
      map[ev.id] = ev;
    });
    return map;
  }, [events]);

  const photosByAlbum = useMemo(() => {
    const map: Record<string, MomentPhoto[]> = {};
    photos.forEach((p) => {
      if (!map[p.album_id]) map[p.album_id] = [];
      map[p.album_id].push(p);
    });
    Object.keys(map).forEach((albumId) => {
      map[albumId].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
    });
    return map;
  }, [photos]);

  const selectedAlbum = useMemo(
    () => albums.find((a) => a.id === selectedAlbumId) || null,
    [albums, selectedAlbumId]
  );

  const selectedAlbumPhotos = useMemo(
    () => (selectedAlbum ? photosByAlbum[selectedAlbum.id] || [] : []),
    [selectedAlbum, photosByAlbum]
  );

  useEffect(() => {
    if (!selectedAlbum) return;
    setEditTitle(selectedAlbum.title || '');
    setEditDescription(selectedAlbum.description || '');
    setEditArtist(selectedAlbum.artist_name || '');
    setEditEventId(selectedAlbum.event_id || '');
    setEditEventDate(selectedAlbum.event_date || eventMap[selectedAlbum.event_id]?.date || '');
    setEditStatus(selectedAlbum.status || 'draft');
    setNewCoverFile(null);
    setNewCoverProgress(null);
    setDetailError(null);
  }, [selectedAlbum, eventMap]);

  // Cleanup queued preview URLs on unmount
  useEffect(() => {
    return () => {
      createPhotosQueue.forEach((item) => URL.revokeObjectURL(item.previewUrl));
      addPhotosQueue.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const counts = useMemo(() => {
    return {
      all: albums.length,
      published: albums.filter((a) => a.status === 'published').length,
      draft: albums.filter((a) => a.status === 'draft').length,
      archived: albums.filter((a) => a.status === 'archived').length,
    };
  }, [albums]);

  const filteredAlbums = useMemo(() => {
    const q = search.trim().toLowerCase();
    return albums.filter((album) => {
      if (statusFilter !== 'all' && album.status !== statusFilter) return false;
      if (!q) return true;
      const evTitle = eventMap[album.event_id]?.title || '';
      return (
        album.title.toLowerCase().includes(q) ||
        (album.description || '').toLowerCase().includes(q) ||
        (album.artist_name || '').toLowerCase().includes(q) ||
        evTitle.toLowerCase().includes(q)
      );
    });
  }, [albums, statusFilter, search, eventMap]);

  const existingAlbumForCreateEvent = useMemo(() => {
    if (!createForm.event_id) return null;
    return albums.find((a) => a.event_id === createForm.event_id) || null;
  }, [albums, createForm.event_id]);

  const enqueueFiles = (
    setter: React.Dispatch<React.SetStateAction<QueuedPhotoItem[]>>,
    files: File[]
  ) => {
    const nextItems: QueuedPhotoItem[] = files.map((file) => ({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      file,
      previewUrl: URL.createObjectURL(file),
      status: 'ready',
      progress: 0,
    }));
    setter((prev) => [...prev, ...nextItems]);
  };

  const removeQueuedFile = (
    setter: React.Dispatch<React.SetStateAction<QueuedPhotoItem[]>>,
    id: string
  ) => {
    setter((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((item) => item.id !== id);
    });
  };

  const resetCreateModal = () => {
    createPhotosQueue.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    setCreateForm(EMPTY_ALBUM_FORM);
    setCreateCoverFile(null);
    setCreateCoverProgress(null);
    setCreatePhotosQueue([]);
    setCreateError(null);
    setCreateSavingTarget(null);
    setPreviewNewAlbumOpen(false);
  };

  const openCreateModal = () => {
    resetCreateModal();
    // Pre-select the first available event without an existing album if possible
    const availableEvent = events.find((ev) => !albums.some((a) => a.event_id === ev.id));
    if (availableEvent) {
      setCreateForm({
        title: `Souvenirs — ${availableEvent.title}`,
        description: '',
        artist_name: availableEvent.artist || '',
        event_id: availableEvent.id,
        event_date: availableEvent.date || '',
      });
    }
    setIsCreateOpen(true);
  };

  const handleCreateAlbum = async (targetStatus: 'draft' | 'published') => {
    if (!supabase) {
      setCreateError('Connexion à la base de données indisponible.');
      return;
    }
    if (!createForm.title.trim()) {
      setCreateError('Veuillez saisir un titre pour cet album.');
      return;
    }
    if (!createForm.event_id) {
      setCreateError('Veuillez associer un événement à cet album.');
      return;
    }
    if (existingAlbumForCreateEvent) {
      setCreateError(
        'Un album existe déjà pour cet événement. Ouvrez-le pour y ajouter vos nouvelles photos.'
      );
      return;
    }

    setCreateError(null);
    setCreateSavingTarget(targetStatus);

    try {
      let coverPath: string | null = null;
      if (createCoverFile) {
        const up = await uploadClubFile(createCoverFile, 'moments/covers', (p) =>
          setCreateCoverProgress(p)
        );
        if (up.error) {
          setCreateError(up.error);
          setCreateSavingTarget(null);
          return;
        }
        coverPath = up.path;
      }

      const nowIso = new Date().toISOString();
      const basePayload = {
        event_id: createForm.event_id,
        title: createForm.title.trim(),
        description: createForm.description.trim() || null,
        cover_path: coverPath,
        status: targetStatus,
        updated_at: nowIso,
      };
      const fullPayload = {
        ...basePayload,
        artist_name: createForm.artist_name.trim() || null,
        event_date: createForm.event_date.trim() || null,
      };

      const { data: createdAlbum, error: insertError } = await resilientSupabaseWrite<MomentAlbum>(
        async (useBaseOnly) =>
          supabase
            .from('club_moment_albums')
            .insert(useBaseOnly ? basePayload : fullPayload)
            .select('*')
            .single()
      );

      if (insertError || !createdAlbum) {
        throw insertError || new Error('Impossible de créer cet album.');
      }

      // Upload optional initial photos right into this newly created album
      let firstUploadedPath: string | null = null;
      if (createPhotosQueue.length > 0) {
        for (let i = 0; i < createPhotosQueue.length; i++) {
          const item = createPhotosQueue[i];
          setCreatePhotosQueue((prev) =>
            prev.map((q) => (q.id === item.id ? { ...q, status: 'uploading', progress: 15 } : q))
          );

          const up = await uploadClubFile(item.file, `moments/${createdAlbum.id}`, (p) => {
            setCreatePhotosQueue((prev) =>
              prev.map((q) => (q.id === item.id ? { ...q, progress: p } : q))
            );
          });

          if (up.error) {
            setCreatePhotosQueue((prev) =>
              prev.map((q) =>
                q.id === item.id ? { ...q, status: 'error', error: up.error || 'Erreur' } : q
              )
            );
            continue;
          }

          if (!firstUploadedPath) firstUploadedPath = up.path;

          const { error: photoErr } = await supabase.from('club_moment_media').insert({
            album_id: createdAlbum.id,
            storage_path: up.path,
            media_type: 'image',
            downloadable: true,
            sort_order: i,
          });

          if (photoErr) {
            setCreatePhotosQueue((prev) =>
              prev.map((q) =>
                q.id === item.id ? { ...q, status: 'error', error: photoErr.message } : q
              )
            );
          } else {
            setCreatePhotosQueue((prev) =>
              prev.map((q) => (q.id === item.id ? { ...q, status: 'done', progress: 100 } : q))
            );
          }
        }

        // If no cover was manually provided, default to the first uploaded photo
        if (!coverPath && firstUploadedPath) {
          await supabase
            .from('club_moment_albums')
            .update({ cover_path: firstUploadedPath, updated_at: new Date().toISOString() })
            .eq('id', createdAlbum.id);
        }
      }

      await onRefresh();
      setIsCreateOpen(false);
      resetCreateModal();
      setSelectedAlbumId(createdAlbum.id);
      onNotify(
        targetStatus === 'published'
          ? 'Album créé et publié dans Souvenirs.'
          : 'Album enregistré en brouillon.',
        'success'
      );
    } catch (err) {
      setCreateError(
        err instanceof Error ? err.message : 'Erreur lors de la création de l’album.'
      );
      setCreateSavingTarget(null);
    }
  };

  const handleSaveAlbumMeta = async () => {
    if (!supabase || !selectedAlbum) return;
    if (!editTitle.trim()) {
      setDetailError('Le titre de l’album est requis.');
      return;
    }

    setDetailError(null);
    setSavingAlbumMeta(true);

    try {
      let coverPath = selectedAlbum.cover_path || null;
      if (newCoverFile) {
        const up = await uploadClubFile(newCoverFile, 'moments/covers', (p) =>
          setNewCoverProgress(p)
        );
        if (up.error) {
          setDetailError(up.error);
          setSavingAlbumMeta(false);
          return;
        }
        coverPath = up.path;
      }

      const nowIso = new Date().toISOString();
      const basePayload = {
        event_id: editEventId || selectedAlbum.event_id,
        title: editTitle.trim(),
        description: editDescription.trim() || null,
        cover_path: coverPath,
        status: editStatus,
        updated_at: nowIso,
      };
      const fullPayload = {
        ...basePayload,
        artist_name: editArtist.trim() || null,
        event_date: editEventDate.trim() || null,
      };

      const { error } = await resilientSupabaseWrite(async (useBaseOnly) =>
        supabase
          .from('club_moment_albums')
          .update(useBaseOnly ? basePayload : fullPayload)
          .eq('id', selectedAlbum.id)
      );

      if (error) throw error;

      setNewCoverFile(null);
      setNewCoverProgress(null);
      await onRefresh();
      onNotify('Informations de l’album enregistrées.', 'success');
    } catch (err) {
      setDetailError(
        err instanceof Error ? err.message : 'Impossible de mettre à jour cet album.'
      );
    } finally {
      setSavingAlbumMeta(false);
    }
  };

  const handleUploadPhotosToExistingAlbum = async () => {
    if (!supabase || !selectedAlbum || addPhotosQueue.length === 0) return;

    const pendingItems = addPhotosQueue.filter((item) => item.status !== 'done');
    if (pendingItems.length === 0) return;

    setUploadingPhotos(true);
    let successCount = 0;
    let firstUploadedPath: string | null = null;
    const baseOrder =
      selectedAlbumPhotos.reduce((max, p) => Math.max(max, p.sort_order ?? 0), -1) + 1;

    for (let idx = 0; idx < pendingItems.length; idx++) {
      const item = pendingItems[idx];
      setAddPhotosQueue((prev) =>
        prev.map((q) => (q.id === item.id ? { ...q, status: 'uploading', progress: 15, error: undefined } : q))
      );

      const up = await uploadClubFile(item.file, `moments/${selectedAlbum.id}`, (p) => {
        setAddPhotosQueue((prev) =>
          prev.map((q) => (q.id === item.id ? { ...q, progress: p } : q))
        );
      });

      if (up.error) {
        setAddPhotosQueue((prev) =>
          prev.map((q) =>
            q.id === item.id ? { ...q, status: 'error', error: up.error || 'Erreur d’import' } : q
          )
        );
        continue;
      }

      const { error: insertErr } = await supabase.from('club_moment_media').insert({
        album_id: selectedAlbum.id,
        storage_path: up.path,
        media_type: 'image',
        downloadable: true,
        sort_order: baseOrder + idx,
      });

      if (insertErr) {
        setAddPhotosQueue((prev) =>
          prev.map((q) =>
            q.id === item.id ? { ...q, status: 'error', error: insertErr.message } : q
          )
        );
        continue;
      }

      if (!firstUploadedPath) firstUploadedPath = up.path;
      successCount += 1;
      setAddPhotosQueue((prev) =>
        prev.map((q) => (q.id === item.id ? { ...q, status: 'done', progress: 100 } : q))
      );
    }

    if (!selectedAlbum.cover_path && firstUploadedPath) {
      await supabase
        .from('club_moment_albums')
        .update({ cover_path: firstUploadedPath, updated_at: new Date().toISOString() })
        .eq('id', selectedAlbum.id);
    }

    await onRefresh();
    setUploadingPhotos(false);

    if (successCount > 0) {
      // Clear completed items from the staging queue so they appear cleanly in the album grid
      setAddPhotosQueue((prev) => {
        prev.filter((i) => i.status === 'done').forEach((i) => URL.revokeObjectURL(i.previewUrl));
        return prev.filter((i) => i.status !== 'done');
      });
      onNotify(
        `${successCount} photo${successCount > 1 ? 's ajoutées' : ' ajoutée'} à l’album.`,
        'success'
      );
    } else {
      onNotify('Aucune photo n’a pu être importée. Vérifiez les erreurs affichées.', 'error');
    }
  };

  const handleSetPhotoAsCover = async (photo: MomentPhoto) => {
    if (!supabase || !selectedAlbum) return;
    setBusyId(photo.id);
    try {
      const { error } = await supabase
        .from('club_moment_albums')
        .update({ cover_path: photo.storage_path, updated_at: new Date().toISOString() })
        .eq('id', selectedAlbum.id);
      if (error) throw error;
      await onRefresh();
      onNotify('Couverture de l’album mise à jour.', 'success');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Impossible de modifier la couverture.',
        'error'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleReorderPhoto = async (index: number, direction: -1 | 1) => {
    if (!supabase || !selectedAlbum) return;
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= selectedAlbumPhotos.length) return;

    const current = selectedAlbumPhotos[index];
    const neighbor = selectedAlbumPhotos[targetIdx];
    setBusyId(current.id);
    try {
      const currentOrder = current.sort_order ?? index;
      const neighborOrder = neighbor.sort_order ?? targetIdx;
      const finalCurrentOrder = currentOrder === neighborOrder ? targetIdx : neighborOrder;
      const finalNeighborOrder = currentOrder === neighborOrder ? index : currentOrder;

      await Promise.all([
        supabase
          .from('club_moment_media')
          .update({ sort_order: finalCurrentOrder })
          .eq('id', current.id),
        supabase
          .from('club_moment_media')
          .update({ sort_order: finalNeighborOrder })
          .eq('id', neighbor.id),
      ]);
      await onRefresh();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Impossible de réorganiser les photos.',
        'error'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleDeletePhoto = async (photo: MomentPhoto) => {
    if (!supabase) return;
    setBusyId(photo.id);
    try {
      const { error } = await supabase.from('club_moment_media').delete().eq('id', photo.id);
      if (error) throw error;
      await removeClubStorageFile(photo.storage_path);
      await onRefresh();
      onNotify('Photo retirée de l’album.', 'success');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Impossible de supprimer cette photo.',
        'error'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleQuickAlbumStatus = async (album: MomentAlbum, nextStatus: PublishStatus) => {
    if (!supabase) return;
    setBusyId(album.id);
    try {
      const { error } = await supabase
        .from('club_moment_albums')
        .update({ status: nextStatus, updated_at: new Date().toISOString() })
        .eq('id', album.id);
      if (error) throw error;
      await onRefresh();
      onNotify(
        nextStatus === 'published'
          ? 'Album publié dans Souvenirs.'
          : nextStatus === 'draft'
            ? 'Album replacé en brouillon.'
            : 'Album archivé.',
        'success'
      );
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Impossible de modifier le statut de l’album.',
        'error'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteAlbum = async (album: MomentAlbum) => {
    if (!supabase) return;
    setBusyId(album.id);
    try {
      const albumPhotos = photosByAlbum[album.id] || [];
      const { error } = await supabase.from('club_moment_albums').delete().eq('id', album.id);
      if (error) throw error;
      if (album.cover_path) await removeClubStorageFile(album.cover_path);
      await Promise.all(albumPhotos.map((p) => removeClubStorageFile(p.storage_path)));
      setConfirmDeleteAlbumId(null);
      if (selectedAlbumId === album.id) setSelectedAlbumId(null);
      await onRefresh();
      onNotify('Album supprimé définitivement.', 'success');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Impossible de supprimer cet album.',
        'error'
      );
    } finally {
      setBusyId(null);
    }
  };

  // =========================================================================
  // ALBUM DETAIL WORKSPACE (Open existing album -> edit + add multiple photos)
  // =========================================================================
  if (selectedAlbum) {
    const coverUrl = resolveMediaUrl(selectedAlbum.cover_path, signedUrls);
    const pendingPhotoCount = addPhotosQueue.filter((q) => q.status !== 'done').length;

    return (
      <div className="space-y-6">
        {/* Top bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => {
                setSelectedAlbumId(null);
                setConfirmDeleteAlbumId(null);
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#141414] px-3 py-1.5 text-xs font-medium text-white transition hover:border-white/30 hover:bg-[#1c1c1c] whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Retour aux albums
            </button>
            <div className="min-w-0">
              <h2 className="truncate text-base font-semibold text-white">{selectedAlbum.title}</h2>
              <p className="text-xs text-[#737373] tabular-nums">
                {selectedAlbumPhotos.length} photo{selectedAlbumPhotos.length > 1 ? 's' : ''} ·{' '}
                {STATUS_LABELS[selectedAlbum.status] || selectedAlbum.status}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {confirmDeleteAlbumId === selectedAlbum.id ? (
              <div className="flex items-center gap-2 rounded-md border border-red-500/30 bg-red-500/10 px-3 py-1.5">
                <span className="text-xs text-red-200">Supprimer cet album et ses photos ?</span>
                <button
                  type="button"
                  disabled={busyId === selectedAlbum.id}
                  onClick={() => handleDeleteAlbum(selectedAlbum)}
                  className="rounded bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-500 whitespace-nowrap shrink-0"
                >
                  Confirmer
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteAlbumId(null)}
                  className="rounded border border-white/15 px-2.5 py-1 text-xs text-white hover:bg-white/10 whitespace-nowrap shrink-0"
                >
                  Annuler
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDeleteAlbumId(selectedAlbum.id)}
                className="inline-flex items-center gap-1.5 rounded-md border border-red-500/25 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-300 transition hover:bg-red-500/20 whitespace-nowrap shrink-0"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Supprimer l’album
              </button>
            )}
          </div>
        </div>

        {/* Section 1: Add photos directly to this album */}
        <div className="rounded-lg border border-white/10 bg-[#0b0b0b] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-white">
                Ajouter des photos à cet album
              </h3>
              <p className="text-xs text-[#a3a3a3] mt-0.5">
                Importez plusieurs photographies en une seule fois dans « {selectedAlbum.title} ».
              </p>
            </div>
            {pendingPhotoCount > 0 && (
              <button
                type="button"
                disabled={uploadingPhotos}
                onClick={handleUploadPhotosToExistingAlbum}
                className="inline-flex items-center justify-center gap-2 rounded-md bg-[#D4AF37] px-4 py-2 text-xs font-semibold text-black transition hover:bg-[#e3c04f] disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {uploadingPhotos ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Upload className="h-3.5 w-3.5" />
                )}
                Importer {pendingPhotoCount} photo{pendingPhotoCount > 1 ? 's' : ''} dans cet album
              </button>
            )}
          </div>

          <MultiPhotoDropzone
            items={addPhotosQueue}
            disabled={uploadingPhotos}
            onAddFiles={(files) => enqueueFiles(setAddPhotosQueue, files)}
            onRemoveItem={(id) => removeQueuedFile(setAddPhotosQueue, id)}
            title="Déposez vos nouvelles photos ici"
            buttonLabel="Ajouter des photos"
          />
        </div>

        {/* Section 2: Photos already inside this album */}
        <div className="rounded-lg border border-white/10 bg-[#0b0b0b] p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-white">
                Photographies de l’album ({selectedAlbumPhotos.length})
              </h3>
              <p className="text-xs text-[#737373] mt-0.5">
                Réorganisez l’ordre d’affichage, définissez la couverture ou retirez une photo.
              </p>
            </div>
          </div>

          {selectedAlbumPhotos.length === 0 ? (
            <div className="rounded-md border border-dashed border-white/10 bg-[#080808] py-10 text-center text-xs text-[#737373]">
              Aucune photo dans cet album pour le moment. Utilisez la zone ci-dessus pour importer vos clichés.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {selectedAlbumPhotos.map((photo, index) => {
                const imgUrl = resolveMediaUrl(photo.storage_path, signedUrls);
                const isCover = selectedAlbum.cover_path === photo.storage_path;
                const isPhotoBusy = busyId === photo.id;

                return (
                  <div
                    key={photo.id}
                    className={`overflow-hidden rounded-lg border bg-[#111111] ${
                      isCover ? 'border-[#D4AF37]/70' : 'border-white/10'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        imgUrl && setLightboxUrl({ url: imgUrl, caption: photo.caption || undefined })
                      }
                      className="group relative aspect-[4/3] w-full overflow-hidden bg-black block"
                    >
                      {imgUrl ? (
                        <img
                          src={imgUrl}
                          alt={photo.caption || `Photo ${index + 1}`}
                          className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-[#525252]">
                          <ImageIcon className="h-6 w-6" />
                        </div>
                      )}
                      <span className="absolute bottom-2 left-2 rounded bg-black/80 px-2 py-0.5 text-[11px] text-white tabular-nums">
                        #{index + 1}
                        {isCover ? ' · Couverture' : ''}
                      </span>
                    </button>

                    <div className="p-2.5 flex flex-wrap items-center justify-between gap-1.5 border-t border-white/10">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={isPhotoBusy || index === 0}
                          onClick={() => handleReorderPhoto(index, -1)}
                          title="Déplacer à gauche"
                          className="rounded border border-white/10 bg-[#181818] p-1 text-[#d4d4d4] hover:border-white/25 hover:text-white disabled:opacity-30"
                        >
                          <ChevronLeft className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={isPhotoBusy || index === selectedAlbumPhotos.length - 1}
                          onClick={() => handleReorderPhoto(index, 1)}
                          title="Déplacer à droite"
                          className="rounded border border-white/10 bg-[#181818] p-1 text-[#d4d4d4] hover:border-white/25 hover:text-white disabled:opacity-30"
                        >
                          <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {!isCover && (
                          <button
                            type="button"
                            disabled={isPhotoBusy}
                            onClick={() => handleSetPhotoAsCover(photo)}
                            className="inline-flex items-center gap-1 rounded border border-white/15 bg-[#181818] px-2 py-1 text-[11px] font-medium text-white hover:border-[#D4AF37]/60 hover:text-[#D4AF37] disabled:opacity-40 whitespace-nowrap shrink-0"
                          >
                            <Star className="h-3 w-3" />
                            Couverture
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isPhotoBusy}
                          onClick={() => handleDeletePhoto(photo)}
                          className="inline-flex items-center gap-1 rounded border border-red-500/25 bg-red-500/10 px-2 py-1 text-[11px] font-medium text-red-300 hover:bg-red-500/20 disabled:opacity-40 whitespace-nowrap shrink-0"
                        >
                          <Trash2 className="h-3 w-3" />
                          Retirer
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Section 3: Edit album details & cover */}
        <div className="rounded-lg border border-white/10 bg-[#0b0b0b] p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-white">Informations de l’album</h3>
              <p className="text-xs text-[#737373] mt-0.5">
                Modifiez les métadonnées, la couverture ou le statut de publication de cet album.
              </p>
            </div>
            <button
              type="button"
              disabled={savingAlbumMeta}
              onClick={handleSaveAlbumMeta}
              className="inline-flex items-center gap-2 rounded-md bg-white px-4 py-2 text-xs font-semibold text-black transition hover:bg-[#e5e5e5] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {savingAlbumMeta && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Enregistrer les informations
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-5">
              <SingleMediaDropzone
                mode="image"
                label="Image de couverture"
                buttonLabel="Changer la couverture"
                file={newCoverFile}
                existingPreviewUrl={coverUrl}
                existingFileName={
                  selectedAlbum.cover_path
                    ? selectedAlbum.cover_path.split('/').pop() || 'couverture.jpg'
                    : null
                }
                uploadProgress={newCoverProgress}
                onSelectFile={setNewCoverFile}
              />
            </div>

            <div className="lg:col-span-7 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#d4d4d4]">
                    Titre de l’album *
                  </label>
                  <input
                    type="text"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#D4AF37]/60 focus:outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#d4d4d4]">Statut</label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as PublishStatus)}
                    className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#D4AF37]/60 focus:outline-none"
                  >
                    <option value="draft">Brouillon</option>
                    <option value="published">Publié</option>
                    <option value="archived">Archivé</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#d4d4d4]">Description</label>
                <textarea
                  rows={3}
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#D4AF37]/60 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#d4d4d4]">
                    Artiste associé
                  </label>
                  <input
                    type="text"
                    value={editArtist}
                    onChange={(e) => setEditArtist(e.target.value)}
                    placeholder="Optionnel"
                    className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#737373] focus:border-[#D4AF37]/60 focus:outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#d4d4d4]">
                    Événement associé
                  </label>
                  <select
                    value={editEventId}
                    onChange={(e) => setEditEventId(e.target.value)}
                    className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#D4AF37]/60 focus:outline-none"
                  >
                    {events.map((ev) => (
                      <option key={ev.id} value={ev.id}>
                        {ev.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#d4d4d4]">
                    Date de l’événement
                  </label>
                  <input
                    type="text"
                    value={editEventDate}
                    onChange={(e) => setEditEventDate(e.target.value)}
                    placeholder="Ex. 18 Oct 2026"
                    className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#737373] focus:border-[#D4AF37]/60 focus:outline-none"
                  />
                </div>
              </div>

              {detailError && (
                <div className="flex items-start gap-2 rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-400" />
                  <span>{detailError}</span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Lightbox */}
        {lightboxUrl && (
          <div
            className="fixed inset-0 z-[60] flex items-center justify-center bg-black/90 p-6 backdrop-blur-sm"
            onClick={() => setLightboxUrl(null)}
          >
            <div
              className="relative max-h-[88vh] max-w-5xl"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => setLightboxUrl(null)}
                className="absolute -top-11 right-0 inline-flex items-center gap-1.5 rounded-md border border-white/20 bg-black/80 px-3 py-1.5 text-xs text-white hover:bg-white/10"
              >
                <X className="h-3.5 w-3.5" />
                Fermer
              </button>
              <img
                src={lightboxUrl.url}
                alt={lightboxUrl.caption || 'Aperçu photo'}
                className="max-h-[82vh] max-w-full rounded-lg border border-white/15 object-contain"
              />
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // ALBUMS LIST VIEW
  // =========================================================================
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold text-white tracking-tight">
            Souvenirs & Albums — Photothèque officielle
          </h2>
          <p className="text-sm text-[#a3a3a3]">
            Créez un album photo ou ouvrez un album existant pour importer de nouvelles photographies officielles.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center justify-center gap-2 rounded-md bg-[#D4AF37] px-4 py-2.5 text-xs font-semibold text-black transition hover:bg-[#e3c04f] whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          Nouvel album
        </button>
      </div>

      {/* Filters */}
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
            placeholder="Rechercher un album, un événement…"
            className="w-full rounded-md border border-white/10 bg-[#0c0c0c] py-2 pl-9 pr-3 text-xs text-white placeholder-[#737373] focus:border-[#D4AF37]/60 focus:outline-none"
          />
        </div>
      </div>

      {/* Albums grid */}
      {filteredAlbums.length === 0 ? (
        <div className="rounded-lg border border-white/10 bg-[#0b0b0b] p-10 text-center space-y-3">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-lg border border-white/10 bg-[#141414] text-[#a3a3a3]">
            <Camera className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-medium text-white">
              {albums.length === 0
                ? 'Aucun album photo enregistré'
                : 'Aucun album ne correspond à votre recherche'}
            </p>
            <p className="text-xs text-[#737373]">
              {albums.length === 0
                ? 'Créez un premier album puis importez vos photographies officielles.'
                : 'Essayez un autre filtre ou créez un nouvel album.'}
            </p>
          </div>
          {albums.length === 0 && (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-2 rounded-md bg-white px-4 py-2 text-xs font-semibold text-black hover:bg-[#e5e5e5] whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              Créer un album
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filteredAlbums.map((album) => {
            const albumPhotos = photosByAlbum[album.id] || [];
            const coverUrl =
              resolveMediaUrl(album.cover_path, signedUrls) ||
              resolveMediaUrl(albumPhotos[0]?.storage_path, signedUrls);
            const ev = eventMap[album.event_id];
            const isBusy = busyId === album.id;
            const isConfirming = confirmDeleteAlbumId === album.id;

            return (
              <div
                key={album.id}
                className="flex flex-col overflow-hidden rounded-lg border border-white/10 bg-[#0b0b0b] transition hover:border-white/25"
              >
                <button
                  type="button"
                  onClick={() => setSelectedAlbumId(album.id)}
                  className="group relative aspect-[16/10] w-full overflow-hidden bg-black text-left"
                >
                  {coverUrl ? (
                    <img
                      src={coverUrl}
                      alt={album.title}
                      className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center bg-[#121212] text-[#525252]">
                      <Camera className="h-8 w-8" />
                    </div>
                  )}
                  <span className="absolute bottom-2.5 right-2.5 rounded bg-black/85 px-2 py-0.5 text-[11px] font-medium text-white tabular-nums">
                    {albumPhotos.length} photo{albumPhotos.length > 1 ? 's' : ''}
                  </span>
                </button>

                <div className="flex flex-1 flex-col justify-between p-4 space-y-4">
                  <div className="space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className="truncate text-sm font-semibold text-white">{album.title}</h3>
                      <span
                        className={`text-xs font-medium shrink-0 ${
                          album.status === 'published'
                            ? 'text-emerald-400'
                            : album.status === 'draft'
                              ? 'text-[#D4AF37]'
                              : 'text-[#737373]'
                        }`}
                      >
                        {STATUS_LABELS[album.status] || album.status}
                      </span>
                    </div>

                    <p className="text-xs text-[#737373] truncate tabular-nums">
                      {[album.artist_name, ev?.title, album.event_date || ev?.date || formatFrDate(album.created_at)]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>

                    {album.description && (
                      <p className="line-clamp-2 text-xs text-[#a3a3a3]">{album.description}</p>
                    )}
                  </div>

                  {isConfirming ? (
                    <div className="flex items-center justify-between gap-2 rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2">
                      <span className="text-xs text-red-200">Supprimer cet album ?</span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDeleteAlbum(album)}
                          className="rounded bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-500 whitespace-nowrap shrink-0"
                        >
                          Supprimer
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteAlbumId(null)}
                          className="rounded border border-white/15 px-2.5 py-1 text-xs text-white hover:bg-white/10 whitespace-nowrap shrink-0"
                        >
                          Annuler
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/10">
                      <button
                        type="button"
                        onClick={() => setSelectedAlbumId(album.id)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-md bg-white px-3 py-1.5 text-xs font-semibold text-black transition hover:bg-[#e5e5e5] whitespace-nowrap shrink-0"
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                        Ouvrir & ajouter des photos
                      </button>

                      {album.status === 'published' ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleQuickAlbumStatus(album, 'draft')}
                          title="Repasser en brouillon"
                          className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-[#141414] px-2.5 py-1.5 text-xs text-[#d4d4d4] hover:border-white/30 hover:text-white disabled:opacity-50 whitespace-nowrap shrink-0"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleQuickAlbumStatus(album, 'published')}
                          title="Publier l’album"
                          className="inline-flex items-center gap-1 rounded-md bg-[#D4AF37] px-2.5 py-1.5 text-xs font-semibold text-black hover:bg-[#e3c04f] disabled:opacity-50 whitespace-nowrap shrink-0"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Publier
                        </button>
                      )}

                      {album.status !== 'archived' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleQuickAlbumStatus(album, 'archived')}
                          title="Archiver l’album"
                          className="inline-flex items-center rounded-md border border-white/10 bg-[#141414] p-1.5 text-[#a3a3a3] hover:border-white/25 hover:text-white disabled:opacity-50"
                        >
                          <Archive className="h-3.5 w-3.5" />
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmDeleteAlbumId(album.id)}
                        title="Supprimer l’album"
                        className="inline-flex items-center rounded-md border border-red-500/25 bg-red-500/10 p-1.5 text-red-300 hover:bg-red-500/20 disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create Album Modal */}
      {isCreateOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-white/15 bg-[#0b0b0b] shadow-2xl">
            <div className="flex items-center justify-between gap-4 border-b border-white/10 px-6 py-4">
              <div>
                <h3 className="text-base font-semibold text-white">Créer un album Souvenirs</h3>
                <p className="text-xs text-[#a3a3a3] mt-0.5">
                  Définissez la couverture, les informations clés et ajoutez vos photographies officielles.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsCreateOpen(false);
                  resetCreateModal();
                }}
                className="rounded-md border border-white/10 p-1.5 text-[#a3a3a3] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
              {/* Event association with duplicate check */}
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#d4d4d4]">
                  Événement associé *
                </label>
                <select
                  value={createForm.event_id}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    const ev = eventMap[nextId];
                    setCreateForm((prev) => ({
                      ...prev,
                      event_id: nextId,
                      event_date: ev?.date || prev.event_date,
                      artist_name: prev.artist_name || ev?.artist || '',
                      title: prev.title.trim() ? prev.title : ev ? `Souvenirs — ${ev.title}` : '',
                    }));
                    setCreateError(null);
                  }}
                  className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#D4AF37]/60 focus:outline-none"
                >
                  <option value="">Sélectionnez un événement</option>
                  {events.map((ev) => {
                    const alreadyHasAlbum = albums.some((a) => a.event_id === ev.id);
                    return (
                      <option key={ev.id} value={ev.id}>
                        {ev.title}
                        {ev.date ? ` — ${ev.date}` : ''}
                        {alreadyHasAlbum ? ' (Album existant)' : ''}
                      </option>
                    );
                  })}
                </select>

                {existingAlbumForCreateEvent && (
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-3 rounded-md border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-3.5 py-2.5">
                    <p className="text-xs text-[#f3e2a7]">
                      Un album existe déjà pour cet événement (« {existingAlbumForCreateEvent.title} »). Vous pouvez l’ouvrir pour y ajouter de nouvelles photos.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        const targetId = existingAlbumForCreateEvent.id;
                        setIsCreateOpen(false);
                        resetCreateModal();
                        setSelectedAlbumId(targetId);
                      }}
                      className="rounded-md bg-[#D4AF37] px-3 py-1.5 text-xs font-semibold text-black hover:bg-[#e3c04f] whitespace-nowrap shrink-0"
                    >
                      Ouvrir l’album existant
                    </button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#d4d4d4]">
                    Titre de l’album *
                  </label>
                  <input
                    type="text"
                    value={createForm.title}
                    onChange={(e) => setCreateForm((p) => ({ ...p, title: e.target.value }))}
                    placeholder="Ex. Soirée d’ouverture — Paris"
                    className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#737373] focus:border-[#D4AF37]/60 focus:outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#d4d4d4]">
                    Date de l’événement
                  </label>
                  <input
                    type="text"
                    value={createForm.event_date}
                    onChange={(e) => setCreateForm((p) => ({ ...p, event_date: e.target.value }))}
                    placeholder="Ex. 18 Oct 2026"
                    className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#737373] focus:border-[#D4AF37]/60 focus:outline-none"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#d4d4d4]">
                  Artiste associé (optionnel)
                </label>
                <input
                  type="text"
                  value={createForm.artist_name}
                  onChange={(e) => setCreateForm((p) => ({ ...p, artist_name: e.target.value }))}
                  placeholder="Nom de l’artiste"
                  className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#737373] focus:border-[#D4AF37]/60 focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#d4d4d4]">Description</label>
                <textarea
                  rows={2}
                  value={createForm.description}
                  onChange={(e) => setCreateForm((p) => ({ ...p, description: e.target.value }))}
                  placeholder="Quelques mots sur cet événement ou cette sélection photo…"
                  className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#737373] focus:border-[#D4AF37]/60 focus:outline-none"
                />
              </div>

              <SingleMediaDropzone
                mode="image"
                label="Couverture de l’album"
                helperText="Si vide, la première photo importée servira de couverture"
                buttonLabel="Choisir une couverture"
                file={createCoverFile}
                uploadProgress={createCoverProgress}
                onSelectFile={setCreateCoverFile}
              />

              <div className="border-t border-white/10 pt-5 space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#a3a3a3]">
                  Photographies officielles ({createPhotosQueue.length})
                </p>
                <MultiPhotoDropzone
                  items={createPhotosQueue}
                  disabled={createSavingTarget !== null}
                  onAddFiles={(files) => enqueueFiles(setCreatePhotosQueue, files)}
                  onRemoveItem={(id) => removeQueuedFile(setCreatePhotosQueue, id)}
                />
              </div>

              {createError && (
                <div className="flex items-start gap-2 rounded-md border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-400" />
                  <span>{createError}</span>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 bg-[#080808] px-6 py-4">
              <button
                type="button"
                disabled={createSavingTarget !== null}
                onClick={() => setPreviewNewAlbumOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#141414] px-3.5 py-2 text-xs font-medium text-white hover:border-white/30 hover:bg-[#1c1c1c] disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Eye className="h-3.5 w-3.5" />
                Prévisualiser l’album
              </button>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={createSavingTarget !== null || Boolean(existingAlbumForCreateEvent)}
                  onClick={() => handleCreateAlbum('draft')}
                  className="inline-flex items-center gap-2 rounded-md border border-white/20 bg-[#141414] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1f1f1f] disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {createSavingTarget === 'draft' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Sauvegarder en brouillon
                </button>
                <button
                  type="button"
                  disabled={createSavingTarget !== null || Boolean(existingAlbumForCreateEvent)}
                  onClick={() => handleCreateAlbum('published')}
                  className="inline-flex items-center gap-2 rounded-md bg-[#D4AF37] px-4 py-2 text-xs font-semibold text-black hover:bg-[#e3c04f] disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {createSavingTarget === 'published' && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  Publier l’album
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Preview New Album Modal */}
      {previewNewAlbumOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm">
          <div className="flex max-h-[86vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-white/15 bg-[#0b0b0b]">
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
              <div>
                <p className="text-[11px] uppercase tracking-[0.14em] text-[#D4AF37]">
                  Aperçu de l’album · Espace Souvenirs
                </p>
                <h3 className="text-sm font-semibold text-white mt-0.5">
                  {createForm.title.trim() || 'Album sans titre'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewNewAlbumOpen(false)}
                className="rounded-md border border-white/10 p-1.5 text-[#a3a3a3] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              <p className="text-xs text-[#a3a3a3]">
                {[
                  createForm.artist_name,
                  createForm.event_id ? eventMap[createForm.event_id]?.title : '',
                  createForm.event_date,
                ]
                  .filter(Boolean)
                  .join(' · ') || 'Aucune information complémentaire renseignée'}
              </p>
              {createForm.description && (
                <p className="text-sm text-[#d4d4d4]">{createForm.description}</p>
              )}
              {createPhotosQueue.length === 0 ? (
                <p className="text-xs text-[#737373]">
                  Aucune photo ajoutée pour le moment. Vous pourrez aussi en ajouter après la création.
                </p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {createPhotosQueue.map((item) => (
                    <div
                      key={item.id}
                      className="aspect-[4/3] overflow-hidden rounded-md border border-white/10 bg-black"
                    >
                      <img
                        src={item.previewUrl}
                        alt={item.file.name}
                        className="h-full w-full object-cover"
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

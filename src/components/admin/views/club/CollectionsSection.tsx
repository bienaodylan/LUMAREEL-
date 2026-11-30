import React, { useMemo, useState } from 'react';
import {
  Archive,
  ArrowDown,
  ArrowUp,
  Camera,
  Check,
  CheckCircle2,
  Film,
  Layers,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
  AlertCircle,
} from 'lucide-react';
import { supabase } from '../../../../lib/supabaseClient';
import { SingleMediaDropzone } from './MediaDropzone';
import {
  BackstageVideo,
  EditorialCollection,
  MomentAlbum,
  MomentPhoto,
  PublishStatus,
  STATUS_LABELS,
  removeClubStorageFile,
  resilientSupabaseWrite,
  resolveMediaUrl,
  slugifyTitle,
  uploadClubFile,
} from './types';

interface CollectionsSectionProps {
  collections: EditorialCollection[];
  albums: MomentAlbum[];
  photos: MomentPhoto[];
  videos: BackstageVideo[];
  signedUrls: Record<string, string>;
  onRefresh: () => Promise<void>;
  onNotify: (message: string, type?: 'success' | 'error' | 'info') => void;
}

type StatusFilter = 'all' | PublishStatus;

interface CollectionFormState {
  id: string | null;
  title: string;
  description: string;
  status: PublishStatus;
  sort_order: number;
  existingCoverPath: string | null;
  selectedAlbumIds: string[];
  selectedVideoIds: string[];
}

export const CollectionsSection: React.FC<CollectionsSectionProps> = ({
  collections,
  albums,
  photos,
  videos,
  signedUrls,
  onRefresh,
  onNotify,
}) => {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [form, setForm] = useState<CollectionFormState>({
    id: null,
    title: '',
    description: '',
    status: 'draft',
    sort_order: 0,
    existingCoverPath: null,
    selectedAlbumIds: [],
    selectedVideoIds: [],
  });
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverProgress, setCoverProgress] = useState<number | null>(null);
  const [pickerTab, setPickerTab] = useState<'albums' | 'videos'>('albums');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const photoCountByAlbum = useMemo(() => {
    const map: Record<string, number> = {};
    photos.forEach((p) => {
      map[p.album_id] = (map[p.album_id] || 0) + 1;
    });
    return map;
  }, [photos]);

  const videosByCollection = useMemo(() => {
    const map: Record<string, BackstageVideo[]> = {};
    videos.forEach((v) => {
      if (!v.collection_id) return;
      if (!map[v.collection_id]) map[v.collection_id] = [];
      map[v.collection_id].push(v);
    });
    return map;
  }, [videos]);

  const sortedCollections = useMemo(
    () => [...collections].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)),
    [collections]
  );

  const counts = useMemo(() => {
    return {
      all: sortedCollections.length,
      published: sortedCollections.filter((c) => c.status === 'published').length,
      draft: sortedCollections.filter((c) => c.status === 'draft').length,
      archived: sortedCollections.filter((c) => c.status === 'archived').length,
    };
  }, [sortedCollections]);

  const filteredCollections = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sortedCollections.filter((c) => {
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (!q) return true;
      return (
        c.title.toLowerCase().includes(q) ||
        (c.description || '').toLowerCase().includes(q)
      );
    });
  }, [sortedCollections, statusFilter, search]);

  const openCreateModal = () => {
    const nextOrder =
      sortedCollections.reduce((max, c) => Math.max(max, c.sort_order ?? 0), -1) + 1;
    setForm({
      id: null,
      title: '',
      description: '',
      status: 'draft',
      sort_order: nextOrder,
      existingCoverPath: null,
      selectedAlbumIds: [],
      selectedVideoIds: [],
    });
    setCoverFile(null);
    setCoverProgress(null);
    setFormError(null);
    setPickerTab('albums');
    setIsModalOpen(true);
  };

  const openEditModal = (col: EditorialCollection) => {
    const linkedVideos = (videosByCollection[col.id] || []).map((v) => v.id);
    const linkedAlbums = Array.isArray(col.album_ids)
      ? col.album_ids.filter((id) => albums.some((a) => a.id === id))
      : [];
    setForm({
      id: col.id,
      title: col.title || '',
      description: col.description || '',
      status: col.status || 'draft',
      sort_order: col.sort_order ?? 0,
      existingCoverPath: col.cover_path || null,
      selectedAlbumIds: linkedAlbums,
      selectedVideoIds: linkedVideos,
    });
    setCoverFile(null);
    setCoverProgress(null);
    setFormError(null);
    setPickerTab('albums');
    setIsModalOpen(true);
  };

  const toggleAlbumSelection = (albumId: string) => {
    setForm((prev) => {
      const exists = prev.selectedAlbumIds.includes(albumId);
      return {
        ...prev,
        selectedAlbumIds: exists
          ? prev.selectedAlbumIds.filter((id) => id !== albumId)
          : [...prev.selectedAlbumIds, albumId],
      };
    });
  };

  const toggleVideoSelection = (videoId: string) => {
    setForm((prev) => {
      const exists = prev.selectedVideoIds.includes(videoId);
      return {
        ...prev,
        selectedVideoIds: exists
          ? prev.selectedVideoIds.filter((id) => id !== videoId)
          : [...prev.selectedVideoIds, videoId],
      };
    });
  };

  const handleSaveCollection = async () => {
    if (!supabase) {
      setFormError('Connexion à la base de données indisponible.');
      return;
    }
    if (!form.title.trim()) {
      setFormError('Veuillez renseigner le nom de la collection.');
      return;
    }

    setFormError(null);
    setSaving(true);

    try {
      let coverPath = form.existingCoverPath;
      if (coverFile) {
        const up = await uploadClubFile(coverFile, 'collections/covers', (p) =>
          setCoverProgress(p)
        );
        if (up.error) {
          setFormError(up.error);
          setSaving(false);
          return;
        }
        coverPath = up.path;
      }

      const basePayload = {
        title: form.title.trim(),
        description: form.description.trim() || null,
        status: form.status,
        sort_order: Number.isFinite(form.sort_order) ? form.sort_order : 0,
      };
      const fullPayload = {
        ...basePayload,
        cover_path: coverPath,
        album_ids: form.selectedAlbumIds,
      };

      let savedId = form.id;
      if (form.id) {
        const { error } = await resilientSupabaseWrite(async (useBaseOnly) =>
          supabase
            .from('club_backstage_collections')
            .update(useBaseOnly ? basePayload : fullPayload)
            .eq('id', form.id)
        );
        if (error) throw error;
      } else {
        const slug = slugifyTitle(form.title.trim());
        const { data, error } = await resilientSupabaseWrite<EditorialCollection>(
          async (useBaseOnly) =>
            supabase
              .from('club_backstage_collections')
              .insert(useBaseOnly ? { ...basePayload, slug } : { ...fullPayload, slug })
              .select('*')
              .single()
        );
        if (error || !data) throw error || new Error('Création impossible.');
        savedId = data.id;
      }

      // Sync video associations via club_backstage_media.collection_id
      if (savedId) {
        const previouslyLinkedIds = (videosByCollection[savedId] || []).map((v) => v.id);
        const toDetach = previouslyLinkedIds.filter((id) => !form.selectedVideoIds.includes(id));
        const toAttach = form.selectedVideoIds.filter((id) => !previouslyLinkedIds.includes(id));

        if (toDetach.length > 0) {
          await supabase
            .from('club_backstage_media')
            .update({ collection_id: null, updated_at: new Date().toISOString() })
            .in('id', toDetach);
        }
        if (toAttach.length > 0) {
          await supabase
            .from('club_backstage_media')
            .update({ collection_id: savedId, updated_at: new Date().toISOString() })
            .in('id', toAttach);
        }
      }

      await onRefresh();
      setIsModalOpen(false);
      setSaving(false);
      onNotify(
        form.id ? 'Collection mise à jour.' : 'Nouvelle collection créée.',
        'success'
      );
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Impossible d’enregistrer cette collection.'
      );
      setSaving(false);
    }
  };

  const handleReorder = async (index: number, direction: -1 | 1) => {
    if (!supabase) return;
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= filteredCollections.length) return;

    const current = filteredCollections[index];
    const neighbor = filteredCollections[targetIdx];
    setBusyId(current.id);
    try {
      const currentOrder = current.sort_order ?? index;
      const neighborOrder = neighbor.sort_order ?? targetIdx;
      const nextCurrent = currentOrder === neighborOrder ? targetIdx : neighborOrder;
      const nextNeighbor = currentOrder === neighborOrder ? index : currentOrder;

      await Promise.all([
        supabase
          .from('club_backstage_collections')
          .update({ sort_order: nextCurrent })
          .eq('id', current.id),
        supabase
          .from('club_backstage_collections')
          .update({ sort_order: nextNeighbor })
          .eq('id', neighbor.id),
      ]);
      await onRefresh();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Impossible de modifier l’ordre.',
        'error'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleStatusChange = async (col: EditorialCollection, nextStatus: PublishStatus) => {
    if (!supabase) return;
    setBusyId(col.id);
    try {
      const { error } = await supabase
        .from('club_backstage_collections')
        .update({ status: nextStatus })
        .eq('id', col.id);
      if (error) throw error;
      await onRefresh();
      onNotify(
        nextStatus === 'published'
          ? 'Collection publiée.'
          : nextStatus === 'draft'
            ? 'Collection replacée en brouillon.'
            : 'Collection archivée.',
        'success'
      );
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Impossible de mettre à jour le statut.',
        'error'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (col: EditorialCollection) => {
    if (!supabase) return;
    setBusyId(col.id);
    try {
      const { error } = await supabase
        .from('club_backstage_collections')
        .delete()
        .eq('id', col.id);
      if (error) throw error;
      if (col.cover_path) await removeClubStorageFile(col.cover_path);
      setConfirmDeleteId(null);
      await onRefresh();
      onNotify('Collection supprimée.', 'success');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Impossible de supprimer cette collection.',
        'error'
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold text-white tracking-tight">
            Collections éditoriales
          </h2>
          <p className="text-sm text-[#a3a3a3]">
            Regroupez vos albums Souvenirs et vos vidéos Backstage par thème, tournée ou série éditoriale.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center justify-center gap-2 rounded-md bg-[#D4AF37] px-4 py-2.5 text-xs font-semibold text-black transition hover:bg-[#e3c04f] whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          Nouvelle collection
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-white/10 pb-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: 'Toutes', count: counts.all },
              { id: 'published', label: 'Publiées', count: counts.published },
              { id: 'draft', label: 'Brouillons', count: counts.draft },
              { id: 'archived', label: 'Archivées', count: counts.archived },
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
            placeholder="Rechercher une collection…"
            className="w-full rounded-md border border-white/10 bg-[#0c0c0c] py-2 pl-9 pr-3 text-xs text-white placeholder-[#737373] focus:border-[#D4AF37]/60 focus:outline-none"
          />
        </div>
      </div>

      {/* List */}
      {filteredCollections.length === 0 ? (
        <div className="rounded-lg border border-white/10 bg-[#0b0b0b] p-10 text-center space-y-3">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-lg border border-white/10 bg-[#141414] text-[#a3a3a3]">
            <Layers className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-medium text-white">
              {sortedCollections.length === 0
                ? 'Aucune collection éditoriale créée'
                : 'Aucune collection ne correspond à votre filtre'}
            </p>
            <p className="text-xs text-[#737373]">
              Organisez vos albums Souvenirs et vos vidéos Backstage en séries cohérentes pour vos membres.
            </p>
          </div>
          {sortedCollections.length === 0 && (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-2 rounded-md bg-white px-4 py-2 text-xs font-semibold text-black hover:bg-[#e5e5e5] whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              Créer une collection
            </button>
          )}
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border border-white/10 bg-[#0b0b0b]">
          <div className="divide-y divide-white/10">
            {filteredCollections.map((col, idx) => {
              const linkedVideos = videosByCollection[col.id] || [];
              const linkedAlbumIds = Array.isArray(col.album_ids)
                ? col.album_ids.filter((id) => albums.some((a) => a.id === id))
                : [];
              const firstLinkedAlbum = albums.find((a) => a.id === linkedAlbumIds[0]);
              const coverUrl =
                resolveMediaUrl(col.cover_path, signedUrls) ||
                resolveMediaUrl(firstLinkedAlbum?.cover_path, signedUrls) ||
                resolveMediaUrl(linkedVideos[0]?.thumbnail_path, signedUrls);
              const isBusy = busyId === col.id;
              const isConfirming = confirmDeleteId === col.id;

              return (
                <div
                  key={col.id}
                  className="flex flex-col lg:flex-row lg:items-center gap-4 p-4 transition hover:bg-white/[0.02]"
                >
                  <div className="aspect-[16/10] w-full lg:w-36 shrink-0 overflow-hidden rounded-md border border-white/10 bg-[#121212]">
                    {coverUrl ? (
                      <img
                        src={coverUrl}
                        alt={col.title}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-[#525252]">
                        <Layers className="h-5 w-5" />
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                      <h3 className="text-sm font-semibold text-white">{col.title}</h3>
                      <span
                        className={`text-xs font-medium ${
                          col.status === 'published'
                            ? 'text-emerald-400'
                            : col.status === 'draft'
                              ? 'text-[#D4AF37]'
                              : 'text-[#737373]'
                        }`}
                      >
                        {STATUS_LABELS[col.status] || col.status}
                      </span>
                    </div>

                    {col.description && (
                      <p className="line-clamp-1 text-xs text-[#a3a3a3]">{col.description}</p>
                    )}

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#737373] tabular-nums">
                      <span>Ordre #{col.sort_order ?? idx}</span>
                      <span>·</span>
                      <span className="text-[#d4d4d4]">
                        {linkedAlbumIds.length} album{linkedAlbumIds.length > 1 ? 's' : ''}
                      </span>
                      <span>·</span>
                      <span className="text-[#d4d4d4]">
                        {linkedVideos.length} vidéo{linkedVideos.length > 1 ? 's' : ''} Backstage
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {isConfirming ? (
                      <div className="flex items-center gap-2 rounded-md border border-red-500/30 bg-red-500/10 px-3 py-1.5">
                        <span className="text-xs text-red-200">Supprimer cette collection ?</span>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDelete(col)}
                          className="rounded bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-500 whitespace-nowrap shrink-0"
                        >
                          Supprimer
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded border border-white/15 px-2.5 py-1 text-xs text-white hover:bg-white/10 whitespace-nowrap shrink-0"
                        >
                          Annuler
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={isBusy || idx === 0}
                            onClick={() => handleReorder(idx, -1)}
                            title="Monter"
                            className="rounded-md border border-white/10 bg-[#141414] p-1.5 text-[#a3a3a3] hover:border-white/25 hover:text-white disabled:opacity-30"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={isBusy || idx === filteredCollections.length - 1}
                            onClick={() => handleReorder(idx, 1)}
                            title="Descendre"
                            className="rounded-md border border-white/10 bg-[#141414] p-1.5 text-[#a3a3a3] hover:border-white/25 hover:text-white disabled:opacity-30"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() => openEditModal(col)}
                          className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#141414] px-2.5 py-1.5 text-xs font-medium text-white hover:border-white/30 hover:bg-[#1c1c1c] whitespace-nowrap shrink-0"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Modifier
                        </button>

                        {col.status === 'published' ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleStatusChange(col, 'draft')}
                            className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#141414] px-2.5 py-1.5 text-xs text-[#d4d4d4] hover:border-white/30 hover:text-white disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            Brouillon
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleStatusChange(col, 'published')}
                            className="inline-flex items-center gap-1.5 rounded-md bg-[#D4AF37] px-2.5 py-1.5 text-xs font-semibold text-black hover:bg-[#e3c04f] disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Publier
                          </button>
                        )}

                        {col.status !== 'archived' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleStatusChange(col, 'archived')}
                            className="inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-[#141414] px-2.5 py-1.5 text-xs text-[#a3a3a3] hover:border-white/25 hover:text-white disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            <Archive className="h-3.5 w-3.5" />
                            Archiver
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmDeleteId(col.id)}
                          className="inline-flex items-center gap-1.5 rounded-md border border-red-500/25 bg-red-500/10 px-2.5 py-1.5 text-xs text-red-300 hover:bg-red-500/20 disabled:opacity-50 whitespace-nowrap shrink-0"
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

      {/* Create / Edit Collection Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-white/15 bg-[#0b0b0b] shadow-2xl">
            <div className="flex items-center justify-between gap-4 border-b border-white/10 px-6 py-4">
              <div>
                <h3 className="text-base font-semibold text-white">
                  {form.id ? 'Modifier la collection' : 'Nouvelle collection éditoriale'}
                </h3>
                <p className="text-xs text-[#a3a3a3] mt-0.5">
                  Associez vos albums Souvenirs et vidéos Backstage existants dans cette collection.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="rounded-md border border-white/10 p-1.5 text-[#a3a3a3] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2 space-y-1.5">
                  <label className="block text-xs font-medium text-[#d4d4d4]">
                    Nom de la collection *
                  </label>
                  <input
                    type="text"
                    value={form.title}
                    onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                    placeholder="Ex. Saison Automne 2026"
                    className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#737373] focus:border-[#D4AF37]/60 focus:outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#d4d4d4]">Statut</label>
                  <select
                    value={form.status}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, status: e.target.value as PublishStatus }))
                    }
                    className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#D4AF37]/60 focus:outline-none"
                  >
                    <option value="draft">Brouillon</option>
                    <option value="published">Publié</option>
                    <option value="archived">Archivé</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2 space-y-1.5">
                  <label className="block text-xs font-medium text-[#d4d4d4]">Description</label>
                  <textarea
                    rows={2}
                    value={form.description}
                    onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                    placeholder="Ligne éditoriale ou contexte de cette sélection…"
                    className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#737373] focus:border-[#D4AF37]/60 focus:outline-none"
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
                      setForm((p) => ({ ...p, sort_order: Number(e.target.value) || 0 }))
                    }
                    className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-sm text-white tabular-nums focus:border-[#D4AF37]/60 focus:outline-none"
                  />
                </div>
              </div>

              <SingleMediaDropzone
                mode="image"
                label="Image de couverture"
                buttonLabel="Choisir une couverture"
                file={coverFile}
                existingPreviewUrl={resolveMediaUrl(form.existingCoverPath, signedUrls)}
                existingFileName={
                  form.existingCoverPath ? form.existingCoverPath.split('/').pop() || null : null
                }
                uploadProgress={coverProgress}
                onSelectFile={setCoverFile}
                onRemoveExisting={() => setForm((p) => ({ ...p, existingCoverPath: null }))}
              />

              {/* Associated content picker */}
              <div className="border-t border-white/10 pt-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#a3a3a3]">
                      Contenus associés
                    </p>
                    <p className="text-xs text-[#737373] mt-0.5 tabular-nums">
                      {form.selectedAlbumIds.length} album{form.selectedAlbumIds.length > 1 ? 's' : ''} ·{' '}
                      {form.selectedVideoIds.length} vidéo{form.selectedVideoIds.length > 1 ? 's' : ''} sélectionné(s)
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPickerTab('albums')}
                      className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition whitespace-nowrap shrink-0 ${
                        pickerTab === 'albums'
                          ? 'bg-white text-black'
                          : 'border border-white/10 bg-[#141414] text-[#a3a3a3] hover:text-white'
                      }`}
                    >
                      <Camera className="h-3.5 w-3.5" />
                      Albums ({albums.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setPickerTab('videos')}
                      className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition whitespace-nowrap shrink-0 ${
                        pickerTab === 'videos'
                          ? 'bg-white text-black'
                          : 'border border-white/10 bg-[#141414] text-[#a3a3a3] hover:text-white'
                      }`}
                    >
                      <Film className="h-3.5 w-3.5" />
                      Vidéos Backstage ({videos.length})
                    </button>
                  </div>
                </div>

                {pickerTab === 'albums' ? (
                  albums.length === 0 ? (
                    <p className="rounded-md border border-white/10 bg-[#0f0f0f] p-4 text-xs text-[#737373]">
                      Aucun album Souvenirs disponible pour le moment.
                    </p>
                  ) : (
                    <div className="max-h-56 overflow-y-auto divide-y divide-white/10 rounded-md border border-white/10 bg-[#0e0e0e]">
                      {albums.map((album) => {
                        const selected = form.selectedAlbumIds.includes(album.id);
                        return (
                          <button
                            key={album.id}
                            type="button"
                            onClick={() => toggleAlbumSelection(album.id)}
                            className={`flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition ${
                              selected ? 'bg-[#D4AF37]/10' : 'hover:bg-white/[0.03]'
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="truncate text-xs font-medium text-white">
                                {album.title}
                              </p>
                              <p className="text-[11px] text-[#737373] tabular-nums">
                                {photoCountByAlbum[album.id] || 0} photos ·{' '}
                                {STATUS_LABELS[album.status] || album.status}
                              </p>
                            </div>
                            <span
                              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border ${
                                selected
                                  ? 'border-[#D4AF37] bg-[#D4AF37] text-black'
                                  : 'border-white/20 bg-transparent'
                              }`}
                            >
                              {selected && <Check className="h-3.5 w-3.5" />}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )
                ) : videos.length === 0 ? (
                  <p className="rounded-md border border-white/10 bg-[#0f0f0f] p-4 text-xs text-[#737373]">
                    Aucune vidéo Backstage disponible pour le moment.
                  </p>
                ) : (
                  <div className="max-h-56 overflow-y-auto divide-y divide-white/10 rounded-md border border-white/10 bg-[#0e0e0e]">
                    {videos.map((video) => {
                      const selected = form.selectedVideoIds.includes(video.id);
                      return (
                        <button
                          key={video.id}
                          type="button"
                          onClick={() => toggleVideoSelection(video.id)}
                          className={`flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition ${
                            selected ? 'bg-[#D4AF37]/10' : 'hover:bg-white/[0.03]'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="truncate text-xs font-medium text-white">{video.title}</p>
                            <p className="text-[11px] text-[#737373] tabular-nums">
                              {[video.artist_name, video.duration, STATUS_LABELS[video.status]]
                                .filter(Boolean)
                                .join(' · ')}
                            </p>
                          </div>
                          <span
                            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border ${
                              selected
                                ? 'border-[#D4AF37] bg-[#D4AF37] text-black'
                                : 'border-white/20 bg-transparent'
                            }`}
                          >
                            {selected && <Check className="h-3.5 w-3.5" />}
                          </span>
                        </button>
                      );
                    })}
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

            <div className="flex items-center justify-end gap-2 border-t border-white/10 bg-[#080808] px-6 py-4">
              <button
                type="button"
                disabled={saving}
                onClick={() => setIsModalOpen(false)}
                className="rounded-md border border-white/15 bg-[#141414] px-4 py-2 text-xs font-medium text-white hover:bg-[#1c1c1c] whitespace-nowrap shrink-0"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleSaveCollection}
                className="inline-flex items-center gap-2 rounded-md bg-[#D4AF37] px-4 py-2 text-xs font-semibold text-black hover:bg-[#e3c04f] disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {form.id ? 'Enregistrer la collection' : 'Créer la collection'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

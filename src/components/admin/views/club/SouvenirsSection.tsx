import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Archive,
  ArrowLeft,
  Bell,
  Camera,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Eye,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  MapPin,
  Mic2,
  Plus,
  RotateCcw,
  Save,
  Search,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { supabase } from '../../../../lib/supabaseClient';
import { apiFetchJson, emitStoreSync } from '../../../../lib/apiClient';
import { MediaPickerModal } from '../../MediaPickerModal';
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

type SouvenirsSubTab = 'albums' | 'artists' | 'venues';
type StatusFilter = 'all' | PublishStatus;

interface SouvenirArtistEntity {
  id: string;
  slug: string;
  name: string;
  coverUrl?: string;
  coverStoragePath?: string;
  resolvedCoverUrl?: string;
  bio?: string;
  status: PublishStatus;
  createdAt?: string;
  updatedAt?: string;
}

interface SouvenirVenueEntity {
  id: string;
  slug: string;
  name: string;
  city?: string;
  country?: string;
  address?: string;
  coverUrl?: string;
  coverStoragePath?: string;
  resolvedCoverUrl?: string;
  description?: string;
  status: PublishStatus;
  createdAt?: string;
  updatedAt?: string;
}

interface CreateAlbumFormState {
  title: string;
  description: string;
  artist_name: string;
  artist_names: string[];
  venue_id: string;
  venue_name: string;
  location: string;
  event_id: string;
  event_date: string;
}

const EMPTY_ALBUM_FORM: CreateAlbumFormState = {
  title: '',
  description: '',
  artist_name: '',
  artist_names: [],
  venue_id: '',
  venue_name: '',
  location: '',
  event_id: '',
  event_date: '',
};

type MediaPickerPurpose =
  | null
  | 'create_album_cover'
  | 'create_album_photo'
  | 'edit_album_cover'
  | 'edit_album_photo'
  | 'artist_cover'
  | 'venue_cover';

function mergeArtistNames(selectedList: string[], freeText: string): string[] {
  const fromText = freeText
    .split(/[,;&]/)
    .map((s) => s.trim())
    .filter(Boolean);
  const seen = new Set<string>();
  const merged: string[] = [];
  for (const name of [...selectedList, ...fromText]) {
    const clean = name.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(clean);
  }
  return merged;
}

export const SouvenirsSection: React.FC<SouvenirsSectionProps> = ({
  albums,
  photos,
  events,
  signedUrls,
  onRefresh,
  onNotify,
}) => {
  const [subTab, setSubTab] = useState<SouvenirsSubTab>('albums');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [search, setSearch] = useState('');
  const [selectedAlbumId, setSelectedAlbumId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteAlbumId, setConfirmDeleteAlbumId] = useState<string | null>(null);

  // Reusable Artists & Venues entities
  const [artists, setArtists] = useState<SouvenirArtistEntity[]>([]);
  const [venues, setVenues] = useState<SouvenirVenueEntity[]>([]);
  const [loadingEntities, setLoadingEntities] = useState(false);

  // MediaPickerModal target
  const [pickerPurpose, setPickerPurpose] = useState<MediaPickerPurpose>(null);

  // Artist CRUD form
  const [editingArtistId, setEditingArtistId] = useState<string | null>(null);
  const [artistName, setArtistName] = useState('');
  const [artistBio, setArtistBio] = useState('');
  const [artistStatus, setArtistStatus] = useState<PublishStatus>('published');
  const [artistCoverUrl, setArtistCoverUrl] = useState('');
  const [artistCoverFile, setArtistCoverFile] = useState<File | null>(null);
  const [artistCoverProgress, setArtistCoverProgress] = useState<number | null>(null);
  const [savingArtist, setSavingArtist] = useState(false);
  const [artistSearch, setArtistSearch] = useState('');

  // Venue CRUD form
  const [editingVenueId, setEditingVenueId] = useState<string | null>(null);
  const [venueName, setVenueName] = useState('');
  const [venueCity, setVenueCity] = useState('');
  const [venueCountry, setVenueCountry] = useState('');
  const [venueAddress, setVenueAddress] = useState('');
  const [venueDescription, setVenueDescription] = useState('');
  const [venueStatus, setVenueStatus] = useState<PublishStatus>('published');
  const [venueCoverUrl, setVenueCoverUrl] = useState('');
  const [venueCoverFile, setVenueCoverFile] = useState<File | null>(null);
  const [venueCoverProgress, setVenueCoverProgress] = useState<number | null>(null);
  const [savingVenue, setSavingVenue] = useState(false);
  const [venueSearch, setVenueSearch] = useState('');

  // Create Album modal
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState<CreateAlbumFormState>(EMPTY_ALBUM_FORM);
  const [createCoverFile, setCreateCoverFile] = useState<File | null>(null);
  const [createCoverUrl, setCreateCoverUrl] = useState<string>('');
  const [createCoverProgress, setCreateCoverProgress] = useState<number | null>(null);
  const [createPhotosQueue, setCreatePhotosQueue] = useState<QueuedPhotoItem[]>([]);
  const [createLibraryPhotos, setCreateLibraryPhotos] = useState<string[]>([]);
  const [createNotifyMembers, setCreateNotifyMembers] = useState(false);
  const [createNotifyTitle, setCreateNotifyTitle] = useState('');
  const [createNotifyMessage, setCreateNotifyMessage] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [createSavingTarget, setCreateSavingTarget] = useState<'draft' | 'published' | null>(null);
  const [previewNewAlbumOpen, setPreviewNewAlbumOpen] = useState(false);

  // Album Detail Workspace state
  const [editTitle, setEditTitle] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editArtist, setEditArtist] = useState('');
  const [editArtistNames, setEditArtistNames] = useState<string[]>([]);
  const [editVenueId, setEditVenueId] = useState('');
  const [editVenueName, setEditVenueName] = useState('');
  const [editLocation, setEditLocation] = useState('');
  const [editEventId, setEditEventId] = useState('');
  const [editEventDate, setEditEventDate] = useState('');
  const [editStatus, setEditStatus] = useState<PublishStatus>('draft');
  const [newCoverFile, setNewCoverFile] = useState<File | null>(null);
  const [newCoverLibraryUrl, setNewCoverLibraryUrl] = useState<string>('');
  const [newCoverProgress, setNewCoverProgress] = useState<number | null>(null);
  const [editNotifyMembers, setEditNotifyMembers] = useState(false);
  const [editNotifyTitle, setEditNotifyTitle] = useState('');
  const [editNotifyMessage, setEditNotifyMessage] = useState('');
  const [savingAlbumMeta, setSavingAlbumMeta] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  // Add photos directly to existing album
  const [addPhotosQueue, setAddPhotosQueue] = useState<QueuedPhotoItem[]>([]);
  const [uploadingPhotos, setUploadingPhotos] = useState(false);
  const [addingLibraryPhoto, setAddingLibraryPhoto] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<{ url: string; caption?: string } | null>(null);

  const loadEntities = useCallback(async () => {
    setLoadingEntities(true);
    try {
      const data = await apiFetchJson<{
        success: boolean;
        artists: SouvenirArtistEntity[];
        venues: SouvenirVenueEntity[];
      }>('/api/admin/souvenirs/entities', { requireAdminKey: true });
      setArtists(data.artists || []);
      setVenues(data.venues || []);
    } catch {
      // Non-blocking: album management stays operational even if entities API is temporarily unreachable
    } finally {
      setLoadingEntities(false);
    }
  }, []);

  useEffect(() => {
    void loadEntities();
  }, [loadEntities]);

  const eventMap = useMemo(() => {
    const map: Record<string, ClubEventOption> = {};
    events.forEach((ev) => {
      map[ev.id] = ev;
    });
    return map;
  }, [events]);

  const venueMap = useMemo(() => {
    const map: Record<string, SouvenirVenueEntity> = {};
    venues.forEach((v) => {
      map[v.id] = v;
    });
    return map;
  }, [venues]);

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
    const existingNames = Array.isArray(selectedAlbum.artist_names) && selectedAlbum.artist_names.length > 0
      ? selectedAlbum.artist_names
      : (selectedAlbum.artist_name || '')
          .split(/[,;&]/)
          .map((s) => s.trim())
          .filter(Boolean);
    const catalogNamesLower = new Set(artists.map((a) => a.name.toLowerCase()));
    const matchedCatalog = existingNames.filter((n) => catalogNamesLower.has(n.toLowerCase()));
    const extraCustom = existingNames.filter((n) => !catalogNamesLower.has(n.toLowerCase()));
    setEditArtistNames(matchedCatalog);
    setEditArtist(extraCustom.join(', '));
    setEditVenueId(selectedAlbum.venue_id || '');
    setEditVenueName(selectedAlbum.venue_name || '');
    setEditLocation(selectedAlbum.location || '');
    setEditEventId(selectedAlbum.event_id || '');
    setEditEventDate(selectedAlbum.event_date || eventMap[selectedAlbum.event_id]?.date || '');
    setEditStatus(selectedAlbum.status || 'draft');
    setNewCoverFile(null);
    setNewCoverLibraryUrl('');
    setNewCoverProgress(null);
    setEditNotifyMembers(false);
    setEditNotifyTitle('');
    setEditNotifyMessage('');
    setDetailError(null);
  }, [selectedAlbum, eventMap, artists]);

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
      const artistsJoined = (album.artist_names || []).join(' ');
      return (
        album.title.toLowerCase().includes(q) ||
        (album.description || '').toLowerCase().includes(q) ||
        (album.artist_name || '').toLowerCase().includes(q) ||
        artistsJoined.toLowerCase().includes(q) ||
        (album.venue_name || '').toLowerCase().includes(q) ||
        (album.location || '').toLowerCase().includes(q) ||
        evTitle.toLowerCase().includes(q)
      );
    });
  }, [albums, statusFilter, search, eventMap]);

  const filteredArtists = useMemo(() => {
    const q = artistSearch.trim().toLowerCase();
    if (!q) return artists;
    return artists.filter(
      (a) =>
        a.name.toLowerCase().includes(q) ||
        (a.bio || '').toLowerCase().includes(q)
    );
  }, [artists, artistSearch]);

  const filteredVenues = useMemo(() => {
    const q = venueSearch.trim().toLowerCase();
    if (!q) return venues;
    return venues.filter(
      (v) =>
        v.name.toLowerCase().includes(q) ||
        (v.city || '').toLowerCase().includes(q) ||
        (v.country || '').toLowerCase().includes(q)
    );
  }, [venues, venueSearch]);

  const existingAlbumForCreateEvent = useMemo(() => {
    if (!createForm.event_id) return null;
    return albums.find((a) => a.event_id === createForm.event_id) || null;
  }, [albums, createForm.event_id]);

  const notifySouvenirsPublication = async (
    albumId: string,
    albumTitle: string,
    customTitle: string,
    customMessage: string
  ) => {
    try {
      await apiFetchJson('/api/admin/club/notify-publication', {
        method: 'POST',
        requireAdminKey: true,
        body: JSON.stringify({
          sectionKey: 'souvenirs',
          entityId: albumId,
          title: customTitle.trim() || undefined,
          message: customMessage.trim() || `Nouvel album disponible dans Souvenirs : ${albumTitle}`,
          linkPage: 'souvenirs',
          linkParams: { tab: 'concerts', id: albumId },
        }),
      });
    } catch {
      // Non-blocking notification failure never blocks album publication
    }
  };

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
    setCreateCoverUrl('');
    setCreateCoverProgress(null);
    setCreatePhotosQueue([]);
    setCreateLibraryPhotos([]);
    setCreateNotifyMembers(false);
    setCreateNotifyTitle('');
    setCreateNotifyMessage('');
    setCreateError(null);
    setCreateSavingTarget(null);
    setPreviewNewAlbumOpen(false);
  };

  const openCreateModal = () => {
    resetCreateModal();
    const availableEvent = events.find((ev) => !albums.some((a) => a.event_id === ev.id));
    if (availableEvent) {
      setCreateForm({
        ...EMPTY_ALBUM_FORM,
        title: `Souvenirs — ${availableEvent.title}`,
        artist_name: availableEvent.artist || '',
        event_id: availableEvent.id,
        event_date: availableEvent.date || '',
      });
    }
    setIsCreateOpen(true);
  };

  const toggleCreateArtist = (name: string) => {
    setCreateForm((prev) => {
      const exists = prev.artist_names.some((n) => n.toLowerCase() === name.toLowerCase());
      return {
        ...prev,
        artist_names: exists
          ? prev.artist_names.filter((n) => n.toLowerCase() !== name.toLowerCase())
          : [...prev.artist_names, name],
      };
    });
  };

  const toggleEditArtist = (name: string) => {
    setEditArtistNames((prev) => {
      const exists = prev.some((n) => n.toLowerCase() === name.toLowerCase());
      return exists
        ? prev.filter((n) => n.toLowerCase() !== name.toLowerCase())
        : [...prev, name];
    });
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
      let coverPath: string | null = createCoverUrl.trim() || null;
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

      const mergedArtists = mergeArtistNames(createForm.artist_names, createForm.artist_name);
      const linkedVenue = createForm.venue_id ? venueMap[createForm.venue_id] : null;
      const finalVenueName = linkedVenue?.name || createForm.venue_name.trim() || null;
      const finalLocation =
        createForm.location.trim() ||
        [linkedVenue?.city, linkedVenue?.country].filter(Boolean).join(', ') ||
        null;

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
        artist_name: mergedArtists.join(', ') || null,
        artist_names: mergedArtists,
        venue_id: linkedVenue?.id || null,
        venue_name: finalVenueName,
        location: finalLocation,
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

      let firstUploadedPath: string | null = null;
      let sortIndex = 0;

      // 1. Insert photos selected from the shared Media Library (no file duplication)
      for (const libUrl of createLibraryPhotos) {
        const { error: libErr } = await supabase.from('club_moment_media').insert({
          album_id: createdAlbum.id,
          storage_path: libUrl,
          media_type: 'image',
          downloadable: true,
          sort_order: sortIndex++,
        });
        if (!libErr && !firstUploadedPath) {
          firstUploadedPath = libUrl;
        }
      }

      // 2. Upload new photo files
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
            sort_order: sortIndex++,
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
      }

      if (!coverPath && firstUploadedPath) {
        await supabase
          .from('club_moment_albums')
          .update({ cover_path: firstUploadedPath, updated_at: new Date().toISOString() })
          .eq('id', createdAlbum.id);
      }

      if (targetStatus === 'published' && createNotifyMembers) {
        await notifySouvenirsPublication(
          createdAlbum.id,
          createdAlbum.title,
          createNotifyTitle,
          createNotifyMessage
        );
      }

      await onRefresh();
      emitStoreSync('souvenirs');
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
      let coverPath = newCoverLibraryUrl.trim() || selectedAlbum.cover_path || null;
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

      const mergedArtists = mergeArtistNames(editArtistNames, editArtist);
      const linkedVenue = editVenueId ? venueMap[editVenueId] : null;
      const finalVenueName = linkedVenue?.name || editVenueName.trim() || null;
      const finalLocation =
        editLocation.trim() ||
        [linkedVenue?.city, linkedVenue?.country].filter(Boolean).join(', ') ||
        null;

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
        artist_name: mergedArtists.join(', ') || null,
        artist_names: mergedArtists,
        venue_id: linkedVenue?.id || null,
        venue_name: finalVenueName,
        location: finalLocation,
        event_date: editEventDate.trim() || null,
      };

      const { error } = await resilientSupabaseWrite(async (useBaseOnly) =>
        supabase
          .from('club_moment_albums')
          .update(useBaseOnly ? basePayload : fullPayload)
          .eq('id', selectedAlbum.id)
      );

      if (error) throw error;

      if (editStatus === 'published' && editNotifyMembers) {
        await notifySouvenirsPublication(
          selectedAlbum.id,
          editTitle.trim(),
          editNotifyTitle,
          editNotifyMessage
        );
        setEditNotifyMembers(false);
        setEditNotifyTitle('');
        setEditNotifyMessage('');
      }

      setNewCoverFile(null);
      setNewCoverLibraryUrl('');
      setNewCoverProgress(null);
      await onRefresh();
      emitStoreSync('souvenirs');
      onNotify('Informations de l’album enregistrées.', 'success');
    } catch (err) {
      setDetailError(
        err instanceof Error ? err.message : 'Impossible de mettre à jour cet album.'
      );
    } finally {
      setSavingAlbumMeta(false);
    }
  };

  const handleAddLibraryPhotoToSelectedAlbum = async (fileUrl: string) => {
    if (!supabase || !selectedAlbum || !fileUrl) return;
    setAddingLibraryPhoto(true);
    try {
      const nextOrder =
        selectedAlbumPhotos.reduce((max, p) => Math.max(max, p.sort_order ?? 0), -1) + 1;
      const { error } = await supabase.from('club_moment_media').insert({
        album_id: selectedAlbum.id,
        storage_path: fileUrl,
        media_type: 'image',
        downloadable: true,
        sort_order: nextOrder,
      });
      if (error) throw error;

      if (!selectedAlbum.cover_path) {
        await supabase
          .from('club_moment_albums')
          .update({ cover_path: fileUrl, updated_at: new Date().toISOString() })
          .eq('id', selectedAlbum.id);
      }

      await onRefresh();
      emitStoreSync('souvenirs');
      onNotify('Photo associée depuis la médiathèque (sans duplication).', 'success');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Impossible d’associer cette photo.',
        'error'
      );
    } finally {
      setAddingLibraryPhoto(false);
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
        prev.map((q) =>
          q.id === item.id ? { ...q, status: 'uploading', progress: 15, error: undefined } : q
        )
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
    emitStoreSync('souvenirs');
    setUploadingPhotos(false);

    if (successCount > 0) {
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
      emitStoreSync('souvenirs');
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
      emitStoreSync('souvenirs');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Impossible de réorganiser les photos.',
        'error'
      );
    } finally {
      setBusyId(null);
    }
  };

  // Safe disassociation ONLY: never physically delete shared media files from storage
  const handleDeletePhoto = async (photo: MomentPhoto) => {
    if (!supabase) return;
    setBusyId(photo.id);
    try {
      const { error } = await supabase.from('club_moment_media').delete().eq('id', photo.id);
      if (error) throw error;
      await onRefresh();
      emitStoreSync('souvenirs');
      onNotify('Photo dissociée de l’album (fichier conservé dans le stockage).', 'success');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Impossible de retirer cette photo.',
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
      emitStoreSync('souvenirs');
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

  // Safe album deletion: removes album record without physically deleting shared storage assets
  const handleDeleteAlbum = async (album: MomentAlbum) => {
    if (!supabase) return;
    setBusyId(album.id);
    try {
      const { error } = await supabase.from('club_moment_albums').delete().eq('id', album.id);
      if (error) throw error;
      setConfirmDeleteAlbumId(null);
      if (selectedAlbumId === album.id) setSelectedAlbumId(null);
      await onRefresh();
      emitStoreSync('souvenirs');
      onNotify('Album supprimé (les fichiers médias partagés restent protégés).', 'success');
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
  // ARTISTS CRUD
  // =========================================================================
  const resetArtistForm = () => {
    setEditingArtistId(null);
    setArtistName('');
    setArtistBio('');
    setArtistStatus('published');
    setArtistCoverUrl('');
    setArtistCoverFile(null);
    setArtistCoverProgress(null);
  };

  const startEditArtist = (a: SouvenirArtistEntity) => {
    setEditingArtistId(a.id);
    setArtistName(a.name);
    setArtistBio(a.bio || '');
    setArtistStatus(a.status || 'published');
    setArtistCoverUrl(a.coverUrl || a.resolvedCoverUrl || '');
    setArtistCoverFile(null);
    setArtistCoverProgress(null);
  };

  const handleSaveArtist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!artistName.trim()) {
      onNotify('Veuillez saisir le nom de l’artiste.', 'error');
      return;
    }
    setSavingArtist(true);
    try {
      let coverStoragePath: string | undefined;
      let finalCoverUrl = artistCoverUrl.trim();
      if (artistCoverFile) {
        const up = await uploadClubFile(artistCoverFile, 'souvenirs/artists', (p) =>
          setArtistCoverProgress(p)
        );
        if (up.error) {
          onNotify(up.error, 'error');
          setSavingArtist(false);
          return;
        }
        coverStoragePath = up.path;
        finalCoverUrl = up.path;
      }

      await apiFetchJson<{ success: boolean; artist: SouvenirArtistEntity }>(
        '/api/admin/souvenirs/artists',
        {
          method: 'POST',
          requireAdminKey: true,
          body: JSON.stringify({
            id: editingArtistId || undefined,
            name: artistName.trim(),
            bio: artistBio.trim(),
            status: artistStatus,
            coverUrl: finalCoverUrl || undefined,
            coverStoragePath,
          }),
        }
      );

      await loadEntities();
      emitStoreSync('souvenirs');
      resetArtistForm();
      onNotify(editingArtistId ? 'Artiste mis à jour.' : 'Artiste créé.', 'success');
    } catch (err: any) {
      onNotify(err.message || 'Impossible d’enregistrer cet artiste.', 'error');
    } finally {
      setSavingArtist(false);
    }
  };

  const handleDeleteArtist = async (id: string) => {
    setBusyId(`artist_${id}`);
    try {
      await apiFetchJson(`/api/admin/souvenirs/artists/${id}`, {
        method: 'DELETE',
        requireAdminKey: true,
      });
      if (editingArtistId === id) resetArtistForm();
      await loadEntities();
      emitStoreSync('souvenirs');
      onNotify('Artiste supprimé du répertoire.', 'info');
    } catch (err: any) {
      onNotify(err.message || 'Suppression impossible.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  // =========================================================================
  // VENUES CRUD
  // =========================================================================
  const resetVenueForm = () => {
    setEditingVenueId(null);
    setVenueName('');
    setVenueCity('');
    setVenueCountry('');
    setVenueAddress('');
    setVenueDescription('');
    setVenueStatus('published');
    setVenueCoverUrl('');
    setVenueCoverFile(null);
    setVenueCoverProgress(null);
  };

  const startEditVenue = (v: SouvenirVenueEntity) => {
    setEditingVenueId(v.id);
    setVenueName(v.name);
    setVenueCity(v.city || '');
    setVenueCountry(v.country || '');
    setVenueAddress(v.address || '');
    setVenueDescription(v.description || '');
    setVenueStatus(v.status || 'published');
    setVenueCoverUrl(v.coverUrl || v.resolvedCoverUrl || '');
    setVenueCoverFile(null);
    setVenueCoverProgress(null);
  };

  const handleSaveVenue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!venueName.trim()) {
      onNotify('Veuillez saisir le nom du lieu.', 'error');
      return;
    }
    setSavingVenue(true);
    try {
      let coverStoragePath: string | undefined;
      let finalCoverUrl = venueCoverUrl.trim();
      if (venueCoverFile) {
        const up = await uploadClubFile(venueCoverFile, 'souvenirs/venues', (p) =>
          setVenueCoverProgress(p)
        );
        if (up.error) {
          onNotify(up.error, 'error');
          setSavingVenue(false);
          return;
        }
        coverStoragePath = up.path;
        finalCoverUrl = up.path;
      }

      await apiFetchJson<{ success: boolean; venue: SouvenirVenueEntity }>(
        '/api/admin/souvenirs/venues',
        {
          method: 'POST',
          requireAdminKey: true,
          body: JSON.stringify({
            id: editingVenueId || undefined,
            name: venueName.trim(),
            city: venueCity.trim(),
            country: venueCountry.trim(),
            address: venueAddress.trim(),
            description: venueDescription.trim(),
            status: venueStatus,
            coverUrl: finalCoverUrl || undefined,
            coverStoragePath,
          }),
        }
      );

      await loadEntities();
      emitStoreSync('souvenirs');
      resetVenueForm();
      onNotify(editingVenueId ? 'Lieu mis à jour.' : 'Lieu créé.', 'success');
    } catch (err: any) {
      onNotify(err.message || 'Impossible d’enregistrer ce lieu.', 'error');
    } finally {
      setSavingVenue(false);
    }
  };

  const handleDeleteVenue = async (id: string) => {
    setBusyId(`venue_${id}`);
    try {
      await apiFetchJson(`/api/admin/souvenirs/venues/${id}`, {
        method: 'DELETE',
        requireAdminKey: true,
      });
      if (editingVenueId === id) resetVenueForm();
      await loadEntities();
      emitStoreSync('souvenirs');
      onNotify('Lieu supprimé du répertoire.', 'info');
    } catch (err: any) {
      onNotify(err.message || 'Suppression impossible.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  // Handle MediaPickerModal selection across all targets
  const handleMediaSelected = (url: string) => {
    const purpose = pickerPurpose;
    setPickerPurpose(null);
    if (!url) return;
    if (purpose === 'create_album_cover') {
      setCreateCoverUrl(url);
      setCreateCoverFile(null);
    } else if (purpose === 'create_album_photo') {
      setCreateLibraryPhotos((prev) => (prev.includes(url) ? prev : [...prev, url]));
    } else if (purpose === 'edit_album_cover') {
      setNewCoverLibraryUrl(url);
      setNewCoverFile(null);
    } else if (purpose === 'edit_album_photo') {
      void handleAddLibraryPhotoToSelectedAlbum(url);
    } else if (purpose === 'artist_cover') {
      setArtistCoverUrl(url);
      setArtistCoverFile(null);
    } else if (purpose === 'venue_cover') {
      setVenueCoverUrl(url);
      setVenueCoverFile(null);
    }
  };

  const pickerTitle =
    pickerPurpose === 'artist_cover'
      ? 'Choisir un portrait d’artiste'
      : pickerPurpose === 'venue_cover'
        ? 'Choisir un visuel pour ce lieu'
        : pickerPurpose === 'create_album_cover' || pickerPurpose === 'edit_album_cover'
          ? 'Choisir une couverture depuis la médiathèque'
          : 'Associer une photo depuis la médiathèque';

  // =========================================================================
  // ALBUM DETAIL WORKSPACE (Open existing album -> edit + add photos)
  // =========================================================================
  if (selectedAlbum) {
    const coverUrl =
      newCoverLibraryUrl ||
      resolveMediaUrl(selectedAlbum.cover_path, signedUrls);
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
              className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#141414] px-3 py-1.5 text-xs font-medium text-white transition hover:border-white/30 hover:bg-[#1c1c1c] whitespace-nowrap shrink-0 cursor-pointer"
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
                <span className="text-xs text-red-200">Supprimer cet album ?</span>
                <button
                  type="button"
                  disabled={busyId === selectedAlbum.id}
                  onClick={() => handleDeleteAlbum(selectedAlbum)}
                  className="rounded bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-500 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Confirmer
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteAlbumId(null)}
                  className="rounded border border-white/15 px-2.5 py-1 text-xs text-white hover:bg-white/10 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Annuler
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDeleteAlbumId(selectedAlbum.id)}
                className="inline-flex items-center gap-1.5 rounded-md border border-red-500/25 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-300 transition hover:bg-red-500/20 whitespace-nowrap shrink-0 cursor-pointer"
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
                Importez de nouveaux clichés ou réutilisez une photo déjà présente dans la médiathèque sans la dupliquer.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={addingLibraryPhoto}
                onClick={() => setPickerPurpose('edit_album_photo')}
                className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#141414] px-3 py-2 text-xs font-medium text-white hover:border-white/30 hover:bg-[#1c1c1c] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {addingLibraryPhoto ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ImageIcon className="h-3.5 w-3.5" />
                )}
                Choisir dans la médiathèque
              </button>
              {pendingPhotoCount > 0 && (
                <button
                  type="button"
                  disabled={uploadingPhotos}
                  onClick={handleUploadPhotosToExistingAlbum}
                  className="inline-flex items-center justify-center gap-2 rounded-md bg-[#D4AF37] px-4 py-2 text-xs font-semibold text-black transition hover:bg-[#e3c04f] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {uploadingPhotos ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Upload className="h-3.5 w-3.5" />
                  )}
                  Importer {pendingPhotoCount} photo{pendingPhotoCount > 1 ? 's' : ''}
                </button>
              )}
            </div>
          </div>

          <MultiPhotoDropzone
            items={addPhotosQueue}
            disabled={uploadingPhotos}
            onAddFiles={(files) => enqueueFiles(setAddPhotosQueue, files)}
            onRemoveItem={(id) => removeQueuedFile(setAddPhotosQueue, id)}
            title="Déposez vos nouvelles photos ici"
            buttonLabel="Importer des fichiers"
          />
        </div>

        {/* Section 2: Photos already inside this album */}
        <div className="rounded-lg border border-white/10 bg-[#0b0b0b] p-5 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-white">
              Photographies de l’album ({selectedAlbumPhotos.length})
            </h3>
            <p className="text-xs text-[#737373] mt-0.5">
              Réorganisez l’ordre d’affichage, choisissez la couverture ou dissociez une photo (le fichier d’origine reste conservé).
            </p>
          </div>

          {selectedAlbumPhotos.length === 0 ? (
            <div className="rounded-md border border-dashed border-white/10 bg-[#080808] py-10 text-center text-xs text-[#737373]">
              Aucune photo dans cet album pour le moment. Importez vos clichés ou choisissez-en depuis la médiathèque.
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
                      className="group relative aspect-[4/3] w-full overflow-hidden bg-black block cursor-pointer"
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
                          className="rounded border border-white/10 bg-[#181818] p-1 text-[#d4d4d4] hover:border-white/25 hover:text-white disabled:opacity-30 cursor-pointer"
                        >
                          <ChevronLeft className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={isPhotoBusy || index === selectedAlbumPhotos.length - 1}
                          onClick={() => handleReorderPhoto(index, 1)}
                          title="Déplacer à droite"
                          className="rounded border border-white/10 bg-[#181818] p-1 text-[#d4d4d4] hover:border-white/25 hover:text-white disabled:opacity-30 cursor-pointer"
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
                            className="inline-flex items-center gap-1 rounded border border-white/15 bg-[#181818] px-2 py-1 text-[11px] font-medium text-white hover:border-[#D4AF37]/60 hover:text-[#D4AF37] disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Star className="h-3 w-3" />
                            Couverture
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isPhotoBusy}
                          onClick={() => handleDeletePhoto(photo)}
                          className="inline-flex items-center gap-1 rounded border border-red-500/25 bg-red-500/10 px-2 py-1 text-[11px] font-medium text-red-300 hover:bg-red-500/20 disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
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

        {/* Section 3: Edit album details, artists, venue, cover & publish notification */}
        <div className="rounded-lg border border-white/10 bg-[#0b0b0b] p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-white">Informations du concert (album)</h3>
              <p className="text-xs text-[#737373] mt-0.5">
                Reliez cet album à un lieu réutilisable, plusieurs artistes et sa couverture officielle.
              </p>
            </div>
            <button
              type="button"
              disabled={savingAlbumMeta}
              onClick={handleSaveAlbumMeta}
              className="inline-flex items-center gap-2 rounded-md bg-white px-4 py-2 text-xs font-semibold text-black transition hover:bg-[#e5e5e5] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {savingAlbumMeta && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Enregistrer les informations
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-5 space-y-2.5">
              <SingleMediaDropzone
                mode="image"
                label="Image de couverture"
                buttonLabel="Importer une couverture"
                file={newCoverFile}
                existingPreviewUrl={coverUrl}
                existingFileName={
                  newCoverLibraryUrl
                    ? newCoverLibraryUrl.split('/').pop() || 'mediatheque.jpg'
                    : selectedAlbum.cover_path
                      ? selectedAlbum.cover_path.split('/').pop() || 'couverture.jpg'
                      : null
                }
                uploadProgress={newCoverProgress}
                onSelectFile={(f) => {
                  setNewCoverFile(f);
                  if (f) setNewCoverLibraryUrl('');
                }}
              />
              <button
                type="button"
                onClick={() => setPickerPurpose('edit_album_cover')}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-md border border-white/15 bg-[#141414] px-3 py-2 text-xs font-medium text-white hover:border-white/30 hover:bg-[#1c1c1c] cursor-pointer"
              >
                <ImageIcon className="h-3.5 w-3.5" />
                Choisir la couverture dans la médiathèque
              </button>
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
                  rows={2}
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#D4AF37]/60 focus:outline-none"
                />
              </div>

              {/* Reusable Artists selector */}
              <div className="space-y-2">
                <label className="block text-xs font-medium text-[#d4d4d4]">
                  Artistes associés (sélection multiple)
                </label>
                {artists.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {artists.map((artist) => {
                      const active = editArtistNames.some(
                        (n) => n.toLowerCase() === artist.name.toLowerCase()
                      );
                      return (
                        <button
                          key={artist.id}
                          type="button"
                          onClick={() => toggleEditArtist(artist.name)}
                          className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition cursor-pointer ${
                            active
                              ? 'bg-white text-black'
                              : 'border border-white/15 bg-[#141414] text-[#b5b5b5] hover:border-white/30 hover:text-white'
                          }`}
                        >
                          {active && <Check className="h-3 w-3" />}
                          <span>{artist.name}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
                <input
                  type="text"
                  value={editArtist}
                  onChange={(e) => setEditArtist(e.target.value)}
                  placeholder="Autres artistes (séparés par une virgule, optionnel)"
                  className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-xs text-white placeholder-[#737373] focus:border-[#D4AF37]/60 focus:outline-none"
                />
              </div>

              {/* Venue & Event & Date */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#d4d4d4]">
                    Lieu associé (réutilisable)
                  </label>
                  <select
                    value={editVenueId}
                    onChange={(e) => {
                      const vid = e.target.value;
                      setEditVenueId(vid);
                      const v = venueMap[vid];
                      if (v) {
                        setEditVenueName(v.name);
                        setEditLocation([v.city, v.country].filter(Boolean).join(', '));
                      }
                    }}
                    className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#D4AF37]/60 focus:outline-none"
                  >
                    <option value="">Sélectionner un lieu du répertoire</option>
                    {venues.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                        {v.city ? ` — ${v.city}` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#d4d4d4]">
                    Lieu / Ville (texte libre)
                  </label>
                  <input
                    type="text"
                    value={editLocation}
                    onChange={(e) => setEditLocation(e.target.value)}
                    placeholder="Ex. Paris, France"
                    className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#737373] focus:border-[#D4AF37]/60 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
                    Date du concert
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

              {/* Optional notification on publish */}
              {editStatus === 'published' && (
                <div className="rounded-md border border-white/10 bg-[#121212] p-3.5 space-y-2.5">
                  <label className="flex items-center gap-2 text-xs font-medium text-white cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editNotifyMembers}
                      onChange={(e) => setEditNotifyMembers(e.target.checked)}
                      className="accent-white"
                    />
                    <Bell className="h-3.5 w-3.5 text-[#a3a3a3]" />
                    <span>Notifier les membres dans l’application lors de l’enregistrement</span>
                  </label>
                  {editNotifyMembers && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                      <input
                        type="text"
                        value={editNotifyTitle}
                        onChange={(e) => setEditNotifyTitle(e.target.value)}
                        placeholder="Titre de notification (optionnel)"
                        className="rounded-md border border-white/10 bg-black px-3 py-1.5 text-xs text-white placeholder-[#737373] focus:border-white/30 focus:outline-none"
                      />
                      <input
                        type="text"
                        value={editNotifyMessage}
                        onChange={(e) => setEditNotifyMessage(e.target.value)}
                        placeholder="Message personnalisé (optionnel)"
                        className="rounded-md border border-white/10 bg-black px-3 py-1.5 text-xs text-white placeholder-[#737373] focus:border-white/30 focus:outline-none"
                      />
                    </div>
                  )}
                </div>
              )}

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
                className="absolute -top-11 right-0 inline-flex items-center gap-1.5 rounded-md border border-white/20 bg-black/80 px-3 py-1.5 text-xs text-white hover:bg-white/10 cursor-pointer"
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

        <MediaPickerModal
          isOpen={pickerPurpose !== null}
          onClose={() => setPickerPurpose(null)}
          defaultFolder="souvenirs"
          title={pickerTitle}
          onSelect={handleMediaSelected}
        />
      </div>
    );
  }

  // =========================================================================
  // MAIN SOUVENIRS MANAGEMENT VIEW (Concerts | Artistes | Lieux)
  // =========================================================================
  return (
    <div className="space-y-6">
      {/* Header + Sub-tabs */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold text-white tracking-tight">
            Souvenirs — Concerts, Artistes &amp; Lieux
          </h2>
          <p className="text-sm text-[#a3a3a3]">
            Organisez vos albums de concerts, vos fiches artistes réutilisables et vos lieux officiels LUMAREEL.
          </p>
        </div>

        {subTab === 'albums' && (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center justify-center gap-2 rounded-md bg-[#D4AF37] px-4 py-2.5 text-xs font-semibold text-black transition hover:bg-[#e3c04f] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            Nouvel album concert
          </button>
        )}
      </div>

      {/* Internal Sub-Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-white/10 pb-3">
        {(
          [
            { id: 'albums' as const, label: 'Concerts (Albums)', count: albums.length, icon: Camera },
            { id: 'artists' as const, label: 'Artistes', count: artists.length, icon: Mic2 },
            { id: 'venues' as const, label: 'Lieux', count: venues.length, icon: MapPin },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-xs font-semibold transition whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'bg-white text-black'
                  : 'border border-white/10 bg-[#0d0d0d] text-[#a3a3a3] hover:border-white/25 hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{t.label}</span>
              <span className={`tabular-nums ${active ? 'text-black/70' : 'text-[#737373]'}`}>
                {t.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* ================================================================= */}
      {/* SUB-TAB 1: CONCERTS (ALBUMS) */}
      {/* ================================================================= */}
      {subTab === 'albums' && (
        <div className="space-y-6">
          {/* Filters */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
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
                placeholder="Rechercher un album, artiste, lieu…"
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
                    ? 'Créez un premier album puis associez vos artistes, un lieu et vos photographies officielles.'
                    : 'Essayez un autre filtre ou créez un nouvel album.'}
                </p>
              </div>
              {albums.length === 0 && (
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="inline-flex items-center gap-2 rounded-md bg-white px-4 py-2 text-xs font-semibold text-black hover:bg-[#e5e5e5] whitespace-nowrap shrink-0 cursor-pointer"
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
                const artistDisplay =
                  (album.artist_names && album.artist_names.length > 0
                    ? album.artist_names.join(', ')
                    : album.artist_name) || '';
                const venueDisplay = album.venue_name || album.location || '';

                return (
                  <div
                    key={album.id}
                    className="flex flex-col overflow-hidden rounded-lg border border-white/10 bg-[#0b0b0b] transition hover:border-white/25"
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedAlbumId(album.id)}
                      className="group relative aspect-[16/10] w-full overflow-hidden bg-black text-left cursor-pointer"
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
                          {[
                            artistDisplay,
                            venueDisplay,
                            album.event_date || ev?.date || formatFrDate(album.created_at),
                          ]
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
                              className="rounded bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-500 whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              Supprimer
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteAlbumId(null)}
                              className="rounded border border-white/15 px-2.5 py-1 text-xs text-white hover:bg-white/10 whitespace-nowrap shrink-0 cursor-pointer"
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
                            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-md bg-white px-3 py-1.5 text-xs font-semibold text-black transition hover:bg-[#e5e5e5] whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <FolderOpen className="h-3.5 w-3.5" />
                            Ouvrir &amp; gérer
                          </button>

                          {album.status === 'published' ? (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleQuickAlbumStatus(album, 'draft')}
                              title="Repasser en brouillon"
                              className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-[#141414] px-2.5 py-1.5 text-xs text-[#d4d4d4] hover:border-white/30 hover:text-white disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleQuickAlbumStatus(album, 'published')}
                              title="Publier l’album"
                              className="inline-flex items-center gap-1 rounded-md bg-[#D4AF37] px-2.5 py-1.5 text-xs font-semibold text-black hover:bg-[#e3c04f] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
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
                              className="inline-flex items-center rounded-md border border-white/10 bg-[#141414] p-1.5 text-[#a3a3a3] hover:border-white/25 hover:text-white disabled:opacity-50 cursor-pointer"
                            >
                              <Archive className="h-3.5 w-3.5" />
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmDeleteAlbumId(album.id)}
                            title="Supprimer l’album"
                            className="inline-flex items-center rounded-md border border-red-500/25 bg-red-500/10 p-1.5 text-red-300 hover:bg-red-500/20 disabled:opacity-50 cursor-pointer"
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
        </div>
      )}

      {/* ================================================================= */}
      {/* SUB-TAB 2: ARTISTES RÉUTILISABLES */}
      {/* ================================================================= */}
      {subTab === 'artists' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleSaveArtist}
            className="lg:col-span-5 rounded-lg border border-white/10 bg-[#0b0b0b] p-5 space-y-4 self-start"
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <h3 className="text-sm font-semibold text-white">
                  {editingArtistId ? 'Modifier l’artiste' : 'Nouvel artiste'}
                </h3>
                <p className="text-[11px] text-[#8a8a8a] mt-0.5">
                  Les artistes enregistrés ici s’affichent en portrait dans Souvenirs et sont réutilisables sur plusieurs concerts.
                </p>
              </div>
              {editingArtistId && (
                <button
                  type="button"
                  onClick={resetArtistForm}
                  className="p-1.5 rounded-md border border-white/10 text-[#a3a3a3] hover:text-white cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#d4d4d4]">Nom de l’artiste *</label>
              <input
                type="text"
                required
                value={artistName}
                onChange={(e) => setArtistName(e.target.value)}
                placeholder="Ex. Nom de scène"
                className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#737373] focus:border-[#D4AF37]/60 focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#d4d4d4]">Statut</label>
              <select
                value={artistStatus}
                onChange={(e) => setArtistStatus(e.target.value as PublishStatus)}
                className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#D4AF37]/60 focus:outline-none"
              >
                <option value="published">Publié</option>
                <option value="draft">Brouillon</option>
                <option value="archived">Archivé</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#d4d4d4]">
                Présentation (optionnelle)
              </label>
              <textarea
                rows={2}
                value={artistBio}
                onChange={(e) => setArtistBio(e.target.value)}
                placeholder="Quelques mots sur l’artiste…"
                className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#737373] focus:border-[#D4AF37]/60 focus:outline-none"
              />
            </div>

            <div className="space-y-2">
              <SingleMediaDropzone
                mode="image"
                label="Portrait de l’artiste (format 3:4 recommandé)"
                buttonLabel="Importer un portrait"
                file={artistCoverFile}
                existingPreviewUrl={artistCoverUrl || null}
                existingFileName={artistCoverUrl ? artistCoverUrl.split('/').pop() || 'portrait.jpg' : null}
                uploadProgress={artistCoverProgress}
                onSelectFile={(f) => {
                  setArtistCoverFile(f);
                  if (f) setArtistCoverUrl('');
                }}
              />
              <button
                type="button"
                onClick={() => setPickerPurpose('artist_cover')}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-md border border-white/15 bg-[#141414] px-3 py-2 text-xs font-medium text-white hover:border-white/30 hover:bg-[#1c1c1c] cursor-pointer"
              >
                <ImageIcon className="h-3.5 w-3.5" />
                Choisir un portrait dans la médiathèque
              </button>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              {editingArtistId && (
                <button
                  type="button"
                  onClick={resetArtistForm}
                  className="rounded-md border border-white/15 px-3.5 py-2 text-xs font-medium text-[#b5b5b5] hover:text-white cursor-pointer"
                >
                  Annuler
                </button>
              )}
              <button
                type="submit"
                disabled={savingArtist}
                className="inline-flex items-center gap-1.5 rounded-md bg-white px-4 py-2 text-xs font-semibold text-black hover:bg-[#e5e5e5] disabled:opacity-50 cursor-pointer"
              >
                {savingArtist ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : editingArtistId ? (
                  <Save className="h-3.5 w-3.5" />
                ) : (
                  <Plus className="h-3.5 w-3.5" />
                )}
                <span>{editingArtistId ? 'Enregistrer' : 'Créer l’artiste'}</span>
              </button>
            </div>
          </form>

          <div className="lg:col-span-7 rounded-lg border border-white/10 bg-[#0b0b0b] p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-3">
              <h3 className="text-sm font-semibold text-white">
                Répertoire des artistes ({filteredArtists.length})
              </h3>
              <div className="relative w-full sm:w-56">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#737373]" />
                <input
                  type="text"
                  value={artistSearch}
                  onChange={(e) => setArtistSearch(e.target.value)}
                  placeholder="Filtrer les artistes…"
                  className="w-full rounded-md border border-white/10 bg-[#121212] py-1.5 pl-8 pr-3 text-xs text-white placeholder-[#737373] focus:border-white/30 focus:outline-none"
                />
              </div>
            </div>

            {loadingEntities ? (
              <div className="py-10 flex items-center justify-center gap-2 text-xs text-[#737373]">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Chargement des artistes…</span>
              </div>
            ) : filteredArtists.length === 0 ? (
              <p className="py-10 text-center text-xs text-[#737373]">
                Aucun artiste enregistré. Créez une fiche artiste pour l’associer à vos concerts Souvenirs.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {filteredArtists.map((artist) => {
                  const portrait = artist.resolvedCoverUrl || artist.coverUrl;
                  return (
                    <div
                      key={artist.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-[#121212] p-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="h-14 w-11 rounded overflow-hidden border border-white/10 bg-black shrink-0">
                          {portrait ? (
                            <img
                              src={portrait}
                              alt={artist.name}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-[#525252]">
                              <Mic2 className="h-4 w-4" />
                            </div>
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-white">{artist.name}</p>
                          <p className="text-[11px] text-[#737373]">
                            {STATUS_LABELS[artist.status] || artist.status}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => startEditArtist(artist)}
                          className="rounded-md border border-white/10 p-1.5 text-[#b5b5b5] hover:border-white/25 hover:text-white cursor-pointer"
                          title="Modifier"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={busyId === `artist_${artist.id}`}
                          onClick={() => handleDeleteArtist(artist.id)}
                          className="rounded-md border border-red-500/20 bg-red-500/10 p-1.5 text-red-300 hover:bg-red-500/20 disabled:opacity-40 cursor-pointer"
                          title="Supprimer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* SUB-TAB 3: LIEUX RÉUTILISABLES */}
      {/* ================================================================= */}
      {subTab === 'venues' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleSaveVenue}
            className="lg:col-span-5 rounded-lg border border-white/10 bg-[#0b0b0b] p-5 space-y-4 self-start"
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <h3 className="text-sm font-semibold text-white">
                  {editingVenueId ? 'Modifier le lieu' : 'Nouveau lieu'}
                </h3>
                <p className="text-[11px] text-[#8a8a8a] mt-0.5">
                  Un lieu enregistré peut être lié à plusieurs concerts sans créer de doublon.
                </p>
              </div>
              {editingVenueId && (
                <button
                  type="button"
                  onClick={resetVenueForm}
                  className="p-1.5 rounded-md border border-white/10 text-[#a3a3a3] hover:text-white cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#d4d4d4]">Nom du lieu *</label>
              <input
                type="text"
                required
                value={venueName}
                onChange={(e) => setVenueName(e.target.value)}
                placeholder="Ex. Palais de la Culture"
                className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#737373] focus:border-[#D4AF37]/60 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#d4d4d4]">Ville</label>
                <input
                  type="text"
                  value={venueCity}
                  onChange={(e) => setVenueCity(e.target.value)}
                  placeholder="Ex. Abidjan"
                  className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#737373] focus:border-[#D4AF37]/60 focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#d4d4d4]">Pays</label>
                <input
                  type="text"
                  value={venueCountry}
                  onChange={(e) => setVenueCountry(e.target.value)}
                  placeholder="Ex. Côte d’Ivoire"
                  className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#737373] focus:border-[#D4AF37]/60 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#d4d4d4]">Adresse (opt.)</label>
                <input
                  type="text"
                  value={venueAddress}
                  onChange={(e) => setVenueAddress(e.target.value)}
                  placeholder="Quartier ou rue"
                  className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#737373] focus:border-[#D4AF37]/60 focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#d4d4d4]">Statut</label>
                <select
                  value={venueStatus}
                  onChange={(e) => setVenueStatus(e.target.value as PublishStatus)}
                  className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#D4AF37]/60 focus:outline-none"
                >
                  <option value="published">Publié</option>
                  <option value="draft">Brouillon</option>
                  <option value="archived">Archivé</option>
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#d4d4d4]">
                Description (optionnelle)
              </label>
              <textarea
                rows={2}
                value={venueDescription}
                onChange={(e) => setVenueDescription(e.target.value)}
                placeholder="Ambiance, architecture ou contexte du lieu…"
                className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#737373] focus:border-[#D4AF37]/60 focus:outline-none"
              />
            </div>

            <div className="space-y-2">
              <SingleMediaDropzone
                mode="image"
                label="Visuel du lieu"
                buttonLabel="Importer un visuel"
                file={venueCoverFile}
                existingPreviewUrl={venueCoverUrl || null}
                existingFileName={venueCoverUrl ? venueCoverUrl.split('/').pop() || 'lieu.jpg' : null}
                uploadProgress={venueCoverProgress}
                onSelectFile={(f) => {
                  setVenueCoverFile(f);
                  if (f) setVenueCoverUrl('');
                }}
              />
              <button
                type="button"
                onClick={() => setPickerPurpose('venue_cover')}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-md border border-white/15 bg-[#141414] px-3 py-2 text-xs font-medium text-white hover:border-white/30 hover:bg-[#1c1c1c] cursor-pointer"
              >
                <ImageIcon className="h-3.5 w-3.5" />
                Choisir un visuel dans la médiathèque
              </button>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              {editingVenueId && (
                <button
                  type="button"
                  onClick={resetVenueForm}
                  className="rounded-md border border-white/15 px-3.5 py-2 text-xs font-medium text-[#b5b5b5] hover:text-white cursor-pointer"
                >
                  Annuler
                </button>
              )}
              <button
                type="submit"
                disabled={savingVenue}
                className="inline-flex items-center gap-1.5 rounded-md bg-white px-4 py-2 text-xs font-semibold text-black hover:bg-[#e5e5e5] disabled:opacity-50 cursor-pointer"
              >
                {savingVenue ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : editingVenueId ? (
                  <Save className="h-3.5 w-3.5" />
                ) : (
                  <Plus className="h-3.5 w-3.5" />
                )}
                <span>{editingVenueId ? 'Enregistrer' : 'Créer le lieu'}</span>
              </button>
            </div>
          </form>

          <div className="lg:col-span-7 rounded-lg border border-white/10 bg-[#0b0b0b] p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-3">
              <h3 className="text-sm font-semibold text-white">
                Répertoire des lieux ({filteredVenues.length})
              </h3>
              <div className="relative w-full sm:w-56">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#737373]" />
                <input
                  type="text"
                  value={venueSearch}
                  onChange={(e) => setVenueSearch(e.target.value)}
                  placeholder="Filtrer les lieux…"
                  className="w-full rounded-md border border-white/10 bg-[#121212] py-1.5 pl-8 pr-3 text-xs text-white placeholder-[#737373] focus:border-white/30 focus:outline-none"
                />
              </div>
            </div>

            {loadingEntities ? (
              <div className="py-10 flex items-center justify-center gap-2 text-xs text-[#737373]">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Chargement des lieux…</span>
              </div>
            ) : filteredVenues.length === 0 ? (
              <p className="py-10 text-center text-xs text-[#737373]">
                Aucun lieu enregistré. Ajoutez vos salles et espaces pour les associer à vos albums concerts.
              </p>
            ) : (
              <div className="space-y-3">
                {filteredVenues.map((venue) => {
                  const thumb = venue.resolvedCoverUrl || venue.coverUrl;
                  return (
                    <div
                      key={venue.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-[#121212] p-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="h-12 w-16 rounded overflow-hidden border border-white/10 bg-black shrink-0">
                          {thumb ? (
                            <img
                              src={thumb}
                              alt={venue.name}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-[#525252]">
                              <MapPin className="h-4 w-4" />
                            </div>
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-white">{venue.name}</p>
                          <p className="truncate text-[11px] text-[#737373]">
                            {[venue.city, venue.country, STATUS_LABELS[venue.status] || venue.status]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => startEditVenue(venue)}
                          className="rounded-md border border-white/10 p-1.5 text-[#b5b5b5] hover:border-white/25 hover:text-white cursor-pointer"
                          title="Modifier"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={busyId === `venue_${venue.id}`}
                          onClick={() => handleDeleteVenue(venue.id)}
                          className="rounded-md border border-red-500/20 bg-red-500/10 p-1.5 text-red-300 hover:bg-red-500/20 disabled:opacity-40 cursor-pointer"
                          title="Supprimer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* CREATE ALBUM MODAL */}
      {/* ================================================================= */}
      {isCreateOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-white/15 bg-[#0b0b0b] shadow-2xl">
            <div className="flex items-center justify-between gap-4 border-b border-white/10 px-6 py-4">
              <div>
                <h3 className="text-base font-semibold text-white">Créer un album concert</h3>
                <p className="text-xs text-[#a3a3a3] mt-0.5">
                  Associez un événement, un lieu, plusieurs artistes et importez ou réutilisez vos photographies.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsCreateOpen(false);
                  resetCreateModal();
                }}
                className="rounded-md border border-white/10 p-1.5 text-[#a3a3a3] hover:text-white cursor-pointer"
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
                      className="rounded-md bg-[#D4AF37] px-3 py-1.5 text-xs font-semibold text-black hover:bg-[#e3c04f] whitespace-nowrap shrink-0 cursor-pointer"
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
                    Date du concert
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

              {/* Reusable Venue selection */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#d4d4d4]">
                    Lieu associé (réutilisable)
                  </label>
                  <select
                    value={createForm.venue_id}
                    onChange={(e) => {
                      const vid = e.target.value;
                      const v = venueMap[vid];
                      setCreateForm((p) => ({
                        ...p,
                        venue_id: vid,
                        venue_name: v?.name || '',
                        location: v ? [v.city, v.country].filter(Boolean).join(', ') : p.location,
                      }));
                    }}
                    className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#D4AF37]/60 focus:outline-none"
                  >
                    <option value="">Sélectionner un lieu</option>
                    {venues.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                        {v.city ? ` — ${v.city}` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#d4d4d4]">
                    Ville / Lieu (optionnel)
                  </label>
                  <input
                    type="text"
                    value={createForm.location}
                    onChange={(e) => setCreateForm((p) => ({ ...p, location: e.target.value }))}
                    placeholder="Ex. Paris, France"
                    className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#737373] focus:border-[#D4AF37]/60 focus:outline-none"
                  />
                </div>
              </div>

              {/* Reusable Artists multi-select */}
              <div className="space-y-2">
                <label className="block text-xs font-medium text-[#d4d4d4]">
                  Artistes associés (un ou plusieurs)
                </label>
                {artists.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {artists.map((artist) => {
                      const active = createForm.artist_names.some(
                        (n) => n.toLowerCase() === artist.name.toLowerCase()
                      );
                      return (
                        <button
                          key={artist.id}
                          type="button"
                          onClick={() => toggleCreateArtist(artist.name)}
                          className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition cursor-pointer ${
                            active
                              ? 'bg-white text-black'
                              : 'border border-white/15 bg-[#141414] text-[#b5b5b5] hover:border-white/30 hover:text-white'
                          }`}
                        >
                          {active && <Check className="h-3 w-3" />}
                          <span>{artist.name}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
                <input
                  type="text"
                  value={createForm.artist_name}
                  onChange={(e) => setCreateForm((p) => ({ ...p, artist_name: e.target.value }))}
                  placeholder="Autres artistes (séparés par une virgule, optionnel)"
                  className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-xs text-white placeholder-[#737373] focus:border-[#D4AF37]/60 focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#d4d4d4]">Description</label>
                <textarea
                  rows={2}
                  value={createForm.description}
                  onChange={(e) => setCreateForm((p) => ({ ...p, description: e.target.value }))}
                  placeholder="Quelques mots sur ce concert ou cette sélection photo…"
                  className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#737373] focus:border-[#D4AF37]/60 focus:outline-none"
                />
              </div>

              <div className="space-y-2">
                <SingleMediaDropzone
                  mode="image"
                  label="Couverture de l’album"
                  helperText="Si vide, la première photo ajoutée servira de couverture"
                  buttonLabel="Importer une couverture"
                  file={createCoverFile}
                  existingPreviewUrl={createCoverUrl || null}
                  existingFileName={createCoverUrl ? createCoverUrl.split('/').pop() || 'couverture.jpg' : null}
                  uploadProgress={createCoverProgress}
                  onSelectFile={(f) => {
                    setCreateCoverFile(f);
                    if (f) setCreateCoverUrl('');
                  }}
                />
                <button
                  type="button"
                  onClick={() => setPickerPurpose('create_album_cover')}
                  className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#141414] px-3 py-1.5 text-xs font-medium text-white hover:border-white/30 hover:bg-[#1c1c1c] cursor-pointer"
                >
                  <ImageIcon className="h-3.5 w-3.5" />
                  Choisir la couverture dans la médiathèque
                </button>
              </div>

              <div className="border-t border-white/10 pt-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#a3a3a3]">
                    Photographies officielles ({createPhotosQueue.length + createLibraryPhotos.length})
                  </p>
                  <button
                    type="button"
                    onClick={() => setPickerPurpose('create_album_photo')}
                    className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#141414] px-3 py-1.5 text-xs font-medium text-white hover:border-white/30 hover:bg-[#1c1c1c] cursor-pointer"
                  >
                    <ImageIcon className="h-3.5 w-3.5" />
                    Ajouter depuis la médiathèque
                  </button>
                </div>

                {createLibraryPhotos.length > 0 && (
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                    {createLibraryPhotos.map((url) => (
                      <div
                        key={url}
                        className="relative aspect-square overflow-hidden rounded-md border border-white/15 bg-black"
                      >
                        <img src={url} alt="Médiathèque" className="h-full w-full object-cover" />
                        <button
                          type="button"
                          onClick={() =>
                            setCreateLibraryPhotos((prev) => prev.filter((item) => item !== url))
                          }
                          className="absolute top-1 right-1 rounded bg-black/80 p-1 text-white hover:bg-red-600 cursor-pointer"
                          title="Retirer"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <MultiPhotoDropzone
                  items={createPhotosQueue}
                  disabled={createSavingTarget !== null}
                  onAddFiles={(files) => enqueueFiles(setCreatePhotosQueue, files)}
                  onRemoveItem={(id) => removeQueuedFile(setCreatePhotosQueue, id)}
                />
              </div>

              {/* Optional notification upon publication */}
              <div className="rounded-md border border-white/10 bg-[#121212] p-3.5 space-y-2.5">
                <label className="flex items-center gap-2 text-xs font-medium text-white cursor-pointer">
                  <input
                    type="checkbox"
                    checked={createNotifyMembers}
                    onChange={(e) => setCreateNotifyMembers(e.target.checked)}
                    className="accent-white"
                  />
                  <Bell className="h-3.5 w-3.5 text-[#a3a3a3]" />
                  <span>Notifier les membres dans l’application lors de la publication</span>
                </label>
                {createNotifyMembers && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                    <input
                      type="text"
                      value={createNotifyTitle}
                      onChange={(e) => setCreateNotifyTitle(e.target.value)}
                      placeholder="Titre personnalisé (optionnel)"
                      className="rounded-md border border-white/10 bg-black px-3 py-1.5 text-xs text-white placeholder-[#737373] focus:border-white/30 focus:outline-none"
                    />
                    <input
                      type="text"
                      value={createNotifyMessage}
                      onChange={(e) => setCreateNotifyMessage(e.target.value)}
                      placeholder="Message personnalisé (optionnel)"
                      className="rounded-md border border-white/10 bg-black px-3 py-1.5 text-xs text-white placeholder-[#737373] focus:border-white/30 focus:outline-none"
                    />
                  </div>
                )}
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
                className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#141414] px-3.5 py-2 text-xs font-medium text-white hover:border-white/30 hover:bg-[#1c1c1c] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Eye className="h-3.5 w-3.5" />
                Prévisualiser l’album
              </button>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={createSavingTarget !== null || Boolean(existingAlbumForCreateEvent)}
                  onClick={() => handleCreateAlbum('draft')}
                  className="inline-flex items-center gap-2 rounded-md border border-white/20 bg-[#141414] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1f1f1f] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {createSavingTarget === 'draft' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Sauvegarder en brouillon
                </button>
                <button
                  type="button"
                  disabled={createSavingTarget !== null || Boolean(existingAlbumForCreateEvent)}
                  onClick={() => handleCreateAlbum('published')}
                  className="inline-flex items-center gap-2 rounded-md bg-[#D4AF37] px-4 py-2 text-xs font-semibold text-black hover:bg-[#e3c04f] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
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
                className="rounded-md border border-white/10 p-1.5 text-[#a3a3a3] hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              <p className="text-xs text-[#a3a3a3]">
                {[
                  mergeArtistNames(createForm.artist_names, createForm.artist_name).join(', '),
                  createForm.venue_name || createForm.location,
                  createForm.event_date,
                ]
                  .filter(Boolean)
                  .join(' · ') || 'Aucune information complémentaire renseignée'}
              </p>
              {createForm.description && (
                <p className="text-sm text-[#d4d4d4]">{createForm.description}</p>
              )}
              {createPhotosQueue.length === 0 && createLibraryPhotos.length === 0 ? (
                <p className="text-xs text-[#737373]">
                  Aucune photo ajoutée pour le moment. Vous pourrez aussi en ajouter après la création.
                </p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {createLibraryPhotos.map((url) => (
                    <div
                      key={url}
                      className="aspect-[4/3] overflow-hidden rounded-md border border-white/10 bg-black"
                    >
                      <img src={url} alt="Médiathèque" className="h-full w-full object-cover" />
                    </div>
                  ))}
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

      <MediaPickerModal
        isOpen={pickerPurpose !== null}
        onClose={() => setPickerPurpose(null)}
        defaultFolder="souvenirs"
        title={pickerTitle}
        onSelect={handleMediaSelected}
      />
    </div>
  );
};

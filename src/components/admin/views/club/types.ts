import { supabase } from '../../../../lib/supabaseClient';

export type ClubAdminTab = 'backstage' | 'souvenirs' | 'collections' | 'reception';

export type PublishStatus = 'draft' | 'published' | 'archived';

export interface ClubEventOption {
  id: string;
  title: string;
  date?: string | null;
  venue?: string | null;
  artist?: string | null;
}

export interface BackstageVideo {
  id: string;
  collection_id?: string | null;
  title: string;
  description?: string | null;
  category?: string | null;
  media_type: 'image' | 'video';
  storage_path?: string | null;
  thumbnail_path?: string | null;
  external_url?: string | null;
  duration?: string | null;
  artist_name?: string | null;
  event_id?: string | null;
  access_tier?: string | null;
  access_note?: string | null;
  is_featured?: boolean | null;
  sort_order?: number | null;
  visibility?: string | null;
  gallery_cover_path?: string | null;
  status: PublishStatus;
  published_at?: string | null;
  created_at: string;
  updated_at?: string | null;
}

export interface MomentAlbum {
  id: string;
  event_id: string;
  title: string;
  description?: string | null;
  cover_path?: string | null;
  recap_url?: string | null;
  recap_duration?: string | null;
  artist_name?: string | null;
  artist_names?: string[] | null;
  venue_id?: string | null;
  venue_name?: string | null;
  location?: string | null;
  event_date?: string | null;
  status: PublishStatus;
  created_at: string;
  updated_at?: string | null;
}

export interface MomentPhoto {
  id: string;
  album_id: string;
  storage_path: string;
  thumbnail_path?: string | null;
  caption?: string | null;
  media_type?: 'image' | 'video' | null;
  downloadable?: boolean | null;
  sort_order: number;
  created_at: string;
}

export interface EditorialCollection {
  id: string;
  slug: string;
  title: string;
  description?: string | null;
  cover_path?: string | null;
  album_ids?: string[] | null;
  sort_order: number;
  status: PublishStatus;
  created_at: string;
}

export interface ReceptionReplyEntry {
  id: string;
  author: string;
  message: string;
  created_at: string;
}

export type SuggestionStatus =
  | 'received'
  | 'reviewing'
  | 'selected'
  | 'preparing'
  | 'realized'
  | 'declined';

export interface ReceptionMessage {
  id: string;
  user_id?: string | null;
  suggestion_type: 'artist' | 'venue' | 'event' | string;
  title: string;
  description?: string | null;
  artist_type?: string | null;
  profile_url?: string | null;
  venue_type?: string | null;
  city?: string | null;
  reference_url?: string | null;
  concept?: string | null;
  suggested_venue?: string | null;
  suggested_artists?: string | null;
  status: SuggestionStatus | string;
  admin_response?: string | null;
  admin_replies?: ReceptionReplyEntry[] | null;
  is_read?: boolean | null;
  read_at?: string | null;
  is_flagged?: boolean | null;
  created_at: string;
  updated_at?: string | null;
}

export interface MemberLookup {
  id: string;
  name: string;
  email?: string;
}

export const MAX_CLUB_MEDIA_BYTES = 50 * 1024 * 1024; // 50 MB bucket limit

export const ALLOWED_VIDEO_MIMES = ['video/mp4', 'video/webm'];
export const ALLOWED_IMAGE_MIMES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

export const STATUS_LABELS: Record<PublishStatus, string> = {
  draft: 'Brouillon',
  published: 'Publié',
  archived: 'Archivé',
};

export function isMissingColumnError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { code?: string; message?: string; details?: string };
  const msg = `${err.message || ''} ${err.details || ''}`.toLowerCase();
  return (
    err.code === '42703' ||
    err.code === 'PGRST204' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the') ||
    msg.includes('schema cache')
  );
}

/**
 * Attempts a Supabase write with full payload (including optional enhanced columns),
 * and gracefully retries with basePayload if optional columns are not yet migrated.
 */
export async function resilientSupabaseWrite<T>(
  run: (useBaseOnly: boolean) => Promise<{ data: T | null; error: unknown }>
): Promise<{ data: T | null; error: unknown; usedFallback: boolean }> {
  const first = await run(false);
  if (!first.error) {
    return { data: first.data, error: null, usedFallback: false };
  }
  if (isMissingColumnError(first.error)) {
    const second = await run(true);
    return { data: second.data, error: second.error, usedFallback: true };
  }
  return { data: null, error: first.error, usedFallback: false };
}

export function sanitizeFileName(name: string): string {
  const parts = name.split('.');
  const ext = parts.length > 1 ? parts.pop()!.toLowerCase().replace(/[^a-z0-9]/g, '') : '';
  const base = parts
    .join('.')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 56) || 'media';
  return ext ? `${base}.${ext}` : base;
}

export function slugifyTitle(value: string): string {
  const clean = value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const suffix = Math.random().toString(36).slice(2, 6);
  return `${clean || 'collection'}-${suffix}`;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 Ko';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} Ko`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
}

export function formatFrDate(value?: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function formatFrDateTime(value?: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatDurationSeconds(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return '';
  const rounded = Math.round(totalSeconds);
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const seconds = rounded % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(minutes)}:${pad(seconds)}`;
}

export function validateClubFile(
  file: File,
  kind: 'video' | 'image'
): string | null {
  if (file.size > MAX_CLUB_MEDIA_BYTES) {
    return `Le fichier « ${file.name} » dépasse la limite de 50 Mo (${formatFileSize(file.size)}).`;
  }
  const allowed = kind === 'video' ? ALLOWED_VIDEO_MIMES : ALLOWED_IMAGE_MIMES;
  if (file.type && !allowed.includes(file.type)) {
    return kind === 'video'
      ? `Format non pris en charge pour « ${file.name} ». Utilisez MP4 ou WebM.`
      : `Format non pris en charge pour « ${file.name} ». Utilisez JPG, PNG, WebP ou GIF.`;
  }
  return null;
}

export async function uploadClubFile(
  file: File,
  folder: string,
  onProgress?: (percent: number) => void
): Promise<{ path: string; error: string | null }> {
  if (!supabase) {
    return { path: '', error: 'Connexion Supabase indisponible.' };
  }

  const safeName = sanitizeFileName(file.name);
  const uniquePrefix = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const path = `${folder}/${uniquePrefix}-${safeName}`;

  let current = 12;
  onProgress?.(current);
  const timer = window.setInterval(() => {
    current = Math.min(88, current + Math.max(4, Math.round((90 - current) * 0.25)));
    onProgress?.(current);
  }, 180);

  try {
    const { error } = await supabase.storage.from('club-media').upload(path, file, {
      cacheControl: '3600',
      upsert: false,
      contentType: file.type || undefined,
    });
    window.clearInterval(timer);

    if (error) {
      return { path: '', error: error.message || 'Échec de l’import du fichier.' };
    }
    onProgress?.(100);
    return { path, error: null };
  } catch (err) {
    window.clearInterval(timer);
    return {
      path: '',
      error: err instanceof Error ? err.message : 'Erreur réseau lors de l’import.',
    };
  }
}

export async function removeClubStorageFile(path?: string | null): Promise<void> {
  if (!supabase || !path) return;
  try {
    await supabase.storage.from('club-media').remove([path]);
  } catch {
    // Best-effort storage cleanup
  }
}

export async function getSignedMediaUrls(
  rawPaths: Array<string | null | undefined>
): Promise<Record<string, string>> {
  const uniquePaths = Array.from(
    new Set(
      rawPaths
        .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
        .filter(
          (p) =>
            !p.startsWith('http://') &&
            !p.startsWith('https://') &&
            !p.startsWith('blob:') &&
            !p.startsWith('data:') &&
            !p.startsWith('/')
        )
    )
  );
  if (!supabase || uniquePaths.length === 0) return {};

  const result: Record<string, string> = {};
  try {
    const { data, error } = await supabase.storage
      .from('club-media')
      .createSignedUrls(uniquePaths, 3600);
    if (!error && Array.isArray(data)) {
      for (const entry of data) {
        if (entry.path && entry.signedUrl) {
          result[entry.path] = entry.signedUrl;
        }
      }
      return result;
    }
  } catch {
    // Fall through to individual signing
  }

  await Promise.all(
    uniquePaths.map(async (p) => {
      if (!supabase) return;
      try {
        const { data } = await supabase.storage.from('club-media').createSignedUrl(p, 3600);
        if (data?.signedUrl) result[p] = data.signedUrl;
      } catch {
        // Ignore unavailable asset
      }
    })
  );
  return result;
}

export function resolveMediaUrl(
  pathOrUrl: string | null | undefined,
  signedMap: Record<string, string>
): string | null {
  if (!pathOrUrl) return null;
  if (
    pathOrUrl.startsWith('http://') ||
    pathOrUrl.startsWith('https://') ||
    pathOrUrl.startsWith('blob:') ||
    pathOrUrl.startsWith('data:') ||
    pathOrUrl.startsWith('/')
  ) {
    return pathOrUrl;
  }
  return signedMap[pathOrUrl] || null;
}

/**
 * Extracts duration string and an optional JPEG cover frame from a local video File.
 */
export async function extractVideoMetadata(
  file: File
): Promise<{ duration: string; thumbnailFile: File | null; previewThumbUrl: string | null }> {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    let finished = false;
    const cleanup = () => {
      video.src = '';
      URL.revokeObjectURL(objectUrl);
    };

    const done = (duration: string, thumbnailFile: File | null, previewThumbUrl: string | null) => {
      if (finished) return;
      finished = true;
      cleanup();
      resolve({ duration, thumbnailFile, previewThumbUrl });
    };

    const timeout = window.setTimeout(() => done('', null, null), 6000);

    video.onerror = () => {
      window.clearTimeout(timeout);
      done('', null, null);
    };

    video.onloadedmetadata = () => {
      const duration = formatDurationSeconds(video.duration);
      const targetTime = Number.isFinite(video.duration) && video.duration > 1 ? Math.min(1.5, video.duration * 0.2) : 0;
      try {
        video.currentTime = targetTime;
      } catch {
        window.clearTimeout(timeout);
        done(duration, null, null);
      }

      video.onseeked = () => {
        window.clearTimeout(timeout);
        try {
          const width = video.videoWidth || 1280;
          const height = video.videoHeight || 720;
          const maxW = 960;
          const scale = width > maxW ? maxW / width : 1;
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(width * scale));
          canvas.height = Math.max(1, Math.round(height * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            done(duration, null, null);
            return;
          }
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          canvas.toBlob(
            (blob) => {
              if (!blob) {
                done(duration, null, null);
                return;
              }
              const thumbFile = new File([blob], `cover-${sanitizeFileName(file.name)}.jpg`, {
                type: 'image/jpeg',
              });
              const previewThumbUrl = URL.createObjectURL(blob);
              done(duration, thumbFile, previewThumbUrl);
            },
            'image/jpeg',
            0.82
          );
        } catch {
          done(duration, null, null);
        }
      };
    };

    video.src = objectUrl;
  });
}

export function isMessageUnread(msg: ReceptionMessage): boolean {
  if (typeof msg.is_read === 'boolean') {
    return !msg.is_read;
  }
  const hasReply = Boolean(msg.admin_response && msg.admin_response.trim().length > 0);
  return msg.status === 'received' && !hasReply;
}

export function isMessageTreatedOrArchived(msg: ReceptionMessage): boolean {
  return msg.status === 'realized' || msg.status === 'declined';
}

export function getSuggestionTypeLabel(type: string): string {
  switch (type) {
    case 'artist':
      return 'Proposition · Artiste';
    case 'venue':
      return 'Proposition · Lieu';
    case 'event':
      return 'Proposition · Événement';
    default:
      return 'Demande membre';
  }
}

export function getSuggestionStatusLabel(status: string): string {
  switch (status) {
    case 'received':
      return 'Reçu';
    case 'reviewing':
      return 'En cours d’étude';
    case 'selected':
      return 'Retenu';
    case 'preparing':
      return 'En préparation';
    case 'realized':
      return 'Traité';
    case 'declined':
      return 'Archivé';
    default:
      return status;
  }
}

export function isSafeHttpUrl(raw?: string | null): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

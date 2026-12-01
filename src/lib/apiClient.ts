import { supabase } from './supabaseClient';

// Keep Express local Bearer token & session-scoped x-admin-api-key strictly in JavaScript memory (never in localStorage/sessionStorage).
let inMemoryLocalAuthToken: string | null = null;
let inMemoryAdminApiKey: string | null = null;
let pendingAdminKeyPromise: Promise<string | null> | null = null;

export function setLocalAuthToken(token: string | null): void {
  inMemoryLocalAuthToken = token && token.trim() ? token.trim() : null;
  if (!inMemoryLocalAuthToken) {
    inMemoryAdminApiKey = null;
  }
}

export function getLocalAuthToken(): string | null {
  return inMemoryLocalAuthToken;
}

export function setAdminApiKey(key: string | null): void {
  inMemoryAdminApiKey = key && key.trim() ? key.trim() : null;
}

export function getAdminApiKey(): string | null {
  return inMemoryAdminApiKey;
}

/**
 * Retrieves or lazily refreshes the short-lived HMAC-signed x-admin-api-key for an
 * authenticated Super Admin session (kept strictly in JS memory).
 */
export async function ensureAdminApiKey(forceRefresh = false): Promise<string | null> {
  if (!forceRefresh && inMemoryAdminApiKey) return inMemoryAdminApiKey;
  if (typeof window === 'undefined') return null;
  if (!forceRefresh && pendingAdminKeyPromise) return pendingAdminKeyPromise;

  pendingAdminKeyPromise = (async () => {
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      };
      // Les routes API Vercel vérifient les JWT Supabase. Le jeton local
      // ne sert qu'au serveur Express historique : privilégier Supabase dès qu'il existe.
      const supabaseToken = await getSupabaseTokenWithTimeout(1200);
      if (supabaseToken) {
        headers.Authorization = `Bearer ${supabaseToken}`;
      } else if (inMemoryLocalAuthToken) {
        headers.Authorization = `Bearer ${inMemoryLocalAuthToken}`;
      }
      const res = await fetch('/api/admin/session-key', {
        method: 'POST',
        credentials: 'include',
        headers,
      });
      if (!res.ok) return null;
      const data = await res.json().catch(() => ({}));
      if (data?.success && typeof data.adminApiKey === 'string' && data.adminApiKey.trim()) {
        inMemoryAdminApiKey = data.adminApiKey.trim();
        return inMemoryAdminApiKey;
      }
      return null;
    } catch {
      return null;
    } finally {
      pendingAdminKeyPromise = null;
    }
  })();

  return pendingAdminKeyPromise;
}

/**
 * Broadcasts a live synchronization signal between Store and Administration views
 * (both within the same tab and across open browser tabs).
 */
export function emitStoreSync(reason = 'update'): void {
  if (typeof window === 'undefined') return;
  const payload = { type: 'DATA_CHANGED', reason, timestamp: Date.now() };
  try {
    window.dispatchEvent(new CustomEvent('lumareel-store-sync', { detail: payload }));
  } catch {
    // ignore event dispatch errors
  }
  try {
    if ('BroadcastChannel' in window) {
      const bc = new BroadcastChannel('lumareel_live_sync');
      bc.postMessage(payload);
      bc.close();
    }
  } catch {
    // ignore BroadcastChannel errors
  }
}

const PUBLIC_AUTH_ENDPOINTS = [
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/logout',
  '/api/auth/forgot-password',
  '/api/auth/reset-password',
  '/api/auth/username-available',
  '/api/auth/email-available',
];

function isAdminProtectedEndpoint(url: string, method = 'GET'): boolean {
  const cleanUrl = url.split('?')[0];
  if (cleanUrl === '/api/admin/session-key') return false;
  if (
    cleanUrl === '/api/admin' ||
    cleanUrl.startsWith('/api/admin/') ||
    cleanUrl.startsWith('/api/payments/admin/') ||
    cleanUrl.startsWith('/api/club/admin/') ||
    cleanUrl.startsWith('/api/membership/admin/') ||
    cleanUrl.startsWith('/api/workshop/')
  ) {
    return true;
  }
  const upperMethod = method.toUpperCase();
  const isMutation = upperMethod === 'POST' || upperMethod === 'PUT' || upperMethod === 'PATCH' || upperMethod === 'DELETE';
  if (
    isMutation &&
    (cleanUrl === '/api/events' ||
      cleanUrl.startsWith('/api/events/') ||
      cleanUrl === '/api/archives' ||
      cleanUrl.startsWith('/api/archives/') ||
      cleanUrl === '/api/settings' ||
      cleanUrl.startsWith('/api/tickets/batch-print'))
  ) {
    return true;
  }
  return false;
}

async function getSupabaseTokenWithTimeout(timeoutMs = 1200): Promise<string | null> {
  try {
    const result = await Promise.race([
      supabase.auth.getSession(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
    ]);
    if (result && 'data' in result && result.data?.session?.access_token) {
      return result.data.session.access_token;
    }
  } catch {
    // ignore Supabase lock or network errors
  }
  return null;
}

/**
 * Retrieves authenticated request headers carrying the signed in-memory LUMAREEL Bearer token
 * (or live Supabase JWT) plus the session-scoped `x-admin-api-key` when an admin session is active.
 */
export async function getAuthHeaders(
  extra: Record<string, string> = {},
  options: { requireAdminKey?: boolean } = {}
): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
    ...extra,
  };
  // Les API serverless Vercel valident les JWT Supabase avec auth.getUser().
  // Toujours leur donner le JWT Supabase lorsqu'une session existe ; le jeton
  // local reste uniquement un fallback pour les déploiements Express historiques.
  const supabaseToken = await getSupabaseTokenWithTimeout(1200);
  if (supabaseToken) {
    headers.Authorization = `Bearer ${supabaseToken}`;
  } else if (inMemoryLocalAuthToken) {
    headers.Authorization = `Bearer ${inMemoryLocalAuthToken}`;
  }

  let adminKey = inMemoryAdminApiKey;
  if (!adminKey && options.requireAdminKey) {
    adminKey = await ensureAdminApiKey();
  }
  if (adminKey && !headers['x-admin-api-key']) {
    headers['x-admin-api-key'] = adminKey;
  }

  return headers;
}

export async function apiFetchJson<T = any>(
  url: string,
  options: RequestInit & { requireAdminKey?: boolean } = {}
): Promise<T> {
  const { requireAdminKey: explicitAdminKey, ...fetchOptions } = options;
  const isFormData = typeof FormData !== 'undefined' && fetchOptions.body instanceof FormData;
  const isPublicAuth = PUBLIC_AUTH_ENDPOINTS.some((prefix) => url.startsWith(prefix));
  const needsAdminKey = Boolean(explicitAdminKey) || isAdminProtectedEndpoint(url, fetchOptions.method || 'GET');
  const baseHeaders: Record<string, string> = isFormData
    ? { 'X-Requested-With': 'XMLHttpRequest' }
    : { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' };
  const authHeaders = isPublicAuth
    ? baseHeaders
    : await getAuthHeaders(baseHeaders, { requireAdminKey: needsAdminKey });
  const mergedHeaders = {
    ...authHeaders,
    ...(fetchOptions.headers as Record<string, string> | undefined),
  };

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15000);
  try {
    let res = await fetch(url, {
      ...fetchOptions,
      credentials: fetchOptions.credentials ?? 'include',
      headers: mergedHeaders,
      signal: fetchOptions.signal || controller.signal,
    });

    // If the short-lived session x-admin-api-key expired, refresh once and retry seamlessly
    if ((res.status === 401 || res.status === 403) && needsAdminKey && !isPublicAuth) {
      const refreshedKey = await ensureAdminApiKey(true);
      if (refreshedKey) {
        res = await fetch(url, {
          ...fetchOptions,
          credentials: fetchOptions.credentials ?? 'include',
          headers: { ...mergedHeaders, 'x-admin-api-key': refreshedKey },
          signal: fetchOptions.signal || controller.signal,
        });
      }
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 404 || res.status >= 500 || !data?.error) {
        throw new Error('Erreur 404');
      }
      throw new Error(data.error);
    }
    return data as T;
  } catch (err: any) {
    if (err?.name === 'AbortError' || err instanceof TypeError) {
      throw new Error('Erreur 404');
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
  }
}

const REFERRAL_STORAGE_KEY = 'lumareel_pending_referral_code';

export function captureReferralCodeFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('ref') || params.get('referral');
  if (raw && raw.trim().length >= 5) {
    const clean = raw.trim().toUpperCase().slice(0, 32);
    try {
      localStorage.setItem(REFERRAL_STORAGE_KEY, clean);
    } catch {
      // ignore storage errors
    }
    return clean;
  }
  return getStoredPendingReferralCode();
}

export function getStoredPendingReferralCode(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const saved = localStorage.getItem(REFERRAL_STORAGE_KEY);
    return saved && saved.trim().length >= 5 ? saved.trim().toUpperCase() : null;
  } catch {
    return null;
  }
}

export function clearStoredPendingReferralCode(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(REFERRAL_STORAGE_KEY);
  } catch {
    // ignore
  }
}

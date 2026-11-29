import { supabase } from './supabaseClient';

// Keep Express local Bearer token strictly in JavaScript memory (never in localStorage/sessionStorage).
let inMemoryLocalAuthToken: string | null = null;

export function setLocalAuthToken(token: string | null): void {
  inMemoryLocalAuthToken = token && token.trim() ? token.trim() : null;
}

export function getLocalAuthToken(): string | null {
  return inMemoryLocalAuthToken;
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
 * Retrieves authenticated request headers carrying either the signed in-memory LUMARÉEL Bearer token
 * or the live Supabase JWT so the backend verifies identity server-side without ever hanging.
 */
export async function getAuthHeaders(extra: Record<string, string> = {}): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
    ...extra,
  };
  if (inMemoryLocalAuthToken) {
    headers.Authorization = `Bearer ${inMemoryLocalAuthToken}`;
    return headers;
  }
  const supabaseToken = await getSupabaseTokenWithTimeout(1200);
  if (supabaseToken) {
    headers.Authorization = `Bearer ${supabaseToken}`;
  }
  return headers;
}

export async function apiFetchJson<T = any>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
  const isPublicAuth = PUBLIC_AUTH_ENDPOINTS.some((prefix) => url.startsWith(prefix));
  const baseHeaders: Record<string, string> = isFormData
    ? { 'X-Requested-With': 'XMLHttpRequest' }
    : { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' };
  const authHeaders = isPublicAuth ? baseHeaders : await getAuthHeaders(baseHeaders);
  const mergedHeaders = {
    ...authHeaders,
    ...(options.headers as Record<string, string> | undefined),
  };

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(url, {
      ...options,
      credentials: options.credentials ?? 'include',
      headers: mergedHeaders,
      signal: options.signal || controller.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || `Erreur serveur (${res.status})`);
    }
    return data as T;
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error('Le serveur met trop de temps à répondre. Réessaie dans un instant.');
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

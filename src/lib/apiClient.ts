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

/**
 * Retrieves authenticated request headers carrying either the live Supabase JWT
 * or the signed in-memory LUMARÉEL Bearer token so the backend verifies identity server-side.
 */
export async function getAuthHeaders(extra: Record<string, string> = {}): Promise<Record<string, string>> {
  const headers: Record<string, string> = { ...extra };
  try {
    const { data } = await supabase.auth.getSession();
    const supabaseToken = data.session?.access_token;
    if (supabaseToken) {
      headers.Authorization = `Bearer ${supabaseToken}`;
    } else if (inMemoryLocalAuthToken) {
      headers.Authorization = `Bearer ${inMemoryLocalAuthToken}`;
    }
  } catch {
    if (inMemoryLocalAuthToken) {
      headers.Authorization = `Bearer ${inMemoryLocalAuthToken}`;
    }
  }
  return headers;
}

export async function apiFetchJson<T = any>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
  const authHeaders = await getAuthHeaders(
    isFormData ? {} : { 'Content-Type': 'application/json' }
  );
  const mergedHeaders = {
    ...authHeaders,
    ...(options.headers as Record<string, string> | undefined),
  };
  const res = await fetch(url, { ...options, headers: mergedHeaders });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Erreur serveur (${res.status})`);
  }
  return data as T;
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

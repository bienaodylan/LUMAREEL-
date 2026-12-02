/**
 * LUMARÉEL ACCESS — IndexedDB Offline Store & WebCrypto Device Identity
 * Persists a single ECDSA P-256 keypair per browser/device, caches the agent's
 * authorized assignments/gates, and maintains an idempotent offline scan queue.
 */

const DB_NAME = 'lumareel_access_v1';
const DB_VERSION = 1;
const STORE_KV = 'kv';
const STORE_QUEUE = 'offline_scans';

export interface DeviceIdentity {
  deviceId: string;
  publicKeyJwk: JsonWebKey;
  privateKey: CryptoKey;
  createdAt: string;
}

export interface OfflineScanRecord {
  idempotencyKey: string;
  eventId: string;
  gateId: string;
  gateName: string;
  ticketCode: string;
  clientScannedAt: string;
  status: 'queued' | 'synced' | 'conflict' | 'failed';
  syncMessage?: string;
}

function openAccessDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB indisponible sur cet appareil.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_KV)) {
        db.createObjectStore(STORE_KV);
      }
      if (!db.objectStoreNames.contains(STORE_QUEUE)) {
        db.createObjectStore(STORE_QUEUE, { keyPath: 'idempotencyKey' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Impossible d’ouvrir IndexedDB.'));
  });
}

async function kvGet<T>(key: string): Promise<T | null> {
  const db = await openAccessDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_KV, 'readonly');
    const req = tx.objectStore(STORE_KV).get(key);
    req.onsuccess = () => resolve((req.result as T) ?? null);
    req.onerror = () => reject(req.error);
  });
}

async function kvSet<T>(key: string, value: T): Promise<void> {
  const db = await openAccessDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_KV, 'readwrite');
    tx.objectStore(STORE_KV).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function generateId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export async function getOrCreateDeviceIdentity(): Promise<DeviceIdentity> {
  const existing = await kvGet<DeviceIdentity>('device_identity');
  if (existing?.deviceId && existing?.publicKeyJwk && existing?.privateKey) {
    return existing;
  }

  const deviceId = generateId('dev');
  let publicKeyJwk: JsonWebKey = { kty: 'EC', crv: 'P-256' };
  let privateKey: CryptoKey = {} as CryptoKey;

  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const keyPair = await crypto.subtle.generateKey(
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['sign', 'verify']
    );
    publicKeyJwk = await crypto.subtle.exportKey('jwk', keyPair.publicKey);
    privateKey = keyPair.privateKey;
  }

  const identity: DeviceIdentity = {
    deviceId,
    publicKeyJwk,
    privateKey,
    createdAt: new Date().toISOString(),
  };

  try {
    await kvSet('device_identity', identity);
  } catch {
    // Fallback if non-extractable CryptoKey storage is restricted in private browsing
    await kvSet('device_identity', {
      deviceId,
      publicKeyJwk,
      privateKey: null as any,
      createdAt: identity.createdAt,
    });
  }

  return identity;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export async function signDeviceChallenge(challenge: string): Promise<{
  deviceId: string;
  publicKeyJwk: JsonWebKey;
  signatureBase64: string;
}> {
  const identity = await getOrCreateDeviceIdentity();
  if (typeof crypto === 'undefined' || !crypto.subtle || !identity.privateKey || !(identity.privateKey instanceof CryptoKey)) {
    return {
      deviceId: identity.deviceId,
      publicKeyJwk: identity.publicKeyJwk,
      signatureBase64: '',
    };
  }
  const encoded = new TextEncoder().encode(challenge);
  const sigBuf = await crypto.subtle.sign(
    { name: 'ECDSA', hash: { name: 'SHA-256' } },
    identity.privateKey,
    encoded
  );
  return {
    deviceId: identity.deviceId,
    publicKeyJwk: identity.publicKeyJwk,
    signatureBase64: arrayBufferToBase64(sigBuf),
  };
}

export function createScanIdempotencyKey(eventId: string, gateId: string): string {
  return generateId(`sc_${eventId.slice(0, 8)}_${gateId.slice(0, 8)}`);
}

export async function saveCachedAgentPayload(userId: string, payload: unknown): Promise<void> {
  try {
    await kvSet(`agent_cache_${userId}`, {
      savedAt: new Date().toISOString(),
      payload,
    });
  } catch {
    // Non-blocking cache
  }
}

export async function loadCachedAgentPayload<T>(userId: string): Promise<{ savedAt: string; payload: T } | null> {
  try {
    return await kvGet<{ savedAt: string; payload: T }>(`agent_cache_${userId}`);
  } catch {
    return null;
  }
}

export async function enqueueOfflineScan(record: OfflineScanRecord): Promise<void> {
  const db = await openAccessDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_QUEUE, 'readwrite');
    tx.objectStore(STORE_QUEUE).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function listOfflineScans(): Promise<OfflineScanRecord[]> {
  try {
    const db = await openAccessDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_QUEUE, 'readonly');
      const req = tx.objectStore(STORE_QUEUE).getAll();
      req.onsuccess = () => {
        const rows = (req.result as OfflineScanRecord[]) || [];
        rows.sort((a, b) => b.clientScannedAt.localeCompare(a.clientScannedAt));
        resolve(rows);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function updateOfflineScanRecord(record: OfflineScanRecord): Promise<void> {
  return enqueueOfflineScan(record);
}

export async function removeOfflineScan(idempotencyKey: string): Promise<void> {
  const db = await openAccessDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_QUEUE, 'readwrite');
    tx.objectStore(STORE_QUEUE).delete(idempotencyKey);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export function detectDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Appareil Web';
  const ua = navigator.userAgent || '';
  if (/iPhone/i.test(ua)) return 'iPhone · Safari/PWA';
  if (/iPad/i.test(ua)) return 'iPad · Safari/PWA';
  if (/Android/i.test(ua)) return 'Android · Mobile/PWA';
  if (/Macintosh/i.test(ua)) return 'Mac · Navigateur';
  if (/Windows/i.test(ua)) return 'Windows · Navigateur';
  return 'Terminal Mobile LUMARÉEL';
}

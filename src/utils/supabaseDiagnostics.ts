import {
  supabase,
  isSupabaseConfigured,
  isPlaceholderSupabaseUrl,
  isPlaceholderSupabaseKey,
  hydrateSupabaseClientFromServer,
} from '../lib/supabaseClient';

export interface FrontendSupabaseDiagnosticReport {
  timestamp: string;
  envUrlPresent: boolean;
  envAnonKeyPresent: boolean;
  usingServerRuntimeConfig: boolean;
  configured: boolean;
  authReachable: boolean;
  databaseReachable: boolean;
  mismatches: string[];
  warnings: string[];
}

function decodeJwtPayloadBrowser(token: string): Record<string, any> | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    return JSON.parse(atob(padded));
  } catch {
    return null;
  }
}

function extractRef(url: string): string | null {
  try {
    const host = new URL(url).hostname;
    const m = host.match(/^([a-z0-9-]+)\.supabase\.co$/i);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

/**
 * Vérifie la connexion réelle Frontend <-> Supabase (Auth & Base de données) à partir
 * des variables Vite (.env) ou de la configuration publique serveur et consigne toute
 * incohérence potentielle dans la console sans bloquer l'application.
 */
export async function runFrontendSupabaseDiagnostic(): Promise<FrontendSupabaseDiagnosticReport> {
  const mismatches: string[] = [];
  const warnings: string[] = [];

  const envUrl = String(import.meta.env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const envAnonKey = String(import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();
  const envUrlIsPlaceholder = Boolean(envUrl) && isPlaceholderSupabaseUrl(envUrl);
  const envKeyIsPlaceholder = Boolean(envAnonKey) && isPlaceholderSupabaseKey(envAnonKey);
  const envUrlPresent = Boolean(envUrl) && !envUrlIsPlaceholder;
  const envAnonKeyPresent = Boolean(envAnonKey) && !envKeyIsPlaceholder;

  // Tente d'hydrater la configuration publique depuis /api/public-config si absente du bundle Vite
  let usingServerRuntimeConfig = false;
  if (!isSupabaseConfigured) {
    const hydrated = await hydrateSupabaseClientFromServer();
    if (hydrated) {
      usingServerRuntimeConfig = true;
    }
  }

  if (envUrlIsPlaceholder) {
    warnings.push(
      `VITE_SUPABASE_URL contient encore une valeur d’exemple (« ${envUrl} ») : remplacez-la par l’URL réelle de votre projet Supabase dans .env / Secrets.`
    );
  } else if (!envUrlPresent && !usingServerRuntimeConfig) {
    warnings.push(
      'VITE_SUPABASE_URL absente de .env : l’application fonctionne en mode serveur local jusqu’à l’ajout de vos identifiants Supabase.'
    );
  }

  if (envKeyIsPlaceholder) {
    warnings.push(
      'VITE_SUPABASE_ANON_KEY contient encore une clé d’exemple tronquée : remplacez-la par votre vraie clé publique anon/publishable dans .env / Secrets.'
    );
  } else if (!envAnonKeyPresent && !usingServerRuntimeConfig) {
    warnings.push(
      'VITE_SUPABASE_ANON_KEY absente de .env : le client direct Supabase Auth/DB attend votre clé publique.'
    );
  }

  if (envUrlPresent && !/^https:\/\/.+\.supabase\.co$/i.test(envUrl)) {
    mismatches.push(`Format VITE_SUPABASE_URL inhabituel : "${envUrl}".`);
  }

  if (envAnonKeyPresent) {
    const payload = decodeJwtPayloadBrowser(envAnonKey);
    if (payload) {
      if (payload.role === 'service_role') {
        mismatches.push(
          'CRITIQUE : VITE_SUPABASE_ANON_KEY contient une clé service_role ! Remplacez-la par la clé publique anon.'
        );
      }
      const urlRef = extractRef(envUrl);
      if (urlRef && payload.ref && payload.ref !== urlRef) {
        mismatches.push(
          `Incohérence projet : VITE_SUPABASE_URL (${urlRef}) ne correspond pas au projet de VITE_SUPABASE_ANON_KEY (${payload.ref}).`
        );
      }
      if (typeof payload.exp === 'number' && payload.exp * 1000 < Date.now()) {
        mismatches.push('VITE_SUPABASE_ANON_KEY est expirée.');
      }
    }
  }

  let authReachable = false;
  let databaseReachable = false;

  if (isSupabaseConfigured) {
    // 1. Test Supabase Auth
    try {
      const { error: authError } = await Promise.race([
        supabase.auth.getSession(),
        new Promise<{ error: { message: string } }>((resolve) =>
          setTimeout(() => resolve({ error: { message: 'Délai dépassé Supabase Auth (5 s)' } }), 5000)
        ),
      ]);
      if (authError) {
        mismatches.push(`Supabase Auth erreur : ${authError.message}`);
      } else {
        authReachable = true;
      }
    } catch (err: any) {
      mismatches.push(`Supabase Auth inaccessible : ${err?.message || err}`);
    }

    // 2. Test Supabase Database (PostgREST)
    try {
      const dbResult = await Promise.race([
        supabase.from('events').select('id').limit(1),
        new Promise<{ error: { message: string } }>((resolve) =>
          setTimeout(() => resolve({ error: { message: 'Délai dépassé Supabase DB (5 s)' } }), 5000)
        ),
      ]);
      if (dbResult?.error) {
        mismatches.push(`Supabase Database (table events) erreur : ${dbResult.error.message}`);
      } else {
        databaseReachable = true;
      }
    } catch (err: any) {
      mismatches.push(`Supabase Database inaccessible : ${err?.message || err}`);
    }
  }

  // 3. Comparaison avec l'état serveur (/api/health) pour repérer les décalages frontend/backend
  try {
    const healthRes = await fetch('/api/health', { cache: 'no-store' });
    if (healthRes.ok) {
      const health = await healthRes.json();
      if (health?.supabase?.configured && !health.supabase.serviceConfigured) {
        warnings.push(
          'Backend serveur : SUPABASE_SERVICE_ROLE_KEY absente (synchronisation Auth Admin / assainissement Supabase côté serveur désactivée).'
        );
      }
      if (databaseReachable && health?.supabase && !health.supabase.connected) {
        mismatches.push(
          'Décalage Frontend/Backend : le navigateur joint Supabase mais le serveur backend n’arrive pas à joindre Supabase.'
        );
      }
    }
  } catch {
    // Ignore when running purely static preview
  }

  const report: FrontendSupabaseDiagnosticReport = {
    timestamp: new Date().toISOString(),
    envUrlPresent,
    envAnonKeyPresent,
    usingServerRuntimeConfig,
    configured: isSupabaseConfigured,
    authReachable,
    databaseReachable,
    mismatches,
    warnings,
  };

  if (typeof console !== 'undefined') {
    const statusLabel = !isSupabaseConfigured
      ? '[LUMARÉEL Supabase Diagnostic] Mode local actif (variables Supabase à renseigner dans .env / Secrets)'
      : mismatches.length > 0
      ? `[LUMARÉEL Supabase Diagnostic] ${mismatches.length} incohérence(s) détectée(s)`
      : `[LUMARÉEL Supabase Diagnostic] Auth=${authReachable ? 'OK' : 'ERR'} · DB=${databaseReachable ? 'OK' : 'ERR'}`;
    console.groupCollapsed(statusLabel);
    console.info('Variables .env :', {
      VITE_SUPABASE_URL: envUrlPresent
        ? 'valide'
        : envUrlIsPlaceholder
        ? 'valeur d’exemple (à remplacer)'
        : usingServerRuntimeConfig
        ? 'hydratée depuis le serveur'
        : 'absente',
      VITE_SUPABASE_ANON_KEY: envAnonKeyPresent
        ? 'valide'
        : envKeyIsPlaceholder
        ? 'clé d’exemple (à remplacer)'
        : usingServerRuntimeConfig
        ? 'hydratée depuis le serveur'
        : 'absente',
    });
    if (isSupabaseConfigured) {
      console.info('Connexion Auth :', authReachable ? 'OK' : 'ÉCHEC');
      console.info('Connexion Base de données :', databaseReachable ? 'OK' : 'ÉCHEC');
    }
    warnings.forEach((w) => console.warn('[Diagnostic Supabase]', w));
    mismatches.forEach((m) => console.warn('[Incohérence Supabase]', m));
    console.groupEnd();
  }

  return report;
}

declare global {
  interface Window {
    __lumareelDiagnoseSupabase?: () => Promise<FrontendSupabaseDiagnosticReport>;
  }
}

export function registerFrontendSupabaseDiagnostic(): void {
  if (typeof window === 'undefined') return;
  window.__lumareelDiagnoseSupabase = runFrontendSupabaseDiagnostic;
  // Exécution asynchrone différée pour ne pas ralentir le rendu initial
  window.setTimeout(() => {
    void runFrontendSupabaseDiagnostic();
  }, 1500);
}

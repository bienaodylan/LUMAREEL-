#!/usr/bin/env node
/**
 * LUMARÉEL — Script de diagnostic Frontend <-> Supabase (Auth & Base de données)
 *
 * Usage :
 *   npm run diagnose:supabase
 *   node scripts/diagnose-supabase.mjs [--strict]
 *
 * Vérifie les variables d'environnement (.env / .env.local / process.env),
 * détecte les incohérences de configuration (URL vs JWT ref, clé service exposée
 * dans VITE_, mismatch VITE_SUPABASE_* vs SUPABASE_*) et teste réellement
 * Supabase Auth et la base PostgreSQL (PostgREST) sans jamais afficher les secrets.
 */

import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';

const STRICT = process.argv.includes('--strict');
const ROOT = process.cwd();

function loadEnvFile(filename) {
  const fullPath = path.join(ROOT, filename);
  if (!fs.existsSync(fullPath)) return { exists: false, keys: [] };
  const parsed = dotenv.parse(fs.readFileSync(fullPath, 'utf8'));
  for (const [k, v] of Object.entries(parsed)) {
    if (process.env[k] === undefined || process.env[k] === '') {
      process.env[k] = v;
    }
  }
  return { exists: true, keys: Object.keys(parsed) };
}

function maskSecret(val) {
  if (!val) return '(absent)';
  if (val.length <= 12) return '***';
  return `${val.slice(0, 6)}…${val.slice(-4)} (len=${val.length})`;
}

function decodeJwtPayload(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = Buffer.from(base64, 'base64').toString('utf8');
    return JSON.parse(json);
  } catch {
    return null;
  }
}

function extractProjectRefFromUrl(url) {
  try {
    const parsed = new URL(url);
    const match = parsed.hostname.match(/^([a-z0-9-]+)\.supabase\.co$/i);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

const mismatches = [];
const warnings = [];
const okChecks = [];

function recordOk(msg) {
  okChecks.push(msg);
  console.log(`  [OK]       ${msg}`);
}
function recordWarn(msg) {
  warnings.push(msg);
  console.warn(`  [WARN]     ${msg}`);
}
function recordMismatch(msg) {
  mismatches.push(msg);
  console.error(`  [MISMATCH] ${msg}`);
}

async function timedFetch(url, options = {}, timeoutMs = 8000) {
  const start = Date.now();
  try {
    const res = await fetch(url, { ...options, signal: AbortSignal.timeout(timeoutMs) });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { ok: res.ok, status: res.status, latencyMs: Date.now() - start, json, text };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      latencyMs: Date.now() - start,
      error: err?.message || String(err),
    };
  }
}

async function main() {
  console.log('\n======================================================================');
  console.log('  LUMARÉEL — DIAGNOSTIC CONNEXION FRONTEND & BACKEND <-> SUPABASE');
  console.log('======================================================================\n');

  // 1. Chargement des fichiers .env
  console.log('1. Fichiers d’environnement');
  const envInfo = loadEnvFile('.env');
  const envLocalInfo = loadEnvFile('.env.local');
  console.log(`  .env       : ${envInfo.exists ? `trouvé (${envInfo.keys.length} clé(s))` : 'absent (utilisation des variables d’environnement de l’hôte)'}`);
  console.log(`  .env.local : ${envLocalInfo.exists ? `trouvé (${envLocalInfo.keys.length} clé(s))` : 'absent'}\n`);

  // 2. Lecture des variables Frontend & Backend
  const viteUrl = (process.env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const serverUrl = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const viteAnonKey = (process.env.VITE_SUPABASE_ANON_KEY || '').trim();
  const serverAnonKey = (
    process.env.SUPABASE_ANON_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    ''
  ).trim();
  const serviceKey = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_KEY ||
    ''
  ).trim();

  const isPlaceholderUrl = (u) =>
    !u || /your-project-id|placeholder|example\.com|<|>/i.test(u);
  const isPlaceholderKey = (k) =>
    !k || k.length < 25 || k.includes('...') || /your-anon-key|your_anon_key|placeholder|<|>/i.test(k);

  const effectiveUrl = !isPlaceholderUrl(viteUrl) ? viteUrl : !isPlaceholderUrl(serverUrl) ? serverUrl : '';
  const effectiveAnonKey = !isPlaceholderKey(viteAnonKey) ? viteAnonKey : !isPlaceholderKey(serverAnonKey) ? serverAnonKey : '';

  console.log('2. Vérification de cohérence des variables (.env)');
  if (!viteUrl) {
    recordMismatch('VITE_SUPABASE_URL est absente — le frontend Vite ne peut pas lire votre projet depuis .env.');
  } else if (isPlaceholderUrl(viteUrl)) {
    recordMismatch(`VITE_SUPABASE_URL contient encore une valeur d’exemple (${viteUrl}) — remplacez-la par l’URL réelle de votre projet Supabase.`);
  } else if (!/^https:\/\/.+\.supabase\.co$/i.test(viteUrl)) {
    recordMismatch(`VITE_SUPABASE_URL a un format inhabituel (${viteUrl}) — attendu : https://<project-ref>.supabase.co sans /rest/v1.`);
  } else {
    recordOk(`VITE_SUPABASE_URL détectée (${viteUrl})`);
  }

  if (viteUrl && serverUrl && !isPlaceholderUrl(viteUrl) && !isPlaceholderUrl(serverUrl) && viteUrl !== serverUrl) {
    recordMismatch(`Incohérence URL : VITE_SUPABASE_URL (${viteUrl}) ≠ SUPABASE_URL (${serverUrl}). Le frontend et le backend pointent vers deux projets différents !`);
  }

  if (!viteAnonKey) {
    recordMismatch('VITE_SUPABASE_ANON_KEY est absente — le client frontend Auth/DB ne pourra pas s’authentifier.');
  } else if (isPlaceholderKey(viteAnonKey)) {
    recordMismatch('VITE_SUPABASE_ANON_KEY contient une clé d’exemple ou tronquée — remplacez-la par votre vraie clé publique anon/publishable.');
  } else {
    recordOk(`VITE_SUPABASE_ANON_KEY présente (${maskSecret(viteAnonKey)})`);
  }

  if (viteAnonKey && serverAnonKey && !isPlaceholderKey(viteAnonKey) && !isPlaceholderKey(serverAnonKey) && viteAnonKey !== serverAnonKey) {
    recordMismatch('Incohérence clé publique : VITE_SUPABASE_ANON_KEY ≠ SUPABASE_ANON_KEY.');
  }

  if (!serviceKey || isPlaceholderKey(serviceKey)) {
    recordWarn('SUPABASE_SERVICE_ROLE_KEY est absente ou factice — la synchronisation serveur complète (Auth Admin, assainissement Supabase, écriture directe) restera désactivée.');
  } else {
    recordOk(`SUPABASE_SERVICE_ROLE_KEY présente (${maskSecret(serviceKey)})`);
  }

  // 3. Inspection des payloads JWT (ref, role, expiration) sans jamais exposer la signature
  const urlRef = extractProjectRefFromUrl(effectiveUrl);
  const anonPayload = decodeJwtPayload(effectiveAnonKey);
  const servicePayload = decodeJwtPayload(serviceKey);

  if (anonPayload) {
    if (anonPayload.role === 'service_role') {
      recordMismatch('CRITIQUE SÉCURITÉ : VITE_SUPABASE_ANON_KEY contient une clé "service_role" ! Remplacez-la immédiatement par la clé publique "anon".');
    } else if (anonPayload.role && anonPayload.role !== 'anon') {
      recordWarn(`Rôle JWT inattendu dans VITE_SUPABASE_ANON_KEY : "${anonPayload.role}" (attendu : "anon").`);
    } else {
      recordOk('Rôle JWT de VITE_SUPABASE_ANON_KEY vérifié ("anon").');
    }

    if (urlRef && anonPayload.ref && anonPayload.ref !== urlRef) {
      recordMismatch(`Incohérence projet : URL pointe vers "${urlRef}" mais VITE_SUPABASE_ANON_KEY appartient au projet "${anonPayload.ref}" !`);
    } else if (urlRef && anonPayload.ref === urlRef) {
      recordOk(`Cohérence projet vérifiée : URL et VITE_SUPABASE_ANON_KEY correspondent au même projet (${urlRef}).`);
    }

    if (typeof anonPayload.exp === 'number' && anonPayload.exp * 1000 < Date.now()) {
      recordMismatch('VITE_SUPABASE_ANON_KEY est expirée.');
    }
  } else if (effectiveAnonKey && !effectiveAnonKey.startsWith('sb_publishable_')) {
    recordWarn('VITE_SUPABASE_ANON_KEY n’est ni un JWT standard ni une clé sb_publishable_ — vérifiez qu’elle n’a pas été tronquée.');
  }

  if (servicePayload) {
    if (servicePayload.role && servicePayload.role !== 'service_role') {
      recordMismatch(`SUPABASE_SERVICE_ROLE_KEY a le rôle "${servicePayload.role}" au lieu de "service_role".`);
    } else {
      recordOk('Rôle JWT de SUPABASE_SERVICE_ROLE_KEY vérifié ("service_role").');
    }
    if (urlRef && servicePayload.ref && servicePayload.ref !== urlRef) {
      recordMismatch(`Incohérence projet : URL pointe vers "${urlRef}" mais SUPABASE_SERVICE_ROLE_KEY appartient au projet "${servicePayload.ref}" !`);
    } else if (urlRef && servicePayload.ref === urlRef) {
      recordOk(`Cohérence projet vérifiée pour SUPABASE_SERVICE_ROLE_KEY (${urlRef}).`);
    }
  }

  if (!effectiveUrl || !effectiveAnonKey) {
    console.log('\n3. Tests réseau ignorés (VITE_SUPABASE_URL ou VITE_SUPABASE_ANON_KEY manquante).');
    printSummary();
    process.exit(STRICT ? 1 : 0);
  }

  // 4. Vérification Supabase Auth (point de vue Frontend)
  console.log('\n3. Test de connexion Supabase Auth (clé frontend)');
  const authHealth = await timedFetch(`${effectiveUrl}/auth/v1/health`, {
    headers: { apikey: effectiveAnonKey },
  });
  if (authHealth.ok) {
    recordOk(`Supabase Auth opérationnel (HTTP ${authHealth.status}, ${authHealth.latencyMs} ms)`);
  } else {
    recordMismatch(`Échec connexion Supabase Auth (/auth/v1/health) : HTTP ${authHealth.status} ${authHealth.error || authHealth.text?.slice(0, 140) || ''}`);
  }

  const authSettings = await timedFetch(`${effectiveUrl}/auth/v1/settings`, {
    headers: { apikey: effectiveAnonKey, Authorization: `Bearer ${effectiveAnonKey}` },
  });
  if (authSettings.ok && authSettings.json) {
    const emailEnabled = authSettings.json?.external?.email !== false;
    if (emailEnabled) {
      recordOk(`Supabase Auth Email/Mot de passe activé (${authSettings.latencyMs} ms)`);
    } else {
      recordMismatch('Le fournisseur Email est désactivé dans Supabase Auth Settings.');
    }
  } else if (authSettings.status === 401 || authSettings.status === 403) {
    recordMismatch(`Clé VITE_SUPABASE_ANON_KEY refusée par Supabase Auth (HTTP ${authSettings.status}).`);
  } else {
    recordWarn(`Lecture /auth/v1/settings indisponible (HTTP ${authSettings.status} ${authSettings.error || ''}).`);
  }

  // 5. Vérification Base de données PostgREST (point de vue Frontend)
  console.log('\n4. Test de connexion Base de données Supabase (PostgREST — clé frontend)');
  const publicTables = ['events', 'archives', 'platform_settings'];
  for (const table of publicTables) {
    const res = await timedFetch(`${effectiveUrl}/rest/v1/${table}?select=id&limit=1`, {
      headers: {
        apikey: effectiveAnonKey,
        Authorization: `Bearer ${effectiveAnonKey}`,
      },
    });
    if (res.ok) {
      recordOk(`Table public.${table} accessible depuis le frontend (HTTP ${res.status}, ${res.latencyMs} ms)`);
    } else if (res.status === 404 || (res.json?.code === '42P01')) {
      recordMismatch(`Table public.${table} introuvable dans Supabase — exécutez supabase/full_schema.sql.`);
    } else if (res.status === 401 || res.status === 403) {
      recordMismatch(`Accès refusé à public.${table} (HTTP ${res.status}) — vérifiez VITE_SUPABASE_ANON_KEY ou les règles RLS.`);
    } else {
      recordMismatch(`Erreur requête public.${table} : HTTP ${res.status} ${res.error || res.text?.slice(0, 140) || ''}`);
    }
  }

  // 6. Vérification privilèges Backend (si SUPABASE_SERVICE_ROLE_KEY est présente)
  if (serviceKey) {
    console.log('\n5. Test de connexion Backend Admin (SUPABASE_SERVICE_ROLE_KEY)');
    const usersCheck = await timedFetch(`${effectiveUrl}/rest/v1/users?select=id&limit=1`, {
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
    });
    if (usersCheck.ok) {
      recordOk(`Table public.users accessible en mode serveur (HTTP ${usersCheck.status}, ${usersCheck.latencyMs} ms)`);
    } else {
      recordMismatch(`Échec lecture public.users avec clé serveur : HTTP ${usersCheck.status} ${usersCheck.error || usersCheck.text?.slice(0, 140) || ''}`);
    }

    const adminAuthCheck = await timedFetch(`${effectiveUrl}/auth/v1/admin/users?page=1&per_page=1`, {
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
    });
    if (adminAuthCheck.ok) {
      recordOk(`Supabase Auth Admin API opérationnelle (${adminAuthCheck.latencyMs} ms)`);
    } else {
      recordMismatch(`Échec Auth Admin API avec SUPABASE_SERVICE_ROLE_KEY : HTTP ${adminAuthCheck.status} ${adminAuthCheck.error || ''}`);
    }
  }

  printSummary();
  if (STRICT && mismatches.length > 0) {
    process.exit(1);
  }
}

function printSummary() {
  console.log('\n----------------------------------------------------------------------');
  console.log(`  RÉSUMÉ : ${okChecks.length} OK · ${warnings.length} Avertissement(s) · ${mismatches.length} Incohérence(s)`);
  if (mismatches.length > 0) {
    console.log('  Actions requises :');
    mismatches.forEach((m, idx) => console.log(`    ${idx + 1}. ${m}`));
  } else {
    console.log('  Aucune incohérence critique détectée entre le frontend et Supabase.');
  }
  console.log('----------------------------------------------------------------------\n');
}

main().catch((err) => {
  console.error('[diagnose-supabase] Erreur fatale :', err);
  process.exit(1);
});

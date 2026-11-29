import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, ChevronDown, ChevronUp, RefreshCw } from 'lucide-react';
import {
  hydrateSupabaseClientFromServer,
  isSupabaseConfigured,
  supabase,
} from '../../lib/supabaseClient';

interface HeartbeatCheck {
  id: string;
  label: string;
  ok: boolean;
  weight: number;
  detail: string;
  latencyMs?: number;
}

interface SystemHeartbeatSnapshot {
  healthScore: number; // 0 - 100
  mode: 'real' | 'degraded' | 'local';
  apiOk: boolean;
  authOk: boolean;
  dbOk: boolean;
  frontendAligned: boolean;
  serviceRoleReady: boolean;
  authLatencyMs: number | null;
  dbLatencyMs: number | null;
  checkedAt: string;
  checks: HeartbeatCheck[];
}

const HEARTBEAT_INTERVAL_MS = 15000;

export const AdminSystemStatusBar: React.FC = () => {
  const [snapshot, setSnapshot] = useState<SystemHeartbeatSnapshot | null>(null);
  const [isChecking, setIsChecking] = useState<boolean>(false);
  const [expanded, setExpanded] = useState<boolean>(false);
  const inFlightRef = useRef(false);

  const runHeartbeat = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setIsChecking(true);

    try {
      // Assure l'hydratation runtime du client Supabase si les variables serveur existent
      if (!isSupabaseConfigured) {
        await hydrateSupabaseClientFromServer();
      }

      // 1. Sonde backend (/api/health -> Express + Supabase Auth + Supabase DB)
      let apiOk = false;
      let serverConfigured = false;
      let serverAuthOk = false;
      let serverDbOk = false;
      let serviceRoleReady = false;
      let serverAuthLatency: number | null = null;
      let serverDbLatency: number | null = null;
      let apiLatencyMs: number | undefined;

      const apiStart = performance.now();
      try {
        const res = await fetch('/api/health', { cache: 'no-store' });
        apiLatencyMs = Math.round(performance.now() - apiStart);
        if (res.ok) {
          const data = await res.json();
          apiOk = Boolean(data?.ok);
          serverConfigured = Boolean(data?.supabase?.configured);
          serverAuthOk = Boolean(data?.supabase?.authConnected);
          serverDbOk = Boolean(data?.supabase?.dbConnected);
          serviceRoleReady = Boolean(data?.supabase?.serviceConfigured);
          if (typeof data?.supabase?.authLatencyMs === 'number') {
            serverAuthLatency = data.supabase.authLatencyMs;
          }
          if (typeof data?.supabase?.dbLatencyMs === 'number') {
            serverDbLatency = data.supabase.dbLatencyMs;
          }
        }
      } catch {
        apiOk = false;
      }

      // 2. Sonde directe frontend Supabase Auth & Database si configuré
      let clientAuthOk = false;
      let clientDbOk = false;
      let clientAuthLatency: number | null = null;
      let clientDbLatency: number | null = null;

      if (isSupabaseConfigured) {
        const [authRes, dbRes] = await Promise.all([
          (async () => {
            const t0 = performance.now();
            try {
              const result = await Promise.race([
                supabase.auth.getSession(),
                new Promise<{ error: { message: string } }>((resolve) =>
                  setTimeout(() => resolve({ error: { message: 'Timeout' } }), 5000)
                ),
              ]);
              return { ok: !result?.error, ms: Math.round(performance.now() - t0) };
            } catch {
              return { ok: false, ms: Math.round(performance.now() - t0) };
            }
          })(),
          (async () => {
            const t0 = performance.now();
            try {
              const result = await Promise.race([
                supabase.from('events').select('id').limit(1),
                new Promise<{ error: { message: string } }>((resolve) =>
                  setTimeout(() => resolve({ error: { message: 'Timeout' } }), 5000)
                ),
              ]);
              return { ok: !result?.error, ms: Math.round(performance.now() - t0) };
            } catch {
              return { ok: false, ms: Math.round(performance.now() - t0) };
            }
          })(),
        ]);

        clientAuthOk = authRes.ok;
        clientAuthLatency = authRes.ms;
        clientDbOk = dbRes.ok;
        clientDbLatency = dbRes.ms;
      }

      const authOk = serverAuthOk || clientAuthOk;
      const dbOk = serverDbOk || clientDbOk;
      const frontendAligned = isSupabaseConfigured && serverConfigured && clientDbOk && serverDbOk;

      const checks: HeartbeatCheck[] = [
        {
          id: 'api',
          label: 'Serveur API LUMARÉEL',
          ok: apiOk,
          weight: 25,
          latencyMs: apiLatencyMs,
          detail: apiOk
            ? `Réponse active (${apiLatencyMs ?? 0} ms)`
            : 'Serveur backend injoignable',
        },
        {
          id: 'supabase_auth',
          label: 'Supabase Authentification',
          ok: authOk,
          weight: 25,
          latencyMs: serverAuthLatency ?? clientAuthLatency ?? undefined,
          detail: authOk
            ? `Service Auth opérationnel (${serverAuthLatency ?? clientAuthLatency ?? 0} ms)`
            : isSupabaseConfigured || serverConfigured
              ? 'Service Auth injoignable — vérifiez l’URL et la clé projet'
              : 'Variables VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY requises',
        },
        {
          id: 'supabase_db',
          label: 'Supabase Base de données',
          ok: dbOk,
          weight: 25,
          latencyMs: serverDbLatency ?? clientDbLatency ?? undefined,
          detail: dbOk
            ? `PostgreSQL / PostgREST actif (${serverDbLatency ?? clientDbLatency ?? 0} ms)`
            : isSupabaseConfigured || serverConfigured
              ? 'Connexion base de données interrompue'
              : 'En attente de connexion au projet Supabase',
        },
        {
          id: 'sync_alignment',
          label: 'Alignement Frontend / Backend',
          ok: frontendAligned,
          weight: 15,
          detail: frontendAligned
            ? 'Navigateur et serveur synchronisés sur le même projet Supabase'
            : 'Navigateur ou serveur non relié au projet cloud réel',
        },
        {
          id: 'service_role',
          label: 'Clé serveur Admin (Service Role)',
          ok: serviceRoleReady,
          weight: 10,
          detail: serviceRoleReady
            ? 'Synchronisation complète Auth Admin & assainissement actifs'
            : 'Ajoutez SUPABASE_SERVICE_ROLE_KEY dans les secrets serveur',
        },
      ];

      const healthScore = checks.reduce((sum, item) => sum + (item.ok ? item.weight : 0), 0);
      const mode: SystemHeartbeatSnapshot['mode'] =
        healthScore >= 90 ? 'real' : healthScore >= 50 ? 'degraded' : 'local';

      setSnapshot({
        healthScore,
        mode,
        apiOk,
        authOk,
        dbOk,
        frontendAligned,
        serviceRoleReady,
        authLatencyMs: serverAuthLatency ?? clientAuthLatency,
        dbLatencyMs: serverDbLatency ?? clientDbLatency,
        checkedAt: new Date().toLocaleTimeString('fr-FR', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
        checks,
      });
    } finally {
      inFlightRef.current = false;
      setIsChecking(false);
    }
  }, []);

  useEffect(() => {
    void runHeartbeat();
    const intervalId = window.setInterval(() => {
      void runHeartbeat();
    }, HEARTBEAT_INTERVAL_MS);

    const onVisibilityOrOnline = () => {
      if (document.visibilityState === 'visible') {
        void runHeartbeat();
      }
    };
    window.addEventListener('online', onVisibilityOrOnline);
    document.addEventListener('visibilitychange', onVisibilityOrOnline);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('online', onVisibilityOrOnline);
      document.removeEventListener('visibilitychange', onVisibilityOrOnline);
    };
  }, [runHeartbeat]);

  const modeMeta =
    !snapshot
      ? {
          label: 'Analyse en cours…',
          dotClass: 'bg-neutral-500',
          scoreClass: 'text-neutral-300',
          textClass: 'text-neutral-400',
        }
      : snapshot.mode === 'real'
        ? {
            label: 'Mode réel actif',
            dotClass: 'bg-emerald-500',
            scoreClass: 'text-emerald-400',
            textClass: 'text-emerald-400',
          }
        : snapshot.mode === 'degraded'
          ? {
              label: 'Mode partiel',
              dotClass: 'bg-amber-500',
              scoreClass: 'text-amber-400',
              textClass: 'text-amber-400',
            }
          : {
              label: 'Mode local (Supabase requis)',
              dotClass: 'bg-red-500',
              scoreClass: 'text-red-400',
              textClass: 'text-red-400',
            };

  return (
    <section
      aria-label="État système et connectivité Supabase"
      className="bg-[#080808] border-b border-white/10 px-4 sm:px-8"
    >
      <div className="max-w-7xl mx-auto py-2.5 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        {/* Left: Live heartbeat identity + real-time score + unboxed inline status metadata */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs min-w-0">
          <div className="inline-flex items-center gap-2 shrink-0">
            <span
              className={`w-2 h-2 rounded-full ${modeMeta.dotClass} ${isChecking ? 'opacity-50' : 'opacity-100'} transition-opacity`}
              aria-hidden="true"
            />
            <Activity className="w-3.5 h-3.5 text-neutral-400 shrink-0" aria-hidden="true" />
            <span className="font-agrandir-bold text-white whitespace-nowrap">
              État système
            </span>
          </div>

          <span className="text-white/20" aria-hidden="true">·</span>

          <span className={`font-agrandir-semibold whitespace-nowrap ${modeMeta.textClass}`}>
            {modeMeta.label}
          </span>

          <span className="text-white/20" aria-hidden="true">·</span>

          <span className="text-neutral-400 whitespace-nowrap">
            Santé{' '}
            <strong className={`font-mono tabular-nums font-semibold ${modeMeta.scoreClass}`}>
              {snapshot ? `${snapshot.healthScore}%` : '—'}
            </strong>
          </span>

          <span className="hidden md:inline text-white/20" aria-hidden="true">·</span>

          <span className="hidden md:inline text-neutral-400 whitespace-nowrap">
            Auth :{' '}
            <span className={snapshot?.authOk ? 'text-emerald-400 font-medium' : 'text-red-400 font-medium'}>
              {snapshot ? (snapshot.authOk ? 'Connecté' : 'Hors ligne') : '…'}
            </span>
            {snapshot?.authOk && snapshot.authLatencyMs !== null && (
              <span className="font-mono tabular-nums text-neutral-500 ml-1">
                ({snapshot.authLatencyMs} ms)
              </span>
            )}
          </span>

          <span className="hidden md:inline text-white/20" aria-hidden="true">·</span>

          <span className="hidden md:inline text-neutral-400 whitespace-nowrap">
            Base DB :{' '}
            <span className={snapshot?.dbOk ? 'text-emerald-400 font-medium' : 'text-red-400 font-medium'}>
              {snapshot ? (snapshot.dbOk ? 'Connectée' : 'Hors ligne') : '…'}
            </span>
            {snapshot?.dbOk && snapshot.dbLatencyMs !== null && (
              <span className="font-mono tabular-nums text-neutral-500 ml-1">
                ({snapshot.dbLatencyMs} ms)
              </span>
            )}
          </span>

          {snapshot && (
            <>
              <span className="hidden xl:inline text-white/20" aria-hidden="true">·</span>
              <span className="hidden xl:inline text-neutral-500 font-mono tabular-nums whitespace-nowrap">
                Pulsation {snapshot.checkedAt}
              </span>
            </>
          )}
        </div>

        {/* Right: Manual check & details toggle */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void runHeartbeat()}
            disabled={isChecking}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-[11px] font-agrandir-semibold text-neutral-200 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw className={`w-3 h-3 ${isChecking ? 'animate-spin' : ''}`} />
            <span>Actualiser</span>
          </button>

          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-expanded={expanded}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] border border-white/10 text-[11px] font-agrandir-semibold text-neutral-300 transition-colors cursor-pointer whitespace-nowrap"
          >
            <span>Détails</span>
            {expanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>
        </div>
      </div>

      {/* Expandable Diagnostic Breakdown */}
      {expanded && snapshot && (
        <div className="max-w-7xl mx-auto pb-4 pt-2 border-t border-white/[0.07]">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {snapshot.checks.map((check) => (
              <div
                key={check.id}
                className="rounded-xl border border-white/10 bg-[#0d0d0d] px-3.5 py-2.5 flex flex-col justify-between gap-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-agrandir-bold text-white truncate">
                    {check.label}
                  </span>
                  <span
                    className={`font-mono tabular-nums text-[11px] font-semibold shrink-0 ${
                      check.ok ? 'text-emerald-400' : 'text-red-400'
                    }`}
                  >
                    {check.ok ? `+${check.weight}%` : '0%'}
                  </span>
                </div>
                <p className="text-[11px] text-neutral-400 leading-snug">
                  {check.detail}
                </p>
                <div className="text-[10px] font-agrandir-semibold">
                  <span className={check.ok ? 'text-emerald-400' : 'text-amber-400'}>
                    {check.ok ? 'Opérationnel' : 'Action requise'}
                  </span>
                </div>
              </div>
            ))}
          </div>

          {snapshot.healthScore < 90 && (
            <p className="mt-3 text-[11px] text-neutral-400 leading-relaxed">
              Pour atteindre <span className="font-mono tabular-nums text-white">100%</span> (Mode réel complet), renseignez vos clés réelles{' '}
              <span className="font-mono text-neutral-200">VITE_SUPABASE_URL</span>,{' '}
              <span className="font-mono text-neutral-200">VITE_SUPABASE_ANON_KEY</span> et{' '}
              <span className="font-mono text-neutral-200">SUPABASE_SERVICE_ROLE_KEY</span> dans votre environnement, puis cliquez sur Actualiser.
            </p>
          )}
        </div>
      )}
    </section>
  );
};

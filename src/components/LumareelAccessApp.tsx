import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  DoorOpen,
  Flashlight,
  History,
  Keyboard,
  Lock,
  LogOut,
  RefreshCw,
  Shield,
  Smartphone,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { supabase } from '../lib/supabaseClient';
import { getAuthHeaders } from '../lib/apiClient';
import {
  createScanIdempotencyKey,
  detectDeviceLabel,
  enqueueOfflineScan,
  getOrCreateDeviceIdentity,
  listOfflineScans,
  loadCachedAgentPayload,
  OfflineScanRecord,
  removeOfflineScan,
  saveCachedAgentPayload,
  updateOfflineScanRecord,
} from '../lib/accessOfflineStore';

interface AuthorizedGate {
  id: string;
  eventId: string;
  name: string;
  gateType: string;
  allowedCategories: string[];
  offlineEnabled: boolean;
  isActive: boolean;
}

interface AgentAssignment {
  id: string;
  eventId: string;
  eventTitle: string;
  eventDate: string;
  eventTime: string;
  eventVenue: string;
  primaryGateId?: string | null;
  gates: AuthorizedGate[];
  status: string;
}

interface AgentMePayload {
  agent: {
    userId: string;
    email: string;
    name: string;
    hasActiveAccess: boolean;
    inactiveStatuses?: Array<{ eventId: string; status: string }>;
  };
  activeDevice: {
    id: string;
    deviceId: string;
    deviceLabel?: string | null;
    boundAt: string;
  } | null;
  assignments: AgentAssignment[];
  recentScans: Array<{
    id: string;
    gate_name?: string;
    ticket_serial?: string;
    ticket_category?: string;
    result: string;
    reason?: string;
    scan_mode: string;
    created_at: string;
  }>;
  personalStats: {
    total: number;
    accepted: number;
    alreadyUsed: number;
    refused: number;
  };
}

type ScanFeedbackState =
  | {
      kind: 'accepted';
      title: string;
      holderName?: string;
      categoryName?: string;
      serialNumber?: string;
      gate?: string;
    }
  | {
      kind: 'already_used';
      title: string;
      detail: string;
      scannedAt?: string;
      scannedBy?: string;
      serialNumber?: string;
    }
  | {
      kind: 'refused';
      title: string;
      detail: string;
      serialNumber?: string;
    }
  | {
      kind: 'offline_queued';
      title: string;
      detail: string;
      code: string;
    };

function playBeep(kind: 'ok' | 'warn' | 'err') {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.frequency.value = kind === 'ok' ? 880 : kind === 'warn' ? 520 : 240;
    osc.type = kind === 'ok' ? 'sine' : 'square';
    gain.gain.value = 0.14;
    osc.start();
    osc.stop(ctx.currentTime + (kind === 'ok' ? 0.12 : 0.25));
  } catch {
    // ignore audio block
  }
}

export const LumareelAccessApp: React.FC = () => {
  const [inviteToken, setInviteToken] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const path = window.location.pathname.replace(/\/+$/, '').toLowerCase();
    const params = new URLSearchParams(window.location.search);
    if (params.get('access_invite')) {
      return params.get('access_invite');
    }
    if (path.includes('/access/invite') || (path === '/access' && params.get('token'))) {
      return params.get('token');
    }
    return null;
  });

  // Invitation state
  const [inviteLoading, setInviteLoading] = useState(false);
  const [inviteInfo, setInviteInfo] = useState<any>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [invitePassword, setInvitePassword] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteSubmitting, setInviteSubmitting] = useState(false);

  // Auth & Agent state
  const [authReady, setAuthReady] = useState(false);
  const [sessionUser, setSessionUser] = useState<{ id: string; email: string } | null>(null);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);

  const [agentData, setAgentData] = useState<AgentMePayload | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [deviceId, setDeviceId] = useState<string>('');
  const [deviceError, setDeviceError] = useState<string | null>(null);

  // Active workspace state
  const [view, setView] = useState<'select' | 'scanner' | 'history'>('select');
  const [selectedEventId, setSelectedEventId] = useState<string>('');
  const [selectedGateId, setSelectedGateId] = useState<string>('');
  const [isOnline, setIsOnline] = useState<boolean>(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [offlineQueue, setOfflineQueue] = useState<OfflineScanRecord[]>([]);
  const [syncingOffline, setSyncingOffline] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [torchOn, setTorchOn] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualCode, setManualCode] = useState('');
  const [scanBusy, setScanBusy] = useState(false);
  const [feedback, setFeedback] = useState<ScanFeedbackState | null>(null);

  const qrScannerRef = useRef<Html5Qrcode | null>(null);
  const lastScannedCodeRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const scannerElId = 'lumareel-access-qr-reader';

  // Network listeners
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Load initial Supabase auth session
  useEffect(() => {
    let mounted = true;
    (async () => {
      if (!supabase) {
        if (mounted) setAuthReady(true);
        return;
      }
      const { data } = await supabase.auth.getSession();
      if (mounted && data?.session?.user) {
        setSessionUser({
          id: data.session.user.id,
          email: data.session.user.email || '',
        });
      }
      if (mounted) setAuthReady(true);
    })();
    return () => {
      mounted = false;
    };
  }, []);

  // Verify invitation token if on /access/invite?token=...
  useEffect(() => {
    if (!inviteToken) return;
    let active = true;
    (async () => {
      setInviteLoading(true);
      setInviteError(null);
      try {
        const res = await fetch(`/api/access/invitations/verify?token=${encodeURIComponent(inviteToken)}`);
        const data = await res.json().catch(() => null);
        if (!active) return;
        if (!res.ok || !data?.success) {
          setInviteError(data?.error || 'Lien d’invitation invalide ou expiré.');
        } else {
          setInviteInfo(data.invitation);
          setInviteName(data.invitation.agentName || '');
          setLoginEmail(data.invitation.agentEmail || '');
        }
      } catch {
        if (active) setInviteError('Impossible de vérifier l’invitation (réseau indisponible).');
      } finally {
        if (active) setInviteLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [inviteToken]);

  const refreshOfflineQueue = useCallback(async () => {
    const items = await listOfflineScans();
    setOfflineQueue(items);
  }, []);

  // Load Agent Profile & Bind Single Device
  const loadAgentWorkspace = useCallback(async () => {
    if (!sessionUser) return;
    setLoadingProfile(true);
    setDeviceError(null);
    try {
      const identity = await getOrCreateDeviceIdentity();
      setDeviceId(identity.deviceId);
      await refreshOfflineQueue();

      if (!navigator.onLine) {
        const cached = await loadCachedAgentPayload<AgentMePayload>(sessionUser.id);
        if (cached?.payload) {
          setAgentData(cached.payload);
        }
        return;
      }

      const headers = await getAuthHeaders();
      const meRes = await fetch('/api/access/me', { headers });
      const meData = await meRes.json().catch(() => null);
      if (!meRes.ok || !meData?.success) {
        throw new Error(meData?.error || 'Impossible de charger votre espace agent.');
      }

      setAgentData(meData);
      await saveCachedAgentPayload(sessionUser.id, meData);

      // Default selection to first active assignment & primary gate
      if (meData.assignments?.length > 0) {
        const first = meData.assignments[0];
        setSelectedEventId((prev) => prev || first.eventId);
        setSelectedGateId((prev) => prev || first.primaryGateId || first.gates?.[0]?.id || '');
      }

      // Bind single active device automatically if agent has active missions
      if (meData.agent?.hasActiveAccess) {
        const bindHeaders = await getAuthHeaders({ 'Content-Type': 'application/json' });
        const bindRes = await fetch('/api/access/devices/bind', {
          method: 'POST',
          headers: bindHeaders,
          body: JSON.stringify({
            deviceId: identity.deviceId,
            deviceLabel: detectDeviceLabel(),
            platform: navigator.platform || 'web',
            publicKeyJwk: identity.publicKeyJwk,
          }),
        });
        const bindData = await bindRes.json().catch(() => null);
        if (!bindRes.ok) {
          setDeviceError(
            bindData?.error ||
              'Cet appareil ne peut pas être lié car un autre appareil est déjà actif pour votre compte.'
          );
        }
      }
    } catch (err: any) {
      const cached = await loadCachedAgentPayload<AgentMePayload>(sessionUser.id);
      if (cached?.payload) {
        setAgentData(cached.payload);
      } else {
        setDeviceError(err?.message || 'Erreur de connexion LUMARÉEL ACCESS.');
      }
    } finally {
      setLoadingProfile(false);
    }
  }, [sessionUser, refreshOfflineQueue]);

  useEffect(() => {
    if (sessionUser && !inviteToken) {
      void loadAgentWorkspace();
    }
  }, [sessionUser, inviteToken, loadAgentWorkspace]);

  // Sync offline queue automatically when back online
  const syncOfflineQueue = useCallback(async () => {
    if (!navigator.onLine || !deviceId || syncingOffline) return;
    const queued = (await listOfflineScans()).filter((item) => item.status === 'queued');
    if (queued.length === 0) return;

    try {
      setSyncingOffline(true);
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/access/sync-offline', {
        method: 'POST',
        headers,
        body: JSON.stringify({ deviceId, items: queued }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success && Array.isArray(data.results)) {
        for (const r of data.results) {
          const match = queued.find((q) => q.idempotencyKey === r.idempotencyKey);
          if (!match) continue;
          if (r.valid || r.deduplicated) {
            await removeOfflineScan(match.idempotencyKey);
          } else if (r.status === 'OFFLINE_CONFLICT' || r.status === 'ALREADY_USED') {
            await updateOfflineScanRecord({
              ...match,
              status: 'conflict',
              syncMessage: r.error || 'Conflit : billet déjà scanné sur une autre porte.',
            });
          } else {
            await updateOfflineScanRecord({
              ...match,
              status: 'failed',
              syncMessage: r.error || 'Refusé lors de la synchronisation.',
            });
          }
        }
        await refreshOfflineQueue();
        await loadAgentWorkspace();
      }
    } finally {
      setSyncingOffline(false);
    }
  }, [deviceId, syncingOffline, refreshOfflineQueue, loadAgentWorkspace]);

  useEffect(() => {
    if (isOnline && deviceId && offlineQueue.some((i) => i.status === 'queued')) {
      void syncOfflineQueue();
    }
  }, [isOnline, deviceId, offlineQueue.length]);

  const currentAssignment = agentData?.assignments.find((a) => a.eventId === selectedEventId) || null;
  const currentGate = currentAssignment?.gates.find((g) => g.id === selectedGateId) || null;

  // Execute ticket verification (Online atomic RPC or IndexedDB Offline Queue)
  const handleVerifyCode = useCallback(
    async (rawCode: string, scanMode: 'online' | 'manual' = 'online') => {
      const ticketCode = rawCode.trim();
      if (!ticketCode || scanBusy || !currentAssignment || !currentGate || !deviceId) return;

      const now = Date.now();
      if (lastScannedCodeRef.current.code === ticketCode && now - lastScannedCodeRef.current.at < 2500) {
        return;
      }
      lastScannedCodeRef.current = { code: ticketCode, at: now };

      const idempotencyKey = createScanIdempotencyKey(currentAssignment.eventId, currentGate.id);
      const clientScannedAt = new Date().toISOString();

      // Offline handling: explicit queued state, never pretending online confirmation
      if (!navigator.onLine) {
        if (!currentGate.offlineEnabled) {
          if (soundEnabled) playBeep('err');
          setFeedback({
            kind: 'refused',
            title: 'HORS LIGNE DÉSACTIVÉ',
            detail: 'Cette porte exige une connexion réseau pour valider les billets.',
          });
          return;
        }
        await enqueueOfflineScan({
          idempotencyKey,
          eventId: currentAssignment.eventId,
          gateId: currentGate.id,
          gateName: currentGate.name,
          ticketCode,
          clientScannedAt,
          status: 'queued',
        });
        await refreshOfflineQueue();
        if (soundEnabled) playBeep('warn');
        setFeedback({
          kind: 'offline_queued',
          title: 'HORS LIGNE — À SYNCHRONISER',
          detail: 'Enregistré localement. Sera vérifié et synchronisé dès le retour du réseau.',
          code: ticketCode.slice(0, 24),
        });
        return;
      }

      try {
        setScanBusy(true);
        const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
        const res = await fetch('/api/access/scan', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            ticketCode,
            eventId: currentAssignment.eventId,
            gateId: currentGate.id,
            deviceId,
            idempotencyKey,
            scanMode,
            clientScannedAt,
          }),
        });
        const data = await res.json().catch(() => null);

        if (data?.valid) {
          if (soundEnabled) playBeep('ok');
          setFeedback({
            kind: 'accepted',
            title: 'ACCEPTÉ',
            holderName: data.ticket?.holderName,
            categoryName: data.ticket?.categoryName,
            serialNumber: data.ticket?.serialNumber,
            gate: data.gate || currentGate.name,
          });
        } else if (data?.status === 'ALREADY_USED' || data?.status === 'OFFLINE_CONFLICT') {
          if (soundEnabled) playBeep('warn');
          setFeedback({
            kind: 'already_used',
            title: 'DÉJÀ UTILISÉ',
            detail: data.error || 'Ce billet a déjà été scanné.',
            scannedAt: data.scannedAt,
            scannedBy: data.scannedBy,
            serialNumber: data.ticket?.serialNumber,
          });
        } else {
          if (soundEnabled) playBeep('err');
          setFeedback({
            kind: 'refused',
            title: data?.status === 'WRONG_GATE' ? 'MAUVAISE PORTE' : 'INVALIDE / REFUSÉ',
            detail: data?.error || 'Accès refusé.',
            serialNumber: data?.ticket?.serialNumber,
          });
        }
        void loadAgentWorkspace();
      } catch {
        // Network dropped mid-request -> fallback to offline queue if allowed
        if (currentGate.offlineEnabled) {
          await enqueueOfflineScan({
            idempotencyKey,
            eventId: currentAssignment.eventId,
            gateId: currentGate.id,
            gateName: currentGate.name,
            ticketCode,
            clientScannedAt,
            status: 'queued',
          });
          await refreshOfflineQueue();
          setFeedback({
            kind: 'offline_queued',
            title: 'HORS LIGNE — À SYNCHRONISER',
            detail: 'Connexion interrompue. Scan mis en file locale pour synchronisation.',
            code: ticketCode.slice(0, 24),
          });
        } else {
          setFeedback({
            kind: 'refused',
            title: 'RÉSEAU INDISPONIBLE',
            detail: 'Impossible de joindre le serveur LUMARÉEL ACCESS.',
          });
        }
      } finally {
        setScanBusy(false);
      }
    },
    [scanBusy, currentAssignment, currentGate, deviceId, soundEnabled, refreshOfflineQueue, loadAgentWorkspace]
  );

  // Manage camera scanner lifecycle when view === 'scanner'
  useEffect(() => {
    if (view !== 'scanner' || !currentGate || deviceError) return;
    let active = true;
    const scanner = new Html5Qrcode(scannerElId);
    qrScannerRef.current = scanner;

    scanner
      .start(
        { facingMode: 'environment' },
        { fps: 12, qrbox: { width: 250, height: 250 } },
        (decodedText) => {
          if (active && !feedback) {
            void handleVerifyCode(decodedText, 'online');
          }
        },
        () => {
          // ignore frame decode miss
        }
      )
      .catch(() => {
        // Camera unavailable -> manual mode remains accessible
      });

    return () => {
      active = false;
      scanner
        .stop()
        .catch(() => undefined)
        .finally(() => {
          try {
            scanner.clear();
          } catch {
            // ignore
          }
        });
      qrScannerRef.current = null;
    };
  }, [view, currentGate?.id, deviceError]);

  const handleToggleTorch = async () => {
    try {
      const next = !torchOn;
      await (qrScannerRef.current as any)?.applyVideoConstraints({
        advanced: [{ torch: next }],
      });
      setTorchOn(next);
    } catch {
      // Torch unsupported on this device
    }
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setLoggingIn(true);
    setLoginError(null);
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: loginEmail.trim().toLowerCase(),
        password: loginPassword,
      });
      if (error || !data?.user) {
        setLoginError('Identifiants incorrects. Vérifiez votre e-mail et votre mot de passe.');
        return;
      }
      setSessionUser({ id: data.user.id, email: data.user.email || '' });
      setLoginPassword('');
    } finally {
      setLoggingIn(false);
    }
  };

  const handleAcceptInvitation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteToken) return;
    setInviteSubmitting(true);
    setInviteError(null);
    try {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/access/invitations/accept', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          token: inviteToken,
          name: inviteName.trim(),
          password: invitePassword,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setInviteError(data?.error || 'Impossible d’accepter cette invitation.');
        return;
      }
      // If a new account was just created, automatically sign them in
      if (data.createdAccount && supabase && inviteInfo?.agentEmail && invitePassword) {
        const { data: authData } = await supabase.auth.signInWithPassword({
          email: inviteInfo.agentEmail,
          password: invitePassword,
        });
        if (authData?.user) {
          setSessionUser({ id: authData.user.id, email: authData.user.email || '' });
        }
      }
      // Clear invite token from URL and enter LUMARÉEL ACCESS
      window.history.replaceState({}, '', '/access');
      setInviteToken(null);
    } finally {
      setInviteSubmitting(false);
    }
  };

  const handleSignOut = async () => {
    if (supabase) await supabase.auth.signOut();
    setSessionUser(null);
    setAgentData(null);
    setView('select');
  };

  // =========================================================================
  // 1. INVITATION ACCEPTANCE FLOW (/access/invite?token=...)
  // =========================================================================
  if (inviteToken) {
    return (
      <div className="min-h-[100dvh] bg-black text-white flex flex-col items-center justify-center px-5 py-10">
        <div className="w-full max-w-md space-y-6">
          <div className="text-center space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.26em] text-neutral-400">
              LUMARÉEL ACCESS
            </p>
            <h1 className="text-2xl font-bold tracking-tight">Activation d’accès agent</h1>
          </div>

          {inviteLoading ? (
            <div className="rounded-xl border border-white/15 bg-[#0c0c0c] p-8 text-center text-xs text-neutral-400">
              Vérification sécurisée de votre invitation…
            </div>
          ) : inviteError && !inviteInfo ? (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-6 space-y-4 text-center">
              <XCircle className="h-8 w-8 text-rose-400 mx-auto" />
              <p className="text-sm text-white font-semibold">Invitation indisponible</p>
              <p className="text-xs text-rose-200">{inviteError}</p>
              <button
                type="button"
                onClick={() => {
                  window.history.replaceState({}, '', '/access');
                  setInviteToken(null);
                }}
                className="w-full py-3 rounded-lg bg-white text-black text-xs font-bold uppercase cursor-pointer"
              >
                Aller à la connexion LUMARÉEL ACCESS
              </button>
            </div>
          ) : inviteInfo ? (
            <form onSubmit={handleAcceptInvitation} className="rounded-xl border border-white/15 bg-[#0c0c0c] p-6 space-y-5">
              <div className="border-b border-white/10 pb-4 space-y-1.5 text-xs">
                <p className="text-neutral-400">Événement assigné</p>
                <p className="text-base font-bold text-white">{inviteInfo.eventTitle}</p>
                <p className="text-neutral-400">
                  {inviteInfo.eventDate} · {inviteInfo.eventVenue}
                </p>
                <p className="text-white pt-1">Porte principale : {inviteInfo.primaryGateName}</p>
                <p className="font-mono text-[11px] text-neutral-400">Compte : {inviteInfo.agentEmail}</p>
              </div>

              {inviteError && (
                <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
                  {inviteError}
                </div>
              )}

              {!sessionUser ? (
                <div className="space-y-4">
                  <div>
                    <label className="block text-[11px] text-neutral-400 mb-1">Nom complet</label>
                    <input
                      type="text"
                      required
                      value={inviteName}
                      onChange={(e) => setInviteName(e.target.value)}
                      className="w-full rounded-lg border border-white/15 bg-[#141414] px-3.5 py-3 text-sm text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-neutral-400 mb-1">
                      Créer votre mot de passe agent (8 caractères min.)
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={invitePassword}
                      onChange={(e) => setInvitePassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full rounded-lg border border-white/15 bg-[#141414] px-3.5 py-3 text-sm text-white"
                    />
                  </div>
                </div>
              ) : (
                <p className="text-xs text-neutral-300">
                  Connecté en tant que <strong className="text-white">{sessionUser.email}</strong>. Confirmez pour activer votre mission.
                </p>
              )}

              <button
                type="submit"
                disabled={inviteSubmitting}
                className="w-full py-3.5 rounded-lg bg-white text-black text-xs font-bold uppercase tracking-wider hover:bg-neutral-200 disabled:opacity-50 cursor-pointer"
              >
                {inviteSubmitting ? 'Activation…' : 'Activer mon accès LUMARÉEL ACCESS'}
              </button>
            </form>
          ) : null}
        </div>
      </div>
    );
  }

  // =========================================================================
  // 2. DEDICATED LUMARÉEL ACCESS AGENT LOGIN (NO ADMIN UI)
  // =========================================================================
  if (!authReady) {
    return (
      <div className="min-h-[100dvh] bg-black text-white flex items-center justify-center text-xs text-neutral-400">
        Initialisation LUMARÉEL ACCESS…
      </div>
    );
  }

  if (!sessionUser) {
    return (
      <div className="min-h-[100dvh] bg-black text-white flex flex-col items-center justify-center px-5 py-10">
        <div className="w-full max-w-sm space-y-7">
          <div className="text-center space-y-2">
            <div className="w-11 h-11 rounded-lg border border-white/20 bg-[#101010] flex items-center justify-center mx-auto">
              <Shield className="h-5 w-5 text-white" />
            </div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.26em] text-neutral-400">
              LUMARÉEL ACCESS
            </p>
            <h1 className="text-2xl font-bold tracking-tight">Connexion Agent</h1>
            <p className="text-xs text-neutral-400">
              Espace strictement réservé aux agents de contrôle d’accès accrédités.
            </p>
          </div>

          <form onSubmit={handleSignIn} className="space-y-4">
            {loginError && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
                {loginError}
              </div>
            )}
            <div>
              <label className="block text-[11px] text-neutral-400 mb-1">Adresse e-mail</label>
              <input
                type="email"
                required
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                placeholder="agent@domaine.com"
                className="w-full rounded-lg border border-white/15 bg-[#101010] px-3.5 py-3 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-neutral-400 mb-1">Mot de passe</label>
              <input
                type="password"
                required
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-lg border border-white/15 bg-[#101010] px-3.5 py-3 text-sm text-white"
              />
            </div>
            <button
              type="submit"
              disabled={loggingIn}
              className="w-full py-3.5 rounded-lg bg-white text-black text-xs font-bold uppercase tracking-wider hover:bg-neutral-200 disabled:opacity-50 cursor-pointer"
            >
              {loggingIn ? 'Connexion…' : 'Se connecter à LUMARÉEL ACCESS'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  // =========================================================================
  // 3. BLOCKED STATES (NO ACTIVE MISSION OR DEVICE ALREADY BOUND ELSEWHERE)
  // =========================================================================
  if (loadingProfile && !agentData) {
    return (
      <div className="min-h-[100dvh] bg-black text-white flex items-center justify-center text-xs text-neutral-400">
        Vérification de vos accréditations…
      </div>
    );
  }

  if (agentData && !agentData.agent.hasActiveAccess) {
    return (
      <div className="min-h-[100dvh] bg-black text-white flex flex-col items-center justify-center px-5 py-10 text-center">
        <div className="w-full max-w-sm space-y-5">
          <Lock className="h-9 w-9 text-neutral-400 mx-auto" />
          <h1 className="text-xl font-bold">Aucune mission active</h1>
          <p className="text-xs text-neutral-400 leading-relaxed">
            Le compte <strong className="text-white">{sessionUser.email}</strong> ne dispose actuellement d’aucune affectation active sur LUMARÉEL ACCESS (mission clôturée, suspendue ou non assignée).
          </p>
          <div className="flex flex-col gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => loadAgentWorkspace()}
              className="w-full py-3 rounded-lg bg-white text-black text-xs font-bold uppercase cursor-pointer"
            >
              Actualiser mes droits
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="w-full py-3 rounded-lg border border-white/20 text-xs text-neutral-300 hover:text-white cursor-pointer"
            >
              Déconnexion
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (deviceError) {
    return (
      <div className="min-h-[100dvh] bg-black text-white flex flex-col items-center justify-center px-5 py-10 text-center">
        <div className="w-full max-w-sm space-y-5">
          <Smartphone className="h-9 w-9 text-amber-300 mx-auto" />
          <h1 className="text-xl font-bold">Appareil non autorisé</h1>
          <p className="text-xs text-neutral-300 leading-relaxed">{deviceError}</p>
          <div className="flex flex-col gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => loadAgentWorkspace()}
              className="w-full py-3 rounded-lg bg-white text-black text-xs font-bold uppercase cursor-pointer"
            >
              Réessayer la liaison
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="w-full py-3 rounded-lg border border-white/20 text-xs text-neutral-300 hover:text-white cursor-pointer"
            >
              Déconnexion
            </button>
          </div>
        </div>
      </div>
    );
  }

  const queuedCount = offlineQueue.filter((i) => i.status === 'queued').length;
  const conflictItems = offlineQueue.filter((i) => i.status === 'conflict' || i.status === 'failed');

  // =========================================================================
  // 4. DEDICATED MOBILE-FIRST AGENT DASHBOARD & QR SCANNER
  // =========================================================================
  return (
    <div className="min-h-[100dvh] bg-black text-white flex flex-col">
      {/* Top Status Bar */}
      <header className="sticky top-0 z-30 border-b border-white/15 bg-black/95 backdrop-blur px-4 py-3 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-neutral-400">
            LUMARÉEL ACCESS
          </p>
          <p className="text-xs font-semibold text-white truncate">
            {agentData?.agent.name} · {currentGate?.name || 'Choisir une porte'}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span
            className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[10px] font-bold uppercase border ${
              isOnline
                ? 'border-emerald-500/40 text-emerald-400'
                : 'border-amber-500/40 text-amber-300'
            }`}
          >
            {isOnline ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
            {isOnline ? 'En ligne' : 'Hors ligne'}
          </span>
          <button
            type="button"
            onClick={handleSignOut}
            className="p-2 rounded border border-white/15 text-neutral-400 hover:text-white cursor-pointer"
            title="Déconnexion"
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      {/* Offline Queue / Conflict Banner */}
      {(queuedCount > 0 || conflictItems.length > 0) && (
        <div className="border-b border-amber-500/35 bg-amber-500/10 px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
          <div className="min-w-0">
            {queuedCount > 0 && (
              <p className="text-amber-200 font-semibold">
                {queuedCount} scan(s) hors ligne en attente de synchronisation
              </p>
            )}
            {conflictItems.length > 0 && (
              <p className="text-rose-300 font-semibold">
                {conflictItems.length} conflit(s) détecté(s) lors de la synchronisation
              </p>
            )}
          </div>
          {isOnline && queuedCount > 0 && (
            <button
              type="button"
              disabled={syncingOffline}
              onClick={() => syncOfflineQueue()}
              className="rounded bg-white px-2.5 py-1 text-[11px] font-bold text-black shrink-0 cursor-pointer"
            >
              {syncingOffline ? 'Sync…' : 'Synchroniser'}
            </button>
          )}
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 px-4 py-5 pb-24 max-w-lg w-full mx-auto space-y-5">
        {/* VIEW A: EVENT & AUTHORIZED GATE SELECTION */}
        {view === 'select' && (
          <div className="space-y-5">
            <div className="grid grid-cols-3 gap-2.5 text-center">
              <div className="rounded-lg border border-white/15 bg-[#0c0c0c] p-3">
                <p className="text-[10px] uppercase text-neutral-400">Validés</p>
                <p className="text-xl font-bold text-emerald-400 tabular-nums mt-0.5">
                  {agentData?.personalStats.accepted ?? 0}
                </p>
              </div>
              <div className="rounded-lg border border-white/15 bg-[#0c0c0c] p-3">
                <p className="text-[10px] uppercase text-neutral-400">Doublons</p>
                <p className="text-xl font-bold text-amber-300 tabular-nums mt-0.5">
                  {agentData?.personalStats.alreadyUsed ?? 0}
                </p>
              </div>
              <div className="rounded-lg border border-white/15 bg-[#0c0c0c] p-3">
                <p className="text-[10px] uppercase text-neutral-400">Refusés</p>
                <p className="text-xl font-bold text-rose-400 tabular-nums mt-0.5">
                  {agentData?.personalStats.refused ?? 0}
                </p>
              </div>
            </div>

            <div className="space-y-3">
              <p className="text-[11px] uppercase tracking-wider text-neutral-400 font-semibold">
                Vos missions assignées
              </p>
              {(agentData?.assignments || []).map((a) => (
                <div
                  key={a.id}
                  className={`rounded-xl border p-4 space-y-3 ${
                    selectedEventId === a.eventId ? 'border-white bg-[#111]' : 'border-white/15 bg-[#0a0a0a]'
                  }`}
                >
                  <div>
                    <p className="text-sm font-bold text-white">{a.eventTitle}</p>
                    <p className="text-xs text-neutral-400 mt-0.5">
                      {a.eventDate} · {a.eventVenue}
                    </p>
                  </div>
                  <div className="space-y-2">
                    <p className="text-[10px] uppercase tracking-wider text-neutral-400">
                      Sélectionnez votre porte autorisée :
                    </p>
                    <div className="grid grid-cols-1 gap-2">
                      {a.gates.map((g) => (
                        <button
                          key={g.id}
                          type="button"
                          onClick={() => {
                            setSelectedEventId(a.eventId);
                            setSelectedGateId(g.id);
                            setView('scanner');
                          }}
                          className="w-full rounded-lg border border-white/15 bg-black px-3.5 py-3 text-left flex items-center justify-between hover:border-white transition cursor-pointer"
                        >
                          <div>
                            <p className="text-xs font-bold text-white">{g.name}</p>
                            <p className="text-[11px] text-neutral-400">
                              {g.allowedCategories.length > 0
                                ? g.allowedCategories.join(', ')
                                : 'Toutes catégories'}
                            </p>
                          </div>
                          <span className="text-xs font-bold text-white">Scanner &rarr;</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* VIEW B: MOBILE QR SCANNER */}
        {view === 'scanner' && currentGate && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setView('select')}
                className="text-xs text-neutral-400 hover:text-white cursor-pointer"
              >
                &larr; Changer de porte
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleToggleTorch}
                  className={`p-2 rounded border ${torchOn ? 'bg-white text-black border-white' : 'border-white/15 text-neutral-300'} cursor-pointer`}
                  title="Flash"
                >
                  <Flashlight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setSoundEnabled((s) => !s)}
                  className="p-2 rounded border border-white/15 text-neutral-300 cursor-pointer"
                  title="Son"
                >
                  {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => setManualOpen((m) => !m)}
                  className={`p-2 rounded border ${manualOpen ? 'bg-white text-black border-white' : 'border-white/15 text-neutral-300'} cursor-pointer`}
                  title="Saisie manuelle"
                >
                  <Keyboard className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="rounded-xl overflow-hidden border border-white/20 bg-[#080808] relative">
              <div id={scannerElId} className="w-full min-h-[290px]" />
            </div>

            {manualOpen && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleVerifyCode(manualCode, 'manual');
                  setManualCode('');
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={manualCode}
                  onChange={(e) => setManualCode(e.target.value)}
                  placeholder="Numéro de série ou code QR..."
                  className="flex-1 rounded-lg border border-white/20 bg-[#111] px-3 py-2.5 text-xs font-mono text-white"
                />
                <button
                  type="submit"
                  disabled={scanBusy || !manualCode.trim()}
                  className="rounded-lg bg-white px-4 py-2.5 text-xs font-bold text-black uppercase cursor-pointer"
                >
                  Valider
                </button>
              </form>
            )}
          </div>
        )}

        {/* VIEW C: READ-ONLY PERSONAL SCAN HISTORY */}
        {view === 'history' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-bold uppercase tracking-wider text-white">
                Mon historique de scans (lecture seule)
              </h2>
              <button
                type="button"
                onClick={() => loadAgentWorkspace()}
                className="text-xs text-neutral-400 hover:text-white inline-flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="h-3 w-3" /> Actualiser
              </button>
            </div>

            {conflictItems.length > 0 && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 space-y-2">
                <p className="text-xs font-bold text-rose-300 uppercase">Conflits hors ligne à signaler</p>
                {conflictItems.map((c) => (
                  <div key={c.idempotencyKey} className="text-xs border-t border-rose-500/20 pt-2">
                    <p className="font-mono text-white">{c.ticketCode}</p>
                    <p className="text-rose-200">{c.syncMessage}</p>
                  </div>
                ))}
              </div>
            )}

            <div className="rounded-xl border border-white/15 bg-[#0a0a0a] divide-y divide-white/10">
              {(agentData?.recentScans || []).length === 0 ? (
                <p className="py-10 text-center text-xs text-neutral-500">Aucun scan enregistré.</p>
              ) : (
                (agentData?.recentScans || []).map((s) => (
                  <div key={s.id} className="p-3.5 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-mono text-white truncate">
                        {s.ticket_serial || 'Code'} · {s.gate_name || 'Porte'}
                      </p>
                      <p className="text-[11px] text-neutral-400 truncate">
                        {s.ticket_category || s.reason} · {new Date(s.created_at).toLocaleTimeString('fr-FR')}
                      </p>
                    </div>
                    <span
                      className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded border shrink-0 ${
                        s.result === 'accepted'
                          ? 'border-emerald-500/40 text-emerald-400'
                          : s.result === 'already_used' || s.result === 'offline_conflict'
                            ? 'border-amber-500/40 text-amber-300'
                            : 'border-rose-500/40 text-rose-400'
                      }`}
                    >
                      {s.result}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Mobile Navigation */}
      <nav className="fixed bottom-0 inset-x-0 z-30 border-t border-white/15 bg-black px-4 py-2.5 flex items-center justify-around">
        <button
          type="button"
          onClick={() => setView('select')}
          className={`flex flex-col items-center gap-1 text-[10px] font-semibold cursor-pointer ${
            view === 'select' ? 'text-white' : 'text-neutral-500'
          }`}
        >
          <DoorOpen className="h-4 w-4" />
          Portes
        </button>
        <button
          type="button"
          onClick={() => {
            if (currentGate) setView('scanner');
            else setView('select');
          }}
          className={`flex flex-col items-center gap-1 text-[10px] font-semibold cursor-pointer ${
            view === 'scanner' ? 'text-white' : 'text-neutral-500'
          }`}
        >
          <Camera className="h-4 w-4" />
          Scanner
        </button>
        <button
          type="button"
          onClick={() => setView('history')}
          className={`flex flex-col items-center gap-1 text-[10px] font-semibold cursor-pointer ${
            view === 'history' ? 'text-white' : 'text-neutral-500'
          }`}
        >
          <History className="h-4 w-4" />
          Historique
        </button>
      </nav>

      {/* FULL-SCREEN 4-STATE SCAN FEEDBACK OVERLAY */}
      {feedback && (
        <div
          className={`fixed inset-0 z-50 flex flex-col items-center justify-center px-6 text-center ${
            feedback.kind === 'accepted'
              ? 'bg-emerald-950 text-white'
              : feedback.kind === 'already_used'
                ? 'bg-amber-950 text-white'
                : feedback.kind === 'offline_queued'
                  ? 'bg-neutral-900 text-white'
                  : 'bg-rose-950 text-white'
          }`}
        >
          <div className="w-full max-w-sm space-y-5">
            {feedback.kind === 'accepted' && <CheckCircle2 className="h-16 w-16 text-emerald-400 mx-auto" />}
            {feedback.kind === 'already_used' && <AlertTriangle className="h-16 w-16 text-amber-300 mx-auto" />}
            {feedback.kind === 'refused' && <XCircle className="h-16 w-16 text-rose-400 mx-auto" />}
            {feedback.kind === 'offline_queued' && <WifiOff className="h-16 w-16 text-white mx-auto" />}

            <h2 className="text-3xl font-extrabold tracking-tight uppercase">{feedback.title}</h2>

            {feedback.kind === 'accepted' && (
              <div className="rounded-xl border border-white/20 bg-black/40 p-4 space-y-1.5 text-sm">
                <p className="font-bold text-white text-base">{feedback.holderName || 'Titulaire confirmé'}</p>
                <p className="text-emerald-300 font-semibold">{feedback.categoryName || 'Billet valide'}</p>
                {feedback.serialNumber && <p className="font-mono text-xs text-white/70">{feedback.serialNumber}</p>}
                {feedback.gate && <p className="text-xs text-white/70">Porte : {feedback.gate}</p>}
              </div>
            )}

            {feedback.kind === 'already_used' && (
              <div className="rounded-xl border border-white/20 bg-black/40 p-4 space-y-1.5 text-xs">
                <p className="text-amber-200 font-semibold text-sm">{feedback.detail}</p>
                {feedback.scannedAt && (
                  <p className="text-white/80">
                    Déjà validé le {new Date(feedback.scannedAt).toLocaleString('fr-FR')}
                  </p>
                )}
                {feedback.scannedBy && <p className="text-white/80">Par : {feedback.scannedBy}</p>}
              </div>
            )}

            {feedback.kind === 'refused' && (
              <p className="text-sm text-rose-100 leading-relaxed">{feedback.detail}</p>
            )}

            {feedback.kind === 'offline_queued' && (
              <div className="rounded-xl border border-white/20 bg-black/40 p-4 space-y-1.5 text-xs">
                <p className="text-white font-semibold">{feedback.detail}</p>
                <p className="font-mono text-neutral-400">{feedback.code}</p>
              </div>
            )}

            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="w-full py-4 rounded-xl bg-white text-black text-sm font-extrabold uppercase tracking-wider cursor-pointer"
            >
              Scanner suivant
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

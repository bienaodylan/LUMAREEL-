import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  DoorOpen,
  Download,
  Eye,
  EyeOff,
  Flashlight,
  History,
  KeyRound,
  Keyboard,
  LogOut,
  Mail,
  RefreshCw,
  Shield,
  Smartphone,
  User,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  XCircle,
} from 'lucide-react';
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
  signDeviceChallenge,
  updateOfflineScanRecord,
} from '../lib/accessOfflineStore';

/**
 * LUMARÉEL ACCESS — Application Agent Strictement Isolée
 *
 * ZERO couplage avec le compte client LUMARÉEL (aucun import de supabaseClient).
 * Authentification 100 % indépendante via cookie HttpOnly `lumareel_access_session`
 * + jeton de session en mémoire React uniquement (jamais stocké en localStorage).
 */

const SUPPORT_EMAIL = 'contact@lumareel.co';

interface AccessAccountProfile {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  fullName: string;
  phone: string;
  avatarUrl: string;
  status: 'pending_verification' | 'active' | 'suspended' | 'disabled';
  statusReason?: string | null;
  emailVerified: boolean;
  emailVerifiedAt?: string | null;
  pendingEmail?: string | null;
  activatedAt?: string | null;
  allowMultiDevice: boolean;
  lastLoginAt?: string | null;
  createdAt: string;
}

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
  assignedAt?: string;
  endedAt?: string | null;
}

interface AgentMePayload {
  account: AccessAccountProfile;
  agent: {
    userId: string;
    email: string;
    name: string;
    firstName: string;
    lastName: string;
    phone: string;
    status: string;
    hasActiveAccess: boolean;
  };
  activeDevice: {
    id: string;
    deviceId: string;
    deviceLabel?: string | null;
    platform?: string | null;
    verifiedSignature?: boolean;
    boundAt: string;
    lastSeenAt?: string;
  } | null;
  activeSessionsCount?: number;
  assignments: AgentAssignment[];
  missionHistory: AgentAssignment[];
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

type RouteFlow =
  | { kind: 'invite'; token: string }
  | { kind: 'verify_email'; token: string }
  | { kind: 'reset_password'; token: string }
  | { kind: 'app' };

function detectInitialRouteFlow(): RouteFlow {
  if (typeof window === 'undefined') return { kind: 'app' };
  const path = window.location.pathname.replace(/\/+$/, '').toLowerCase();
  const params = new URLSearchParams(window.location.search);
  const token = (params.get('token') || params.get('access_invite') || '').trim();

  if (path.includes('/access/verify-email') && token) {
    return { kind: 'verify_email', token };
  }
  if (path.includes('/access/reset-password') && token) {
    return { kind: 'reset_password', token };
  }
  if ((path.includes('/access/invite') || params.get('access_invite') || (path === '/access' && token)) && token) {
    return { kind: 'invite', token };
  }
  return { kind: 'app' };
}

function getPasswordStrengthInfo(password: string): { score: number; label: string } {
  if (!password) return { score: 0, label: '' };
  let score = 0;
  if (password.length >= 8) score += 1;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score += 1;
  if (/\d/.test(password)) score += 1;
  if (/[^A-Za-z0-9]/.test(password) || password.length >= 12) score += 1;
  const labels = ['', 'Faible', 'Correct', 'Solide', 'Très solide'];
  return { score, label: labels[score] || 'Faible' };
}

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
  const [routeFlow, setRouteFlow] = useState<RouteFlow>(() => detectInitialRouteFlow());

  // Isolated ACCESS session token (kept strictly in React memory + HttpOnly cookie — NEVER localStorage)
  const accessTokenRef = useRef<string>('');

  const accessFetch = useCallback(async (url: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers || {});
    headers.set('X-Requested-With', 'XMLHttpRequest');
    if (accessTokenRef.current) {
      headers.set('X-Access-Token', accessTokenRef.current);
    }
    return fetch(url, {
      ...init,
      credentials: 'include',
      headers,
    });
  }, []);

  // ---------------------------------------------------------------------------
  // 1. INVITATION ONBOARDING STATE
  // ---------------------------------------------------------------------------
  const [inviteLoading, setInviteLoading] = useState(false);
  const [inviteInfo, setInviteInfo] = useState<any>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviteFirstName, setInviteFirstName] = useState('');
  const [inviteLastName, setInviteLastName] = useState('');
  const [invitePhone, setInvitePhone] = useState('');
  const [invitePassword, setInvitePassword] = useState('');
  const [invitePasswordConfirm, setInvitePasswordConfirm] = useState('');
  const [showInvitePwd, setShowInvitePwd] = useState(false);
  const [inviteAcceptTerms, setInviteAcceptTerms] = useState(false);
  const [inviteSubmitting, setInviteSubmitting] = useState(false);
  const [awaitingEmailVerification, setAwaitingEmailVerification] = useState<{
    email: string;
    emailSent: boolean;
  } | null>(null);
  const [resendBusy, setResendBusy] = useState(false);
  const [resendFeedback, setResendFeedback] = useState<string | null>(null);

  // ---------------------------------------------------------------------------
  // 2. EMAIL VERIFICATION & ACTIVATION STATE
  // ---------------------------------------------------------------------------
  const [verifyState, setVerifyState] = useState<
    | { status: 'loading' }
    | { status: 'activated'; email: string; type: 'email_verify' | 'email_change' }
    | { status: 'error'; code?: string; message: string; email?: string }
  >({ status: 'loading' });

  // ---------------------------------------------------------------------------
  // 3. RESET PASSWORD STATE
  // ---------------------------------------------------------------------------
  const [resetPassword, setResetPassword] = useState('');
  const [resetPasswordConfirm, setResetPasswordConfirm] = useState('');
  const [showResetPwd, setShowResetPwd] = useState(false);
  const [resetSubmitting, setResetSubmitting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetDone, setResetDone] = useState(false);

  // ---------------------------------------------------------------------------
  // 4. DEDICATED ACCESS LOGIN & FORGOT PASSWORD STATE
  // ---------------------------------------------------------------------------
  const [authReady, setAuthReady] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPwd, setShowLoginPwd] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginErrorCode, setLoginErrorCode] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);

  const [forgotMode, setForgotMode] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotBusy, setForgotBusy] = useState(false);
  const [forgotFeedback, setForgotFeedback] = useState<string | null>(null);

  // ---------------------------------------------------------------------------
  // 5. AGENT WORKSPACE, SCANNER & PROFILE STATE
  // ---------------------------------------------------------------------------
  const [agentData, setAgentData] = useState<AgentMePayload | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [deviceId, setDeviceId] = useState<string>('');
  const [deviceError, setDeviceError] = useState<string | null>(null);

  const [view, setView] = useState<'select' | 'scanner' | 'history' | 'profile'>('select');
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

  // Profile editing state
  const [profileFirstName, setProfileFirstName] = useState('');
  const [profileLastName, setProfileLastName] = useState('');
  const [profilePhone, setProfilePhone] = useState('');
  const [profileNewEmail, setProfileNewEmail] = useState('');
  const [profileCurrentPwd, setProfileCurrentPwd] = useState('');
  const [profileNewPwd, setProfileNewPwd] = useState('');
  const [profileNewPwdConfirm, setProfileNewPwdConfirm] = useState('');
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileNotice, setProfileNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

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

  const navigateToLogin = useCallback((prefillEmail?: string) => {
    if (prefillEmail) setLoginEmail(prefillEmail);
    window.history.replaceState({}, '', '/access');
    setRouteFlow({ kind: 'app' });
    setAwaitingEmailVerification(null);
    setForgotMode(false);
  }, []);

  const refreshOfflineQueue = useCallback(async () => {
    const items = await listOfflineScans();
    setOfflineQueue(items);
  }, []);

  // Sync profile form fields whenever agentData changes
  useEffect(() => {
    if (agentData?.account) {
      setProfileFirstName(agentData.account.firstName || '');
      setProfileLastName(agentData.account.lastName || '');
      setProfilePhone(agentData.account.phone || '');
    }
  }, [agentData?.account?.id, agentData?.account?.firstName, agentData?.account?.lastName, agentData?.account?.phone]);

  // ---------------------------------------------------------------------------
  // ROUTE EFFECT A: Verify Invitation Token (/access/invite?token=...)
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (routeFlow.kind !== 'invite') return;
    let active = true;
    (async () => {
      setInviteLoading(true);
      setInviteError(null);
      try {
        const res = await fetch(`/api/access/invitations/verify?token=${encodeURIComponent(routeFlow.token)}`, {
          credentials: 'include',
        });
        const data = await res.json().catch(() => null);
        if (!active) return;
        if (!res.ok || !data?.success) {
          setInviteError(data?.error || 'Ce lien d’invitation est invalide, expiré ou déjà utilisé.');
        } else {
          setInviteInfo(data.invitation);
          setInviteFirstName(data.invitation.firstName || '');
          setInviteLastName(data.invitation.lastName || '');
          setInvitePhone(data.invitation.agentPhone || '');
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
  }, [routeFlow]);

  // ---------------------------------------------------------------------------
  // ROUTE EFFECT B: Verify Email & Activate Account (/access/verify-email?token=...)
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (routeFlow.kind !== 'verify_email') return;
    let active = true;
    (async () => {
      setVerifyState({ status: 'loading' });
      try {
        const res = await fetch('/api/access/auth/verify-email', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
          body: JSON.stringify({ token: routeFlow.token }),
        });
        const data = await res.json().catch(() => null);
        if (!active) return;
        if (!res.ok || !data?.success) {
          setVerifyState({
            status: 'error',
            code: data?.code,
            message: data?.error || 'Lien de confirmation invalide ou expiré.',
            email: data?.email,
          });
        } else {
          setVerifyState({
            status: 'activated',
            email: data.account?.email || '',
            type: data.type === 'email_change' ? 'email_change' : 'email_verify',
          });
        }
      } catch {
        if (active) {
          setVerifyState({
            status: 'error',
            message: 'Impossible de confirmer votre email pour le moment. Réessayez.',
          });
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [routeFlow]);

  // ---------------------------------------------------------------------------
  // LOAD ISOLATED AGENT SESSION & BIND DEVICE VIA ECDSA P-256 CHALLENGE
  // ---------------------------------------------------------------------------
  const loadAgentWorkspace = useCallback(
    async (silent = false) => {
      if (!silent) setLoadingProfile(true);
      setDeviceError(null);
      try {
        const identity = await getOrCreateDeviceIdentity();
        setDeviceId(identity.deviceId);
        await refreshOfflineQueue();

        const meRes = await accessFetch('/api/access/me');
        const meData = await meRes.json().catch(() => null);

        if (meRes.status === 401) {
          accessTokenRef.current = '';
          setAuthenticated(false);
          setAgentData(null);
          return false;
        }
        if (meRes.status === 403 && (meData?.code === 'ACCOUNT_SUSPENDED' || meData?.code === 'ACCOUNT_DISABLED')) {
          accessTokenRef.current = '';
          setAuthenticated(false);
          setAgentData(null);
          setLoginError(meData.error);
          setLoginErrorCode(meData.code);
          return false;
        }
        if (!meRes.ok || !meData?.success) {
          throw new Error(meData?.error || 'Impossible de charger votre espace LUMARÉEL ACCESS.');
        }

        setAuthenticated(true);
        setAgentData(meData);
        await saveCachedAgentPayload(meData.account.id, meData);

        if (meData.assignments?.length > 0) {
          const first = meData.assignments[0];
          setSelectedEventId((prev) => prev || first.eventId);
          setSelectedGateId((prev) => prev || first.primaryGateId || first.gates?.[0]?.id || '');
        }

        // Cryptographic ECDSA P-256 Challenge-Response Device Binding
        const chRes = await accessFetch('/api/access/devices/challenge', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ deviceId: identity.deviceId }),
        });
        const chData = await chRes.json().catch(() => null);
        if (chRes.ok && chData?.challenge) {
          const signed = await signDeviceChallenge(chData.challenge);
          const bindRes = await accessFetch('/api/access/devices/bind', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              deviceId: signed.deviceId,
              deviceLabel: detectDeviceLabel(),
              platform: navigator.platform || 'web',
              publicKeyJwk: signed.publicKeyJwk,
              challenge: chData.challenge,
              signatureBase64: signed.signatureBase64,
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
        return true;
      } catch (err: any) {
        if (!navigator.onLine && agentData?.account?.id) {
          const cached = await loadCachedAgentPayload<AgentMePayload>(agentData.account.id);
          if (cached?.payload) {
            setAgentData(cached.payload);
            return true;
          }
        }
        if (!silent) {
          setDeviceError(err?.message || 'Erreur de connexion LUMARÉEL ACCESS.');
        }
        return false;
      } finally {
        if (!silent) setLoadingProfile(false);
      }
    },
    [accessFetch, refreshOfflineQueue, agentData?.account?.id]
  );

  // Initial check for existing isolated ACCESS session cookie (NEVER Supabase customer session!)
  useEffect(() => {
    if (routeFlow.kind !== 'app') {
      setAuthReady(true);
      return;
    }
    let mounted = true;
    (async () => {
      await loadAgentWorkspace(true);
      if (mounted) setAuthReady(true);
    })();
    return () => {
      mounted = false;
    };
  }, [routeFlow.kind]);

  // Auto-sync offline queue when back online
  const syncOfflineQueue = useCallback(async () => {
    if (!navigator.onLine || !deviceId || syncingOffline || !authenticated) return;
    const queued = (await listOfflineScans()).filter((item) => item.status === 'queued');
    if (queued.length === 0) return;

    try {
      setSyncingOffline(true);
      const res = await accessFetch('/api/access/sync-offline', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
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
        await loadAgentWorkspace(true);
      }
    } finally {
      setSyncingOffline(false);
    }
  }, [deviceId, syncingOffline, authenticated, accessFetch, refreshOfflineQueue, loadAgentWorkspace]);

  useEffect(() => {
    if (isOnline && deviceId && authenticated && offlineQueue.some((i) => i.status === 'queued')) {
      void syncOfflineQueue();
    }
  }, [isOnline, deviceId, authenticated, offlineQueue.length]);

  const currentAssignment = agentData?.assignments.find((a) => a.eventId === selectedEventId) || null;
  const currentGate = currentAssignment?.gates.find((g) => g.id === selectedGateId) || null;

  // Execute ticket verification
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
          detail: 'Enregistré localement. Sera vérifié dès le retour du réseau.',
          code: ticketCode.slice(0, 24),
        });
        return;
      }

      try {
        setScanBusy(true);
        const res = await accessFetch('/api/access/scan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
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
        void loadAgentWorkspace(true);
      } catch {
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
    [scanBusy, currentAssignment, currentGate, deviceId, soundEnabled, accessFetch, refreshOfflineQueue, loadAgentWorkspace]
  );

  // Camera scanner lifecycle
  useEffect(() => {
    if (view !== 'scanner' || !currentGate || deviceError || !authenticated) return;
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
        () => {}
      )
      .catch(() => {
        // Camera unavailable -> manual mode stays available
      });

    return () => {
      active = false;
      scanner
        .stop()
        .catch(() => undefined)
        .finally(() => {
          try {
            scanner.clear();
          } catch {}
        });
      qrScannerRef.current = null;
    };
  }, [view, currentGate?.id, deviceError, authenticated]);

  const handleToggleTorch = async () => {
    try {
      const next = !torchOn;
      await (qrScannerRef.current as any)?.applyVideoConstraints({
        advanced: [{ torch: next }],
      });
      setTorchOn(next);
    } catch {
      // Torch unsupported
    }
  };

  // ---------------------------------------------------------------------------
  // FORM HANDLERS
  // ---------------------------------------------------------------------------
  const handleAcceptInvitation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (routeFlow.kind !== 'invite' || inviteSubmitting) return;
    if (invitePassword !== invitePasswordConfirm) {
      setInviteError('Les deux mots de passe ne correspondent pas.');
      return;
    }
    if (!inviteAcceptTerms) {
      setInviteError('Veuillez accepter les conditions d’utilisation et la politique de confidentialité.');
      return;
    }
    setInviteSubmitting(true);
    setInviteError(null);
    try {
      const res = await fetch('/api/access/invitations/accept', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({
          token: routeFlow.token,
          firstName: inviteFirstName.trim(),
          lastName: inviteLastName.trim(),
          phone: invitePhone.trim(),
          password: invitePassword,
          passwordConfirm: invitePasswordConfirm,
          acceptTerms: inviteAcceptTerms,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setInviteError(data?.error || 'Création du compte impossible.');
        return;
      }
      setAwaitingEmailVerification({
        email: data.account?.email || inviteInfo?.agentEmail || '',
        emailSent: Boolean(data.emailSent),
      });
      setInvitePassword('');
      setInvitePasswordConfirm('');
    } catch {
      setInviteError('Erreur réseau lors de la création de votre compte.');
    } finally {
      setInviteSubmitting(false);
    }
  };

  const handleResendVerification = async (targetEmail: string) => {
    if (!targetEmail || resendBusy) return;
    setResendBusy(true);
    setResendFeedback(null);
    try {
      const res = await fetch('/api/access/auth/resend-verification', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({ email: targetEmail.trim().toLowerCase() }),
      });
      const data = await res.json().catch(() => null);
      setResendFeedback(data?.message || data?.error || 'Demande enregistrée.');
    } catch {
      setResendFeedback('Impossible d’envoyer la demande pour le moment.');
    } finally {
      setResendBusy(false);
    }
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loggingIn) return;
    setLoggingIn(true);
    setLoginError(null);
    setLoginErrorCode(null);
    try {
      const identity = await getOrCreateDeviceIdentity().catch(() => null);
      const res = await fetch('/api/access/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({
          email: loginEmail.trim().toLowerCase(),
          password: loginPassword,
          deviceId: identity?.deviceId,
          deviceLabel: detectDeviceLabel(),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setLoginError(data?.error || 'Identifiants LUMARÉEL ACCESS incorrects.');
        setLoginErrorCode(data?.code || null);
        return;
      }
      if (data.accessToken) {
        accessTokenRef.current = data.accessToken;
      }
      setLoginPassword('');
      await loadAgentWorkspace(false);
    } catch {
      setLoginError('Réseau indisponible. Vérifiez votre connexion.');
    } finally {
      setLoggingIn(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (forgotBusy) return;
    setForgotBusy(true);
    setForgotFeedback(null);
    try {
      const res = await fetch('/api/access/auth/forgot-password', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({ email: forgotEmail.trim().toLowerCase() }),
      });
      const data = await res.json().catch(() => null);
      setForgotFeedback(
        data?.message ||
          'Si un compte agent LUMARÉEL ACCESS correspond à cette adresse, un lien de réinitialisation a été envoyé.'
      );
    } catch {
      setForgotFeedback('Impossible d’envoyer la demande pour le moment.');
    } finally {
      setForgotBusy(false);
    }
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (routeFlow.kind !== 'reset_password' || resetSubmitting) return;
    if (resetPassword !== resetPasswordConfirm) {
      setResetError('La confirmation du mot de passe ne correspond pas.');
      return;
    }
    setResetSubmitting(true);
    setResetError(null);
    try {
      const res = await fetch('/api/access/auth/reset-password', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({
          token: routeFlow.token,
          password: resetPassword,
          passwordConfirm: resetPasswordConfirm,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setResetError(data?.error || 'Impossible de réinitialiser le mot de passe.');
        return;
      }
      setResetDone(true);
      setResetPassword('');
      setResetPasswordConfirm('');
    } catch {
      setResetError('Erreur réseau lors de la réinitialisation.');
    } finally {
      setResetSubmitting(false);
    }
  };

  const handleProfileSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (profileSaving) return;
    setProfileNotice(null);
    if (profileNewPwd && profileNewPwd !== profileNewPwdConfirm) {
      setProfileNotice({ kind: 'err', text: 'La confirmation du nouveau mot de passe ne correspond pas.' });
      return;
    }
    setProfileSaving(true);
    try {
      const payload: Record<string, any> = {
        firstName: profileFirstName.trim(),
        lastName: profileLastName.trim(),
        phone: profilePhone.trim(),
      };
      if (profileNewEmail.trim()) payload.newEmail = profileNewEmail.trim().toLowerCase();
      if (profileNewPwd) {
        payload.currentPassword = profileCurrentPwd;
        payload.newPassword = profileNewPwd;
        payload.newPasswordConfirm = profileNewPwdConfirm;
      }
      const res = await accessFetch('/api/access/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setProfileNotice({ kind: 'err', text: data?.error || 'Mise à jour du profil impossible.' });
        return;
      }
      setProfileNewEmail('');
      setProfileCurrentPwd('');
      setProfileNewPwd('');
      setProfileNewPwdConfirm('');
      setProfileNotice({ kind: 'ok', text: data.message || 'Profil ACCESS mis à jour.' });
      await loadAgentWorkspace(true);
    } catch {
      setProfileNotice({ kind: 'err', text: 'Erreur réseau lors de la sauvegarde.' });
    } finally {
      setProfileSaving(false);
    }
  };

  const handleSignOut = async () => {
    try {
      await accessFetch('/api/access/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    accessTokenRef.current = '';
    setAuthenticated(false);
    setAgentData(null);
    setDeviceError(null);
    setView('select');
  };

  // ===========================================================================
  // VIEW 1: DEDICATED INVITATION REGISTRATION PAGE (/access/invite?token=...)
  // ===========================================================================
  if (routeFlow.kind === 'invite') {
    const pwdInfo = getPasswordStrengthInfo(invitePassword);

    if (awaitingEmailVerification) {
      return (
        <div className="min-h-[100dvh] bg-black text-white flex flex-col items-center justify-center px-5 py-10">
          <div className="w-full max-w-md space-y-6 rounded-xl border border-white/15 bg-[#0a0a0a] p-7 text-center">
            <div className="w-11 h-11 rounded-lg border border-white/20 bg-black flex items-center justify-center mx-auto">
              <Mail className="h-5 w-5 text-white" />
            </div>
            <div className="space-y-2">
              <p className="text-[10px] font-semibold uppercase tracking-[0.24em] text-neutral-400">
                LUMARÉEL ACCESS · Étape 2 / 2
              </p>
              <h1 className="text-xl font-bold tracking-tight text-white">Confirmez votre adresse email</h1>
              <p className="text-xs text-neutral-300 leading-relaxed">
                Votre compte agent LUMARÉEL ACCESS a bien été créé. Nous avons envoyé un lien de confirmation personnel
                à <strong className="text-white">{awaitingEmailVerification.email}</strong>.
              </p>
              <p className="text-[11px] text-neutral-400 leading-relaxed">
                Ouvrez cet email et cliquez sur <strong>« CONFIRMER MON ADRESSE EMAIL »</strong> pour activer votre
                compte. La connexion reste verrouillée tant que votre adresse n’est pas vérifiée.
              </p>
            </div>

            {resendFeedback && (
              <div className="rounded-lg border border-white/15 bg-black p-3 text-xs text-neutral-200">
                {resendFeedback}
              </div>
            )}

            <div className="space-y-2.5 pt-1">
              <button
                type="button"
                disabled={resendBusy}
                onClick={() => handleResendVerification(awaitingEmailVerification.email)}
                className="w-full py-3 rounded-lg border border-white/20 text-xs font-semibold uppercase tracking-wider text-white hover:bg-white hover:text-black transition cursor-pointer disabled:opacity-50"
              >
                {resendBusy ? 'Envoi…' : 'Renvoyer l’email de confirmation'}
              </button>
              <button
                type="button"
                onClick={() => navigateToLogin(awaitingEmailVerification.email)}
                className="w-full py-3 rounded-lg bg-white text-black text-xs font-bold uppercase tracking-wider hover:bg-neutral-200 transition cursor-pointer"
              >
                Aller à la connexion ACCESS
              </button>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="min-h-[100dvh] bg-black text-white flex flex-col items-center justify-center px-5 py-10">
        <div className="w-full max-w-md space-y-6">
          <div className="text-center space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.26em] text-neutral-400">
              LUMARÉEL ACCESS
            </p>
            <h1 className="text-2xl font-bold tracking-tight">Créez votre compte agent</h1>
            <p className="text-xs text-neutral-400 leading-relaxed">
              Ce compte professionnel est strictement indépendant de votre éventuel compte client LUMARÉEL.
            </p>
          </div>

          {inviteLoading ? (
            <div className="rounded-xl border border-white/15 bg-[#0a0a0a] p-8 text-center text-xs text-neutral-400">
              Vérification sécurisée de votre invitation…
            </div>
          ) : inviteError && !inviteInfo ? (
            <div className="rounded-xl border border-white/15 bg-[#0a0a0a] p-6 space-y-4 text-center">
              <XCircle className="h-8 w-8 text-neutral-400 mx-auto" />
              <p className="text-sm text-white font-semibold">Invitation indisponible</p>
              <p className="text-xs text-neutral-300 leading-relaxed">{inviteError}</p>
              <p className="text-[11px] text-neutral-500">
                Besoin d’un nouveau lien ? Contactez{' '}
                <a href={`mailto:${SUPPORT_EMAIL}`} className="text-white underline">
                  {SUPPORT_EMAIL}
                </a>
                .
              </p>
              <button
                type="button"
                onClick={() => navigateToLogin()}
                className="w-full py-3 rounded-lg bg-white text-black text-xs font-bold uppercase tracking-wider cursor-pointer"
              >
                Aller à la connexion LUMARÉEL ACCESS
              </button>
            </div>
          ) : inviteInfo ? (
            <form
              onSubmit={handleAcceptInvitation}
              className="rounded-xl border border-white/15 bg-[#0a0a0a] p-6 space-y-4"
            >
              {(inviteInfo.eventTitle || inviteInfo.customMessage) && (
                <div className="border-b border-white/10 pb-4 space-y-1.5 text-xs">
                  {inviteInfo.eventTitle && (
                    <>
                      <p className="text-[10px] uppercase tracking-wider text-neutral-400">Mission pré-associée</p>
                      <p className="text-sm font-bold text-white">{inviteInfo.eventTitle}</p>
                      <p className="text-neutral-400">
                        {[inviteInfo.eventDate, inviteInfo.eventVenue].filter(Boolean).join(' · ')}
                      </p>
                      {inviteInfo.primaryGateName && (
                        <p className="text-white">Porte principale : {inviteInfo.primaryGateName}</p>
                      )}
                    </>
                  )}
                  {inviteInfo.customMessage && (
                    <div className="mt-2 border-l-2 border-white/40 pl-3 text-[11px] text-neutral-300">
                      {inviteInfo.customMessage}
                    </div>
                  )}
                </div>
              )}

              {inviteError && (
                <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
                  {inviteError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-neutral-400 mb-1">Prénom *</label>
                  <input
                    type="text"
                    required
                    value={inviteFirstName}
                    onChange={(e) => setInviteFirstName(e.target.value)}
                    className="w-full rounded-lg border border-white/15 bg-[#121212] px-3 py-2.5 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-neutral-400 mb-1">Nom *</label>
                  <input
                    type="text"
                    required
                    value={inviteLastName}
                    onChange={(e) => setInviteLastName(e.target.value)}
                    className="w-full rounded-lg border border-white/15 bg-[#121212] px-3 py-2.5 text-sm text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-neutral-400 mb-1">Adresse email (verrouillée par invitation)</label>
                <input
                  type="email"
                  readOnly
                  value={inviteInfo.agentEmail}
                  className="w-full rounded-lg border border-white/10 bg-black px-3 py-2.5 text-sm font-mono text-neutral-400 cursor-not-allowed"
                />
              </div>

              <div>
                <label className="block text-[11px] text-neutral-400 mb-1">Téléphone</label>
                <input
                  type="tel"
                  value={invitePhone}
                  onChange={(e) => setInvitePhone(e.target.value)}
                  placeholder="+225 07..."
                  className="w-full rounded-lg border border-white/15 bg-[#121212] px-3 py-2.5 text-sm text-white"
                />
              </div>

              <div>
                <label className="block text-[11px] text-neutral-400 mb-1">
                  Mot de passe LUMARÉEL ACCESS (8 caractères min.) *
                </label>
                <div className="relative">
                  <input
                    type={showInvitePwd ? 'text' : 'password'}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={invitePassword}
                    onChange={(e) => setInvitePassword(e.target.value)}
                    placeholder="Choisissez un mot de passe dédié"
                    className="w-full rounded-lg border border-white/15 bg-[#121212] pl-3 pr-10 py-2.5 text-sm text-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowInvitePwd((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-white cursor-pointer"
                  >
                    {showInvitePwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {invitePassword && (
                  <div className="mt-2 space-y-1">
                    <div className="grid grid-cols-4 gap-1">
                      {[1, 2, 3, 4].map((lvl) => (
                        <div
                          key={lvl}
                          className={`h-1 rounded-full ${
                            pwdInfo.score >= lvl ? 'bg-white' : 'bg-white/15'
                          }`}
                        />
                      ))}
                    </div>
                    <p className="text-[10px] text-neutral-400">
                      Robustesse : <strong className="text-white">{pwdInfo.label}</strong> (lettres + chiffre ou symbole)
                    </p>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[11px] text-neutral-400 mb-1">Confirmer le mot de passe *</label>
                <input
                  type={showInvitePwd ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={invitePasswordConfirm}
                  onChange={(e) => setInvitePasswordConfirm(e.target.value)}
                  placeholder="Répétez votre mot de passe"
                  className="w-full rounded-lg border border-white/15 bg-[#121212] px-3 py-2.5 text-sm text-white"
                />
              </div>

              <label className="flex items-start gap-2.5 text-xs text-neutral-300 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={inviteAcceptTerms}
                  onChange={(e) => setInviteAcceptTerms(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  J’accepte les conditions d’utilisation de LUMARÉEL ACCESS et la politique de confidentialité liée aux
                  opérations de contrôle d’accès.
                </span>
              </label>

              <button
                type="submit"
                disabled={inviteSubmitting}
                className="w-full py-3.5 rounded-lg bg-white text-black text-xs font-bold uppercase tracking-wider hover:bg-neutral-200 disabled:opacity-50 cursor-pointer"
              >
                {inviteSubmitting ? 'Création en cours…' : 'Créer mon compte ACCESS'}
              </button>
            </form>
          ) : null}
        </div>
      </div>
    );
  }

  // ===========================================================================
  // VIEW 2: EMAIL VERIFICATION & ACTIVATION (/access/verify-email?token=...)
  // ===========================================================================
  if (routeFlow.kind === 'verify_email') {
    return (
      <div className="min-h-[100dvh] bg-black text-white flex flex-col items-center justify-center px-5 py-10">
        <div className="w-full max-w-md rounded-xl border border-white/15 bg-[#0a0a0a] p-7 text-center space-y-5">
          {verifyState.status === 'loading' && (
            <>
              <RefreshCw className="h-7 w-7 text-white animate-spin mx-auto" />
              <p className="text-xs text-neutral-300">Confirmation de votre adresse email LUMARÉEL ACCESS…</p>
            </>
          )}

          {verifyState.status === 'activated' && (
            <>
              <div className="w-12 h-12 rounded-lg border border-white/25 bg-black flex items-center justify-center mx-auto">
                <CheckCircle2 className="h-6 w-6 text-white" />
              </div>
              <div className="space-y-2">
                <p className="text-[10px] font-semibold uppercase tracking-[0.24em] text-neutral-400">
                  LUMARÉEL ACCESS
                </p>
                <h1 className="text-2xl font-bold tracking-tight text-white">
                  {verifyState.type === 'email_change'
                    ? 'Nouvelle adresse email confirmée'
                    : 'Votre compte ACCESS est prêt'}
                </h1>
                <p className="text-xs text-neutral-300 leading-relaxed">
                  {verifyState.type === 'email_change'
                    ? `Votre nouvelle adresse email (${verifyState.email}) est désormais active sur votre compte agent LUMARÉEL ACCESS.`
                    : 'Votre compte agent LUMARÉEL ACCESS est activé. Vous pouvez désormais vous connecter à votre espace dès que vos accès opérationnels sont disponibles.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigateToLogin(verifyState.email)}
                className="w-full py-3.5 rounded-lg bg-white text-black text-xs font-bold uppercase tracking-wider hover:bg-neutral-200 transition cursor-pointer"
              >
                ACCÉDER À MON COMPTE
              </button>
            </>
          )}

          {verifyState.status === 'error' && (
            <>
              <XCircle className="h-8 w-8 text-neutral-400 mx-auto" />
              <div className="space-y-2">
                <h1 className="text-lg font-bold text-white">Confirmation impossible</h1>
                <p className="text-xs text-neutral-300 leading-relaxed">{verifyState.message}</p>
              </div>
              {resendFeedback && (
                <div className="rounded-lg border border-white/15 bg-black p-3 text-xs text-neutral-200">
                  {resendFeedback}
                </div>
              )}
              <div className="space-y-2.5">
                {verifyState.code === 'TOKEN_EXPIRED' && verifyState.email && (
                  <button
                    type="button"
                    disabled={resendBusy}
                    onClick={() => handleResendVerification(verifyState.email!)}
                    className="w-full py-3 rounded-lg border border-white/25 text-xs font-semibold uppercase text-white hover:bg-white hover:text-black cursor-pointer"
                  >
                    {resendBusy ? 'Envoi…' : 'Renvoyer un lien de confirmation'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => navigateToLogin(verifyState.email)}
                  className="w-full py-3 rounded-lg bg-white text-black text-xs font-bold uppercase tracking-wider cursor-pointer"
                >
                  Aller à la connexion ACCESS
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  // ===========================================================================
  // VIEW 3: INDEPENDENT PASSWORD RESET (/access/reset-password?token=...)
  // ===========================================================================
  if (routeFlow.kind === 'reset_password') {
    const pwdInfo = getPasswordStrengthInfo(resetPassword);
    return (
      <div className="min-h-[100dvh] bg-black text-white flex flex-col items-center justify-center px-5 py-10">
        <div className="w-full max-w-sm space-y-6">
          <div className="text-center space-y-2">
            <div className="w-11 h-11 rounded-lg border border-white/20 bg-[#0a0a0a] flex items-center justify-center mx-auto">
              <KeyRound className="h-5 w-5 text-white" />
            </div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.24em] text-neutral-400">
              LUMARÉEL ACCESS
            </p>
            <h1 className="text-xl font-bold">Nouveau mot de passe ACCESS</h1>
          </div>

          {resetDone ? (
            <div className="rounded-xl border border-white/15 bg-[#0a0a0a] p-6 text-center space-y-4">
              <CheckCircle2 className="h-8 w-8 text-white mx-auto" />
              <p className="text-xs text-neutral-300 leading-relaxed">
                Votre mot de passe LUMARÉEL ACCESS a bien été mis à jour. Votre éventuel compte client LUMARÉEL n’a pas
                été modifié.
              </p>
              <button
                type="button"
                onClick={() => navigateToLogin()}
                className="w-full py-3 rounded-lg bg-white text-black text-xs font-bold uppercase tracking-wider cursor-pointer"
              >
                Se connecter à ACCESS
              </button>
            </div>
          ) : (
            <form
              onSubmit={handleResetPasswordSubmit}
              className="rounded-xl border border-white/15 bg-[#0a0a0a] p-6 space-y-4"
            >
              {resetError && (
                <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
                  {resetError}
                </div>
              )}
              <div>
                <label className="block text-[11px] text-neutral-400 mb-1">Nouveau mot de passe *</label>
                <div className="relative">
                  <input
                    type={showResetPwd ? 'text' : 'password'}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={resetPassword}
                    onChange={(e) => setResetPassword(e.target.value)}
                    className="w-full rounded-lg border border-white/15 bg-[#121212] pl-3 pr-10 py-2.5 text-sm text-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowResetPwd((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-white cursor-pointer"
                  >
                    {showResetPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {resetPassword && (
                  <p className="text-[10px] text-neutral-400 mt-1">
                    Robustesse : <strong className="text-white">{pwdInfo.label}</strong>
                  </p>
                )}
              </div>
              <div>
                <label className="block text-[11px] text-neutral-400 mb-1">Confirmer le mot de passe *</label>
                <input
                  type={showResetPwd ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={resetPasswordConfirm}
                  onChange={(e) => setResetPasswordConfirm(e.target.value)}
                  className="w-full rounded-lg border border-white/15 bg-[#121212] px-3 py-2.5 text-sm text-white"
                />
              </div>
              <button
                type="submit"
                disabled={resetSubmitting}
                className="w-full py-3.5 rounded-lg bg-white text-black text-xs font-bold uppercase tracking-wider hover:bg-neutral-200 disabled:opacity-50 cursor-pointer"
              >
                {resetSubmitting ? 'Enregistrement…' : 'Enregistrer le mot de passe'}
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  // ===========================================================================
  // VIEW 4: DEDICATED ACCESS LOGIN & FORGOT PASSWORD (/access)
  // ===========================================================================
  if (!authReady) {
    return (
      <div className="min-h-[100dvh] bg-black text-white flex items-center justify-center text-xs text-neutral-400">
        Initialisation LUMARÉEL ACCESS…
      </div>
    );
  }

  if (!authenticated) {
    return (
      <div className="min-h-[100dvh] bg-black text-white flex flex-col items-center justify-center px-5 py-10">
        <div className="w-full max-w-sm space-y-7">
          <div className="text-center space-y-2">
            <div className="w-11 h-11 rounded-lg border border-white/20 bg-[#0d0d0d] flex items-center justify-center mx-auto">
              <Shield className="h-5 w-5 text-white" />
            </div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.26em] text-neutral-400">
              LUMARÉEL ACCESS
            </p>
            <h1 className="text-2xl font-bold tracking-tight">
              {forgotMode ? 'Mot de passe oublié' : 'Connexion Agent'}
            </h1>
            <p className="text-xs text-neutral-400 leading-relaxed">
              {forgotMode
                ? 'Réinitialisation réservée à votre compte agent LUMARÉEL ACCESS.'
                : 'Connectez-vous avec vos identifiants professionnels LUMARÉEL ACCESS (indépendants du compte client).'}
            </p>
          </div>

          {forgotMode ? (
            <form onSubmit={handleForgotPassword} className="space-y-4">
              {forgotFeedback && (
                <div className="rounded-lg border border-white/20 bg-[#0f0f0f] p-3 text-xs text-neutral-200 leading-relaxed">
                  {forgotFeedback}
                </div>
              )}
              <div>
                <label className="block text-[11px] text-neutral-400 mb-1">Adresse email ACCESS</label>
                <input
                  type="email"
                  required
                  value={forgotEmail}
                  onChange={(e) => setForgotEmail(e.target.value)}
                  placeholder="agent@domaine.com"
                  className="w-full rounded-lg border border-white/15 bg-[#101010] px-3.5 py-3 text-sm text-white"
                />
              </div>
              <button
                type="submit"
                disabled={forgotBusy}
                className="w-full py-3.5 rounded-lg bg-white text-black text-xs font-bold uppercase tracking-wider hover:bg-neutral-200 disabled:opacity-50 cursor-pointer"
              >
                {forgotBusy ? 'Envoi…' : 'Envoyer le lien de réinitialisation'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setForgotMode(false);
                  setForgotFeedback(null);
                }}
                className="w-full py-2.5 text-xs text-neutral-400 hover:text-white cursor-pointer"
              >
                &larr; Retour à la connexion
              </button>
            </form>
          ) : (
            <form onSubmit={handleSignIn} className="space-y-4">
              {loginError && (
                <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200 space-y-2">
                  <p>{loginError}</p>
                  {loginErrorCode === 'EMAIL_NOT_VERIFIED' && loginEmail && (
                    <button
                      type="button"
                      disabled={resendBusy}
                      onClick={() => handleResendVerification(loginEmail)}
                      className="underline text-white font-semibold cursor-pointer"
                    >
                      {resendBusy ? 'Envoi…' : 'Renvoyer l’email de confirmation'}
                    </button>
                  )}
                </div>
              )}
              {resendFeedback && (
                <div className="rounded-lg border border-white/20 bg-[#0f0f0f] p-3 text-xs text-neutral-200">
                  {resendFeedback}
                </div>
              )}

              <div>
                <label className="block text-[11px] text-neutral-400 mb-1">Adresse email</label>
                <input
                  type="email"
                  required
                  autoComplete="username"
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  placeholder="agent@domaine.com"
                  className="w-full rounded-lg border border-white/15 bg-[#101010] px-3.5 py-3 text-sm text-white"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] text-neutral-400">Mot de passe ACCESS</label>
                  <button
                    type="button"
                    onClick={() => {
                      setForgotEmail(loginEmail);
                      setForgotMode(true);
                    }}
                    className="text-[11px] text-neutral-400 hover:text-white cursor-pointer"
                  >
                    Mot de passe oublié ?
                  </button>
                </div>
                <div className="relative">
                  <input
                    type={showLoginPwd ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-lg border border-white/15 bg-[#101010] pl-3.5 pr-10 py-3 text-sm text-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowLoginPwd((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-white cursor-pointer"
                  >
                    {showLoginPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
              <button
                type="submit"
                disabled={loggingIn}
                className="w-full py-3.5 rounded-lg bg-white text-black text-xs font-bold uppercase tracking-wider hover:bg-neutral-200 disabled:opacity-50 cursor-pointer"
              >
                {loggingIn ? 'Connexion…' : 'SE CONNECTER'}
              </button>
              <p className="text-center text-[11px] text-neutral-500 pt-2">
                Besoin d’assistance ?{' '}
                <a href={`mailto:${SUPPORT_EMAIL}`} className="text-neutral-300 underline">
                  {SUPPORT_EMAIL}
                </a>
              </p>
            </form>
          )}
        </div>
      </div>
    );
  }

  // ===========================================================================
  // VIEW 5: AUTHENTICATED AGENT WORKSPACE (LOADING / DEVICE BLOCK / DASHBOARD)
  // ===========================================================================
  if (loadingProfile && !agentData) {
    return (
      <div className="min-h-[100dvh] bg-black text-white flex items-center justify-center text-xs text-neutral-400">
        Chargement de votre espace LUMARÉEL ACCESS…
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
              onClick={() => loadAgentWorkspace(false)}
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

  return (
    <div className="min-h-[100dvh] bg-black text-white flex flex-col">
      {/* Top Status Bar */}
      <header className="sticky top-0 z-30 border-b border-white/15 bg-black/95 backdrop-blur px-4 py-3 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-neutral-400">
            LUMARÉEL ACCESS
          </p>
          <p className="text-xs font-semibold text-white truncate">
            {agentData?.account.fullName}
            {currentGate ? ` · ${currentGate.name}` : ''}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span
            className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[10px] font-bold uppercase border ${
              isOnline ? 'border-emerald-500/40 text-emerald-400' : 'border-amber-500/40 text-amber-300'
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
        {/* VIEW A: MISSIONS & AUTHORIZED GATES */}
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

            {!agentData?.assignments.length ? (
              <div className="rounded-xl border border-white/15 bg-[#0a0a0a] p-6 text-center space-y-3">
                <CheckCircle2 className="h-7 w-7 text-white mx-auto" />
                <p className="text-sm font-bold text-white">Compte actif · Aucune mission attribuée</p>
                <p className="text-xs text-neutral-400 leading-relaxed">
                  Votre compte agent LUMARÉEL ACCESS est actif et cet appareil est prêt. Dès qu’un administrateur vous
                  affectera à un événement et une porte, vos accès de contrôle apparaîtront ici.
                </p>
                <button
                  type="button"
                  onClick={() => loadAgentWorkspace(false)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-white px-4 py-2 text-xs font-bold uppercase text-black cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Actualiser mes missions
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-[11px] uppercase tracking-wider text-neutral-400 font-semibold">
                  Vos missions actives
                </p>
                {agentData.assignments.map((a) => (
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
            )}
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
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-white">
                Historique personnel (lecture seule)
              </h2>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={(agentData?.recentScans || []).length === 0}
                  onClick={() => {
                    const scans = agentData?.recentScans || [];
                    if (scans.length === 0) return;
                    const escapeCsvCell = (raw: unknown): string => {
                      let text = String(raw ?? '');
                      if (/^[=+\-@\t\r]/.test(text)) {
                        text = `'${text}`;
                      }
                      if (/[",\n\r]/.test(text)) {
                        return `"${text.replace(/"/g, '""')}"`;
                      }
                      return text;
                    };
                    const headers = [
                      'Date/Heure',
                      'Numéro de série',
                      'Porte',
                      'Catégorie',
                      'Résultat',
                      'Motif',
                      'Mode',
                    ];
                    const rows = scans.map((s) => [
                      s.created_at ? new Date(s.created_at).toLocaleString('fr-FR') : '',
                      s.ticket_serial || '',
                      s.gate_name || '',
                      s.ticket_category || '',
                      s.result || '',
                      s.reason || '',
                      s.scan_mode || '',
                    ]);
                    const csvContent =
                      '\uFEFF' +
                      [headers, ...rows]
                        .map((row) => row.map(escapeCsvCell).join(','))
                        .join('\r\n');
                    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
                    const url = URL.createObjectURL(blob);
                    const dateStamp = new Date().toISOString().slice(0, 10);
                    const link = document.createElement('a');
                    link.href = url;
                    link.setAttribute('download', `lumareel-access-history-${dateStamp}.csv`);
                    document.body.appendChild(link);
                    link.click();
                    document.body.removeChild(link);
                    URL.revokeObjectURL(url);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md border border-white/20 bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-white hover:text-black transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Download className="h-3 w-3" />
                  <span>Export History</span>
                </button>
                <button
                  type="button"
                  onClick={() => loadAgentWorkspace(true)}
                  className="text-xs text-neutral-400 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="h-3 w-3" /> Actualiser
                </button>
              </div>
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

        {/* VIEW D: DEDICATED AGENT PROFILE */}
        {view === 'profile' && agentData?.account && (
          <div className="space-y-5">
            <div className="rounded-xl border border-white/15 bg-[#0a0a0a] p-5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[10px] uppercase tracking-[0.2em] text-neutral-400">
                    Compte professionnel ACCESS
                  </p>
                  <h2 className="text-lg font-bold text-white mt-0.5">{agentData.account.fullName}</h2>
                  <p className="text-xs font-mono text-neutral-300">{agentData.account.email}</p>
                </div>
                <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded border border-emerald-500/40 text-emerald-400">
                  Actif
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3 border-t border-white/10 pt-3 text-[11px]">
                <div>
                  <p className="text-neutral-500">Créé le</p>
                  <p className="text-neutral-200">
                    {new Date(agentData.account.createdAt).toLocaleDateString('fr-FR')}
                  </p>
                </div>
                <div>
                  <p className="text-neutral-500">Dernière connexion</p>
                  <p className="text-neutral-200">
                    {agentData.account.lastLoginAt
                      ? new Date(agentData.account.lastLoginAt).toLocaleString('fr-FR')
                      : 'Actuelle'}
                  </p>
                </div>
                <div>
                  <p className="text-neutral-500">Appareil lié</p>
                  <p className="text-neutral-200">
                    {agentData.activeDevice?.deviceLabel || 'En cours de liaison'}
                  </p>
                </div>
                <div>
                  <p className="text-neutral-500">Signature cryptographique</p>
                  <p className="text-neutral-200">
                    {agentData.activeDevice?.verifiedSignature ? 'ECDSA P-256 vérifiée' : 'Standard'}
                  </p>
                </div>
              </div>

              {agentData.account.pendingEmail && (
                <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 p-2.5 text-[11px] text-amber-200">
                  Changement d’email en attente de confirmation : <strong>{agentData.account.pendingEmail}</strong>
                </div>
              )}
            </div>

            {/* Editable Profile & Security Form */}
            <form
              onSubmit={handleProfileSave}
              className="rounded-xl border border-white/15 bg-[#0a0a0a] p-5 space-y-4"
            >
              <h3 className="text-xs font-bold uppercase tracking-wider text-white">
                Modifier mon profil &amp; sécurité ACCESS
              </h3>

              {profileNotice && (
                <div
                  className={`rounded-lg border p-3 text-xs ${
                    profileNotice.kind === 'ok'
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                      : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                  }`}
                >
                  {profileNotice.text}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-neutral-400 mb-1">Prénom</label>
                  <input
                    type="text"
                    required
                    value={profileFirstName}
                    onChange={(e) => setProfileFirstName(e.target.value)}
                    className="w-full rounded-lg border border-white/15 bg-[#121212] px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-neutral-400 mb-1">Nom</label>
                  <input
                    type="text"
                    required
                    value={profileLastName}
                    onChange={(e) => setProfileLastName(e.target.value)}
                    className="w-full rounded-lg border border-white/15 bg-[#121212] px-3 py-2 text-xs text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-neutral-400 mb-1">Téléphone</label>
                <input
                  type="tel"
                  value={profilePhone}
                  onChange={(e) => setProfilePhone(e.target.value)}
                  className="w-full rounded-lg border border-white/15 bg-[#121212] px-3 py-2 text-xs text-white"
                />
              </div>

              <div className="border-t border-white/10 pt-3">
                <label className="block text-[11px] text-neutral-400 mb-1">
                  Changer d’adresse email ACCESS (revérification obligatoire)
                </label>
                <input
                  type="email"
                  value={profileNewEmail}
                  onChange={(e) => setProfileNewEmail(e.target.value)}
                  placeholder="Nouvelle adresse email (laisser vide si inchangée)"
                  className="w-full rounded-lg border border-white/15 bg-[#121212] px-3 py-2 text-xs text-white placeholder-neutral-500"
                />
              </div>

              <div className="border-t border-white/10 pt-3 space-y-2.5">
                <p className="text-[11px] text-neutral-400">
                  Modifier le mot de passe ACCESS (indépendant du compte client)
                </p>
                <input
                  type="password"
                  value={profileCurrentPwd}
                  onChange={(e) => setProfileCurrentPwd(e.target.value)}
                  placeholder="Mot de passe actuel ACCESS"
                  className="w-full rounded-lg border border-white/15 bg-[#121212] px-3 py-2 text-xs text-white placeholder-neutral-500"
                />
                <input
                  type="password"
                  value={profileNewPwd}
                  onChange={(e) => setProfileNewPwd(e.target.value)}
                  placeholder="Nouveau mot de passe (8 car. min.)"
                  className="w-full rounded-lg border border-white/15 bg-[#121212] px-3 py-2 text-xs text-white placeholder-neutral-500"
                />
                <input
                  type="password"
                  value={profileNewPwdConfirm}
                  onChange={(e) => setProfileNewPwdConfirm(e.target.value)}
                  placeholder="Confirmer le nouveau mot de passe"
                  className="w-full rounded-lg border border-white/15 bg-[#121212] px-3 py-2 text-xs text-white placeholder-neutral-500"
                />
              </div>

              <button
                type="submit"
                disabled={profileSaving}
                className="w-full py-3 rounded-lg bg-white text-black text-xs font-bold uppercase tracking-wider hover:bg-neutral-200 disabled:opacity-50 cursor-pointer"
              >
                {profileSaving ? 'Enregistrement…' : 'Enregistrer les modifications'}
              </button>
            </form>

            {/* Mission History */}
            <div className="rounded-xl border border-white/15 bg-[#0a0a0a] p-5 space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-white">Historique des missions</h3>
              {!agentData.missionHistory?.length ? (
                <p className="text-xs text-neutral-500">Aucune mission enregistrée pour le moment.</p>
              ) : (
                <div className="divide-y divide-white/10">
                  {agentData.missionHistory.map((m) => (
                    <div key={m.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="text-white font-semibold truncate">{m.eventTitle}</p>
                        <p className="text-[11px] text-neutral-400">
                          {m.eventDate} · {m.eventVenue}
                        </p>
                      </div>
                      <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded border border-white/15 text-neutral-300 shrink-0">
                        {m.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleSignOut}
              className="w-full py-3 rounded-lg border border-white/20 text-xs font-semibold uppercase tracking-wider text-neutral-300 hover:text-white cursor-pointer"
            >
              Se déconnecter de LUMARÉEL ACCESS
            </button>
          </div>
        )}
      </div>

      {/* Bottom Mobile Navigation */}
      <nav className="fixed bottom-0 inset-x-0 z-30 border-t border-white/15 bg-black px-3 py-2.5 flex items-center justify-around">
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
        <button
          type="button"
          onClick={() => setView('profile')}
          className={`flex flex-col items-center gap-1 text-[10px] font-semibold cursor-pointer ${
            view === 'profile' ? 'text-white' : 'text-neutral-500'
          }`}
        >
          <User className="h-4 w-4" />
          Profil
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
            {feedback.kind === 'offline_queued' && <WifiOff className="h-16 w-16 text-white mx-auto" />}
            {feedback.kind === 'refused' && <XCircle className="h-16 w-16 text-rose-400 mx-auto" />}

            <h2 className="text-3xl font-extrabold tracking-tight uppercase">{feedback.title}</h2>

            {feedback.kind === 'accepted' && (
              <div className="space-y-1 text-sm text-emerald-100">
                {feedback.holderName && <p className="font-bold text-lg text-white">{feedback.holderName}</p>}
                {feedback.categoryName && <p>Catégorie : {feedback.categoryName}</p>}
                {feedback.serialNumber && <p className="font-mono text-xs">{feedback.serialNumber}</p>}
                {feedback.gate && <p className="text-xs opacity-80">{feedback.gate}</p>}
              </div>
            )}

            {feedback.kind === 'already_used' && (
              <div className="space-y-1 text-sm text-amber-100">
                <p>{feedback.detail}</p>
                {feedback.scannedAt && (
                  <p className="text-xs opacity-80">
                    Premier scan : {new Date(feedback.scannedAt).toLocaleString('fr-FR')}
                  </p>
                )}
              </div>
            )}

            {feedback.kind === 'refused' && <p className="text-sm text-rose-100">{feedback.detail}</p>}

            {feedback.kind === 'offline_queued' && (
              <div className="space-y-1 text-sm text-neutral-200">
                <p>{feedback.detail}</p>
                <p className="font-mono text-xs opacity-75">{feedback.code}</p>
              </div>
            )}

            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="w-full py-4 rounded-xl bg-white text-black text-xs font-extrabold uppercase tracking-wider cursor-pointer"
            >
              Scanner le billet suivant
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

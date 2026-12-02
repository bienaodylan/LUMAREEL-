import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Copy,
  DoorOpen,
  Download,
  ExternalLink,
  History,
  Plus,
  RefreshCw,
  Send,
  Shield,
  ShieldAlert,
  Smartphone,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { getAuthHeaders } from '../../../lib/apiClient';
import { ConcertEvent } from '../../../types';
import accessMigrationSql from '../../../../supabase/migrations/20261202030000_lumareel_access_and_blackcard_system.sql?raw';

type AccessSubTab = 'overview' | 'events' | 'gates' | 'agents' | 'logs' | 'reports';

interface AccessGate {
  id: string;
  eventId: string;
  name: string;
  gateType: string;
  allowedCategories: string[];
  opensAt?: string | null;
  closesAt?: string | null;
  offlineEnabled: boolean;
  isActive: boolean;
  createdAt?: string;
}

interface AccessAssignment {
  id: string;
  agent_user_id: string;
  agent_email: string;
  agent_name: string;
  agent_phone?: string | null;
  event_id: string;
  primary_gate_id?: string | null;
  allowed_gate_ids?: string[];
  status: 'active' | 'suspended' | 'completed' | 'revoked';
  assigned_at: string;
  ended_at?: string | null;
}

interface AccessInvitation {
  id: string;
  agent_email: string;
  agent_name: string;
  agent_phone?: string | null;
  event_id: string;
  primary_gate_id?: string | null;
  allowed_gate_ids?: string[];
  status: 'pending' | 'accepted' | 'expired' | 'revoked';
  expires_at: string;
  created_at: string;
}

interface AccessDevice {
  id: string;
  agent_user_id: string;
  device_id: string;
  device_label?: string | null;
  platform?: string | null;
  status: string;
  bound_at: string;
  last_seen_at: string;
}

interface AccessScanLog {
  id: string;
  event_id?: string | null;
  gate_id?: string | null;
  gate_name?: string | null;
  agent_user_id?: string | null;
  agent_name?: string | null;
  device_id?: string | null;
  ticket_serial?: string | null;
  ticket_category?: string | null;
  result: string;
  reason?: string | null;
  scan_mode: string;
  created_at: string;
}

interface AdminAccessViewProps {
  events: ConcertEvent[];
  showToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
  onOpenAgentApp: () => void;
}

const GATE_TYPES = [
  { value: 'standard', label: 'Entrée Générale' },
  { value: 'vip', label: 'Accès VIP' },
  { value: 'black_card', label: 'LUMARÉEL Black Card' },
  { value: 'backstage', label: 'Backstage / Artistes' },
  { value: 'staff', label: 'Staff / Technique' },
];

export const AdminAccessView: React.FC<AdminAccessViewProps> = ({
  events,
  showToast,
  onOpenAgentApp,
}) => {
  const [subTab, setSubTab] = useState<AccessSubTab>('overview');
  const [loading, setLoading] = useState(true);
  const [migrationRequired, setMigrationRequired] = useState(false);

  const [stats, setStats] = useState({
    totalGates: 0,
    activeGates: 0,
    activeAgents: 0,
    pendingInvitations: 0,
    boundDevices: 0,
    totalScans: 0,
    acceptedScans: 0,
    duplicateScans: 0,
    offlineConflicts: 0,
    refusedScans: 0,
  });
  const [gates, setGates] = useState<AccessGate[]>([]);
  const [assignments, setAssignments] = useState<AccessAssignment[]>([]);
  const [invitations, setInvitations] = useState<AccessInvitation[]>([]);
  const [devices, setDevices] = useState<AccessDevice[]>([]);
  const [logs, setLogs] = useState<AccessScanLog[]>([]);
  const [report, setReport] = useState<any>(null);

  // Filters
  const [eventFilter, setEventFilter] = useState<string>('all');
  const [resultFilter, setResultFilter] = useState<string>('all');
  const [showAllLogs, setShowAllLogs] = useState(false);

  // Create Gate form
  const [gateEventId, setGateEventId] = useState<string>(events[0]?.id || '');
  const [gateName, setGateName] = useState('');
  const [gateType, setGateType] = useState('standard');
  const [gateCategories, setGateCategories] = useState<string[]>([]);
  const [gateOfflineEnabled, setGateOfflineEnabled] = useState(true);
  const [creatingGate, setCreatingGate] = useState(false);
  const [confirmDeleteGateId, setConfirmDeleteGateId] = useState<string | null>(null);

  // Invite Agent form
  const [inviteName, setInviteName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [invitePhone, setInvitePhone] = useState('');
  const [inviteEventId, setInviteEventId] = useState<string>(events[0]?.id || '');
  const [invitePrimaryGateId, setInvitePrimaryGateId] = useState('');
  const [inviteAllowedGateIds, setInviteAllowedGateIds] = useState<string[]>([]);
  const [invitingAgent, setInvitingAgent] = useState(false);
  const [lastGeneratedInviteUrl, setLastGeneratedInviteUrl] = useState<string | null>(null);

  // Busy actions
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedSql, setCopiedSql] = useState(false);
  const [showSqlPreview, setShowSqlPreview] = useState(false);

  useEffect(() => {
    if (!gateEventId && events[0]?.id) setGateEventId(events[0].id);
    if (!inviteEventId && events[0]?.id) setInviteEventId(events[0].id);
  }, [events]);

  const fetchOverview = async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      const headers = await getAuthHeaders({}, { requireAdminKey: true });
      const res = await fetch('/api/access/overview', { credentials: 'include', headers });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Impossible de charger LUMARÉEL ACCESS.');
      }
      setMigrationRequired(Boolean(data.migrationRequired));
      setStats(data.stats);
      setGates(data.gates || []);
      setAssignments(data.assignments || []);
      setInvitations(data.invitations || []);
      setDevices(data.devices || []);
      setLogs(data.recentLogs || []);
    } catch (err: any) {
      showToast(err?.message || 'Erreur de chargement LUMARÉEL ACCESS.', 'error');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const fetchReports = async (evId: string) => {
    try {
      const headers = await getAuthHeaders({}, { requireAdminKey: true });
      const qs = evId && evId !== 'all' ? `?eventId=${encodeURIComponent(evId)}` : '';
      const res = await fetch(`/api/access/reports${qs}`, { credentials: 'include', headers });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setReport(data.report);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void fetchOverview();
  }, []);

  useEffect(() => {
    if (subTab === 'reports') {
      void fetchReports(eventFilter);
    }
  }, [subTab, eventFilter]);

  const eventMap = useMemo(() => {
    const map = new Map<string, ConcertEvent>();
    for (const ev of events) map.set(ev.id, ev);
    return map;
  }, [events]);

  const gateMap = useMemo(() => {
    const map = new Map<string, AccessGate>();
    for (const g of gates) map.set(g.id, g);
    return map;
  }, [gates]);

  const selectedGateEvent = eventMap.get(gateEventId);
  const gatesForInviteEvent = useMemo(
    () => gates.filter((g) => g.eventId === inviteEventId && g.isActive),
    [gates, inviteEventId]
  );

  const filteredLogs = useMemo(() => {
    return logs.filter((l) => {
      if (eventFilter !== 'all' && l.event_id !== eventFilter) return false;
      if (resultFilter !== 'all' && l.result !== resultFilter) return false;
      return true;
    });
  }, [logs, eventFilter, resultFilter]);

  const handleCreateGate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gateEventId || !gateName.trim()) {
      showToast('Sélectionnez un concert et saisissez un nom de porte.', 'error');
      return;
    }
    try {
      setCreatingGate(true);
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' }, { requireAdminKey: true });
      const res = await fetch('/api/access/gates', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({
          eventId: gateEventId,
          name: gateName.trim(),
          gateType,
          allowedCategories: gateCategories,
          offlineEnabled: gateOfflineEnabled,
          isActive: true,
        }),
      });
      const data = await res.json().catch(() => null);
      if (data?.migrationRequired) setMigrationRequired(true);
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Création de porte impossible.');
      setGateName('');
      setGateCategories([]);
      showToast(`Porte « ${data.gate.name} » créée.`, 'success');
      await fetchOverview(true);
    } catch (err: any) {
      showToast(err?.message || 'Erreur lors de la création de la porte.', 'error');
    } finally {
      setCreatingGate(false);
    }
  };

  const handleToggleGate = async (gate: AccessGate, patch: Partial<AccessGate>) => {
    try {
      setBusyId(gate.id);
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' }, { requireAdminKey: true });
      const res = await fetch(`/api/access/gates/${encodeURIComponent(gate.id)}`, {
        method: 'PATCH',
        credentials: 'include',
        headers,
        body: JSON.stringify(patch),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Mise à jour impossible.');
      await fetchOverview(true);
    } catch (err: any) {
      showToast(err?.message || 'Erreur mise à jour porte.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteGate = async (gateId: string) => {
    try {
      setBusyId(gateId);
      const headers = await getAuthHeaders({}, { requireAdminKey: true });
      const res = await fetch(`/api/access/gates/${encodeURIComponent(gateId)}`, {
        method: 'DELETE',
        credentials: 'include',
        headers,
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Suppression impossible.');
      setConfirmDeleteGateId(null);
      showToast('Porte supprimée.', 'success');
      await fetchOverview(true);
    } catch (err: any) {
      showToast(err?.message || 'Erreur suppression porte.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleInviteAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteName.trim() || !inviteEmail.trim() || !inviteEventId || !invitePrimaryGateId) {
      showToast('Renseignez le nom, l’e-mail, le concert et la porte principale.', 'error');
      return;
    }
    try {
      setInvitingAgent(true);
      setLastGeneratedInviteUrl(null);
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' }, { requireAdminKey: true });
      const res = await fetch('/api/access/agents/invite', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({
          name: inviteName.trim(),
          email: inviteEmail.trim().toLowerCase(),
          phone: invitePhone.trim(),
          eventId: inviteEventId,
          primaryGateId: invitePrimaryGateId,
          allowedGateIds: Array.from(new Set([invitePrimaryGateId, ...inviteAllowedGateIds])),
        }),
      });
      const data = await res.json().catch(() => null);
      if (data?.migrationRequired) setMigrationRequired(true);
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Invitation impossible.');

      if (data.inviteUrl) {
        setLastGeneratedInviteUrl(data.inviteUrl);
      }
      setInviteName('');
      setInviteEmail('');
      setInvitePhone('');
      setInviteAllowedGateIds([]);
      showToast(
        data.mode === 'assigned_existing'
          ? 'Agent existant affecté à l’événement.'
          : data.emailSent
            ? 'Invitation sécurisée envoyée par e-mail.'
            : 'Invitation créée (copiez le lien ci-dessous si Resend n’est pas encore actif).',
        'success'
      );
      await fetchOverview(true);
    } catch (err: any) {
      showToast(err?.message || 'Erreur lors de l’invitation.', 'error');
    } finally {
      setInvitingAgent(false);
    }
  };

  const handleInvitationAction = async (inviteId: string, action: 'resend' | 'revoke') => {
    try {
      setBusyId(inviteId);
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' }, { requireAdminKey: true });
      const res = await fetch(`/api/access/invitations/${encodeURIComponent(inviteId)}/${action}`, {
        method: 'POST',
        credentials: 'include',
        headers,
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Action impossible.');
      if (data.inviteUrl) setLastGeneratedInviteUrl(data.inviteUrl);
      showToast(action === 'resend' ? 'Nouvelle invitation générée.' : 'Invitation révoquée.', 'success');
      await fetchOverview(true);
    } catch (err: any) {
      showToast(err?.message || 'Erreur sur invitation.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleUpdateAssignmentStatus = async (
    assignmentId: string,
    status: AccessAssignment['status']
  ) => {
    try {
      setBusyId(assignmentId);
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' }, { requireAdminKey: true });
      const res = await fetch(`/api/access/assignments/${encodeURIComponent(assignmentId)}`, {
        method: 'PATCH',
        credentials: 'include',
        headers,
        body: JSON.stringify({ status }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Mise à jour impossible.');
      showToast(`Affectation mise à jour (${status}).`, 'success');
      await fetchOverview(true);
    } catch (err: any) {
      showToast(err?.message || 'Erreur de mise à jour.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleRevokeDevice = async (agentUserId: string) => {
    try {
      setBusyId(`dev_${agentUserId}`);
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' }, { requireAdminKey: true });
      const res = await fetch(`/api/access/devices/${encodeURIComponent(agentUserId)}/revoke`, {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({ reason: 'Réinitialisation appareil par administrateur' }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Révocation appareil impossible.');
      showToast('Appareil révoqué. L’agent peut désormais lier un nouveau téléphone.', 'success');
      await fetchOverview(true);
    } catch (err: any) {
      showToast(err?.message || 'Erreur révocation appareil.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleExportCsv = () => {
    const header = ['Date', 'Événement', 'Porte', 'Agent', 'N° Billet', 'Catégorie', 'Résultat', 'Mode', 'Détail'];
    const rows = filteredLogs.map((l) => [
      l.created_at ? new Date(l.created_at).toLocaleString('fr-FR') : '',
      eventMap.get(l.event_id || '')?.title || l.event_id || '',
      l.gate_name || '',
      l.agent_name || '',
      l.ticket_serial || '',
      l.ticket_category || '',
      l.result,
      l.scan_mode,
      (l.reason || '').replace(/"/g, '""'),
    ]);
    const csv = [header, ...rows].map((r) => r.map((v) => `"${String(v ?? '')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lumareel-access-scans-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-5">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-neutral-400">
            Pilotage · Contrôle d’accès terrain
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-white">LUMARÉEL ACCESS</h1>
          <p className="text-sm text-[#a3a3a3]">
            Portes par événement, agents invités par lien sécurisé, liaison appareil unique et journal centralisé des scans.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenAgentApp}
            className="inline-flex items-center gap-2 rounded-md bg-white px-3.5 py-2 text-xs font-semibold text-black hover:bg-neutral-200 transition cursor-pointer"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Ouvrir l’app Agent (/access)
          </button>
          <button
            type="button"
            onClick={() => fetchOverview(false)}
            className="inline-flex items-center gap-2 rounded-md border border-white/15 bg-[#121212] px-3.5 py-2 text-xs font-medium text-white hover:border-white/30 hover:bg-[#1a1a1a] transition cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Actualiser
          </button>
        </div>
      </div>

      {/* Migration banner if SQL tables aren't applied yet */}
      {migrationRequired && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <AlertTriangle className="h-5 w-5 text-amber-300 shrink-0 mt-0.5" />
              <div className="text-xs text-amber-100/90 space-y-1">
                <p className="font-semibold uppercase tracking-wider text-amber-200">
                  Initialisation SQL Supabase requise (tables LUMARÉEL ACCESS manquantes)
                </p>
                <p>
                  La table <code className="font-mono text-white">public.access_gates</code> n’existe pas encore dans votre base Supabase. Copiez le script SQL ci-dessous, collez-le dans <strong>Supabase → SQL Editor</strong>, cliquez sur <strong>Run</strong>, puis cliquez sur <strong>Vérifier à nouveau</strong>.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(accessMigrationSql);
                    setCopiedSql(true);
                    showToast('Script SQL copié. Collez-le dans Supabase → SQL Editor puis cliquez sur Run.', 'success');
                    window.setTimeout(() => setCopiedSql(false), 3000);
                  } catch {
                    setShowSqlPreview(true);
                    showToast('Copie automatique bloquée : sélectionnez le script affiché ci-dessous.', 'info');
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-md bg-amber-400 px-3 py-1.5 text-xs font-semibold text-black hover:bg-amber-300 transition cursor-pointer"
              >
                <Copy className="h-3.5 w-3.5" />
                {copiedSql ? 'Script SQL copié' : 'Copier le script SQL'}
              </button>
              <button
                type="button"
                onClick={() => setShowSqlPreview((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-md border border-amber-300/35 bg-black/40 px-3 py-1.5 text-xs font-medium text-amber-100 hover:bg-black/60 transition cursor-pointer"
              >
                {showSqlPreview ? 'Masquer le SQL' : 'Afficher le SQL'}
              </button>
              <button
                type="button"
                onClick={() => fetchOverview(false)}
                className="inline-flex items-center gap-1.5 rounded-md border border-white/20 bg-black/60 px-3 py-1.5 text-xs font-medium text-white hover:bg-black/80 transition cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                Vérifier à nouveau
              </button>
            </div>
          </div>

          {showSqlPreview && (
            <pre className="max-h-64 overflow-auto rounded-lg border border-white/10 bg-black/80 p-3 text-[11px] font-mono text-neutral-200 whitespace-pre select-all">
              {accessMigrationSql}
            </pre>
          )}
        </div>
      )}

      {/* 6 Sub-Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-white/10 pb-4">
        {([
          { id: 'overview', label: 'Vue générale', icon: Activity },
          { id: 'events', label: 'Événements', count: events.length, icon: Shield },
          { id: 'gates', label: 'Portes', count: gates.length, icon: DoorOpen },
          { id: 'agents', label: 'Agents', count: assignments.length + invitations.filter((i) => i.status === 'pending').length, icon: Users },
          { id: 'logs', label: 'Historique des scans', count: logs.length, icon: History },
          { id: 'reports', label: 'Rapports', icon: BarChart3 },
        ] as Array<{ id: AccessSubTab; label: string; count?: number; icon: React.ComponentType<{ className?: string }> }>).map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${
                active
                  ? 'bg-white text-black'
                  : 'border border-white/10 bg-[#0d0d0d] text-[#a3a3a3] hover:border-white/25 hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{t.label}</span>
              {typeof t.count === 'number' && (
                <span className={`tabular-nums ${active ? 'text-black/70' : 'text-neutral-500'}`}>{t.count}</span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: VUE GÉNÉRALE */}
      {subTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl border border-white/10 bg-[#0c0c0c] p-5 space-y-1">
              <p className="text-[11px] font-medium text-[#888]">Portes actives</p>
              <p className="text-2xl font-semibold text-white tabular-nums">
                {stats.activeGates} <span className="text-xs text-neutral-500">/ {stats.totalGates}</span>
              </p>
            </div>
            <div className="rounded-xl border border-white/10 bg-[#0c0c0c] p-5 space-y-1">
              <p className="text-[11px] font-medium text-[#888]">Agents actifs</p>
              <p className="text-2xl font-semibold text-white tabular-nums">{stats.activeAgents}</p>
              <p className="text-[11px] text-neutral-500">{stats.pendingInvitations} invitation(s) en attente</p>
            </div>
            <div className="rounded-xl border border-white/10 bg-[#0c0c0c] p-5 space-y-1">
              <p className="text-[11px] font-medium text-[#888]">Appareils liés</p>
              <p className="text-2xl font-semibold text-white tabular-nums">{stats.boundDevices}</p>
              <p className="text-[11px] text-neutral-500">1 appareil actif max / agent</p>
            </div>
            <div className="rounded-xl border border-white/10 bg-[#0c0c0c] p-5 space-y-1">
              <p className="text-[11px] font-medium text-[#888]">Scans enregistrés</p>
              <p className="text-2xl font-semibold text-white tabular-nums">{stats.totalScans}</p>
              <p className="text-[11px] text-neutral-500">
                {stats.acceptedScans} validés · {stats.duplicateScans + stats.offlineConflicts} doublons/conflits
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="rounded-xl border border-white/10 bg-[#0c0c0c] p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-white">Derniers scans terrain</h2>
                <button
                  type="button"
                  onClick={() => setSubTab('logs')}
                  className="text-xs text-neutral-300 hover:text-white cursor-pointer"
                >
                  Voir tout &rarr;
                </button>
              </div>
              {logs.length === 0 ? (
                <p className="py-8 text-center text-xs text-neutral-500">
                  Aucun scan enregistré pour le moment.
                </p>
              ) : (
                <div className="divide-y divide-white/5">
                  {logs.slice(0, 8).map((l) => (
                    <div key={l.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-mono text-white truncate">
                          {l.ticket_serial || 'Code non reconnu'} · {l.gate_name || 'Porte'}
                        </p>
                        <p className="text-[11px] text-neutral-500 truncate">
                          {l.agent_name || 'Agent'} · {new Date(l.created_at).toLocaleString('fr-FR')}
                        </p>
                      </div>
                      <span
                        className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded border shrink-0 ${
                          l.result === 'accepted'
                            ? 'border-emerald-500/35 text-emerald-400'
                            : l.result === 'already_used' || l.result === 'offline_conflict'
                              ? 'border-amber-500/35 text-amber-300'
                              : 'border-rose-500/35 text-rose-400'
                        }`}
                      >
                        {l.result}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-xl border border-white/10 bg-[#0c0c0c] p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-white">Accès rapides</h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setSubTab('gates')}
                  className="rounded-lg border border-white/10 bg-[#121212] p-4 text-left hover:border-white/30 transition cursor-pointer"
                >
                  <DoorOpen className="h-4 w-4 text-white mb-2" />
                  <p className="text-xs font-semibold text-white">Configurer les portes</p>
                  <p className="text-[11px] text-neutral-500 mt-1">Associez chaque porte aux catégories de billets réelles.</p>
                </button>
                <button
                  type="button"
                  onClick={() => setSubTab('agents')}
                  className="rounded-lg border border-white/10 bg-[#121212] p-4 text-left hover:border-white/30 transition cursor-pointer"
                >
                  <UserPlus className="h-4 w-4 text-white mb-2" />
                  <p className="text-xs font-semibold text-white">Inviter un agent</p>
                  <p className="text-[11px] text-neutral-500 mt-1">Lien sécurisé à usage unique + affectation de porte.</p>
                </button>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* TAB 2: ÉVÉNEMENTS */}
      {subTab === 'events' && (
        <div className="rounded-xl border border-white/10 bg-[#0c0c0c] divide-y divide-white/10">
          {events.length === 0 ? (
            <p className="py-10 text-center text-xs text-neutral-500">Aucun événement configuré.</p>
          ) : (
            events.map((ev) => {
              const evGates = gates.filter((g) => g.eventId === ev.id);
              const evAgents = assignments.filter((a) => a.event_id === ev.id && a.status === 'active');
              const evScans = logs.filter((l) => l.event_id === ev.id);
              return (
                <div key={ev.id} className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-semibold text-white">{ev.title}</p>
                    <p className="text-xs text-neutral-400 mt-0.5">
                      {ev.date} · {ev.venue}
                    </p>
                    <p className="text-[11px] text-neutral-500 mt-1">
                      {evGates.length} porte(s) · {evAgents.length} agent(s) actif(s) · {evScans.length} scan(s)
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setGateEventId(ev.id);
                        setSubTab('gates');
                      }}
                      className="rounded-md border border-white/15 px-3 py-1.5 text-xs text-white hover:bg-white hover:text-black transition cursor-pointer"
                    >
                      Gérer les portes
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setInviteEventId(ev.id);
                        setSubTab('agents');
                      }}
                      className="rounded-md bg-white px-3 py-1.5 text-xs font-semibold text-black hover:bg-neutral-200 transition cursor-pointer"
                    >
                      Affecter un agent
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 3: PORTES */}
      {subTab === 'gates' && (
        <div className="space-y-6">
          <form onSubmit={handleCreateGate} className="rounded-xl border border-white/10 bg-[#0c0c0c] p-5 space-y-4">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-white">Créer une porte d’accès</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-[11px] text-neutral-400 mb-1">Événement *</label>
                <select
                  value={gateEventId}
                  onChange={(e) => {
                    setGateEventId(e.target.value);
                    setGateCategories([]);
                  }}
                  className="w-full rounded-lg border border-white/15 bg-[#141414] px-3 py-2 text-xs text-white"
                >
                  {events.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.title} ({ev.date})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-neutral-400 mb-1">Nom de la porte *</label>
                <input
                  type="text"
                  required
                  value={gateName}
                  onChange={(e) => setGateName(e.target.value)}
                  placeholder="Ex: Porte A — VIP, Entrée Nord..."
                  className="w-full rounded-lg border border-white/15 bg-[#141414] px-3 py-2 text-xs text-white placeholder-neutral-500"
                />
              </div>
              <div>
                <label className="block text-[11px] text-neutral-400 mb-1">Type de porte</label>
                <select
                  value={gateType}
                  onChange={(e) => setGateType(e.target.value)}
                  className="w-full rounded-lg border border-white/15 bg-[#141414] px-3 py-2 text-xs text-white"
                >
                  {GATE_TYPES.map((gt) => (
                    <option key={gt.value} value={gt.value}>
                      {gt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {selectedGateEvent && selectedGateEvent.categories.length > 0 && (
              <div className="space-y-2">
                <p className="text-[11px] text-neutral-400">
                  Catégories de billets autorisées (laisser vide = toutes catégories) :
                </p>
                <div className="flex flex-wrap gap-2">
                  {selectedGateEvent.categories.map((cat) => {
                    const checked = gateCategories.includes(cat.name);
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() =>
                          setGateCategories((prev) =>
                            checked ? prev.filter((c) => c !== cat.name) : [...prev, cat.name]
                          )
                        }
                        className={`px-3 py-1.5 rounded-md text-xs border transition cursor-pointer ${
                          checked
                            ? 'bg-white text-black border-white font-semibold'
                            : 'border-white/15 text-neutral-300 hover:border-white/35'
                        }`}
                      >
                        {cat.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <label className="inline-flex items-center gap-2 text-xs text-neutral-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={gateOfflineEnabled}
                  onChange={(e) => setGateOfflineEnabled(e.target.checked)}
                />
                <span>Autoriser la file hors ligne (synchronisation avec détection de conflits)</span>
              </label>
              <button
                type="submit"
                disabled={creatingGate}
                className="inline-flex items-center gap-2 rounded-md bg-white px-4 py-2 text-xs font-semibold text-black hover:bg-neutral-200 disabled:opacity-50 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                {creatingGate ? 'Création…' : 'Créer la porte'}
              </button>
            </div>
          </form>

          <div className="rounded-xl border border-white/10 bg-[#0c0c0c] overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/10 text-[10px] uppercase font-mono text-neutral-400">
                  <th className="py-3 px-4">Porte</th>
                  <th className="py-3 px-4">Événement</th>
                  <th className="py-3 px-4">Catégories autorisées</th>
                  <th className="py-3 px-4">Hors ligne</th>
                  <th className="py-3 px-4">Statut</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {gates.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-neutral-500">
                      Aucune porte configurée. Créez votre première porte ci-dessus.
                    </td>
                  </tr>
                ) : (
                  gates.map((g) => (
                    <tr key={g.id} className="hover:bg-white/[0.03]">
                      <td className="py-3 px-4">
                        <p className="font-semibold text-white">{g.name}</p>
                        <p className="text-[10px] font-mono text-neutral-500 uppercase">{g.gateType}</p>
                      </td>
                      <td className="py-3 px-4 text-neutral-300">
                        {eventMap.get(g.eventId)?.title || g.eventId}
                      </td>
                      <td className="py-3 px-4 text-neutral-300">
                        {g.allowedCategories.length > 0 ? g.allowedCategories.join(', ') : 'Toutes catégories'}
                      </td>
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          disabled={busyId === g.id}
                          onClick={() => handleToggleGate(g, { offlineEnabled: !g.offlineEnabled })}
                          className="text-[11px] font-mono text-neutral-300 hover:text-white underline cursor-pointer"
                        >
                          {g.offlineEnabled ? 'Autorisé' : 'Désactivé'}
                        </button>
                      </td>
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          disabled={busyId === g.id}
                          onClick={() => handleToggleGate(g, { isActive: !g.isActive })}
                          className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded border cursor-pointer ${
                            g.isActive
                              ? 'border-emerald-500/35 text-emerald-400'
                              : 'border-white/15 text-neutral-500'
                          }`}
                        >
                          {g.isActive ? 'Active' : 'Fermée'}
                        </button>
                      </td>
                      <td className="py-3 px-4 text-right">
                        {confirmDeleteGateId === g.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleDeleteGate(g.id)}
                              className="px-2 py-1 rounded bg-rose-600 text-white text-[10px] font-semibold cursor-pointer"
                            >
                              Confirmer
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteGateId(null)}
                              className="px-2 py-1 rounded border border-white/15 text-neutral-300 text-[10px] cursor-pointer"
                            >
                              Annuler
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteGateId(g.id)}
                            className="p-1.5 rounded hover:bg-rose-500/15 text-neutral-400 hover:text-rose-400 cursor-pointer"
                            title="Supprimer cette porte"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: AGENTS & INVITATIONS */}
      {subTab === 'agents' && (
        <div className="space-y-6">
          <form onSubmit={handleInviteAgent} className="rounded-xl border border-white/10 bg-[#0c0c0c] p-5 space-y-4">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-white">
              Inviter ou affecter un agent LUMARÉEL ACCESS
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-[11px] text-neutral-400 mb-1">Nom complet *</label>
                <input
                  type="text"
                  required
                  value={inviteName}
                  onChange={(e) => setInviteName(e.target.value)}
                  placeholder="Ex: Kouassi Franck"
                  className="w-full rounded-lg border border-white/15 bg-[#141414] px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-neutral-400 mb-1">Adresse e-mail *</label>
                <input
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="agent@domaine.com"
                  className="w-full rounded-lg border border-white/15 bg-[#141414] px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-neutral-400 mb-1">Téléphone</label>
                <input
                  type="tel"
                  value={invitePhone}
                  onChange={(e) => setInvitePhone(e.target.value)}
                  placeholder="+225 07..."
                  className="w-full rounded-lg border border-white/15 bg-[#141414] px-3 py-2 text-xs text-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-[11px] text-neutral-400 mb-1">Événement *</label>
                <select
                  value={inviteEventId}
                  onChange={(e) => {
                    setInviteEventId(e.target.value);
                    setInvitePrimaryGateId('');
                    setInviteAllowedGateIds([]);
                  }}
                  className="w-full rounded-lg border border-white/15 bg-[#141414] px-3 py-2 text-xs text-white"
                >
                  {events.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.title} ({ev.date})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-neutral-400 mb-1">Porte principale *</label>
                <select
                  required
                  value={invitePrimaryGateId}
                  onChange={(e) => setInvitePrimaryGateId(e.target.value)}
                  className="w-full rounded-lg border border-white/15 bg-[#141414] px-3 py-2 text-xs text-white"
                >
                  <option value="">— Sélectionner une porte active —</option>
                  {gatesForInviteEvent.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
                {gatesForInviteEvent.length === 0 && (
                  <p className="text-[11px] text-amber-300 mt-1">
                    Créez d’abord au moins une porte active dans l’onglet « Portes » pour cet événement.
                  </p>
                )}
              </div>
            </div>

            {gatesForInviteEvent.length > 1 && (
              <div className="space-y-1.5">
                <p className="text-[11px] text-neutral-400">Portes secondaires supplémentaires autorisées :</p>
                <div className="flex flex-wrap gap-2">
                  {gatesForInviteEvent
                    .filter((g) => g.id !== invitePrimaryGateId)
                    .map((g) => {
                      const selected = inviteAllowedGateIds.includes(g.id);
                      return (
                        <button
                          key={g.id}
                          type="button"
                          onClick={() =>
                            setInviteAllowedGateIds((prev) =>
                              selected ? prev.filter((id) => id !== g.id) : [...prev, g.id]
                            )
                          }
                          className={`px-2.5 py-1 rounded text-xs border cursor-pointer ${
                            selected ? 'bg-white text-black border-white font-semibold' : 'border-white/15 text-neutral-300'
                          }`}
                        >
                          {g.name}
                        </button>
                      );
                    })}
                </div>
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={invitingAgent || !invitePrimaryGateId}
                className="inline-flex items-center gap-2 rounded-md bg-white px-4 py-2 text-xs font-semibold text-black hover:bg-neutral-200 disabled:opacity-40 cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" />
                {invitingAgent ? 'Envoi…' : 'Envoyer l’invitation sécurisée'}
              </button>
            </div>

            {lastGeneratedInviteUrl && (
              <div className="rounded-lg border border-white/20 bg-black p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[10px] uppercase tracking-wider text-neutral-400">
                    Lien d’activation sécurisé (usage unique · 72h)
                  </p>
                  <p className="font-mono text-xs text-white truncate mt-0.5">{lastGeneratedInviteUrl}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(lastGeneratedInviteUrl);
                    showToast('Lien copié dans le presse-papiers.', 'success');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md bg-white px-3 py-1.5 text-xs font-semibold text-black shrink-0 cursor-pointer"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copier
                </button>
              </div>
            )}
          </form>

          {/* Affectations actives & historiques */}
          <div className="rounded-xl border border-white/10 bg-[#0c0c0c] overflow-x-auto">
            <div className="px-4 py-3 border-b border-white/10 bg-white/5 flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-white">
                Agents affectés ({assignments.length})
              </h3>
            </div>
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/10 text-[10px] uppercase font-mono text-neutral-400">
                  <th className="py-3 px-4">Agent</th>
                  <th className="py-3 px-4">Événement &amp; Porte</th>
                  <th className="py-3 px-4">Appareil lié</th>
                  <th className="py-3 px-4">Statut</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {assignments.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-neutral-500">
                      Aucun agent affecté pour le moment.
                    </td>
                  </tr>
                ) : (
                  assignments.map((a) => {
                    const boundDevice = devices.find((d) => d.agent_user_id === a.agent_user_id);
                    return (
                      <tr key={a.id} className="hover:bg-white/[0.03]">
                        <td className="py-3 px-4">
                          <p className="font-semibold text-white">{a.agent_name}</p>
                          <p className="text-[11px] font-mono text-neutral-400">{a.agent_email}</p>
                        </td>
                        <td className="py-3 px-4">
                          <p className="text-white">{eventMap.get(a.event_id)?.title || a.event_id}</p>
                          <p className="text-[11px] text-neutral-400">
                            {gateMap.get(a.primary_gate_id || '')?.name || 'Porte'}
                          </p>
                        </td>
                        <td className="py-3 px-4">
                          {boundDevice ? (
                            <div className="space-y-1">
                              <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400">
                                <Smartphone className="h-3 w-3" />
                                {boundDevice.device_label || 'Appareil lié'}
                              </span>
                              <button
                                type="button"
                                disabled={busyId === `dev_${a.agent_user_id}`}
                                onClick={() => handleRevokeDevice(a.agent_user_id)}
                                className="block text-[10px] text-neutral-400 hover:text-white underline cursor-pointer"
                              >
                                Révoquer appareil
                              </button>
                            </div>
                          ) : (
                            <span className="text-[11px] text-neutral-500">En attente de liaison</span>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded border ${
                              a.status === 'active'
                                ? 'border-emerald-500/35 text-emerald-400'
                                : a.status === 'suspended'
                                  ? 'border-amber-500/35 text-amber-300'
                                  : 'border-white/15 text-neutral-400'
                            }`}
                          >
                            {a.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                          {a.status === 'active' ? (
                            <>
                              <button
                                type="button"
                                disabled={busyId === a.id}
                                onClick={() => handleUpdateAssignmentStatus(a.id, 'suspended')}
                                className="px-2.5 py-1 rounded border border-amber-500/30 text-[10px] text-amber-300 hover:bg-amber-500/15 cursor-pointer"
                              >
                                Suspendre
                              </button>
                              <button
                                type="button"
                                disabled={busyId === a.id}
                                onClick={() => handleUpdateAssignmentStatus(a.id, 'completed')}
                                className="px-2.5 py-1 rounded border border-white/20 text-[10px] text-white hover:bg-white hover:text-black cursor-pointer"
                              >
                                Fin de mission
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              disabled={busyId === a.id}
                              onClick={() => handleUpdateAssignmentStatus(a.id, 'active')}
                              className="px-2.5 py-1 rounded bg-white text-black text-[10px] font-semibold cursor-pointer"
                            >
                              Réactiver
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Invitations en attente */}
          {invitations.length > 0 && (
            <div className="rounded-xl border border-white/10 bg-[#0c0c0c] overflow-x-auto">
              <div className="px-4 py-3 border-b border-white/10 bg-white/5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-white">
                  Invitations ({invitations.length})
                </h3>
              </div>
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-[10px] uppercase font-mono text-neutral-400">
                    <th className="py-3 px-4">Invité</th>
                    <th className="py-3 px-4">Événement</th>
                    <th className="py-3 px-4">Expiration</th>
                    <th className="py-3 px-4">Statut</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {invitations.map((inv) => (
                    <tr key={inv.id} className="hover:bg-white/[0.03]">
                      <td className="py-3 px-4">
                        <p className="font-semibold text-white">{inv.agent_name}</p>
                        <p className="text-[11px] font-mono text-neutral-400">{inv.agent_email}</p>
                      </td>
                      <td className="py-3 px-4 text-neutral-300">
                        {eventMap.get(inv.event_id)?.title || inv.event_id}
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-neutral-400">
                        {new Date(inv.expires_at).toLocaleString('fr-FR')}
                      </td>
                      <td className="py-3 px-4 font-mono uppercase text-[10px] text-neutral-300">{inv.status}</td>
                      <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                        {inv.status !== 'accepted' && (
                          <>
                            <button
                              type="button"
                              disabled={busyId === inv.id}
                              onClick={() => handleInvitationAction(inv.id, 'resend')}
                              className="px-2.5 py-1 rounded border border-white/20 text-[10px] text-white hover:bg-white hover:text-black cursor-pointer"
                            >
                              Renvoyer
                            </button>
                            <button
                              type="button"
                              disabled={busyId === inv.id}
                              onClick={() => handleInvitationAction(inv.id, 'revoke')}
                              className="px-2.5 py-1 rounded border border-rose-500/30 text-[10px] text-rose-300 hover:bg-rose-500/15 cursor-pointer"
                            >
                              Révoquer
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 5: HISTORIQUE DES SCANS */}
      {subTab === 'logs' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={eventFilter}
                onChange={(e) => setEventFilter(e.target.value)}
                className="rounded-lg border border-white/15 bg-[#121212] px-3 py-2 text-xs text-white"
              >
                <option value="all">Tous les événements</option>
                {events.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.title}
                  </option>
                ))}
              </select>
              <select
                value={resultFilter}
                onChange={(e) => setResultFilter(e.target.value)}
                className="rounded-lg border border-white/15 bg-[#121212] px-3 py-2 text-xs text-white"
              >
                <option value="all">Tous les résultats</option>
                <option value="accepted">Accepté</option>
                <option value="already_used">Déjà utilisé</option>
                <option value="offline_conflict">Conflit hors ligne</option>
                <option value="wrong_gate">Mauvaise porte</option>
                <option value="invalid">Invalide</option>
              </select>
            </div>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 px-3 py-2 text-xs text-white hover:bg-white hover:text-black transition cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Exporter CSV
            </button>
          </div>

          <div className="rounded-xl border border-white/10 bg-[#0c0c0c] overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/10 text-[10px] uppercase font-mono text-neutral-400">
                  <th className="py-3 px-4">Horodatage</th>
                  <th className="py-3 px-4">Porte / Agent</th>
                  <th className="py-3 px-4">Billet</th>
                  <th className="py-3 px-4">Mode</th>
                  <th className="py-3 px-4">Résultat</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {filteredLogs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-neutral-500">
                      Aucun scan correspondant à ces filtres.
                    </td>
                  </tr>
                ) : (
                  (showAllLogs ? filteredLogs : filteredLogs.slice(0, 10)).map((l) => (
                    <tr key={l.id} className="hover:bg-white/[0.03]">
                      <td className="py-3 px-4 font-mono text-[11px] text-neutral-300">
                        {new Date(l.created_at).toLocaleString('fr-FR')}
                      </td>
                      <td className="py-3 px-4">
                        <p className="text-white font-semibold">{l.gate_name || '—'}</p>
                        <p className="text-[11px] text-neutral-400">{l.agent_name || '—'}</p>
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-mono text-white">{l.ticket_serial || '—'}</p>
                        <p className="text-[11px] text-neutral-400">{l.ticket_category || l.reason}</p>
                      </td>
                      <td className="py-3 px-4 font-mono text-[10px] uppercase text-neutral-400">{l.scan_mode}</td>
                      <td className="py-3 px-4">
                        <span
                          className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded border ${
                            l.result === 'accepted'
                              ? 'border-emerald-500/35 text-emerald-400'
                              : l.result === 'already_used' || l.result === 'offline_conflict'
                                ? 'border-amber-500/35 text-amber-300'
                                : 'border-rose-500/35 text-rose-400'
                          }`}
                        >
                          {l.result}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
            {!showAllLogs && filteredLogs.length > 10 && (
              <div className="border-t border-white/10 p-3 text-right">
                <button
                  type="button"
                  onClick={() => setShowAllLogs(true)}
                  className="rounded-lg border border-white/20 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white hover:text-black cursor-pointer"
                >
                  Voir tout l’historique ({filteredLogs.length}) &rarr;
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 6: RAPPORTS */}
      {subTab === 'reports' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <select
              value={eventFilter}
              onChange={(e) => setEventFilter(e.target.value)}
              className="rounded-lg border border-white/15 bg-[#121212] px-3 py-2 text-xs text-white"
            >
              <option value="all">Tous les événements</option>
              {events.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.title}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3.5 py-2 text-xs font-semibold text-black hover:bg-neutral-200 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Télécharger CSV
            </button>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl border border-white/10 bg-[#0c0c0c] p-4">
              <p className="text-[11px] text-neutral-400">Entrées validées</p>
              <p className="text-2xl font-semibold text-emerald-400 mt-1 tabular-nums">{report?.accepted ?? 0}</p>
            </div>
            <div className="rounded-xl border border-white/10 bg-[#0c0c0c] p-4">
              <p className="text-[11px] text-neutral-400">Doublons bloqués</p>
              <p className="text-2xl font-semibold text-amber-300 mt-1 tabular-nums">{report?.alreadyUsed ?? 0}</p>
            </div>
            <div className="rounded-xl border border-white/10 bg-[#0c0c0c] p-4">
              <p className="text-[11px] text-neutral-400">Conflits hors ligne</p>
              <p className="text-2xl font-semibold text-amber-300 mt-1 tabular-nums">{report?.offlineConflicts ?? 0}</p>
            </div>
            <div className="rounded-xl border border-white/10 bg-[#0c0c0c] p-4">
              <p className="text-[11px] text-neutral-400">Refus (invalide/porte)</p>
              <p className="text-2xl font-semibold text-rose-400 mt-1 tabular-nums">{report?.refused ?? 0}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-xl border border-white/10 bg-[#0c0c0c] p-5 space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-white border-b border-white/10 pb-2">
                Répartition par porte
              </h3>
              {!report?.byGate?.length ? (
                <p className="text-xs text-neutral-500 py-6 text-center">Aucune donnée.</p>
              ) : (
                <div className="space-y-2">
                  {report.byGate.map((row: any) => (
                    <div key={row.gateName} className="flex items-center justify-between text-xs py-1.5 border-b border-white/5">
                      <span className="text-white font-medium">{row.gateName}</span>
                      <span className="font-mono text-neutral-300">
                        {row.accepted} OK · {row.duplicates} doubl. · {row.refused} ref.
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-white/10 bg-[#0c0c0c] p-5 space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-white border-b border-white/10 pb-2">
                Performance par agent
              </h3>
              {!report?.byAgent?.length ? (
                <p className="text-xs text-neutral-500 py-6 text-center">Aucune donnée.</p>
              ) : (
                <div className="space-y-2">
                  {report.byAgent.map((row: any) => (
                    <div key={row.agentName} className="flex items-center justify-between text-xs py-1.5 border-b border-white/5">
                      <span className="text-white font-medium">{row.agentName}</span>
                      <span className="font-mono text-neutral-300">
                        {row.total} scans ({row.accepted} OK)
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

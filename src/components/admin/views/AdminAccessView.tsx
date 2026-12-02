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
  KeyRound,
  Plus,
  RefreshCw,
  Search,
  Send,
  Shield,
  Smartphone,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
  Users,
  X,
} from 'lucide-react';
import { getAuthHeaders } from '../../../lib/apiClient';
import { ConcertEvent } from '../../../types';
import accessMigrationSql from '../../../../supabase/migrations/20261202030000_lumareel_access_and_blackcard_system.sql?raw';
import isolatedIdentitySql from '../../../../supabase/migrations/20261202050000_lumareel_access_isolated_identity.sql?raw';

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

interface AccessAccount {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  fullName: string;
  phone?: string;
  status: 'pending_verification' | 'active' | 'suspended' | 'disabled';
  statusReason?: string | null;
  emailVerified: boolean;
  emailVerifiedAt?: string | null;
  pendingEmail?: string | null;
  activatedAt?: string | null;
  allowMultiDevice: boolean;
  lastLoginAt?: string | null;
  suspendedAt?: string | null;
  disabledAt?: string | null;
  createdAt: string;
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
  first_name?: string | null;
  last_name?: string | null;
  agent_email: string;
  agent_name: string;
  agent_phone?: string | null;
  event_id?: string | null;
  primary_gate_id?: string | null;
  allowed_gate_ids?: string[];
  custom_message?: string | null;
  status: 'created' | 'sent' | 'pending' | 'started' | 'accepted' | 'activated' | 'expired' | 'revoked';
  sent_at?: string | null;
  started_at?: string | null;
  accepted_at?: string | null;
  activated_at?: string | null;
  expires_at: string;
  created_at: string;
}

interface AccessDevice {
  id: string;
  agent_user_id: string;
  device_id: string;
  device_label?: string | null;
  platform?: string | null;
  verified_signature?: boolean;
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

interface AccessAuditEntry {
  id: string;
  actor_type: string;
  actor_email?: string | null;
  action: string;
  details?: Record<string, any>;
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

const INVITATION_STATUS_META: Record<
  AccessInvitation['status'],
  { label: string; badgeClass: string }
> = {
  created: { label: 'Invitation créée', badgeClass: 'border-white/20 text-neutral-300' },
  sent: { label: 'Invitation envoyée', badgeClass: 'border-white/30 text-white' },
  pending: { label: 'En attente d’inscription', badgeClass: 'border-white/30 text-neutral-200' },
  started: { label: 'Inscription commencée', badgeClass: 'border-amber-400/40 text-amber-300' },
  accepted: { label: 'Invitation acceptée', badgeClass: 'border-amber-400/40 text-amber-200' },
  activated: { label: 'Compte activé', badgeClass: 'border-emerald-500/40 text-emerald-400' },
  expired: { label: 'Invitation expirée', badgeClass: 'border-neutral-600 text-neutral-500' },
  revoked: { label: 'Invitation révoquée', badgeClass: 'border-rose-500/40 text-rose-400' },
};

const ACCOUNT_STATUS_META: Record<
  AccessAccount['status'],
  { label: string; badgeClass: string }
> = {
  pending_verification: { label: 'Email à vérifier', badgeClass: 'border-amber-400/40 text-amber-300' },
  active: { label: 'Compte actif', badgeClass: 'border-emerald-500/40 text-emerald-400' },
  suspended: { label: 'Compte suspendu', badgeClass: 'border-amber-500/45 text-amber-300' },
  disabled: { label: 'Compte désactivé', badgeClass: 'border-rose-500/45 text-rose-400' },
};

const AUDIT_LABELS: Record<string, string> = {
  invitation_created: 'Invitation envoyée',
  invitation_resent: 'Invitation renvoyée',
  invitation_revoked: 'Invitation révoquée',
  invitation_started: 'Lien d’invitation ouvert',
  account_created_pending_verification: 'Compte créé (email à confirmer)',
  account_activated: 'Email vérifié · Compte activé',
  email_change_verified: 'Nouvel email confirmé',
  verification_email_resent: 'Email de confirmation renvoyé',
  login_success: 'Connexion agent ACCESS',
  login_failed: 'Échec de connexion ACCESS',
  logout: 'Déconnexion agent',
  password_reset_requested: 'Demande réinitialisation mot de passe',
  password_reset_completed: 'Mot de passe réinitialisé',
  profile_updated: 'Profil agent modifié',
  device_bound: 'Appareil associé',
  device_and_sessions_revoked: 'Appareil & sessions révoqués',
  account_status_updated: 'Statut compte modifié',
  mission_assigned: 'Mission attribuée',
};

export const AdminAccessView: React.FC<AdminAccessViewProps> = ({
  events,
  showToast,
  onOpenAgentApp,
}) => {
  const [subTab, setSubTab] = useState<AccessSubTab>('overview');
  const [loading, setLoading] = useState(true);
  const [migrationRequired, setMigrationRequired] = useState(false);
  const [identityMigrationRequired, setIdentityMigrationRequired] = useState(false);

  const [stats, setStats] = useState({
    totalGates: 0,
    activeGates: 0,
    activeAgents: 0,
    totalAccounts: 0,
    activeAccounts: 0,
    pendingVerificationAccounts: 0,
    suspendedAccounts: 0,
    disabledAccounts: 0,
    pendingInvitations: 0,
    boundDevices: 0,
    totalScans: 0,
    acceptedScans: 0,
    duplicateScans: 0,
    offlineConflicts: 0,
    refusedScans: 0,
  });
  const [gates, setGates] = useState<AccessGate[]>([]);
  const [accounts, setAccounts] = useState<AccessAccount[]>([]);
  const [assignments, setAssignments] = useState<AccessAssignment[]>([]);
  const [invitations, setInvitations] = useState<AccessInvitation[]>([]);
  const [devices, setDevices] = useState<AccessDevice[]>([]);
  const [logs, setLogs] = useState<AccessScanLog[]>([]);
  const [auditLogs, setAuditLogs] = useState<AccessAuditEntry[]>([]);
  const [report, setReport] = useState<any>(null);

  // Filters
  const [eventFilter, setEventFilter] = useState<string>('all');
  const [resultFilter, setResultFilter] = useState<string>('all');
  const [showAllLogs, setShowAllLogs] = useState(false);
  const [agentSearch, setAgentSearch] = useState('');
  const [accountStatusFilter, setAccountStatusFilter] = useState<string>('all');
  const [inviteStatusFilter, setInviteStatusFilter] = useState<string>('all');

  // Create Gate form
  const [gateEventId, setGateEventId] = useState<string>(events[0]?.id || '');
  const [gateName, setGateName] = useState('');
  const [gateType, setGateType] = useState('standard');
  const [gateCategories, setGateCategories] = useState<string[]>([]);
  const [gateOfflineEnabled, setGateOfflineEnabled] = useState(true);
  const [creatingGate, setCreatingGate] = useState(false);
  const [confirmDeleteGateId, setConfirmDeleteGateId] = useState<string | null>(null);

  // Invite Agent modal/form
  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [inviteFirstName, setInviteFirstName] = useState('');
  const [inviteLastName, setInviteLastName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [invitePhone, setInvitePhone] = useState('');
  const [inviteEventId, setInviteEventId] = useState<string>('');
  const [invitePrimaryGateId, setInvitePrimaryGateId] = useState('');
  const [inviteAllowedGateIds, setInviteAllowedGateIds] = useState<string[]>([]);
  const [inviteCustomMessage, setInviteCustomMessage] = useState('');
  const [invitingAgent, setInvitingAgent] = useState(false);
  const [lastGeneratedInviteUrl, setLastGeneratedInviteUrl] = useState<string | null>(null);

  // Assign existing account modal
  const [assignAccountTarget, setAssignAccountTarget] = useState<AccessAccount | null>(null);
  const [assignEventId, setAssignEventId] = useState<string>(events[0]?.id || '');
  const [assignPrimaryGateId, setAssignPrimaryGateId] = useState('');
  const [assignAllowedGateIds, setAssignAllowedGateIds] = useState<string[]>([]);
  const [assignSubmitting, setAssignSubmitting] = useState(false);

  // Busy actions & SQL preview
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedSql, setCopiedSql] = useState(false);
  const [showSqlPreview, setShowSqlPreview] = useState(false);

  useEffect(() => {
    if (!gateEventId && events[0]?.id) setGateEventId(events[0].id);
    if (!assignEventId && events[0]?.id) setAssignEventId(events[0].id);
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
      setIdentityMigrationRequired(Boolean(data.identityMigrationRequired));
      setStats((prev) => ({ ...prev, ...(data.stats || {}) }));
      setGates(data.gates || []);
      setAccounts(data.accounts || []);
      setAssignments(data.assignments || []);
      setInvitations(data.invitations || []);
      setDevices(data.devices || []);
      setLogs(data.recentLogs || []);
      setAuditLogs(data.auditLogs || []);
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
    () => (inviteEventId ? gates.filter((g) => g.eventId === inviteEventId && g.isActive) : []),
    [gates, inviteEventId]
  );
  const gatesForAssignEvent = useMemo(
    () => (assignEventId ? gates.filter((g) => g.eventId === assignEventId && g.isActive) : []),
    [gates, assignEventId]
  );

  const filteredLogs = useMemo(() => {
    return logs.filter((l) => {
      if (eventFilter !== 'all' && l.event_id !== eventFilter) return false;
      if (resultFilter !== 'all' && l.result !== resultFilter) return false;
      return true;
    });
  }, [logs, eventFilter, resultFilter]);

  const filteredAccounts = useMemo(() => {
    const q = agentSearch.trim().toLowerCase();
    return accounts.filter((a) => {
      if (accountStatusFilter !== 'all' && a.status !== accountStatusFilter) return false;
      if (!q) return true;
      return (
        a.fullName.toLowerCase().includes(q) ||
        a.email.toLowerCase().includes(q) ||
        (a.phone || '').toLowerCase().includes(q)
      );
    });
  }, [accounts, agentSearch, accountStatusFilter]);

  const filteredInvitations = useMemo(() => {
    const q = agentSearch.trim().toLowerCase();
    return invitations.filter((inv) => {
      if (inviteStatusFilter !== 'all' && inv.status !== inviteStatusFilter) return false;
      if (!q) return true;
      return (
        (inv.agent_name || '').toLowerCase().includes(q) ||
        (inv.agent_email || '').toLowerCase().includes(q)
      );
    });
  }, [invitations, agentSearch, inviteStatusFilter]);

  const activeSqlScript = useMemo(() => {
    if (migrationRequired && identityMigrationRequired) {
      return `${accessMigrationSql}\n\n-- =====================================================================\n-- ISOLATED ACCESS IDENTITY\n-- =====================================================================\n\n${isolatedIdentitySql}`;
    }
    return identityMigrationRequired ? isolatedIdentitySql : accessMigrationSql;
  }, [migrationRequired, identityMigrationRequired]);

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
    if (!inviteFirstName.trim() || !inviteLastName.trim() || !inviteEmail.trim()) {
      showToast('Renseignez le prénom, le nom et l’adresse email.', 'error');
      return;
    }
    if (inviteEventId && !invitePrimaryGateId) {
      showToast('Sélectionnez une porte principale pour l’événement choisi, ou laissez sans mission.', 'error');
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
          firstName: inviteFirstName.trim(),
          lastName: inviteLastName.trim(),
          email: inviteEmail.trim().toLowerCase(),
          phone: invitePhone.trim() || undefined,
          eventId: inviteEventId || undefined,
          primaryGateId: invitePrimaryGateId || undefined,
          allowedGateIds: invitePrimaryGateId
            ? Array.from(new Set([invitePrimaryGateId, ...inviteAllowedGateIds]))
            : [],
          customMessage: inviteCustomMessage.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => null);
      if (data?.migrationRequired) setMigrationRequired(true);
      if (data?.identityMigrationRequired) setIdentityMigrationRequired(true);
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Invitation impossible.');

      if (data.inviteUrl) {
        setLastGeneratedInviteUrl(data.inviteUrl);
      }
      setInviteFirstName('');
      setInviteLastName('');
      setInviteEmail('');
      setInvitePhone('');
      setInviteEventId('');
      setInvitePrimaryGateId('');
      setInviteAllowedGateIds([]);
      setInviteCustomMessage('');
      setInviteModalOpen(false);
      setSubTab('agents');
      showToast(
        data.mode === 'assigned_existing'
          ? 'Agent ACCESS existant affecté à l’événement.'
          : data.emailSent
            ? 'Invitation LUMARÉEL ACCESS envoyée par email.'
            : 'Invitation créée (copiez le lien sécurisé affiché ci-dessous).',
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
      showToast(
        action === 'resend' ? 'Nouvelle invitation générée (ancien lien invalidé).' : 'Invitation révoquée.',
        'success'
      );
      await fetchOverview(true);
    } catch (err: any) {
      showToast(err?.message || 'Erreur sur invitation.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleAccountStatusChange = async (
    account: AccessAccount,
    patch: { status?: 'active' | 'suspended' | 'disabled'; reason?: string; allowMultiDevice?: boolean }
  ) => {
    try {
      setBusyId(`acc_${account.id}`);
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' }, { requireAdminKey: true });
      const res = await fetch(`/api/access/accounts/${encodeURIComponent(account.id)}/status`, {
        method: 'PATCH',
        credentials: 'include',
        headers,
        body: JSON.stringify(patch),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Mise à jour du compte impossible.');
      showToast(
        patch.status === 'suspended'
          ? 'Compte ACCESS suspendu et sessions révoquées.'
          : patch.status === 'disabled'
            ? 'Compte ACCESS désactivé (historique conservé).'
            : patch.status === 'active'
              ? 'Compte ACCESS réactivé.'
              : 'Paramètre du compte mis à jour.',
        'success'
      );
      await fetchOverview(true);
    } catch (err: any) {
      showToast(err?.message || 'Erreur sur le compte agent.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleAssignAccountSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignAccountTarget || !assignEventId || !assignPrimaryGateId) {
      showToast('Sélectionnez un événement et une porte principale.', 'error');
      return;
    }
    try {
      setAssignSubmitting(true);
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' }, { requireAdminKey: true });
      const res = await fetch(`/api/access/accounts/${encodeURIComponent(assignAccountTarget.id)}/assign`, {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({
          eventId: assignEventId,
          primaryGateId: assignPrimaryGateId,
          allowedGateIds: Array.from(new Set([assignPrimaryGateId, ...assignAllowedGateIds])),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Affectation impossible.');
      setAssignAccountTarget(null);
      setAssignPrimaryGateId('');
      setAssignAllowedGateIds([]);
      showToast(`Mission attribuée à ${assignAccountTarget.fullName}.`, 'success');
      await fetchOverview(true);
    } catch (err: any) {
      showToast(err?.message || 'Erreur lors de l’affectation.', 'error');
    } finally {
      setAssignSubmitting(false);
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
        body: JSON.stringify({ reason: 'Réinitialisation appareil & sessions par administrateur' }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Révocation appareil impossible.');
      showToast('Appareil et sessions révoqués. L’agent devra se reconnecter.', 'success');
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

  const needsAnyMigration = migrationRequired || identityMigrationRequired;

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-5">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-neutral-400">
            Pilotage · Identité isolée &amp; contrôle terrain
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-white">LUMARÉEL ACCESS</h1>
          <p className="text-sm text-[#a3a3a3]">
            Comptes agents indépendants, invitations sécurisées, portes par événement et suivi des scans.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setInviteModalOpen(true)}
            className="inline-flex items-center gap-2 rounded-md bg-white px-3.5 py-2 text-xs font-bold uppercase tracking-wider text-black hover:bg-neutral-200 transition cursor-pointer"
          >
            <UserPlus className="h-3.5 w-3.5" />
            Inviter un agent
          </button>
          <button
            type="button"
            onClick={onOpenAgentApp}
            className="inline-flex items-center gap-2 rounded-md border border-white/20 bg-[#121212] px-3.5 py-2 text-xs font-medium text-white hover:border-white/40 hover:bg-[#1a1a1a] transition cursor-pointer"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            App Agent (/access)
          </button>
          <button
            type="button"
            onClick={() => fetchOverview(false)}
            className="inline-flex items-center gap-2 rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-xs font-medium text-white hover:border-white/30 hover:bg-[#1a1a1a] transition cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Actualiser
          </button>
        </div>
      </div>

      {/* Migration banner if SQL tables aren't applied yet */}
      {needsAnyMigration && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <AlertTriangle className="h-5 w-5 text-amber-300 shrink-0 mt-0.5" />
              <div className="text-xs text-amber-100/90 space-y-1">
                <p className="font-semibold uppercase tracking-wider text-amber-200">
                  {migrationRequired
                    ? 'Initialisation SQL Supabase requise (tables LUMARÉEL ACCESS manquantes)'
                    : 'Migration SQL d’identité isolée LUMARÉEL ACCESS requise (access_accounts / access_sessions)'}
                </p>
                <p>
                  Copiez le script SQL ci-dessous, collez-le dans <strong>Supabase → SQL Editor</strong>, cliquez sur{' '}
                  <strong>Run</strong>, puis cliquez sur <strong>Vérifier à nouveau</strong>.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(activeSqlScript);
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
              {activeSqlScript}
            </pre>
          )}
        </div>
      )}

      {/* 6 Sub-Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-white/10 pb-4">
        {([
          { id: 'overview', label: 'Vue générale', icon: Activity },
          { id: 'agents', label: 'Agents & Invitations', count: accounts.length + stats.pendingInvitations, icon: Users },
          { id: 'events', label: 'Événements', count: events.length, icon: Shield },
          { id: 'gates', label: 'Portes', count: gates.length, icon: DoorOpen },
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
              <p className="text-[11px] font-medium text-[#888]">Comptes agents ACCESS</p>
              <p className="text-2xl font-semibold text-white tabular-nums">{stats.activeAccounts}</p>
              <p className="text-[11px] text-neutral-500">
                {stats.totalAccounts} total · {stats.pendingVerificationAccounts} à vérifier
              </p>
            </div>
            <div className="rounded-xl border border-white/10 bg-[#0c0c0c] p-5 space-y-1">
              <p className="text-[11px] font-medium text-[#888]">Invitations en cours</p>
              <p className="text-2xl font-semibold text-white tabular-nums">{stats.pendingInvitations}</p>
              <p className="text-[11px] text-neutral-500">{stats.activeAgents} mission(s) active(s)</p>
            </div>
            <div className="rounded-xl border border-white/10 bg-[#0c0c0c] p-5 space-y-1">
              <p className="text-[11px] font-medium text-[#888]">Appareils liés</p>
              <p className="text-2xl font-semibold text-white tabular-nums">{stats.boundDevices}</p>
              <p className="text-[11px] text-neutral-500">
                {stats.activeGates}/{stats.totalGates} portes actives
              </p>
            </div>
            <div className="rounded-xl border border-white/10 bg-[#0c0c0c] p-5 space-y-1">
              <p className="text-[11px] font-medium text-[#888]">Scans enregistrés</p>
              <p className="text-2xl font-semibold text-white tabular-nums">{stats.totalScans}</p>
              <p className="text-[11px] text-neutral-500">
                {stats.acceptedScans} validés · {stats.duplicateScans + stats.offlineConflicts} doublons
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="rounded-xl border border-white/10 bg-[#0c0c0c] p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-white">Journal d’audit ACCESS</h2>
                <button
                  type="button"
                  onClick={() => setSubTab('agents')}
                  className="text-xs text-neutral-300 hover:text-white cursor-pointer"
                >
                  Gérer les agents &rarr;
                </button>
              </div>
              {auditLogs.length === 0 ? (
                <p className="py-8 text-center text-xs text-neutral-500">
                  Aucun événement d’identité enregistré pour le moment.
                </p>
              ) : (
                <div className="divide-y divide-white/5">
                  {auditLogs.slice(0, 8).map((entry) => (
                    <div key={entry.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="text-white font-medium truncate">
                          {AUDIT_LABELS[entry.action] || entry.action}
                        </p>
                        <p className="text-[11px] text-neutral-500 truncate">
                          {entry.actor_email || entry.actor_type} · {new Date(entry.created_at).toLocaleString('fr-FR')}
                        </p>
                      </div>
                      <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded border border-white/15 text-neutral-400 shrink-0">
                        {entry.actor_type}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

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
          </div>
        </div>
      )}

      {/* TAB 2: AGENTS & INVITATIONS (ISOLATED IDENTITY LIFECYCLE) */}
      {subTab === 'agents' && (
        <div className="space-y-6">
          {/* Last generated secure invitation link banner */}
          {lastGeneratedInviteUrl && (
            <div className="rounded-xl border border-white/25 bg-[#101010] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                  Lien personnel d’inscription LUMARÉEL ACCESS (usage unique · valable 72h)
                </p>
                <p className="font-mono text-xs text-white truncate mt-1">{lastGeneratedInviteUrl}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(lastGeneratedInviteUrl);
                    showToast('Lien d’invitation copié.', 'success');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md bg-white px-3 py-1.5 text-xs font-semibold text-black cursor-pointer"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copier
                </button>
                <button
                  type="button"
                  onClick={() => setLastGeneratedInviteUrl(null)}
                  className="p-1.5 rounded border border-white/15 text-neutral-400 hover:text-white cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Toolbar: Search + Invite CTA */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="h-3.5 w-3.5 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={agentSearch}
                onChange={(e) => setAgentSearch(e.target.value)}
                placeholder="Rechercher un agent ou une invitation (nom, email)..."
                className="w-full rounded-lg border border-white/15 bg-[#111] pl-9 pr-3 py-2 text-xs text-white placeholder-neutral-500"
              />
            </div>
            <button
              type="button"
              onClick={() => setInviteModalOpen(true)}
              className="inline-flex items-center justify-center gap-2 rounded-md bg-white px-4 py-2 text-xs font-bold uppercase tracking-wider text-black hover:bg-neutral-200 transition cursor-pointer"
            >
              <UserPlus className="h-3.5 w-3.5" />
              Inviter un agent
            </button>
          </div>

          {/* 1. COMPTES AGENTS LUMARÉEL ACCESS (ISOLÉS) */}
          <div className="rounded-xl border border-white/10 bg-[#0c0c0c] overflow-x-auto">
            <div className="px-4 py-3 border-b border-white/10 bg-white/5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-white">
                  Comptes agents LUMARÉEL ACCESS ({filteredAccounts.length})
                </h3>
                <p className="text-[11px] text-neutral-400">
                  Identités strictement indépendantes des comptes clients LUMARÉEL.
                </p>
              </div>
              <select
                value={accountStatusFilter}
                onChange={(e) => setAccountStatusFilter(e.target.value)}
                className="rounded-md border border-white/15 bg-[#141414] px-2.5 py-1.5 text-xs text-white"
              >
                <option value="all">Tous les statuts</option>
                <option value="active">Actifs</option>
                <option value="pending_verification">Email à vérifier</option>
                <option value="suspended">Suspendus</option>
                <option value="disabled">Désactivés</option>
              </select>
            </div>
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/10 text-[10px] uppercase font-mono text-neutral-400">
                  <th className="py-3 px-4">Agent</th>
                  <th className="py-3 px-4">Statut &amp; Email</th>
                  <th className="py-3 px-4">Appareil &amp; Activité</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {filteredAccounts.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-neutral-500">
                      Aucun compte agent ACCESS enregistré. Cliquez sur « Inviter un agent » pour démarrer.
                    </td>
                  </tr>
                ) : (
                  filteredAccounts.map((acc) => {
                    const meta = ACCOUNT_STATUS_META[acc.status];
                    const boundDevice = devices.find((d) => d.agent_user_id === acc.id);
                    const accAssignmentsCount = assignments.filter(
                      (a) => a.agent_user_id === acc.id && a.status === 'active'
                    ).length;

                    return (
                      <tr key={acc.id} className="hover:bg-white/[0.03]">
                        <td className="py-3 px-4">
                          <p className="font-semibold text-white">{acc.fullName}</p>
                          <p className="text-[11px] font-mono text-neutral-400">{acc.email}</p>
                          {acc.phone && <p className="text-[11px] text-neutral-500">{acc.phone}</p>}
                        </td>
                        <td className="py-3 px-4 space-y-1">
                          <span className={`inline-block text-[10px] font-bold uppercase px-2 py-0.5 rounded border ${meta.badgeClass}`}>
                            {meta.label}
                          </span>
                          <p className="text-[11px] text-neutral-400">
                            {acc.emailVerified
                              ? `Email confirmé${acc.emailVerifiedAt ? ` le ${new Date(acc.emailVerifiedAt).toLocaleDateString('fr-FR')}` : ''}`
                              : 'En attente de confirmation email'}
                          </p>
                          <p className="text-[10px] text-neutral-500">
                            {accAssignmentsCount} mission(s) active(s)
                          </p>
                        </td>
                        <td className="py-3 px-4 space-y-1">
                          {boundDevice ? (
                            <div>
                              <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400">
                                <Smartphone className="h-3 w-3" />
                                {boundDevice.device_label || 'Appareil lié'}
                              </span>
                              <button
                                type="button"
                                disabled={busyId === `dev_${acc.id}`}
                                onClick={() => handleRevokeDevice(acc.id)}
                                className="block text-[10px] text-neutral-400 hover:text-white underline cursor-pointer mt-0.5"
                              >
                                Révoquer appareil &amp; sessions
                              </button>
                            </div>
                          ) : (
                            <span className="text-[11px] text-neutral-500">Aucun appareil lié</span>
                          )}
                          <p className="text-[10px] text-neutral-500">
                            Dernière connexion :{' '}
                            {acc.lastLoginAt ? new Date(acc.lastLoginAt).toLocaleString('fr-FR') : 'Jamais'}
                          </p>
                        </td>
                        <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                          {acc.status === 'active' && (
                            <button
                              type="button"
                              onClick={() => {
                                setAssignAccountTarget(acc);
                                setAssignPrimaryGateId('');
                                setAssignAllowedGateIds([]);
                              }}
                              className="px-2.5 py-1 rounded bg-white text-black text-[10px] font-semibold hover:bg-neutral-200 cursor-pointer"
                            >
                              Affecter mission
                            </button>
                          )}
                          {acc.status === 'active' && (
                            <button
                              type="button"
                              disabled={busyId === `acc_${acc.id}`}
                              onClick={() =>
                                handleAccountStatusChange(acc, {
                                  status: 'suspended',
                                  reason: 'Suspension administrative',
                                })
                              }
                              className="px-2.5 py-1 rounded border border-amber-500/35 text-[10px] text-amber-300 hover:bg-amber-500/15 cursor-pointer"
                            >
                              Suspendre
                            </button>
                          )}
                          {(acc.status === 'suspended' || acc.status === 'disabled') && (
                            <button
                              type="button"
                              disabled={busyId === `acc_${acc.id}`}
                              onClick={() => handleAccountStatusChange(acc, { status: 'active' })}
                              className="px-2.5 py-1 rounded border border-emerald-500/40 text-[10px] text-emerald-300 hover:bg-emerald-500/15 cursor-pointer"
                            >
                              Réactiver
                            </button>
                          )}
                          {acc.status !== 'disabled' && (
                            <button
                              type="button"
                              disabled={busyId === `acc_${acc.id}`}
                              onClick={() =>
                                handleAccountStatusChange(acc, {
                                  status: 'disabled',
                                  reason: 'Compte désactivé par l’administration',
                                })
                              }
                              className="px-2.5 py-1 rounded border border-rose-500/35 text-[10px] text-rose-300 hover:bg-rose-500/15 cursor-pointer"
                            >
                              Désactiver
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

          {/* 2. SUIVI DES INVITATIONS (8 STATUTS OFFICIELS) */}
          <div className="rounded-xl border border-white/10 bg-[#0c0c0c] overflow-x-auto">
            <div className="px-4 py-3 border-b border-white/10 bg-white/5 flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-white">
                Suivi des invitations ({filteredInvitations.length})
              </h3>
              <select
                value={inviteStatusFilter}
                onChange={(e) => setInviteStatusFilter(e.target.value)}
                className="rounded-md border border-white/15 bg-[#141414] px-2.5 py-1.5 text-xs text-white"
              >
                <option value="all">Tous les statuts</option>
                {Object.entries(INVITATION_STATUS_META).map(([key, meta]) => (
                  <option key={key} value={key}>
                    {meta.label}
                  </option>
                ))}
              </select>
            </div>
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/10 text-[10px] uppercase font-mono text-neutral-400">
                  <th className="py-3 px-4">Invité</th>
                  <th className="py-3 px-4">Mission pré-associée</th>
                  <th className="py-3 px-4">Envoi / Expiration</th>
                  <th className="py-3 px-4">Statut</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {filteredInvitations.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-neutral-500">
                      Aucune invitation enregistrée.
                    </td>
                  </tr>
                ) : (
                  filteredInvitations.map((inv) => {
                    const meta = INVITATION_STATUS_META[inv.status] || {
                      label: inv.status,
                      badgeClass: 'border-white/15 text-neutral-300',
                    };
                    const canManage = inv.status !== 'accepted' && inv.status !== 'activated';
                    return (
                      <tr key={inv.id} className="hover:bg-white/[0.03]">
                        <td className="py-3 px-4">
                          <p className="font-semibold text-white">{inv.agent_name}</p>
                          <p className="text-[11px] font-mono text-neutral-400">{inv.agent_email}</p>
                        </td>
                        <td className="py-3 px-4 text-neutral-300">
                          {inv.event_id ? (
                            <div>
                              <p>{eventMap.get(inv.event_id)?.title || inv.event_id}</p>
                              {inv.primary_gate_id && (
                                <p className="text-[11px] text-neutral-500">
                                  {gateMap.get(inv.primary_gate_id)?.name || 'Porte'}
                                </p>
                              )}
                            </div>
                          ) : (
                            <span className="text-neutral-500">Compte agent seul (sans mission initiale)</span>
                          )}
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px] text-neutral-400 space-y-0.5">
                          <p>Envoyée : {new Date(inv.sent_at || inv.created_at).toLocaleString('fr-FR')}</p>
                          <p>Expire : {new Date(inv.expires_at).toLocaleString('fr-FR')}</p>
                        </td>
                        <td className="py-3 px-4">
                          <span className={`inline-block text-[10px] font-bold uppercase px-2 py-0.5 rounded border ${meta.badgeClass}`}>
                            {meta.label}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                          {canManage ? (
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
                          ) : (
                            <span className="text-[11px] text-neutral-500">Finalisée</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* 3. MISSIONS / AFFECTATIONS PAR ÉVÉNEMENT */}
          <div className="rounded-xl border border-white/10 bg-[#0c0c0c] overflow-x-auto">
            <div className="px-4 py-3 border-b border-white/10 bg-white/5 flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-white">
                Missions &amp; affectations de portes ({assignments.length})
              </h3>
            </div>
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/10 text-[10px] uppercase font-mono text-neutral-400">
                  <th className="py-3 px-4">Agent</th>
                  <th className="py-3 px-4">Événement &amp; Porte</th>
                  <th className="py-3 px-4">Statut mission</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {assignments.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-neutral-500">
                      Aucune affectation de porte pour le moment.
                    </td>
                  </tr>
                ) : (
                  assignments.map((a) => (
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
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: ÉVÉNEMENTS */}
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
                        setInvitePrimaryGateId('');
                        setInviteModalOpen(true);
                      }}
                      className="rounded-md bg-white px-3 py-1.5 text-xs font-semibold text-black hover:bg-neutral-200 transition cursor-pointer"
                    >
                      Inviter un agent
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 4: PORTES */}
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

      {/* MODAL: INVITER UN AGENT LUMARÉEL ACCESS */}
      {inviteModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-xl rounded-xl border border-white/15 bg-[#0c0c0c] overflow-hidden">
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-neutral-400">
                  LUMARÉEL ACCESS · Nouvelle invitation
                </p>
                <h2 className="text-base font-semibold text-white">Inviter un agent de contrôle</h2>
              </div>
              <button
                type="button"
                onClick={() => setInviteModalOpen(false)}
                className="p-1.5 rounded border border-white/15 text-neutral-400 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleInviteAgent} className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
              <p className="text-xs text-neutral-400 leading-relaxed">
                L’agent recevra un email personnel avec un lien à usage unique (valable 72h) pour créer son compte
                LUMARÉEL ACCESS indépendant, choisir son propre mot de passe et confirmer son adresse email.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-[11px] text-neutral-300 mb-1">Prénom *</label>
                  <input
                    type="text"
                    required
                    value={inviteFirstName}
                    onChange={(e) => setInviteFirstName(e.target.value)}
                    placeholder="Ex: Franck"
                    className="w-full rounded-lg border border-white/15 bg-[#141414] px-3 py-2.5 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-neutral-300 mb-1">Nom *</label>
                  <input
                    type="text"
                    required
                    value={inviteLastName}
                    onChange={(e) => setInviteLastName(e.target.value)}
                    placeholder="Ex: Kouassi"
                    className="w-full rounded-lg border border-white/15 bg-[#141414] px-3 py-2.5 text-xs text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-[11px] text-neutral-300 mb-1">Adresse email *</label>
                  <input
                    type="email"
                    required
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="agent@domaine.com"
                    className="w-full rounded-lg border border-white/15 bg-[#141414] px-3 py-2.5 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-neutral-300 mb-1">Téléphone (facultatif)</label>
                  <input
                    type="tel"
                    value={invitePhone}
                    onChange={(e) => setInvitePhone(e.target.value)}
                    placeholder="+225 07..."
                    className="w-full rounded-lg border border-white/15 bg-[#141414] px-3 py-2.5 text-xs text-white"
                  />
                </div>
              </div>

              <div className="border-t border-white/10 pt-3.5 space-y-3">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                  Pré-affectation de mission (facultative)
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-[11px] text-neutral-400 mb-1">Événement / Mission</label>
                    <select
                      value={inviteEventId}
                      onChange={(e) => {
                        setInviteEventId(e.target.value);
                        setInvitePrimaryGateId('');
                        setInviteAllowedGateIds([]);
                      }}
                      className="w-full rounded-lg border border-white/15 bg-[#141414] px-3 py-2.5 text-xs text-white"
                    >
                      <option value="">— Sans mission immédiate —</option>
                      {events.map((ev) => (
                        <option key={ev.id} value={ev.id}>
                          {ev.title} ({ev.date})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-neutral-400 mb-1">
                      Porte principale {inviteEventId ? '*' : ''}
                    </label>
                    <select
                      disabled={!inviteEventId}
                      required={Boolean(inviteEventId)}
                      value={invitePrimaryGateId}
                      onChange={(e) => setInvitePrimaryGateId(e.target.value)}
                      className="w-full rounded-lg border border-white/15 bg-[#141414] px-3 py-2.5 text-xs text-white disabled:opacity-40"
                    >
                      <option value="">— Choisir une porte —</option>
                      {gatesForInviteEvent.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {inviteEventId && gatesForInviteEvent.length === 0 && (
                  <p className="text-[11px] text-amber-300">
                    Cet événement n’a pas encore de porte active. Créez-en une dans « Portes » ou invitez sans mission.
                  </p>
                )}

                {gatesForInviteEvent.length > 1 && invitePrimaryGateId && (
                  <div className="space-y-1.5">
                    <p className="text-[11px] text-neutral-400">Portes secondaires autorisées :</p>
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
              </div>

              <div>
                <label className="block text-[11px] text-neutral-300 mb-1">Message personnalisé (facultatif)</label>
                <textarea
                  rows={2}
                  value={inviteCustomMessage}
                  onChange={(e) => setInviteCustomMessage(e.target.value)}
                  placeholder="Consigne d’accueil ou précision pour l’agent..."
                  className="w-full rounded-lg border border-white/15 bg-[#141414] px-3 py-2 text-xs text-white placeholder-neutral-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setInviteModalOpen(false)}
                  className="rounded-md border border-white/15 px-3.5 py-2 text-xs text-neutral-300 hover:text-white cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={invitingAgent}
                  className="inline-flex items-center gap-2 rounded-md bg-white px-4 py-2 text-xs font-bold uppercase tracking-wider text-black hover:bg-neutral-200 disabled:opacity-40 cursor-pointer"
                >
                  <Send className="h-3.5 w-3.5" />
                  {invitingAgent ? 'Envoi…' : 'Envoyer l’invitation'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: AFFECTER UNE MISSION À UN COMPTE AGENT EXISTANT */}
      {assignAccountTarget && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl border border-white/15 bg-[#0c0c0c] overflow-hidden">
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-neutral-400">
                  Affectation mission
                </p>
                <h2 className="text-sm font-semibold text-white">{assignAccountTarget.fullName}</h2>
              </div>
              <button
                type="button"
                onClick={() => setAssignAccountTarget(null)}
                className="p-1.5 rounded border border-white/15 text-neutral-400 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleAssignAccountSubmit} className="p-5 space-y-4">
              <div>
                <label className="block text-[11px] text-neutral-300 mb-1">Événement *</label>
                <select
                  required
                  value={assignEventId}
                  onChange={(e) => {
                    setAssignEventId(e.target.value);
                    setAssignPrimaryGateId('');
                    setAssignAllowedGateIds([]);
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
                <label className="block text-[11px] text-neutral-300 mb-1">Porte principale *</label>
                <select
                  required
                  value={assignPrimaryGateId}
                  onChange={(e) => setAssignPrimaryGateId(e.target.value)}
                  className="w-full rounded-lg border border-white/15 bg-[#141414] px-3 py-2 text-xs text-white"
                >
                  <option value="">— Sélectionner une porte active —</option>
                  {gatesForAssignEvent.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </div>
              {gatesForAssignEvent.length > 1 && assignPrimaryGateId && (
                <div className="space-y-1.5">
                  <p className="text-[11px] text-neutral-400">Portes secondaires :</p>
                  <div className="flex flex-wrap gap-2">
                    {gatesForAssignEvent
                      .filter((g) => g.id !== assignPrimaryGateId)
                      .map((g) => {
                        const selected = assignAllowedGateIds.includes(g.id);
                        return (
                          <button
                            key={g.id}
                            type="button"
                            onClick={() =>
                              setAssignAllowedGateIds((prev) =>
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
              <div className="flex justify-end gap-2 pt-2 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setAssignAccountTarget(null)}
                  className="rounded-md border border-white/15 px-3 py-1.5 text-xs text-neutral-300 cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={assignSubmitting || !assignPrimaryGateId}
                  className="rounded-md bg-white px-4 py-1.5 text-xs font-semibold text-black disabled:opacity-40 cursor-pointer"
                >
                  {assignSubmitting ? 'Attribution…' : 'Attribuer la mission'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

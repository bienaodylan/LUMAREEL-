import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Edit3,
  Gift,
  History,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Search,
  ShieldAlert,
  Sliders,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetchJson, emitStoreSync } from '../../../lib/apiClient';

export interface AdminLoyaltyKpis {
  totalDistributed: number;
  totalRedeemed: number;
  pointsInCirculation: number;
  rewardedMembersCount: number;
  popularRewards: Array<{
    id: string;
    title: string;
    pointsCost: number;
    redeemedCount: number;
    stockLimit: number | null;
  }>;
  anomaliesCount: number;
  referralConversionRate: number;
  totalRedemptions: number;
  totalFlashClaims: number;
}

export interface AdminLoyaltyRuleRow {
  key: string;
  label: string;
  description: string;
  points: number;
  validationTrigger: string;
  maxPerUser: number | null;
  dailyLimit?: number | null;
  isActive: boolean;
}

export interface AdminLoyaltyRewardRow {
  id: string;
  code?: string;
  title: string;
  description: string;
  benefitLabel: string;
  category?: string;
  pointsCost: number;
  stockLimit: number | null;
  redeemedCount: number;
  maxPerUser?: number | null;
  coverUrl: string;
  conditions: string;
  deliveryInstructions?: string;
  startsAt?: string | null;
  endsAt?: string | null;
  status?: 'draft' | 'published' | 'paused' | 'deleted';
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
}

export interface AdminLoyaltyRedemptionRow {
  id: string;
  userKey: string;
  userName?: string;
  rewardId: string;
  rewardTitle: string;
  pointsCost: number;
  voucherCode: string;
  status: string;
  createdAt: string;
}

export interface AdminLoyaltyTxRow {
  id: string;
  userKey: string;
  points: number;
  reason: string;
  source: string;
  actionType?: string;
  transactionType: string;
  triggerRef?: string | null;
  idempotencyKey?: string;
  status?: string;
  createdBy?: string | null;
  createdAt: string;
}

export interface AdminLoyaltyPolicy {
  pointsExpire: boolean;
  expirationMonths: number | null;
  cashConvertible: boolean;
  transferable: boolean;
  autoReverseOnRefund: boolean;
  updatedAt?: string;
}

export interface AdminLoyaltySecurityReport {
  anomaliesCount: number;
  anomalies: Array<{
    id: string;
    type: string;
    severity?: string;
    userEmail?: string;
    description: string;
    createdAt: string;
  }>;
  driftedAccounts: Array<{
    email: string;
    ledgerBalance: number;
    materializedBalance: number;
    drift: number;
  }>;
  recentAdjustments: AdminLoyaltyTxRow[];
}

interface MemberHistoryData {
  profile: { name?: string; email?: string; referralCode?: string } | null;
  balance: number;
  earned: number;
  used: number;
  transactions: AdminLoyaltyTxRow[];
  redemptions: AdminLoyaltyRedemptionRow[];
  flashClaims: Array<{ id: string; flashSaleId: string; claimCode: string; pointsSpent?: number; createdAt: string }>;
  referrals: Array<{ id: string; referrerEmail: string; refereeEmail: string; status: string; rewardPoints: number; createdAt: string }>;
}

interface AdminRewardsGovernancePanelProps {
  mode: 'dashboard' | 'rules_policy' | 'rewards_catalog' | 'security_audit';
  kpis: AdminLoyaltyKpis | null;
  rules: AdminLoyaltyRuleRow[];
  setRules: React.Dispatch<React.SetStateAction<AdminLoyaltyRuleRow[]>>;
  rewards: AdminLoyaltyRewardRow[];
  redemptions: AdminLoyaltyRedemptionRow[];
  transactions: AdminLoyaltyTxRow[];
  policy: AdminLoyaltyPolicy;
  setPolicy: React.Dispatch<React.SetStateAction<AdminLoyaltyPolicy>>;
  securityReport: AdminLoyaltySecurityReport | null;
  members: Array<{
    email: string;
    name: string;
    balance: number;
    totalEarned?: number;
    earned?: number;
    referralsCount: number;
    validatedReferrals: number;
  }>;
  onRefresh: () => Promise<void>;
  showToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

const formatDateShort = (iso?: string | null): string => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('fr-FR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

export const AdminRewardsGovernancePanel: React.FC<AdminRewardsGovernancePanelProps> = ({
  mode,
  kpis,
  rules,
  setRules,
  rewards,
  redemptions,
  transactions,
  policy,
  setPolicy,
  securityReport,
  members,
  onRefresh,
  showToast,
}) => {
  const [savingKey, setSavingKey] = useState<string | null>(null);

  // Create rule form
  const [newRuleKey, setNewRuleKey] = useState('');
  const [newRuleLabel, setNewRuleLabel] = useState('');
  const [newRuleDesc, setNewRuleDesc] = useState('');
  const [newRulePoints, setNewRulePoints] = useState('25');
  const [newRuleMaxPerUser, setNewRuleMaxPerUser] = useState('1');
  const [newRuleDailyLimit, setNewRuleDailyLimit] = useState('');

  // Reward CRUD form
  const [editingRewardId, setEditingRewardId] = useState<string | null>(null);
  const [rwTitle, setRwTitle] = useState('');
  const [rwDesc, setRwDesc] = useState('');
  const [rwBenefitLabel, setRwBenefitLabel] = useState('');
  const [rwCategory, setRwCategory] = useState('experience');
  const [rwPointsCost, setRwPointsCost] = useState('300');
  const [rwStockLimit, setRwStockLimit] = useState('50');
  const [rwMaxPerUser, setRwMaxPerUser] = useState('1');
  const [rwConditions, setRwConditions] = useState('');
  const [rwDelivery, setRwDelivery] = useState('');
  const [rwStatus, setRwStatus] = useState<'draft' | 'published' | 'paused'>('published');

  // Security / Member inspection & Manual adjustment
  const [inspectQuery, setInspectQuery] = useState('');
  const [selectedHistoryEmail, setSelectedHistoryEmail] = useState<string | null>(null);
  const [memberHistory, setMemberHistory] = useState<MemberHistoryData | null>(null);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const [adjEmail, setAdjEmail] = useState('');
  const [adjPoints, setAdjPoints] = useState('');
  const [adjType, setAdjType] = useState<'adjustment' | 'reversal'>('adjustment');
  const [adjReason, setAdjReason] = useState('');

  // --- Rule handlers ---
  const handleSaveRuleRow = async (rule: AdminLoyaltyRuleRow) => {
    setSavingKey(`rule_${rule.key}`);
    try {
      const res = await apiFetchJson<{ success: boolean; rule: AdminLoyaltyRuleRow }>(
        `/api/admin/loyalty/rules/${encodeURIComponent(rule.key)}`,
        {
          method: 'PUT',
          requireAdminKey: true,
          body: JSON.stringify({
            label: rule.label,
            description: rule.description,
            points: Math.max(0, Math.round(Number(rule.points) || 0)),
            maxPerUser: rule.maxPerUser,
            dailyLimit: rule.dailyLimit ?? null,
            isActive: rule.isActive,
          }),
        }
      );
      setRules((prev) => prev.map((r) => (r.key === rule.key ? res.rule : r)));
      emitStoreSync('loyalty_rule');
      showToast(`Règle « ${rule.label} » mise à jour.`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Impossible de mettre à jour cette règle.', 'error');
    } finally {
      setSavingKey(null);
    }
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRuleKey.trim() || !newRuleLabel.trim()) return;
    setSavingKey('create_rule');
    try {
      const res = await apiFetchJson<{ success: boolean; rule: AdminLoyaltyRuleRow }>(
        '/api/admin/loyalty/rules',
        {
          method: 'POST',
          requireAdminKey: true,
          body: JSON.stringify({
            key: newRuleKey.trim(),
            label: newRuleLabel.trim(),
            description: newRuleDesc.trim(),
            points: Math.max(0, Math.round(Number(newRulePoints) || 0)),
            maxPerUser: newRuleMaxPerUser.trim() ? Math.max(1, Math.round(Number(newRuleMaxPerUser))) : null,
            dailyLimit: newRuleDailyLimit.trim() ? Math.max(1, Math.round(Number(newRuleDailyLimit))) : null,
            isActive: true,
          }),
        }
      );
      setRules((prev) => [...prev, res.rule]);
      setNewRuleKey('');
      setNewRuleLabel('');
      setNewRuleDesc('');
      setNewRulePoints('25');
      setNewRuleMaxPerUser('1');
      setNewRuleDailyLimit('');
      emitStoreSync('loyalty_rule');
      showToast(`Nouvelle règle « ${res.rule.label} » créée.`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Impossible de créer cette règle.', 'error');
    } finally {
      setSavingKey(null);
    }
  };

  const handleSavePolicy = async () => {
    setSavingKey('policy');
    try {
      const res = await apiFetchJson<{ success: boolean; policy: AdminLoyaltyPolicy }>(
        '/api/admin/loyalty/policy',
        {
          method: 'PUT',
          requireAdminKey: true,
          body: JSON.stringify(policy),
        }
      );
      setPolicy(res.policy);
      emitStoreSync('loyalty_policy');
      showToast('Politique Gift Points enregistrée.', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Impossible d’enregistrer la politique.', 'error');
    } finally {
      setSavingKey(null);
    }
  };

  // --- Rewards Catalog handlers ---
  const resetRewardForm = () => {
    setEditingRewardId(null);
    setRwTitle('');
    setRwDesc('');
    setRwBenefitLabel('');
    setRwCategory('experience');
    setRwPointsCost('300');
    setRwStockLimit('50');
    setRwMaxPerUser('1');
    setRwConditions('');
    setRwDelivery('');
    setRwStatus('published');
  };

  const startEditReward = (rw: AdminLoyaltyRewardRow) => {
    setEditingRewardId(rw.id);
    setRwTitle(rw.title);
    setRwDesc(rw.description || '');
    setRwBenefitLabel(rw.benefitLabel || '');
    setRwCategory(rw.category || 'experience');
    setRwPointsCost(String(rw.pointsCost));
    setRwStockLimit(rw.stockLimit !== null && rw.stockLimit !== undefined ? String(rw.stockLimit) : '');
    setRwMaxPerUser(rw.maxPerUser !== null && rw.maxPerUser !== undefined ? String(rw.maxPerUser) : '');
    setRwConditions(rw.conditions || '');
    setRwDelivery(rw.deliveryInstructions || '');
    setRwStatus((rw.status as 'draft' | 'published' | 'paused') || (rw.isActive ? 'published' : 'paused'));
  };

  const handleSaveReward = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rwTitle.trim()) return;
    const cost = Math.max(1, Math.round(Number(rwPointsCost) || 0));
    setSavingKey('reward_form');
    try {
      const endpoint = editingRewardId
        ? `/api/admin/loyalty/rewards/${encodeURIComponent(editingRewardId)}`
        : '/api/admin/loyalty/rewards';
      const method = editingRewardId ? 'PUT' : 'POST';
      await apiFetchJson(endpoint, {
        method,
        requireAdminKey: true,
        body: JSON.stringify({
          title: rwTitle.trim(),
          description: rwDesc.trim(),
          benefitLabel: rwBenefitLabel.trim() || rwTitle.trim(),
          category: rwCategory,
          pointsCost: cost,
          stockLimit: rwStockLimit.trim() ? Math.max(1, Math.round(Number(rwStockLimit))) : null,
          maxPerUser: rwMaxPerUser.trim() ? Math.max(1, Math.round(Number(rwMaxPerUser))) : null,
          conditions: rwConditions.trim(),
          deliveryInstructions: rwDelivery.trim(),
          status: rwStatus,
          isActive: rwStatus === 'published',
        }),
      });
      resetRewardForm();
      await onRefresh();
      emitStoreSync('loyalty_reward');
      showToast(editingRewardId ? 'Récompense mise à jour.' : 'Récompense ajoutée au catalogue.', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Impossible d’enregistrer cette récompense.', 'error');
    } finally {
      setSavingKey(null);
    }
  };

  const handleToggleRewardStatus = async (rw: AdminLoyaltyRewardRow, nextStatus: 'published' | 'paused' | 'draft') => {
    setSavingKey(`rw_status_${rw.id}`);
    try {
      await apiFetchJson(`/api/admin/loyalty/rewards/${encodeURIComponent(rw.id)}/status`, {
        method: 'PATCH',
        requireAdminKey: true,
        body: JSON.stringify({ status: nextStatus }),
      });
      await onRefresh();
      emitStoreSync('loyalty_reward');
      showToast(`Statut de « ${rw.title} » mis à jour.`, 'info');
    } catch (err: any) {
      showToast(err?.message || 'Changement de statut impossible.', 'error');
    } finally {
      setSavingKey(null);
    }
  };

  const handleDeleteReward = async (rw: AdminLoyaltyRewardRow) => {
    setSavingKey(`rw_del_${rw.id}`);
    try {
      await apiFetchJson(`/api/admin/loyalty/rewards/${encodeURIComponent(rw.id)}`, {
        method: 'DELETE',
        requireAdminKey: true,
      });
      if (editingRewardId === rw.id) resetRewardForm();
      await onRefresh();
      emitStoreSync('loyalty_reward');
      showToast(`Récompense « ${rw.title} » archivée (suppression douce).`, 'info');
    } catch (err: any) {
      showToast(err?.message || 'Archivage impossible.', 'error');
    } finally {
      setSavingKey(null);
    }
  };

  // --- Security / Member History / Reconciliation / Adjustment ---
  const handleInspectMember = async (email: string) => {
    const clean = email.trim().toLowerCase();
    if (!clean) return;
    setSelectedHistoryEmail(clean);
    setAdjEmail(clean);
    setLoadingHistory(true);
    try {
      const res = await apiFetchJson<MemberHistoryData & { success: boolean }>(
        `/api/admin/loyalty/members/${encodeURIComponent(clean)}/history`,
        { requireAdminKey: true }
      );
      setMemberHistory(res);
    } catch (err: any) {
      showToast(err?.message || 'Impossible de charger le registre de ce membre.', 'error');
    } finally {
      setLoadingHistory(false);
    }
  };

  const handleReconcileAll = async () => {
    setSavingKey('reconcile');
    try {
      const res = await apiFetchJson<{ success: boolean; report?: { reconciledCount?: number; driftedCount?: number } }>(
        '/api/admin/loyalty/reconcile',
        {
          method: 'POST',
          requireAdminKey: true,
          body: JSON.stringify({}),
        }
      );
      await onRefresh();
      emitStoreSync('loyalty_reconcile');
      showToast(
        `Réconciliation terminée (${res.report?.reconciledCount ?? 0} compte(s) vérifié(s), ${res.report?.driftedCount ?? 0} écart(s) corrigé(s)).`,
        'success'
      );
    } catch (err: any) {
      showToast(err?.message || 'Réconciliation impossible.', 'error');
    } finally {
      setSavingKey(null);
    }
  };

  const handleManualAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    const pts = Math.round(Number(adjPoints));
    if (!adjEmail.trim()) {
      showToast('Indiquez l’email du membre cible.', 'error');
      return;
    }
    if (!Number.isFinite(pts) || pts === 0) {
      showToast('Indiquez un nombre de points non nul (ex: +50 ou -50).', 'error');
      return;
    }
    if (adjReason.trim().length < 5) {
      showToast('Un motif détaillé (minimum 5 caractères) est obligatoire.', 'error');
      return;
    }
    setSavingKey('adjust');
    try {
      const res = await apiFetchJson<{ success: boolean; balance: number }>(
        '/api/admin/loyalty/adjust',
        {
          method: 'POST',
          requireAdminKey: true,
          body: JSON.stringify({
            targetEmail: adjEmail.trim().toLowerCase(),
            points: pts,
            transactionType: adjType,
            reason: adjReason.trim(),
            idempotencyKey: `admin_adj:${adjEmail.trim().toLowerCase()}:${Date.now()}`,
          }),
        }
      );
      setAdjPoints('');
      setAdjReason('');
      await onRefresh();
      if (selectedHistoryEmail === adjEmail.trim().toLowerCase()) {
        await handleInspectMember(selectedHistoryEmail);
      }
      emitStoreSync('loyalty_adjust');
      showToast(
        `Régularisation enregistrée (${pts > 0 ? '+' : ''}${pts} GP · nouveau solde : ${res.balance} GP).`,
        'success'
      );
    } catch (err: any) {
      showToast(err?.message || 'Régularisation refusée.', 'error');
    } finally {
      setSavingKey(null);
    }
  };

  // ==================== MODE A : TABLEAU DE BORD ====================
  if (mode === 'dashboard') {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-4">
            <p className="text-[10px] uppercase tracking-[0.14em] text-[#8a8a8a]">Points distribués</p>
            <p className="mt-1.5 text-xl font-semibold tabular-nums text-white">
              {(kpis?.totalDistributed ?? 0).toLocaleString('fr-FR')}
            </p>
          </div>
          <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-4">
            <p className="text-[10px] uppercase tracking-[0.14em] text-[#8a8a8a]">Points échangés</p>
            <p className="mt-1.5 text-xl font-semibold tabular-nums text-white">
              {(kpis?.totalRedeemed ?? 0).toLocaleString('fr-FR')}
            </p>
          </div>
          <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-4">
            <p className="text-[10px] uppercase tracking-[0.14em] text-[#8a8a8a]">En circulation</p>
            <p className="mt-1.5 text-xl font-semibold tabular-nums text-white">
              {(kpis?.pointsInCirculation ?? 0).toLocaleString('fr-FR')}
            </p>
          </div>
          <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-4">
            <p className="text-[10px] uppercase tracking-[0.14em] text-[#8a8a8a]">Membres actifs</p>
            <p className="mt-1.5 text-xl font-semibold tabular-nums text-white">
              {(kpis?.rewardedMembersCount ?? 0).toLocaleString('fr-FR')}
            </p>
          </div>
          <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-4">
            <p className="text-[10px] uppercase tracking-[0.14em] text-[#8a8a8a]">Conv. parrainage</p>
            <p className="mt-1.5 text-xl font-semibold tabular-nums text-white">
              {kpis?.referralConversionRate ?? 0} %
            </p>
          </div>
          <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-4">
            <p className="text-[10px] uppercase tracking-[0.14em] text-[#8a8a8a]">Anomalies</p>
            <p
              className={`mt-1.5 text-xl font-semibold tabular-nums ${
                (kpis?.anomaliesCount ?? 0) > 0 ? 'text-amber-300' : 'text-emerald-400'
              }`}
            >
              {kpis?.anomaliesCount ?? 0}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Récompenses les plus populaires */}
          <div className="lg:col-span-5 rounded-lg border border-white/10 bg-[#0d0d0d] p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center gap-2">
                <Gift className="w-4 h-4 text-white" />
                <h2 className="text-sm font-semibold text-white">Récompenses les plus échangées</h2>
              </div>
              <span className="text-[11px] font-mono text-[#8a8a8a]">
                {kpis?.totalRedemptions ?? 0} échange(s)
              </span>
            </div>

            {!kpis?.popularRewards?.length ? (
              <p className="text-xs text-[#777] py-6 text-center">Aucune récompense configurée.</p>
            ) : (
              <div className="divide-y divide-white/8">
                {kpis.popularRewards.map((rw) => (
                  <div key={rw.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-white truncate">{rw.title}</p>
                      <p className="text-[11px] text-[#8a8a8a] tabular-nums">
                        {rw.pointsCost.toLocaleString('fr-FR')} GP
                        {rw.stockLimit ? ` · stock ${rw.stockLimit}` : ''}
                      </p>
                    </div>
                    <span className="font-mono text-white tabular-nums shrink-0">
                      {rw.redeemedCount}×
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Flux Points Ledger récent */}
          <div className="lg:col-span-7 rounded-lg border border-white/10 bg-[#0d0d0d] p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-white" />
                <h2 className="text-sm font-semibold text-white">Registre Points Ledger (Dernières opérations)</h2>
              </div>
              <span className="text-[11px] font-mono text-[#8a8a8a]">{transactions.length} affichée(s)</span>
            </div>

            {transactions.length === 0 ? (
              <p className="text-xs text-[#777] py-6 text-center">Aucune transaction dans le registre.</p>
            ) : (
              <div className="divide-y divide-white/8 max-h-[360px] overflow-y-auto">
                {transactions.slice(0, 25).map((tx) => (
                  <div key={tx.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-medium text-white truncate">
                        {tx.reason}{' '}
                        <span className="text-[10px] font-mono uppercase text-[#8a8a8a]">
                          [{tx.transactionType}]
                        </span>
                      </p>
                      <p className="text-[11px] text-[#8a8a8a] truncate">
                        {tx.userKey} · {formatDateShort(tx.createdAt)}
                      </p>
                    </div>
                    <span
                      className={`font-mono font-semibold tabular-nums shrink-0 ${
                        tx.points >= 0 ? 'text-emerald-400' : 'text-neutral-300'
                      }`}
                    >
                      {tx.points >= 0 ? `+${tx.points}` : tx.points} GP
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ==================== MODE B : RÈGLES & POLITIQUE ====================
  if (mode === 'rules_policy') {
    return (
      <div className="space-y-6">
        {/* Politique globale Gift Points */}
        <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-3">
            <div className="flex items-center gap-2">
              <Sliders className="w-4 h-4 text-white" />
              <div>
                <h2 className="text-sm font-semibold text-white">Politique officielle Gift Points</h2>
                <p className="text-[11px] text-[#8a8a8a]">
                  Modifiable à tout moment sans intervention technique.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={savingKey === 'policy'}
              onClick={handleSavePolicy}
              className="inline-flex items-center gap-1.5 rounded-md bg-white px-4 py-2 text-xs font-semibold text-black hover:bg-neutral-200 disabled:opacity-45 cursor-pointer"
            >
              {savingKey === 'policy' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>Enregistrer la politique</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <label className="rounded-md border border-white/10 bg-[#141414] p-3 flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={policy.pointsExpire}
                onChange={(e) => setPolicy((p) => ({ ...p, pointsExpire: e.target.checked }))}
                className="mt-0.5 accent-white"
              />
              <span>
                <strong className="block text-white">Expiration des points</strong>
                <span className="text-[11px] text-[#8a8a8a]">Désactivée par défaut</span>
              </span>
            </label>

            <label className="rounded-md border border-white/10 bg-[#141414] p-3 flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={policy.cashConvertible}
                onChange={(e) => setPolicy((p) => ({ ...p, cashConvertible: e.target.checked }))}
                className="mt-0.5 accent-white"
              />
              <span>
                <strong className="block text-white">Convertibles en argent</strong>
                <span className="text-[11px] text-[#8a8a8a]">Non convertibles par défaut</span>
              </span>
            </label>

            <label className="rounded-md border border-white/10 bg-[#141414] p-3 flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={policy.transferable}
                onChange={(e) => setPolicy((p) => ({ ...p, transferable: e.target.checked }))}
                className="mt-0.5 accent-white"
              />
              <span>
                <strong className="block text-white">Transférables entre comptes</strong>
                <span className="text-[11px] text-[#8a8a8a]">Non transférables par défaut</span>
              </span>
            </label>

            <label className="rounded-md border border-white/10 bg-[#141414] p-3 flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={policy.autoReverseOnRefund}
                onChange={(e) => setPolicy((p) => ({ ...p, autoReverseOnRefund: e.target.checked }))}
                className="mt-0.5 accent-white"
              />
              <span>
                <strong className="block text-white">Inversion auto sur remboursement</strong>
                <span className="text-[11px] text-[#8a8a8a]">Recommandé (anti-abus)</span>
              </span>
            </label>
          </div>

          {policy.pointsExpire && (
            <div className="max-w-xs space-y-1">
              <label className="block text-[11px] text-[#b5b5b5]">Durée de validité (en mois)</label>
              <input
                type="number"
                min={1}
                value={policy.expirationMonths ?? 12}
                onChange={(e) =>
                  setPolicy((p) => ({
                    ...p,
                    expirationMonths: Math.max(1, Math.round(Number(e.target.value) || 12)),
                  }))
                }
                className="w-full rounded-md border border-white/15 bg-[#141414] px-3 py-2 text-xs text-white font-mono"
              />
            </div>
          )}
        </div>

        {/* Barème configurable */}
        <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-5 space-y-4">
          <div className="border-b border-white/10 pb-3">
            <h2 className="text-sm font-semibold text-white">Barème officiel des récompenses ({rules.length})</h2>
            <p className="text-[11px] text-[#8a8a8a] mt-0.5">
              Aucun point n’est attribué pour une simple connexion ou visite de page. Chaque action possède une clé d’idempotence unique.
            </p>
          </div>

          <div className="space-y-2.5">
            {rules.map((rule) => (
              <div
                key={rule.key}
                className="rounded-md border border-white/10 bg-[#121212] p-3.5 grid grid-cols-1 lg:grid-cols-12 gap-3 items-center"
              >
                <div className="lg:col-span-5 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-white truncate">{rule.label}</span>
                    <span className="text-[10px] font-mono text-[#777]">{rule.key}</span>
                  </div>
                  <p className="text-[11px] text-[#8a8a8a] mt-0.5 truncate">{rule.description}</p>
                </div>

                <div className="lg:col-span-2">
                  <label className="block text-[10px] text-[#777] mb-1">Points (GP)</label>
                  <input
                    type="number"
                    min={0}
                    value={rule.points}
                    onChange={(e) =>
                      setRules((prev) =>
                        prev.map((r) =>
                          r.key === rule.key ? { ...r, points: Math.max(0, Number(e.target.value) || 0) } : r
                        )
                      )
                    }
                    className="w-full rounded border border-white/15 bg-black px-2.5 py-1.5 text-xs font-mono text-white"
                  />
                </div>

                <div className="lg:col-span-2">
                  <label className="block text-[10px] text-[#777] mb-1">Limite / membre</label>
                  <input
                    type="number"
                    min={0}
                    placeholder="Illimité"
                    value={rule.maxPerUser ?? ''}
                    onChange={(e) =>
                      setRules((prev) =>
                        prev.map((r) =>
                          r.key === rule.key
                            ? { ...r, maxPerUser: e.target.value ? Math.max(1, Number(e.target.value)) : null }
                            : r
                        )
                      )
                    }
                    className="w-full rounded border border-white/15 bg-black px-2.5 py-1.5 text-xs font-mono text-white"
                  />
                </div>

                <div className="lg:col-span-1">
                  <label className="flex items-center gap-1.5 text-[11px] text-white cursor-pointer mt-4">
                    <input
                      type="checkbox"
                      checked={rule.isActive}
                      onChange={(e) =>
                        setRules((prev) =>
                          prev.map((r) => (r.key === rule.key ? { ...r, isActive: e.target.checked } : r))
                        )
                      }
                      className="accent-white"
                    />
                    <span>Actif</span>
                  </label>
                </div>

                <div className="lg:col-span-2 flex justify-end">
                  <button
                    type="button"
                    disabled={savingKey === `rule_${rule.key}`}
                    onClick={() => handleSaveRuleRow(rule)}
                    className="mt-3 lg:mt-0 inline-flex items-center gap-1.5 rounded-md bg-white px-3 py-1.5 text-[11px] font-semibold text-black hover:bg-neutral-200 disabled:opacity-45 cursor-pointer"
                  >
                    {savingKey === `rule_${rule.key}` ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Save className="w-3 h-3" />
                    )}
                    <span>Sauver</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Créer une nouvelle règle */}
        <form onSubmit={handleCreateRule} className="rounded-lg border border-white/10 bg-[#0d0d0d] p-5 space-y-4">
          <h3 className="text-sm font-semibold text-white">Créer une nouvelle règle de récompense</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <input
              type="text"
              required
              value={newRuleKey}
              onChange={(e) => setNewRuleKey(e.target.value)}
              placeholder="Clé (ex: vip_feedback)"
              className="rounded-md border border-white/15 bg-[#141414] px-3 py-2 text-xs font-mono text-white"
            />
            <input
              type="text"
              required
              value={newRuleLabel}
              onChange={(e) => setNewRuleLabel(e.target.value)}
              placeholder="Libellé public *"
              className="lg:col-span-2 rounded-md border border-white/15 bg-[#141414] px-3 py-2 text-xs text-white"
            />
            <input
              type="number"
              min={1}
              required
              value={newRulePoints}
              onChange={(e) => setNewRulePoints(e.target.value)}
              placeholder="Points"
              className="rounded-md border border-white/15 bg-[#141414] px-3 py-2 text-xs font-mono text-white"
            />
            <input
              type="number"
              min={1}
              value={newRuleMaxPerUser}
              onChange={(e) => setNewRuleMaxPerUser(e.target.value)}
              placeholder="Max / membre"
              className="rounded-md border border-white/15 bg-[#141414] px-3 py-2 text-xs font-mono text-white"
            />
            <button
              type="submit"
              disabled={savingKey === 'create_rule'}
              className="inline-flex items-center justify-center gap-1.5 rounded-md bg-white px-4 py-2 text-xs font-semibold text-black hover:bg-neutral-200 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Ajouter</span>
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              value={newRuleDesc}
              onChange={(e) => setNewRuleDesc(e.target.value)}
              placeholder="Conditions d’éligibilité (description)"
              className="rounded-md border border-white/15 bg-[#141414] px-3 py-2 text-xs text-white"
            />
            <input
              type="number"
              min={1}
              value={newRuleDailyLimit}
              onChange={(e) => setNewRuleDailyLimit(e.target.value)}
              placeholder="Limite journalière (optionnel)"
              className="rounded-md border border-white/15 bg-[#141414] px-3 py-2 text-xs font-mono text-white"
            />
          </div>
        </form>
      </div>
    );
  }

  // ==================== MODE C : CATALOGUE REWARDS ====================
  if (mode === 'rewards_catalog') {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Formulaire CRUD récompense */}
          <form
            onSubmit={handleSaveReward}
            className="lg:col-span-5 rounded-lg border border-white/10 bg-[#0d0d0d] p-5 space-y-4 self-start"
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <h2 className="text-sm font-semibold text-white">
                  {editingRewardId ? 'Modifier la récompense' : 'Nouvelle récompense Catalogue'}
                </h2>
                <p className="text-[11px] text-[#8a8a8a] mt-0.5">
                  Échangeable avec les Gift Points vérifiés dans l’espace membre.
                </p>
              </div>
              {editingRewardId && (
                <button
                  type="button"
                  onClick={resetRewardForm}
                  className="p-1.5 rounded border border-white/15 text-[#a3a3a3] hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] text-[#b5b5b5]">Titre *</label>
              <input
                type="text"
                required
                value={rwTitle}
                onChange={(e) => setRwTitle(e.target.value)}
                placeholder="Ex : Accès Backstage ponctuel"
                className="w-full rounded-md border border-white/15 bg-[#141414] px-3 py-2 text-xs text-white"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] text-[#b5b5b5]">Description</label>
              <textarea
                rows={2}
                value={rwDesc}
                onChange={(e) => setRwDesc(e.target.value)}
                className="w-full rounded-md border border-white/15 bg-[#141414] px-3 py-2 text-xs text-white resize-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="block text-[11px] text-[#b5b5b5]">Coût (Gift Points) *</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={rwPointsCost}
                  onChange={(e) => setRwPointsCost(e.target.value)}
                  className="w-full rounded-md border border-white/15 bg-[#141414] px-3 py-2 text-xs font-mono text-white"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-[11px] text-[#b5b5b5]">Catégorie</label>
                <select
                  value={rwCategory}
                  onChange={(e) => setRwCategory(e.target.value)}
                  className="w-full rounded-md border border-white/15 bg-[#141414] px-3 py-2 text-xs text-white"
                >
                  <option value="early_access">Accès anticipé</option>
                  <option value="backstage">Backstage</option>
                  <option value="vip_upgrade">Surclassement VIP</option>
                  <option value="gift_box">Coffret surprise</option>
                  <option value="meet_greet">Meet &amp; Greet</option>
                  <option value="experience">Expérience</option>
                  <option value="partner">Partenaire</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div className="space-y-1.5">
                <label className="block text-[11px] text-[#b5b5b5]">Stock</label>
                <input
                  type="number"
                  min={1}
                  placeholder="Illimité"
                  value={rwStockLimit}
                  onChange={(e) => setRwStockLimit(e.target.value)}
                  className="w-full rounded-md border border-white/15 bg-[#141414] px-3 py-2 text-xs font-mono text-white"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-[11px] text-[#b5b5b5]">Max / membre</label>
                <input
                  type="number"
                  min={1}
                  placeholder="Illimité"
                  value={rwMaxPerUser}
                  onChange={(e) => setRwMaxPerUser(e.target.value)}
                  className="w-full rounded-md border border-white/15 bg-[#141414] px-3 py-2 text-xs font-mono text-white"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-[11px] text-[#b5b5b5]">Statut</label>
                <select
                  value={rwStatus}
                  onChange={(e) => setRwStatus(e.target.value as 'draft' | 'published' | 'paused')}
                  className="w-full rounded-md border border-white/15 bg-[#141414] px-3 py-2 text-xs text-white"
                >
                  <option value="published">Publiée</option>
                  <option value="paused">En pause</option>
                  <option value="draft">Brouillon</option>
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] text-[#b5b5b5]">Conditions d’utilisation</label>
              <input
                type="text"
                value={rwConditions}
                onChange={(e) => setRwConditions(e.target.value)}
                placeholder="Ex : Valable sur les productions LUMARÉEL 2026"
                className="w-full rounded-md border border-white/15 bg-[#141414] px-3 py-2 text-xs text-white"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] text-[#b5b5b5]">Instructions de remise</label>
              <input
                type="text"
                value={rwDelivery}
                onChange={(e) => setRwDelivery(e.target.value)}
                placeholder="Ex : Présenter le code voucher au guichet VIP"
                className="w-full rounded-md border border-white/15 bg-[#141414] px-3 py-2 text-xs text-white"
              />
            </div>

            <button
              type="submit"
              disabled={savingKey === 'reward_form'}
              className="w-full inline-flex items-center justify-center gap-2 rounded-md bg-white px-4 py-2.5 text-xs font-semibold text-black hover:bg-neutral-200 cursor-pointer disabled:opacity-45"
            >
              {savingKey === 'reward_form' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              <span>{editingRewardId ? 'Enregistrer les modifications' : 'Publier dans le catalogue'}</span>
            </button>
          </form>

          {/* Liste des récompenses du catalogue */}
          <div className="lg:col-span-7 space-y-4">
            <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-5 space-y-3">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <h2 className="text-sm font-semibold text-white">Catalogue Rewards actif ({rewards.length})</h2>
                <span className="text-[11px] font-mono text-[#8a8a8a]">Suppression douce sécurisée</span>
              </div>

              {rewards.length === 0 ? (
                <p className="text-xs text-[#777] py-6 text-center">Aucune récompense dans le catalogue.</p>
              ) : (
                <div className="divide-y divide-white/8">
                  {rewards.map((rw) => {
                    const statusLabel =
                      rw.status === 'paused' ? 'En pause' : rw.status === 'draft' ? 'Brouillon' : 'Publiée';
                    return (
                      <div key={rw.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="text-xs font-semibold text-white">{rw.title}</p>
                            <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded border border-white/15 text-neutral-300">
                              {statusLabel}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#8a8a8a] tabular-nums">
                            {rw.pointsCost.toLocaleString('fr-FR')} GP · Échangée {rw.redeemedCount || 0}×
                            {rw.stockLimit ? ` / stock ${rw.stockLimit}` : ' · stock illimité'}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => startEditReward(rw)}
                            className="p-2 rounded border border-white/15 text-white hover:bg-white/10 cursor-pointer"
                            title="Modifier"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={savingKey === `rw_status_${rw.id}`}
                            onClick={() =>
                              handleToggleRewardStatus(
                                rw,
                                rw.status === 'published' ? 'paused' : 'published'
                              )
                            }
                            className="px-2.5 py-1.5 rounded border border-white/15 text-[11px] text-white hover:bg-white/10 cursor-pointer"
                          >
                            {rw.status === 'published' ? 'Mettre en pause' : 'Publier'}
                          </button>
                          <button
                            type="button"
                            disabled={savingKey === `rw_del_${rw.id}`}
                            onClick={() => handleDeleteReward(rw)}
                            className="p-2 rounded border border-rose-500/30 text-rose-300 hover:bg-rose-500/15 cursor-pointer"
                            title="Archiver"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Historique des échanges membres */}
            <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-5 space-y-3">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <h3 className="text-sm font-semibold text-white">Échanges membres ({redemptions.length})</h3>
              </div>
              {redemptions.length === 0 ? (
                <p className="text-xs text-[#777] py-4 text-center">Aucun échange enregistré.</p>
              ) : (
                <div className="divide-y divide-white/8 max-h-60 overflow-y-auto">
                  {redemptions.slice(0, 30).map((red) => (
                    <div key={red.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-semibold text-white truncate">{red.rewardTitle}</p>
                        <p className="text-[11px] text-[#8a8a8a] truncate">
                          {red.userKey} · {formatDateShort(red.createdAt)}
                        </p>
                      </div>
                      <span className="font-mono text-[11px] text-white shrink-0">
                        {red.voucherCode} (-{red.pointsCost} GP)
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ==================== MODE D : SÉCURITÉ, MEMBRES & RÉCONCILIATION ====================
  const filteredMembers = members.filter((m) => {
    const q = inspectQuery.trim().toLowerCase();
    if (!q) return true;
    return m.email.toLowerCase().includes(q) || m.name.toLowerCase().includes(q);
  });

  return (
    <div className="space-y-6">
      {/* Bandeau Réconciliation & Intégrité */}
      <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            {(securityReport?.anomaliesCount ?? 0) > 0 ? (
              <AlertTriangle className="w-4 h-4 text-amber-300" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            )}
            <h2 className="text-sm font-semibold text-white">
              Intégrité Points Ledger &amp; Anti-anomalies
            </h2>
          </div>
          <p className="text-xs text-[#8a8a8a]">
            {securityReport?.driftedAccounts?.length ?? 0} compte(s) en dérive détecté(s) ·{' '}
            {securityReport?.anomalies?.length ?? 0} événement(s) suspect(s) ou doublon(s) bloqué(s).
          </p>
        </div>

        <button
          type="button"
          disabled={savingKey === 'reconcile'}
          onClick={handleReconcileAll}
          className="inline-flex items-center gap-2 rounded-md bg-white px-4 py-2 text-xs font-semibold text-black hover:bg-neutral-200 disabled:opacity-45 cursor-pointer shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${savingKey === 'reconcile' ? 'animate-spin' : ''}`} />
          <span>Réconcilier tous les soldes</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Ajustement / Régularisation manuelle avec motif obligatoire */}
        <form
          onSubmit={handleManualAdjust}
          className="lg:col-span-5 rounded-lg border border-white/10 bg-[#0d0d0d] p-5 space-y-4 self-start"
        >
          <div className="border-b border-white/10 pb-3">
            <h3 className="text-sm font-semibold text-white">Régularisation manuelle auditée</h3>
            <p className="text-[11px] text-[#8a8a8a] mt-0.5">
              Ne supprime jamais l’historique. Crée une nouvelle écriture traçable avec motif obligatoire.
            </p>
          </div>

          <div className="space-y-1.5">
            <label className="block text-[11px] text-[#b5b5b5]">Email du membre *</label>
            <input
              type="email"
              required
              value={adjEmail}
              onChange={(e) => setAdjEmail(e.target.value)}
              placeholder="membre@exemple.com"
              className="w-full rounded-md border border-white/15 bg-[#141414] px-3 py-2 text-xs text-white"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="block text-[11px] text-[#b5b5b5]">Variation (ex: +50 ou -50) *</label>
              <input
                type="number"
                required
                value={adjPoints}
                onChange={(e) => setAdjPoints(e.target.value)}
                placeholder="-50"
                className="w-full rounded-md border border-white/15 bg-[#141414] px-3 py-2 text-xs font-mono text-white"
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-[11px] text-[#b5b5b5]">Type d’opération</label>
              <select
                value={adjType}
                onChange={(e) => setAdjType(e.target.value as 'adjustment' | 'reversal')}
                className="w-full rounded-md border border-white/15 bg-[#141414] px-3 py-2 text-xs text-white"
              >
                <option value="adjustment">Régularisation (adjustment)</option>
                <option value="reversal">Annulation / Remboursement (reversal)</option>
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-[11px] text-[#b5b5b5]">Motif officiel (min. 5 caractères) *</label>
            <textarea
              rows={2}
              required
              value={adjReason}
              onChange={(e) => setAdjReason(e.target.value)}
              placeholder="Ex : Régularisation suite à remboursement billet ou geste commercial validé"
              className="w-full rounded-md border border-white/15 bg-[#141414] px-3 py-2 text-xs text-white resize-none"
            />
          </div>

          <button
            type="submit"
            disabled={savingKey === 'adjust'}
            className="w-full inline-flex items-center justify-center gap-2 rounded-md bg-white px-4 py-2.5 text-xs font-semibold text-black hover:bg-neutral-200 disabled:opacity-45 cursor-pointer"
          >
            {savingKey === 'adjust' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            <span>Enregistrer la régularisation</span>
          </button>

          {/* Journal des anomalies détectées */}
          <div className="pt-4 border-t border-white/10 space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-white">
              <ShieldAlert className="w-3.5 h-3.5 text-amber-300" />
              <span>Alertes &amp; tentatives bloquées ({securityReport?.anomalies?.length ?? 0})</span>
            </div>
            {!securityReport?.anomalies?.length ? (
              <p className="text-[11px] text-[#777]">Aucune tentative suspecte enregistrée.</p>
            ) : (
              <div className="divide-y divide-white/8 max-h-48 overflow-y-auto">
                {securityReport.anomalies.slice(0, 15).map((an) => (
                  <div key={an.id} className="py-2 text-[11px]">
                    <p className="text-amber-200 font-medium">{an.description}</p>
                    <p className="text-[#777] font-mono">
                      {an.type} · {an.userEmail || '—'} · {formatDateShort(an.createdAt)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </form>

        {/* Recherche & Inspecteur de registre membre */}
        <div className="lg:col-span-7 rounded-lg border border-white/10 bg-[#0d0d0d] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-3">
            <h3 className="text-sm font-semibold text-white">Inspection des membres &amp; Points Ledger</h3>
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#777]" />
              <input
                type="text"
                value={inspectQuery}
                onChange={(e) => setInspectQuery(e.target.value)}
                placeholder="Rechercher nom ou email…"
                className="w-full rounded-md border border-white/15 bg-[#141414] pl-8 pr-3 py-1.5 text-xs text-white"
              />
            </div>
          </div>

          <div className="divide-y divide-white/8 max-h-56 overflow-y-auto">
            {filteredMembers.slice(0, 20).map((m) => (
              <div key={m.email} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <p className="font-semibold text-white truncate">{m.name}</p>
                  <p className="text-[11px] font-mono text-[#8a8a8a] truncate">{m.email}</p>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="font-mono font-semibold text-white tabular-nums">
                    {m.balance.toLocaleString('fr-FR')} GP
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleInspectMember(m.email)}
                    className="rounded border border-white/15 px-2.5 py-1 text-[11px] text-white hover:bg-white/10 cursor-pointer"
                  >
                    Inspecter
                  </button>
                </div>
              </div>
            ))}
          </div>

          {selectedHistoryEmail && (
            <div className="pt-4 border-t border-white/10 space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-white">
                  Registre complet : <span className="font-mono text-neutral-300">{selectedHistoryEmail}</span>
                </p>
                {memberHistory && (
                  <span className="text-xs font-mono text-white tabular-nums">
                    Solde : {memberHistory.balance} GP (Gagnés {memberHistory.earned} · Utilisés {memberHistory.used})
                  </span>
                )}
              </div>

              {loadingHistory ? (
                <div className="py-6 flex items-center justify-center gap-2 text-xs text-[#8a8a8a]">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Chargement du registre…</span>
                </div>
              ) : memberHistory ? (
                <div className="divide-y divide-white/8 max-h-64 overflow-y-auto rounded-md border border-white/10 bg-[#121212] px-3.5">
                  {memberHistory.transactions.length === 0 ? (
                    <p className="py-4 text-center text-xs text-[#777]">Aucune écriture pour ce membre.</p>
                  ) : (
                    memberHistory.transactions.map((tx) => (
                      <div key={tx.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <p className="text-white truncate">{tx.reason}</p>
                          <p className="text-[10px] font-mono text-[#777] truncate">
                            {tx.transactionType} · {tx.source} · {formatDateShort(tx.createdAt)}
                          </p>
                        </div>
                        <span
                          className={`font-mono font-semibold tabular-nums shrink-0 ${
                            tx.points >= 0 ? 'text-emerald-400' : 'text-neutral-300'
                          }`}
                        >
                          {tx.points >= 0 ? `+${tx.points}` : tx.points} GP
                        </span>
                      </div>
                    ))
                  )}
                </div>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

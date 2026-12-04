import React, { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  Dices,
  Gift,
  History,
  Loader2,
  Package,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sliders,
  Sparkles,
  Target,
  UserPlus,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react';
import { apiFetchJson } from '../../../lib/apiClient';

type SurpriseSubView =
  | 'dashboard'
  | 'catalog'
  | 'automatic'
  | 'targeted'
  | 'random'
  | 'manual'
  | 'beneficiaries'
  | 'validations'
  | 'budget_stock'
  | 'history'
  | 'analytics'
  | 'rules';

interface SurpriseCatalogRow {
  id: string;
  code: string;
  title: string;
  description: string;
  category: 'digital' | 'event' | 'physical' | 'community' | 'mystery';
  rewardKind: string;
  costCategory: string;
  unitEstimatedCostFcfa: number;
  stockTotal: number | null;
  stockReserved: number;
  stockUsed: number;
  stockRemaining: number | null;
  validityDays: number;
  requiresAdminApproval: boolean;
  isActive: boolean;
}

interface SurpriseRuleRow {
  id: string;
  code: string;
  name: string;
  description: string;
  surpriseId: string;
  triggerType: string;
  autoAssign: boolean;
  requiresApproval: boolean;
  cooldownDays: number;
  maxPerMember: number;
  maxBeneficiaries: number | null;
  assignedCount: number;
  isMysteryDelivery: boolean;
  isActive: boolean;
}

interface SurpriseCampaignRow {
  id: string;
  code: string;
  title: string;
  description: string;
  attributionMode: string;
  surpriseId: string;
  status: string;
  eligibleEmailsSnapshot: string[];
  selectedEmails: string[];
  targetBeneficiariesCount: number;
  estimatedCostFcfa: number;
  realCostFcfa: number;
  legalVerificationRequired: boolean;
  legalVerifiedAt: string | null;
  drawSeedHash: string | null;
  eligibilitySnapshotHash: string | null;
  createdBy: string;
  decidedBy: string | null;
  decisionNote: string | null;
  createdAt: string;
}

interface SurpriseEntitlementRow {
  id: string;
  entitlementCode: string;
  memberEmail: string;
  surpriseTitle: string;
  category: string;
  attributionMode: string;
  status: string;
  isMystery: boolean;
  mysteryRevealed: boolean;
  remainingUses: number;
  maxUses: number;
  unitCostFcfa: number;
  physicalStatus: string | null;
  linkedOrderReference: string | null;
  assignedAt: string;
  expiresAt: string | null;
}

interface SurpriseOverviewPayload {
  success?: boolean;
  kpis: {
    totalDistributed: number;
    activeCount: number;
    redeemedCount: number;
    expiredCount: number;
    pendingValidationsCount: number;
    mysteryRevealRate: number;
    usageRate: number;
    totalRealCostFcfa: number;
  };
  budget: {
    month: string;
    globalMonthlyBudgetFcfa: number;
    consumedFcfa: number;
    reservedFcfa: number;
    remainingFcfa: number;
  };
  catalog: SurpriseCatalogRow[];
  rules: SurpriseRuleRow[];
  campaigns: SurpriseCampaignRow[];
  entitlements: SurpriseEntitlementRow[];
  redemptions: Array<{
    id: string;
    entitlementCode: string;
    memberEmail: string;
    redeemedBy: string;
    channel: string;
    note: string;
    createdAt: string;
  }>;
  auditLogs: Array<{
    id: string;
    actorEmail: string;
    action: string;
    entityType: string;
    entityId: string;
    createdAt: string;
  }>;
  analytics: {
    byCategory: Record<string, { distributed: number; redeemed: number; costFcfa: number }>;
    byMode: Record<string, number>;
    physicalFulfillment: Record<string, number>;
  };
  intelligence: Array<{
    id: string;
    title: string;
    explanation: string;
    recommendedSurpriseId: string;
    recommendedSurpriseTitle: string;
    suggestedMode: string;
    targetEmails: string[];
    estimatedQuantity: number;
    estimatedCostFcfa: number;
    requiresAdminValidation: boolean;
  }>;
  membersDirectory: Array<{
    email: string;
    name: string;
    balance: number;
    confirmedOrdersCount: number;
    attendedEventsCount: number;
    surprisesReceivedCount: number;
  }>;
}

interface AdminSurpriseManagementSuiteProps {
  onRefreshParent?: () => void;
  showToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

const SUB_VIEWS: Array<{ id: SurpriseSubView; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'dashboard', label: 'Dashboard', icon: Sparkles },
  { id: 'catalog', label: 'Catalogue', icon: Gift },
  { id: 'automatic', label: 'Automatiques', icon: Play },
  { id: 'targeted', label: 'Ciblées', icon: Target },
  { id: 'random', label: 'Tirages aléatoires', icon: Dices },
  { id: 'manual', label: 'Attribution manuelle', icon: UserPlus },
  { id: 'beneficiaries', label: 'Bénéficiaires', icon: Users },
  { id: 'validations', label: 'Validations', icon: ShieldAlert },
  { id: 'budget_stock', label: 'Budget & Stocks', icon: Wallet },
  { id: 'history', label: 'Historique', icon: History },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'rules', label: 'Règles', icon: Sliders },
];

export const AdminSurpriseManagementSuite: React.FC<AdminSurpriseManagementSuiteProps> = ({
  onRefreshParent,
  showToast,
}) => {
  const [subView, setSubView] = useState<SurpriseSubView>('dashboard');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [data, setData] = useState<SurpriseOverviewPayload | null>(null);

  // Catalog form
  const [catTitle, setCatTitle] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [catCategory, setCatCategory] = useState<'digital' | 'event' | 'physical' | 'community'>('digital');
  const [catRewardKind, setCatRewardKind] = useState('backstage_access');
  const [catCostCategory, setCatCostCategory] = useState('digital_zero_cost');
  const [catCostFcfa, setCatCostFcfa] = useState(0);
  const [catStock, setCatStock] = useState('');
  const [catValidityDays, setCatValidityDays] = useState(30);

  // Targeted campaign form
  const [tgtTitle, setTgtTitle] = useState('');
  const [tgtSurpriseId, setTgtSurpriseId] = useState('');
  const [tgtEmails, setTgtEmails] = useState('');
  const [tgtMinOrders, setTgtMinOrders] = useState(0);
  const [tgtMinAttended, setTgtMinAttended] = useState(0);
  const [tgtIsMystery, setTgtIsMystery] = useState(true);

  // Random draw form
  const [rndTitle, setRndTitle] = useState('');
  const [rndSurpriseId, setRndSurpriseId] = useState('');
  const [rndWinnersCount, setRndWinnersCount] = useState(1);
  const [rndEmails, setRndEmails] = useState('');
  const [rndLegalRequired, setRndLegalRequired] = useState(false);
  const [rndIsMystery, setRndIsMystery] = useState(true);

  // Manual assign form
  const [manEmails, setManEmails] = useState('');
  const [manSurpriseId, setManSurpriseId] = useState('');
  const [manReason, setManReason] = useState('');
  const [manIsMystery, setManIsMystery] = useState(true);
  const [manValidityDays, setManValidityDays] = useState(30);

  // Rule form
  const [ruleName, setRuleName] = useState('');
  const [ruleSurpriseId, setRuleSurpriseId] = useState('');
  const [ruleTrigger, setRuleTrigger] = useState('event_attendance_milestone');
  const [ruleMinAttended, setRuleMinAttended] = useState(2);
  const [ruleAutoAssign, setRuleAutoAssign] = useState(false);
  const [ruleCooldown, setRuleCooldown] = useState(30);

  // Budget form
  const [budgetCapInput, setBudgetCapInput] = useState('');

  // Validation decision notes
  const [campNotes, setCampNotes] = useState<Record<string, string>>({});

  const showToastRef = React.useRef(showToast);
  showToastRef.current = showToast;

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetchJson<SurpriseOverviewPayload>('/api/admin/surprises/overview');
      if (res?.success) {
        setData(res);
        setBudgetCapInput(String(res.budget.globalMonthlyBudgetFcfa));
        const firstCat = res.catalog[0]?.id || '';
        if (firstCat) {
          setTgtSurpriseId((prev) => prev || firstCat);
          setRndSurpriseId((prev) => prev || firstCat);
          setManSurpriseId((prev) => prev || firstCat);
          setRuleSurpriseId((prev) => prev || firstCat);
        }
      }
    } catch (err: any) {
      showToastRef.current(err?.message || 'Erreur lors du chargement du Surprise Engine.', 'error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const formatDate = (iso?: string | null) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  };

  const handleCreateCatalog = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiFetchJson<{ success?: boolean; error?: string }>('/api/admin/surprises/catalog', {
        method: 'POST',
        body: JSON.stringify({
          title: catTitle,
          description: catDesc,
          category: catCategory,
          rewardKind: catRewardKind,
          costCategory: catCostCategory,
          unitEstimatedCostFcfa: Number(catCostFcfa || 0),
          stockTotal: catStock.trim() ? Number(catStock) : null,
          validityDays: Number(catValidityDays || 30),
        }),
      });
      if (!res?.success) throw new Error(res?.error || 'Erreur création surprise');
      showToast('Surprise ajoutée au catalogue.', 'success');
      setCatTitle('');
      setCatDesc('');
      setCatStock('');
      await loadOverview();
    } catch (err: any) {
      showToast(err?.message || 'Erreur création.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRunAutomatic = async () => {
    setBusy(true);
    try {
      const res = await apiFetchJson<{
        success?: boolean;
        autoAssigned?: any[];
        proposedCampaigns?: any[];
        error?: string;
      }>('/api/admin/surprises/run-automatic', { method: 'POST' });
      if (!res?.success) throw new Error(res?.error || 'Erreur détection automatique');
      showToast(
        `Détection terminée : ${res.autoAssigned?.length || 0} attribuée(s) automatiquement, ${res.proposedCampaigns?.length || 0} soumise(s) à validation.`,
        'success'
      );
      await loadOverview();
    } catch (err: any) {
      showToast(err?.message || 'Erreur détection.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateTargeted = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const explicitEmails = tgtEmails
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await apiFetchJson<{ success?: boolean; campaign?: SurpriseCampaignRow; error?: string }>(
        '/api/admin/surprises/campaigns/targeted',
        {
          method: 'POST',
          body: JSON.stringify({
            title: tgtTitle,
            surpriseId: tgtSurpriseId,
            isMystery: tgtIsMystery,
            explicitEmails: explicitEmails.length > 0 ? explicitEmails : undefined,
            criteria: {
              ...(tgtMinOrders > 0 ? { minConfirmedOrders: tgtMinOrders } : {}),
              ...(tgtMinAttended > 0 ? { minAttendedEvents: tgtMinAttended } : {}),
            },
          }),
        }
      );
      if (!res?.success) throw new Error(res?.error || 'Erreur campagne ciblée');
      showToast(
        res.campaign?.status === 'pending_approval'
          ? `Campagne ${res.campaign.code} préparée et soumise à validation administrative.`
          : `Campagne ${res.campaign?.code} exécutée avec succès.`,
        'success'
      );
      setTgtTitle('');
      setTgtEmails('');
      await loadOverview();
    } catch (err: any) {
      showToast(err?.message || 'Erreur campagne ciblée.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateRandomDraw = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const explicitEligibleEmails = rndEmails
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await apiFetchJson<{ success?: boolean; campaign?: SurpriseCampaignRow; error?: string }>(
        '/api/admin/surprises/campaigns/random',
        {
          method: 'POST',
          body: JSON.stringify({
            title: rndTitle,
            surpriseId: rndSurpriseId,
            targetBeneficiariesCount: Number(rndWinnersCount || 1),
            isMystery: rndIsMystery,
            legalVerificationRequired: rndLegalRequired,
            explicitEligibleEmails: explicitEligibleEmails.length > 0 ? explicitEligibleEmails : undefined,
          }),
        }
      );
      if (!res?.success) throw new Error(res?.error || 'Erreur tirage aléatoire');
      showToast(
        `Tirage cryptographique ${res.campaign?.code} verrouillé (${res.campaign?.selectedEmails.length} gagnant(s)). Soumis à validation.`,
        'success'
      );
      setRndTitle('');
      setRndEmails('');
      await loadOverview();
      setSubView('validations');
    } catch (err: any) {
      showToast(err?.message || 'Erreur tirage.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleManualAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const memberEmails = manEmails
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await apiFetchJson<{ success?: boolean; entitlements?: any[]; error?: string }>(
        '/api/admin/surprises/assign-manual',
        {
          method: 'POST',
          body: JSON.stringify({
            memberEmails,
            surpriseId: manSurpriseId,
            reason: manReason,
            isMystery: manIsMystery,
            validityDays: Number(manValidityDays || 30),
          }),
        }
      );
      if (!res?.success) throw new Error(res?.error || 'Erreur attribution manuelle');
      showToast(`${res.entitlements?.length || 0} surprise(s) attribuée(s) et auditée(s).`, 'success');
      setManEmails('');
      setManReason('');
      await loadOverview();
      onRefreshParent?.();
    } catch (err: any) {
      showToast(err?.message || 'Erreur attribution.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDecideCampaign = async (campaignId: string, decision: 'approved' | 'rejected') => {
    const note = (campNotes[campaignId] || '').trim();
    if (!note) {
      showToast('Veuillez saisir un motif administratif avant de décider.', 'error');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetchJson<{ success?: boolean; error?: string }>(
        `/api/admin/surprises/campaigns/${campaignId}/decide`,
        {
          method: 'POST',
          body: JSON.stringify({ decision, note }),
        }
      );
      if (!res?.success) throw new Error(res?.error || 'Erreur décision');
      showToast(decision === 'approved' ? 'Campagne validée et distribuée.' : 'Campagne refusée et stock libéré.', 'success');
      await loadOverview();
    } catch (err: any) {
      showToast(err?.message || 'Erreur décision.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyLegal = async (campaignId: string) => {
    setBusy(true);
    try {
      const res = await apiFetchJson<{ success?: boolean; error?: string }>(
        `/api/admin/surprises/campaigns/${campaignId}/verify-legal`,
        { method: 'POST', body: JSON.stringify({ note: 'Conformité légale vérifiée' }) }
      );
      if (!res?.success) throw new Error(res?.error || 'Erreur vérification légale');
      showToast('Conformité légale confirmée pour ce tirage.', 'success');
      await loadOverview();
    } catch (err: any) {
      showToast(err?.message || 'Erreur vérification.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiFetchJson<{ success?: boolean; error?: string }>('/api/admin/surprises/rules', {
        method: 'POST',
        body: JSON.stringify({
          name: ruleName,
          surpriseId: ruleSurpriseId,
          triggerType: ruleTrigger,
          conditions: { minAttendedEvents: Number(ruleMinAttended || 1) },
          autoAssign: ruleAutoAssign,
          cooldownDays: Number(ruleCooldown || 30),
        }),
      });
      if (!res?.success) throw new Error(res?.error || 'Erreur création règle');
      showToast('Règle surprise créée.', 'success');
      setRuleName('');
      await loadOverview();
    } catch (err: any) {
      showToast(err?.message || 'Erreur règle.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleRule = async (id: string, isActive: boolean) => {
    setBusy(true);
    try {
      await apiFetchJson(`/api/admin/surprises/rules/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive }),
      });
      showToast(isActive ? 'Règle activée.' : 'Règle désactivée.', 'info');
      await loadOverview();
    } catch (err: any) {
      showToast(err?.message || 'Erreur mise à jour.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handlePhysicalUpdate = async (entitlementId: string, status: string) => {
    setBusy(true);
    try {
      const res = await apiFetchJson<{ success?: boolean; error?: string }>(
        `/api/admin/surprises/entitlements/${entitlementId}/fulfill`,
        {
          method: 'PATCH',
          body: JSON.stringify({ status, note: `Statut logistique mis à jour : ${status}` }),
        }
      );
      if (!res?.success) throw new Error(res?.error || 'Transition invalide');
      showToast(`Statut physique mis à jour (${status}).`, 'success');
      await loadOverview();
    } catch (err: any) {
      showToast(err?.message || 'Erreur suivi physique.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiFetchJson<{ success?: boolean; error?: string }>('/api/admin/surprises/budget', {
        method: 'PATCH',
        body: JSON.stringify({ globalMonthlyBudgetFcfa: Number(budgetCapInput || 0) }),
      });
      if (!res?.success) throw new Error(res?.error || 'Erreur budget');
      showToast('Plafond budgétaire mensuel mis à jour.', 'success');
      await loadOverview();
    } catch (err: any) {
      showToast(err?.message || 'Erreur budget.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Sous-navigation des 12 vues Surprise Management */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-white/10 pb-3">
        {SUB_VIEWS.map((v) => {
          const Icon = v.icon;
          const active = subView === v.id;
          const pendingBadge =
            v.id === 'validations' && data && data.kpis.pendingValidationsCount > 0
              ? ` (${data.kpis.pendingValidationsCount})`
              : '';
          return (
            <button
              key={v.id}
              type="button"
              onClick={() => setSubView(v.id)}
              className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-[11px] font-semibold transition whitespace-nowrap cursor-pointer ${
                active
                  ? 'bg-white text-black'
                  : 'border border-white/10 bg-[#0d0d0d] text-[#9a9a9a] hover:border-white/25 hover:text-white'
              }`}
            >
              <Icon className="w-3 h-3" />
              <span>
                {v.label}
                {pendingBadge}
              </span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => void loadOverview()}
          disabled={loading}
          className="ml-auto inline-flex items-center gap-1 text-[11px] text-[#8a8a8a] hover:text-white cursor-pointer"
        >
          <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
          <span>Actualiser</span>
        </button>
      </div>

      {loading || !data ? (
        <div className="py-16 flex items-center justify-center gap-2 text-xs text-[#8a8a8a]">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Chargement du LUMARÉEL Surprise Engine…</span>
        </div>
      ) : (
        <>
          {/* 1. DASHBOARD + SURPRISE INTELLIGENCE */}
          {subView === 'dashboard' && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-4">
                  <p className="text-[11px] uppercase tracking-wider text-[#8a8a8a]">Surprises distribuées</p>
                  <p className="text-2xl font-bold text-white mt-1 tabular-nums">{data.kpis.totalDistributed}</p>
                  <p className="text-[11px] text-[#7a7a7a] mt-0.5">{data.kpis.activeCount} active(s)</p>
                </div>
                <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-4">
                  <p className="text-[11px] uppercase tracking-wider text-[#8a8a8a]">Taux de révélation / usage</p>
                  <p className="text-2xl font-bold text-white mt-1 tabular-nums">
                    {data.kpis.mysteryRevealRate}% / {data.kpis.usageRate}%
                  </p>
                  <p className="text-[11px] text-[#7a7a7a] mt-0.5">{data.kpis.redeemedCount} utilisée(s)</p>
                </div>
                <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-4">
                  <p className="text-[11px] uppercase tracking-wider text-[#8a8a8a]">Validations en attente</p>
                  <p className="text-2xl font-bold text-amber-300 mt-1 tabular-nums">
                    {data.kpis.pendingValidationsCount}
                  </p>
                  <p className="text-[11px] text-[#7a7a7a] mt-0.5">Décision admin requise</p>
                </div>
                <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-4">
                  <p className="text-[11px] uppercase tracking-wider text-[#8a8a8a]">Budget restant ({data.budget.month})</p>
                  <p className="text-2xl font-bold text-emerald-300 mt-1 tabular-nums">
                    {data.budget.remainingFcfa.toLocaleString('fr-FR')}{' '}
                    <span className="text-xs font-normal text-[#8a8a8a]">FCFA</span>
                  </p>
                  <p className="text-[11px] text-[#7a7a7a] mt-0.5">
                    Consommé : {data.budget.consumedFcfa.toLocaleString('fr-FR')} FCFA
                  </p>
                </div>
              </div>

              {/* Surprise Intelligence (Lecture seule + Recommandations expliquées) */}
              <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-5 space-y-4">
                <div className="flex items-center justify-between border-b border-white/10 pb-3">
                  <div>
                    <h3 className="text-sm font-bold text-white">Surprise Intelligence — Recommandations analytiques</h3>
                    <p className="text-xs text-[#8a8a8a]">
                      Analyse en lecture seule des comportements réels. Aucune décision commerciale sensible n’est
                      exécutée automatiquement sans validation administrative.
                    </p>
                  </div>
                </div>
                {data.intelligence.length === 0 ? (
                  <p className="text-xs text-[#8a8a8a]">
                    Aucune recommandation supplémentaire pour le moment : la base est en cours d’observation.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                    {data.intelligence.map((rec) => (
                      <div key={rec.id} className="rounded-md border border-white/10 bg-black/50 p-4 space-y-3">
                        <p className="text-xs font-bold text-white">{rec.title}</p>
                        <p className="text-[11px] text-[#9a9a9a] leading-relaxed">{rec.explanation}</p>
                        <div className="text-[11px] text-[#b5b5b5] space-y-0.5 tabular-nums">
                          <p>Surprise suggérée : {rec.recommendedSurpriseTitle}</p>
                          <p>
                            Volume estimé : {rec.estimatedQuantity} membre(s) · Coût :{' '}
                            {rec.estimatedCostFcfa.toLocaleString('fr-FR')} FCFA
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setTgtTitle(rec.title);
                            setTgtSurpriseId(rec.recommendedSurpriseId);
                            setTgtEmails(rec.targetEmails.join('\n'));
                            setSubView('targeted');
                          }}
                          className="w-full rounded border border-white/20 py-1.5 text-[11px] font-semibold text-white hover:bg-white hover:text-black transition cursor-pointer"
                        >
                          Préparer cette campagne ciblée
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 2. CATALOGUE */}
          {subView === 'catalog' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <form
                onSubmit={handleCreateCatalog}
                className="lg:col-span-5 rounded-lg border border-white/10 bg-[#0d0d0d] p-5 space-y-3 self-start"
              >
                <h3 className="text-sm font-bold text-white border-b border-white/10 pb-2">
                  Ajouter une surprise au catalogue
                </h3>
                <input
                  required
                  value={catTitle}
                  onChange={(e) => setCatTitle(e.target.value)}
                  placeholder="Titre de la surprise"
                  className="w-full rounded border border-white/15 bg-black px-3 py-2 text-xs text-white"
                />
                <textarea
                  value={catDesc}
                  onChange={(e) => setCatDesc(e.target.value)}
                  placeholder="Description et valeur offerte"
                  rows={2}
                  className="w-full rounded border border-white/15 bg-black px-3 py-2 text-xs text-white"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={catCategory}
                    onChange={(e) => setCatCategory(e.target.value as any)}
                    className="rounded border border-white/15 bg-black px-2.5 py-2 text-xs text-white"
                  >
                    <option value="digital">A. Digital</option>
                    <option value="event">B. Événementiel</option>
                    <option value="physical">C. Physique</option>
                    <option value="community">D. Communautaire</option>
                  </select>
                  <select
                    value={catRewardKind}
                    onChange={(e) => setCatRewardKind(e.target.value)}
                    className="rounded border border-white/15 bg-black px-2.5 py-2 text-xs text-white"
                  >
                    <option value="backstage_access">Accès Backstage</option>
                    <option value="early_ticketing">Accès anticipé billetterie</option>
                    <option value="exclusive_content">Contenu exclusif</option>
                    <option value="category_upgrade">Surclassement VIP</option>
                    <option value="free_ticket">Billet offert (QR réel)</option>
                    <option value="vip_box">Coffret physique VIP</option>
                    <option value="physical_gift">Cadeau physique</option>
                    <option value="private_session">Session privée communauté</option>
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={catCostCategory}
                    onChange={(e) => setCatCostCategory(e.target.value)}
                    className="rounded border border-white/15 bg-black px-2.5 py-2 text-xs text-white"
                  >
                    <option value="digital_zero_cost">Coût nul (digital)</option>
                    <option value="capacity_limited">Capacité limitée</option>
                    <option value="physical_inventory">Stock physique (approbation)</option>
                    <option value="event_limited">Stock événementiel (approbation)</option>
                    <option value="commercial_revenue">Impact commercial (approbation)</option>
                  </select>
                  <input
                    type="number"
                    min={0}
                    value={catCostFcfa}
                    onChange={(e) => setCatCostFcfa(Number(e.target.value))}
                    placeholder="Coût unitaire FCFA"
                    className="rounded border border-white/15 bg-black px-3 py-2 text-xs text-white tabular-nums"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    min={0}
                    value={catStock}
                    onChange={(e) => setCatStock(e.target.value)}
                    placeholder="Stock max (vide = illimité)"
                    className="rounded border border-white/15 bg-black px-3 py-2 text-xs text-white tabular-nums"
                  />
                  <input
                    type="number"
                    min={1}
                    value={catValidityDays}
                    onChange={(e) => setCatValidityDays(Number(e.target.value))}
                    placeholder="Validité (jours)"
                    className="rounded border border-white/15 bg-black px-3 py-2 text-xs text-white tabular-nums"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full rounded-md bg-white text-black py-2 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Créer dans le catalogue</span>
                </button>
              </form>

              <div className="lg:col-span-7 rounded-lg border border-white/10 bg-[#0d0d0d] p-5 space-y-3">
                <h3 className="text-sm font-bold text-white border-b border-white/10 pb-2">
                  Catalogue actif ({data.catalog.length})
                </h3>
                <div className="divide-y divide-white/10">
                  {data.catalog.map((c) => (
                    <div key={c.id} className="py-3 flex items-start justify-between gap-4 text-xs">
                      <div className="space-y-1">
                        <p className="font-bold text-white">
                          {c.title} <span className="font-mono text-[#7a7a7a] font-normal">· {c.code}</span>
                        </p>
                        <p className="text-[#9a9a9a]">{c.description}</p>
                        <p className="text-[11px] text-[#7a7a7a] tabular-nums">
                          {c.category} · {c.costCategory} · {c.unitEstimatedCostFcfa.toLocaleString('fr-FR')} FCFA ·
                          Stock : {c.stockTotal === null ? 'Illimité' : `${c.stockRemaining}/${c.stockTotal} (rés: ${c.stockReserved}, util: ${c.stockUsed})`}
                        </p>
                      </div>
                      <span className={`text-[11px] font-semibold shrink-0 ${c.requiresAdminApproval ? 'text-amber-300' : 'text-emerald-400'}`}>
                        {c.requiresAdminApproval ? 'Approbation admin' : 'Auto-éligible'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* 3. AUTOMATIQUES */}
          {subView === 'automatic' && (
            <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-white">Exécution du moteur de règles automatiques</h3>
                  <p className="text-xs text-[#8a8a8a]">
                    Attribue immédiatement les règles digitales autorisées et crée une proposition en attente pour les
                    avantages à impact élevé.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleRunAutomatic()}
                  className="inline-flex items-center gap-2 rounded-md bg-white text-black px-4 py-2 text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                  <span>Exécuter la détection maintenant</span>
                </button>
              </div>
              <div className="divide-y divide-white/10">
                {data.rules.map((r) => (
                  <div key={r.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <p className="font-bold text-white">{r.name}</p>
                      <p className="text-[#8a8a8a]">
                        Déclencheur : {r.triggerType} · Mode : {r.autoAssign ? 'Auto-attribution' : 'Proposition admin'} ·
                        Attribuées : {r.assignedCount}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleToggleRule(r.id, !r.isActive)}
                      className={`px-3 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                        r.isActive ? 'bg-emerald-500/20 text-emerald-300' : 'bg-white/10 text-[#8a8a8a]'
                      }`}
                    >
                      {r.isActive ? 'Active' : 'En pause'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 4. CIBLÉES */}
          {subView === 'targeted' && (
            <form onSubmit={handleCreateTargeted} className="rounded-lg border border-white/10 bg-[#0d0d0d] p-5 space-y-4 max-w-2xl">
              <h3 className="text-sm font-bold text-white border-b border-white/10 pb-2">
                Créer une campagne de surprise ciblée
              </h3>
              <input
                required
                value={tgtTitle}
                onChange={(e) => setTgtTitle(e.target.value)}
                placeholder="Nom de la campagne ciblée"
                className="w-full rounded border border-white/15 bg-black px-3 py-2 text-xs text-white"
              />
              <select
                value={tgtSurpriseId}
                onChange={(e) => setTgtSurpriseId(e.target.value)}
                className="w-full rounded border border-white/15 bg-black px-3 py-2 text-xs text-white"
              >
                {data.catalog.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title} ({c.unitEstimatedCostFcfa} FCFA · stock {c.stockTotal === null ? '∞' : c.stockRemaining})
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] text-[#8a8a8a]">Min. commandes payées</label>
                  <input
                    type="number"
                    min={0}
                    value={tgtMinOrders}
                    onChange={(e) => setTgtMinOrders(Number(e.target.value))}
                    className="w-full mt-1 rounded border border-white/15 bg-black px-3 py-2 text-xs text-white tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-[#8a8a8a]">Min. présences scannées</label>
                  <input
                    type="number"
                    min={0}
                    value={tgtMinAttended}
                    onChange={(e) => setTgtMinAttended(Number(e.target.value))}
                    className="w-full mt-1 rounded border border-white/15 bg-black px-3 py-2 text-xs text-white tabular-nums"
                  />
                </div>
              </div>
              <textarea
                value={tgtEmails}
                onChange={(e) => setTgtEmails(e.target.value)}
                rows={3}
                placeholder="Ou emails explicites séparés par virgule / retour ligne (optionnel)"
                className="w-full rounded border border-white/15 bg-black px-3 py-2 text-xs text-white"
              />
              <label className="flex items-center gap-2 text-xs text-[#c5c5c5]">
                <input type="checkbox" checked={tgtIsMystery} onChange={(e) => setTgtIsMystery(e.target.checked)} />
                <span>Livrer en mode Surprise Mystère (« Quelque chose vous attend. »)</span>
              </label>
              <button
                type="submit"
                disabled={busy}
                className="rounded-md bg-white text-black px-5 py-2.5 text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                Préparer la campagne ciblée
              </button>
            </form>
          )}

          {/* 5. TIRAGES ALÉATOIRES CRYPTOGRAPHIQUES */}
          {subView === 'random' && (
            <form onSubmit={handleCreateRandomDraw} className="rounded-lg border border-white/10 bg-[#0d0d0d] p-5 space-y-4 max-w-2xl">
              <div>
                <h3 className="text-sm font-bold text-white">Tirage aléatoire cryptographique serveur</h3>
                <p className="text-xs text-[#8a8a8a] mt-0.5">
                  Utilise crypto.randomInt côté serveur, verrouille le nombre de gagnants avant exécution, interdit les
                  doublons et enregistre une preuve immuable SHA-256.
                </p>
              </div>
              <input
                required
                value={rndTitle}
                onChange={(e) => setRndTitle(e.target.value)}
                placeholder="Titre du tirage aléatoire"
                className="w-full rounded border border-white/15 bg-black px-3 py-2 text-xs text-white"
              />
              <div className="grid grid-cols-2 gap-3">
                <select
                  value={rndSurpriseId}
                  onChange={(e) => setRndSurpriseId(e.target.value)}
                  className="rounded border border-white/15 bg-black px-3 py-2 text-xs text-white"
                >
                  {data.catalog.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  required
                  value={rndWinnersCount}
                  onChange={(e) => setRndWinnersCount(Number(e.target.value))}
                  placeholder="Nombre de gagnants verrouillé"
                  className="rounded border border-white/15 bg-black px-3 py-2 text-xs text-white tabular-nums"
                />
              </div>
              <textarea
                value={rndEmails}
                onChange={(e) => setRndEmails(e.target.value)}
                rows={3}
                placeholder="Pool d’emails éligibles (laisser vide pour inclure tous les membres éligibles)"
                className="w-full rounded border border-white/15 bg-black px-3 py-2 text-xs text-white"
              />
              <div className="space-y-1.5 text-xs text-[#c5c5c5]">
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={rndIsMystery} onChange={(e) => setRndIsMystery(e.target.checked)} />
                  <span>Livrer aux gagnants en mode Surprise Mystère</span>
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={rndLegalRequired}
                    onChange={(e) => setRndLegalRequired(e.target.checked)}
                  />
                  <span>Exiger une vérification légale avant distribution</span>
                </label>
              </div>
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-2 rounded-md bg-white text-black px-5 py-2.5 text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                <Dices className="w-3.5 h-3.5" />
                <span>Exécuter le tirage cryptographique</span>
              </button>
            </form>
          )}

          {/* 6. ATTRIBUTION MANUELLE */}
          {subView === 'manual' && (
            <form onSubmit={handleManualAssign} className="rounded-lg border border-white/10 bg-[#0d0d0d] p-5 space-y-4 max-w-2xl">
              <h3 className="text-sm font-bold text-white border-b border-white/10 pb-2">
                Attribution manuelle tracée
              </h3>
              <select
                value={manSurpriseId}
                onChange={(e) => setManSurpriseId(e.target.value)}
                className="w-full rounded border border-white/15 bg-black px-3 py-2 text-xs text-white"
              >
                {data.catalog.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title} ({c.unitEstimatedCostFcfa} FCFA)
                  </option>
                ))}
              </select>
              <textarea
                required
                value={manEmails}
                onChange={(e) => setManEmails(e.target.value)}
                rows={3}
                placeholder="Email(s) membre(s) bénéficiaire(s), séparés par virgule ou retour ligne"
                className="w-full rounded border border-white/15 bg-black px-3 py-2 text-xs text-white"
              />
              <input
                required
                value={manReason}
                onChange={(e) => setManReason(e.target.value)}
                placeholder="Motif administratif obligatoire (ex: geste commercial fidélité, ambassadeur…)"
                className="w-full rounded border border-white/15 bg-black px-3 py-2 text-xs text-white"
              />
              <div className="flex flex-wrap items-center gap-4">
                <div className="flex items-center gap-2 text-xs text-[#c5c5c5]">
                  <span>Validité (jours) :</span>
                  <input
                    type="number"
                    min={1}
                    value={manValidityDays}
                    onChange={(e) => setManValidityDays(Number(e.target.value))}
                    className="w-20 rounded border border-white/15 bg-black px-2 py-1 text-xs text-white tabular-nums"
                  />
                </div>
                <label className="flex items-center gap-2 text-xs text-[#c5c5c5]">
                  <input type="checkbox" checked={manIsMystery} onChange={(e) => setManIsMystery(e.target.checked)} />
                  <span>Surprise Mystère</span>
                </label>
              </div>
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-2 rounded-md bg-white text-black px-5 py-2.5 text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Attribuer la surprise</span>
              </button>
            </form>
          )}

          {/* 7. BÉNÉFICIAIRES & SUIVI PHYSIQUE */}
          {subView === 'beneficiaries' && (
            <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-5 space-y-3">
              <h3 className="text-sm font-bold text-white border-b border-white/10 pb-2">
                Bénéficiaires & entitlements ({data.entitlements.length})
              </h3>
              {data.entitlements.length === 0 ? (
                <p className="text-xs text-[#8a8a8a] py-4">Aucune surprise attribuée pour le moment.</p>
              ) : (
                <div className="divide-y divide-white/10">
                  {data.entitlements.map((ent) => (
                    <div key={ent.id} className="py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
                      <div className="space-y-0.5">
                        <p className="font-bold text-white">
                          {ent.memberEmail} · <span className="font-normal text-[#c5c5c5]">{ent.surpriseTitle}</span>
                        </p>
                        <p className="text-[11px] text-[#8a8a8a] tabular-nums">
                          Code : {ent.entitlementCode} · Statut : {ent.status} · Mode : {ent.attributionMode} · Restant :{' '}
                          {ent.remainingUses}/{ent.maxUses}
                          {ent.linkedOrderReference ? ` · Billet QR : ${ent.linkedOrderReference}` : ''}
                        </p>
                      </div>
                      {ent.physicalStatus && ent.physicalStatus !== 'delivered' && ent.physicalStatus !== 'cancelled' && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <Package className="w-3.5 h-3.5 text-[#8a8a8a]" />
                          <span className="text-[11px] text-[#9a9a9a] mr-1">{ent.physicalStatus}</span>
                          {ent.physicalStatus === 'reserved' && (
                            <button
                              type="button"
                              onClick={() => void handlePhysicalUpdate(ent.id, 'preparing')}
                              className="rounded border border-white/20 px-2 py-1 text-[11px] text-white cursor-pointer"
                            >
                              Préparer
                            </button>
                          )}
                          {(ent.physicalStatus === 'reserved' || ent.physicalStatus === 'preparing') && (
                            <button
                              type="button"
                              onClick={() => void handlePhysicalUpdate(ent.id, 'ready')}
                              className="rounded border border-white/20 px-2 py-1 text-[11px] text-white cursor-pointer"
                            >
                              Prêt
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void handlePhysicalUpdate(ent.id, 'delivered')}
                            className="rounded bg-white text-black px-2 py-1 text-[11px] font-bold cursor-pointer"
                          >
                            Confirmer remise
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 8. VALIDATIONS */}
          {subView === 'validations' && (
            <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-5 space-y-4">
              <h3 className="text-sm font-bold text-white border-b border-white/10 pb-2">
                File de validations administratives ({data.campaigns.filter((c) => c.status === 'pending_approval').length} en attente)
              </h3>
              {data.campaigns.length === 0 ? (
                <p className="text-xs text-[#8a8a8a]">Aucune campagne soumise pour le moment.</p>
              ) : (
                <div className="divide-y divide-white/10">
                  {data.campaigns.map((camp) => (
                    <div key={camp.id} className="py-4 space-y-3 text-xs">
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                        <div className="space-y-1">
                          <p className="font-bold text-white">
                            {camp.title} <span className="font-mono text-[#7a7a7a] font-normal">· {camp.code}</span>
                          </p>
                          <p className="text-[#9a9a9a]">
                            Mode : {camp.attributionMode} · {camp.selectedEmails.length} bénéficiaire(s) · Coût estimé :{' '}
                            {camp.estimatedCostFcfa.toLocaleString('fr-FR')} FCFA · Statut :{' '}
                            <strong className="text-white">{camp.status}</strong>
                          </p>
                          {camp.drawSeedHash && (
                            <p className="font-mono text-[10px] text-[#7a7a7a] break-all">
                              Preuve tirage SHA-256 : {camp.drawSeedHash}
                            </p>
                          )}
                        </div>
                        {camp.legalVerificationRequired && !camp.legalVerifiedAt && camp.status === 'pending_approval' && (
                          <button
                            type="button"
                            onClick={() => void handleVerifyLegal(camp.id)}
                            className="rounded border border-amber-400/40 px-3 py-1.5 text-[11px] font-semibold text-amber-300 cursor-pointer shrink-0"
                          >
                            Valider conformité légale
                          </button>
                        )}
                      </div>

                      {camp.status === 'pending_approval' && (
                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                          <input
                            type="text"
                            value={campNotes[camp.id] || ''}
                            onChange={(e) => setCampNotes((prev) => ({ ...prev, [camp.id]: e.target.value }))}
                            placeholder="Motif de validation ou refus obligatoire"
                            className="flex-1 rounded border border-white/15 bg-black px-3 py-2 text-xs text-white"
                          />
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleDecideCampaign(camp.id, 'approved')}
                            className="inline-flex items-center justify-center gap-1 rounded bg-white text-black px-3 py-2 text-xs font-bold cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Approuver & distribuer</span>
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleDecideCampaign(camp.id, 'rejected')}
                            className="inline-flex items-center justify-center gap-1 rounded border border-white/20 px-3 py-2 text-xs text-[#c5c5c5] cursor-pointer"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Refuser</span>
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 9. BUDGET & STOCKS */}
          {subView === 'budget_stock' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <form onSubmit={handleSaveBudget} className="lg:col-span-5 rounded-lg border border-white/10 bg-[#0d0d0d] p-5 space-y-4 self-start">
                <h3 className="text-sm font-bold text-white border-b border-white/10 pb-2">
                  Plafond budgétaire mensuel Surprises
                </h3>
                <div className="space-y-1 text-xs tabular-nums">
                  <p className="text-[#9a9a9a]">Consommé : {data.budget.consumedFcfa.toLocaleString('fr-FR')} FCFA</p>
                  <p className="text-[#9a9a9a]">Réservé (en validation) : {data.budget.reservedFcfa.toLocaleString('fr-FR')} FCFA</p>
                  <p className="text-emerald-300 font-bold">Restant : {data.budget.remainingFcfa.toLocaleString('fr-FR')} FCFA</p>
                </div>
                <input
                  type="number"
                  min={0}
                  value={budgetCapInput}
                  onChange={(e) => setBudgetCapInput(e.target.value)}
                  className="w-full rounded border border-white/15 bg-black px-3 py-2 text-xs text-white tabular-nums"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-md bg-white text-black px-4 py-2 text-xs font-bold cursor-pointer"
                >
                  Enregistrer le plafond
                </button>
              </form>

              <div className="lg:col-span-7 rounded-lg border border-white/10 bg-[#0d0d0d] p-5 space-y-3">
                <h3 className="text-sm font-bold text-white border-b border-white/10 pb-2">État des stocks en temps réel</h3>
                <div className="divide-y divide-white/10">
                  {data.catalog.map((c) => (
                    <div key={c.id} className="py-2.5 flex items-center justify-between text-xs tabular-nums">
                      <span className="text-white font-semibold">{c.title}</span>
                      <span className="text-[#9a9a9a]">
                        {c.stockTotal === null
                          ? 'Illimité (digital)'
                          : `Dispo : ${c.stockRemaining} · Rés : ${c.stockReserved} · Util : ${c.stockUsed} / ${c.stockTotal}`}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* 10. HISTORIQUE */}
          {subView === 'history' && (
            <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-5 space-y-3">
              <h3 className="text-sm font-bold text-white border-b border-white/10 pb-2">
                Journal d’audit & utilisations ({data.auditLogs.length})
              </h3>
              <div className="divide-y divide-white/10">
                {data.auditLogs.slice(0, 60).map((log) => (
                  <div key={log.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span>
                      <strong className="text-white">{log.action}</strong>{' '}
                      <span className="text-[#8a8a8a]">par {log.actorEmail} ({log.entityType})</span>
                    </span>
                    <span className="font-mono text-[11px] text-[#7a7a7a]">{formatDate(log.createdAt)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 11. ANALYTICS */}
          {subView === 'analytics' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-5 space-y-3">
                <h3 className="text-sm font-bold text-white border-b border-white/10 pb-2">Répartition par mode d’attribution</h3>
                {Object.entries(data.analytics.byMode).map(([mode, count]) => (
                  <div key={mode} className="flex items-center justify-between text-xs tabular-nums py-1">
                    <span className="text-[#c5c5c5] capitalize">{mode}</span>
                    <span className="font-bold text-white">{count}</span>
                  </div>
                ))}
              </div>
              <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-5 space-y-3">
                <h3 className="text-sm font-bold text-white border-b border-white/10 pb-2">Répartition par catégorie & coût réel</h3>
                {Object.entries(data.analytics.byCategory).length === 0 ? (
                  <p className="text-xs text-[#8a8a8a]">Aucune donnée encore distribuée.</p>
                ) : (
                  Object.entries(data.analytics.byCategory).map(([cat, stats]) => (
                    <div key={cat} className="flex items-center justify-between text-xs tabular-nums py-1">
                      <span className="text-[#c5c5c5] capitalize">{cat}</span>
                      <span className="text-white">
                        {stats.distributed} dist. · {stats.redeemed} util. · {stats.costFcfa.toLocaleString('fr-FR')} FCFA
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* 12. RÈGLES */}
          {subView === 'rules' && (
            <form onSubmit={handleCreateRule} className="rounded-lg border border-white/10 bg-[#0d0d0d] p-5 space-y-4 max-w-2xl">
              <h3 className="text-sm font-bold text-white border-b border-white/10 pb-2">
                Configurer une nouvelle règle de détection Surprise
              </h3>
              <input
                required
                value={ruleName}
                onChange={(e) => setRuleName(e.target.value)}
                placeholder="Nom de la règle"
                className="w-full rounded border border-white/15 bg-black px-3 py-2 text-xs text-white"
              />
              <div className="grid grid-cols-2 gap-3">
                <select
                  value={ruleSurpriseId}
                  onChange={(e) => setRuleSurpriseId(e.target.value)}
                  className="rounded border border-white/15 bg-black px-3 py-2 text-xs text-white"
                >
                  {data.catalog.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
                <select
                  value={ruleTrigger}
                  onChange={(e) => setRuleTrigger(e.target.value)}
                  className="rounded border border-white/15 bg-black px-3 py-2 text-xs text-white"
                >
                  <option value="event_attendance_milestone">Présences événements</option>
                  <option value="order_loyalty">Commandes confirmées</option>
                  <option value="account_seniority">Ancienneté compte</option>
                  <option value="inactivity_winback">Réactivation inactivité</option>
                  <option value="birthday_surprise">Anniversaire (avec consentement)</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="number"
                  min={1}
                  value={ruleMinAttended}
                  onChange={(e) => setRuleMinAttended(Number(e.target.value))}
                  placeholder="Seuil minimum"
                  className="rounded border border-white/15 bg-black px-3 py-2 text-xs text-white tabular-nums"
                />
                <input
                  type="number"
                  min={0}
                  value={ruleCooldown}
                  onChange={(e) => setRuleCooldown(Number(e.target.value))}
                  placeholder="Cooldown (jours)"
                  className="rounded border border-white/15 bg-black px-3 py-2 text-xs text-white tabular-nums"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-[#c5c5c5]">
                <input type="checkbox" checked={ruleAutoAssign} onChange={(e) => setRuleAutoAssign(e.target.checked)} />
                <span>Auto-attribution directe (autorisée uniquement pour les surprises digitales sans coût)</span>
              </label>
              <button
                type="submit"
                disabled={busy}
                className="rounded-md bg-white text-black px-5 py-2 text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                Créer la règle
              </button>
            </form>
          )}
        </>
      )}
    </div>
  );
};

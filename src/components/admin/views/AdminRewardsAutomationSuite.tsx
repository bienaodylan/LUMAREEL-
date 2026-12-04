import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Cpu,
  Gift,
  Layers,
  Loader2,
  PackageCheck,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Tag,
  TrendingUp,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react';
import { apiFetchJson } from '../../../lib/apiClient';
import { useApp } from '../../../context/AppContext';

export type AutomationSuiteMode = 'automation' | 'approvals' | 'performance';

interface ZeroResetReport {
  id: string;
  batchKey: string;
  executedBy: string;
  executedAt: string;
  reason: string;
  accountsScanned: number;
  accountsAffected: number;
  totalPointsZeroed: number;
  legacyVouchersPaused: number;
  allBalancesZero: boolean;
  historyPreserved: boolean;
  ordersAndTicketsUntouched: boolean;
}

interface EventBudgetRow {
  id: string;
  eventId: string | null;
  label: string;
  totalBudgetFcfa: number;
  reservedBudgetFcfa: number;
  consumedBudgetFcfa: number;
  remainingBudgetFcfa: number;
  maxCouponAmountFcfa: number;
  maxDiscountPercent: number;
  maxCouponsTotal: number;
  issuedCouponsCount: number;
  maxCouponsPerMember: number;
  allowStacking: boolean;
  isActive: boolean;
}

interface AutomationRuleRow {
  id: string;
  code: string;
  name: string;
  description: string;
  triggerType: string;
  benefitCategory: 'A' | 'B' | 'C';
  entitlementType: string;
  autoExecute: boolean;
  cooldownDays: number;
  maxPerMember: number;
  isActive: boolean;
}

interface SegmentRow {
  id: string;
  code: string;
  name: string;
  segmentType: string;
  criteriaLabel: string;
  memberCount: number;
  memberEmails: string[];
  proposedAdvantage: string;
  estimatedCostFcfa: number;
  computedAt: string;
}

interface RecommendationRow {
  id: string;
  segmentCode: string;
  segmentName: string;
  title: string;
  explanation: string;
  rationaleMetrics: Record<string, string | number>;
  recommendedCategory: 'A' | 'B' | 'C';
  entitlementType: string;
  suggestedOffer: {
    title: string;
    discountType?: 'percentage' | 'fixed';
    discountValue?: number;
    maxDiscountFcfa?: number;
    durationDays?: number;
  };
  targetEmails: string[];
  targetCount: number;
  estimatedCostFcfa: number;
  requiresApproval: boolean;
}

interface ApprovalRow {
  id: string;
  requestType: string;
  benefitCategory: 'A' | 'B' | 'C';
  title: string;
  summary: string;
  eligibilityCriteria: string;
  beneficiaryCount: number;
  beneficiaryEmails: string[];
  discountLabel?: string;
  estimatedMaxCostFcfa: number;
  budgetId?: string | null;
  expiresAt?: string | null;
  status: 'pending' | 'needs_verification' | 'approved' | 'rejected' | 'modified_approved';
  decisionNote?: string | null;
  decidedBy?: string | null;
  decidedAt?: string | null;
  createdBy: string;
  createdAt: string;
}

interface CouponRow {
  id: string;
  code: string;
  memberEmail: string;
  title: string;
  discountType: 'percentage' | 'fixed';
  discountValue: number;
  maxDiscountFcfa: number;
  faceValueFcfa: number;
  consumedDiscountFcfa: number;
  allowStacking: boolean;
  status: string;
  usedOrderId?: string | null;
  expiresAt: string | null;
  createdAt: string;
}

interface EntitlementRow {
  id: string;
  code: string;
  memberEmail: string;
  entitlementType: string;
  benefitCategory: 'A' | 'B' | 'C';
  title: string;
  description: string;
  status: string;
  fulfillmentStatus?: 'reserved' | 'preparing' | 'ready' | 'delivered' | 'cancelled' | null;
  remainingUses: number;
  maxUses: number;
  linkedOrderId?: string | null;
  linkedCouponCode?: string | null;
  grantedBy: string;
  grantedAt: string;
  expiresAt: string | null;
}

interface LegacyVoucherRow {
  id: string;
  userEmail: string;
  rewardTitle: string;
  pointsSpent: number;
  voucherCode: string;
  status: string;
  reviewNote?: string;
  createdAt: string;
}

interface RunLogRow {
  id: string;
  runType: string;
  triggeredBy: string;
  rulesEvaluated: number;
  categoryAGranted: number;
  approvalsQueued: number;
  recommendationsGenerated: number;
  notes: string[];
  createdAt: string;
}

interface PerformanceMetrics {
  plannedBudgetFcfa: number;
  reservedBudgetFcfa: number;
  consumedDiscountsFcfa: number;
  remainingBudgetFcfa: number;
  totalCouponFaceValueFcfa: number;
  realEconomicCostFcfa: number;
  totalCouponsIssued: number;
  totalCouponsUsed: number;
  totalCouponsAvailable: number;
  totalCouponsReserved: number;
  redemptionRatePercent: number;
  totalEntitlementsIssued: number;
  categoryAEntitlements: number;
  categoryBEntitlements: number;
  categoryCEntitlements: number;
  rewardedMembersCount: number;
  pendingApprovalsCount: number;
}

interface OverviewPayload {
  success: boolean;
  zeroResetReports: ZeroResetReport[];
  legacyVouchersPendingReview: LegacyVoucherRow[];
  budgets: EventBudgetRow[];
  automationRules: AutomationRuleRow[];
  segments: SegmentRow[];
  recommendations: RecommendationRow[];
  approvalRequests: ApprovalRow[];
  coupons: CouponRow[];
  entitlements: EntitlementRow[];
  automationRuns: RunLogRow[];
  performance: PerformanceMetrics;
}

interface AdminRewardsAutomationSuiteProps {
  mode: AutomationSuiteMode;
  onRefreshParent: () => Promise<void>;
  showToast: (message: string, type?: 'info' | 'success' | 'error') => void;
}

const formatFcfa = (n?: number | null) => `${Math.round(Number(n || 0)).toLocaleString('fr-FR')} FCFA`;

const formatDateShort = (iso?: string | null) => {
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

const CATEGORY_LABEL: Record<'A' | 'B' | 'C', string> = {
  A: 'Cat. A · Sans baisse de prix',
  B: 'Cat. B · Coupon / Réduction',
  C: 'Cat. C · Avantage exceptionnel',
};

export const AdminRewardsAutomationSuite: React.FC<AdminRewardsAutomationSuiteProps> = ({
  mode,
  onRefreshParent,
  showToast,
}) => {
  const { events } = useApp();
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [data, setData] = useState<OverviewPayload | null>(null);

  // Campaign / Proposal creation modal/drawer inline form
  const [showCampaignForm, setShowCampaignForm] = useState(false);
  const [cmpTitle, setCmpTitle] = useState('');
  const [cmpCategory, setCmpCategory] = useState<'A' | 'B' | 'C'>('B');
  const [cmpType, setCmpType] = useState<'coupon_campaign' | 'free_ticket' | 'vip_upgrade' | 'exceptional_gift' | 'message_campaign'>('coupon_campaign');
  const [cmpEmails, setCmpEmails] = useState('');
  const [cmpDiscountType, setCmpDiscountType] = useState<'percentage' | 'fixed'>('percentage');
  const [cmpDiscountVal, setCmpDiscountVal] = useState('10');
  const [cmpMaxDiscount, setCmpMaxDiscount] = useState('5000');
  const [cmpEventId, setCmpEventId] = useState('');
  const [cmpBudgetId, setCmpBudgetId] = useState('');
  const [cmpMessage, setCmpMessage] = useState('');
  const [cmpReason, setCmpReason] = useState('');

  // Budget form
  const [budLabel, setBudLabel] = useState('');
  const [budEventId, setBudEventId] = useState('');
  const [budTotal, setBudTotal] = useState('150000');
  const [budMaxCoupon, setBudMaxCoupon] = useState('10000');
  const [budMaxPct, setBudMaxPct] = useState('15');
  const [budMaxCoupons, setBudMaxCoupons] = useState('40');
  const [budAllowStacking, setBudAllowStacking] = useState(false);

  // Zero-reset form
  const [resetBatchKey, setResetBatchKey] = useState(`initial_clean_slate_${new Date().toISOString().slice(0, 10)}`);
  const [resetReason, setResetReason] = useState('Remise à zéro initiale propre — LUMARÉEL Rewards & Automation System');
  const [confirmResetArmed, setConfirmResetArmed] = useState(false);

  // Decision note map
  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});

  const showToastRef = React.useRef(showToast);
  showToastRef.current = showToast;

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetchJson<OverviewPayload>('/api/admin/rewards-automation/overview');
      if (res?.success) {
        setData(res);
      }
    } catch (err: any) {
      showToastRef.current(err?.message || 'Impossible de charger le moteur Rewards Automation.', 'error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const pendingApprovals = useMemo(
    () =>
      (data?.approvalRequests || []).filter(
        (a) => a.status === 'pending' || a.status === 'needs_verification'
      ),
    [data]
  );

  const physicalGifts = useMemo(
    () => (data?.entitlements || []).filter((e) => e.entitlementType === 'physical_gift'),
    [data]
  );

  const handleRunScan = async () => {
    setBusyKey('run_scan');
    try {
      const res = await apiFetchJson<{
        success: boolean;
        run: RunLogRow;
      }>('/api/admin/rewards-automation/run', { method: 'POST' });
      if (res?.success) {
        showToast(
          `Analyse terminée : ${res.run.categoryAGranted} Cat. A attribué(s), ${res.run.approvalsQueued} proposition(s) en attente de validation.`,
          'success'
        );
        await loadOverview();
      }
    } catch (err: any) {
      showToast(err?.message || 'Erreur lors du lancement du moteur.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleRule = async (rule: AutomationRuleRow, field: 'isActive' | 'autoExecute') => {
    setBusyKey(`rule_${rule.id}`);
    try {
      await apiFetchJson('/api/admin/rewards-automation/rules', {
        method: 'POST',
        body: JSON.stringify({
          id: rule.id,
          name: rule.name,
          benefitCategory: rule.benefitCategory,
          [field]: !rule[field],
        }),
      });
      showToast('Règle mise à jour.', 'success');
      await loadOverview();
    } catch (err: any) {
      showToast(err?.message || 'Modification refusée par les règles de sécurité.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const prefillCampaignFromRecommendation = (rec: RecommendationRow) => {
    setCmpTitle(rec.suggestedOffer.title || rec.title);
    setCmpCategory(rec.recommendedCategory);
    setCmpType(
      rec.recommendedCategory === 'B'
        ? 'coupon_campaign'
        : rec.entitlementType === 'vip_upgrade'
          ? 'vip_upgrade'
          : 'message_campaign'
    );
    setCmpEmails(rec.targetEmails.join(', '));
    setCmpDiscountType(rec.suggestedOffer.discountType || 'percentage');
    setCmpDiscountVal(String(rec.suggestedOffer.discountValue || 10));
    setCmpMaxDiscount(String(rec.suggestedOffer.maxDiscountFcfa || 5000));
    setCmpReason(rec.explanation);
    setCmpMessage(rec.suggestedOffer.title);
    setShowCampaignForm(true);
  };

  const handleSubmitCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    const emails = cmpEmails
      .split(/[\s,;]+/)
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s.includes('@'));
    if (!cmpTitle.trim() || emails.length === 0) {
      showToast('Veuillez renseigner un titre et au moins un e-mail membre.', 'error');
      return;
    }
    setBusyKey('submit_campaign');
    try {
      await apiFetchJson('/api/admin/rewards-automation/campaigns', {
        method: 'POST',
        body: JSON.stringify({
          title: cmpTitle.trim(),
          benefitCategory: cmpCategory,
          campaignType: cmpType,
          targetEmails: emails,
          budgetId: cmpBudgetId || undefined,
          discountType: cmpCategory === 'B' ? cmpDiscountType : cmpType === 'free_ticket' ? 'free_ticket' : 'perk',
          discountValue: Number(cmpDiscountVal || 0),
          maxDiscountFcfa: Number(cmpMaxDiscount || 5000),
          allowedEventIds: cmpEventId ? [cmpEventId] : [],
          eventIdForFreeTicket: cmpType === 'free_ticket' && cmpEventId ? cmpEventId : undefined,
          messageTitle: cmpTitle.trim(),
          messageBody: cmpMessage.trim() || cmpTitle.trim(),
          reason: cmpReason.trim() || 'Soumis depuis Rewards Automation',
        }),
      });
      showToast('Campagne soumise à la file Validations & Décisions (aucun coupon émis avant approbation).', 'success');
      setShowCampaignForm(false);
      setCmpTitle('');
      setCmpEmails('');
      setCmpReason('');
      await loadOverview();
    } catch (err: any) {
      showToast(err?.message || 'Impossible de préparer la campagne.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDecideApproval = async (
    approvalId: string,
    decision: 'approve' | 'reject' | 'request_verification'
  ) => {
    setBusyKey(`apr_${approvalId}_${decision}`);
    try {
      const res = await apiFetchJson<{
        success: boolean;
        issuedCoupons?: CouponRow[];
        issuedOrders?: Array<{ reference: string }>;
        issuedEntitlements?: EntitlementRow[];
      }>(`/api/admin/rewards-automation/approvals/${approvalId}/decide`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          note: decisionNotes[approvalId] || undefined,
        }),
      });
      if (res?.success) {
        if (decision === 'approve') {
          const summaryParts: string[] = [];
          if (res.issuedCoupons?.length) summaryParts.push(`${res.issuedCoupons.length} coupon(s)`);
          if (res.issuedOrders?.length) summaryParts.push(`${res.issuedOrders.length} billet(s) QR réel(s)`);
          if (res.issuedEntitlements?.length && !res.issuedCoupons?.length && !res.issuedOrders?.length) {
            summaryParts.push(`${res.issuedEntitlements.length} droit(s)`);
          }
          showToast(
            `Approuvé et exécuté${summaryParts.length ? ` : ${summaryParts.join(', ')}` : ''}.`,
            'success'
          );
        } else if (decision === 'reject') {
          showToast('Proposition refusée : aucun coupon ni avantage n’a été émis.', 'info');
        } else {
          showToast('Vérification complémentaire demandée.', 'info');
        }
        await loadOverview();
        await onRefreshParent();
      }
    } catch (err: any) {
      showToast(err?.message || 'Erreur lors du traitement de la décision.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDecideLegacyVoucher = async (redemptionId: string, decision: 'approve' | 'cancel') => {
    setBusyKey(`leg_${redemptionId}`);
    try {
      await apiFetchJson(`/api/admin/rewards-automation/legacy-vouchers/${redemptionId}/decide`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      });
      showToast(
        decision === 'approve' ? 'Bon hérité réactivé.' : 'Bon hérité annulé définitivement.',
        'success'
      );
      await loadOverview();
      await onRefreshParent();
    } catch (err: any) {
      showToast(err?.message || 'Erreur sur le bon hérité.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleUpdateFulfillment = async (
    entitlementId: string,
    status: 'preparing' | 'ready' | 'delivered' | 'cancelled'
  ) => {
    setBusyKey(`ful_${entitlementId}`);
    try {
      await apiFetchJson(`/api/admin/rewards-automation/entitlements/${entitlementId}/fulfillment`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      showToast(`Statut cadeau mis à jour : ${status}.`, 'success');
      await loadOverview();
    } catch (err: any) {
      showToast(err?.message || 'Impossible de mettre à jour le suivi de remise.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!budLabel.trim()) return;
    setBusyKey('save_budget');
    try {
      await apiFetchJson('/api/admin/rewards-automation/budgets', {
        method: 'POST',
        body: JSON.stringify({
          label: budLabel.trim(),
          eventId: budEventId || null,
          totalBudgetFcfa: Number(budTotal || 0),
          maxCouponAmountFcfa: Number(budMaxCoupon || 10000),
          maxDiscountPercent: Number(budMaxPct || 15),
          maxCouponsTotal: Number(budMaxCoupons || 40),
          allowStacking: budAllowStacking,
        }),
      });
      showToast('Budget promotionnel enregistré.', 'success');
      setBudLabel('');
      setBudEventId('');
      await loadOverview();
    } catch (err: any) {
      showToast(err?.message || 'Impossible d’enregistrer ce budget.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleExecuteZeroReset = async () => {
    if (!confirmResetArmed) {
      setConfirmResetArmed(true);
      return;
    }
    setBusyKey('zero_reset');
    try {
      const res = await apiFetchJson<{
        success: boolean;
        alreadyExecuted: boolean;
        report: ZeroResetReport;
      }>('/api/admin/rewards-automation/zero-reset', {
        method: 'POST',
        body: JSON.stringify({
          batchKey: resetBatchKey.trim(),
          reason: resetReason.trim(),
        }),
      });
      if (res?.success) {
        showToast(
          res.alreadyExecuted
            ? `Ce lot (${res.report.batchKey}) a déjà été exécuté (protection anti-doublon active).`
            : `Remise à zéro exécutée : ${res.report.accountsAffected} compte(s) régularisé(s), ${res.report.totalPointsZeroed} GP ramenés à 0. Historique conservé.`,
          'success'
        );
        setConfirmResetArmed(false);
        await loadOverview();
        await onRefreshParent();
      }
    } catch (err: any) {
      showToast(err?.message || 'Erreur lors de la remise à zéro.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  if (loading || !data) {
    return (
      <div className="py-16 flex flex-col items-center justify-center gap-2 text-xs text-[#8a8a8a]">
        <Loader2 className="w-5 h-5 animate-spin" />
        <span>Chargement du moteur LUMARÉEL Rewards Automation…</span>
      </div>
    );
  }

  const perf = data.performance;

  // ============================================================================
  // MODE 1 : REWARDS AUTOMATION (MOTEUR DE RÈGLES + SEGMENTS + INTELLIGENCE)
  // ============================================================================
  if (mode === 'automation') {
    return (
      <div className="space-y-6">
        {/* Top Control Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-white/10 bg-[#0d0d0d] p-4">
          <div>
            <p className="text-[10px] uppercase tracking-[0.18em] text-[#8a8a8a]">
              Moteur Déterministe · Rewards Intelligence (Lecture & Propositions)
            </p>
            <h2 className="mt-1 text-base font-semibold text-white">
              Automatisation fidélité sous gouvernance commerciale
            </h2>
            <p className="mt-0.5 text-xs text-[#a3a3a3]">
              Catégorie A automatisable sans baisse de prix · Catégories B & C strictement soumises à validation humaine.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowCampaignForm((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#151515] px-3 py-2 text-xs font-medium text-white hover:bg-[#1e1e1e] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Préparer une campagne</span>
            </button>
            <button
              type="button"
              onClick={handleRunScan}
              disabled={busyKey === 'run_scan'}
              className="inline-flex items-center gap-1.5 rounded-md bg-white px-3.5 py-2 text-xs font-semibold text-black hover:bg-neutral-200 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {busyKey === 'run_scan' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
              <span>Lancer l’analyse</span>
            </button>
          </div>
        </div>

        {/* KPIs */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-4">
            <p className="text-[10px] uppercase tracking-[0.14em] text-[#8a8a8a]">Règles actives</p>
            <p className="mt-1.5 text-2xl font-semibold tabular-nums text-white">
              {data.automationRules.filter((r) => r.isActive).length} / {data.automationRules.length}
            </p>
          </div>
          <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-4">
            <p className="text-[10px] uppercase tracking-[0.14em] text-[#8a8a8a]">Avantages Cat. A émis</p>
            <p className="mt-1.5 text-2xl font-semibold tabular-nums text-white">
              {perf.categoryAEntitlements}
            </p>
          </div>
          <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-4">
            <p className="text-[10px] uppercase tracking-[0.14em] text-[#8a8a8a]">En attente de validation</p>
            <p className="mt-1.5 text-2xl font-semibold tabular-nums text-white">
              {perf.pendingApprovalsCount}
            </p>
          </div>
          <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-4">
            <p className="text-[10px] uppercase tracking-[0.14em] text-[#8a8a8a]">Segments calculés</p>
            <p className="mt-1.5 text-2xl font-semibold tabular-nums text-white">
              {data.segments.length}
            </p>
          </div>
        </div>

        {/* Inline Campaign / Proposal Builder */}
        {showCampaignForm && (
          <form
            onSubmit={handleSubmitCampaign}
            className="rounded-lg border border-white/20 bg-[#0d0d0d] p-5 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <h3 className="text-sm font-semibold text-white">Préparer une campagne ou proposition</h3>
                <p className="text-xs text-[#9a9a9a]">
                  Toute campagne sensible est envoyée dans Validations & Décisions avant émission.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCampaignForm(false)}
                className="text-xs text-[#9a9a9a] hover:text-white cursor-pointer"
              >
                Fermer
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] text-[#b5b5b5]">Titre de la campagne *</label>
                <input
                  required
                  value={cmpTitle}
                  onChange={(e) => setCmpTitle(e.target.value)}
                  placeholder="Ex : Réactivation Fidèles -10 %"
                  className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white focus:border-white/30 focus:outline-none"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] text-[#b5b5b5]">Catégorie d’avantage</label>
                <select
                  value={cmpCategory}
                  onChange={(e) => {
                    const next = e.target.value as 'A' | 'B' | 'C';
                    setCmpCategory(next);
                    if (next === 'B') setCmpType('coupon_campaign');
                    else if (next === 'C') setCmpType('free_ticket');
                    else setCmpType('message_campaign');
                  }}
                  className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white focus:outline-none"
                >
                  <option value="A">Catégorie A (Sans baisse de prix)</option>
                  <option value="B">Catégorie B (Coupon / Réduction contrôlée)</option>
                  <option value="C">Catégorie C (Billet gratuit / VIP / Cadeau physique)</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] text-[#b5b5b5]">Type d’opération</label>
                <select
                  value={cmpType}
                  onChange={(e) => setCmpType(e.target.value as any)}
                  className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white focus:outline-none"
                >
                  <option value="coupon_campaign">Campagne coupons (Cat. B)</option>
                  <option value="free_ticket">Billet gratuit QR réel (Cat. C)</option>
                  <option value="vip_upgrade">Surclassement VIP (Cat. C)</option>
                  <option value="exceptional_gift">Cadeau physique suivi (Cat. C)</option>
                  <option value="message_campaign">Campagne message ciblé</option>
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] text-[#b5b5b5]">E-mails des bénéficiaires (séparés par virgule) *</label>
              <textarea
                required
                rows={2}
                value={cmpEmails}
                onChange={(e) => setCmpEmails(e.target.value)}
                placeholder="membre1@exemple.com, membre2@exemple.com"
                className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white focus:outline-none"
              />
            </div>

            {cmpCategory === 'B' && (
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] text-[#b5b5b5]">Type de remise</label>
                  <select
                    value={cmpDiscountType}
                    onChange={(e) => setCmpDiscountType(e.target.value as 'percentage' | 'fixed')}
                    className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white"
                  >
                    <option value="percentage">Pourcentage (%)</option>
                    <option value="fixed">Montant fixe (FCFA)</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] text-[#b5b5b5]">Valeur</label>
                  <input
                    type="number"
                    min={1}
                    value={cmpDiscountVal}
                    onChange={(e) => setCmpDiscountVal(e.target.value)}
                    className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] text-[#b5b5b5]">Plafond / coupon (FCFA)</label>
                  <input
                    type="number"
                    min={500}
                    value={cmpMaxDiscount}
                    onChange={(e) => setCmpMaxDiscount(e.target.value)}
                    className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] text-[#b5b5b5]">Budget promotionnel</label>
                  <select
                    value={cmpBudgetId}
                    onChange={(e) => setCmpBudgetId(e.target.value)}
                    className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white"
                  >
                    <option value="">Budget actif par défaut</option>
                    {data.budgets.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.label} (Reste {formatFcfa(b.remainingBudgetFcfa)})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] text-[#b5b5b5]">Événement autorisé (optionnel / requis billet gratuit)</label>
                <select
                  value={cmpEventId}
                  onChange={(e) => setCmpEventId(e.target.value)}
                  className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white"
                >
                  <option value="">Tous les événements publiés</option>
                  {events.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.title}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] text-[#b5b5b5]">Motif commercial & message membre</label>
                <input
                  value={cmpMessage}
                  onChange={(e) => setCmpMessage(e.target.value)}
                  placeholder="Message envoyé uniquement après validation administrateur"
                  className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="submit"
                disabled={busyKey === 'submit_campaign'}
                className="inline-flex items-center gap-2 rounded-md bg-white px-4 py-2 text-xs font-semibold text-black hover:bg-neutral-200 disabled:opacity-50 cursor-pointer"
              >
                {busyKey === 'submit_campaign' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Soumettre à Validations & Décisions</span>
              </button>
            </div>
          </form>
        )}

        {/* Deterministic Rules Table */}
        <div className="rounded-lg border border-white/10 bg-[#0d0d0d] overflow-hidden">
          <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
            <div className="flex items-center gap-2">
              <Cpu className="w-4 h-4 text-white/70" />
              <h3 className="text-sm font-semibold text-white">Règles déterministes (Catégories A, B, C)</h3>
            </div>
            <span className="text-[11px] text-[#8a8a8a]">
              Protection serveur : Cat. B & C ne peuvent jamais s’exécuter sans validation
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/10 bg-[#111] text-[10px] uppercase tracking-wider text-[#8a8a8a]">
                <tr>
                  <th className="px-4 py-2.5">Règle</th>
                  <th className="px-4 py-2.5">Catégorie</th>
                  <th className="px-4 py-2.5">Exécution</th>
                  <th className="px-4 py-2.5 text-right">Cooldown / Max</th>
                  <th className="px-4 py-2.5 text-right">Statut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {data.automationRules.map((rule) => (
                  <tr key={rule.id} className="hover:bg-white/[0.02]">
                    <td className="px-4 py-3">
                      <p className="font-medium text-white">{rule.name}</p>
                      <p className="text-[11px] text-[#8a8a8a] mt-0.5">{rule.description}</p>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-[#d4d4d4]">
                      {CATEGORY_LABEL[rule.benefitCategory]}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {rule.benefitCategory === 'A' ? (
                        <button
                          type="button"
                          onClick={() => handleToggleRule(rule, 'autoExecute')}
                          disabled={busyKey === `rule_${rule.id}`}
                          className="text-xs underline underline-offset-4 text-white hover:text-neutral-300 cursor-pointer"
                        >
                          {rule.autoExecute ? 'Automatique (autorisé)' : 'Manuel'}
                        </button>
                      ) : (
                        <span className="text-[11px] text-[#a3a3a3]">Validation admin obligatoire</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-[#b5b5b5]">
                      {rule.cooldownDays}j / {rule.maxPerMember}×
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleToggleRule(rule, 'isActive')}
                        disabled={busyKey === `rule_${rule.id}`}
                        className={`rounded border px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                          rule.isActive
                            ? 'border-white/30 bg-white text-black'
                            : 'border-white/10 bg-[#141414] text-[#8a8a8a]'
                        }`}
                      >
                        {rule.isActive ? 'Active' : 'En pause'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Segments & Rewards Intelligence */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Auto-segments */}
          <div className="rounded-lg border border-white/10 bg-[#0d0d0d] overflow-hidden">
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-white/70" />
                <h3 className="text-sm font-semibold text-white">Segments dynamiques réels</h3>
              </div>
              <span className="text-[11px] text-[#8a8a8a] tabular-nums">{data.segments.length} segments</span>
            </div>
            <div className="divide-y divide-white/[0.06]">
              {data.segments.map((seg) => (
                <div key={seg.id} className="px-5 py-3.5 flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-white">{seg.name}</p>
                    <p className="text-[11px] text-[#8a8a8a] mt-0.5">{seg.criteriaLabel}</p>
                    <p className="text-[11px] text-[#b5b5b5] mt-1">{seg.proposedAdvantage}</p>
                  </div>
                  <div className="text-right shrink-0 space-y-1">
                    <p className="font-mono text-sm font-semibold text-white tabular-nums">
                      {seg.memberCount} membre{seg.memberCount > 1 ? 's' : ''}
                    </p>
                    <p className="font-mono text-[10px] text-[#8a8a8a] tabular-nums">
                      Coût est. {formatFcfa(seg.estimatedCostFcfa)}
                    </p>
                    {seg.memberCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setCmpTitle(`Campagne — ${seg.name}`);
                          setCmpEmails(seg.memberEmails.join(', '));
                          setCmpCategory(seg.estimatedCostFcfa > 0 ? 'B' : 'A');
                          setCmpType(seg.estimatedCostFcfa > 0 ? 'coupon_campaign' : 'message_campaign');
                          setShowCampaignForm(true);
                        }}
                        className="text-[11px] text-white underline underline-offset-4 hover:text-neutral-300 cursor-pointer"
                      >
                        Créer campagne
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Explainable Intelligence Recommendations */}
          <div className="rounded-lg border border-white/10 bg-[#0d0d0d] overflow-hidden">
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-white/70" />
                <h3 className="text-sm font-semibold text-white">Recommandations explicables (Intelligence)</h3>
              </div>
              <span className="text-[11px] text-[#8a8a8a]">Lecture & proposition uniquement</span>
            </div>
            {data.recommendations.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#8a8a8a]">
                Aucune recommandation comportementale active pour le moment. Les recommandations apparaîtront automatiquement dès que l’activité membres (commandes, présences, inactivité) alimentera les segments.
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {data.recommendations.map((rec) => (
                  <div key={rec.id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-[10px] uppercase tracking-wider text-[#8a8a8a]">
                          {CATEGORY_LABEL[rec.recommendedCategory]} · {rec.segmentName}
                        </p>
                        <p className="text-xs font-semibold text-white mt-0.5">{rec.title}</p>
                      </div>
                      <span className="font-mono text-xs text-white tabular-nums shrink-0">
                        {rec.targetCount} membre(s)
                      </span>
                    </div>
                    <p className="text-[11px] text-[#a3a3a3] leading-relaxed">{rec.explanation}</p>
                    <div className="flex items-center justify-between pt-1">
                      <span className="font-mono text-[11px] text-[#8a8a8a] tabular-nums">
                        Coût estimé : {formatFcfa(rec.estimatedCostFcfa)}
                      </span>
                      <button
                        type="button"
                        onClick={() => prefillCampaignFromRecommendation(rec)}
                        className="rounded border border-white/20 bg-[#151515] px-3 py-1.5 text-[11px] font-medium text-white hover:bg-white hover:text-black transition cursor-pointer"
                      >
                        Préparer pour validation
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Execution History */}
        <div className="rounded-lg border border-white/10 bg-[#0d0d0d] overflow-hidden">
          <div className="border-b border-white/10 px-5 py-3.5 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">Journal d’exécution du moteur</h3>
            <span className="text-[11px] text-[#8a8a8a] tabular-nums">{data.automationRuns.length} exécution(s)</span>
          </div>
          {data.automationRuns.length === 0 ? (
            <p className="p-6 text-xs text-[#8a8a8a]">Aucune exécution enregistrée. Cliquez sur « Lancer l’analyse ».</p>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {data.automationRuns.slice(0, 8).map((run) => (
                <div key={run.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="font-mono text-[11px] text-[#a3a3a3]">{formatDateShort(run.createdAt)}</span>
                    <span className="mx-2 text-white/20">·</span>
                    <span className="text-white">{run.triggeredBy}</span>
                  </div>
                  <div className="font-mono text-[11px] text-[#b5b5b5] tabular-nums">
                    {run.rulesEvaluated} règles · {run.categoryAGranted} Cat. A · {run.approvalsQueued} en attente · {run.recommendationsGenerated} recos
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ============================================================================
  // MODE 2 : VALIDATIONS & DÉCISIONS (APPROBATION HUMAINE + REMISE À ZÉRO + CADEAUX)
  // ============================================================================
  if (mode === 'approvals') {
    return (
      <div className="space-y-6">
        {/* Pending Approval Queue */}
        <div className="rounded-lg border border-white/10 bg-[#0d0d0d] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-5 py-4">
            <div>
              <p className="text-[10px] uppercase tracking-[0.18em] text-[#8a8a8a]">
                Validation Humaine Obligatoire · Catégories B & C
              </p>
              <h2 className="mt-0.5 text-base font-semibold text-white">
                File de décisions commerciales ({pendingApprovals.length} en attente)
              </h2>
            </div>
            <button
              type="button"
              onClick={() => void loadOverview()}
              className="inline-flex items-center gap-1.5 rounded-md border border-white/15 px-3 py-1.5 text-xs text-white hover:bg-[#171717] cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Actualiser</span>
            </button>
          </div>

          {pendingApprovals.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <ShieldCheck className="w-6 h-6 text-white/40 mx-auto" />
              <p className="text-xs font-medium text-white">Aucune décision en attente</p>
              <p className="text-[11px] text-[#8a8a8a]">
                Toutes les demandes de coupons, réductions, billets gratuits et privilèges exceptionnels ont été traitées.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-white/10">
              {pendingApprovals.map((item) => {
                const matchedBudget = data.budgets.find((b) => b.id === item.budgetId) || data.budgets[0];
                return (
                  <div key={item.id} className="p-5 space-y-3.5">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-[10px] uppercase tracking-wider text-[#9a9a9a]">
                          <span>{CATEGORY_LABEL[item.benefitCategory]}</span>
                          <span>·</span>
                          <span>{item.requestType}</span>
                          {item.status === 'needs_verification' && (
                            <>
                              <span>·</span>
                              <span className="text-amber-400">Vérification demandée</span>
                            </>
                          )}
                        </div>
                        <h3 className="text-sm font-semibold text-white">{item.title}</h3>
                        <p className="text-xs text-[#a3a3a3]">{item.summary}</p>
                        <p className="text-[11px] text-[#7a7a7a]">
                          Critères : {item.eligibilityCriteria} · Créé par {item.createdBy} le {formatDateShort(item.createdAt)}
                        </p>
                      </div>
                      <div className="text-left sm:text-right font-mono text-xs tabular-nums shrink-0 space-y-1">
                        <p className="text-white font-semibold">
                          {item.beneficiaryCount} bénéficiaire{item.beneficiaryCount > 1 ? 's' : ''}
                        </p>
                        {item.discountLabel && <p className="text-[#d4d4d4]">{item.discountLabel}</p>}
                        <p className="text-[#9a9a9a]">Coût max : {formatFcfa(item.estimatedMaxCostFcfa)}</p>
                        {matchedBudget && item.benefitCategory === 'B' && (
                          <p className="text-[11px] text-[#7a7a7a]">
                            Budget restant : {formatFcfa(matchedBudget.remainingBudgetFcfa)}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-1">
                      <input
                        value={decisionNotes[item.id] || ''}
                        onChange={(e) =>
                          setDecisionNotes((prev) => ({ ...prev, [item.id]: e.target.value }))
                        }
                        placeholder="Note de décision administrative (optionnelle)…"
                        className="flex-1 rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white placeholder:text-[#666] focus:outline-none"
                      />
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleDecideApproval(item.id, 'approve')}
                          disabled={busyKey !== null}
                          className="inline-flex items-center gap-1.5 rounded-md bg-white px-3.5 py-2 text-xs font-semibold text-black hover:bg-neutral-200 disabled:opacity-50 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Approuver</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDecideApproval(item.id, 'request_verification')}
                          disabled={busyKey !== null}
                          className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#151515] px-3 py-2 text-xs text-[#d4d4d4] hover:text-white cursor-pointer"
                        >
                          <Clock className="w-3.5 h-3.5" />
                          <span>Vérifier</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDecideApproval(item.id, 'reject')}
                          disabled={busyKey !== null}
                          className="inline-flex items-center gap-1.5 rounded-md border border-red-500/30 bg-red-950/20 px-3 py-2 text-xs text-red-300 hover:bg-red-950/40 cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Refuser</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Legacy Pre-Reset Vouchers Pending Review */}
        {data.legacyVouchersPendingReview.length > 0 && (
          <div className="rounded-lg border border-white/10 bg-[#0d0d0d] overflow-hidden">
            <div className="border-b border-white/10 px-5 py-3.5">
              <h3 className="text-sm font-semibold text-white">
                Bons hérités mis en révision après remise à zéro ({data.legacyVouchersPendingReview.length})
              </h3>
            </div>
            <div className="divide-y divide-white/[0.06]">
              {data.legacyVouchersPendingReview.map((v) => (
                <div key={v.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div>
                    <p className="font-medium text-white">
                      {v.rewardTitle} · <span className="font-mono">{v.voucherCode}</span>
                    </p>
                    <p className="text-[11px] text-[#8a8a8a]">
                      {v.userEmail} · {v.pointsSpent} GP · {formatDateShort(v.createdAt)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleDecideLegacyVoucher(v.id, 'approve')}
                      disabled={busyKey === `leg_${v.id}`}
                      className="rounded border border-white/20 bg-white px-3 py-1.5 text-[11px] font-semibold text-black cursor-pointer"
                    >
                      Maintenir actif
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDecideLegacyVoucher(v.id, 'cancel')}
                      disabled={busyKey === `leg_${v.id}`}
                      className="rounded border border-white/15 px-3 py-1.5 text-[11px] text-[#a3a3a3] hover:text-white cursor-pointer"
                    >
                      Annuler
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Physical Gifts Handover Workflow */}
        <div className="rounded-lg border border-white/10 bg-[#0d0d0d] overflow-hidden">
          <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
            <div className="flex items-center gap-2">
              <PackageCheck className="w-4 h-4 text-white/70" />
              <h3 className="text-sm font-semibold text-white">Suivi de remise des cadeaux physiques</h3>
            </div>
            <span className="text-[11px] text-[#8a8a8a] tabular-nums">{physicalGifts.length} cadeau(x)</span>
          </div>
          {physicalGifts.length === 0 ? (
            <p className="p-6 text-xs text-[#8a8a8a]">
              Aucun cadeau physique attribué pour le moment. Parcours : réservé → en préparation → prêt → remis.
            </p>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {physicalGifts.map((gift) => (
                <div key={gift.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div>
                    <p className="font-medium text-white">
                      {gift.title} · <span className="font-mono text-[#b5b5b5]">{gift.code}</span>
                    </p>
                    <p className="text-[11px] text-[#8a8a8a]">
                      {gift.memberEmail} · Statut : <span className="text-white uppercase">{gift.fulfillmentStatus || 'reserved'}</span>
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {gift.fulfillmentStatus === 'reserved' && (
                      <button
                        type="button"
                        onClick={() => handleUpdateFulfillment(gift.id, 'preparing')}
                        className="rounded border border-white/20 px-2.5 py-1 text-[11px] text-white hover:bg-white hover:text-black cursor-pointer"
                      >
                        Passer en préparation
                      </button>
                    )}
                    {(gift.fulfillmentStatus === 'reserved' || gift.fulfillmentStatus === 'preparing') && (
                      <button
                        type="button"
                        onClick={() => handleUpdateFulfillment(gift.id, 'ready')}
                        className="rounded border border-white/20 px-2.5 py-1 text-[11px] text-white hover:bg-white hover:text-black cursor-pointer"
                      >
                        Marquer prêt au retrait
                      </button>
                    )}
                    {gift.fulfillmentStatus !== 'delivered' && gift.fulfillmentStatus !== 'cancelled' && (
                      <button
                        type="button"
                        onClick={() => handleUpdateFulfillment(gift.id, 'delivered')}
                        className="rounded bg-white px-2.5 py-1 text-[11px] font-semibold text-black hover:bg-neutral-200 cursor-pointer"
                      >
                        Confirmer remis
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Initial Global Zero-Reset Control & Audit Report */}
        <div className="rounded-lg border border-white/15 bg-[#0d0d0d] p-5 space-y-4">
          <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <RotateCcw className="w-4 h-4 text-white/80" />
                <h3 className="text-sm font-semibold text-white">
                  Remise à zéro comptable des Gift Points (Base propre idempotente)
                </h3>
              </div>
              <p className="text-xs text-[#9a9a9a]">
                Ramène tous les soldes disponibles à 0 via écriture d’ajustement traçable. Ne supprime jamais l’historique, les commandes, les billets ni les Black Cards.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[11px] text-[#b5b5b5]">Clé d’idempotence du lot (empêche toute double exécution)</label>
              <input
                value={resetBatchKey}
                onChange={(e) => setResetBatchKey(e.target.value)}
                className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 font-mono text-xs text-white"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] text-[#b5b5b5]">Motif officiel</label>
              <input
                value={resetReason}
                onChange={(e) => setResetReason(e.target.value)}
                className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[11px] text-[#8a8a8a] flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>Les anciens bons non utilisés sont placés en statut « révision administrative ».</span>
            </p>
            <button
              type="button"
              onClick={handleExecuteZeroReset}
              disabled={busyKey === 'zero_reset'}
              className={`inline-flex items-center gap-2 rounded-md px-4 py-2 text-xs font-semibold transition cursor-pointer ${
                confirmResetArmed
                  ? 'bg-red-600 text-white hover:bg-red-500'
                  : 'border border-white/25 bg-[#151515] text-white hover:bg-white hover:text-black'
              }`}
            >
              {busyKey === 'zero_reset' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>
                {confirmResetArmed
                  ? 'Confirmer l’exécution de la remise à zéro'
                  : 'Exécuter la remise à zéro propre'}
              </span>
            </button>
          </div>

          {data.zeroResetReports.length > 0 && (
            <div className="border-t border-white/10 pt-3 space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#9a9a9a]">
                Rapports de réinitialisation ({data.zeroResetReports.length})
              </p>
              {data.zeroResetReports.map((rep) => (
                <div
                  key={rep.id}
                  className="rounded border border-white/10 bg-[#111] p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <p className="font-mono text-white">{rep.batchKey}</p>
                    <p className="text-[11px] text-[#8a8a8a]">
                      Par {rep.executedBy} · {formatDateShort(rep.executedAt)} · {rep.reason}
                    </p>
                  </div>
                  <div className="font-mono text-[11px] text-right tabular-nums text-[#d4d4d4]">
                    <p>
                      {rep.accountsAffected}/{rep.accountsScanned} comptes régularisés · {rep.totalPointsZeroed.toLocaleString('fr-FR')} GP remis à 0
                    </p>
                    <p className="text-emerald-400">
                      {rep.allBalancesZero ? 'Tous les soldes confirmés à 0 GP' : 'Vérification requise'} · Historique préservé
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ============================================================================
  // MODE 3 : PERFORMANCE & BUDGET (PROTECTION FINANCIÈRE & RÉSULTATS)
  // ============================================================================
  return (
    <div className="space-y-6">
      {/* Financial KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-4">
          <p className="text-[10px] uppercase tracking-[0.14em] text-[#8a8a8a]">Budget prévu</p>
          <p className="mt-1.5 text-xl font-semibold font-mono tabular-nums text-white">
            {formatFcfa(perf.plannedBudgetFcfa)}
          </p>
          <p className="mt-1 text-[11px] text-[#8a8a8a] font-mono tabular-nums">
            Restant : {formatFcfa(perf.remainingBudgetFcfa)}
          </p>
        </div>
        <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-4">
          <p className="text-[10px] uppercase tracking-[0.14em] text-[#8a8a8a]">Réservé / Consommé</p>
          <p className="mt-1.5 text-xl font-semibold font-mono tabular-nums text-white">
            {formatFcfa(perf.consumedDiscountsFcfa)}
          </p>
          <p className="mt-1 text-[11px] text-[#8a8a8a] font-mono tabular-nums">
            Réservé en cours : {formatFcfa(perf.reservedBudgetFcfa)}
          </p>
        </div>
        <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-4">
          <p className="text-[10px] uppercase tracking-[0.14em] text-[#8a8a8a]">Valeur faciale vs Coût réel</p>
          <p className="mt-1.5 text-xl font-semibold font-mono tabular-nums text-white">
            {formatFcfa(perf.realEconomicCostFcfa)}
          </p>
          <p className="mt-1 text-[11px] text-[#8a8a8a] font-mono tabular-nums">
            Faciale émise : {formatFcfa(perf.totalCouponFaceValueFcfa)}
          </p>
        </div>
        <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-4">
          <p className="text-[10px] uppercase tracking-[0.14em] text-[#8a8a8a]">Coupons utilisés / Membres</p>
          <p className="mt-1.5 text-xl font-semibold font-mono tabular-nums text-white">
            {perf.totalCouponsUsed} / {perf.totalCouponsIssued} ({perf.redemptionRatePercent} %)
          </p>
          <p className="mt-1 text-[11px] text-[#8a8a8a] font-mono tabular-nums">
            {perf.rewardedMembersCount} membre(s) récompensé(s)
          </p>
        </div>
      </div>

      {/* Budgets List + Creator */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-lg border border-white/10 bg-[#0d0d0d] overflow-hidden">
          <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
            <div className="flex items-center gap-2">
              <Wallet className="w-4 h-4 text-white/70" />
              <h3 className="text-sm font-semibold text-white">Budgets promotionnels par événement</h3>
            </div>
            <span className="text-[11px] text-[#8a8a8a]">{data.budgets.length} budget(s)</span>
          </div>
          <div className="divide-y divide-white/[0.06]">
            {data.budgets.map((b) => (
              <div key={b.id} className="p-4 space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-white">{b.label}</p>
                    <p className="text-[11px] text-[#8a8a8a]">
                      Plafond coupon : {formatFcfa(b.maxCouponAmountFcfa)} · Max {b.maxDiscountPercent} % ·{' '}
                      {b.allowStacking ? 'Cumul autorisé' : 'Non cumulable Ventes Flash'}
                    </p>
                  </div>
                  <span className="font-mono text-xs font-semibold text-white tabular-nums">
                    Reste {formatFcfa(b.remainingBudgetFcfa)}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-[11px] font-mono tabular-nums text-[#a3a3a3]">
                  <span>Prévu : {formatFcfa(b.totalBudgetFcfa)}</span>
                  <span>Réservé : {formatFcfa(b.reservedBudgetFcfa)}</span>
                  <span>Consommé : {formatFcfa(b.consumedBudgetFcfa)}</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <form
          onSubmit={handleSaveBudget}
          className="lg:col-span-5 rounded-lg border border-white/10 bg-[#0d0d0d] p-5 space-y-3.5 self-start"
        >
          <div className="border-b border-white/10 pb-2.5">
            <h3 className="text-sm font-semibold text-white">Nouveau budget promotionnel</h3>
            <p className="text-[11px] text-[#8a8a8a]">
              Protection atomique : aucun coupon ne peut dépasser le budget défini.
            </p>
          </div>
          <div className="space-y-1">
            <label className="text-[11px] text-[#b5b5b5]">Libellé du budget *</label>
            <input
              required
              value={budLabel}
              onChange={(e) => setBudLabel(e.target.value)}
              placeholder="Ex : Budget Fidélité — Concert Abidjan"
              className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white"
            />
          </div>
          <div className="space-y-1">
            <label className="text-[11px] text-[#b5b5b5]">Événement lié (optionnel)</label>
            <select
              value={budEventId}
              onChange={(e) => setBudEventId(e.target.value)}
              className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white"
            >
              <option value="">Budget global (tous événements)</option>
              {events.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.title}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[11px] text-[#b5b5b5]">Budget total (FCFA)</label>
              <input
                type="number"
                min={0}
                value={budTotal}
                onChange={(e) => setBudTotal(e.target.value)}
                className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] text-[#b5b5b5]">Plafond / coupon (FCFA)</label>
              <input
                type="number"
                min={0}
                value={budMaxCoupon}
                onChange={(e) => setBudMaxCoupon(e.target.value)}
                className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white tabular-nums"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[11px] text-[#b5b5b5]">Réduction max (%)</label>
              <input
                type="number"
                min={1}
                max={100}
                value={budMaxPct}
                onChange={(e) => setBudMaxPct(e.target.value)}
                className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] text-[#b5b5b5]">Nb max coupons</label>
              <input
                type="number"
                min={1}
                value={budMaxCoupons}
                onChange={(e) => setBudMaxCoupons(e.target.value)}
                className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white tabular-nums"
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-[#b5b5b5] cursor-pointer">
            <input
              type="checkbox"
              checked={budAllowStacking}
              onChange={(e) => setBudAllowStacking(e.target.checked)}
            />
            <span>Autoriser le cumul avec les Ventes Flash (déconseillé)</span>
          </label>
          <button
            type="submit"
            disabled={busyKey === 'save_budget'}
            className="w-full rounded-md bg-white py-2 text-xs font-semibold text-black hover:bg-neutral-200 disabled:opacity-50 cursor-pointer"
          >
            Enregistrer le budget
          </button>
        </form>
      </div>

      {/* Coupons Ledger */}
      <div className="rounded-lg border border-white/10 bg-[#0d0d0d] overflow-hidden">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Tag className="w-4 h-4 text-white/70" />
            <h3 className="text-sm font-semibold text-white">Coupons émis et utilisations billetterie</h3>
          </div>
          <span className="text-[11px] text-[#8a8a8a] tabular-nums">{data.coupons.length} coupon(s)</span>
        </div>
        {data.coupons.length === 0 ? (
          <p className="p-6 text-xs text-[#8a8a8a]">Aucun coupon n’a encore été approuvé et émis.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/10 bg-[#111] text-[10px] uppercase tracking-wider text-[#8a8a8a]">
                <tr>
                  <th className="px-4 py-2.5">Code</th>
                  <th className="px-4 py-2.5">Membre</th>
                  <th className="px-4 py-2.5">Offre</th>
                  <th className="px-4 py-2.5 text-right">Faciale / Consommé</th>
                  <th className="px-4 py-2.5 text-right">Statut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {data.coupons.slice(0, 50).map((c) => (
                  <tr key={c.id} className="hover:bg-white/[0.02]">
                    <td className="px-4 py-2.5 font-mono text-white">{c.code}</td>
                    <td className="px-4 py-2.5 text-[#d4d4d4]">{c.memberEmail}</td>
                    <td className="px-4 py-2.5 text-[#a3a3a3]">
                      {c.title} ({c.discountType === 'percentage' ? `-${c.discountValue}%` : `-${formatFcfa(c.discountValue)}`})
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#d4d4d4]">
                      {formatFcfa(c.faceValueFcfa)} / <span className="text-white">{formatFcfa(c.consumedDiscountFcfa)}</span>
                    </td>
                    <td className="px-4 py-2.5 text-right uppercase font-mono text-[10px] text-[#b5b5b5]">
                      {c.status}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileSearch,
  Loader2,
  Play,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { apiFetchJson } from '../../../lib/apiClient';

interface ReconciliationItemRow {
  id: string;
  runId: string;
  accountId: string;
  accountEmail: string;
  transactionId: string | null;
  transactionDate: string;
  transactionSource: string;
  transactionType: string;
  transactionPoints: number;
  classification:
    | 'validated'
    | 'invalid'
    | 'duplicate'
    | 'cancelled'
    | 'refunded'
    | 'unverifiable'
    | 'pending_review';
  proposedAction: string;
  pointsDelta: number;
  reason: string;
  evidence: Record<string, unknown>;
  decisionStatus: 'pending' | 'approved' | 'rejected' | 'needs_verification' | 'applied';
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  appliedLedgerTxId: string | null;
  appliedAt: string | null;
}

interface AccountReconciliationReportRow {
  accountId: string;
  email: string;
  displayName: string;
  role: string;
  accountCreatedAt: string | null;
  dataSources: string[];
  transactionCount: number;
  ordersCount: number;
  confirmedOrdersCount: number;
  attendedEventsCount: number;
  referralsCount: number;
  validatedReferralsCount: number;
  totalHistoricalEarned: number;
  totalHistoricalSpent: number;
  totalHistoricalCancelled: number;
  legitimateEarned: number;
  unjustifiedPoints: number;
  unverifiablePoints: number;
  validatedRedemptionsCount: number;
  validatedRedemptionsPoints: number;
  cancelledRedemptionsCount: number;
  cancelledRedemptionsPoints: number;
  pointsToRegularize: number;
  currentRecordedBalance: number;
  verifiedTheoreticalBalance: number;
  proposedFinalBalance: number;
  hasAnomalies: boolean;
  anomaliesCount: number;
  unverifiableCount: number;
  items: ReconciliationItemRow[];
  chronologicalTimeline: Array<{
    at: string;
    kind: string;
    label: string;
    points?: number;
    status: string;
    refId: string;
  }>;
}

interface ReconciliationRunRow {
  id: string;
  runCode: string;
  status: string;
  mode: 'read_only' | 'regularized';
  initiatedBy: string;
  accountsAudited: number;
  anomaliesFound: number;
  unverifiableFound: number;
  totalCurrentBalance: number;
  totalTheoreticalBalance: number;
  totalProposedBalance: number;
  totalDeltaPoints: number;
  reports: AccountReconciliationReportRow[];
  preApplySnapshots: Array<{ capturedAt: string; capturedBy: string }>;
  appliedLogs: Array<{
    appliedAt: string;
    appliedBy: string;
    itemsApplied: number;
    itemsSkippedIdempotent: number;
    postBalances: Array<{
      email: string;
      balanceBefore: number;
      balanceAfter: number;
      deltaApplied: number;
    }>;
  }>;
  createdAt: string;
}

interface AdminReconciliationSuiteProps {
  onRefreshParent?: () => void;
  showToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

const CLASSIFICATION_LABEL: Record<string, string> = {
  validated: 'Validée',
  invalid: 'Invalide',
  duplicate: 'Doublon',
  cancelled: 'Annulée',
  refunded: 'Remboursée',
  unverifiable: 'Non vérifiable (revue humaine)',
  pending_review: 'En attente de revue',
};

const DECISION_LABEL: Record<string, string> = {
  pending: 'En attente',
  approved: 'Approuvée',
  rejected: 'Refusée',
  needs_verification: 'Vérification demandée',
  applied: 'Appliquée',
};

export const AdminReconciliationSuite: React.FC<AdminReconciliationSuiteProps> = ({
  onRefreshParent,
  showToast,
}) => {
  const [loading, setLoading] = useState(true);
  const [auditing, setAuditing] = useState(false);
  const [applying, setApplying] = useState(false);
  const [runs, setRuns] = useState<ReconciliationRunRow[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [selectedAccountEmail, setSelectedAccountEmail] = useState<string | null>(null);
  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});
  const [busyItemId, setBusyItemId] = useState<string | null>(null);

  const showToastRef = React.useRef(showToast);
  showToastRef.current = showToast;

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetchJson<{ success?: boolean; runs?: ReconciliationRunRow[]; latestRun?: ReconciliationRunRow | null }>(
        '/api/admin/reconciliation/overview'
      );
      if (res?.success && Array.isArray(res.runs)) {
        setRuns(res.runs);
        if (res.latestRun) {
          setSelectedRunId((prev) => prev || res.latestRun!.id);
        }
      }
    } catch (err: any) {
      showToastRef.current(err?.message || 'Erreur lors du chargement de la réconciliation.', 'error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const activeRun = runs.find((r) => r.id === selectedRunId) || runs[0] || null;

  const handleRunReadOnlyAudit = async () => {
    setAuditing(true);
    try {
      const res = await apiFetchJson<{ success?: boolean; run?: ReconciliationRunRow; error?: string }>(
        '/api/admin/reconciliation/audit',
        { method: 'POST', body: JSON.stringify({}) }
      );
      if (!res?.success || !res.run) {
        showToast(res?.error || 'Impossible de lancer l’audit en lecture seule.', 'error');
        return;
      }
      setSelectedRunId(res.run.id);
      setSelectedAccountEmail(res.run.reports[0]?.email || null);
      showToast(
        `Audit lecture seule ${res.run.runCode} terminé (${res.run.accountsAudited} compte(s) analysé(s), aucune donnée modifiée).`,
        'success'
      );
      await loadOverview();
    } catch (err: any) {
      showToast(err?.message || 'Erreur lors de l’audit.', 'error');
    } finally {
      setAuditing(false);
    }
  };

  const handleDecideItem = async (
    runId: string,
    itemId: string,
    decision: 'approved' | 'rejected' | 'needs_verification'
  ) => {
    const note = (decisionNotes[itemId] || '').trim();
    if (!note) {
      showToast('Veuillez saisir un motif administratif avant de valider, refuser ou demander vérification.', 'error');
      return;
    }
    setBusyItemId(itemId);
    try {
      const res = await apiFetchJson<{ success?: boolean; error?: string }>(
        `/api/admin/reconciliation/${runId}/items/${itemId}/decide`,
        {
          method: 'POST',
          body: JSON.stringify({ decision, note }),
        }
      );
      if (!res?.success) {
        showToast(res?.error || 'Décision refusée.', 'error');
        return;
      }
      showToast(`Décision "${DECISION_LABEL[decision]}" enregistrée.`, 'success');
      await loadOverview();
    } catch (err: any) {
      showToast(err?.message || 'Erreur de validation.', 'error');
    } finally {
      setBusyItemId(null);
    }
  };

  const handleApplyApproved = async (runId: string) => {
    setApplying(true);
    try {
      const res = await apiFetchJson<{
        success?: boolean;
        appliedSummary?: { itemsApplied: number; itemsSkippedIdempotent: number };
        error?: string;
      }>(`/api/admin/reconciliation/${runId}/apply`, { method: 'POST' });
      if (!res?.success) {
        showToast(res?.error || 'Impossible d’appliquer les régularisations.', 'error');
        return;
      }
      showToast(
        `Régularisations appliquées avec succès (${res.appliedSummary?.itemsApplied ?? 0} écriture(s) comptable(s), historique intact).`,
        'success'
      );
      await loadOverview();
      onRefreshParent?.();
    } catch (err: any) {
      showToast(err?.message || 'Erreur lors de l’application.', 'error');
    } finally {
      setApplying(false);
    }
  };

  const formatDate = (iso?: string | null) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('fr-FR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const approvedReadyCount = activeRun
    ? activeRun.reports.reduce(
        (sum, rep) => sum + rep.items.filter((i) => i.decisionStatus === 'approved' && i.pointsDelta !== 0).length,
        0
      )
    : 0;

  const activeAccount =
    activeRun?.reports.find((r) => r.email === selectedAccountEmail) || activeRun?.reports[0] || null;

  return (
    <div className="space-y-6">
      {/* En-tête de gouvernance */}
      <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-[11px] uppercase tracking-[0.16em] text-[#8a8a8a] font-semibold">
            MODULE B · ACCOUNT RECONCILIATION
          </p>
          <h2 className="text-lg font-bold text-white">
            Audit individuel, reconstitution & régularisation Gift Points
          </h2>
          <p className="text-xs text-[#9a9a9a] max-w-2xl leading-relaxed">
            L’audit fonctionne strictement en lecture seule : aucune balance n’est modifiée avant votre validation
            explicite. Les transactions non vérifiables sont conservées pour revue humaine, jamais supprimées.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => void handleRunReadOnlyAudit()}
            disabled={auditing}
            className="inline-flex items-center gap-2 rounded-md bg-white text-black px-4 py-2.5 text-xs font-bold hover:opacity-90 transition cursor-pointer disabled:opacity-50"
          >
            {auditing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileSearch className="w-3.5 h-3.5" />}
            <span>Lancer un audit lecture seule</span>
          </button>

          {activeRun && approvedReadyCount > 0 && (
            <button
              type="button"
              onClick={() => void handleApplyApproved(activeRun.id)}
              disabled={applying}
              className="inline-flex items-center gap-2 rounded-md border border-emerald-400/40 bg-emerald-500/15 text-emerald-200 px-4 py-2.5 text-xs font-bold hover:bg-emerald-500/25 transition cursor-pointer disabled:opacity-50"
            >
              {applying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
              <span>Appliquer {approvedReadyCount} régularisation(s) approuvée(s)</span>
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="py-16 flex items-center justify-center gap-2 text-xs text-[#8a8a8a]">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Chargement des rapports de réconciliation…</span>
        </div>
      ) : !activeRun ? (
        <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-8 text-center space-y-3">
          <ClipboardCheck className="w-6 h-6 mx-auto text-[#8a8a8a]" />
          <p className="text-sm font-semibold text-white">Aucun rapport d’audit généré pour le moment</p>
          <p className="text-xs text-[#8a8a8a] max-w-md mx-auto">
            Lancez un audit en lecture seule pour inspecter les comptes membres réels, vérifier leurs transactions
            chronologiquement et comparer les soldes enregistrés aux soldes théoriques vérifiés.
          </p>
        </div>
      ) : (
        <>
          {/* Sélecteur d'audit + KPIs globaux */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-4">
              <p className="text-[11px] uppercase tracking-wider text-[#8a8a8a]">Rapport actif</p>
              <p className="text-sm font-bold text-white mt-1 tabular-nums">{activeRun.runCode}</p>
              <p className="text-[11px] text-[#7a7a7a] mt-0.5">{formatDate(activeRun.createdAt)}</p>
            </div>
            <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-4">
              <p className="text-[11px] uppercase tracking-wider text-[#8a8a8a]">Comptes audités</p>
              <p className="text-2xl font-bold text-white mt-1 tabular-nums">{activeRun.accountsAudited}</p>
              <p className="text-[11px] text-[#7a7a7a] mt-0.5">Mode : {activeRun.mode === 'read_only' ? 'Lecture seule' : 'Régularisé'}</p>
            </div>
            <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-4">
              <p className="text-[11px] uppercase tracking-wider text-[#8a8a8a]">Anomalies détectées</p>
              <p className="text-2xl font-bold text-amber-300 mt-1 tabular-nums">{activeRun.anomaliesFound}</p>
              <p className="text-[11px] text-[#7a7a7a] mt-0.5">{activeRun.unverifiableFound} non vérifiable(s)</p>
            </div>
            <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-4">
              <p className="text-[11px] uppercase tracking-wider text-[#8a8a8a]">Solde enregistré total</p>
              <p className="text-2xl font-bold text-white mt-1 tabular-nums">
                {activeRun.totalCurrentBalance.toLocaleString('fr-FR')} <span className="text-xs font-normal text-[#8a8a8a]">GP</span>
              </p>
            </div>
            <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-4">
              <p className="text-[11px] uppercase tracking-wider text-[#8a8a8a]">Solde final proposé</p>
              <p className="text-2xl font-bold text-emerald-300 mt-1 tabular-nums">
                {activeRun.totalProposedBalance.toLocaleString('fr-FR')} <span className="text-xs font-normal text-[#8a8a8a]">GP</span>
              </p>
            </div>
          </div>

          {/* Rapports comparatifs côte à côte par compte */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {activeRun.reports.map((rep) => {
              const isSelected = activeAccount?.email === rep.email;
              return (
                <div
                  key={rep.email}
                  onClick={() => setSelectedAccountEmail(rep.email)}
                  className={`rounded-lg border p-5 space-y-4 cursor-pointer transition ${
                    isSelected
                      ? 'border-white/40 bg-[#121212]'
                      : 'border-white/10 bg-[#0d0d0d] hover:border-white/25'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-3">
                    <div className="min-w-0">
                      <p className="text-xs font-mono text-[#8a8a8a] truncate">ID : {rep.accountId}</p>
                      <h3 className="text-sm font-bold text-white truncate mt-0.5">{rep.email}</h3>
                      <p className="text-[11px] text-[#8a8a8a] mt-0.5">
                        {rep.displayName} · {rep.role} · Créé le {formatDate(rep.accountCreatedAt)} · Sources :{' '}
                        {rep.dataSources.join(' + ')}
                      </p>
                    </div>
                    <span
                      className={`text-[11px] font-semibold shrink-0 ${
                        rep.hasAnomalies ? 'text-amber-300' : 'text-emerald-400'
                      }`}
                    >
                      {rep.hasAnomalies ? `${rep.anomaliesCount} anomalie(s)` : 'Cohérent'}
                    </span>
                  </div>

                  {/* Tableau de synthèse complet (Section 18) */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                    <div>
                      <p className="text-[11px] text-[#8a8a8a]">Solde actuel</p>
                      <p className="font-bold text-white tabular-nums mt-0.5">
                        {rep.currentRecordedBalance.toLocaleString('fr-FR')} GP
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#8a8a8a]">Théorique vérifié</p>
                      <p className="font-bold text-white tabular-nums mt-0.5">
                        {rep.verifiedTheoreticalBalance.toLocaleString('fr-FR')} GP
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#8a8a8a]">Solde final proposé</p>
                      <p className="font-bold text-emerald-300 tabular-nums mt-0.5">
                        {rep.proposedFinalBalance.toLocaleString('fr-FR')} GP
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#8a8a8a]">Gagné historique / légitime</p>
                      <p className="text-white tabular-nums mt-0.5">
                        {rep.totalHistoricalEarned} / {rep.legitimateEarned} GP
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#8a8a8a]">Dépensé / Annulé</p>
                      <p className="text-white tabular-nums mt-0.5">
                        {rep.totalHistoricalSpent} / {rep.totalHistoricalCancelled} GP
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#8a8a8a]">Injustifiés / Non vérif.</p>
                      <p className="text-amber-300 tabular-nums mt-0.5">
                        {rep.unjustifiedPoints} / {rep.unverifiablePoints} GP
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-2 border-t border-white/10 text-[11px] text-[#8a8a8a] tabular-nums">
                    <span>{rep.transactionCount} tx</span>
                    <span>·</span>
                    <span>{rep.confirmedOrdersCount}/{rep.ordersCount} commandes payées</span>
                    <span>·</span>
                    <span>{rep.attendedEventsCount} présences scannées</span>
                    <span>·</span>
                    <span>{rep.validatedReferralsCount} parrainage(s) validé(s)</span>
                    <span>·</span>
                    <span>À régulariser : {rep.pointsToRegularize >= 0 ? `+${rep.pointsToRegularize}` : rep.pointsToRegularize} GP</span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Détail chronologique et décisions du compte sélectionné */}
          {activeAccount && (
            <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-5 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/10 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-white">
                    Audit détaillé des transactions — {activeAccount.email}
                  </h3>
                  <p className="text-xs text-[#8a8a8a]">
                    ID compte : {activeAccount.accountId} · {activeAccount.items.length} opération(s) auditées
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void loadOverview()}
                  className="self-start sm:self-auto inline-flex items-center gap-1.5 text-xs text-[#9a9a9a] hover:text-white cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Actualiser</span>
                </button>
              </div>

              {activeAccount.items.length === 0 ? (
                <p className="text-xs text-[#8a8a8a] py-4">
                  Aucune transaction Gift Points enregistrée pour ce compte.
                </p>
              ) : (
                <div className="divide-y divide-white/10">
                  {activeAccount.items.map((item) => {
                    const needsDecision =
                      item.decisionStatus !== 'applied' &&
                      (item.pointsDelta !== 0 || item.classification !== 'validated');
                    const isBusy = busyItemId === item.id;
                    return (
                      <div key={item.id} className="py-4 space-y-3">
                        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="font-mono text-[#8a8a8a]">{formatDate(item.transactionDate)}</span>
                              <span className="text-white/30">·</span>
                              <span className="font-semibold text-white">{item.transactionSource}</span>
                              <span className="text-white/30">·</span>
                              <span
                                className={`font-semibold ${
                                  item.classification === 'validated'
                                    ? 'text-emerald-400'
                                    : item.classification === 'unverifiable'
                                      ? 'text-sky-300'
                                      : 'text-amber-300'
                                }`}
                              >
                                {CLASSIFICATION_LABEL[item.classification] || item.classification}
                              </span>
                              <span className="text-white/30">·</span>
                              <span className="text-[#9a9a9a]">
                                Décision : {DECISION_LABEL[item.decisionStatus] || item.decisionStatus}
                              </span>
                            </div>
                            <p className="text-xs text-[#b5b5b5] leading-relaxed">{item.reason}</p>
                            {item.decisionNote && (
                              <p className="text-[11px] text-emerald-300/90">
                                Note admin ({item.decidedBy}) : {item.decisionNote}
                              </p>
                            )}
                          </div>

                          <div className="text-left lg:text-right shrink-0 space-y-0.5 tabular-nums">
                            <p className="text-sm font-bold text-white">
                              {item.transactionPoints > 0 ? `+${item.transactionPoints}` : item.transactionPoints} GP
                            </p>
                            {item.pointsDelta !== 0 && (
                              <p className="text-xs font-semibold text-amber-300">
                                Correction proposée : {item.pointsDelta > 0 ? `+${item.pointsDelta}` : item.pointsDelta} GP
                              </p>
                            )}
                          </div>
                        </div>

                        {needsDecision && (
                          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
                            <input
                              type="text"
                              value={decisionNotes[item.id] || ''}
                              onChange={(e) =>
                                setDecisionNotes((prev) => ({ ...prev, [item.id]: e.target.value }))
                              }
                              placeholder="Motif administratif obligatoire (ex: commande confirmée, doublon avéré…)"
                              className="flex-1 rounded-md border border-white/15 bg-black px-3 py-2 text-xs text-white placeholder:text-[#666] focus:border-white/40 focus:outline-none"
                            />
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleDecideItem(activeRun.id, item.id, 'approved')}
                                className="inline-flex items-center gap-1 rounded-md bg-white text-black px-3 py-2 text-xs font-bold hover:opacity-90 cursor-pointer disabled:opacity-50"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Approuver</span>
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleDecideItem(activeRun.id, item.id, 'rejected')}
                                className="inline-flex items-center gap-1 rounded-md border border-white/15 px-3 py-2 text-xs font-semibold text-[#c5c5c5] hover:border-white/40 hover:text-white cursor-pointer disabled:opacity-50"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                <span>Refuser</span>
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleDecideItem(activeRun.id, item.id, 'needs_verification')}
                                className="inline-flex items-center gap-1 rounded-md border border-amber-400/30 px-3 py-2 text-xs font-semibold text-amber-300 hover:border-amber-300 cursor-pointer disabled:opacity-50"
                              >
                                <AlertTriangle className="w-3.5 h-3.5" />
                                <span>Vérifier</span>
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Journal des régularisations appliquées */}
          {activeRun.appliedLogs.length > 0 && (
            <div className="rounded-lg border border-emerald-500/25 bg-[#0d0d0d] p-5 space-y-3">
              <div className="flex items-center gap-2 text-emerald-300 text-xs font-bold uppercase tracking-wider">
                <ShieldCheck className="w-4 h-4" />
                <span>Rapport final des régularisations appliquées</span>
              </div>
              {activeRun.appliedLogs.map((log, idx) => (
                <div key={idx} className="border-t border-white/10 pt-3 space-y-2 text-xs">
                  <p className="text-white font-semibold">
                    Appliqué par {log.appliedBy} le {formatDate(log.appliedAt)} · {log.itemsApplied} écriture(s) créée(s)
                    {log.itemsSkippedIdempotent > 0 ? ` · ${log.itemsSkippedIdempotent} déjà appliquée(s)` : ''}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {log.postBalances.map((pb) => (
                      <div key={pb.email} className="rounded border border-white/10 px-3 py-2 tabular-nums">
                        <p className="text-white font-semibold">{pb.email}</p>
                        <p className="text-[#9a9a9a]">
                          Avant : {pb.balanceBefore} GP → Après : <strong className="text-emerald-300">{pb.balanceAfter} GP</strong> (Δ{' '}
                          {pb.deltaApplied >= 0 ? `+${pb.deltaApplied}` : pb.deltaApplied})
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
};

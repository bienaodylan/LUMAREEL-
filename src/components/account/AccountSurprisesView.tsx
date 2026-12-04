import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  Gift,
  Loader2,
  Sparkles,
  Ticket,
  Tv,
  Package,
  RefreshCw,
} from 'lucide-react';
import { apiFetchJson } from '../../lib/apiClient';
import { AccountSubPageHeader } from './AccountSubPageHeader';

export interface MemberSurpriseItem {
  id: string;
  entitlementCode: string | null;
  status:
    | 'detected'
    | 'eligible'
    | 'pending_approval'
    | 'approved'
    | 'rejected'
    | 'assigned'
    | 'revealed'
    | 'reserved'
    | 'partially_used'
    | 'redeemed'
    | 'expired'
    | 'cancelled';
  isMystery: boolean;
  mysteryRevealed: boolean;
  mysteryTeaserTitle: string;
  surpriseTitle: string;
  surpriseDescription: string;
  category: 'digital' | 'event' | 'physical' | 'community' | 'mystery';
  rewardKind: string | null;
  conditionsText: string | null;
  usageInstructions: string | null;
  maxUses: number;
  remainingUses: number;
  linkedOrderId: string | null;
  linkedOrderReference: string | null;
  linkedTicketIds: string[];
  physicalStatus: string | null;
  assignedAt: string;
  revealedAt: string | null;
  redeemedAt: string | null;
  expiresAt: string | null;
}

interface MemberSurprisesApiResponse {
  success?: boolean;
  surprises?: MemberSurpriseItem[];
  summary?: {
    total: number;
    unrevealed: number;
    available: number;
    redeemed: number;
    expired: number;
  };
  error?: string;
}

interface AccountSurprisesViewProps {
  isEn: boolean;
  onBack?: () => void;
  onOpenTickets?: () => void;
  onOpenBackstage?: () => void;
  embedded?: boolean;
}

const STATUS_LABELS_FR: Record<string, string> = {
  assigned: 'À découvrir',
  revealed: 'Disponible',
  reserved: 'Réservée',
  partially_used: 'Partiellement utilisée',
  redeemed: 'Utilisée',
  expired: 'Expirée',
  cancelled: 'Annulée',
};

const PHYSICAL_STATUS_FR: Record<string, string> = {
  available: 'Disponible',
  reserved: 'Réservé en inventaire',
  preparing: 'En préparation',
  ready: 'Prêt au retrait',
  delivered: 'Remis en main propre',
  cancelled: 'Annulé',
};

export const AccountSurprisesView: React.FC<AccountSurprisesViewProps> = ({
  isEn,
  onBack,
  onOpenTickets,
  onOpenBackstage,
  embedded = false,
}) => {
  const [loading, setLoading] = useState(true);
  const [surprises, setSurprises] = useState<MemberSurpriseItem[]>([]);
  const [filter, setFilter] = useState<'available' | 'unrevealed' | 'history'>('available');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [justRevealedId, setJustRevealedId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const loadSurprises = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetchJson<MemberSurprisesApiResponse>('/api/member/surprises');
      if (res?.success && Array.isArray(res.surprises)) {
        setSurprises(res.surprises);
      }
    } catch {
      // keep previous list gracefully
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSurprises();
  }, [loadSurprises]);

  const unrevealedList = useMemo(
    () => surprises.filter((s) => s.isMystery && !s.mysteryRevealed && s.status === 'assigned'),
    [surprises]
  );

  const availableList = useMemo(
    () =>
      surprises.filter((s) =>
        ['assigned', 'revealed', 'reserved', 'partially_used'].includes(s.status)
      ),
    [surprises]
  );

  const historyList = useMemo(
    () => surprises.filter((s) => ['redeemed', 'expired', 'cancelled'].includes(s.status)),
    [surprises]
  );

  const visibleList =
    filter === 'unrevealed'
      ? unrevealedList
      : filter === 'history'
        ? historyList
        : availableList;

  const formatDate = (iso?: string | null) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleDateString(isEn ? 'en-US' : 'fr-FR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  };

  const handleReveal = async (id: string) => {
    setBusyId(id);
    setFeedback(null);
    try {
      const res = await apiFetchJson<{ success?: boolean; surprise?: MemberSurpriseItem; error?: string }>(
        `/api/member/surprises/${id}/reveal`,
        { method: 'POST' }
      );
      if (!res?.success || !res.surprise) {
        setFeedback({ kind: 'err', text: res?.error || 'Impossible de révéler cette surprise.' });
        return;
      }
      setJustRevealedId(id);
      setFeedback({ kind: 'ok', text: isEn ? 'Surprise revealed.' : 'Votre surprise a été révélée.' });
      await loadSurprises();
    } catch (err: any) {
      setFeedback({ kind: 'err', text: err?.message || 'Erreur lors de la révélation.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleRedeem = async (id: string) => {
    setBusyId(id);
    setFeedback(null);
    try {
      const res = await apiFetchJson<{ success?: boolean; error?: string }>(
        `/api/member/surprises/${id}/redeem`,
        { method: 'POST', body: JSON.stringify({ note: 'Activation membre' }) }
      );
      if (!res?.success) {
        setFeedback({ kind: 'err', text: res?.error || 'Impossible d’utiliser cette surprise.' });
        return;
      }
      setFeedback({
        kind: 'ok',
        text: isEn ? 'Surprise activated and recorded.' : 'Surprise activée et enregistrée avec succès.',
      });
      await loadSurprises();
    } catch (err: any) {
      setFeedback({ kind: 'err', text: err?.message || 'Erreur lors de l’utilisation.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleCopyCode = (id: string, code: string) => {
    void navigator.clipboard?.writeText(code);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="space-y-6">
      {!embedded && onBack && (
        <AccountSubPageHeader
          title={isEn ? 'My Surprises' : 'Mes surprises'}
          backLabel={isEn ? 'My Account' : 'Mon compte'}
          onBack={onBack}
        />
      )}

      {/* En-tête éditorial sobre noir/blanc/gris */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-black/10 dark:border-white/10 pb-5">
        <div className="space-y-1.5">
          <p className="text-[11px] uppercase tracking-[0.18em] text-black/45 dark:text-white/45 font-agrandir-semibold">
            LUMARÉEL SURPRISES
          </p>
          <h2 className="font-agrandir-extrabold text-xl sm:text-2xl tracking-tight">
            {isEn ? 'Spontaneous member privileges' : 'Attentions offertes par LUMARÉEL'}
          </h2>
          <p className="text-xs text-black/55 dark:text-white/55 max-w-xl leading-relaxed">
            {isEn
              ? 'Spontaneous privileges offered by LUMARÉEL without spending your Gift Points. Every revealed surprise corresponds to a real entitlement.'
              : 'Avantages offerts spontanément par LUMARÉEL, sans dépenser vos Gift Points. Chaque surprise révélée correspond à un avantage réel et vérifié.'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadSurprises()}
          disabled={loading}
          className="self-start sm:self-auto inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-black/15 dark:border-white/15 text-xs font-agrandir-semibold hover:border-black dark:hover:border-white transition-colors cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{isEn ? 'Refresh' : 'Actualiser'}</span>
        </button>
      </div>

      {/* Compteurs sobres tabulaires */}
      <div className="grid grid-cols-3 gap-3 border-b border-black/10 dark:border-white/10 pb-5">
        <div>
          <p className="text-[11px] uppercase tracking-[0.14em] text-black/45 dark:text-white/45">
            {isEn ? 'To discover' : 'À découvrir'}
          </p>
          <p className="font-agrandir-extrabold text-2xl tabular-nums mt-0.5">{unrevealedList.length}</p>
        </div>
        <div>
          <p className="text-[11px] uppercase tracking-[0.14em] text-black/45 dark:text-white/45">
            {isEn ? 'Available' : 'Disponibles'}
          </p>
          <p className="font-agrandir-extrabold text-2xl tabular-nums mt-0.5">{availableList.length}</p>
        </div>
        <div>
          <p className="text-[11px] uppercase tracking-[0.14em] text-black/45 dark:text-white/45">
            {isEn ? 'History' : 'Historique'}
          </p>
          <p className="font-agrandir-extrabold text-2xl tabular-nums mt-0.5">{historyList.length}</p>
        </div>
      </div>

      {/* Filtres */}
      <div className="flex flex-wrap items-center gap-2">
        {[
          { id: 'available' as const, label: isEn ? `Available (${availableList.length})` : `Disponibles (${availableList.length})` },
          { id: 'unrevealed' as const, label: isEn ? `Mystery (${unrevealedList.length})` : `À découvrir (${unrevealedList.length})` },
          { id: 'history' as const, label: isEn ? `History (${historyList.length})` : `Historique (${historyList.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setFilter(t.id)}
            className={`px-3.5 py-2 rounded-md text-xs font-agrandir-semibold transition-colors cursor-pointer ${
              filter === t.id
                ? 'bg-[#111111] text-white dark:bg-white dark:text-black'
                : 'border border-black/10 dark:border-white/10 text-black/60 dark:text-white/60 hover:text-black dark:hover:text-white'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {feedback && (
        <div
          className={`rounded-md border px-4 py-3 text-xs font-agrandir-semibold ${
            feedback.kind === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              : 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {loading && surprises.length === 0 ? (
        <div className="py-12 flex items-center justify-center gap-2 text-xs text-black/50 dark:text-white/50">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>{isEn ? 'Loading your surprises…' : 'Chargement de vos surprises…'}</span>
        </div>
      ) : visibleList.length === 0 ? (
        <div className="py-10 border-t border-b border-black/10 dark:border-white/10 space-y-2">
          <div className="flex items-center gap-2.5">
            <Gift className="w-4 h-4 text-black/50 dark:text-white/50" strokeWidth={1.6} />
            <p className="text-sm font-agrandir-semibold">
              {filter === 'unrevealed'
                ? isEn
                  ? 'No mystery surprise waiting right now'
                  : 'Aucune surprise mystère en attente pour le moment'
                : filter === 'history'
                  ? isEn
                    ? 'No past surprises yet'
                    : 'Aucun historique de surprise pour le moment'
                  : isEn
                    ? 'No active surprise yet'
                    : 'Aucune surprise active pour le moment'}
            </p>
          </div>
          <p className="text-xs text-black/50 dark:text-white/50 leading-relaxed">
            {isEn
              ? 'Stay active across LUMARÉEL concerts and community moments — spontaneous surprises appear here automatically.'
              : 'Participez aux événements et à la vie du club LUMARÉEL : vos surprises spontanées apparaîtront ici dès qu’elles vous seront attribuées.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {visibleList.map((item) => {
            const isLockedMystery = item.isMystery && !item.mysteryRevealed && item.status === 'assigned';
            const isUsable =
              !isLockedMystery &&
              ['revealed', 'reserved', 'partially_used'].includes(item.status) &&
              item.remainingUses > 0;
            const isBusy = busyId === item.id;
            const isJustRevealed = justRevealedId === item.id;

            if (isLockedMystery) {
              return (
                <article
                  key={item.id}
                  className="rounded-lg border border-black/15 dark:border-white/15 bg-[#0A0A0A] text-white p-6 sm:p-8 space-y-5 transition-transform duration-300"
                >
                  <div className="flex items-center justify-between gap-3 text-[11px] uppercase tracking-[0.2em] text-white/50">
                    <span>SURPRISE MYSTÈRE</span>
                    <span className="tabular-nums">
                      {item.expiresAt ? `Valable jusqu’au ${formatDate(item.expiresAt)}` : 'Offert par LUMARÉEL'}
                    </span>
                  </div>

                  <div className="space-y-2 py-2">
                    <div className="w-10 h-10 rounded-full border border-white/20 flex items-center justify-center mb-3">
                      <Sparkles className="w-4 h-4 text-white" strokeWidth={1.6} />
                    </div>
                    <h3 className="font-agrandir-extrabold text-2xl sm:text-3xl tracking-tight">
                      {item.mysteryTeaserTitle || 'Quelque chose vous attend.'}
                    </h3>
                    <p className="text-xs sm:text-sm text-white/65 max-w-lg leading-relaxed">
                      {isEn
                        ? 'LUMARÉEL has assigned a verified privilege to your account. Reveal it now to view your entitlement and instructions.'
                        : 'LUMARÉEL a réservé une attention vérifiée pour votre compte. Révélez-la pour découvrir votre avantage et ses modalités.'}
                    </p>
                  </div>

                  <div className="pt-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleReveal(item.id)}
                      className="min-h-[44px] px-5 py-2.5 rounded-md bg-white text-black font-agrandir-extrabold text-xs uppercase tracking-[0.12em] inline-flex items-center gap-2 hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50"
                    >
                      {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Gift className="w-3.5 h-3.5" />}
                      <span>{isEn ? 'Reveal my surprise' : 'Découvrir ma surprise'}</span>
                    </button>
                  </div>
                </article>
              );
            }

            return (
              <article
                key={item.id}
                className={`rounded-lg border p-5 sm:p-6 space-y-4 transition-colors ${
                  isJustRevealed
                    ? 'border-black dark:border-white bg-black/[0.02] dark:bg-white/[0.04]'
                    : 'border-black/10 dark:border-white/10'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1">
                    <p className="text-[11px] uppercase tracking-[0.16em] text-black/45 dark:text-white/45 font-agrandir-semibold">
                      {item.category.toUpperCase()} · {STATUS_LABELS_FR[item.status] || item.status}
                    </p>
                    <h3 className="font-agrandir-extrabold text-lg tracking-tight">{item.surpriseTitle}</h3>
                    {item.surpriseDescription && (
                      <p className="text-xs text-black/60 dark:text-white/60 leading-relaxed max-w-2xl">
                        {item.surpriseDescription}
                      </p>
                    )}
                  </div>

                  {item.entitlementCode && (
                    <div className="flex items-center gap-2 self-start shrink-0">
                      <code className="px-2.5 py-1.5 rounded border border-black/15 dark:border-white/15 font-mono text-xs tabular-nums">
                        {item.entitlementCode}
                      </code>
                      <button
                        type="button"
                        onClick={() => handleCopyCode(item.id, item.entitlementCode!)}
                        className="p-1.5 rounded border border-black/15 dark:border-white/15 hover:border-black dark:hover:border-white cursor-pointer"
                        title={isEn ? 'Copy code' : 'Copier le code'}
                      >
                        {copiedId === item.id ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  )}
                </div>

                {/* Métadonnées vérifiées */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-black/10 dark:border-white/10 text-xs">
                  <div>
                    <p className="text-[11px] text-black/45 dark:text-white/45">
                      {isEn ? 'Valid until' : 'Date de validité'}
                    </p>
                    <p className="font-agrandir-semibold tabular-nums mt-0.5 inline-flex items-center gap-1">
                      <Clock className="w-3 h-3 opacity-60" />
                      <span>{formatDate(item.expiresAt)}</span>
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-black/45 dark:text-white/45">
                      {isEn ? 'Remaining uses' : 'Utilisations restantes'}
                    </p>
                    <p className="font-agrandir-semibold tabular-nums mt-0.5">
                      {item.remainingUses} / {item.maxUses}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-black/45 dark:text-white/45">
                      {isEn ? 'Received on' : 'Attribuée le'}
                    </p>
                    <p className="font-agrandir-semibold tabular-nums mt-0.5">{formatDate(item.assignedAt)}</p>
                  </div>
                </div>

                {/* Suivi cadeau physique */}
                {item.physicalStatus && (
                  <div className="flex items-center gap-2 text-xs text-black/70 dark:text-white/70 pt-1">
                    <Package className="w-3.5 h-3.5 shrink-0 opacity-70" />
                    <span>
                      Suivi logistique :{' '}
                      <strong className="font-agrandir-semibold">
                        {PHYSICAL_STATUS_FR[item.physicalStatus] || item.physicalStatus}
                      </strong>
                    </span>
                  </div>
                )}

                {/* Billet réel associé */}
                {item.linkedOrderReference && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-black/10 dark:border-white/10 px-3.5 py-2.5 text-xs">
                    <span className="inline-flex items-center gap-2 font-agrandir-semibold">
                      <Ticket className="w-3.5 h-3.5" />
                      <span>Billet officiel émis · Réf. {item.linkedOrderReference}</span>
                    </span>
                    {onOpenTickets && (
                      <button
                        type="button"
                        onClick={onOpenTickets}
                        className="underline font-agrandir-semibold cursor-pointer"
                      >
                        {isEn ? 'Open My Orders' : 'Voir dans Mes commandes'}
                      </button>
                    )}
                  </div>
                )}

                {/* Conditions & mode d'emploi */}
                {(item.usageInstructions || item.conditionsText) && (
                  <div className="space-y-1 text-xs text-black/55 dark:text-white/55 leading-relaxed">
                    {item.usageInstructions && (
                      <p>
                        <strong className="text-black/80 dark:text-white/80">Comment l’utiliser :</strong>{' '}
                        {item.usageInstructions}
                      </p>
                    )}
                    {item.conditionsText && (
                      <p>
                        <strong className="text-black/80 dark:text-white/80">Conditions :</strong>{' '}
                        {item.conditionsText}
                      </p>
                    )}
                  </div>
                )}

                {/* Actions réelles */}
                <div className="flex flex-wrap items-center gap-2.5 pt-2">
                  {item.rewardKind === 'backstage_access' && onOpenBackstage && item.status !== 'expired' && (
                    <button
                      type="button"
                      onClick={onOpenBackstage}
                      className="min-h-[38px] px-4 py-2 rounded-md bg-[#111111] text-white dark:bg-white dark:text-black text-xs font-agrandir-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Tv className="w-3.5 h-3.5" />
                      <span>{isEn ? 'Open Backstage' : 'Accéder au Backstage'}</span>
                    </button>
                  )}

                  {isUsable && !item.physicalStatus && !item.linkedOrderReference && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleRedeem(item.id)}
                      className="min-h-[38px] px-4 py-2 rounded-md border border-black/20 dark:border-white/20 text-xs font-agrandir-extrabold hover:bg-[#111111] hover:text-white dark:hover:bg-white dark:hover:text-black transition-colors inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                      <span>{isEn ? 'Use this surprise' : 'Activer / Utiliser maintenant'}</span>
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};

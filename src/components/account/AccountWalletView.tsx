import React, { useCallback, useEffect, useState } from 'react';
import { Check, ChevronRight, Copy, Gift, Loader2, Receipt, Users } from 'lucide-react';
import { Order } from '../../types';
import { apiFetchJson } from '../../lib/apiClient';
import { AccountSubPageHeader } from './AccountSubPageHeader';

interface LoyaltyTransactionItem {
  id: string;
  points: number;
  transactionType: string;
  status: string;
  reason: string;
  createdAt: string;
}

interface LoyaltyRedemptionItem {
  id: string;
  rewardTitle: string;
  pointsSpent: number;
  voucherCode: string;
  status: string;
  createdAt: string;
}

interface LoyaltyReferralItem {
  id: string;
  refereeName: string;
  refereeEmail: string;
  status: string;
  rewardPoints: number;
  createdAt: string;
}

interface LoyaltyApiResponse {
  success?: boolean;
  profile?: { referralCode?: string };
  balance: number;
  earned: number;
  used: number;
  transactions: LoyaltyTransactionItem[];
  referrals: LoyaltyReferralItem[];
  redemptions: LoyaltyRedemptionItem[];
}

interface AccountWalletViewProps {
  isEn: boolean;
  orders: Order[];
  fallbackBalance: number;
  fallbackEarned: number;
  fallbackUsed: number;
  fallbackReferralCode?: string;
  onBack: () => void;
  onOpenRewardsHub: () => void;
  onOpenTickets: () => void;
}

export const AccountWalletView: React.FC<AccountWalletViewProps> = ({
  isEn,
  orders,
  fallbackBalance,
  fallbackEarned,
  fallbackUsed,
  fallbackReferralCode,
  onBack,
  onOpenRewardsHub,
  onOpenTickets,
}) => {
  const [loading, setLoading] = useState(true);
  const [loyalty, setLoyalty] = useState<LoyaltyApiResponse | null>(null);
  const [activeSection, setActiveSection] = useState<'points' | 'orders'>('points');
  const [copiedCode, setCopiedCode] = useState(false);

  const loadLoyalty = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetchJson<LoyaltyApiResponse>('/api/loyalty/me');
      if (data && typeof data.balance === 'number') {
        setLoyalty(data);
      }
    } catch {
      // Fallback gracefully to summary from /api/member/profile
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLoyalty();
  }, [loadLoyalty]);

  const balance = loyalty?.balance ?? fallbackBalance;
  const earned = loyalty?.earned ?? fallbackEarned;
  const used = loyalty?.used ?? fallbackUsed;
  const referralCode = loyalty?.profile?.referralCode || fallbackReferralCode || '';
  const transactions = loyalty?.transactions || [];
  const redemptions = loyalty?.redemptions || [];
  const referrals = loyalty?.referrals || [];

  const handleCopyReferral = () => {
    if (!referralCode) return;
    void navigator.clipboard?.writeText(referralCode);
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 2000);
  };

  const formatDate = (value?: string) => {
    if (!value) return '—';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return value;
    return d.toLocaleDateString(isEn ? 'en-US' : 'fr-FR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  };

  const formatPaymentStatus = (status: Order['paymentStatus']) => {
    switch (status) {
      case 'completed':
        return isEn ? 'Paid' : 'Payée';
      case 'refunded':
        return isEn ? 'Refunded' : 'Remboursée';
      case 'pending':
        return isEn ? 'Pending' : 'En attente';
      case 'failed':
        return isEn ? 'Failed' : 'Échouée';
      default:
        return status;
    }
  };

  return (
    <div className="space-y-8">
      <AccountSubPageHeader
        title={isEn ? 'My Wallet' : 'Mon portefeuille'}
        subtitle={
          isEn
            ? 'Your Gift Points, rewards, referrals and ticketing order history.'
            : 'Retrouvez vos Gift Points, récompenses, parrainages et l’historique de vos paiements de billets.'
        }
        backLabel={isEn ? 'My Account' : 'Mon compte'}
        onBack={onBack}
      />

      {/* Onglets de séparation claire : Gift Points vs Paiements de billets */}
      <div className="flex items-center gap-2 border-b border-black/10 dark:border-white/10 pb-3">
        <button
          type="button"
          onClick={() => setActiveSection('points')}
          className={`px-3.5 py-2 rounded-md text-xs font-agrandir-semibold transition-colors cursor-pointer ${
            activeSection === 'points'
              ? 'bg-[#111111] text-white dark:bg-white dark:text-black'
              : 'text-black/60 dark:text-white/60 hover:text-black dark:hover:text-white'
          }`}
        >
          {isEn ? 'Gift Points & Rewards' : 'Gift Points & Avantages'}
        </button>
        <button
          type="button"
          onClick={() => setActiveSection('orders')}
          className={`px-3.5 py-2 rounded-md text-xs font-agrandir-semibold transition-colors cursor-pointer ${
            activeSection === 'orders'
              ? 'bg-[#111111] text-white dark:bg-white dark:text-black'
              : 'text-black/60 dark:text-white/60 hover:text-black dark:hover:text-white'
          }`}
        >
          {isEn ? `Ticket payments (${orders.length})` : `Paiements billets (${orders.length})`}
        </button>
      </div>

      {activeSection === 'points' ? (
        <div className="space-y-8">
          {/* Solde réel Gift Points */}
          <section className="border border-black/10 dark:border-white/10 rounded-md p-5 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="space-y-1">
                <p className="text-[11px] uppercase tracking-[0.16em] text-black/45 dark:text-white/45 font-agrandir-semibold">
                  {isEn ? 'Available Gift Points' : 'Solde de Gift Points'}
                </p>
                <p className="font-agrandir-extrabold text-3xl tabular-nums">
                  {balance.toLocaleString('fr-FR')} <span className="text-sm font-agrandir-regular opacity-55">GP</span>
                </p>
              </div>

              <button
                type="button"
                onClick={onOpenRewardsHub}
                className="self-start sm:self-auto px-4 py-2 rounded-md bg-[#111111] text-white dark:bg-white dark:text-black text-xs font-agrandir-extrabold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Gift className="w-3.5 h-3.5" />
                <span>{isEn ? 'Redeem rewards' : 'Utiliser mes points'}</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-4 pt-4 border-t border-black/10 dark:border-white/10 text-xs">
              <div>
                <p className="text-black/50 dark:text-white/50">{isEn ? 'Points earned' : 'Points gagnés'}</p>
                <p className="font-agrandir-extrabold text-base tabular-nums mt-0.5">
                  +{earned.toLocaleString('fr-FR')} GP
                </p>
              </div>
              <div>
                <p className="text-black/50 dark:text-white/50">{isEn ? 'Points spent' : 'Points dépensés'}</p>
                <p className="font-agrandir-extrabold text-base tabular-nums mt-0.5">
                  {used.toLocaleString('fr-FR')} GP
                </p>
              </div>
            </div>
          </section>

          {/* Parrainage */}
          {referralCode && (
            <section className="py-4 border-t border-b border-black/10 dark:border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <Users className="w-4 h-4 mt-0.5 text-black/55 dark:text-white/55 shrink-0" strokeWidth={1.6} />
                <div className="space-y-0.5">
                  <p className="text-sm font-agrandir-semibold">
                    {isEn ? 'Personal referral code' : 'Votre code de parrainage'}
                  </p>
                  <p className="text-xs text-black/50 dark:text-white/50">
                    {referrals.length}{' '}
                    {isEn ? 'referral(s) recorded' : 'parrainage(s) enregistré(s)'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 self-start sm:self-auto">
                <code className="px-3 py-1.5 rounded-md border border-black/10 dark:border-white/10 text-xs font-mono">
                  {referralCode}
                </code>
                <button
                  type="button"
                  onClick={handleCopyReferral}
                  className="px-3 py-1.5 rounded-md border border-black/15 dark:border-white/15 text-xs font-agrandir-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedCode ? (isEn ? 'Copied' : 'Copié') : isEn ? 'Copy' : 'Copier'}</span>
                </button>
              </div>
            </section>
          )}

          {/* Récompenses obtenues */}
          <section className="space-y-3">
            <h2 className="text-[11px] uppercase tracking-[0.16em] font-agrandir-semibold text-black/45 dark:text-white/45">
              {isEn ? 'Obtained rewards' : 'Récompenses obtenues'}
            </h2>
            {loading ? (
              <div className="py-6 flex items-center gap-2 text-xs text-black/50 dark:text-white/50">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{isEn ? 'Loading…' : 'Chargement…'}</span>
              </div>
            ) : redemptions.length === 0 ? (
              <p className="text-xs text-black/50 dark:text-white/50 py-4 border-t border-b border-black/10 dark:border-white/10">
                {isEn
                  ? 'You have not redeemed any rewards yet.'
                  : 'Vous n’avez pas encore échangé de récompense.'}
              </p>
            ) : (
              <div className="divide-y divide-black/10 dark:divide-white/10 border-t border-b border-black/10 dark:border-white/10">
                {redemptions.map((red) => (
                  <div key={red.id} className="py-3.5 flex items-center justify-between gap-4">
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-sm font-agrandir-semibold truncate">{red.rewardTitle}</p>
                      <p className="text-xs font-mono text-black/55 dark:text-white/55">
                        {red.voucherCode} · {formatDate(red.createdAt)}
                      </p>
                    </div>
                    <span className="text-xs font-agrandir-semibold tabular-nums text-black/65 dark:text-white/65 shrink-0">
                      -{red.pointsSpent} GP
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Historique des Gift Points */}
          <section className="space-y-3">
            <h2 className="text-[11px] uppercase tracking-[0.16em] font-agrandir-semibold text-black/45 dark:text-white/45">
              {isEn ? 'Points history' : 'Historique des points'}
            </h2>
            {loading ? (
              <div className="py-6 flex items-center gap-2 text-xs text-black/50 dark:text-white/50">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{isEn ? 'Loading history…' : 'Chargement de l’historique…'}</span>
              </div>
            ) : transactions.length === 0 ? (
              <p className="text-xs text-black/50 dark:text-white/50 py-4 border-t border-b border-black/10 dark:border-white/10">
                {isEn
                  ? 'No Gift Points transactions recorded yet.'
                  : 'Aucune opération de Gift Points enregistrée pour le moment.'}
              </p>
            ) : (
              <div className="divide-y divide-black/10 dark:divide-white/10 border-t border-b border-black/10 dark:border-white/10">
                {transactions.slice(0, 20).map((tx) => (
                  <div key={tx.id} className="py-3.5 flex items-center justify-between gap-4">
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-sm font-agrandir-semibold truncate">{tx.reason}</p>
                      <p className="text-xs tabular-nums text-black/50 dark:text-white/50">
                        {formatDate(tx.createdAt)}
                      </p>
                    </div>
                    <span
                      className={`text-xs font-agrandir-extrabold tabular-nums shrink-0 ${
                        tx.points >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-black/70 dark:text-white/70'
                      }`}
                    >
                      {tx.points >= 0 ? `+${tx.points}` : tx.points} GP
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-[11px] uppercase tracking-[0.16em] font-agrandir-semibold text-black/45 dark:text-white/45">
              {isEn ? 'Ticketing orders & payments' : 'Historique des commandes et paiements'}
            </h2>
            <button
              type="button"
              onClick={onOpenTickets}
              className="inline-flex items-center gap-1 text-xs font-agrandir-semibold text-black/65 dark:text-white/65 hover:text-black dark:hover:text-white cursor-pointer"
            >
              <span>{isEn ? 'Open My Tickets' : 'Voir mes billets'}</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {orders.length === 0 ? (
            <div className="py-8 border-t border-b border-black/10 dark:border-white/10 space-y-2">
              <div className="flex items-center gap-2.5 text-black/60 dark:text-white/60">
                <Receipt className="w-4 h-4" strokeWidth={1.6} />
                <p className="text-sm font-agrandir-semibold text-[#111111] dark:text-white">
                  {isEn ? 'No orders yet' : 'Aucune commande enregistrée'}
                </p>
              </div>
              <p className="text-xs text-black/50 dark:text-white/50">
                {isEn
                  ? 'Your ticket purchases and refunds will appear here.'
                  : 'Vos achats de billets et éventuels remboursements apparaîtront ici.'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-black/10 dark:divide-white/10 border-t border-b border-black/10 dark:border-white/10">
              {orders.map((order) => (
                <div key={order.id} className="py-4 flex items-start justify-between gap-4">
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-agrandir-extrabold truncate">
                      {order.eventTitle || 'Commande LUMAREEL'}
                    </p>
                    <p className="text-xs text-black/55 dark:text-white/55 tabular-nums">
                      Réf. {order.reference} · {order.quantity} billet{order.quantity > 1 ? 's' : ''} ·{' '}
                      {formatDate(order.paidAt || order.createdAt)}
                    </p>
                  </div>
                  <div className="text-right shrink-0 space-y-0.5">
                    <p className="text-sm font-agrandir-extrabold tabular-nums">
                      {Number(order.totalAmount || 0).toLocaleString('fr-FR')} {order.currency || 'FCFA'}
                    </p>
                    <p
                      className={`text-[11px] font-agrandir-semibold ${
                        order.paymentStatus === 'completed'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : order.paymentStatus === 'refunded'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-black/50 dark:text-white/50'
                      }`}
                    >
                      {formatPaymentStatus(order.paymentStatus)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

import React, { useCallback, useEffect, useState } from 'react';
import { Check, ChevronRight, Copy, Gift, Loader2, Receipt, Users } from 'lucide-react';
import { Order } from '../../types';
import { apiFetchJson } from '../../lib/apiClient';
import { AccountSubPageHeader } from './AccountSubPageHeader';

interface LoyaltyReferralItem {
  id: string;
  refereeName: string;
  refereeEmail: string;
  status: 'pending' | 'verifying' | 'validated' | 'rejected';
  rewardPoints: number;
  createdAt: string;
}

interface LoyaltyTxItem {
  id: string;
  points: number;
  reason: string;
  source: string;
  transactionType?: string;
  status: string;
  createdAt: string;
}

interface LoyaltyApiResponse {
  success?: boolean;
  profile?: { referralCode?: string };
  balance: number;
  earned: number;
  spent?: number;
  cancelled?: number;
  transactions?: LoyaltyTxItem[];
  referrals: LoyaltyReferralItem[];
}

interface AccountWalletViewProps {
  isEn: boolean;
  orders: Order[];
  fallbackBalance: number;
  fallbackReferralCode?: string;
  onBack: () => void;
  onOpenRewardsHub: () => void;
  onOpenTickets: () => void;
}

export const AccountWalletView: React.FC<AccountWalletViewProps> = ({
  isEn,
  orders,
  fallbackBalance,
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
  const earned = loyalty?.earned ?? 0;
  const spent = loyalty?.spent ?? 0;
  const cancelled = loyalty?.cancelled ?? 0;
  const transactions = loyalty?.transactions || [];
  const referralCode = loyalty?.profile?.referralCode || fallbackReferralCode || '';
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
          {isEn ? 'Gift Points & Referrals' : 'Gift Points & Parrainage'}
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
        <div className="space-y-6">
          {/* Solde réel Gift Points (accumulation uniquement) */}
          <section className="border border-black/10 dark:border-white/10 rounded-md p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="space-y-1">
                <p className="text-[11px] uppercase tracking-[0.16em] text-black/45 dark:text-white/45 font-agrandir-semibold">
                  {isEn ? 'Gift Points balance' : 'Solde de Gift Points'}
                </p>
                {loading && loyalty === null ? (
                  <div className="py-1 flex items-center gap-2 text-xs text-black/50 dark:text-white/50">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{isEn ? 'Loading…' : 'Chargement…'}</span>
                  </div>
                ) : (
                  <p className="font-agrandir-extrabold text-3xl tabular-nums">
                    {balance.toLocaleString('fr-FR')}{' '}
                    <span className="text-sm font-agrandir-regular opacity-55">GP</span>
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={onOpenRewardsHub}
                className="self-start sm:self-auto min-h-[40px] px-4 py-2 rounded-md bg-[#111111] text-white dark:bg-white dark:text-black text-xs font-agrandir-extrabold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Gift className="w-3.5 h-3.5" />
                <span>{isEn ? 'Open Privileges' : 'Ouvrir Les Privilèges'}</span>
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-black/10 dark:border-white/10">
              <div>
                <p className="text-[11px] text-black/45 dark:text-white/45">
                  {isEn ? 'Total earned' : 'Total gagné'}
                </p>
                <p className="font-agrandir-extrabold text-base tabular-nums mt-0.5">
                  {earned.toLocaleString('fr-FR')} GP
                </p>
              </div>
              <div>
                <p className="text-[11px] text-black/45 dark:text-white/45">
                  {isEn ? 'Total redeemed' : 'Total échangé'}
                </p>
                <p className="font-agrandir-extrabold text-base tabular-nums mt-0.5">
                  {spent.toLocaleString('fr-FR')} GP
                </p>
              </div>
              <div>
                <p className="text-[11px] text-black/45 dark:text-white/45">
                  {isEn ? 'Total cancelled' : 'Total annulé'}
                </p>
                <p className="font-agrandir-extrabold text-base tabular-nums mt-0.5">
                  {cancelled.toLocaleString('fr-FR')} GP
                </p>
              </div>
              <div>
                <p className="text-[11px] text-black/45 dark:text-white/45">
                  {isEn ? 'Available balance' : 'Solde disponible'}
                </p>
                <p className="font-agrandir-extrabold text-base tabular-nums mt-0.5">
                  {balance.toLocaleString('fr-FR')} GP
                </p>
              </div>
            </div>

            <p className="pt-4 border-t border-black/10 dark:border-white/10 text-xs text-black/55 dark:text-white/55 leading-relaxed">
              {isEn
                ? 'Gift Points are accumulated through validated actions and eligible referrals on LUMAREEL. Historical operations are always preserved and never erased.'
                : 'Les Gift Points s’accumulent grâce aux actions vérifiées et aux parrainages éligibles sur LUMAREEL. Tout l’historique de vos opérations est conservé de manière transparente.'}
            </p>
          </section>

          {/* Historique transparent des mouvements Gift Points */}
          {transactions.length > 0 && (
            <section className="space-y-3">
              <h3 className="text-[11px] uppercase tracking-[0.16em] font-agrandir-semibold text-black/45 dark:text-white/45">
                {isEn ? 'Points ledger history' : 'Historique vérifié des Gift Points'}
              </h3>
              <div className="divide-y divide-black/10 dark:divide-white/10 border-t border-b border-black/10 dark:border-white/10">
                {transactions.slice(0, 20).map((tx) => (
                  <div key={tx.id} className="py-3 flex items-start justify-between gap-4 text-xs">
                    <div className="min-w-0 space-y-0.5">
                      <p className="font-agrandir-semibold truncate">{tx.reason}</p>
                      <p className="text-[11px] text-black/45 dark:text-white/45 tabular-nums">
                        {formatDate(tx.createdAt)} · {tx.source} · {tx.status}
                      </p>
                    </div>
                    <p
                      className={`font-agrandir-extrabold tabular-nums shrink-0 ${
                        tx.points > 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-black/70 dark:text-white/70'
                      }`}
                    >
                      {tx.points > 0 ? `+${tx.points}` : tx.points} GP
                    </p>
                  </div>
                ))}
              </div>
            </section>
          )}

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

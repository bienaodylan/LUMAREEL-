import React, { useEffect, useState } from 'react';
import { ArrowLeft, Check, Copy, Gift, Loader2, Lock, Package, Tag } from 'lucide-react';
import { apiFetchJson } from '../../lib/apiClient';
import { LoyaltyRedemptionItem, LoyaltyRewardItem } from './types';

interface MemberWalletCoupon {
  id: string;
  code: string;
  title: string;
  discountType: 'percentage' | 'fixed';
  discountValue: number;
  maxDiscountFcfa: number;
  allowStacking: boolean;
  status: string;
  expiresAt: string | null;
}

interface MemberWalletEntitlement {
  id: string;
  code: string;
  entitlementType: string;
  benefitCategory: 'A' | 'B' | 'C';
  title: string;
  description: string;
  status: string;
  fulfillmentStatus?: string | null;
  remainingUses: number;
  maxUses: number;
  linkedOrderId?: string | null;
  expiresAt: string | null;
}

interface MemberWalletPayload {
  success: boolean;
  backstageUnlockedByEntitlement: boolean;
  coupons: MemberWalletCoupon[];
  entitlements: MemberWalletEntitlement[];
  pendingProposals: Array<{ id: string; title: string; benefitCategory: string; createdAt: string }>;
}

interface RewardsCatalogViewProps {
  rewards: LoyaltyRewardItem[];
  redemptions: LoyaltyRedemptionItem[];
  balance: number;
  loading: boolean;
  isEn: boolean;
  onBack?: () => void;
  onRefresh: () => Promise<void>;
  onBalanceUpdate: (nextBalance: number) => void;
  showToast: (message: string, type?: 'info' | 'success' | 'error') => void;
}

const CATEGORY_LABELS: Record<string, { fr: string; en: string }> = {
  early_access: { fr: 'Accès anticipé', en: 'Early access' },
  backstage: { fr: 'Backstage', en: 'Backstage' },
  vip_upgrade: { fr: 'Surclassement VIP', en: 'VIP upgrade' },
  gift_box: { fr: 'Coffret', en: 'Gift box' },
  meet_greet: { fr: 'Meet & Greet', en: 'Meet & Greet' },
  experience: { fr: 'Expérience', en: 'Experience' },
  partner: { fr: 'Partenaire', en: 'Partner' },
  custom: { fr: 'Privilège', en: 'Privilege' },
};

export const RewardsCatalogView: React.FC<RewardsCatalogViewProps> = ({
  rewards,
  redemptions,
  balance,
  loading,
  isEn,
  onBack,
  onRefresh,
  onBalanceUpdate,
  showToast,
}) => {
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [redeemingId, setRedeemingId] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [latestVoucher, setLatestVoucher] = useState<{ title: string; code: string } | null>(null);
  const [wallet, setWallet] = useState<MemberWalletPayload | null>(null);

  useEffect(() => {
    let active = true;
    void apiFetchJson<MemberWalletPayload>('/api/member/rewards-wallet')
      .then((res) => {
        if (active && res?.success) setWallet(res);
      })
      .catch(() => {
        // silent fallback
      });
    return () => {
      active = false;
    };
  }, [balance, redemptions.length]);

  const handleCopy = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      showToast(isEn ? 'Voucher code copied.' : 'Code récompense copié.', 'success');
      window.setTimeout(() => setCopiedCode(null), 2000);
    } catch {
      showToast(code, 'info');
    }
  };

  const handleRedeem = async (reward: LoyaltyRewardItem) => {
    if (redeemingId) return;
    setRedeemingId(reward.id);
    try {
      const idempotencyKey = `redeem-${reward.id}-${Date.now()}`;
      const res = await apiFetchJson<{
        success: boolean;
        balance?: number;
        redemption?: LoyaltyRedemptionItem;
        error?: string;
      }>('/api/member/loyalty/redeem', {
        method: 'POST',
        body: JSON.stringify({
          rewardId: reward.id,
          idempotencyKey,
        }),
      });
      if (res?.success) {
        if (typeof res.balance === 'number') {
          onBalanceUpdate(res.balance);
        }
        if (res.redemption?.voucherCode) {
          setLatestVoucher({
            title: reward.title,
            code: res.redemption.voucherCode,
          });
        }
        setConfirmingId(null);
        await onRefresh();
        showToast(
          isEn
            ? `Reward unlocked (${res.redemption?.voucherCode || 'confirmed'}).`
            : `Récompense débloquée (${res.redemption?.voucherCode || 'confirmée'}).`,
          'success'
        );
      }
    } catch (err: any) {
      showToast(
        err?.message ||
          (isEn ? 'Unable to redeem this reward.' : 'Impossible d’échanger cette récompense.'),
        'error'
      );
    } finally {
      setRedeemingId(null);
    }
  };

  const formatDate = (iso?: string | null) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString(isEn ? 'en-US' : 'fr-FR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  };

  return (
    <div className="space-y-8">
      <header className="pb-5 border-b border-black/10 dark:border-white/10 space-y-3">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 text-xs font-agrandir-semibold text-black/60 dark:text-white/60 hover:text-black dark:hover:text-white transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" strokeWidth={1.6} />
            <span>{isEn ? 'Privileges' : 'Les Privilèges'}</span>
          </button>
        )}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1">
            <p className="text-[10px] uppercase tracking-[0.22em] text-black/45 dark:text-white/45 font-agrandir-semibold">
              LUMARÉEL REWARDS
            </p>
            <h1 className="font-agrandir-extrabold text-2xl sm:text-3xl tracking-tight">
              {isEn ? 'Rewards Catalog' : 'Catalogue Rewards'}
            </h1>
          </div>

          <div className="text-left sm:text-right">
            <p className="text-[10px] uppercase tracking-[0.18em] text-black/45 dark:text-white/45">
              {isEn ? 'Available balance' : 'Solde disponible'}
            </p>
            <p className="font-agrandir-extrabold text-2xl tabular-nums leading-tight">
              {balance.toLocaleString('fr-FR')}{' '}
              <span className="text-xs font-agrandir-semibold opacity-55">GP</span>
            </p>
          </div>
        </div>
      </header>

      {latestVoucher && (
        <div className="rounded-[18px] border border-black/20 dark:border-white/25 bg-black/[0.03] dark:bg-white/[0.04] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-[10px] uppercase tracking-[0.2em] text-black/55 dark:text-white/55 font-agrandir-semibold">
              {isEn ? 'Redemption confirmed' : 'Échange confirmé'}
            </p>
            <p className="font-agrandir-extrabold text-base">{latestVoucher.title}</p>
            <p className="text-xs text-black/60 dark:text-white/60">
              {isEn
                ? 'Present this verified voucher code to the LUMARÉEL team.'
                : 'Présentez ce code vérifié à l’équipe LUMARÉEL.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleCopy(latestVoucher.code)}
            className="min-h-[42px] px-4 rounded-full bg-[#111111] text-white dark:bg-white dark:text-black font-mono text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer shrink-0"
          >
            <span>{latestVoucher.code}</span>
            {copiedCode === latestVoucher.code ? (
              <Check className="w-3.5 h-3.5" strokeWidth={2} />
            ) : (
              <Copy className="w-3.5 h-3.5" strokeWidth={1.8} />
            )}
          </button>
        </div>
      )}

      {loading && rewards.length === 0 ? (
        <div className="py-16 flex items-center justify-center gap-2 text-xs text-black/50 dark:text-white/50">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>{isEn ? 'Loading catalog…' : 'Chargement du catalogue…'}</span>
        </div>
      ) : rewards.length === 0 ? (
        <div className="py-16 text-center border-y border-black/10 dark:border-white/10 space-y-2">
          <Gift className="w-6 h-6 mx-auto opacity-45" strokeWidth={1.5} />
          <p className="font-agrandir-extrabold text-base">
            {isEn ? 'No rewards available right now' : 'Aucune récompense disponible pour le moment'}
          </p>
          <p className="text-xs text-black/50 dark:text-white/50">
            {isEn
              ? 'Official member rewards will appear here as soon as they open.'
              : 'Les avantages membres officiels apparaîtront ici dès leur ouverture.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-stretch">
          {rewards.map((reward) => {
            const soldOut =
              typeof reward.remainingStock === 'number' && reward.remainingStock <= 0;
            const userLimitReached =
              typeof reward.maxPerUser === 'number' &&
              reward.maxPerUser > 0 &&
              (reward.userRedemptionsCount ?? reward.userRedeemedCount ?? 0) >= reward.maxPerUser;
            const affordable = balance >= reward.pointsCost;
            const missingPoints = Math.max(0, reward.pointsCost - balance);
            const canRedeem = !soldOut && !userLimitReached && affordable;
            const isConfirming = confirmingId === reward.id;
            const isRedeeming = redeemingId === reward.id;
            const catMeta = CATEGORY_LABELS[reward.category] || CATEGORY_LABELS.custom;

            return (
              <article
                key={reward.id}
                className="rounded-[20px] border border-black/10 dark:border-white/12 bg-white dark:bg-[#0B0B0B] p-5 sm:p-6 flex flex-col justify-between gap-5"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[10px] uppercase tracking-[0.2em] font-agrandir-semibold text-black/50 dark:text-white/50">
                      {isEn ? catMeta.en : catMeta.fr}
                    </span>
                    <span className="font-agrandir-extrabold text-lg tabular-nums">
                      {reward.pointsCost.toLocaleString('fr-FR')}{' '}
                      <span className="text-[11px] font-agrandir-semibold opacity-55">GP</span>
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    <h2 className="font-agrandir-extrabold text-lg tracking-tight leading-snug">
                      {reward.title}
                    </h2>
                    {reward.description && (
                      <p className="text-xs sm:text-[13px] text-black/60 dark:text-white/60 leading-relaxed">
                        {reward.description}
                      </p>
                    )}
                  </div>

                  {(reward.conditions || reward.deliveryInstructions) && (
                    <div className="pt-2 space-y-1 text-[11px] text-black/50 dark:text-white/50 border-t border-black/8 dark:border-white/8">
                      {reward.conditions && <p>{reward.conditions}</p>}
                      {reward.deliveryInstructions && (
                        <p className="text-black/40 dark:text-white/40">
                          {reward.deliveryInstructions}
                        </p>
                      )}
                    </div>
                  )}
                </div>

                <div className="space-y-3 pt-4 border-t border-black/8 dark:border-white/10">
                  <div className="flex items-center justify-between text-[11px] text-black/50 dark:text-white/50 tabular-nums">
                    <span>
                      {soldOut
                        ? isEn
                          ? 'Out of stock'
                          : 'Stock épuisé'
                        : typeof reward.remainingStock === 'number'
                          ? isEn
                            ? `${reward.remainingStock} remaining`
                            : `${reward.remainingStock} restant${reward.remainingStock > 1 ? 's' : ''}`
                          : isEn
                            ? 'Available'
                            : 'Disponible'}
                    </span>
                    {reward.endsAt && (
                      <span>
                        {isEn ? 'Until' : 'Jusqu’au'} {formatDate(reward.endsAt)}
                      </span>
                    )}
                  </div>

                  {isConfirming ? (
                    <div className="space-y-2.5 p-3.5 rounded-[14px] border border-black/15 dark:border-white/18 bg-black/[0.03] dark:bg-white/[0.04]">
                      <p className="text-xs font-agrandir-semibold leading-snug">
                        {isEn
                          ? `Confirm spending ${reward.pointsCost.toLocaleString('fr-FR')} Gift Points for "${reward.title}"?`
                          : `Confirmer l’échange de ${reward.pointsCost.toLocaleString('fr-FR')} Gift Points pour « ${reward.title} » ?`}
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          disabled={isRedeeming}
                          onClick={() => setConfirmingId(null)}
                          className="min-h-[38px] px-3 rounded-full border border-black/15 dark:border-white/15 text-xs font-agrandir-semibold cursor-pointer hover:opacity-80"
                        >
                          {isEn ? 'Cancel' : 'Annuler'}
                        </button>
                        <button
                          type="button"
                          disabled={isRedeeming}
                          onClick={() => void handleRedeem(reward)}
                          className="min-h-[38px] px-3 rounded-full bg-[#111111] text-white dark:bg-white dark:text-black text-xs font-agrandir-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45"
                        >
                          {isRedeeming ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>{isEn ? 'Validating…' : 'Validation…'}</span>
                            </>
                          ) : (
                            <span>{isEn ? 'Confirm' : 'Confirmer'}</span>
                          )}
                        </button>
                      </div>
                    </div>
                  ) : userLimitReached ? (
                    <div className="w-full min-h-[44px] px-4 rounded-full border border-black/15 dark:border-white/15 flex items-center justify-center gap-2 text-xs font-agrandir-semibold text-black/60 dark:text-white/60">
                      <Check className="w-3.5 h-3.5" strokeWidth={2} />
                      <span>{isEn ? 'Already redeemed' : 'Déjà obtenue'}</span>
                    </div>
                  ) : soldOut ? (
                    <div className="w-full min-h-[44px] px-4 rounded-full border border-black/10 dark:border-white/10 flex items-center justify-center text-xs font-agrandir-semibold text-black/40 dark:text-white/40">
                      {isEn ? 'Sold out' : 'Épuisée'}
                    </div>
                  ) : !affordable ? (
                    <div className="w-full min-h-[44px] px-4 rounded-full border border-black/12 dark:border-white/12 flex items-center justify-center gap-2 text-xs font-agrandir-semibold text-black/50 dark:text-white/50 tabular-nums">
                      <Lock className="w-3.5 h-3.5" strokeWidth={1.7} />
                      <span>
                        {isEn
                          ? `${missingPoints.toLocaleString('fr-FR')} GP needed`
                          : `Il manque ${missingPoints.toLocaleString('fr-FR')} GP`}
                      </span>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={!canRedeem}
                      onClick={() => setConfirmingId(reward.id)}
                      className="w-full min-h-[44px] px-5 rounded-full bg-[#111111] text-white dark:bg-white dark:text-black font-agrandir-extrabold text-xs uppercase tracking-[0.14em] hover:opacity-90 transition-opacity cursor-pointer"
                    >
                      {isEn
                        ? `Redeem · ${reward.pointsCost.toLocaleString('fr-FR')} GP`
                        : `Échanger · ${reward.pointsCost.toLocaleString('fr-FR')} GP`}
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Mes récompenses obtenues */}
      <section className="space-y-3 pt-2">
        <div className="flex items-center justify-between">
          <h2 className="text-[10px] uppercase tracking-[0.22em] text-black/45 dark:text-white/45 font-agrandir-semibold">
            {isEn ? 'My unlocked rewards' : 'Mes récompenses obtenues'}
          </h2>
          <span className="text-xs text-black/45 dark:text-white/45 tabular-nums">
            {redemptions.length}
          </span>
        </div>

        {redemptions.length === 0 ? (
          <div className="rounded-[16px] border border-black/10 dark:border-white/10 px-5 py-6 text-center text-xs text-black/50 dark:text-white/50">
            {isEn
              ? 'Rewards you exchange with Gift Points will appear here with your personal voucher code.'
              : 'Les récompenses échangées avec vos Gift Points apparaîtront ici avec votre code personnel.'}
          </div>
        ) : (
          <div className="rounded-[16px] border border-black/10 dark:border-white/12 bg-white dark:bg-[#0B0B0B] divide-y divide-black/8 dark:divide-white/8">
            {redemptions.map((item) => (
              <div
                key={item.id}
                className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-0.5">
                  <p className="font-agrandir-semibold text-sm truncate">{item.rewardTitle}</p>
                  <p className="text-[11px] text-black/45 dark:text-white/45 tabular-nums">
                    -{item.pointsCost.toLocaleString('fr-FR')} GP · {formatDate(item.createdAt)} ·{' '}
                    {item.status === 'used'
                      ? isEn
                        ? 'Used'
                        : 'Utilisé'
                      : item.status === 'cancelled'
                        ? isEn
                          ? 'Cancelled'
                          : 'Annulé'
                        : isEn
                          ? 'Active'
                          : 'Actif'}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => void handleCopy(item.voucherCode)}
                  className="self-start sm:self-center px-3.5 py-1.5 rounded-full border border-black/15 dark:border-white/15 font-mono text-xs inline-flex items-center gap-1.5 cursor-pointer hover:border-black/40 dark:hover:border-white/40 transition-colors shrink-0"
                >
                  <span>{item.voucherCode}</span>
                  {copiedCode === item.voucherCode ? (
                    <Check className="w-3 h-3" strokeWidth={2} />
                  ) : (
                    <Copy className="w-3 h-3 opacity-70" strokeWidth={1.7} />
                  )}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Mes coupons fidélité */}
      <section className="space-y-3 pt-2">
        <div className="flex items-center justify-between">
          <h2 className="text-[10px] uppercase tracking-[0.22em] text-black/45 dark:text-white/45 font-agrandir-semibold inline-flex items-center gap-1.5">
            <Tag className="w-3.5 h-3.5" />
            <span>{isEn ? 'My loyalty coupons' : 'Mes coupons fidélité'}</span>
          </h2>
          <span className="text-xs text-black/45 dark:text-white/45 tabular-nums">
            {wallet?.coupons?.length || 0}
          </span>
        </div>

        {!wallet || wallet.coupons.length === 0 ? (
          <div className="rounded-[16px] border border-black/10 dark:border-white/10 px-5 py-6 text-center text-xs text-black/50 dark:text-white/50">
            {isEn
              ? 'Approved nominative discount coupons will appear here and can be applied directly at checkout.'
              : 'Vos coupons nominatifs approuvés apparaîtront ici et pourront être utilisés directement dans la billetterie.'}
          </div>
        ) : (
          <div className="rounded-[16px] border border-black/10 dark:border-white/12 bg-white dark:bg-[#0B0B0B] divide-y divide-black/8 dark:divide-white/8">
            {wallet.coupons.map((cpn) => (
              <div
                key={cpn.id}
                className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-0.5">
                  <p className="font-agrandir-semibold text-sm truncate">{cpn.title}</p>
                  <p className="text-[11px] text-black/50 dark:text-white/50 tabular-nums">
                    {cpn.discountType === 'percentage'
                      ? `-${cpn.discountValue}% (max ${cpn.maxDiscountFcfa.toLocaleString('fr-FR')} FCFA)`
                      : `-${cpn.discountValue.toLocaleString('fr-FR')} FCFA`}{' '}
                    · {cpn.allowStacking ? (isEn ? 'Stackable' : 'Cumulable') : (isEn ? 'Non-stackable' : 'Non cumulable Vente Flash')}
                    {cpn.expiresAt ? ` · Exp. ${formatDate(cpn.expiresAt)}` : ''} ·{' '}
                    <span className="uppercase">{cpn.status}</span>
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => void handleCopy(cpn.code)}
                  className="self-start sm:self-center px-3.5 py-1.5 rounded-full border border-black/15 dark:border-white/15 font-mono text-xs inline-flex items-center gap-1.5 cursor-pointer hover:border-black/40 dark:hover:border-white/40 transition-colors shrink-0"
                >
                  <span>{cpn.code}</span>
                  {copiedCode === cpn.code ? (
                    <Check className="w-3 h-3" strokeWidth={2} />
                  ) : (
                    <Copy className="w-3 h-3 opacity-70" strokeWidth={1.7} />
                  )}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Mes droits & avantages individuels (Entitlements + suivi cadeaux physiques) */}
      <section className="space-y-3 pt-2">
        <div className="flex items-center justify-between">
          <h2 className="text-[10px] uppercase tracking-[0.22em] text-black/45 dark:text-white/45 font-agrandir-semibold inline-flex items-center gap-1.5">
            <Package className="w-3.5 h-3.5" />
            <span>{isEn ? 'My privileges & entitlements' : 'Mes droits & privilèges actifs'}</span>
          </h2>
          <span className="text-xs text-black/45 dark:text-white/45 tabular-nums">
            {(wallet?.entitlements?.length || 0) + (wallet?.pendingProposals?.length || 0)}
          </span>
        </div>

        {!wallet || (wallet.entitlements.length === 0 && wallet.pendingProposals.length === 0) ? (
          <div className="rounded-[16px] border border-black/10 dark:border-white/10 px-5 py-6 text-center text-xs text-black/50 dark:text-white/50">
            {isEn
              ? 'Early access, Backstage unlocks, VIP upgrades, free tickets and physical gifts will be tracked here.'
              : 'Vos accès anticipés, déblocages Backstage, billets offerts, surclassements VIP et cadeaux physiques apparaîtront ici.'}
          </div>
        ) : (
          <div className="rounded-[16px] border border-black/10 dark:border-white/12 bg-white dark:bg-[#0B0B0B] divide-y divide-black/8 dark:divide-white/8">
            {wallet.pendingProposals.map((p) => (
              <div key={p.id} className="px-5 py-3.5 flex items-center justify-between gap-3">
                <div>
                  <p className="font-agrandir-semibold text-sm">{p.title}</p>
                  <p className="text-[11px] text-black/50 dark:text-white/50">
                    {isEn ? 'Pending administrative approval' : 'En attente de validation administrative'}
                  </p>
                </div>
                <span className="font-mono text-[10px] uppercase text-black/55 dark:text-white/55">
                  {isEn ? 'Pending' : 'En attente'}
                </span>
              </div>
            ))}
            {wallet.entitlements
              .filter((e) => e.entitlementType !== 'coupon')
              .map((ent) => (
                <div
                  key={ent.id}
                  className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="font-agrandir-semibold text-sm truncate">{ent.title}</p>
                    <p className="text-[11px] text-black/50 dark:text-white/50">
                      {ent.description}
                    </p>
                    <p className="text-[11px] text-black/45 dark:text-white/45 font-mono tabular-nums">
                      Code : {ent.code} · {ent.remainingUses}/{ent.maxUses} usage(s)
                      {ent.fulfillmentStatus ? ` · Remise : ${ent.fulfillmentStatus}` : ''}
                      {ent.expiresAt ? ` · Exp. ${formatDate(ent.expiresAt)}` : ''}
                    </p>
                  </div>
                  <span className="font-mono text-[10px] uppercase text-black/65 dark:text-white/65 shrink-0">
                    {ent.status}
                  </span>
                </div>
              ))}
          </div>
        )}
      </section>
    </div>
  );
};

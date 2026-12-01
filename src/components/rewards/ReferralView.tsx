import React, { useMemo, useState } from 'react';
import { ArrowLeft, Check, ChevronDown, ChevronUp, Copy, Share2 } from 'lucide-react';
import { LoyaltyReferral } from './types';

interface ReferralViewProps {
  referralCode: string;
  referralUrl: string;
  referralRulePoints: number;
  referrals: LoyaltyReferral[];
  balance: number;
  isEn: boolean;
  onBack: () => void;
  onCopyCode: () => Promise<void>;
  onCopyLink: () => Promise<void>;
  onShare: () => Promise<void>;
  copiedCode: boolean;
  copiedLink: boolean;
}

export const ReferralView: React.FC<ReferralViewProps> = ({
  referralCode,
  referralUrl,
  referralRulePoints,
  referrals,
  balance,
  isEn,
  onBack,
  onCopyCode,
  onCopyLink,
  onShare,
  copiedCode,
  copiedLink,
}) => {
  const [showList, setShowList] = useState(false);

  const stats = useMemo(() => {
    const invitedCount = referrals.length;
    const confirmedCount = referrals.filter((r) => r.status === 'validated').length;
    const earnedPoints = referrals
      .filter((r) => r.status === 'validated')
      .reduce((sum, r) => sum + Number(r.rewardPoints || 0), 0);
    return { invitedCount, confirmedCount, earnedPoints };
  }, [referrals]);

  const statusMeta = (status: LoyaltyReferral['status']) => {
    switch (status) {
      case 'validated':
        return isEn ? 'Confirmed' : 'Inscription confirmée';
      case 'verifying':
        return isEn ? 'In review' : 'En vérification';
      case 'rejected':
        return isEn ? 'Unavailable' : 'Non retenue';
      case 'pending':
      default:
        return isEn ? 'Pending' : 'En attente';
    }
  };

  return (
    <div className="space-y-8">
      <header className="pb-5 border-b border-black/10 dark:border-white/10 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 text-xs font-agrandir-semibold text-black/60 dark:text-white/60 hover:text-black dark:hover:text-white transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" strokeWidth={1.6} />
            <span>Gift & Parrainage</span>
          </button>
          <span className="text-xs font-agrandir-semibold tabular-nums text-black/65 dark:text-white/65">
            {balance.toLocaleString('fr-FR')} GP
          </span>
        </div>
        <h1 className="font-agrandir-extrabold text-2xl sm:text-3xl tracking-tight">
          {isEn ? 'My Invitations' : 'Mes invitations'}
        </h1>
      </header>

      {/* Carte code personnel & partage */}
      <section className="rounded-[24px] border border-black/12 dark:border-white/12 bg-white dark:bg-[#0D0D0D] p-5 sm:p-7 space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <p className="text-[11px] uppercase tracking-[0.18em] text-black/45 dark:text-white/45">
              {isEn ? 'Personal code' : 'Code personnel'}
            </p>
            <p className="font-mono text-2xl sm:text-3xl font-agrandir-extrabold tracking-[0.12em] text-[#111111] dark:text-white truncate">
              {referralCode || '—'}
            </p>
          </div>
          {referralRulePoints > 0 && (
            <span className="text-xs font-agrandir-semibold tabular-nums px-3 py-1 rounded-full border border-black/12 dark:border-white/15 shrink-0">
              +{referralRulePoints} GP
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void onShare()}
            className="flex-1 sm:flex-initial min-h-[46px] px-5 rounded-full bg-[#111111] text-white dark:bg-white dark:text-black text-xs font-agrandir-extrabold inline-flex items-center justify-center gap-2 hover:opacity-90 transition-opacity cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5" strokeWidth={1.8} />
            <span>{isEn ? 'Invite someone' : 'Inviter un proche'}</span>
          </button>

          <button
            type="button"
            onClick={() => void onCopyCode()}
            className="min-h-[46px] px-4 rounded-full border border-black/15 dark:border-white/15 hover:border-black dark:hover:border-white text-xs font-agrandir-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>
              {copiedCode ? (isEn ? 'Copied' : 'Copié') : isEn ? 'Copy code' : 'Copier le code'}
            </span>
          </button>

          {referralUrl && (
            <button
              type="button"
              onClick={() => void onCopyLink()}
              className="min-h-[46px] px-4 rounded-full border border-black/15 dark:border-white/15 hover:border-black dark:hover:border-white text-xs font-agrandir-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>
                {copiedLink ? (isEn ? 'Link copied' : 'Lien copié') : isEn ? 'Copy link' : 'Lien'}
              </span>
            </button>
          )}
        </div>
      </section>

      {/* Compteurs réels compacts */}
      <section className="grid grid-cols-3 gap-2.5 sm:gap-4">
        <div className="rounded-[18px] border border-black/10 dark:border-white/10 bg-white dark:bg-[#0D0D0D] px-4 py-4">
          <p className="text-[11px] text-black/50 dark:text-white/50 truncate">
            {isEn ? 'Invited' : 'Personnes invitées'}
          </p>
          <p className="mt-1.5 font-agrandir-extrabold text-2xl tabular-nums">
            {stats.invitedCount}
          </p>
        </div>

        <div className="rounded-[18px] border border-black/10 dark:border-white/10 bg-white dark:bg-[#0D0D0D] px-4 py-4">
          <p className="text-[11px] text-black/50 dark:text-white/50 truncate">
            {isEn ? 'Confirmed' : 'Confirmées'}
          </p>
          <p className="mt-1.5 font-agrandir-extrabold text-2xl tabular-nums">
            {stats.confirmedCount}
          </p>
        </div>

        <div className="rounded-[18px] border border-black/10 dark:border-white/10 bg-white dark:bg-[#0D0D0D] px-4 py-4">
          <p className="text-[11px] text-black/50 dark:text-white/50 truncate">
            {isEn ? 'Rewards' : 'Récompenses'}
          </p>
          <p className="mt-1.5 font-agrandir-extrabold text-2xl tabular-nums">
            {stats.earnedPoints.toLocaleString('fr-FR')}
          </p>
        </div>
      </section>

      {/* Liste dépliable des personnes invitées */}
      <section className="border-t border-black/10 dark:border-white/10 pt-4">
        <button
          type="button"
          onClick={() => setShowList((prev) => !prev)}
          className="w-full flex items-center justify-between py-2 text-left cursor-pointer"
        >
          <span className="text-xs font-agrandir-semibold text-[#111111] dark:text-white">
            {isEn ? 'Invited people' : 'Personnes invitées'} ({referrals.length})
          </span>
          {showList ? (
            <ChevronUp className="w-4 h-4 text-black/50 dark:text-white/50" />
          ) : (
            <ChevronDown className="w-4 h-4 text-black/50 dark:text-white/50" />
          )}
        </button>

        {showList && (
          <div className="mt-2">
            {referrals.length === 0 ? (
              <p className="py-6 text-xs text-black/50 dark:text-white/50">
                {isEn ? 'No invitations confirmed yet.' : 'Aucune invitation enregistrée.'}
              </p>
            ) : (
              <div className="divide-y divide-black/10 dark:divide-white/10">
                {referrals.map((ref) => (
                  <div
                    key={ref.id}
                    className="py-3.5 flex items-center justify-between gap-4"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-agrandir-semibold truncate">
                        {ref.refereeName || ref.refereeEmail}
                      </p>
                      <p className="text-[11px] text-black/50 dark:text-white/50">
                        {statusMeta(ref.status)}
                      </p>
                    </div>
                    {ref.status === 'validated' && ref.rewardPoints > 0 && (
                      <span className="text-xs font-agrandir-extrabold tabular-nums shrink-0">
                        +{ref.rewardPoints} GP
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
};

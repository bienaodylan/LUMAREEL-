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
  const [showDetails, setShowDetails] = useState(false);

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
        return isEn ? 'Confirmed' : 'Invitation confirmée';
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
            <span>{isEn ? 'Privileges' : 'Les Privilèges'}</span>
          </button>
          <span className="text-xs font-agrandir-semibold tabular-nums text-black/60 dark:text-white/60">
            {balance.toLocaleString('fr-FR')} Gift Points
          </span>
        </div>
        <h1 className="font-agrandir-extrabold text-2xl sm:text-3xl tracking-tight">
          {isEn ? 'Referrals' : 'Parrainage'}
        </h1>
      </header>

      {/* Code personnel & partage — sobre et direct */}
      <section className="rounded-[22px] border border-black/10 dark:border-white/12 bg-white dark:bg-[#0B0B0B] p-5 sm:p-7 space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <p className="text-[11px] uppercase tracking-[0.18em] text-black/45 dark:text-white/45">
              {isEn ? 'Personal code' : 'Votre code'}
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
            <span>{isEn ? 'Invite' : 'Inviter'}</span>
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
                {copiedLink ? (isEn ? 'Copied' : 'Copié') : isEn ? 'Copy link' : 'Copier le lien'}
              </span>
            </button>
          )}
        </div>
      </section>

      {/* Vue secondaire pliable : Mes invitations, confirmées & récompenses */}
      <section className="border-t border-black/10 dark:border-white/10 pt-4">
        <button
          type="button"
          onClick={() => setShowDetails((prev) => !prev)}
          aria-expanded={showDetails}
          className="w-full flex items-center justify-between py-2 text-left cursor-pointer"
        >
          <span className="text-sm font-agrandir-semibold text-[#111111] dark:text-white">
            {isEn ? 'My invitations' : 'Mes invitations'}
          </span>
          <span className="inline-flex items-center gap-2 text-xs text-black/50 dark:text-white/50 tabular-nums">
            <span>
              {stats.confirmedCount}/{stats.invitedCount}
            </span>
            {showDetails ? (
              <ChevronUp className="w-4 h-4" />
            ) : (
              <ChevronDown className="w-4 h-4" />
            )}
          </span>
        </button>

        {showDetails && (
          <div className="mt-4 space-y-5">
            <div className="grid grid-cols-3 gap-3 py-3 border-y border-black/8 dark:border-white/8 text-xs">
              <div>
                <p className="text-[11px] text-black/45 dark:text-white/45">
                  {isEn ? 'Invited' : 'Personnes invitées'}
                </p>
                <p className="mt-1 font-agrandir-extrabold text-lg tabular-nums">
                  {stats.invitedCount}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-black/45 dark:text-white/45">
                  {isEn ? 'Confirmed' : 'Invitations confirmées'}
                </p>
                <p className="mt-1 font-agrandir-extrabold text-lg tabular-nums">
                  {stats.confirmedCount}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-black/45 dark:text-white/45">
                  {isEn ? 'Rewards' : 'Récompenses'}
                </p>
                <p className="mt-1 font-agrandir-extrabold text-lg tabular-nums">
                  {stats.earnedPoints.toLocaleString('fr-FR')} GP
                </p>
              </div>
            </div>

            {referrals.length === 0 ? (
              <p className="py-4 text-xs text-black/50 dark:text-white/50">
                {isEn ? 'No invitations yet.' : 'Aucune invitation enregistrée.'}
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

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Calendar,
  Check,
  Copy,
  Gift,
  KeyRound,
  Loader2,
  Lock,
  Share2,
  Shield,
  Target,
  Ticket,
  Unlock,
  Users,
  Zap,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetchJson } from '../lib/apiClient';
import { generateReferralCode } from '../utils/communityStorage';
import imgFlashDrop from '../assets/images/flash_vip_drop_1795735706997.jpg';
import imgVipLounge from '../assets/images/black_card_vip_mezzanine_1794694903429.jpg';
import imgSoundcheckCover from '../assets/images/backstage_soundcheck_1795735706175.jpg';
import imgStageCover from '../assets/images/vip_lounge_empty_stage_1795099845090.jpg';

export type RewardsTab =
  | 'hub'
  | 'challenges'
  | 'referral'
  | 'surprises'
  | 'flash_sales'
  | 'gifts'
  | 'points'
  | 'exchange'
  | 'rewards'
  | 'referrals';

type LoyaltySection = 'hub' | 'challenges' | 'referral' | 'surprises' | 'flash_sales';

interface LoyaltyReferral {
  id: string;
  refereeName: string;
  refereeEmail: string;
  status: 'pending' | 'verifying' | 'validated' | 'rejected';
  rewardPoints: number;
  createdAt: string;
  validatedAt?: string;
}

interface LoyaltyChallengeItem {
  id: string;
  title: string;
  description: string;
  conditions: string;
  points: number;
  challengeType?: 'task' | 'quiz' | 'poll' | 'prediction' | 'community';
  quizQuestions?: Array<{ id: string; question: string; options: Array<{ id: string; text: string }> }>;
  passingScore?: number;
  userScore?: number | null;
  ruleKey?: string | null;
  validationMode: 'automatic' | 'admin';
  status: 'draft' | 'active' | 'paused' | 'ended';
  startsAt: string | null;
  endsAt: string | null;
  userValidationStatus: 'pending' | 'validated' | 'rejected' | null;
  validatedAt: string | null;
}

interface ClubSurpriseItem {
  id: string;
  title: string;
  description: string;
  natureLabel: string;
  coverUrl: string;
  availabilityLabel: string;
  conditions: string;
  requiresSecretCode?: boolean;
  unlocked?: boolean;
  unlockedAt?: string | null;
  rewardTitle?: string;
  rewardSubtitle?: string;
  startsAt: string | null;
  endsAt: string | null;
  status: 'draft' | 'published' | 'archived';
}

interface ClubFlashSaleItem {
  id: string;
  title: string;
  description: string;
  coverUrl: string;
  priceLabel: string;
  priceAmount: number | null;
  currency: string;
  availabilityLabel: string;
  conditions: string;
  actionLabel: string;
  actionUrl: string;
  eventId: string | null;
  stockLimit?: number | null;
  claimedCount?: number;
  remainingStock?: number | null;
  userClaimed?: boolean;
  userClaimCode?: string | null;
  startsAt: string | null;
  endsAt: string | null;
  status: 'draft' | 'published' | 'archived';
  isUpcoming?: boolean;
}

interface LoyaltyRule {
  key: string;
  label: string;
  description: string;
  points: number;
}

interface LoyaltyDashboardData {
  profile: { referralCode: string; name: string; displayName?: string; email: string };
  balance: number;
  earned: number;
  referralRulePoints: number;
  referrals: LoyaltyReferral[];
  challenges: LoyaltyChallengeItem[];
  surprises: ClubSurpriseItem[];
  flashSales: ClubFlashSaleItem[];
  rules: LoyaltyRule[];
}

interface RewardsHubViewProps {
  unified?: boolean;
  initialTab?: RewardsTab | string;
  initialSection?: LoyaltySection;
}

const mapInitialSection = (section?: LoyaltySection, tab?: string): LoyaltySection => {
  if (section) return section;
  if (tab === 'challenges') return 'challenges';
  if (tab === 'referral' || tab === 'referrals') return 'referral';
  if (tab === 'surprises') return 'surprises';
  if (tab === 'flash_sales' || tab === 'gifts') return 'flash_sales';
  return 'hub';
};

const isSafeUrl = (url?: string | null): boolean => {
  if (!url) return false;
  const trimmed = url.trim();
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('/') ||
    trimmed.startsWith('data:image/')
  );
};

export const RewardsHubView: React.FC<RewardsHubViewProps> = ({
  initialTab,
  initialSection,
}) => {
  const {
    currentUser,
    events,
    setIsAuthModalOpen,
    openAdminSection,
    setSelectedEventSlug,
    setCurrentPage,
    rewardsSubSection,
    setRewardsSubSection,
    noveltyBadges,
    markSectionSeen,
    language,
    showToast,
  } = useApp();

  const isEn = language === 'en';
  const isSuperAdmin =
    currentUser?.role === 'super_admin' ||
    currentUser?.email?.toLowerCase() === 'bienaodylan428@gmail.com';

  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<LoyaltyDashboardData | null>(null);
  const [activeSection, setActiveSection] = useState<LoyaltySection>(() =>
    rewardsSubSection !== 'hub' ? rewardsSubSection : mapInitialSection(initialSection, initialTab)
  );
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [quizAnswers, setQuizAnswers] = useState<Record<string, Record<string, string>>>({});
  const [quizSubmitting, setQuizSubmitting] = useState<string | null>(null);
  const [quizResults, setQuizResults] = useState<Record<string, { score: number; points_awarded: number; status: string; already_attempted?: boolean }>>({});
  const [secretDigits, setSecretDigits] = useState<[string, string, string, string]>(['', '', '', '']);
  const [unlockingSurprise, setUnlockingSurprise] = useState(false);
  const [surpriseError, setSurpriseError] = useState<string | null>(null);
  const [recentlyUnlocked, setRecentlyUnlocked] = useState<
    Record<string, { rewardTitle: string; rewardSubtitle: string; coverUrl?: string; unlockedAt: string }>
  >({});
  const digitInputRefs = useRef<Array<HTMLInputElement | null>>([null, null, null, null]);
  const [claimingFlashId, setClaimingFlashId] = useState<string | null>(null);

  // Keep activeSection in sync with URL/notification deep links
  useEffect(() => {
    setActiveSection(rewardsSubSection);
  }, [rewardsSubSection]);

  // Clear novelty badge automatically when viewing Défis, Surprises, or Ventes flash
  useEffect(() => {
    if (!currentUser) return;
    if (activeSection === 'challenges') {
      void markSectionSeen('challenges');
    } else if (activeSection === 'surprises') {
      void markSectionSeen('surprises');
    } else if (activeSection === 'flash_sales') {
      void markSectionSeen('flash_sales');
    }
  }, [activeSection, currentUser, markSectionSeen]);

  const loadDashboard = useCallback(async () => {
    if (!currentUser) {
      setData(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetchJson<LoyaltyDashboardData & { success: boolean }>(
        '/api/member/loyalty'
      );
      if (res?.success) {
        setData(res);
      }
    } catch {
      // Fallback silencieux sur le code membre local et les défis/surprises publiés
    } finally {
      setLoading(false);
    }
  }, [currentUser?.email, isEn]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    if (!currentUser) return;
    const onSync = () => void loadDashboard();
    window.addEventListener('lumareel-store-sync', onSync);
    let bc: BroadcastChannel | null = null;
    try {
      if ('BroadcastChannel' in window) {
        bc = new BroadcastChannel('lumareel_live_sync');
        bc.onmessage = () => void loadDashboard();
      }
    } catch {
      // ignore BroadcastChannel failures
    }
    return () => {
      window.removeEventListener('lumareel-store-sync', onSync);
      if (bc) bc.close();
    };
  }, [currentUser, loadDashboard]);

  const openSection = (next: LoyaltySection) => {
    setActiveSection(next);
    setRewardsSubSection(next);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const submitQuiz = async (challenge: LoyaltyChallengeItem) => {
    const answers = quizAnswers[challenge.id] || {};
    if (!challenge.quizQuestions?.length || challenge.quizQuestions.some((q) => !answers[q.id])) {
      showToast(isEn ? 'Answer every question before submitting.' : 'Répondez à toutes les questions avant de valider.', 'error');
      return;
    }
    setQuizSubmitting(challenge.id);
    try {
      const result = await apiFetchJson<{
        success: boolean;
        score: number;
        points_awarded: number;
        status: string;
        already_attempted?: boolean;
        balance?: number;
      }>(
        '/api/member/loyalty/quiz',
        { method: 'POST', body: JSON.stringify({ challengeId: challenge.id, answers }) }
      );
      setQuizResults((prev) => ({ ...prev, [challenge.id]: result }));
      if (typeof result.balance === 'number') {
        setData((prev) => (prev ? { ...prev, balance: result.balance as number } : prev));
      }
      await loadDashboard();
      showToast(
        result.points_awarded > 0
          ? (isEn ? `Quiz passed — +${result.points_awarded} Gift Points.` : `Quiz réussi — +${result.points_awarded} Gift Points.`)
          : (isEn ? `Your score: ${result.score}%. No points awarded this time.` : `Votre score : ${result.score}%. Aucun point attribué cette fois.`),
        result.points_awarded > 0 ? 'success' : 'info'
      );
    } catch (err: any) {
      showToast(err?.message || (isEn ? 'Unable to submit this quiz.' : 'Impossible de valider ce quiz.'), 'error');
    } finally {
      setQuizSubmitting(null);
    }
  };

  const handleDigitChange = (index: number, rawValue: string) => {
    const digit = rawValue.replace(/\D/g, '').slice(-1);
    setSurpriseError(null);
    setSecretDigits((prev) => {
      const next: [string, string, string, string] = [...prev] as [string, string, string, string];
      next[index] = digit;
      return next;
    });
    if (digit && index < 3) {
      digitInputRefs.current[index + 1]?.focus();
    }
  };

  const handleDigitKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !secretDigits[index] && index > 0) {
      digitInputRefs.current[index - 1]?.focus();
    }
  };

  const handleDigitPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 4);
    if (!pasted) return;
    e.preventDefault();
    setSurpriseError(null);
    const next: [string, string, string, string] = [
      pasted[0] || '',
      pasted[1] || '',
      pasted[2] || '',
      pasted[3] || '',
    ];
    setSecretDigits(next);
    const focusIdx = Math.min(3, pasted.length);
    digitInputRefs.current[focusIdx]?.focus();
  };

  const handleUnlockSurprise = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = secretDigits.join('');
    if (!/^\d{4}$/.test(code)) {
      setSurpriseError(
        isEn
          ? 'Please enter all 4 digits of the secret code.'
          : 'Veuillez saisir les 4 chiffres du code secret.'
      );
      return;
    }
    setUnlockingSurprise(true);
    setSurpriseError(null);
    try {
      const res = await apiFetchJson<{
        success: boolean;
        surprise: {
          id: string;
          title: string;
          natureLabel: string;
          coverUrl: string;
          rewardTitle: string;
          rewardSubtitle: string;
          unlocked: boolean;
          unlockedAt: string;
        };
      }>('/api/member/loyalty/surprises/unlock', {
        method: 'POST',
        body: JSON.stringify({ code }),
      });
      if (res?.surprise) {
        setRecentlyUnlocked((prev) => ({
          ...prev,
          [res.surprise.id]: {
            rewardTitle: res.surprise.rewardTitle,
            rewardSubtitle: res.surprise.rewardSubtitle,
            coverUrl: res.surprise.coverUrl,
            unlockedAt: res.surprise.unlockedAt,
          },
        }));
        setSecretDigits(['', '', '', '']);
        await loadDashboard();
        showToast(res.surprise.rewardTitle || (isEn ? 'Surprise unlocked.' : 'Surprise dévoilée.'), 'success');
      }
    } catch (err: any) {
      const message =
        err?.message ||
        (isEn
          ? 'Incorrect secret code. Check the clues hidden in our videos.'
          : 'Code secret incorrect. Vérifiez les indices dans nos vidéos.');
      setSurpriseError(message);
    } finally {
      setUnlockingSurprise(false);
    }
  };

  const handleClaimFlashSale = async (offerId: string) => {
    setClaimingFlashId(offerId);
    try {
      const res = await apiFetchJson<{
        success: boolean;
        alreadyClaimed?: boolean;
        claim?: { claimCode: string };
        remainingStock?: number | null;
      }>(`/api/member/loyalty/flash-sales/${encodeURIComponent(offerId)}/claim`, {
        method: 'POST',
      });
      await loadDashboard();
      const code = res?.claim?.claimCode;
      showToast(
        code
          ? isEn
            ? `Flash ticket reserved (${code}).`
            : `Billet réservé avec succès (${code}).`
          : isEn
            ? 'Flash offer reserved.'
            : 'Offre vente flash réservée.',
        'success'
      );
    } catch (err: any) {
      showToast(
        err?.message ||
          (isEn ? 'Unable to reserve this flash sale.' : 'Impossible de réserver cette vente flash.'),
        'error'
      );
    } finally {
      setClaimingFlashId(null);
    }
  };

  const formatDate = (value?: string | null): string => {
    if (!value) return '';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString(isEn ? 'en-US' : 'fr-FR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  };

  const referralCode =
    data?.profile?.referralCode ||
    currentUser?.referralCode ||
    (currentUser ? generateReferralCode(currentUser) : '');
  const referralUrl =
    typeof window !== 'undefined' && referralCode
      ? `${window.location.origin}/?ref=${encodeURIComponent(referralCode)}`
      : '';

  const handleCopyCode = async () => {
    if (!referralCode) return;
    try {
      await navigator.clipboard.writeText(referralCode);
      setCopiedCode(true);
      showToast(isEn ? 'Referral code copied.' : 'Code de parrainage copié.', 'success');
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      showToast(referralCode, 'info');
    }
  };

  const handleCopyLink = async () => {
    if (!referralUrl) return;
    try {
      await navigator.clipboard.writeText(referralUrl);
      setCopiedLink(true);
      showToast(isEn ? 'Invitation link copied.' : 'Lien de parrainage copié.', 'success');
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      showToast(referralUrl, 'info');
    }
  };

  const handleShareReferral = async () => {
    if (!referralUrl) return;
    try {
      if (navigator.share) {
        await navigator.share({
          title: 'LUMAREEL CO. — Parrainage',
          text: isEn
            ? `Join LUMAREEL CO. with my referral code ${referralCode}.`
            : `Rejoignez LUMAREEL CO. avec mon code de parrainage ${referralCode}.`,
          url: referralUrl,
        });
      } else {
        await handleCopyLink();
      }
    } catch {
      // cancelled by user
    }
  };

  const effectiveChallenges = useMemo(() => data?.challenges ?? [], [data?.challenges]);

  const activeFlashSales = useMemo(() => {
    const nowMs = Date.now();
    return (data?.flashSales ?? []).filter((item) => !item.endsAt || new Date(item.endsAt).getTime() >= nowMs);
  }, [data?.flashSales]);

  const activeChallengesCount = useMemo(
    () => effectiveChallenges.filter((c) => c.status === 'active').length,
    [effectiveChallenges]
  );

  const surprises = data?.surprises ?? [];
  const referrals = data?.referrals || [];

  const getReferralStatusMeta = (status: LoyaltyReferral['status']) => {
    switch (status) {
      case 'validated':
        return {
          label: isEn ? 'Validated' : 'Validé',
          className: 'text-black dark:text-white',
        };
      case 'verifying':
        return {
          label: isEn ? 'Under review' : 'En vérification',
          className: 'text-black/75 dark:text-white/75',
        };
      case 'rejected':
        return {
          label: isEn ? 'Declined' : 'Refusé',
          className: 'text-black/45 dark:text-white/45 line-through',
        };
      case 'pending':
      default:
        return {
          label: isEn ? 'Pending' : 'En attente',
          className: 'text-black/55 dark:text-white/55',
        };
    }
  };

  // ÉTAT DÉCONNECTÉ
  if (!currentUser) {
    return (
      <div className="min-h-[calc(100dvh-7.5rem)] md:min-h-[calc(100dvh-5rem)] w-full bg-[#FBFBFD] text-[#111111] dark:bg-[#050505] dark:text-white flex items-center justify-center px-5 py-16 font-agrandir-regular">
        <div className="max-w-md w-full text-center space-y-5">
          <div className="w-12 h-12 rounded-lg border border-black/15 dark:border-white/15 flex items-center justify-center mx-auto">
            <Gift className="w-5 h-5 opacity-75" strokeWidth={1.6} />
          </div>
          <div className="space-y-2">
            <p className="text-[10px] uppercase tracking-[0.22em] text-black/45 dark:text-white/45">
              LUMAREEL CO.
            </p>
            <h1 className="font-agrandir-extrabold text-3xl tracking-tight">
              {isEn ? 'Gift Points & Referrals' : 'Gift Points & Parrainage'}
            </h1>
            <p className="text-sm text-black/55 dark:text-white/55 leading-relaxed">
              {isEn
                ? 'Sign in to view your Gift Points balance, discover challenges, invite friends, and access surprises and flash sales.'
                : 'Connectez-vous pour consulter votre solde de Gift Points, découvrir les défis, parrainer vos proches et accéder aux surprises et ventes flash.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setIsAuthModalOpen(true)}
            className="w-full min-h-[46px] px-6 rounded-md bg-[#111111] text-white dark:bg-white dark:text-black font-agrandir-extrabold text-xs uppercase tracking-[0.12em] cursor-pointer hover:opacity-90 transition-opacity"
          >
            {isEn ? 'Sign in / Create account' : 'Se connecter / Créer un compte'}
          </button>
        </div>
      </div>
    );
  }

  const balance = data?.balance ?? 0;

  const gridCards: Array<{
    id: Exclude<LoyaltySection, 'hub'>;
    title: string;
    subtitle: string;
    icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
    meta?: string;
    badgeCount?: number;
  }> = [
    {
      id: 'challenges',
      title: isEn ? 'Challenges' : 'Défis',
      subtitle: isEn ? 'Earn Gift Points' : 'Gagner des Gift Points',
      icon: Target,
      meta:
        activeChallengesCount > 0
          ? `${activeChallengesCount} ${isEn ? 'active' : activeChallengesCount > 1 ? 'actifs' : 'actif'}`
          : undefined,
      badgeCount: noveltyBadges.challenges,
    },
    {
      id: 'referral',
      title: isEn ? 'Referrals' : 'Parrainage',
      subtitle: isEn ? 'Invite your friends' : 'Inviter vos proches',
      icon: Users,
      meta:
        referrals.length > 0
          ? `${referrals.length} ${isEn ? 'invited' : referrals.length > 1 ? 'invités' : 'invité'}`
          : undefined,
    },
    {
      id: 'surprises',
      title: isEn ? 'Surprises' : 'Surprises',
      subtitle: isEn ? 'Gifts & member perks' : 'Cadeaux & avantages',
      icon: Gift,
      meta:
        surprises.length > 0
          ? `${surprises.length} ${isEn ? 'available' : surprises.length > 1 ? 'disponibles' : 'disponible'}`
          : undefined,
      badgeCount: noveltyBadges.surprises,
    },
    {
      id: 'flash_sales',
      title: isEn ? 'Flash Sales' : 'Ventes flash',
      subtitle: isEn ? 'Limited-time offers' : 'Offres ponctuelles',
      icon: Zap,
      meta:
        activeFlashSales.length > 0
          ? `${activeFlashSales.length} ${isEn ? 'live' : activeFlashSales.length > 1 ? 'actives' : 'active'}`
          : undefined,
      badgeCount: noveltyBadges.flash_sales,
    },
  ];

  return (
    <div className="min-h-screen w-full bg-[#FBFBFD] text-[#111111] dark:bg-[#050505] dark:text-white pt-8 sm:pt-12 pb-28 sm:pb-20 px-4 sm:px-6 lg:px-10 font-agrandir-regular transition-colors duration-200">
      <div className="max-w-3xl mx-auto space-y-8">
        {/* VUE PRINCIPALE : SOLDE + GRILLE 2×2 CARRÉE */}
        {activeSection === 'hub' && (
          <>
            <header className="pb-7 border-b border-black/10 dark:border-white/10 space-y-5">
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-[11px] uppercase tracking-[0.2em] text-black/45 dark:text-white/45 font-agrandir-semibold">
                    {isEn ? 'Gift Points' : 'Gift Points'}
                  </p>
                  <div className="flex items-baseline gap-2.5">
                    <span className="font-agrandir-extrabold text-5xl sm:text-6xl tracking-tight tabular-nums">
                      {loading && !data ? '—' : balance.toLocaleString('fr-FR')}
                    </span>
                    <span className="text-sm font-agrandir-semibold text-black/45 dark:text-white/45">
                      GP
                    </span>
                  </div>
                </div>

                {isSuperAdmin && (
                  <button
                    type="button"
                    onClick={() => openAdminSection('loyalty')}
                    className="min-h-[36px] px-3.5 rounded-md border border-black/15 dark:border-white/15 hover:border-black dark:hover:border-white text-[11px] font-agrandir-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                  >
                    <Shield className="w-3.5 h-3.5" strokeWidth={1.6} />
                    <span>{isEn ? 'Admin' : 'Gérer'}</span>
                  </button>
                )}
              </div>

              <p className="text-xs text-black/55 dark:text-white/55 leading-relaxed max-w-lg">
                {isEn
                  ? 'Accumulate Gift Points through validated challenges and referrals on LUMAREEL CO.'
                  : 'Cumulez vos Gift Points au fil des défis et parrainages validés sur LUMAREEL CO.'}
              </p>

              {/* CODE DE PARRAINAGE PERSONNEL AFFICHÉ DIRECTEMENT DANS GIFT */}
              {referralCode && (
                <div className="rounded-md border border-black/15 dark:border-white/15 bg-white dark:bg-[#0A0A0A] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[10px] uppercase tracking-[0.18em] text-black/45 dark:text-white/45 font-agrandir-semibold">
                      {isEn ? 'Your referral code' : 'Votre code de parrainage'}
                    </p>
                    <p className="mt-0.5 font-mono text-base sm:text-lg font-agrandir-extrabold tracking-[0.14em] text-black dark:text-white truncate">
                      {referralCode}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleCopyCode()}
                      className="min-h-[34px] px-3 rounded-md bg-black text-white dark:bg-white dark:text-black text-[11px] font-agrandir-extrabold inline-flex items-center gap-1.5 hover:opacity-85 transition-opacity cursor-pointer"
                    >
                      {copiedCode ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {copiedCode
                          ? isEn
                            ? 'Copied'
                            : 'Copié'
                          : isEn
                            ? 'Copy'
                            : 'Copier'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleShareReferral()}
                      className="min-h-[34px] px-3 rounded-md border border-black/20 dark:border-white/20 hover:border-black dark:hover:border-white text-[11px] font-agrandir-semibold text-black dark:text-white inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Share2 className="w-3.5 h-3.5" strokeWidth={1.6} />
                      <span>
                        {copiedLink
                          ? isEn
                            ? 'Link copied'
                            : 'Lien copié'
                          : isEn
                            ? 'Share'
                            : 'Partager'}
                      </span>
                    </button>
                  </div>
                </div>
              )}
            </header>

            {/* GRILLE 2×2 DE CARTES CARRÉES : DÉFIS | PARRAINAGE / SURPRISES | VENTES FLASH */}
            <section aria-label="Rubriques Gift Points et Parrainage">
              <div className="grid grid-cols-2 gap-3.5 sm:gap-5">
                {gridCards.map((card) => {
                  const Icon = card.icon;
                  return (
                    <button
                      key={card.id}
                      type="button"
                      onClick={() => openSection(card.id)}
                      className="group aspect-square w-full rounded-lg border border-black/12 dark:border-white/12 bg-white dark:bg-[#0B0B0B] hover:border-black dark:hover:border-white p-4 sm:p-6 flex flex-col justify-between text-left transition-all duration-150 active:scale-[0.985] cursor-pointer"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-md border border-black/10 dark:border-white/12 flex items-center justify-center text-[#111111] dark:text-white group-hover:bg-[#111111] group-hover:text-white dark:group-hover:bg-white dark:group-hover:text-black transition-colors">
                          <Icon className="w-4 h-4 sm:w-[18px] sm:h-[18px]" strokeWidth={1.6} />
                        </div>
                        <div className="flex items-center gap-1.5">
                          {card.badgeCount && card.badgeCount > 0 ? (
                            <span
                              className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#111111] text-white dark:bg-white dark:text-black text-[10px] font-agrandir-extrabold inline-flex items-center justify-center tabular-nums"
                              aria-label={`${card.badgeCount} nouveauté${card.badgeCount > 1 ? 's' : ''}`}
                            >
                              {card.badgeCount > 99 ? '99+' : card.badgeCount}
                            </span>
                          ) : (
                            card.meta && (
                              <span className="text-[10px] sm:text-[11px] font-agrandir-semibold text-black/50 dark:text-white/50 tabular-nums text-right">
                                {card.meta}
                              </span>
                            )
                          )}
                        </div>
                      </div>

                      <div className="space-y-1">
                        <h2 className="font-agrandir-extrabold text-base sm:text-xl tracking-tight text-[#111111] dark:text-white uppercase">
                          {card.title}
                        </h2>
                        <p className="text-[11px] sm:text-xs text-black/50 dark:text-white/50 leading-snug line-clamp-2">
                          {card.subtitle}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          </>
        )}

        {/* SOUS-RUBRIQUE A : DÉFIS */}
        {activeSection === 'challenges' && (
          <div className="space-y-8">
            <header className="pb-6 border-b border-black/10 dark:border-white/10 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => openSection('hub')}
                  className="inline-flex items-center gap-2 text-xs font-agrandir-semibold text-black/60 dark:text-white/60 hover:text-black dark:hover:text-white transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" strokeWidth={1.7} />
                  <span>Gift Points</span>
                </button>
                <span className="text-xs font-agrandir-extrabold tabular-nums">
                  {balance.toLocaleString('fr-FR')} GP
                </span>
              </div>
              <div className="space-y-1">
                <h1 className="font-agrandir-extrabold text-2xl sm:text-3xl tracking-tight">
                  {isEn ? 'Challenges' : 'Défis'}
                </h1>
                <p className="text-xs sm:text-sm text-black/55 dark:text-white/55">
                  {isEn
                    ? 'Complete active conditions to earn Gift Points after validation.'
                    : 'Découvrez les défis en cours et les conditions pour obtenir des Gift Points après validation.'}
                </p>
              </div>
            </header>

            {loading && !data ? (
              <div className="py-12 flex items-center justify-center gap-2 text-xs text-black/50 dark:text-white/50">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{isEn ? 'Loading challenges…' : 'Chargement des défis…'}</span>
              </div>
            ) : (
              <div className="space-y-8">
                {/* Défis configurés depuis l'administration */}
                <section className="space-y-3">
                  <h2 className="text-[11px] uppercase tracking-[0.16em] font-agrandir-semibold text-black/45 dark:text-white/45">
                    {isEn ? 'Available challenges' : 'Défis disponibles'}
                  </h2>

                  {!effectiveChallenges.length ? (
                    <div className="py-10 border-t border-b border-black/10 dark:border-white/10 space-y-2">
                      <p className="text-sm font-agrandir-semibold">
                        {isEn
                          ? 'No challenges available right now'
                          : 'Aucun défi disponible pour le moment'}
                      </p>
                      <p className="text-xs text-black/50 dark:text-white/50">
                        {isEn
                          ? 'New challenges published by LUMAREEL CO. will appear here automatically.'
                          : 'Les nouveaux défis publiés par LUMAREEL CO. apparaîtront automatiquement ici.'}
                      </p>
                    </div>
                  ) : (
                    <div className="divide-y divide-black/10 dark:divide-white/10 border-t border-b border-black/10 dark:border-white/10">
                      {effectiveChallenges.map((challenge) => {
                        const isEnded = challenge.status === 'ended';
                        const isValidated = challenge.userValidationStatus === 'validated';
                        const isPendingValidation = challenge.userValidationStatus === 'pending';
                        const isQuiz = challenge.challengeType === 'quiz';
                        const hasAttempted = Boolean(challenge.userValidationStatus) || Boolean(quizResults[challenge.id]);

                        return (
                          <article key={challenge.id} className="py-5 space-y-3">
                            <div className="flex items-start justify-between gap-4">
                              <div className="space-y-1 min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <h3 className="font-agrandir-extrabold text-base">
                                    {challenge.title}
                                  </h3>
                                  <span
                                    className={`text-[10px] uppercase tracking-wider font-agrandir-semibold px-2 py-0.5 rounded border ${
                                      isValidated
                                        ? 'border-black bg-black text-white dark:border-white dark:bg-white dark:text-black'
                                        : isEnded
                                          ? 'border-black/15 dark:border-white/15 text-black/45 dark:text-white/45'
                                          : 'border-black/20 dark:border-white/20 text-[#111111] dark:text-white'
                                    }`}
                                  >
                                    {isValidated
                                      ? isEn
                                        ? 'Validated'
                                        : 'Validé'
                                      : isPendingValidation
                                        ? isEn
                                          ? 'In review'
                                          : 'En vérification'
                                        : isEnded
                                          ? isEn
                                            ? 'Ended'
                                            : 'Terminé'
                                          : isEn
                                            ? 'Active'
                                            : 'Actif'}
                                  </span>
                                </div>
                                {challenge.description && (
                                  <p className="text-xs sm:text-sm text-black/60 dark:text-white/60 leading-relaxed">
                                    {challenge.description}
                                  </p>
                                )}
                              </div>

                              <span className="font-agrandir-extrabold text-sm sm:text-base tabular-nums shrink-0">
                                +{challenge.points.toLocaleString('fr-FR')} GP
                              </span>
                            </div>

                            {isQuiz && challenge.quizQuestions && challenge.quizQuestions.length > 0 && (
                              <div className="space-y-4 border border-black/10 dark:border-white/15 p-3 sm:p-4">
                                <div className="flex items-center justify-between gap-3">
                                  <span className="text-[10px] uppercase tracking-[0.16em] text-black/50 dark:text-white/50">Quiz</span>
                                  <span className="text-[10px] text-black/45 dark:text-white/45">Réussite : {challenge.passingScore || 70}%</span>
                                </div>
                                {challenge.quizQuestions.map((question, questionIndex) => (
                                  <fieldset key={question.id} className="space-y-2">
                                    <legend className="text-xs sm:text-sm font-agrandir-semibold">{questionIndex + 1}. {question.question}</legend>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                      {question.options.map((option) => (
                                        <label key={option.id} className={`flex items-center gap-2 border px-3 py-2 text-xs cursor-pointer transition-colors ${quizAnswers[challenge.id]?.[question.id] === option.id ? 'border-black bg-black/[0.04] dark:border-white dark:bg-white/[0.08]' : 'border-black/10 dark:border-white/15'}`}>
                                          <input
                                            type="radio"
                                            name={`quiz-${challenge.id}-${question.id}`}
                                            value={option.id}
                                            disabled={hasAttempted || isEnded}
                                            checked={quizAnswers[challenge.id]?.[question.id] === option.id}
                                            onChange={() => setQuizAnswers((prev) => ({ ...prev, [challenge.id]: { ...(prev[challenge.id] || {}), [question.id]: option.id } }))}
                                          />
                                          <span>{option.text}</span>
                                        </label>
                                      ))}
                                    </div>
                                  </fieldset>
                                ))}
                                {hasAttempted ? (
                                  <p className="text-xs text-black/60 dark:text-white/60">
                                    {isEn ? 'Attempt recorded.' : 'Tentative déjà enregistrée.'}
                                    {typeof challenge.userScore === 'number' ? ` Score : ${challenge.userScore}%.` : ''}
                                    {challenge.userValidationStatus === 'validated' ? (isEn ? ' Points awarded.' : ' Points attribués.') : ''}
                                  </p>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={quizSubmitting === challenge.id || isEnded}
                                    onClick={() => void submitQuiz(challenge)}
                                    className="w-full bg-black text-white dark:bg-white dark:text-black px-4 py-3 text-xs font-agrandir-extrabold uppercase tracking-wider disabled:opacity-40"
                                  >
                                    {quizSubmitting === challenge.id ? (isEn ? 'Submitting…' : 'Validation…') : (isEn ? 'Submit my answers' : 'Valider mes réponses')}
                                  </button>
                                )}
                              </div>
                            )}

                            {challenge.conditions && (
                              <div className="text-xs text-black/65 dark:text-white/65 border-l-2 border-black/15 dark:border-white/15 pl-3">
                                <span className="font-agrandir-semibold">
                                  {isEn ? 'Conditions: ' : 'Conditions : '}
                                </span>
                                <span>{challenge.conditions}</span>
                              </div>
                            )}

                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-black/45 dark:text-white/45">
                              <span>
                                {challenge.validationMode === 'automatic'
                                  ? isEn
                                    ? 'Automatic server validation'
                                    : 'Validation automatique après réalisation'
                                  : isEn
                                    ? 'Validated by LUMAREEL CO.'
                                    : 'Validation par LUMAREEL CO.'}
                              </span>
                              {challenge.endsAt && (
                                <span className="inline-flex items-center gap-1">
                                  <Calendar className="w-3 h-3" strokeWidth={1.6} />
                                  <span>
                                    {isEn ? 'Until ' : 'Jusqu’au '}
                                    {formatDate(challenge.endsAt)}
                                  </span>
                                </span>
                              )}
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </section>

                {/* Règles actives du système d'attribution (si configurées) */}
                {data?.rules && data.rules.length > 0 && (
                  <section className="space-y-3">
                    <h2 className="text-[11px] uppercase tracking-[0.16em] font-agrandir-semibold text-black/45 dark:text-white/45">
                      {isEn ? 'Active earning conditions' : 'Mécanismes d’attribution actifs'}
                    </h2>
                    <div className="divide-y divide-black/10 dark:divide-white/10 border-t border-b border-black/10 dark:border-white/10">
                      {data.rules.map((rule) => (
                        <div
                          key={rule.key}
                          className="py-4 flex items-start justify-between gap-4"
                        >
                          <div className="space-y-0.5 min-w-0">
                            <p className="text-sm font-agrandir-semibold">{rule.label}</p>
                            {rule.description && (
                              <p className="text-xs text-black/50 dark:text-white/50 leading-relaxed">
                                {rule.description}
                              </p>
                            )}
                          </div>
                          <span className="font-agrandir-extrabold text-xs sm:text-sm tabular-nums shrink-0">
                            +{rule.points.toLocaleString('fr-FR')} GP
                          </span>
                        </div>
                      ))}
                    </div>
                  </section>
                )}
              </div>
            )}
          </div>
        )}

        {/* SOUS-RUBRIQUE B : PARRAINAGE */}
        {activeSection === 'referral' && (
          <div className="space-y-8">
            <header className="pb-6 border-b border-black/10 dark:border-white/10 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => openSection('hub')}
                  className="inline-flex items-center gap-2 text-xs font-agrandir-semibold text-black/60 dark:text-white/60 hover:text-black dark:hover:text-white transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" strokeWidth={1.7} />
                  <span>Gift Points</span>
                </button>
                <span className="text-xs font-agrandir-extrabold tabular-nums">
                  {balance.toLocaleString('fr-FR')} GP
                </span>
              </div>
              <div className="space-y-1">
                <h1 className="font-agrandir-extrabold text-2xl sm:text-3xl tracking-tight">
                  {isEn ? 'Referrals' : 'Parrainage'}
                </h1>
                <p className="text-xs sm:text-sm text-black/55 dark:text-white/55">
                  {data?.referralRulePoints
                    ? isEn
                      ? `Invite your friends to join LUMAREEL CO. and earn +${data.referralRulePoints} Gift Points per validated referral.`
                      : `Invitez vos proches à rejoindre LUMAREEL CO. et gagnez +${data.referralRulePoints} Gift Points par parrainage validé.`
                    : isEn
                      ? 'Invite your friends to join LUMAREEL CO. using your personal code.'
                      : 'Invitez vos proches à rejoindre LUMAREEL CO. grâce à votre code personnel.'}
                </p>
              </div>
            </header>

            {/* CODE PERSONNEL & PARTAGE */}
            {referralCode && (
              <section className="rounded-lg border border-black/12 dark:border-white/12 bg-white dark:bg-[#0B0B0B] p-5 space-y-4">
                <div className="space-y-1">
                  <p className="text-[11px] uppercase tracking-[0.16em] text-black/45 dark:text-white/45 font-agrandir-semibold">
                    {isEn ? 'Your personal referral code' : 'Votre code de parrainage'}
                  </p>
                  <p className="font-mono text-lg sm:text-xl font-agrandir-extrabold tracking-wider">
                    {referralCode}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => void handleCopyCode()}
                    className="min-h-[40px] px-4 rounded-md bg-[#111111] text-white dark:bg-white dark:text-black text-xs font-agrandir-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedCode ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {copiedCode
                        ? isEn
                          ? 'Code copied'
                          : 'Code copié'
                        : isEn
                          ? 'Copy code'
                          : 'Copier le code'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleShareReferral()}
                    className="min-h-[40px] px-4 rounded-md border border-black/15 dark:border-white/15 hover:border-black dark:hover:border-white text-xs font-agrandir-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Share2 className="w-3.5 h-3.5" strokeWidth={1.6} />
                    <span>
                      {copiedLink
                        ? isEn
                          ? 'Link copied'
                          : 'Lien copié'
                        : isEn
                          ? 'Share invitation'
                          : 'Partager'}
                    </span>
                  </button>
                </div>
              </section>
            )}

            {/* LISTE DES FILLEULS & STATUTS */}
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-4">
                <h2 className="text-[11px] uppercase tracking-[0.16em] font-agrandir-semibold text-black/45 dark:text-white/45">
                  {isEn ? 'Invited friends' : 'Vos filleuls'}
                </h2>
                <span className="text-xs text-black/55 dark:text-white/55 tabular-nums">
                  {referrals.length}{' '}
                  {isEn
                    ? referrals.length > 1
                      ? 'people invited'
                      : 'person invited'
                    : referrals.length > 1
                      ? 'personnes invitées'
                      : 'personne invitée'}
                </span>
              </div>

              {referrals.length === 0 ? (
                <div className="py-10 border-t border-b border-black/10 dark:border-white/10 space-y-2">
                  <p className="text-sm font-agrandir-semibold">
                    {isEn ? 'No referrals yet' : 'Aucun filleul enregistré pour le moment'}
                  </p>
                  <p className="text-xs text-black/50 dark:text-white/50">
                    {isEn
                      ? 'Share your code above. Your invited friends and their verification status will appear here.'
                      : 'Partagez votre code ci-dessus. Vos proches inscrits et le statut de chaque parrainage apparaîtront ici.'}
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-black/10 dark:divide-white/10 border-t border-b border-black/10 dark:border-white/10">
                  {referrals.map((ref) => {
                    const statusMeta = getReferralStatusMeta(ref.status);
                    return (
                      <div
                        key={ref.id}
                        className="py-4 flex items-center justify-between gap-4"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <p className="text-sm font-agrandir-semibold truncate">
                            {ref.refereeName}
                          </p>
                          <p className="text-xs text-black/50 dark:text-white/50">
                            {formatDate(ref.createdAt)}
                          </p>
                        </div>

                        <div className="text-right shrink-0 space-y-0.5">
                          <p className={`text-xs font-agrandir-semibold ${statusMeta.className}`}>
                            {statusMeta.label}
                          </p>
                          {ref.status === 'validated' && ref.rewardPoints > 0 && (
                            <p className="text-[11px] font-agrandir-extrabold tabular-nums">
                              +{ref.rewardPoints.toLocaleString('fr-FR')} GP
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {/* SOUS-RUBRIQUE C : SURPRISES */}
        {activeSection === 'surprises' && (() => {
          const secretSurprises = surprises.filter((s) => s.requiresSecretCode);
          const regularSurprises = surprises.filter((s) => !s.requiresSecretCode);
          const unlockedSecretSurprises = secretSurprises.filter(
            (s) => s.unlocked || Boolean(recentlyUnlocked[s.id])
          );
          const lockedSecretSurprises = secretSurprises.filter(
            (s) => !s.unlocked && !recentlyUnlocked[s.id]
          );

          return (
            <div className="space-y-8">
              <header className="pb-6 border-b border-black/10 dark:border-white/10 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => openSection('hub')}
                    className="inline-flex items-center gap-2 text-xs font-agrandir-semibold text-black/60 dark:text-white/60 hover:text-black dark:hover:text-white transition-colors cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" strokeWidth={1.7} />
                    <span>Gift Points</span>
                  </button>
                  <span className="text-xs font-agrandir-extrabold tabular-nums">
                    {balance.toLocaleString('fr-FR')} GP
                  </span>
                </div>
                <div className="space-y-1">
                  <h1 className="font-agrandir-extrabold text-2xl sm:text-3xl tracking-tight">
                    Surprises
                  </h1>
                  <p className="text-xs sm:text-sm text-black/55 dark:text-white/55">
                    {isEn
                      ? 'Enter the 4-digit secret code hidden in our videos to reveal your LUMAREEL surprise.'
                      : 'Saisissez le code secret à 4 chiffres caché dans nos vidéos pour dévoiler votre surprise LUMAREEL.'}
                  </p>
                </div>
              </header>

              {loading && !data ? (
                <div className="py-12 flex items-center justify-center gap-2 text-xs text-black/50 dark:text-white/50">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{isEn ? 'Loading surprises…' : 'Chargement des surprises…'}</span>
                </div>
              ) : surprises.length === 0 ? (
                <div className="py-12 border-t border-b border-black/10 dark:border-white/10 space-y-2">
                  <p className="text-sm font-agrandir-semibold">
                    {isEn
                      ? 'No surprises published at the moment'
                      : 'Aucune surprise publiée pour le moment'}
                  </p>
                  <p className="text-xs text-black/50 dark:text-white/50">
                    {isEn
                      ? 'Published surprises and special advantages from LUMAREEL CO. will appear here.'
                      : 'Les prochaines surprises et attentions publiées par LUMAREEL CO. apparaîtront ici.'}
                  </p>
                </div>
              ) : (
                <div className="space-y-6">
                  {/* JEU DU CODE SECRET À 4 CHIFFRES */}
                  {secretSurprises.length > 0 && (
                    <section className="rounded-lg border border-black/15 dark:border-white/15 bg-white dark:bg-[#0B0B0B] p-5 sm:p-7 space-y-6">
                      <div className="flex items-start justify-between gap-4">
                        <div className="space-y-1.5">
                          <p className="text-[10px] uppercase tracking-[0.2em] font-agrandir-semibold text-black/45 dark:text-white/45 inline-flex items-center gap-1.5">
                            <KeyRound className="w-3.5 h-3.5" strokeWidth={1.7} />
                            <span>{isEn ? 'Secret code · 4 digits' : 'Code secret · 4 chiffres'}</span>
                          </p>
                          <h2 className="font-agrandir-extrabold text-xl sm:text-2xl tracking-tight">
                            {isEn ? 'Enter the secret code' : 'Saisir le code secret'}
                          </h2>
                          <p className="text-xs sm:text-sm text-black/55 dark:text-white/55 leading-relaxed max-w-lg">
                            {lockedSecretSurprises[0]?.description ||
                              (isEn
                                ? 'Find the 4-digit clues hidden in our LUMAREEL videos and enter them below to reveal your gift.'
                                : 'Retrouvez les indices cachés dans nos vidéos LUMAREEL et entrez le code à 4 chiffres ci-dessous pour dévoiler votre cadeau.')}
                          </p>
                        </div>
                        <div className="w-10 h-10 rounded-md border border-black/15 dark:border-white/15 flex items-center justify-center shrink-0">
                          {lockedSecretSurprises.length === 0 ? (
                            <Unlock className="w-4 h-4" strokeWidth={1.7} />
                          ) : (
                            <Lock className="w-4 h-4" strokeWidth={1.7} />
                          )}
                        </div>
                      </div>

                      <form onSubmit={handleUnlockSurprise} className="space-y-4">
                        <div className="grid grid-cols-4 gap-3 max-w-xs">
                          {[0, 1, 2, 3].map((idx) => (
                            <input
                              key={idx}
                              ref={(el) => {
                                digitInputRefs.current[idx] = el;
                              }}
                              type="text"
                              inputMode="numeric"
                              autoComplete="one-time-code"
                              maxLength={1}
                              aria-label={`${isEn ? 'Digit' : 'Chiffre'} ${idx + 1}`}
                              value={secretDigits[idx]}
                              onChange={(e) => handleDigitChange(idx, e.target.value)}
                              onKeyDown={(e) => handleDigitKeyDown(idx, e)}
                              onPaste={idx === 0 ? handleDigitPaste : undefined}
                              placeholder="•"
                              className="h-14 sm:h-16 w-full rounded-md border border-black/25 dark:border-white/25 bg-[#FBFBFD] dark:bg-[#050505] text-center font-mono text-2xl sm:text-3xl font-agrandir-extrabold tracking-widest text-[#111111] dark:text-white placeholder:text-black/20 dark:placeholder:text-white/20 focus:border-black dark:focus:border-white focus:outline-none transition-colors"
                            />
                          ))}
                        </div>

                        {surpriseError && (
                          <p className="text-xs font-agrandir-semibold text-[#111111] dark:text-white border-l-2 border-black dark:border-white pl-3">
                            {surpriseError}
                          </p>
                        )}

                        <div className="flex flex-wrap items-center gap-3">
                          <button
                            type="submit"
                            disabled={unlockingSurprise || secretDigits.some((d) => !d)}
                            className="min-h-[44px] px-6 rounded-md bg-[#111111] text-white dark:bg-white dark:text-black text-xs font-agrandir-extrabold uppercase tracking-[0.14em] inline-flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-40 transition-opacity cursor-pointer"
                          >
                            {unlockingSurprise ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                <span>{isEn ? 'Checking…' : 'Vérification…'}</span>
                              </>
                            ) : (
                              <span>{isEn ? 'Reveal the surprise' : 'Dévoiler la surprise'}</span>
                            )}
                          </button>
                          {lockedSecretSurprises[0]?.conditions && (
                            <span className="text-[11px] text-black/45 dark:text-white/45">
                              {lockedSecretSurprises[0].conditions}
                            </span>
                          )}
                        </div>
                      </form>
                    </section>
                  )}

                  {/* SURPRISE VERROUILLÉE EN ATTENTE DU CODE */}
                  {lockedSecretSurprises.length > 0 && (
                    <section className="space-y-3">
                      <h2 className="text-[11px] uppercase tracking-[0.16em] font-agrandir-semibold text-black/45 dark:text-white/45">
                        {isEn ? 'Locked surprise' : 'Surprise à dévoiler'}
                      </h2>
                      <div className="space-y-3">
                        {lockedSecretSurprises.map((item) => (
                          <article
                            key={item.id}
                            className="rounded-lg border border-dashed border-black/25 dark:border-white/25 bg-white dark:bg-[#0B0B0B] p-5 flex items-center justify-between gap-4"
                          >
                            <div className="space-y-1.5 min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="inline-flex items-center gap-1 text-[10px] uppercase tracking-[0.16em] font-agrandir-semibold px-2 py-0.5 rounded border border-black/20 dark:border-white/20">
                                  <Lock className="w-3 h-3" strokeWidth={1.7} />
                                  <span>{isEn ? 'Locked' : 'Verrouillée'}</span>
                                </span>
                                {item.natureLabel && (
                                  <span className="text-[10px] uppercase tracking-[0.14em] text-black/45 dark:text-white/45">
                                    {item.natureLabel}
                                  </span>
                                )}
                              </div>
                              <h3 className="font-agrandir-extrabold text-base sm:text-lg text-[#111111] dark:text-white">
                                {item.title}
                              </h3>
                              <p className="text-xs text-black/55 dark:text-white/55 leading-relaxed">
                                {isEn
                                  ? 'Gift hidden until the 4-digit secret code is entered above.'
                                  : 'Cadeau masqué jusqu’à la saisie du code secret à 4 chiffres ci-dessus.'}
                              </p>
                            </div>
                            <div className="w-12 h-12 rounded-md border border-black/15 dark:border-white/15 flex items-center justify-center shrink-0">
                              <Gift className="w-5 h-5 opacity-70" strokeWidth={1.6} />
                            </div>
                          </article>
                        ))}
                      </div>
                    </section>
                  )}

                  {/* SURPRISES DÉVOILÉES */}
                  {unlockedSecretSurprises.length > 0 && (
                    <section className="space-y-3">
                      <h2 className="text-[11px] uppercase tracking-[0.16em] font-agrandir-semibold text-black/45 dark:text-white/45">
                        {isEn ? 'Unlocked surprises' : 'Surprises dévoilées'}
                      </h2>
                      <div className="space-y-4">
                        {unlockedSecretSurprises.map((item) => {
                          const localReveal = recentlyUnlocked[item.id];
                          const rewardTitle = localReveal?.rewardTitle || item.rewardTitle || item.title;
                          const rewardSubtitle = localReveal?.rewardSubtitle || item.rewardSubtitle || '';
                          const coverUrl = localReveal?.coverUrl || item.coverUrl;
                          const unlockedAt = localReveal?.unlockedAt || item.unlockedAt;

                          return (
                            <article
                              key={item.id}
                              className="rounded-lg border-2 border-black dark:border-white bg-white dark:bg-[#0B0B0B] overflow-hidden"
                            >
                              {isSafeUrl(coverUrl) && (
                                <div className="aspect-[16/8] w-full bg-black/[0.04] dark:bg-white/[0.04] overflow-hidden border-b border-black/10 dark:border-white/10">
                                  <img
                                    src={coverUrl}
                                    alt={rewardTitle}
                                    className="w-full h-full object-cover"
                                  />
                                </div>
                              )}
                              <div className="p-6 space-y-3">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-[0.18em] font-agrandir-extrabold px-2.5 py-1 rounded bg-[#111111] text-white dark:bg-white dark:text-black">
                                    <Unlock className="w-3 h-3" strokeWidth={2} />
                                    <span>{isEn ? 'Surprise unlocked · LUMAREEL' : 'Surprise débloquée · LUMAREEL'}</span>
                                  </span>
                                  {unlockedAt && (
                                    <span className="text-[11px] text-black/45 dark:text-white/45">
                                      {formatDate(unlockedAt)}
                                    </span>
                                  )}
                                </div>
                                <h3 className="font-agrandir-extrabold text-2xl sm:text-3xl tracking-tight text-[#111111] dark:text-white">
                                  {rewardTitle}
                                </h3>
                                {rewardSubtitle && (
                                  <p className="text-xs sm:text-sm text-black/65 dark:text-white/65 leading-relaxed">
                                    {rewardSubtitle}
                                  </p>
                                )}
                                {item.conditions && (
                                  <p className="pt-2 border-t border-black/10 dark:border-white/10 text-[11px] text-black/50 dark:text-white/50">
                                    {item.conditions}
                                  </p>
                                )}
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    </section>
                  )}

                  {/* AUTRES SURPRISES CLASSIQUES (SANS CODE SECRET) */}
                  {regularSurprises.length > 0 && (
                    <section className="space-y-3">
                      {secretSurprises.length > 0 && (
                        <h2 className="text-[11px] uppercase tracking-[0.16em] font-agrandir-semibold text-black/45 dark:text-white/45">
                          {isEn ? 'Member perks' : 'Avantages membres'}
                        </h2>
                      )}
                      <div className="grid sm:grid-cols-2 gap-4">
                        {regularSurprises.map((item) => (
                          <article
                            key={item.id}
                            className="rounded-lg border border-black/12 dark:border-white/12 bg-white dark:bg-[#0B0B0B] overflow-hidden flex flex-col"
                          >
                            {isSafeUrl(item.coverUrl) && (
                              <div className="aspect-[16/10] w-full bg-black/[0.04] dark:bg-white/[0.04] overflow-hidden">
                                <img
                                  src={item.coverUrl}
                                  alt={item.title}
                                  className="w-full h-full object-cover"
                                />
                              </div>
                            )}
                            <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                              <div className="space-y-2">
                                {item.natureLabel && (
                                  <p className="text-[10px] uppercase tracking-[0.16em] text-black/45 dark:text-white/45 font-agrandir-semibold">
                                    {item.natureLabel}
                                  </p>
                                )}
                                <h2 className="font-agrandir-extrabold text-base sm:text-lg leading-snug">
                                  {item.title}
                                </h2>
                                {item.description && (
                                  <p className="text-xs text-black/60 dark:text-white/60 leading-relaxed">
                                    {item.description}
                                  </p>
                                )}
                              </div>

                              <div className="pt-3 border-t border-black/10 dark:border-white/10 space-y-1 text-[11px] text-black/50 dark:text-white/50">
                                {item.availabilityLabel && (
                                  <p className="font-agrandir-semibold text-[#111111] dark:text-white">
                                    {item.availabilityLabel}
                                  </p>
                                )}
                                {(item.startsAt || item.endsAt) && (
                                  <p>
                                    {item.startsAt ? `${isEn ? 'From ' : 'Du '}${formatDate(item.startsAt)}` : ''}
                                    {item.startsAt && item.endsAt ? ' · ' : ''}
                                    {item.endsAt ? `${isEn ? 'Until ' : 'Jusqu’au '}${formatDate(item.endsAt)}` : ''}
                                  </p>
                                )}
                                {item.conditions && <p>{item.conditions}</p>}
                              </div>
                            </div>
                          </article>
                        ))}
                      </div>
                    </section>
                  )}
                </div>
              )}
            </div>
          );
        })()}

        {/* SOUS-RUBRIQUE D : VENTES FLASH */}
        {activeSection === 'flash_sales' && (
          <div className="space-y-8">
            <header className="pb-6 border-b border-black/10 dark:border-white/10 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => openSection('hub')}
                  className="inline-flex items-center gap-2 text-xs font-agrandir-semibold text-black/60 dark:text-white/60 hover:text-black dark:hover:text-white transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" strokeWidth={1.7} />
                  <span>Gift Points</span>
                </button>
              </div>
              <div className="space-y-1">
                <h1 className="font-agrandir-extrabold text-2xl sm:text-3xl tracking-tight">
                  {isEn ? 'Flash Sales' : 'Ventes flash'}
                </h1>
                <p className="text-xs sm:text-sm text-black/55 dark:text-white/55">
                  {isEn
                    ? 'Time-limited offers currently published by LUMAREEL CO.'
                    : 'Retrouvez les offres ponctuelles actuellement proposées par LUMAREEL CO.'}
                </p>
              </div>
            </header>

            {loading && !data ? (
              <div className="py-12 flex items-center justify-center gap-2 text-xs text-black/50 dark:text-white/50">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{isEn ? 'Loading flash sales…' : 'Chargement des ventes flash…'}</span>
              </div>
            ) : activeFlashSales.length === 0 ? (
              <div className="py-12 border-t border-b border-black/10 dark:border-white/10 space-y-2">
                <p className="text-sm font-agrandir-semibold">
                  {isEn
                    ? 'No active flash sales right now'
                    : 'Aucune vente flash active pour le moment'}
                </p>
                <p className="text-xs text-black/50 dark:text-white/50">
                  {isEn
                    ? 'Active limited-time offers will appear here during their validity period.'
                    : 'Les offres ponctuelles actives apparaîtront ici pendant leur période de validité.'}
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {activeFlashSales.map((offer) => {
                  const linkedEvent = offer.eventId
                    ? events.find((ev) => ev.id === offer.eventId)
                    : undefined;
                  const priceDisplay =
                    offer.priceLabel ||
                    (offer.priceAmount !== null && offer.priceAmount > 0
                      ? `${offer.priceAmount.toLocaleString('fr-FR')} ${offer.currency || 'FCFA'}`
                      : '');
                  const hasExternalAction = !linkedEvent && isSafeUrl(offer.actionUrl);
                  const hasLimitedStock = typeof offer.stockLimit === 'number' && offer.stockLimit > 0;
                  const remaining =
                    typeof offer.remainingStock === 'number'
                      ? offer.remainingStock
                      : hasLimitedStock
                        ? Math.max(0, (offer.stockLimit || 0) - (offer.claimedCount || 0))
                        : null;
                  const isSoldOut = remaining !== null && remaining <= 0 && !offer.userClaimed;

                  return (
                    <article
                      key={offer.id}
                      className="rounded-lg border border-black/12 dark:border-white/12 bg-white dark:bg-[#0B0B0B] overflow-hidden"
                    >
                      <div className="flex flex-col sm:flex-row">
                        {isSafeUrl(offer.coverUrl) && (
                          <div className="sm:w-52 aspect-[16/10] sm:aspect-auto bg-black/[0.04] dark:bg-white/[0.04] shrink-0 overflow-hidden">
                            <img
                              src={offer.coverUrl}
                              alt={offer.title}
                              className="w-full h-full object-cover"
                            />
                          </div>
                        )}

                        <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                          <div className="space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={`text-[10px] uppercase tracking-[0.16em] font-agrandir-semibold px-2 py-0.5 rounded border ${
                                    offer.userClaimed
                                      ? 'border-black bg-black text-white dark:border-white dark:bg-white dark:text-black'
                                      : isSoldOut
                                        ? 'border-black/15 dark:border-white/15 text-black/45 dark:text-white/45'
                                        : 'border-black/20 dark:border-white/20 text-[#111111] dark:text-white'
                                  }`}
                                >
                                  {offer.userClaimed
                                    ? isEn
                                      ? 'Reserved'
                                      : 'Réservé'
                                    : isSoldOut
                                      ? isEn
                                        ? 'Sold out'
                                        : 'Épuisé'
                                      : offer.isUpcoming
                                        ? isEn
                                          ? 'Upcoming'
                                          : 'À venir'
                                        : isEn
                                          ? 'Active'
                                          : 'Active'}
                                </span>

                                {remaining !== null && !offer.userClaimed && !isSoldOut && (
                                  <span className="text-[10px] uppercase tracking-[0.14em] font-agrandir-extrabold px-2 py-0.5 rounded border border-black dark:border-white text-[#111111] dark:text-white tabular-nums">
                                    {remaining === 1
                                      ? isEn
                                        ? '1 ticket left'
                                        : '1 seul billet disponible'
                                      : isEn
                                        ? `${remaining} tickets left`
                                        : `${remaining} billets restants`}
                                  </span>
                                )}
                              </div>

                              {priceDisplay && (
                                <span className="text-sm font-agrandir-extrabold tabular-nums">
                                  {priceDisplay}
                                </span>
                              )}
                            </div>

                            <h2 className="font-agrandir-extrabold text-lg leading-snug">
                              {offer.title}
                            </h2>

                            {offer.description && (
                              <p className="text-xs sm:text-sm text-black/60 dark:text-white/60 leading-relaxed">
                                {offer.description}
                              </p>
                            )}

                            <div className="space-y-1 text-[11px] text-black/50 dark:text-white/50 pt-1">
                              {offer.availabilityLabel && (
                                <p className="font-agrandir-semibold text-[#111111] dark:text-white">
                                  {offer.availabilityLabel}
                                </p>
                              )}
                              {(offer.startsAt || offer.endsAt) && (
                                <p>
                                  {offer.startsAt
                                    ? `${isEn ? 'Starts: ' : 'Début : '}${formatDate(offer.startsAt)}`
                                    : ''}
                                  {offer.startsAt && offer.endsAt ? ' · ' : ''}
                                  {offer.endsAt
                                    ? `${isEn ? 'Ends: ' : 'Fin : '}${formatDate(offer.endsAt)}`
                                    : ''}
                                </p>
                              )}
                              {offer.conditions && <p>{offer.conditions}</p>}
                            </div>
                          </div>

                          {!offer.isUpcoming && (
                            <div className="pt-2">
                              {linkedEvent ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedEventSlug(linkedEvent.slug);
                                    setCurrentPage('event_detail');
                                  }}
                                  className="min-h-[40px] px-4 rounded-md bg-[#111111] text-white dark:bg-white dark:text-black text-xs font-agrandir-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                                >
                                  <span>
                                    {offer.actionLabel ||
                                      (isEn ? 'View offer' : 'Voir l’offre')}
                                  </span>
                                  <ArrowUpRight className="w-3.5 h-3.5" />
                                </button>
                              ) : hasExternalAction ? (
                                <a
                                  href={offer.actionUrl}
                                  target={offer.actionUrl.startsWith('http') ? '_blank' : undefined}
                                  rel={
                                    offer.actionUrl.startsWith('http')
                                      ? 'noopener noreferrer'
                                      : undefined
                                  }
                                  className="min-h-[40px] px-4 rounded-md bg-[#111111] text-white dark:bg-white dark:text-black text-xs font-agrandir-extrabold inline-flex items-center gap-1.5"
                                >
                                  <span>
                                    {offer.actionLabel ||
                                      (isEn ? 'Access offer' : 'Accéder à l’offre')}
                                  </span>
                                  <ArrowUpRight className="w-3.5 h-3.5" />
                                </a>
                              ) : offer.userClaimed ? (
                                <div className="rounded-md border border-black dark:border-white bg-black/[0.03] dark:bg-white/[0.04] px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                                  <div className="inline-flex items-center gap-2 text-xs font-agrandir-extrabold">
                                    <Ticket className="w-4 h-4" strokeWidth={1.7} />
                                    <span>
                                      {isEn
                                        ? 'Your flash ticket is reserved'
                                        : 'Votre billet vente flash est réservé'}
                                    </span>
                                  </div>
                                  {offer.userClaimCode && (
                                    <span className="font-mono text-xs font-agrandir-extrabold tracking-wider px-2.5 py-1 rounded bg-[#111111] text-white dark:bg-white dark:text-black">
                                      {offer.userClaimCode}
                                    </span>
                                  )}
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  disabled={isSoldOut || claimingFlashId === offer.id}
                                  onClick={() => void handleClaimFlashSale(offer.id)}
                                  className="min-h-[42px] px-5 rounded-md bg-[#111111] text-white dark:bg-white dark:text-black text-xs font-agrandir-extrabold uppercase tracking-[0.12em] inline-flex items-center gap-2 hover:opacity-90 disabled:opacity-35 transition-opacity cursor-pointer"
                                >
                                  {claimingFlashId === offer.id ? (
                                    <>
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                      <span>{isEn ? 'Reserving…' : 'Réservation…'}</span>
                                    </>
                                  ) : isSoldOut ? (
                                    <span>{isEn ? 'Sold out' : 'Épuisé'}</span>
                                  ) : (
                                    <>
                                      <Ticket className="w-3.5 h-3.5" strokeWidth={1.7} />
                                      <span>
                                        {offer.actionLabel ||
                                          (isEn ? 'Reserve this ticket' : 'Réserver ce billet')}
                                      </span>
                                    </>
                                  )}
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

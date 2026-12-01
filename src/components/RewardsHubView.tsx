import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  Gift,
  History,
  KeyRound,
  Share2,
  Shield,
  Target,
  Users,
  Zap,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetchJson } from '../lib/apiClient';
import { ActiveFlashCheckoutOffer, ConcertEvent } from '../types';
import { generateReferralCode } from '../utils/communityStorage';
import {
  ClubFlashSaleItem,
  LoyaltyDashboardData,
  LoyaltySection,
  RewardsTab,
  isSafeMediaUrl,
} from './rewards/types';
import { QuizFlowView } from './rewards/QuizFlowView';
import { SecretSurpriseView } from './rewards/SecretSurpriseView';
import { ReferralView } from './rewards/ReferralView';
import { FlashSalesView } from './rewards/FlashSalesView';

export type { RewardsTab };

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

export const RewardsHubView: React.FC<RewardsHubViewProps> = ({
  initialTab,
  initialSection,
}) => {
  const {
    currentUser,
    events,
    setIsAuthModalOpen,
    openAdminSection,
    setCheckoutEvent,
    setCheckoutFlashOffer,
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
  const [historyOpen, setHistoryOpen] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [claimingFlashId, setClaimingFlashId] = useState<string | null>(null);

  useEffect(() => {
    setActiveSection(rewardsSubSection);
  }, [rewardsSubSection]);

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
      // Silent fallback on local member code & existing state
    } finally {
      setLoading(false);
    }
  }, [currentUser?.email]); // eslint-disable-line react-hooks/exhaustive-deps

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

  const handleBalanceUpdate = useCallback((nextBalance: number) => {
    setData((prev) => (prev ? { ...prev, balance: nextBalance } : prev));
  }, []);

  const handleLaunchConcertCheckout = useCallback(
    (event: ConcertEvent, offer: ActiveFlashCheckoutOffer) => {
      setCheckoutFlashOffer(offer);
      setCheckoutEvent(event);
    },
    [setCheckoutEvent, setCheckoutFlashOffer]
  );

  const handleClaimStandaloneFlash = async (offerId: string) => {
    setClaimingFlashId(offerId);
    try {
      const res = await apiFetchJson<{
        success: boolean;
        alreadyClaimed?: boolean;
        claim?: { claimCode: string };
      }>(`/api/member/loyalty/flash-sales/${encodeURIComponent(offerId)}/claim`, {
        method: 'POST',
      });
      await loadDashboard();
      const code = res?.claim?.claimCode;
      showToast(
        code
          ? isEn
            ? `Offer reserved (${code}).`
            : `Offre réservée (${code}).`
          : isEn
            ? 'Flash offer reserved.'
            : 'Offre réservée.',
        'success'
      );
    } catch (err: any) {
      showToast(
        err?.message ||
          (isEn ? 'Unable to reserve this offer.' : 'Impossible de réserver cette offre.'),
        'error'
      );
    } finally {
      setClaimingFlashId(null);
    }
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
      showToast(isEn ? 'Invitation code copied.' : 'Code copié.', 'success');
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
      showToast(isEn ? 'Invitation link copied.' : 'Lien d’invitation copié.', 'success');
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
          title: 'LUMAREEL CO.',
          text: isEn
            ? `Join LUMAREEL CO. with my code ${referralCode}.`
            : `Rejoignez LUMAREEL CO. avec mon code ${referralCode}.`,
          url: referralUrl,
        });
      } else {
        await handleCopyLink();
      }
    } catch {
      // cancelled
    }
  };

  const effectiveChallenges = useMemo(() => data?.challenges ?? [], [data?.challenges]);

  const activeFlashSales = useMemo(() => {
    const nowMs = Date.now();
    return (data?.flashSales ?? []).filter(
      (item) => !item.endsAt || new Date(item.endsAt).getTime() >= nowMs
    );
  }, [data?.flashSales]);

  const featuredFlashOffer = useMemo<ClubFlashSaleItem | null>(() => {
    const available = activeFlashSales.find(
      (offer) =>
        !offer.isUpcoming &&
        (offer.remainingStock === null || offer.remainingStock === undefined || offer.remainingStock > 0)
    );
    return available || activeFlashSales[0] || null;
  }, [activeFlashSales]);

  const featuredFlashPricing = useMemo(() => {
    if (!featuredFlashOffer) return null;
    const linkedEvent = featuredFlashOffer.eventId
      ? events.find(
          (e) => e.id === featuredFlashOffer.eventId || e.slug === featuredFlashOffer.eventId
        ) || null
      : null;
    const linkedCat =
      linkedEvent && featuredFlashOffer.ticketCategoryId
        ? linkedEvent.categories.find((c) => c.id === featuredFlashOffer.ticketCategoryId) || null
        : linkedEvent?.categories?.[0] || null;

    const originalPrice =
      typeof featuredFlashOffer.originalPrice === 'number' && featuredFlashOffer.originalPrice > 0
        ? featuredFlashOffer.originalPrice
        : linkedCat?.price ?? null;

    const promoPrice =
      typeof featuredFlashOffer.promotionalPrice === 'number'
        ? featuredFlashOffer.promotionalPrice
        : typeof featuredFlashOffer.priceAmount === 'number'
          ? featuredFlashOffer.priceAmount
          : originalPrice;

    const discountBadge =
      featuredFlashOffer.discountType === 'percentage' &&
      typeof featuredFlashOffer.discountValue === 'number' &&
      featuredFlashOffer.discountValue > 0
        ? `-${Math.round(featuredFlashOffer.discountValue)} %`
        : originalPrice && promoPrice !== null && promoPrice < originalPrice
          ? `-${Math.round(((originalPrice - promoPrice) / originalPrice) * 100)} %`
          : featuredFlashOffer.priceLabel || null;

    const linkedEventCover =
      linkedEvent?.bannerImage || linkedEvent?.officialPoster || linkedEvent?.coverImage || '';
    const coverUrl = isSafeMediaUrl(featuredFlashOffer.coverUrl)
      ? featuredFlashOffer.coverUrl
      : isSafeMediaUrl(linkedEventCover)
        ? linkedEventCover
        : '';

    return {
      linkedEvent,
      linkedCat,
      originalPrice,
      promoPrice,
      discountBadge,
      coverUrl,
      currency: featuredFlashOffer.currency || 'FCFA',
    };
  }, [featuredFlashOffer, events]);

  const activeChallengesCount = useMemo(
    () => effectiveChallenges.filter((c) => c.status === 'active').length,
    [effectiveChallenges]
  );

  const surprises = data?.surprises ?? [];
  const referrals = data?.referrals ?? [];
  const transactions = data?.transactions ?? [];
  const balance = data?.balance ?? 0;
  const earned = data?.earned ?? balance;
  const spent = data?.spent ?? 0;

  const formatTxDate = (iso: string) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString(isEn ? 'en-US' : 'fr-FR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  };

  // Signed-out state
  if (!currentUser) {
    return (
      <div className="min-h-[calc(100dvh-7.5rem)] md:min-h-[calc(100dvh-5rem)] w-full bg-[#FBFBFD] text-[#111111] dark:bg-[#050505] dark:text-white flex items-center justify-center px-5 py-16 font-agrandir-regular">
        <div className="max-w-sm w-full text-center space-y-6">
          <div className="w-11 h-11 rounded-full border border-black/15 dark:border-white/15 flex items-center justify-center mx-auto">
            <Gift className="w-4 h-4 opacity-80" strokeWidth={1.6} />
          </div>
          <div className="space-y-2">
            <p className="text-[10px] uppercase tracking-[0.22em] text-black/45 dark:text-white/45 font-agrandir-semibold">
              LUMAREEL CO.
            </p>
            <h1 className="font-agrandir-extrabold text-3xl tracking-tight">
              {isEn ? 'Gift & Invitations' : 'Gift & Parrainage'}
            </h1>
            <p className="text-sm text-black/55 dark:text-white/55 leading-relaxed">
              {isEn
                ? 'Sign in to access your Gift Points, quizzes, secret codes, and flash sales.'
                : 'Connectez-vous pour accéder à vos Gift Points, quiz, codes secrets et ventes flash.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setIsAuthModalOpen(true)}
            className="w-full min-h-[46px] px-6 rounded-md bg-[#111111] text-white dark:bg-white dark:text-black font-agrandir-extrabold text-xs uppercase tracking-[0.14em] cursor-pointer hover:opacity-90 transition-opacity"
          >
            {isEn ? 'Sign in' : 'Se connecter'}
          </button>
        </div>
      </div>
    );
  }

  const navRows: Array<{
    id: Exclude<LoyaltySection, 'hub'>;
    label: string;
    meta: string | null;
    icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
    badgeCount?: number;
  }> = [
    {
      id: 'challenges',
      label: isEn ? 'Challenges & Quizzes' : 'Quiz & Défis',
      meta:
        activeChallengesCount > 0
          ? `${activeChallengesCount} ${isEn ? 'active' : activeChallengesCount > 1 ? 'actifs' : 'actif'}`
          : null,
      icon: Target,
      badgeCount: noveltyBadges.challenges,
    },
    {
      id: 'surprises',
      label: 'Surprises',
      meta:
        surprises.length > 0
          ? `${surprises.length} ${isEn ? 'available' : surprises.length > 1 ? 'disponibles' : 'disponible'}`
          : null,
      icon: KeyRound,
      badgeCount: noveltyBadges.surprises,
    },
    {
      id: 'flash_sales',
      label: isEn ? 'Flash Sales' : 'Ventes Flash',
      meta:
        activeFlashSales.length > 0
          ? `${activeFlashSales.length} ${isEn ? 'live' : activeFlashSales.length > 1 ? 'en cours' : 'en cours'}`
          : null,
      icon: Zap,
      badgeCount: noveltyBadges.flash_sales,
    },
    {
      id: 'referral',
      label: isEn ? 'My Invitations' : 'Mes invitations',
      meta:
        referrals.length > 0
          ? `${referrals.length} ${isEn ? 'invited' : referrals.length > 1 ? 'invités' : 'invité'}`
          : null,
      icon: Users,
    },
  ];

  return (
    <div className="min-h-screen w-full bg-[#FBFBFD] text-[#111111] dark:bg-[#050505] dark:text-white pt-8 sm:pt-12 pb-28 sm:pb-24 px-5 sm:px-8 font-agrandir-regular transition-colors duration-200">
      <div className="max-w-[1120px] mx-auto">
        <AnimatePresence mode="wait">
          {activeSection === 'hub' && (
            <motion.div
              key="hub"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="space-y-10 sm:space-y-12"
            >
              {/* TOP EDITORIAL BALANCE HEADER */}
              <header className="pb-8 border-b border-black/10 dark:border-white/10 space-y-6">
                <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
                  <div className="space-y-2">
                    <p className="text-[10px] uppercase tracking-[0.24em] text-black/45 dark:text-white/45 font-agrandir-semibold">
                      Gift Points
                    </p>
                    <div className="flex items-baseline gap-3">
                      <span className="font-agrandir-extrabold text-5xl sm:text-6xl tracking-tight tabular-nums leading-none">
                        {loading && !data ? '—' : balance.toLocaleString('fr-FR')}
                      </span>
                      <span className="text-sm font-agrandir-semibold text-black/45 dark:text-white/45 uppercase tracking-[0.14em]">
                        GP
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setHistoryOpen((prev) => !prev)}
                      aria-expanded={historyOpen}
                      className="min-h-[38px] px-3.5 rounded-md border border-black/15 dark:border-white/15 hover:border-black dark:hover:border-white text-xs font-agrandir-semibold inline-flex items-center gap-2 transition-colors cursor-pointer"
                    >
                      <History className="w-3.5 h-3.5 opacity-75" strokeWidth={1.6} />
                      <span>{isEn ? 'History' : 'Historique'}</span>
                      {historyOpen ? (
                        <ChevronUp className="w-3.5 h-3.5 opacity-60" strokeWidth={1.6} />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 opacity-60" strokeWidth={1.6} />
                      )}
                    </button>

                    {isSuperAdmin && (
                      <button
                        type="button"
                        onClick={() => openAdminSection('loyalty')}
                        className="min-h-[38px] px-3.5 rounded-md border border-black/15 dark:border-white/15 hover:border-black dark:hover:border-white text-xs font-agrandir-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Shield className="w-3.5 h-3.5" strokeWidth={1.6} />
                        <span>{isEn ? 'Admin' : 'Gérer'}</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* ON-DEMAND COLLAPSIBLE POINTS HISTORY */}
                <AnimatePresence initial={false}>
                  {historyOpen && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                      className="overflow-hidden"
                    >
                      <div className="rounded-lg border border-black/10 dark:border-white/12 bg-white dark:bg-[#0B0B0B] p-5 space-y-5">
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 pb-4 border-b border-black/10 dark:border-white/10">
                          <div>
                            <p className="text-[10px] uppercase tracking-[0.18em] text-black/45 dark:text-white/45">
                              {isEn ? 'Available' : 'Disponible'}
                            </p>
                            <p className="mt-1 font-agrandir-extrabold text-lg tabular-nums">
                              {balance.toLocaleString('fr-FR')} GP
                            </p>
                          </div>
                          <div>
                            <p className="text-[10px] uppercase tracking-[0.18em] text-black/45 dark:text-white/45">
                              {isEn ? 'Total earned' : 'Cumulés'}
                            </p>
                            <p className="mt-1 font-agrandir-extrabold text-lg tabular-nums">
                              {earned.toLocaleString('fr-FR')} GP
                            </p>
                          </div>
                          {spent > 0 && (
                            <div>
                              <p className="text-[10px] uppercase tracking-[0.18em] text-black/45 dark:text-white/45">
                                {isEn ? 'Used' : 'Utilisés'}
                              </p>
                              <p className="mt-1 font-agrandir-extrabold text-lg tabular-nums">
                                {spent.toLocaleString('fr-FR')} GP
                              </p>
                            </div>
                          )}
                        </div>

                        {transactions.length === 0 ? (
                          <p className="text-xs text-black/50 dark:text-white/50 py-2">
                            {isEn
                              ? 'No verified Gift Points activity yet.'
                              : 'Aucun mouvement de Gift Points enregistré pour le moment.'}
                          </p>
                        ) : (
                          <div className="divide-y divide-black/8 dark:divide-white/8 max-h-64 overflow-y-auto pr-1">
                            {transactions.map((tx) => {
                              const positive = tx.points >= 0;
                              return (
                                <div
                                  key={tx.id}
                                  className="py-3 flex items-center justify-between gap-4 text-xs"
                                >
                                  <div className="min-w-0">
                                    <p className="font-agrandir-semibold text-[#111111] dark:text-white truncate">
                                      {tx.reason}
                                    </p>
                                    <p className="text-[11px] text-black/45 dark:text-white/45 mt-0.5">
                                      {formatTxDate(tx.createdAt)}
                                    </p>
                                  </div>
                                  <span
                                    className={`font-agrandir-extrabold tabular-nums shrink-0 ${
                                      positive
                                        ? 'text-[#111111] dark:text-white'
                                        : 'text-black/50 dark:text-white/50'
                                    }`}
                                  >
                                    {positive ? `+${tx.points.toLocaleString('fr-FR')}` : tx.points.toLocaleString('fr-FR')} GP
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* COMPACT PERSONAL INVITATION CODE STRIP */}
                {referralCode && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="text-[10px] uppercase tracking-[0.2em] text-black/45 dark:text-white/45 font-agrandir-semibold shrink-0">
                        {isEn ? 'Invitation code' : 'Code d’invitation'}
                      </span>
                      <span className="font-mono text-sm sm:text-base font-agrandir-extrabold tracking-[0.16em] text-[#111111] dark:text-white truncate">
                        {referralCode}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleCopyCode()}
                        className="min-h-[34px] px-3 rounded-md bg-[#111111] text-white dark:bg-white dark:text-black text-[11px] font-agrandir-extrabold inline-flex items-center gap-1.5 hover:opacity-85 transition-opacity cursor-pointer"
                      >
                        {copiedCode ? (
                          <Check className="w-3.5 h-3.5" strokeWidth={2} />
                        ) : (
                          <Copy className="w-3.5 h-3.5" strokeWidth={1.7} />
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
                        className="min-h-[34px] px-3 rounded-md border border-black/15 dark:border-white/15 hover:border-black dark:hover:border-white text-[11px] font-agrandir-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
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

              {/* DESKTOP ASYMMETRIC EDITORIAL GRID: FEATURED FLASH OFFER + PROGRESSIVE NAVIGATION */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
                {/* PRIMARY PROGRESSIVE NAVIGATION LIST */}
                <section
                  aria-label="Sections Gift et Parrainage"
                  className={featuredFlashOffer ? 'lg:col-span-6' : 'lg:col-span-12'}
                >
                  <div className="divide-y divide-black/10 dark:divide-white/10 border-t border-b border-black/10 dark:border-white/10">
                    {navRows.map((row) => {
                      const Icon = row.icon;
                      return (
                        <button
                          key={row.id}
                          type="button"
                          onClick={() => openSection(row.id)}
                          className="group w-full py-5 sm:py-6 flex items-center justify-between gap-4 text-left transition-colors hover:bg-black/[0.02] dark:hover:bg-white/[0.02] px-1 cursor-pointer"
                        >
                          <div className="flex items-center gap-4 min-w-0">
                            <div className="w-9 h-9 rounded-md border border-black/12 dark:border-white/12 flex items-center justify-center text-[#111111] dark:text-white group-hover:bg-[#111111] group-hover:text-white dark:group-hover:bg-white dark:group-hover:text-black transition-colors shrink-0">
                              <Icon className="w-4 h-4" strokeWidth={1.6} />
                            </div>
                            <div className="min-w-0">
                              <h2 className="font-agrandir-extrabold text-lg sm:text-xl tracking-tight text-[#111111] dark:text-white">
                                {row.label}
                              </h2>
                            </div>
                          </div>

                          <div className="flex items-center gap-3 shrink-0">
                            {row.badgeCount && row.badgeCount > 0 ? (
                              <span className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-[#111111] text-white dark:bg-white dark:text-black text-[10px] font-agrandir-extrabold inline-flex items-center justify-center tabular-nums">
                                {row.badgeCount > 99 ? '99+' : row.badgeCount}
                              </span>
                            ) : (
                              row.meta && (
                                <span className="text-xs text-black/45 dark:text-white/45 tabular-nums">
                                  {row.meta}
                                </span>
                              )
                            )}
                            <ChevronRight
                              className="w-4 h-4 text-black/35 dark:text-white/35 group-hover:text-[#111111] dark:group-hover:text-white group-hover:translate-x-0.5 transition-all"
                              strokeWidth={1.7}
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>

                {/* FEATURED EDITORIAL FLASH SALE SPOTLIGHT (ONLY WHEN ACTIVE) */}
                {featuredFlashOffer && featuredFlashPricing && (
                  <aside className="lg:col-span-6">
                    <div className="rounded-xl border border-black/12 dark:border-white/12 bg-white dark:bg-[#0C0C0C] overflow-hidden">
                      {featuredFlashPricing.coverUrl && (
                        <div className="relative aspect-[16/10] w-full overflow-hidden bg-black/5 dark:bg-white/5">
                          <img
                            src={featuredFlashPricing.coverUrl}
                            alt={featuredFlashOffer.title}
                            className="w-full h-full object-cover"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent" />
                          <div className="absolute top-3.5 left-3.5 right-3.5 flex items-center justify-between gap-2">
                            <span className="px-2.5 py-1 rounded bg-black/80 text-white border border-white/15 text-[10px] uppercase tracking-[0.18em] font-agrandir-semibold backdrop-blur-sm">
                              {isEn ? 'Flash Sale' : 'Vente Flash'}
                            </span>
                            {featuredFlashPricing.discountBadge && (
                              <span className="px-2.5 py-1 rounded bg-white text-black text-[11px] font-agrandir-extrabold tabular-nums">
                                {featuredFlashPricing.discountBadge}
                              </span>
                            )}
                          </div>
                          {featuredFlashOffer.remainingStock !== null &&
                            featuredFlashOffer.remainingStock !== undefined &&
                            featuredFlashOffer.remainingStock > 0 && (
                              <div className="absolute bottom-3 left-3.5">
                                <span className="text-[11px] font-agrandir-semibold text-white/90 tracking-wide">
                                  {featuredFlashOffer.remainingStock === 1
                                    ? isEn
                                      ? '1 ticket left'
                                      : '1 billet restant'
                                    : isEn
                                      ? `${featuredFlashOffer.remainingStock} tickets left`
                                      : `${featuredFlashOffer.remainingStock} billets restants`}
                                </span>
                              </div>
                            )}
                        </div>
                      )}

                      <div className="p-5 sm:p-6 space-y-4">
                        <div className="space-y-1">
                          {featuredFlashPricing.linkedEvent && (
                            <p className="text-[11px] text-black/50 dark:text-white/50">
                              {featuredFlashPricing.linkedEvent.artist}
                              {featuredFlashPricing.linkedCat?.name
                                ? ` · ${featuredFlashPricing.linkedCat.name}`
                                : ''}
                            </p>
                          )}
                          <h3 className="font-agrandir-extrabold text-xl tracking-tight leading-snug">
                            {featuredFlashOffer.title}
                          </h3>
                        </div>

                        <div className="flex items-end justify-between gap-4 pt-1">
                          <div className="flex items-baseline gap-2.5">
                            {featuredFlashPricing.promoPrice !== null && (
                              <span className="font-agrandir-extrabold text-2xl tabular-nums">
                                {featuredFlashPricing.promoPrice.toLocaleString('fr-FR')}{' '}
                                <span className="text-xs font-agrandir-semibold opacity-65">
                                  {featuredFlashPricing.currency}
                                </span>
                              </span>
                            )}
                            {featuredFlashPricing.originalPrice !== null &&
                              featuredFlashPricing.promoPrice !== null &&
                              featuredFlashPricing.promoPrice < featuredFlashPricing.originalPrice && (
                                <span className="text-xs text-black/40 dark:text-white/40 line-through tabular-nums">
                                  {featuredFlashPricing.originalPrice.toLocaleString('fr-FR')}{' '}
                                  {featuredFlashPricing.currency}
                                </span>
                              )}
                          </div>

                          <button
                            type="button"
                            onClick={() => openSection('flash_sales')}
                            className="min-h-[40px] px-4 rounded-md bg-[#111111] text-white dark:bg-white dark:text-black text-xs font-agrandir-extrabold inline-flex items-center gap-1.5 hover:opacity-85 transition-opacity cursor-pointer shrink-0"
                          >
                            <span>{isEn ? 'View offer' : 'Voir l’offre'}</span>
                            <ArrowUpRight className="w-3.5 h-3.5" strokeWidth={1.8} />
                          </button>
                        </div>
                      </div>
                    </div>
                  </aside>
                )}
              </div>
            </motion.div>
          )}

          {activeSection === 'challenges' && (
            <motion.div
              key="challenges"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="max-w-3xl mx-auto"
            >
              <QuizFlowView
                challenges={effectiveChallenges}
                rules={data?.rules ?? []}
                balance={balance}
                loading={loading}
                isEn={isEn}
                onBack={() => openSection('hub')}
                onRefresh={loadDashboard}
                onBalanceUpdate={handleBalanceUpdate}
                showToast={showToast}
              />
            </motion.div>
          )}

          {activeSection === 'surprises' && (
            <motion.div
              key="surprises"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="max-w-3xl mx-auto"
            >
              <SecretSurpriseView
                surprises={surprises}
                balance={balance}
                loading={loading}
                isEn={isEn}
                onBack={() => openSection('hub')}
                onRefresh={loadDashboard}
                onBalanceUpdate={handleBalanceUpdate}
                showToast={showToast}
              />
            </motion.div>
          )}

          {activeSection === 'flash_sales' && (
            <motion.div
              key="flash_sales"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            >
              <FlashSalesView
                flashSales={activeFlashSales}
                events={events}
                balance={balance}
                loading={loading}
                isEn={isEn}
                claimingFlashId={claimingFlashId}
                onBack={() => openSection('hub')}
                onLaunchConcertCheckout={handleLaunchConcertCheckout}
                onClaimStandalone={handleClaimStandaloneFlash}
              />
            </motion.div>
          )}

          {activeSection === 'referral' && (
            <motion.div
              key="referral"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="max-w-3xl mx-auto"
            >
              <ReferralView
                referralCode={referralCode}
                referralUrl={referralUrl}
                referralRulePoints={data?.referralRulePoints ?? 0}
                referrals={referrals}
                balance={balance}
                isEn={isEn}
                onBack={() => openSection('hub')}
                onCopyCode={handleCopyCode}
                onCopyLink={handleCopyLink}
                onShare={handleShareReferral}
                copiedCode={copiedCode}
                copiedLink={copiedLink}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
};

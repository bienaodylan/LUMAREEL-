import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  History,
  Shield,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetchJson } from '../lib/apiClient';
import { ActiveFlashCheckoutOffer, ConcertEvent } from '../types';
import { generateReferralCode } from '../utils/communityStorage';
import {
  LoyaltyDashboardData,
  LoyaltySection,
  RewardsTab,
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
  standaloneFlashMode?: boolean;
}

const mapInitialSection = (section?: LoyaltySection, tab?: string): LoyaltySection => {
  if (section) return section;
  if (tab === 'points') return 'points';
  if (tab === 'challenges') return 'challenges';
  if (tab === 'referral' || tab === 'referrals') return 'referral';
  if (tab === 'surprises') return 'surprises';
  if (tab === 'flash_sales' || tab === 'gifts') return 'flash_sales';
  return 'hub';
};

export const RewardsHubView: React.FC<RewardsHubViewProps> = ({
  initialTab,
  initialSection,
  standaloneFlashMode = false,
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
    standaloneFlashMode
      ? 'flash_sales'
      : rewardsSubSection !== 'hub'
        ? rewardsSubSection
        : mapInitialSection(initialSection, initialTab)
  );
  const [historyOpen, setHistoryOpen] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [claimingFlashId, setClaimingFlashId] = useState<string | null>(null);

  useEffect(() => {
    if (standaloneFlashMode) {
      setActiveSection('flash_sales');
      return;
    }
    setActiveSection(rewardsSubSection);
  }, [rewardsSubSection, standaloneFlashMode]);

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
      // Fallback silencieux sur l'état existant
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
            ? 'Offer reserved.'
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
      showToast(isEn ? 'Code copied.' : 'Code copié.', 'success');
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
        showToast(isEn ? 'Invitation sent.' : 'Invitation envoyée.', 'success');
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

  const surprises = data?.surprises ?? [];
  const referrals = data?.referrals ?? [];
  const transactions = data?.transactions ?? [];
  const rules = data?.rules ?? [];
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

  // Les 4 carrés exacts de la section Explore (2 × 2, ratio 1:1, emoji centré au milieu)
  const exploreSquares: Array<{
    id: LoyaltySection;
    title: string;
    emoji: string;
    badge?: number;
  }> = [
    {
      id: 'challenges',
      title: isEn ? 'Challenges' : 'Défis',
      emoji: '🎯',
      badge: noveltyBadges.challenges,
    },
    {
      id: 'referral',
      title: isEn ? 'Referrals' : 'Parrainage',
      emoji: '🤝',
    },
    {
      id: 'surprises',
      title: 'Surprises',
      emoji: '🎁',
      badge: noveltyBadges.surprises,
    },
    {
      id: 'flash_sales',
      title: isEn ? 'Flash Sales' : 'Ventes Flash',
      emoji: '⚡',
      badge: noveltyBadges.flash_sales,
    },
  ];

  // État non connecté
  if (!currentUser) {
    return (
      <div className="min-h-[calc(100dvh-7.5rem)] md:min-h-[calc(100dvh-5rem)] w-full bg-[#FBFBFD] text-[#111111] dark:bg-[#050505] dark:text-white flex items-center justify-center px-5 py-16 font-agrandir-regular">
        <div className="max-w-sm w-full text-center space-y-6">
          <h1 className="font-agrandir-extrabold text-3xl tracking-tight">
            {isEn ? 'Privileges' : 'Les Privilèges'}
          </h1>
          <button
            type="button"
            onClick={() => setIsAuthModalOpen(true)}
            className="w-full min-h-[46px] px-6 rounded-full bg-[#111111] text-white dark:bg-white dark:text-black font-agrandir-extrabold text-xs uppercase tracking-[0.14em] cursor-pointer hover:opacity-90 transition-opacity"
          >
            {isEn ? 'Sign in' : 'Se connecter'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen w-full bg-[#FBFBFD] text-[#111111] dark:bg-[#050505] dark:text-white pt-8 sm:pt-14 pb-28 sm:pb-24 px-5 sm:px-8 font-agrandir-regular transition-colors duration-200">
      <div className="max-w-[960px] mx-auto">
        <AnimatePresence mode="wait">
          {/* ================================================================= */}
          {/* PAGE PRINCIPALE : LES PRIVILÈGES — 3 PARTIES UNIQUEMENT           */}
          {/* A. En-tête | B. Solde Gift Points (compact) | C. Explore (2 × 2)  */}
          {/* ================================================================= */}
          {activeSection === 'hub' && !standaloneFlashMode && (
            <motion.div
              key="hub"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="max-w-[540px] mx-auto space-y-9 sm:space-y-11"
            >
              {/* A. EN-TÊTE + B. GIFT POINTS (INFORMATION DE COMPTE COMPACTE) */}
              <header className="space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <h1 className="font-agrandir-extrabold text-3xl sm:text-4xl tracking-tight leading-none text-[#111111] dark:text-white">
                    {isEn ? 'Privileges' : 'Les Privilèges'}
                  </h1>

                  {isSuperAdmin && (
                    <button
                      type="button"
                      onClick={() => openAdminSection('loyalty')}
                      className="min-h-[34px] px-3 rounded-full border border-black/15 dark:border-white/15 hover:border-black dark:hover:border-white text-[11px] font-agrandir-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                    >
                      <Shield className="w-3.5 h-3.5" strokeWidth={1.6} />
                      <span>{isEn ? 'Manage' : 'Gérer'}</span>
                    </button>
                  )}
                </div>

                {/* B. GIFT POINTS — INFORMATION DE COMPTE DISCRÈTE (PAS UNE CARD) */}
                <button
                  type="button"
                  onClick={() => openSection('points')}
                  className="group inline-flex items-center gap-1.5 text-sm text-black/65 dark:text-white/65 hover:text-[#111111] dark:hover:text-white transition-colors cursor-pointer"
                >
                  <span className="font-agrandir-extrabold text-[#111111] dark:text-white tabular-nums">
                    {loading && !data ? '—' : balance.toLocaleString('fr-FR')}
                  </span>
                  <span>Gift Points</span>
                  <ChevronRight
                    className="w-3.5 h-3.5 opacity-45 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all"
                    strokeWidth={1.8}
                  />
                </button>
              </header>

              {/* C. EXPLORE — EXACTEMENT 4 CARRÉS (2 × 2, RATIO 1:1, EMOJI AU MILIEU) */}
              <section aria-label="Explore" className="space-y-4">
                <h2 className="font-agrandir-semibold text-sm tracking-wide text-black/55 dark:text-white/55">
                  Explore
                </h2>

                <div className="grid grid-cols-2 gap-3.5 sm:gap-5">
                  {exploreSquares.map((item, idx) => (
                    <motion.button
                      key={item.id}
                      type="button"
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{
                        duration: 0.24,
                        delay: idx * 0.04,
                        ease: [0.22, 1, 0.36, 1],
                      }}
                      whileTap={{ scale: 0.97 }}
                      onClick={() => openSection(item.id)}
                      className="group relative aspect-square w-full rounded-[22px] sm:rounded-[26px] bg-[#111111] dark:bg-[#111111] border border-black/12 dark:border-white/12 hover:border-black/40 dark:hover:border-white/30 text-white p-4 sm:p-6 flex flex-col items-center justify-between transition-colors duration-200 cursor-pointer overflow-hidden select-none"
                    >
                      {/* Espace haut minimal + badge discret si nouveauté */}
                      <div className="w-full h-5 flex items-center justify-end">
                        {item.badge && item.badge > 0 ? (
                          <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-white text-black text-[10px] font-agrandir-extrabold inline-flex items-center justify-center tabular-nums">
                            {item.badge > 99 ? '99+' : item.badge}
                          </span>
                        ) : null}
                      </div>

                      {/* Emoji illustratif placé exactement au milieu du carré */}
                      <span
                        aria-hidden="true"
                        className="text-[2.65rem] sm:text-[3.25rem] leading-none transition-transform duration-200 group-hover:scale-110"
                      >
                        {item.emoji}
                      </span>

                      {/* Titre centré sobrement en bas */}
                      <span className="w-full text-center font-agrandir-extrabold text-[15px] sm:text-lg tracking-tight leading-tight text-white">
                        {item.title}
                      </span>
                    </motion.button>
                  ))}
                </div>
              </section>
            </motion.div>
          )}

          {/* ================================================================= */}
          {/* VUE DÉTAIL GIFT POINTS (OUVERTE EN CLIQUANT SUR LE SOLDE)         */}
          {/* ================================================================= */}
          {activeSection === 'points' && !standaloneFlashMode && (
            <motion.div
              key="points"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="max-w-2xl mx-auto space-y-8"
            >
              <header className="pb-6 border-b border-black/10 dark:border-white/10 space-y-4">
                <button
                  type="button"
                  onClick={() => openSection('hub')}
                  className="inline-flex items-center gap-2 text-xs font-agrandir-semibold text-black/60 dark:text-white/60 hover:text-black dark:hover:text-white transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" strokeWidth={1.6} />
                  <span>{isEn ? 'Privileges' : 'Les Privilèges'}</span>
                </button>

                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                  <div className="space-y-1.5">
                    <p className="text-[11px] uppercase tracking-[0.2em] text-black/45 dark:text-white/45 font-agrandir-semibold">
                      Gift Points
                    </p>
                    <div className="flex items-baseline gap-2.5">
                      <span className="font-agrandir-extrabold text-5xl sm:text-6xl tracking-tight tabular-nums leading-none">
                        {loading && !data ? '—' : balance.toLocaleString('fr-FR')}
                      </span>
                      <span className="text-sm font-agrandir-semibold text-black/45 dark:text-white/45 uppercase tracking-[0.14em]">
                        GP
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-6 text-xs">
                    <div>
                      <p className="text-[10px] uppercase tracking-[0.18em] text-black/45 dark:text-white/45">
                        {isEn ? 'Earned' : 'Cumulés'}
                      </p>
                      <p className="mt-1 font-agrandir-extrabold text-base tabular-nums">
                        {earned.toLocaleString('fr-FR')} GP
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase tracking-[0.18em] text-black/45 dark:text-white/45">
                        {isEn ? 'Used' : 'Utilisés'}
                      </p>
                      <p className="mt-1 font-agrandir-extrabold text-base tabular-nums">
                        {spent.toLocaleString('fr-FR')} GP
                      </p>
                    </div>
                  </div>
                </div>
              </header>

              {rules.length > 0 && (
                <section className="space-y-3">
                  <h2 className="text-[10px] uppercase tracking-[0.22em] text-black/45 dark:text-white/45 font-agrandir-semibold">
                    {isEn ? 'How to earn Gift Points' : 'Barème'}
                  </h2>
                  <div className="divide-y divide-black/10 dark:divide-white/10 border-t border-b border-black/10 dark:border-white/10">
                    {rules.map((rule) => (
                      <div key={rule.key} className="py-4 flex items-center justify-between gap-4">
                        <div className="min-w-0">
                          <p className="text-sm font-agrandir-semibold text-[#111111] dark:text-white">
                            {rule.label}
                          </p>
                          {rule.description && (
                            <p className="text-xs text-black/50 dark:text-white/50 mt-0.5">
                              {rule.description}
                            </p>
                          )}
                        </div>
                        <span className="text-sm font-agrandir-extrabold tabular-nums shrink-0">
                          +{rule.points.toLocaleString('fr-FR')} GP
                        </span>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              <section className="space-y-3">
                <button
                  type="button"
                  onClick={() => setHistoryOpen((prev) => !prev)}
                  aria-expanded={historyOpen}
                  className="w-full py-3.5 px-4 rounded-[16px] border border-black/10 dark:border-white/12 bg-white dark:bg-[#0B0B0B] flex items-center justify-between gap-3 text-xs font-agrandir-semibold cursor-pointer hover:border-black/30 dark:hover:border-white/30 transition-colors"
                >
                  <span className="inline-flex items-center gap-2">
                    <History className="w-4 h-4 opacity-70" strokeWidth={1.6} />
                    <span>
                      {isEn ? 'Activity history' : 'Historique'}
                    </span>
                  </span>
                  {historyOpen ? (
                    <ChevronUp className="w-4 h-4 opacity-55" />
                  ) : (
                    <ChevronDown className="w-4 h-4 opacity-55" />
                  )}
                </button>

                <AnimatePresence initial={false}>
                  {historyOpen && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                      className="overflow-hidden"
                    >
                      <div className="rounded-[16px] border border-black/10 dark:border-white/12 bg-white dark:bg-[#0B0B0B] px-5 py-3">
                        {transactions.length === 0 ? (
                          <p className="text-xs text-black/50 dark:text-white/50 py-4 text-center">
                            {isEn ? 'No activity yet.' : 'Aucun mouvement enregistré.'}
                          </p>
                        ) : (
                          <div className="divide-y divide-black/8 dark:divide-white/8">
                            {transactions.map((tx) => {
                              const positive = tx.points >= 0;
                              return (
                                <div
                                  key={tx.id}
                                  className="py-3.5 flex items-center justify-between gap-4 text-xs"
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
                                    {positive
                                      ? `+${tx.points.toLocaleString('fr-FR')}`
                                      : tx.points.toLocaleString('fr-FR')}{' '}
                                    GP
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
              </section>
            </motion.div>
          )}

          {/* ================================================================= */}
          {/* 1. DÉFIS                                                          */}
          {/* ================================================================= */}
          {activeSection === 'challenges' && !standaloneFlashMode && (
            <motion.div
              key="challenges"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="max-w-2xl mx-auto"
            >
              <QuizFlowView
                challenges={effectiveChallenges}
                rules={rules}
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

          {/* ================================================================= */}
          {/* 2. PARRAINAGE                                                     */}
          {/* ================================================================= */}
          {activeSection === 'referral' && !standaloneFlashMode && (
            <motion.div
              key="referral"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="max-w-2xl mx-auto"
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

          {/* ================================================================= */}
          {/* 3. SURPRISES                                                      */}
          {/* ================================================================= */}
          {activeSection === 'surprises' && !standaloneFlashMode && (
            <motion.div
              key="surprises"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="max-w-2xl mx-auto"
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

          {/* ================================================================= */}
          {/* 4. VENTES FLASH                                                   */}
          {/* ================================================================= */}
          {(activeSection === 'flash_sales' || standaloneFlashMode) && (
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
        </AnimatePresence>
      </div>
    </div>
  );
};

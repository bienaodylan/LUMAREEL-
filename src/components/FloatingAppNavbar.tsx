import React, { useEffect, useState } from 'react';
import { useApp, PageView } from '../context/AppContext';
import { usePWAInstall } from '../hooks/usePWAInstall';
import {
  Compass,
  CreditCard,
  Home,
  Ticket,
  User,
  X,
  Award,
  Zap,
  Camera,
  Lightbulb,
  Film,
  ChevronRight,
  Shield,
} from 'lucide-react';
import { motion } from 'framer-motion';
import { lockBodyScroll } from '../utils/scrollLock';

/**
 * Barre de navigation flottante mobile style Instagram (App installée / standalone).
 * Barre minimaliste avec icônes épurées et une unique pilule animée derrière l'élément actif seulement.
 */
export const FloatingAppNavbar: React.FC = () => {
  const { currentPage, setCurrentPage, openAdminSection, currentUser, language, noveltyBadges, t } = useApp();
  const [clubOpen, setClubOpen] = useState(false);
  const { isStandalone } = usePWAInstall();
  const isSuperAdmin =
    currentUser?.role === 'super_admin' ||
    currentUser?.email?.toLowerCase() === 'bienaodylan428@gmail.com';
  const rewardsNoveltyCount =
    noveltyBadges.challenges + noveltyBadges.surprises;
  const clubNoveltyTotal =
    rewardsNoveltyCount + noveltyBadges.flash_sales + noveltyBadges.backstage + noveltyBadges.souvenirs;

  // Lock the page behind the Club sheet while preserving scrolling inside the sheet.
  useEffect(() => {
    if (!clubOpen) return;
    return lockBodyScroll();
  }, [clubOpen]);
  // Sur navigateur mobile web, le tiroir en haut à gauche gère la navigation.
  if (!isStandalone) return null;
  if (currentPage === 'splash' || currentPage === 'gate_scanner' || currentPage === 'admin') {
    return null;
  }

  const isEn = language === 'en';
  const clubPages = [
    'rewards',
    'flash_drops',
    'backstage',
    'memories',
    'suggestions',
  ];
  const isClubActive = clubOpen || clubPages.includes(currentPage);

  const navItems: Array<{
    id: string;
    page?: PageView;
    label: string;
    ariaLabel: string;
    isActive: boolean;
    fillWhenActive?: boolean;
    icon: React.ComponentType<{ className?: string; fill?: string }>;
    onClick: () => void;
  }> = [
    {
      id: 'home',
      page: 'home',
      label: isEn ? 'Home' : 'Accueil',
      ariaLabel: isEn ? 'Home' : 'Accueil',
      isActive: !clubOpen && (currentPage === 'home' || currentPage === 'discover'),
      fillWhenActive: true,
      icon: Home,
      onClick: () => {
        setClubOpen(false); setCurrentPage('home');
      },
    },
    {
      id: 'tickets',
      page: 'client_space',
      label: isEn ? 'Tickets' : 'Billets',
      ariaLabel: isEn ? 'My Tickets' : 'Mes billets',
      isActive: currentPage === 'client_space',
      icon: Ticket,
      onClick: () => {
        setClubOpen(false); setCurrentPage('client_space');
      },
    },
    {
      id: 'club',
      label: isEn ? 'Club' : 'Club',
      ariaLabel: isEn ? 'LUMAREEL Club' : 'Club LUMAREEL',
      isActive: isClubActive,
      icon: Compass,
      onClick: () => {
        setClubOpen((open) => !open);
      },
    },
    {
      id: 'card',
      page: 'member_card',
      label: isEn ? 'Card' : 'Carte',
      ariaLabel: 'LUMAREEL Black Card',
      isActive: (currentPage === 'member_card' || currentPage === 'card'),
      icon: CreditCard,
      onClick: () => {
        setClubOpen(false); setCurrentPage('member_card');
      },
    },
    {
      id: 'profile',
      page: 'profile',
      label: isEn ? 'Account' : 'Compte',
      ariaLabel: isEn ? 'My Account' : 'Mon compte',
      isActive: currentPage === 'profile',
      icon: User,
      onClick: () => {
        setClubOpen(false); setCurrentPage('profile');
      },
    },
  ];



  return (
    <>
      {/* Barre de navigation flottante façon Instagram : icônes épurées + pilule uniquement derrière l'élément actif */}
      {clubOpen && (
        <div className="fixed inset-0 z-[40] flex items-end justify-center overscroll-none md:items-center" role="dialog" aria-modal="true" aria-label="LUMAREEL Club">
          <button type="button" className="absolute inset-0 bg-black/55 dark:bg-black/75 backdrop-blur-md" onClick={() => setClubOpen(false)} aria-label="Fermer le Club" />
          <motion.section initial={{ y: 36, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 36, opacity: 0 }} className="relative z-[45] mb-[calc(5.4rem+env(safe-area-inset-bottom,0px))] max-h-[calc(100svh-7.5rem-env(safe-area-inset-bottom,0px))] w-[calc(100%-1.25rem)] max-w-[520px] overflow-y-auto overscroll-contain rounded-[24px] border border-black/[0.08] dark:border-white/15 bg-white dark:bg-[#101010] px-4 pb-3 pt-4 shadow-2xl md:mb-0">
            <div className="mb-2 flex items-center justify-between border-b border-black/[0.08] dark:border-white/10 pb-3">
              <h2 className="text-[12px] font-agrandir-extrabold uppercase tracking-[0.14em] text-[#111111] dark:text-white">LUMAREEL CLUB</h2>
              <button type="button" onClick={() => setClubOpen(false)} className="flex h-8 w-8 items-center justify-center rounded-full bg-black/[0.06] dark:bg-[#242424] text-[#111111] dark:text-white" aria-label="Fermer"><X className="h-4 w-4" /></button>
            </div>
            {[
              { title: isEn ? "Gift & Referrals" : "Gift & Parrainage", subtitle: isEn ? "Gift Points · referrals · quizzes · surprises" : "Gift Points · parrainage · quiz · surprises", icon: Award, page: "rewards" as PageView, badgeCount: rewardsNoveltyCount },
              { title: isEn ? "Flash Sales" : "Ventes Flash", subtitle: isEn ? "Limited-time ticket drops" : "Offres billetterie à durée limitée", icon: Zap, page: "flash_drops" as PageView, badgeCount: noveltyBadges.flash_sales },
              { title: "Backstage", subtitle: isEn ? "Videos & exclusive photo galleries" : "Vidéos & galeries photo associées", icon: Film, page: "backstage" as PageView, badgeCount: noveltyBadges.backstage },
              { title: isEn ? "Memories" : "Souvenirs", subtitle: isEn ? "Artists · concerts · venues" : "Artistes · concerts · lieux", icon: Camera, page: "memories" as PageView, badgeCount: noveltyBadges.souvenirs },
              { title: isEn ? "Your Voice" : "Ta Voix", subtitle: isEn ? "Artists · venues · event ideas" : "Proposez vos artistes, lieux & idées", icon: Lightbulb, page: "suggestions" as PageView, badgeCount: 0 },
            ].map((item) => {
              const Icon = item.icon;
              return <button key={item.title} type="button" onClick={() => { setClubOpen(false); setCurrentPage(item.page); }} className="flex min-h-[68px] w-full items-center gap-3 border-b border-black/[0.07] dark:border-white/[0.07] py-2.5 text-left last:border-0">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-black/[0.05] dark:bg-[#202020]"><Icon className="h-[19px] w-[19px] text-[#111111] dark:text-neutral-200" strokeWidth={1.8} /></span>
                <span className="min-w-0 flex-1"><span className="block break-words text-[12px] font-agrandir-extrabold leading-tight text-[#111111] dark:text-white">{item.title}</span><span className="mt-1 block text-[10px] leading-tight text-[#6E6E73] dark:text-neutral-400">{item.subtitle}</span></span>
                {item.badgeCount > 0 && (
                  <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#111111] text-white dark:bg-white dark:text-black text-[10px] font-agrandir-extrabold inline-flex items-center justify-center tabular-nums shrink-0">
                    {item.badgeCount > 99 ? '99+' : item.badgeCount}
                  </span>
                )}
                <ChevronRight className="h-[17px] w-[17px] shrink-0 text-[#86868B] dark:text-neutral-500" />
              </button>;
            })}
            {isSuperAdmin && (
              <button
                type="button"
                onClick={() => {
                  setClubOpen(false);
                  openAdminSection('overview');
                }}
                className="mt-2 flex min-h-[60px] w-full items-center gap-3 rounded-2xl bg-[#111111] text-white dark:bg-white dark:text-black px-3.5 py-2.5 text-left"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/15 dark:bg-black/10">
                  <Shield className="h-[18px] w-[18px]" strokeWidth={2} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[12px] font-agrandir-extrabold uppercase tracking-wider leading-tight">
                    {isEn ? 'Administration Console' : 'Console Administration'}
                  </span>
                  <span className="mt-0.5 block text-[10px] opacity-75 leading-tight">
                    {isEn ? 'Manage Store, events, CMS & members' : 'Gérer le Store, concerts, CMS & membres'}
                  </span>
                </span>
                <ChevronRight className="h-[17px] w-[17px] shrink-0 opacity-75" />
              </button>
            )}
          </motion.section>
        </div>
      )}
      <motion.nav
        initial={{ y: 24, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 400, damping: 32 }}
        aria-label={t('nav.mainNav')}
        className="fixed left-4 right-4 z-50 md:hidden select-none pointer-events-none"
        style={{
          bottom: 'max(0.75rem, env(safe-area-inset-bottom, 0px))',
        }}
      >
        <div
          className="pointer-events-auto mx-auto max-w-[440px] rounded-full border border-black/[0.10] dark:border-white/14 bg-white/92 dark:bg-[#121212]/90 backdrop-blur-2xl px-2 py-2 shadow-[0_12px_36px_rgba(0,0,0,0.14)] dark:shadow-[0_14px_42px_rgba(0,0,0,0.88)]"
          style={{ WebkitBackdropFilter: 'blur(28px)' }}
        >
          <div className="grid grid-cols-5 items-center">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <motion.button
                  key={item.id}
                  type="button"
                  onClick={item.onClick}
                  whileTap={{ scale: 0.9 }}
                  aria-label={item.ariaLabel}
                  aria-current={item.isActive ? 'page' : undefined}
                  className="relative flex h-[50px] w-full items-center justify-center rounded-full outline-none cursor-pointer"
                >
                  {item.isActive && (
                    <motion.div
                      layoutId="lumareelInstagramActivePill"
                      transition={{
                        type: 'spring',
                        stiffness: 450,
                        damping: 33,
                        mass: 0.72,
                      }}
                      className="absolute inset-0.5 rounded-full bg-black/[0.08] ring-1 ring-inset ring-black/[0.06] dark:bg-white/[0.16] dark:ring-white/15"
                    />
                  )}
                  <motion.div
                    animate={{
                      scale: item.isActive ? 1.06 : 1,
                    }}
                    transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                    className="relative z-10 flex items-center justify-center"
                  >
                    <Icon
                      aria-hidden="true"
                      fill={item.isActive && item.fillWhenActive ? 'currentColor' : 'none'}
                      className={`h-[24px] w-[24px] shrink-0 transition-colors duration-200 ${
                        item.isActive
                          ? 'text-[#111111] dark:text-white stroke-[2.2]'
                          : 'text-[#86868B] dark:text-neutral-400 stroke-[1.75]'
                      }`}
                    />
                    {((item.id === 'club' && clubNoveltyTotal > 0) ||
                      (item.id === 'profile' && noveltyBadges.unreadNotifications > 0)) && (
                      <span className="absolute -top-0.5 -right-1 w-2 h-2 rounded-full bg-[#111111] dark:bg-white ring-2 ring-white dark:ring-[#121212]" />
                    )}
                  </motion.div>
                </motion.button>
              );
            })}
          </div>
        </div>
      </motion.nav>
    </>
  );
};

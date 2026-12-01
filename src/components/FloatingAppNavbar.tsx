import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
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
  Camera,
  Lightbulb,
  Film,
  ChevronRight,
  Shield,
} from 'lucide-react';
import { animate, motion, useMotionValue, useReducedMotion } from 'framer-motion';
import { lockBodyScroll } from '../utils/scrollLock';

/**
 * Navigation mobile flottante en double capsule, compacte et animée.
 */
export const FloatingAppNavbar: React.FC = () => {
  const { currentPage, setCurrentPage, openAdminSection, currentUser, language, noveltyBadges, t } = useApp();
  const [clubOpen, setClubOpen] = useState(false);
  const navRowRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const centersRef = useRef<number[]>([]);
  const capWRef = useRef(0);
  // Source de vérité unique de la capsule active (px) : tap, drag et navigation l'écrivent tous.
  const capX = useMotionValue(0);
  const anim = useRef<ReturnType<typeof animate> | null>(null);
  const gesture = useRef({ armed: false, dragging: false, grab: 0, startX: 0, pointerId: -1 });
  const suppressClickRef = useRef(false);
  const prevActiveRef = useRef(-1);
  const [pressed, setPressed] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [capW, setCapW] = useState(0);
  const [measured, setMeasured] = useState(false);
  const reduceMotion = useReducedMotion();
  const { isStandalone } = usePWAInstall();
  const isSuperAdmin =
    currentUser?.role === 'super_admin' ||
    currentUser?.email?.toLowerCase() === 'bienaodylan428@gmail.com';
  const rewardsNoveltyCount =
    noveltyBadges.challenges + noveltyBadges.surprises + noveltyBadges.flash_sales;
  const clubNoveltyTotal =
    rewardsNoveltyCount + noveltyBadges.backstage + noveltyBadges.souvenirs;

  // Lock the page behind the Club sheet while preserving scrolling inside the sheet.
  useEffect(() => {
    if (!clubOpen) return;
    return lockBodyScroll();
  }, [clubOpen]);

  // Sur navigateur mobile web, le tiroir en haut à gauche gère la navigation.
  const hidden =
    !isStandalone ||
    currentPage === 'splash' ||
    currentPage === 'gate_scanner' ||
    currentPage === 'admin';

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
  const clubIndex = navItems.findIndex((item) => item.id === 'club');
  const activeIndex = clubOpen ? clubIndex : navItems.findIndex((item) => item.isActive);
  const activeIndexRef = useRef(activeIndex);
  activeIndexRef.current = activeIndex;

  /* Les centres des 5 destinations sont mesurés (jamais « largeur / 5 » supposé) ;
   * le drag écrit capX directement et toute animation est stoppée au toucher :
   * la capsule repart de sa position exacte, sans recul ni saut. */
  const measure = useCallback(() => {
    const row = navRowRef.current;
    if (!row) return false;
    const g = row.getBoundingClientRect();
    const rects = itemRefs.current.slice(0, 5).map((el) => el?.getBoundingClientRect());
    if (rects.length < 5 || rects.some((r) => !r || r.width === 0)) return false;
    centersRef.current = rects.map((r) => r!.left - g.left + r!.width / 2);
    const w = Math.max(0, rects[0]!.width - 8);
    capWRef.current = w;
    setCapW(w);
    return true;
  }, []);

  const moveTo = useCallback(
    (index: number, instant = false) => {
      const center = centersRef.current[index];
      if (center === undefined) return;
      const target = center - capWRef.current / 2;
      anim.current?.stop();
      if (instant || reduceMotion) {
        capX.set(target);
        return;
      }
      // Ressort quasi critique : stabilisation courte, sans rebond.
      anim.current = animate(capX, target, { type: 'spring', stiffness: 520, damping: 38, mass: 0.7 });
    },
    [capX, reduceMotion],
  );

  const nearestIndex = (capsuleCenter: number) => {
    let best = 0;
    let bestDist = Infinity;
    centersRef.current.forEach((c, i) => {
      const d = Math.abs(c - capsuleCenter);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    });
    return best;
  };

  const toLocalX = (clientX: number) =>
    clientX - (navRowRef.current?.getBoundingClientRect().left ?? 0);

  useLayoutEffect(() => {
    if (hidden) {
      setMeasured(false);
      prevActiveRef.current = -1;
      return;
    }
    const row = navRowRef.current;
    if (!row) return;
    const apply = () => {
      if (!measure()) return;
      setMeasured(true);
      const g = gesture.current;
      if (!g.armed && !g.dragging && activeIndexRef.current >= 0) {
        moveTo(activeIndexRef.current, true);
        prevActiveRef.current = activeIndexRef.current;
      }
    };
    apply();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(apply) : null;
    observer?.observe(row);
    window.addEventListener('resize', apply, { passive: true });
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', apply);
    };
  }, [hidden, measure, moveTo]);

  // Navigation (tap, retour, changement de page) : glisse depuis la position courante.
  useEffect(() => {
    if (hidden || !measured || activeIndex < 0) return;
    const g = gesture.current;
    if (g.armed || g.dragging) return;
    moveTo(activeIndex, prevActiveRef.current < 0);
    prevActiveRef.current = activeIndex;
  }, [activeIndex, hidden, measured, moveTo]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    setPressed(true);
    const g = gesture.current;
    g.dragging = false;
    g.armed = false;
    if (!measured || activeIndex < 0) return;
    const lx = toLocalX(e.clientX);
    const left = capX.get();
    if (lx >= left - 4 && lx <= left + capWRef.current + 4) {
      anim.current?.stop();
      capX.stop();
      g.armed = true;
      g.grab = lx - capX.get();
      g.startX = e.clientX;
      g.pointerId = e.pointerId;
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g.armed || e.pointerId !== g.pointerId) return;
    if (!g.dragging) {
      if (Math.abs(e.clientX - g.startX) < 4) return;
      g.dragging = true;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* capture indisponible : le suivi continue via les événements du conteneur */
      }
    }
    const cs = centersRef.current;
    const w = capWRef.current;
    const nx = Math.min(Math.max(toLocalX(e.clientX) - g.grab, cs[0] - w / 2), cs[cs.length - 1] - w / 2);
    capX.set(nx);
    const idx = nearestIndex(nx + w / 2);
    setDragIndex((prev) => (prev === idx ? prev : idx));
  };

  const endGesture = (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const g = gesture.current;
    setPressed(false);
    if (!g.dragging) {
      g.armed = false;
      return; // simple tap : le onClick du bouton gère la navigation
    }
    g.dragging = false;
    g.armed = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* déjà relâché */
    }
    suppressClickRef.current = true;
    window.setTimeout(() => {
      suppressClickRef.current = false;
    }, 80);
    const idx = nearestIndex(capX.get() + capWRef.current / 2);
    setDragIndex(null);
    if (cancelled) {
      moveTo(activeIndex >= 0 ? activeIndex : idx);
      return;
    }
    moveTo(idx); // depuis la position courante, jamais vers l'ancien onglet
    const item = navItems[idx];
    if (item.id === 'club' ? !clubOpen : idx !== activeIndex) item.onClick();
  };

  if (hidden) return null;

  return (
    <>
      {/* Barre de navigation flottante monochrome en capsule */}
      {clubOpen && (
        <div className="fixed inset-0 z-[40] flex items-end justify-center overscroll-none md:items-center" role="dialog" aria-modal="true" aria-label="LUMAREEL Club">
          <button type="button" className="absolute inset-0 bg-black/55 dark:bg-black/75 backdrop-blur-md" onClick={() => setClubOpen(false)} aria-label="Fermer le Club" />
          <motion.section initial={{ y: 36, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 36, opacity: 0 }} className="relative z-[45] mb-[calc(5.4rem+env(safe-area-inset-bottom,0px))] max-h-[calc(100svh-7.5rem-env(safe-area-inset-bottom,0px))] w-[calc(100%-1.25rem)] max-w-[520px] overflow-y-auto overscroll-contain rounded-[24px] border border-black/[0.08] dark:border-white/15 bg-white dark:bg-[#101010] px-5 pb-4 pt-4 shadow-2xl md:mb-0">
            <div className="mb-1 flex items-center justify-between border-b border-black/[0.08] dark:border-white/10 pb-3">
              <h2 className="text-[13px] font-agrandir-extrabold uppercase tracking-[0.12em] text-[#111111] dark:text-white">Club LUMAREEL</h2>
              <button type="button" onClick={() => setClubOpen(false)} className="flex h-9 w-9 items-center justify-center rounded-full bg-black/[0.06] dark:bg-[#242424] text-[#111111] dark:text-white cursor-pointer" aria-label="Fermer"><X className="h-4 w-4" /></button>
            </div>
            {[
              { title: isEn ? 'Privileges' : 'Les Privilèges', icon: Award, page: 'rewards' as PageView, badgeCount: rewardsNoveltyCount },
              { title: 'Backstage', icon: Film, page: 'backstage' as PageView, badgeCount: noveltyBadges.backstage },
              { title: isEn ? 'Memories' : 'Souvenirs', icon: Camera, page: 'memories' as PageView, badgeCount: noveltyBadges.souvenirs },
              { title: isEn ? 'Your Voice' : 'Ta Voix', icon: Lightbulb, page: 'suggestions' as PageView, badgeCount: 0 },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.title}
                  type="button"
                  onClick={() => { setClubOpen(false); setCurrentPage(item.page); }}
                  className="flex min-h-[58px] w-full items-center gap-3.5 border-b border-black/[0.07] dark:border-white/[0.07] py-2.5 text-left last:border-0 cursor-pointer"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-black/[0.05] dark:bg-[#202020]">
                    <Icon className="h-[18px] w-[18px] text-[#111111] dark:text-neutral-200" strokeWidth={1.7} />
                  </span>
                  <span className="min-w-0 flex-1 text-[15px] font-agrandir-semibold leading-tight text-[#111111] dark:text-white truncate">
                    {item.title}
                  </span>
                  {item.badgeCount > 0 && (
                    <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#111111] text-white dark:bg-white dark:text-black text-[10px] font-agrandir-extrabold inline-flex items-center justify-center tabular-nums shrink-0">
                      {item.badgeCount > 99 ? '99+' : item.badgeCount}
                    </span>
                  )}
                  <ChevronRight className="h-[17px] w-[17px] shrink-0 text-[#86868B] dark:text-neutral-500" />
                </button>
              );
            })}
            {isSuperAdmin && (
              <button
                type="button"
                onClick={() => {
                  setClubOpen(false);
                  openAdminSection('overview');
                }}
                className="mt-3 flex min-h-[54px] w-full items-center gap-3.5 rounded-2xl bg-[#111111] text-white dark:bg-white dark:text-black px-3.5 py-2.5 text-left cursor-pointer"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/15 dark:bg-black/10">
                  <Shield className="h-[17px] w-[17px]" strokeWidth={1.9} />
                </span>
                <span className="min-w-0 flex-1 text-[14px] font-agrandir-semibold leading-tight truncate">
                  {isEn ? 'Administration' : 'Administration'}
                </span>
                <ChevronRight className="h-[17px] w-[17px] shrink-0 opacity-75" />
              </button>
            )}
          </motion.section>
        </div>
      )}
      <motion.nav
        initial={reduceMotion ? false : { y: 22, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={reduceMotion ? { duration: 0.01 } : { type: 'spring', stiffness: 420, damping: 34 }}
        aria-label={t('nav.mainNav')}
        className="fixed left-3 right-3 z-50 md:hidden select-none pointer-events-none"
        style={{ bottom: 'max(0.85rem, env(safe-area-inset-bottom, 0px))' }}
      >
        <div
          className="pointer-events-auto relative isolate mx-auto max-w-[440px] px-1.5 py-1.5 touch-none"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={(e) => endGesture(e, false)}
          onPointerCancel={(e) => endGesture(e, true)}
          onPointerLeave={() => {
            if (!gesture.current.dragging) setPressed(false);
          }}
        >
          {/* Surface de verre : seule elle s'étend au toucher, les icônes ne sont jamais déformées */}
          <motion.div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 -z-10 overflow-hidden rounded-full border border-white/65 dark:border-white/15 bg-white/55 dark:bg-[#171717]/58 shadow-[0_10px_34px_rgba(0,0,0,0.16),inset_0_1px_0_rgba(255,255,255,0.72)] dark:shadow-[0_12px_38px_rgba(0,0,0,0.52),inset_0_1px_0_rgba(255,255,255,0.10)] backdrop-blur-[28px] backdrop-saturate-[180%]"
            style={{ WebkitBackdropFilter: 'blur(28px) saturate(180%)', originX: 0.5, originY: 0.5 }}
            animate={{ scaleX: pressed && !reduceMotion ? 1.03 : 1, scaleY: pressed && !reduceMotion ? 1.045 : 1 }}
            transition={reduceMotion ? { duration: 0.01 } : { type: 'spring', stiffness: 380, damping: 32 }}
          >
            <div className="absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-white/90 to-transparent dark:via-white/20" />
          </motion.div>
          <div ref={navRowRef} className="relative grid h-[58px] grid-cols-5 items-center">
            <motion.div
              aria-hidden="true"
              initial={false}
              animate={{
                scale: pressed && !reduceMotion ? 1.06 : 1,
                opacity: measured && (activeIndex >= 0 || dragIndex !== null) ? 1 : 0,
              }}
              transition={reduceMotion ? { duration: 0.01 } : { type: 'spring', stiffness: 420, damping: 30 }}
              className="pointer-events-none absolute left-0 top-[3px] bottom-[3px] z-10 rounded-full border border-white/80 dark:border-white/15 bg-white/70 dark:bg-white/[0.14] shadow-[0_2px_12px_rgba(0,0,0,0.07),inset_0_1px_0_rgba(255,255,255,0.9)] dark:shadow-[0_2px_14px_rgba(0,0,0,0.24),inset_0_1px_0_rgba(255,255,255,0.16)] backdrop-blur-xl"
              style={{ x: capX, width: capW }}
            />
            {navItems.map((item, i) => {
              const shown = dragIndex !== null ? i === dragIndex : i === activeIndex;
              const Icon = item.icon;
              return (
                <motion.button
                  key={item.id}
                  ref={(el) => {
                    itemRefs.current[i] = el;
                  }}
                  type="button"
                  onClick={() => {
                    if (suppressClickRef.current) return;
                    moveTo(i); // depuis la position courante, anime vers la cible
                    item.onClick();
                  }}
                  whileTap={reduceMotion ? undefined : { scale: 0.94 }}
                  aria-label={item.ariaLabel}
                  aria-current={item.isActive ? 'page' : undefined}
                  className="relative z-20 flex h-[58px] w-full items-center justify-center rounded-full outline-none cursor-pointer focus-visible:ring-2 focus-visible:ring-black/50 dark:focus-visible:ring-white/60"
                >
                  <motion.div
                    animate={{ scale: shown ? 1.075 : 1 }}
                    transition={reduceMotion ? { duration: 0.01 } : { type: 'spring', stiffness: 500, damping: 30 }}
                    className="relative flex items-center justify-center"
                  >
                    <Icon
                      aria-hidden="true"
                      fill={shown && item.fillWhenActive ? 'currentColor' : 'none'}
                      className={`h-[24px] w-[24px] shrink-0 transition-colors duration-200 ${
                        shown
                          ? 'text-[#111111] dark:text-white stroke-[2.2]'
                          : 'text-[#68686D] dark:text-neutral-300 stroke-[1.75]'
                      }`}
                    />
                    {((item.id === 'club' && clubNoveltyTotal > 0) ||
                      (item.id === 'profile' && noveltyBadges.unreadNotifications > 0)) && (
                      <span className="absolute -top-0.5 -right-1 w-2 h-2 rounded-full bg-[#111111] dark:bg-white ring-2 ring-white/80 dark:ring-[#292929]" />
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

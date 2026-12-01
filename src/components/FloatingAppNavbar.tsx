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
import { animate, motion, useMotionValue } from 'framer-motion';
import { lockBodyScroll } from '../utils/scrollLock';

/**
 * Barre de navigation flottante mobile style Instagram (App installée / standalone).
 * Barre minimaliste à angles doux, sans navigation en forme de pilule.
 */
export const FloatingAppNavbar: React.FC = () => {
  const { currentPage, setCurrentPage, openAdminSection, currentUser, language, noveltyBadges, t } = useApp();
  const [clubOpen, setClubOpen] = useState(false);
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

  /* ------------------------------------------------------------------
   * Capsule active : une seule source de vérité (MotionValue `x`, en px).
   * - tap, drag et changement de page pilotent tous cette même valeur ;
   * - le drag écrit x directement (aucune animation ne lutte contre le doigt) ;
   * - toute animation en cours est stoppée au début d'un geste : x conserve
   *   alors sa valeur courante exacte, sans saut ni recul ;
   * - les centres des 5 éléments sont mesurés (getBoundingClientRect).
   * ------------------------------------------------------------------ */
  const NAV_COUNT = 5;
  const gridRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const centersRef = useRef<number[]>([]);
  const capWRef = useRef(0);
  const x = useMotionValue(0);
  const anim = useRef<ReturnType<typeof animate> | null>(null);
  const gesture = useRef({ armed: false, dragging: false, grab: 0, startX: 0, pointerId: -1 });
  const suppressClickRef = useRef(false);
  const [pressed, setPressed] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [capW, setCapW] = useState(0);
  const [measured, setMeasured] = useState(false);

  const clubIndex = navItems.findIndex((item) => item.id === 'club');
  const activeIndex = clubOpen ? clubIndex : navItems.findIndex((item) => item.isActive);
  const activeIndexRef = useRef(activeIndex);
  activeIndexRef.current = activeIndex;
  const prevActiveRef = useRef(-1);

  const measure = useCallback(() => {
    const grid = gridRef.current;
    if (!grid) return false;
    const g = grid.getBoundingClientRect();
    const rects = itemRefs.current.slice(0, NAV_COUNT).map((el) => el?.getBoundingClientRect());
    if (rects.length < NAV_COUNT || rects.some((r) => !r || r.width === 0)) return false;
    centersRef.current = rects.map((r) => r!.left - g.left + r!.width / 2);
    const w = Math.max(0, rects[0]!.width - 8); // même inset que l'ancienne capsule (inset-1)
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
      if (instant) {
        x.set(target);
        return;
      }
      // Quasi critique (ζ≈1) : stabilisation courte, sans rebond.
      anim.current = animate(x, target, { type: 'spring', stiffness: 520, damping: 38, mass: 0.7 });
    },
    [x],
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
    clientX - (gridRef.current?.getBoundingClientRect().left ?? 0);

  // Mesure initiale + remesure au redimensionnement (rotation, clavier, etc.).
  useLayoutEffect(() => {
    if (hidden) {
      setMeasured(false);
      prevActiveRef.current = -1;
      return;
    }
    const grid = gridRef.current;
    if (!grid) return;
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
    const ro = new ResizeObserver(apply);
    ro.observe(grid);
    return () => ro.disconnect();
  }, [hidden, measure, moveTo]);

  // Navigation (tap, retour, changement de page) : glisse depuis la position courante.
  useEffect(() => {
    if (hidden || !measured || activeIndex < 0) return;
    const g = gesture.current;
    if (g.armed || g.dragging) return;
    // Capsule invisible jusque-là : on la place sans animation.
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
    const left = x.get();
    const w = capWRef.current;
    if (lx >= left - 4 && lx <= left + w + 4) {
      // Geste sur la capsule : on fige toute animation, x garde sa valeur exacte.
      anim.current?.stop();
      x.stop();
      g.armed = true;
      g.grab = lx - x.get();
      g.startX = e.clientX;
      g.pointerId = e.pointerId;
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g.armed || e.pointerId !== g.pointerId) return;
    const lx = toLocalX(e.clientX);
    if (!g.dragging) {
      if (Math.abs(e.clientX - g.startX) < 4) return;
      g.dragging = true; // g.grab (posé au toucher) est conservé : la capsule colle au doigt
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* capture non supportée : le suivi continue via les événements du conteneur */
      }
    }
    const cs = centersRef.current;
    const w = capWRef.current;
    const nx = Math.min(Math.max(lx - g.grab, cs[0] - w / 2), cs[cs.length - 1] - w / 2);
    x.set(nx);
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
    const idx = nearestIndex(x.get() + capWRef.current / 2);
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
      {/* Barre de navigation flottante monochrome, sans menus en pilule */}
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
          className="pointer-events-auto relative mx-auto max-w-[440px] px-2 py-2 touch-none"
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
            className="absolute inset-0 rounded-2xl border border-black/[0.10] dark:border-white/14 bg-white/92 dark:bg-[#121212]/90 backdrop-blur-2xl shadow-[0_12px_36px_rgba(0,0,0,0.14)] dark:shadow-[0_14px_42px_rgba(0,0,0,0.88)]"
            style={{ WebkitBackdropFilter: 'blur(28px)', originX: 0.5, originY: 0.5 }}
            animate={{ scaleX: pressed ? 1.03 : 1, scaleY: pressed ? 1.045 : 1 }}
            transition={{ type: 'spring', stiffness: 380, damping: 32 }}
          />
          <div ref={gridRef} className="relative grid grid-cols-5 items-center">
            {/* Capsule active unique, positionnée par la MotionValue x */}
            <motion.div
              aria-hidden="true"
              className="pointer-events-none absolute left-0 top-1 bottom-1 z-0 rounded-lg bg-black/[0.08] ring-1 ring-inset ring-black/[0.06] dark:bg-white/[0.16] dark:ring-white/15"
              style={{ x, width: capW }}
              initial={false}
              animate={{
                scale: pressed ? 1.07 : 1,
                opacity: measured && (activeIndex >= 0 || dragIndex !== null) ? 1 : 0,
              }}
              transition={{ type: 'spring', stiffness: 420, damping: 30 }}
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
                  aria-label={item.ariaLabel}
                  aria-current={item.isActive ? 'page' : undefined}
                  className="relative z-10 flex h-[50px] w-full items-center justify-center rounded-xl outline-none cursor-pointer"
                >
                  <motion.div
                    animate={{
                      scale: shown ? 1.06 : 1,
                    }}
                    transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                    className="relative z-10 flex items-center justify-center"
                  >
                    <Icon
                      aria-hidden="true"
                      fill={shown && item.fillWhenActive ? 'currentColor' : 'none'}
                      className={`h-[24px] w-[24px] shrink-0 transition-colors duration-200 ${
                        shown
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

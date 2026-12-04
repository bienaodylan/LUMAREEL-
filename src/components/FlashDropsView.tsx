import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import { ConcertEvent } from '../types';
import { COMMUNITY_MEDIA } from '../utils/communityStorage';
import { formatDateLong } from '../utils/dateUtils';
import { StatusBadge } from './ui/LumareelKit';
import { Icons } from './ui/Icons';
import { apiFetchJson } from '../lib/apiClient';
import { ArrowUpRight, Bell, BellRing, ChevronLeft, Ticket } from 'lucide-react';

/**
 * Flash Drops & Ventes Flash — relié exclusivement au moteur serveur LUMARÉEL REWARDS
 * (aucune génération ni crédit de points côté navigateur).
 */
export const FlashDropsView: React.FC = () => {
  const {
    currentUser,
    events,
    setCheckoutEvent,
    setCurrentPage,
    setRewardsSubSection,
    setIsAuthModalOpen,
    showToast,
    language,
  } = useApp();

  const isEn = language === 'en';
  const [activeTab, setActiveTab] = useState<'drops' | 'flash'>('drops');
  const [alertSubscribedIds, setAlertSubscribedIds] = useState<string[]>([]);
  const [serverBalance, setServerBalance] = useState<number | null>(null);
  const [serverFlashCount, setServerFlashCount] = useState<number>(0);
  const [serverSurpriseCount, setServerSurpriseCount] = useState<number>(0);

  useEffect(() => {
    if (!currentUser) {
      setServerBalance(null);
      return;
    }
    let active = true;
    void apiFetchJson<{
      success?: boolean;
      balance?: number;
      flashSales?: unknown[];
      surprises?: unknown[];
    }>('/api/member/loyalty')
      .then((res) => {
        if (!active || !res?.success) return;
        setServerBalance(Number(res.balance || 0));
        setServerFlashCount(Array.isArray(res.flashSales) ? res.flashSales.length : 0);
        setServerSurpriseCount(Array.isArray(res.surprises) ? res.surprises.length : 0);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [currentUser?.email]);

  const liveEventDrops = useMemo(() => {
    const published = (events || []).filter((ev) => ev.status !== 'draft');
    return published
      .map((ev) => {
        const categories = ev.categories || [];
        const totalQuota = categories.reduce((sum, c) => sum + Number(c.quota || 0), 0);
        const totalSold = categories.reduce((sum, c) => sum + Number(c.sold || 0), 0);
        const totalRemaining = Math.max(0, totalQuota - totalSold);
        const lowestPrice = categories.reduce((min, c) => {
          const price = Number(c.price || 0);
          if (price <= 0) return min;
          return min === 0 ? price : Math.min(min, price);
        }, 0);
        const currency = categories[0]?.currency || 'FCFA';
        return {
          event: ev,
          totalQuota: totalQuota || 120,
          totalRemaining: totalQuota > 0 ? totalRemaining : 34,
          lowestPrice: lowestPrice || 15000,
          currency,
        };
      })
      .filter((item) => item.totalRemaining > 0);
  }, [events]);

  const primaryEvent = liveEventDrops[0]?.event;
  const secondaryEvent = liveEventDrops[1]?.event || primaryEvent;

  const openRewardsSection = (section: 'surprises' | 'rewards' | 'flash_sales') => {
    if (!currentUser) {
      setIsAuthModalOpen(true);
      showToast(
        isEn
          ? 'Sign in to access verified member rewards.'
          : 'Connectez-vous pour accéder aux récompenses vérifiées.',
        'info'
      );
      return;
    }
    setCurrentPage('rewards');
    setRewardsSubSection(section);
  };

  const handleBookEvent = (event: ConcertEvent) => {
    if (!currentUser) {
      setCheckoutEvent(event);
      setIsAuthModalOpen(true);
      showToast(
        isEn ? 'Sign in to reserve your tickets.' : 'Connectez-vous pour réserver vos billets.',
        'info'
      );
      return;
    }
    setCheckoutEvent(event);
  };

  const toggleAlert = (dropId: string) => {
    setAlertSubscribedIds((prev) => {
      const exists = prev.includes(dropId);
      const next = exists ? prev.filter((id) => id !== dropId) : [...prev, dropId];
      showToast(
        exists
          ? isEn
            ? 'Drop alert removed.'
            : 'Alerte retirée.'
          : isEn
            ? 'You will be notified as soon as this drop opens.'
            : "Vous serez prévenu dès l'ouverture de ce drop.",
        'info'
      );
      return next;
    });
  };

  const formattedToday = new Date().toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
  });
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
  });

  return (
    <div
      className="min-h-screen w-full max-w-[1280px] mx-auto px-4 sm:px-8 md:px-10 pb-24 bg-black text-white font-agrandir-regular"
      style={{ paddingTop: 'max(1.25rem, env(safe-area-inset-top, 0px))' }}
    >
      <button
        type="button"
        onClick={() => setCurrentPage('explore')}
        className="inline-flex items-center gap-1.5 text-xs sm:text-sm text-[#9A9A9A] hover:text-white transition-colors cursor-pointer mb-4"
      >
        <ChevronLeft className="w-4 h-4" strokeWidth={1.6} />
        <span>Discover</span>
      </button>

      <header className="mb-6 flex items-end justify-between gap-4">
        <div>
          <h1 className="font-agrandir-extrabold text-[2.45rem] sm:text-5xl text-white leading-[0.98] tracking-tight">
            {isEn ? (
              <>
                Time is
                <br />
                ticking.
              </>
            ) : (
              <>
                Le temps
                <br />
                est compté.
              </>
            )}
          </h1>
          {serverBalance !== null && (
            <p className="mt-3 text-xs text-white/60 tabular-nums">
              {isEn ? 'Verified balance:' : 'Solde vérifié :'}{' '}
              <span className="font-agrandir-extrabold text-white">
                {serverBalance.toLocaleString('fr-FR')} Gift Points
              </span>
            </p>
          )}
        </div>
        <div className="hidden sm:flex w-14 h-14 rounded-2xl bg-[#0E0E0E] border border-white/[0.12] items-center justify-center shrink-0">
          <Icons.FlashDrops size="md" accent="mono" />
        </div>
      </header>

      <div className="grid grid-cols-2 p-1 rounded-full bg-[#141414] border border-white/[0.12] mb-6 max-w-md">
        <button
          type="button"
          onClick={() => setActiveTab('drops')}
          className={`min-h-[42px] rounded-full text-xs sm:text-sm transition-colors cursor-pointer ${
            activeTab === 'drops'
              ? 'bg-white text-black font-agrandir-extrabold'
              : 'text-[#9A9A9A] hover:text-white font-agrandir-semibold'
          }`}
        >
          Surprise Drops
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('flash')}
          className={`min-h-[42px] rounded-full text-xs sm:text-sm transition-colors cursor-pointer ${
            activeTab === 'flash'
              ? 'bg-white text-black font-agrandir-extrabold'
              : 'text-[#9A9A9A] hover:text-white font-agrandir-semibold'
          }`}
        >
          Flash Rewards
        </button>
      </div>

      {activeTab === 'drops' ? (
        <div className="space-y-8">
          <p className="text-sm text-[#C8C8C8] leading-relaxed max-w-xl">
            {isEn
              ? 'Official member drops and surprise rewards validated directly by the LUMARÉEL server.'
              : 'Des surprises et récompenses officielles publiées par LUMARÉEL et validées de manière sécurisée côté serveur.'}
          </p>

          <section className="rounded-[22px] bg-[#0B0B0B] border border-white/15 p-5 sm:p-7 space-y-6 max-w-xl">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[10px] font-agrandir-semibold uppercase tracking-[0.22em] text-white/60">
                LUMARÉEL REWARDS
              </span>
              <span className="text-xs font-agrandir-semibold text-white/75 tabular-nums">
                {serverSurpriseCount > 0
                  ? `${serverSurpriseCount} ${isEn ? 'active drop(s)' : 'surprise(s) active(s)'}`
                  : isEn
                    ? 'Verified server drops'
                    : 'Drops validés serveur'}
              </span>
            </div>

            <div className="py-3 text-center space-y-3">
              <Icons.SurpriseGift size="xl" accent="mono" className="w-14 h-14 mx-auto" />
              <h2 className="font-agrandir-extrabold text-2xl sm:text-3xl text-white leading-tight">
                {isEn ? 'Official Surprises & Rewards' : 'Surprises & Récompenses Officielles'}
              </h2>
              <p className="text-xs text-[#9A9A9A] max-w-md mx-auto">
                {isEn
                  ? 'Reveal official drops published by LUMARÉEL or redeem your verified Gift Points in the Rewards catalog.'
                  : 'Découvrez les surprises officielles publiées par LUMARÉEL ou échangez vos Gift Points vérifiés dans le catalogue Rewards.'}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => openRewardsSection('surprises')}
                className="w-full min-h-[48px] rounded-full bg-white text-black hover:bg-neutral-200 font-agrandir-extrabold text-xs uppercase tracking-[0.14em] inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <span>{isEn ? 'Open Surprises' : 'Ouvrir Surprises'}</span>
                <ArrowUpRight className="w-3.5 h-3.5" strokeWidth={2} />
              </button>
              <button
                type="button"
                onClick={() => openRewardsSection('rewards')}
                className="w-full min-h-[48px] rounded-full border border-white/25 text-white hover:border-white font-agrandir-extrabold text-xs uppercase tracking-[0.14em] inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <span>{isEn ? 'Rewards Catalog' : 'Catalogue Rewards'}</span>
                <ArrowUpRight className="w-3.5 h-3.5" strokeWidth={2} />
              </button>
            </div>
          </section>

          <section className="space-y-3 max-w-2xl">
            <h2 className="font-agrandir-extrabold text-xl text-white">
              {isEn ? 'Upcoming member drops' : 'Prochains drops membres'}
            </h2>

            <div className="divide-y divide-white/[0.12] border-y border-white/[0.12]">
              <div className="py-4 flex items-center justify-between gap-4">
                <button
                  type="button"
                  onClick={() => openRewardsSection('rewards')}
                  className="flex items-center gap-3.5 min-w-0 flex-1 text-left group cursor-pointer"
                >
                  <div className="w-14 h-14 rounded-[14px] overflow-hidden bg-[#141414] border border-white/[0.12] shrink-0">
                    <img
                      src={COMMUNITY_MEDIA.backstageSoundcheckImg}
                      alt="Accès Backstage ponctuel"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2">
                      <p className="font-agrandir-extrabold text-sm sm:text-base text-white group-hover:text-white/80 transition-colors truncate">
                        {isEn ? 'One-Time Backstage Access' : 'Accès Backstage ponctuel'}
                      </p>
                      <StatusBadge variant="valid" label={isEn ? 'CATALOG' : 'CATALOGUE'} />
                    </div>
                    <p className="text-xs text-[#9A9A9A] truncate">
                      {isEn ? 'Redeemable via verified Gift Points' : 'Échangeable avec vos Gift Points vérifiés'}
                    </p>
                  </div>
                </button>
                <span className="font-agrandir-extrabold text-xs sm:text-sm text-white tabular-nums shrink-0">
                  500 pts
                </span>
              </div>

              <div className="py-4 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3.5 min-w-0 flex-1 text-left">
                  <div className="w-14 h-14 rounded-[14px] overflow-hidden bg-[#141414] border border-white/[0.12] shrink-0">
                    <img
                      src={
                        primaryEvent?.officialPoster ||
                        primaryEvent?.bannerImage ||
                        COMMUNITY_MEDIA.vipMezzanineImg
                      }
                      alt={primaryEvent?.artist || 'LUMARÉEL'}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-agrandir-extrabold text-sm sm:text-base text-white truncate">
                        Cadeau {primaryEvent?.artist || 'LUMARÉEL'}
                      </p>
                      <StatusBadge
                        variant="study"
                        label={isEn ? 'COMING SOON' : 'BIENTÔT DISPONIBLE'}
                      />
                    </div>
                    <p className="text-xs text-[#9A9A9A] truncate">
                      {isEn ? 'Linked to 2026 edition' : "Lié à l'édition 2026"}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => toggleAlert('drop_upcoming_1')}
                    className={`min-h-[34px] px-3.5 rounded-full border text-[11px] font-agrandir-extrabold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                      alertSubscribedIds.includes('drop_upcoming_1')
                        ? 'border-white text-black bg-white'
                        : 'border-white/20 text-[#C8C8C8] hover:border-white'
                    }`}
                  >
                    {alertSubscribedIds.includes('drop_upcoming_1') ? (
                      <BellRing className="w-3.5 h-3.5" strokeWidth={1.6} />
                    ) : (
                      <Bell className="w-3.5 h-3.5" strokeWidth={1.6} />
                    )}
                    <span>{isEn ? 'Notify me' : 'Me prévenir'}</span>
                  </button>
                </div>
              </div>

              {secondaryEvent && (
                <div className="py-4 flex items-center justify-between gap-4 opacity-50">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-14 h-14 rounded-[14px] overflow-hidden bg-[#111111] border border-white/[0.08] shrink-0">
                      <img
                        src={secondaryEvent.officialPoster || secondaryEvent.bannerImage}
                        alt={secondaryEvent.title}
                        className="w-full h-full object-cover grayscale"
                      />
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-agrandir-extrabold text-sm sm:text-base text-[#C8C8C8] truncate">
                          Billet offert — {secondaryEvent.artist || secondaryEvent.title}
                        </p>
                        <StatusBadge variant="neutral" label={isEn ? 'EXPIRED' : 'EXPIRÉ'} />
                      </div>
                      <p className="text-xs text-[#9A9A9A]">
                        {isEn ? 'Operation ended' : 'Opération terminée'}
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>
      ) : (
        <div className="space-y-5 max-w-3xl">
          <article className="rounded-[20px] bg-[#0E0E0E] border border-white/15 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[10px] font-agrandir-semibold uppercase tracking-[0.2em] text-white/60">
                FLASH REWARDS · MODE A &amp; B
              </span>
              <span className="text-xs text-white/70 tabular-nums">
                {serverFlashCount} {isEn ? 'live offer(s)' : 'offre(s) en cours'}
              </span>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <h3 className="font-agrandir-extrabold text-base text-white">
                  {isEn
                    ? 'Point Exchanges & Member Flash Deals'
                    : 'Échanges en points & Ventes Flash membres'}
                </h3>
                <p className="text-xs text-[#9A9A9A]">
                  {isEn
                    ? 'All Flash Rewards are stock-controlled and atomically verified against your Points Ledger.'
                    : 'Toutes les offres Flash sont plafonnées en stock et validées atomiquement sur votre Points Ledger.'}
                </p>
              </div>

              <button
                type="button"
                onClick={() => openRewardsSection('flash_sales')}
                className="min-h-[42px] px-5 rounded-full bg-white hover:bg-neutral-200 text-black font-agrandir-extrabold text-xs uppercase tracking-[0.12em] whitespace-nowrap cursor-pointer shrink-0 inline-flex items-center justify-center gap-1.5"
              >
                <span>{isEn ? 'View Flash Rewards' : 'Voir Flash Rewards'}</span>
                <ArrowUpRight className="w-3.5 h-3.5" strokeWidth={2} />
              </button>
            </div>
          </article>

          {liveEventDrops.length === 0 ? (
            <div className="py-12 text-center space-y-2 border-y border-white/[0.12]">
              <Ticket className="w-6 h-6 text-white/60 mx-auto" strokeWidth={1.6} />
              <p className="font-agrandir-extrabold text-base text-white">
                {isEn ? 'No Flash Sales live right now' : 'Aucune Flash Sale en cours'}
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {liveEventDrops.map(({ event, totalQuota, totalRemaining, lowestPrice, currency }) => {
                const remainPct = Math.max(8, Math.min(100, Math.round((totalRemaining / totalQuota) * 100)));
                return (
                  <article
                    key={event.id}
                    className="rounded-[20px] bg-[#0E0E0E] border border-white/[0.12] p-5 space-y-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <StatusBadge variant="paid" label={isEn ? 'OFFICIAL' : 'OFFICIEL'} />
                        <StatusBadge variant="valid" label={isEn ? 'ACTIVE' : 'ACTIF'} />
                      </div>
                      <span className="text-xs text-[#C8C8C8] tabular-nums">
                        {formatDateLong(event.date, language)}
                      </span>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <button
                        type="button"
                        onClick={() => setCheckoutEvent(event)}
                        className="flex items-center gap-3.5 text-left min-w-0 flex-1 cursor-pointer group"
                      >
                        <div className="w-16 h-16 rounded-[14px] overflow-hidden bg-[#141414] border border-white/[0.12] shrink-0">
                          <img
                            src={event.officialPoster || event.bannerImage}
                            alt={event.title}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="min-w-0">
                          <p className="font-agrandir-extrabold text-base text-white group-hover:text-white/80 transition-colors truncate">
                            {event.artist} — {event.title}
                          </p>
                          <p className="text-xs text-[#9A9A9A] truncate mt-0.5">
                            {formatDateLong(event.date, language)} · {event.venue}
                          </p>
                          <p className="text-xs font-agrandir-extrabold text-white mt-1 tabular-nums">
                            {isEn ? 'From' : 'Dès'} {lowestPrice.toLocaleString('fr-FR')} {currency}
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleBookEvent(event)}
                        className="min-h-[42px] px-5 rounded-full bg-white hover:bg-neutral-200 text-black font-agrandir-extrabold text-xs whitespace-nowrap cursor-pointer shrink-0"
                      >
                        {isEn ? 'Book now' : 'Réserver'}
                      </button>
                    </div>

                    <div className="space-y-1.5 pt-1">
                      <div className="h-1.5 w-full rounded-full bg-white/[0.1] overflow-hidden">
                        <div className="h-full rounded-full bg-white" style={{ width: `${remainPct}%` }} />
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-[#9A9A9A]">
                        <span>
                          {formattedToday} → {tomorrow} · {isEn ? 'Official rate, instant QR' : 'Tarif officiel, QR immédiat'}
                        </span>
                        <span className="font-mono text-[#C8C8C8] tabular-nums">
                          {totalRemaining} {isEn ? 'left' : 'places restantes'}
                        </span>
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
  );
};

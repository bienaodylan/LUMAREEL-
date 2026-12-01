import React, { useEffect, useState } from 'react';
import { ArrowLeft, ArrowUpRight, Check, Clock, Loader2, Ticket } from 'lucide-react';
import { ActiveFlashCheckoutOffer, ConcertEvent } from '../../types';
import { ClubFlashSaleItem, isSafeMediaUrl } from './types';

interface FlashSalesViewProps {
  flashSales: ClubFlashSaleItem[];
  events: ConcertEvent[];
  balance: number;
  loading: boolean;
  isEn: boolean;
  claimingFlashId: string | null;
  onBack: () => void;
  onLaunchConcertCheckout: (event: ConcertEvent, offer: ActiveFlashCheckoutOffer) => void;
  onClaimStandalone: (offerId: string) => Promise<void>;
}

function formatRemainingTime(endsAt: string, nowMs: number): string | null {
  const diff = new Date(endsAt).getTime() - nowMs;
  if (!Number.isFinite(diff) || diff <= 0) return null;
  const totalMinutes = Math.floor(diff / 60000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `${days}j ${hours}h`;
  if (hours > 0) return `${hours}h ${String(minutes).padStart(2, '0')}m`;
  return `${Math.max(1, minutes)} min`;
}

export const FlashSalesView: React.FC<FlashSalesViewProps> = ({
  flashSales,
  events,
  balance,
  loading,
  isEn,
  claimingFlashId,
  onBack,
  onLaunchConcertCheckout,
  onClaimStandalone,
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());

  const hasTimedOffer = flashSales.some((f) => Boolean(f.endsAt));
  useEffect(() => {
    if (!hasTimedOffer) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, [hasTimedOffer]);

  const resolveOfferDisplay = (offer: ClubFlashSaleItem) => {
    const linkedEvent = offer.eventId
      ? events.find((e) => e.id === offer.eventId || e.slug === offer.eventId) || null
      : null;
    const linkedCategory =
      linkedEvent && offer.ticketCategoryId
        ? linkedEvent.categories.find((c) => c.id === offer.ticketCategoryId) || null
        : linkedEvent?.categories?.[0] || null;

    const originalPrice =
      offer.originalPrice && offer.originalPrice > 0
        ? offer.originalPrice
        : linkedCategory?.price || null;
    const promoPrice =
      typeof offer.promotionalPrice === 'number'
        ? offer.promotionalPrice
        : typeof offer.priceAmount === 'number'
          ? offer.priceAmount
          : originalPrice;

    let discountBadge: string | null = null;
    if (offer.discountType === 'percentage' && offer.discountValue) {
      discountBadge = `-${offer.discountValue} %`;
    } else if (
      originalPrice &&
      promoPrice !== null &&
      promoPrice < originalPrice
    ) {
      const pct = Math.round(((originalPrice - promoPrice) / originalPrice) * 100);
      if (pct > 0) discountBadge = `-${pct} %`;
    }

    const poster =
      (isSafeMediaUrl(offer.coverUrl) && offer.coverUrl) ||
      linkedEvent?.officialPoster ||
      linkedEvent?.bannerImage ||
      linkedEvent?.artistPortrait ||
      '';

    const categoryLabel = offer.ticketCategoryName || linkedCategory?.name || '';
    const isSoldOut = typeof offer.remainingStock === 'number' && offer.remainingStock <= 0;
    const reachedUserLimit =
      Boolean(offer.maxPerUser) &&
      Number(offer.userClaimedCount || (offer.userClaimed ? 1 : 0)) >= Number(offer.maxPerUser);

    return {
      linkedEvent,
      linkedCategory,
      originalPrice,
      promoPrice,
      discountBadge,
      poster,
      categoryLabel,
      isSoldOut,
      reachedUserLimit,
    };
  };

  const handleAction = (offer: ClubFlashSaleItem) => {
    const info = resolveOfferDisplay(offer);
    if (info.isSoldOut || info.reachedUserLimit || offer.isUpcoming) return;

    if (info.linkedEvent) {
      onLaunchConcertCheckout(info.linkedEvent, {
        flashSaleId: offer.id,
        title: offer.title,
        eventId: info.linkedEvent.id,
        ticketCategoryId: offer.ticketCategoryId || info.linkedCategory?.id || null,
        ticketCategoryName: info.categoryLabel || null,
        discountType: offer.discountType,
        discountValue: offer.discountValue ?? null,
        originalPrice: info.originalPrice,
        promotionalPrice: info.promoPrice,
        maxPerUser: offer.maxPerUser ?? 1,
        remainingStock: offer.remainingStock ?? null,
        endsAt: offer.endsAt,
      });
      return;
    }

    void onClaimStandalone(offer.id);
  };

  const featuredOffer = flashSales[0] || null;
  const secondaryOffers = flashSales.slice(1);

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
          {isEn ? 'Flash Sales' : 'Ventes Flash'}
        </h1>
      </header>

      {loading && flashSales.length === 0 ? (
        <div className="py-12 flex items-center justify-center gap-2 text-xs text-black/50 dark:text-white/50">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>{isEn ? 'Loading…' : 'Chargement…'}</span>
        </div>
      ) : !featuredOffer ? (
        <div className="py-14 text-center border-t border-b border-black/10 dark:border-white/10">
          <p className="text-sm text-black/55 dark:text-white/55">
            {isEn ? 'No active flash sales right now.' : 'Aucune vente flash active.'}
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* HERO ÉDITORIAL — OFFRE CONCERT VEDETTE */}
          {(() => {
            const info = resolveOfferDisplay(featuredOffer);
            const countdown = featuredOffer.endsAt
              ? formatRemainingTime(featuredOffer.endsAt, nowMs)
              : null;
            const isBusy = claimingFlashId === featuredOffer.id;

            return (
              <article className="overflow-hidden rounded-[24px] border border-black/12 dark:border-white/14 bg-white dark:bg-[#0D0D0D] grid grid-cols-1 md:grid-cols-12">
                {/* Visuel concert */}
                <div className="relative md:col-span-5 aspect-[4/3] md:aspect-auto md:min-h-[300px] bg-[#111111] overflow-hidden">
                  {info.poster ? (
                    <img
                      src={info.poster}
                      alt={featuredOffer.title}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-white/25">
                      <Ticket className="w-10 h-10" strokeWidth={1.3} />
                    </div>
                  )}
                  {info.discountBadge && (
                    <span className="absolute top-3.5 left-3.5 rounded-full bg-black/85 text-white border border-white/20 px-3 py-1 text-[11px] font-agrandir-extrabold tabular-nums backdrop-blur-md">
                      {info.discountBadge}
                    </span>
                  )}
                </div>

                {/* Contenu éditorial concert */}
                <div className="md:col-span-7 p-5 sm:p-7 flex flex-col justify-between gap-6">
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-black/50 dark:text-white/50">
                      {info.categoryLabel && (
                        <span className="uppercase tracking-[0.16em] font-agrandir-semibold text-[#111111] dark:text-white">
                          {info.categoryLabel}
                        </span>
                      )}
                      {info.linkedEvent?.venue && (
                        <>
                          <span>·</span>
                          <span className="truncate">{info.linkedEvent.venue}</span>
                        </>
                      )}
                    </div>

                    <h2 className="font-agrandir-extrabold text-xl sm:text-2xl tracking-tight leading-snug text-[#111111] dark:text-white">
                      {featuredOffer.title}
                    </h2>

                    {/* Méta réelles uniquement (stock réel + compte à rebours réel) */}
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-black/55 dark:text-white/55">
                      {typeof featuredOffer.remainingStock === 'number' && (
                        <span className="tabular-nums">
                          {featuredOffer.remainingStock > 0
                            ? `${featuredOffer.remainingStock} ${
                                isEn
                                  ? featuredOffer.remainingStock > 1
                                    ? 'tickets left'
                                    : 'ticket left'
                                  : featuredOffer.remainingStock > 1
                                    ? 'billets restants'
                                    : 'billet restant'
                              }`
                            : isEn
                              ? 'Sold out'
                              : 'Épuisé'}
                        </span>
                      )}
                      {countdown && (
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Clock className="w-3.5 h-3.5" strokeWidth={1.6} />
                          <span>{countdown}</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Tarification & CTA */}
                  <div className="pt-4 border-t border-black/10 dark:border-white/10 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                    <div className="space-y-0.5">
                      {info.originalPrice &&
                        info.promoPrice !== null &&
                        info.promoPrice < info.originalPrice && (
                          <p className="text-xs font-mono text-black/40 dark:text-white/40 line-through tabular-nums">
                            {info.originalPrice.toLocaleString('fr-FR')} {featuredOffer.currency}
                          </p>
                        )}
                      {info.promoPrice !== null && (
                        <p className="font-agrandir-extrabold text-2xl sm:text-3xl tracking-tight tabular-nums text-[#111111] dark:text-white">
                          {info.promoPrice.toLocaleString('fr-FR')}{' '}
                          <span className="text-xs font-agrandir-semibold text-black/50 dark:text-white/50">
                            {featuredOffer.currency}
                          </span>
                        </p>
                      )}
                    </div>

                    {info.reachedUserLimit ? (
                      <span className="min-h-[46px] px-5 rounded-full border border-black/15 dark:border-white/15 text-xs font-agrandir-semibold inline-flex items-center justify-center gap-1.5 text-black/60 dark:text-white/60">
                        <Check className="w-3.5 h-3.5" />
                        <span>{isEn ? 'Purchased' : 'Obtenu'}</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={info.isSoldOut || Boolean(featuredOffer.isUpcoming) || isBusy}
                        onClick={() => handleAction(featuredOffer)}
                        className="min-h-[48px] px-6 rounded-full bg-[#111111] text-white dark:bg-white dark:text-black text-xs font-agrandir-extrabold inline-flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-35 transition-opacity cursor-pointer"
                      >
                        {isBusy ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <>
                            <span>
                              {info.isSoldOut
                                ? isEn
                                  ? 'Sold out'
                                  : 'Épuisé'
                                : featuredOffer.isUpcoming
                                  ? isEn
                                    ? 'Upcoming'
                                    : 'À venir'
                                  : featuredOffer.actionLabel || (isEn ? 'Buy' : 'Acheter')}
                            </span>
                            {!info.isSoldOut && !featuredOffer.isUpcoming && (
                              <ArrowUpRight className="w-3.5 h-3.5" strokeWidth={2} />
                            )}
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })()}

          {/* OFFRES SECONDAIRES — FORMAT COMPACT */}
          {secondaryOffers.length > 0 && (
            <div className="space-y-3">
              {secondaryOffers.map((offer) => {
                const info = resolveOfferDisplay(offer);
                const countdown = offer.endsAt ? formatRemainingTime(offer.endsAt, nowMs) : null;
                const isBusy = claimingFlashId === offer.id;

                return (
                  <article
                    key={offer.id}
                    className="rounded-[20px] border border-black/10 dark:border-white/12 bg-white dark:bg-[#0D0D0D] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="flex items-center gap-4 min-w-0">
                      <div className="w-16 h-20 sm:w-20 sm:h-20 rounded-[14px] overflow-hidden bg-[#141414] shrink-0 relative">
                        {info.poster ? (
                          <img
                            src={info.poster}
                            alt={offer.title}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-white/30">
                            <Ticket className="w-5 h-5" />
                          </div>
                        )}
                      </div>

                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          {info.discountBadge && (
                            <span className="text-[10px] font-agrandir-extrabold px-2 py-0.5 rounded-full bg-[#111111] text-white dark:bg-white dark:text-black tabular-nums">
                              {info.discountBadge}
                            </span>
                          )}
                          {info.categoryLabel && (
                            <span className="text-[10px] uppercase tracking-[0.14em] text-black/50 dark:text-white/50 font-agrandir-semibold">
                              {info.categoryLabel}
                            </span>
                          )}
                        </div>
                        <h3 className="text-sm sm:text-base font-agrandir-extrabold text-[#111111] dark:text-white truncate">
                          {offer.title}
                        </h3>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-black/50 dark:text-white/50">
                          {typeof offer.remainingStock === 'number' && (
                            <span className="tabular-nums">
                              {offer.remainingStock > 0
                                ? `${offer.remainingStock} ${
                                    isEn
                                      ? 'left'
                                      : offer.remainingStock > 1
                                        ? 'billets restants'
                                        : 'billet restant'
                                  }`
                                : isEn
                                  ? 'Sold out'
                                  : 'Épuisé'}
                            </span>
                          )}
                          {countdown && <span className="tabular-nums">{countdown}</span>}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-4 pt-3 sm:pt-0 border-t sm:border-t-0 border-black/8 dark:border-white/8 shrink-0">
                      <div className="text-left sm:text-right">
                        {info.originalPrice &&
                          info.promoPrice !== null &&
                          info.promoPrice < info.originalPrice && (
                            <p className="text-[11px] font-mono text-black/40 dark:text-white/40 line-through tabular-nums">
                              {info.originalPrice.toLocaleString('fr-FR')} {offer.currency}
                            </p>
                          )}
                        {info.promoPrice !== null && (
                          <p className="font-agrandir-extrabold text-base sm:text-lg tabular-nums">
                            {info.promoPrice.toLocaleString('fr-FR')} {offer.currency}
                          </p>
                        )}
                      </div>

                      {info.reachedUserLimit ? (
                        <span className="min-h-[42px] px-4 rounded-full border border-black/15 dark:border-white/15 text-xs font-agrandir-semibold inline-flex items-center gap-1 text-black/55 dark:text-white/55">
                          <Check className="w-3.5 h-3.5" />
                          <span>{isEn ? 'Purchased' : 'Obtenu'}</span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={info.isSoldOut || Boolean(offer.isUpcoming) || isBusy}
                          onClick={() => handleAction(offer)}
                          className="min-h-[42px] px-5 rounded-full bg-[#111111] text-white dark:bg-white dark:text-black text-xs font-agrandir-extrabold disabled:opacity-35 transition-opacity cursor-pointer"
                        >
                          {isBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : info.isSoldOut ? (
                            isEn ? 'Sold out' : 'Épuisé'
                          ) : (
                            offer.actionLabel || (isEn ? 'Buy' : 'Acheter')
                          )}
                        </button>
                      )}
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

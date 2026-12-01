import React from 'react';
import { ArrowLeft, ArrowUpRight, Check, Loader2, Zap } from 'lucide-react';
import { ActiveFlashCheckoutOffer, ConcertEvent } from '../../types';
import { ClubFlashSaleItem, isSafeMediaUrl } from './types';

interface FlashSalesViewProps {
  flashSales: ClubFlashSaleItem[];
  events: ConcertEvent[];
  balance: number;
  loading: boolean;
  isEn: boolean;
  claimingFlashId: string | null;
  onBack?: () => void;
  onLaunchConcertCheckout: (event: ConcertEvent, offer: ActiveFlashCheckoutOffer) => void;
  onClaimStandalone: (offerId: string) => Promise<void>;
}

export const FlashSalesView: React.FC<FlashSalesViewProps> = ({
  flashSales,
  events,
  loading,
  isEn,
  claimingFlashId,
  onBack,
  onLaunchConcertCheckout,
  onClaimStandalone,
}) => {
  const formatShortDate = (iso?: string | null) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString(isEn ? 'en-US' : 'fr-FR', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const resolveOfferMeta = (offer: ClubFlashSaleItem) => {
    const linkedEvent = offer.eventId
      ? events.find((e) => e.id === offer.eventId || e.slug === offer.eventId) || null
      : null;

    const linkedCat =
      linkedEvent && offer.ticketCategoryId
        ? linkedEvent.categories.find((c) => c.id === offer.ticketCategoryId) || null
        : linkedEvent?.categories?.[0] || null;

    const originalPrice =
      typeof offer.originalPrice === 'number' && offer.originalPrice > 0
        ? offer.originalPrice
        : linkedCat?.price ?? null;

    const promoPrice =
      typeof offer.promotionalPrice === 'number'
        ? offer.promotionalPrice
        : typeof offer.priceAmount === 'number'
          ? offer.priceAmount
          : originalPrice;

    const discountBadge =
      offer.discountType === 'percentage' &&
      typeof offer.discountValue === 'number' &&
      offer.discountValue > 0
        ? `-${Math.round(offer.discountValue)} %`
        : originalPrice && promoPrice !== null && promoPrice < originalPrice
          ? `-${Math.round(((originalPrice - promoPrice) / originalPrice) * 100)} %`
          : offer.priceLabel || null;

    const linkedEventCover =
      linkedEvent?.bannerImage || linkedEvent?.officialPoster || linkedEvent?.coverImage || '';
    const coverUrl = isSafeMediaUrl(offer.coverUrl)
      ? offer.coverUrl
      : isSafeMediaUrl(linkedEventCover)
        ? linkedEventCover
        : '';

    const soldOut =
      typeof offer.remainingStock === 'number' && offer.remainingStock <= 0;
    const maxPerUser =
      typeof offer.maxPerUser === 'number' && offer.maxPerUser > 0 ? offer.maxPerUser : null;
    const userReachedLimit =
      maxPerUser !== null && (offer.userClaimedCount || 0) >= maxPerUser;
    const isUpcoming = Boolean(offer.isUpcoming);
    const currency = offer.currency || 'FCFA';

    const canBuy = !soldOut && !isUpcoming && !userReachedLimit;

    const handleBuy = () => {
      if (!canBuy) return;
      if (linkedEvent && promoPrice !== null) {
        onLaunchConcertCheckout(linkedEvent, {
          flashSaleId: offer.id,
          title: offer.title,
          eventId: linkedEvent.id,
          ticketCategoryId: linkedCat?.id || null,
          ticketCategoryName: linkedCat?.name || offer.ticketCategoryName || '',
          originalPrice: originalPrice ?? promoPrice,
          promotionalPrice: promoPrice,
          discountType: offer.discountType,
          discountValue: offer.discountValue ?? null,
          remainingStock: offer.remainingStock ?? null,
          maxPerUser,
        });
        return;
      }
      if (offer.actionUrl && /^https?:\/\//i.test(offer.actionUrl)) {
        window.location.href = offer.actionUrl;
        return;
      }
      void onClaimStandalone(offer.id);
    };

    return {
      linkedEvent,
      linkedCat,
      originalPrice,
      promoPrice,
      discountBadge,
      coverUrl,
      soldOut,
      userReachedLimit,
      isUpcoming,
      currency,
      canBuy,
      handleBuy,
    };
  };

  // Une mise en avant n'est appliquée QUE si explicitement configurée (`isFeatured === true`).
  // Sinon, TOUTES les offres ont exactement la même géométrie et les mêmes proportions.
  const explicitFeatured = flashSales.find((item) => item.isFeatured === true) || null;
  const gridOffers = explicitFeatured
    ? flashSales.filter((item) => item.id !== explicitFeatured.id)
    : flashSales;

  const renderUniformCard = (offer: ClubFlashSaleItem, featured = false) => {
    const meta = resolveOfferMeta(offer);
    const isClaiming = claimingFlashId === offer.id;

    return (
      <article
        key={offer.id}
        className={`rounded-[20px] border border-black/10 dark:border-white/12 bg-white dark:bg-[#0B0B0B] overflow-hidden flex flex-col h-full ${
          featured ? 'md:grid md:grid-cols-12' : ''
        }`}
      >
        {/* VISUEL — PROPORTION IDENTIQUE POUR CHAQUE CARTE */}
        <div
          className={`relative w-full aspect-[16/10] bg-black/5 dark:bg-white/5 overflow-hidden shrink-0 ${
            featured ? 'md:col-span-6 md:aspect-auto md:h-full md:min-h-[290px]' : ''
          }`}
        >
          {meta.coverUrl ? (
            <img
              src={meta.coverUrl}
              alt={offer.title}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center bg-[#0D0D0D] text-white/30">
              <Zap className="w-7 h-7" strokeWidth={1.4} />
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/72 via-black/15 to-transparent" />

          {/* Badge réduction unique & sobre */}
          <div className="absolute top-3.5 left-3.5 right-3.5 flex items-center justify-between gap-2">
            <span className="px-2.5 py-1 rounded bg-black/78 text-white border border-white/15 text-[10px] uppercase tracking-[0.18em] font-agrandir-semibold backdrop-blur-sm">
              {meta.soldOut
                ? isEn
                  ? 'Sold out'
                  : 'Épuisée'
                : meta.isUpcoming
                  ? isEn
                    ? 'Upcoming'
                    : 'Bientôt'
                  : featured
                    ? isEn
                      ? 'Featured'
                      : 'À la une'
                    : isEn
                      ? 'Flash'
                      : 'Flash'}
            </span>
            {meta.discountBadge && (
              <span className="px-2.5 py-1 rounded bg-white text-black text-[11px] font-agrandir-extrabold tabular-nums">
                {meta.discountBadge}
              </span>
            )}
          </div>

          {/* Stock restant en bas à gauche */}
          {typeof offer.remainingStock === 'number' && !meta.isUpcoming && (
            <div className="absolute bottom-3 left-3.5">
              <span className="text-[11px] font-agrandir-semibold text-white/92 tracking-wide">
                {offer.remainingStock <= 0
                  ? isEn
                    ? 'Sold out'
                    : 'Épuisé'
                  : offer.remainingStock === 1
                    ? isEn
                      ? '1 ticket remaining'
                      : '1 billet restant'
                    : isEn
                      ? `${offer.remainingStock} tickets remaining`
                      : `${offer.remainingStock} billets restants`}
              </span>
            </div>
          )}
        </div>

        {/* CONTENU & TARIFICATION ALIGNÉE */}
        <div
          className={`p-5 sm:p-6 flex flex-col flex-1 justify-between gap-5 ${
            featured ? 'md:col-span-6' : ''
          }`}
        >
          <div className="space-y-2">
            {meta.linkedEvent && (
              <p className="text-[11px] uppercase tracking-[0.14em] text-black/48 dark:text-white/48 font-agrandir-semibold truncate">
                {meta.linkedEvent.artist}
                {meta.linkedCat?.name ? ` · ${meta.linkedCat.name}` : ''}
              </p>
            )}
            <h2 className="font-agrandir-extrabold text-lg sm:text-xl tracking-tight leading-snug line-clamp-2">
              {offer.title}
            </h2>
            {offer.description && (
              <p className="text-xs sm:text-[13px] text-black/58 dark:text-white/58 leading-relaxed line-clamp-2">
                {offer.description}
              </p>
            )}
          </div>

          {/* PIED DE CARTE ALIGNÉ (PRIX + CTA) */}
          <div className="pt-4 border-t border-black/8 dark:border-white/10 space-y-4 mt-auto">
            <div className="flex items-baseline justify-between gap-3 flex-wrap">
              <div className="flex items-baseline gap-2.5 flex-wrap">
                {meta.promoPrice !== null && (
                  <span className="font-agrandir-extrabold text-2xl tabular-nums leading-none">
                    {meta.promoPrice.toLocaleString('fr-FR')}{' '}
                    <span className="text-xs font-agrandir-semibold opacity-60">
                      {meta.currency}
                    </span>
                  </span>
                )}
                {meta.originalPrice !== null &&
                  meta.promoPrice !== null &&
                  meta.promoPrice < meta.originalPrice && (
                    <span className="text-xs text-black/40 dark:text-white/40 line-through tabular-nums">
                      {meta.originalPrice.toLocaleString('fr-FR')} {meta.currency}
                    </span>
                  )}
              </div>

              {offer.endsAt && !meta.isUpcoming && (
                <span className="text-[11px] text-black/45 dark:text-white/45 tabular-nums">
                  {isEn ? 'Ends' : 'Jusqu’au'} {formatShortDate(offer.endsAt)}
                </span>
              )}
              {meta.isUpcoming && offer.startsAt && (
                <span className="text-[11px] text-black/45 dark:text-white/45 tabular-nums">
                  {formatShortDate(offer.startsAt)}
                </span>
              )}
            </div>

            {meta.userReachedLimit ? (
              <div className="w-full min-h-[44px] px-4 rounded-full border border-black/15 dark:border-white/15 flex items-center justify-center gap-2 text-xs font-agrandir-semibold text-black/65 dark:text-white/65">
                <Check className="w-3.5 h-3.5" strokeWidth={2} />
                <span>
                  {offer.userClaimCode
                    ? `${isEn ? 'Reserved' : 'Réservé'} · ${offer.userClaimCode}`
                    : isEn
                      ? 'Already purchased'
                      : 'Offre déjà utilisée'}
                </span>
              </div>
            ) : (
              <button
                type="button"
                disabled={!meta.canBuy || isClaiming}
                onClick={meta.handleBuy}
                className="w-full min-h-[46px] px-5 rounded-full bg-[#111111] text-white dark:bg-white dark:text-black font-agrandir-extrabold text-xs uppercase tracking-[0.14em] inline-flex items-center justify-center gap-2 disabled:opacity-35 hover:opacity-90 transition-opacity cursor-pointer"
              >
                {isClaiming ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>{isEn ? 'Processing…' : 'Validation…'}</span>
                  </>
                ) : meta.soldOut ? (
                  <span>{isEn ? 'Sold out' : 'Épuisé'}</span>
                ) : meta.isUpcoming ? (
                  <span>{isEn ? 'Opening soon' : 'Bientôt disponible'}</span>
                ) : (
                  <>
                    <span>
                      {offer.actionLabel ||
                        (meta.linkedEvent
                          ? isEn
                            ? 'Buy now'
                            : 'Acheter'
                          : isEn
                            ? 'Claim offer'
                            : 'Profiter de l’offre')}
                    </span>
                    <ArrowUpRight className="w-3.5 h-3.5" strokeWidth={2} />
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </article>
    );
  };

  return (
    <div className="space-y-8">
      {/* EN-TÊTE SOBRE */}
      <header className="pb-5 border-b border-black/10 dark:border-white/10 space-y-2.5">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 text-xs font-agrandir-semibold text-black/60 dark:text-white/60 hover:text-black dark:hover:text-white transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" strokeWidth={1.6} />
            <span>{isEn ? 'Back' : 'Retour'}</span>
          </button>
        )}
        <div className="flex items-end justify-between gap-4">
          <div className="space-y-1">
            <p className="text-[10px] uppercase tracking-[0.24em] text-black/45 dark:text-white/45 font-agrandir-semibold">
              LUMAREEL
            </p>
            <h1 className="font-agrandir-extrabold text-2xl sm:text-4xl tracking-tight">
              {isEn ? 'Flash Sales' : 'Ventes Flash'}
            </h1>
          </div>
          {flashSales.length > 0 && (
            <span className="text-xs text-black/50 dark:text-white/50 tabular-nums">
              {flashSales.length}{' '}
              {isEn
                ? flashSales.length > 1
                  ? 'offers'
                  : 'offer'
                : flashSales.length > 1
                  ? 'offres'
                  : 'offre'}
            </span>
          )}
        </div>
      </header>

      {loading && flashSales.length === 0 ? (
        <div className="py-16 flex items-center justify-center gap-2 text-xs text-black/50 dark:text-white/50">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>{isEn ? 'Loading…' : 'Chargement…'}</span>
        </div>
      ) : flashSales.length === 0 ? (
        <div className="py-16 text-center border-t border-b border-black/10 dark:border-white/10 space-y-2">
          <p className="font-agrandir-extrabold text-base">
            {isEn ? 'No active flash sales' : 'Aucune vente flash en cours'}
          </p>
          <p className="text-xs text-black/50 dark:text-white/50">
            {isEn
              ? 'Limited-time ticket drops appear here as soon as they go live.'
              : 'Les offres à durée limitée apparaissent ici dès leur ouverture.'}
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Offre explicitement mise en avant UNIQUEMENT si configurée ainsi */}
          {explicitFeatured && renderUniformCard(explicitFeatured, true)}

          {/* Grille strictement uniforme : même hauteur, même ratio image, même hiérarchie */}
          {gridOffers.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch">
              {gridOffers.map((offer) => renderUniformCard(offer, false))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

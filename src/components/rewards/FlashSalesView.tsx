import React, { useState } from 'react';
import { ArrowLeft, ArrowUpRight, Check, Copy, Loader2, Lock, Zap } from 'lucide-react';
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
  onClaimStandalone: (offerId: string, idempotencyKey?: string) => Promise<void>;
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
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      window.setTimeout(() => setCopiedCode(null), 2000);
    } catch {
      // ignore clipboard failures
    }
  };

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

    const pointsCost = Math.max(0, Math.round(Number(offer.pointsCost || 0)));
    const flashMode: 'exchange' | 'unlock' =
      offer.flashMode === 'exchange'
        ? 'exchange'
        : offer.flashMode === 'unlock'
          ? 'unlock'
          : pointsCost > 0 && !linkedEvent && !offer.cashComplementAmount
            ? 'exchange'
            : 'unlock';

    const originalPrice =
      typeof offer.originalPrice === 'number' && offer.originalPrice > 0
        ? offer.originalPrice
        : linkedCat?.price ?? null;

    const cashComplement =
      typeof offer.cashComplementAmount === 'number' && offer.cashComplementAmount > 0
        ? offer.cashComplementAmount
        : null;

    const promoPrice =
      cashComplement !== null
        ? cashComplement
        : typeof offer.promotionalPrice === 'number'
          ? offer.promotionalPrice
          : typeof offer.priceAmount === 'number'
            ? offer.priceAmount
            : originalPrice;

    const discountBadge =
      flashMode === 'exchange' && pointsCost > 0
        ? `${pointsCost.toLocaleString('fr-FR')} GP`
        : offer.discountType === 'percentage' &&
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
    const insufficientPoints = pointsCost > 0 && balance < pointsCost;
    const missingPoints = Math.max(0, pointsCost - balance);

    const canBuy = !soldOut && !isUpcoming && !userReachedLimit && !insufficientPoints;

    const handleBuy = () => {
      if (!canBuy) return;
      // Mode A (échange en points) ou Mode B (déblocage par points) sans checkout direct sans points
      if (pointsCost > 0 && (!linkedEvent || flashMode === 'exchange' || !offer.userClaimed)) {
        void onClaimStandalone(offer.id, `flash-${offer.id}-${Date.now()}`);
        return;
      }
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
      void onClaimStandalone(offer.id, `flash-${offer.id}-${Date.now()}`);
    };

    const handleLaunchUnlockedCheckout = () => {
      if (!linkedEvent || promoPrice === null) return;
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
    };

    return {
      linkedEvent,
      linkedCat,
      flashMode,
      pointsCost,
      cashComplement,
      originalPrice,
      promoPrice,
      discountBadge,
      coverUrl,
      soldOut,
      userReachedLimit,
      isUpcoming,
      currency,
      insufficientPoints,
      missingPoints,
      canBuy,
      handleBuy,
      handleLaunchUnlockedCheckout,
    };
  };

  const explicitFeatured = flashSales.find((item) => item.isFeatured === true) || null;
  const gridOffers = explicitFeatured
    ? flashSales.filter((item) => item.id !== explicitFeatured.id)
    : flashSales;

  const renderUniformCard = (offer: ClubFlashSaleItem, featured = false) => {
    const meta = resolveOfferMeta(offer);
    const isClaiming = claimingFlashId === offer.id;
    const stockPct =
      typeof offer.stockLimit === 'number' &&
      offer.stockLimit > 0 &&
      typeof offer.remainingStock === 'number'
        ? Math.max(0, Math.min(100, Math.round((offer.remainingStock / offer.stockLimit) * 100)))
        : null;

    return (
      <article
        key={offer.id}
        className={`rounded-[20px] border border-black/10 dark:border-white/12 bg-white dark:bg-[#0B0B0B] overflow-hidden flex flex-col h-full ${
          featured ? 'md:grid md:grid-cols-12' : ''
        }`}
      >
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
          <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent" />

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
                  : meta.flashMode === 'exchange' && meta.pointsCost > 0
                    ? isEn
                      ? 'Points exchange'
                      : 'Échange points'
                    : meta.pointsCost > 0
                      ? isEn
                        ? 'Points unlock'
                        : 'Déblocage points'
                      : featured
                        ? isEn
                          ? 'Featured'
                          : 'À la une'
                        : 'Flash'}
            </span>
            {meta.discountBadge && (
              <span className="px-2.5 py-1 rounded bg-white text-black text-[11px] font-agrandir-extrabold tabular-nums">
                {meta.discountBadge}
              </span>
            )}
          </div>

          {typeof offer.remainingStock === 'number' && !meta.isUpcoming && (
            <div className="absolute bottom-3 left-3.5 right-3.5 flex items-center justify-between text-[11px] font-agrandir-semibold text-white/92">
              <span className="tabular-nums">
                {offer.remainingStock <= 0
                  ? isEn
                    ? 'Sold out'
                    : 'Épuisé'
                  : isEn
                    ? `${offer.remainingStock} remaining`
                    : `${offer.remainingStock} restant${offer.remainingStock > 1 ? 's' : ''}`}
              </span>
              {typeof offer.claimedCount === 'number' && offer.claimedCount > 0 && (
                <span className="text-white/70 tabular-nums">
                  {offer.claimedCount} {isEn ? 'claimed' : 'attribué'}{offer.claimedCount > 1 ? 's' : ''}
                </span>
              )}
            </div>
          )}
        </div>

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
            {offer.conditions && (
              <p className="text-[11px] text-black/45 dark:text-white/45">{offer.conditions}</p>
            )}
          </div>

          <div className="pt-4 border-t border-black/8 dark:border-white/10 space-y-4 mt-auto">
            {stockPct !== null && !meta.isUpcoming && (
              <div className="h-1 w-full rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#111111] dark:bg-white transition-all"
                  style={{ width: `${stockPct}%` }}
                />
              </div>
            )}

            <div className="flex items-baseline justify-between gap-3 flex-wrap">
              <div className="flex items-baseline gap-2.5 flex-wrap">
                {meta.pointsCost > 0 && (
                  <span className="font-agrandir-extrabold text-2xl tabular-nums leading-none">
                    {meta.pointsCost.toLocaleString('fr-FR')}{' '}
                    <span className="text-xs font-agrandir-semibold opacity-60">GP</span>
                  </span>
                )}
                {meta.flashMode === 'unlock' && meta.promoPrice !== null && (
                  <span
                    className={`${
                      meta.pointsCost > 0
                        ? 'text-sm font-agrandir-semibold text-black/75 dark:text-white/75'
                        : 'font-agrandir-extrabold text-2xl leading-none'
                    } tabular-nums`}
                  >
                    {meta.pointsCost > 0 ? '+ ' : ''}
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
              <div className="space-y-2">
                <div className="w-full min-h-[44px] px-4 rounded-full border border-black/15 dark:border-white/15 flex items-center justify-between gap-2 text-xs font-agrandir-semibold text-black/75 dark:text-white/75">
                  <span className="inline-flex items-center gap-2 truncate">
                    <Check className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
                    <span className="truncate">
                      {offer.userClaimCode
                        ? `${isEn ? 'Unlocked' : 'Débloqué'} · ${offer.userClaimCode}`
                        : isEn
                          ? 'Already claimed'
                          : 'Offre déjà utilisée'}
                    </span>
                  </span>
                  {offer.userClaimCode && (
                    <button
                      type="button"
                      onClick={() => void handleCopyCode(offer.userClaimCode!)}
                      className="inline-flex items-center gap-1 text-[11px] opacity-70 hover:opacity-100 cursor-pointer shrink-0"
                    >
                      {copiedCode === offer.userClaimCode ? (
                        <Check className="w-3 h-3" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                    </button>
                  )}
                </div>
                {meta.flashMode === 'unlock' && meta.linkedEvent && meta.promoPrice !== null && (
                  <button
                    type="button"
                    onClick={meta.handleLaunchUnlockedCheckout}
                    className="w-full min-h-[42px] px-4 rounded-full bg-[#111111] text-white dark:bg-white dark:text-black font-agrandir-extrabold text-xs uppercase tracking-[0.12em] inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>
                      {isEn ? 'Complete preferred-rate booking' : 'Finaliser au tarif préférentiel'}
                    </span>
                    <ArrowUpRight className="w-3.5 h-3.5" strokeWidth={2} />
                  </button>
                )}
              </div>
            ) : meta.insufficientPoints ? (
              <div className="w-full min-h-[46px] px-4 rounded-full border border-black/12 dark:border-white/12 flex items-center justify-center gap-2 text-xs font-agrandir-semibold text-black/50 dark:text-white/50 tabular-nums">
                <Lock className="w-3.5 h-3.5" strokeWidth={1.7} />
                <span>
                  {isEn
                    ? `${meta.missingPoints.toLocaleString('fr-FR')} GP needed`
                    : `Il manque ${meta.missingPoints.toLocaleString('fr-FR')} GP`}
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
                      {meta.flashMode === 'exchange' && meta.pointsCost > 0
                        ? isEn
                          ? `Exchange · ${meta.pointsCost.toLocaleString('fr-FR')} GP`
                          : `Échanger · ${meta.pointsCost.toLocaleString('fr-FR')} GP`
                        : meta.pointsCost > 0
                          ? isEn
                            ? `Unlock · ${meta.pointsCost.toLocaleString('fr-FR')} GP`
                            : `Débloquer · ${meta.pointsCost.toLocaleString('fr-FR')} GP`
                          : offer.actionLabel ||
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
      <header className="pb-5 border-b border-black/10 dark:border-white/10 space-y-3">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 text-xs font-agrandir-semibold text-black/60 dark:text-white/60 hover:text-black dark:hover:text-white transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" strokeWidth={1.6} />
            <span>{isEn ? 'Privileges' : 'Les Privilèges'}</span>
          </button>
        )}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1">
            <p className="text-[10px] uppercase tracking-[0.22em] text-black/45 dark:text-white/45 font-agrandir-semibold">
              LUMARÉEL REWARDS
            </p>
            <h1 className="font-agrandir-extrabold text-2xl sm:text-3xl tracking-tight">
              {isEn ? 'Flash Rewards' : 'Flash Rewards & Ventes Flash'}
            </h1>
          </div>
          <div className="flex items-center gap-5 text-xs tabular-nums">
            <div>
              <p className="text-[10px] uppercase tracking-[0.16em] text-black/45 dark:text-white/45">
                {isEn ? 'Your balance' : 'Votre solde'}
              </p>
              <p className="font-agrandir-extrabold text-base">
                {balance.toLocaleString('fr-FR')} GP
              </p>
            </div>
            {flashSales.length > 0 && (
              <span className="text-black/50 dark:text-white/50">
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
            {isEn ? 'No active flash rewards' : 'Aucune opération Flash en cours'}
          </p>
          <p className="text-xs text-black/50 dark:text-white/50">
            {isEn
              ? 'Limited-time point exchanges and member drops appear here as soon as they go live.'
              : 'Les échanges Flash en points et ventes privées apparaissent ici dès leur ouverture.'}
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {explicitFeatured && renderUniformCard(explicitFeatured, true)}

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

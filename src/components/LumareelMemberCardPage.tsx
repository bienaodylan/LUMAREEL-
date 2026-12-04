import React, { useEffect, useState, useCallback } from 'react';
import { useApp } from '../context/AppContext';
import { LumareelCardLandingPage } from './LumareelCardLandingPage';
import { LumareelCardOrderPage, CardOrderContextData } from './LumareelCardOrderPage';
import { getAuthHeaders } from '../lib/apiClient';
import { MembershipCard } from '../types';
import {
  clearStoredMemberCard,
  isActiveBlackCard,
  saveStoredMemberCard,
} from '../utils/memberCardStorage';
import { SkeletonBlock } from './ui/LumareelKit';
import { ArrowRight, Check, RefreshCw } from 'lucide-react';

/**
 * Espace LUMARÉEL Black Card :
 * - Sans abonnement actif confirmé côté serveur : page de présentation puis parcours d’adhésion.
 * - Après paiement confirmé et abonnement actif : affiche un écran épuré confirmant le statut de membre LUMARÉEL Black Card.
 */
export const LumareelMemberCardPage: React.FC = () => {
  const { currentUser, language, setCurrentPage } = useApp();
  const isEn = language === 'en';

  const [membershipStatus, setMembershipStatus] = useState<'loading' | 'none' | 'owned'>(() =>
    currentUser?.email ? 'loading' : 'none'
  );
  const [activeCardNumber, setActiveCardNumber] = useState<string | undefined>(undefined);
  const [ownedCard, setOwnedCard] = useState<MembershipCard | null>(null);
  const [viewMode, setViewMode] = useState<'landing' | 'order'>('landing');
  const [orderContext, setOrderContext] = useState<CardOrderContextData | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const loadStatus = useCallback(async (manual = false) => {
    if (manual) setIsRefreshing(true);

    if (!currentUser?.email) {
      clearStoredMemberCard();
      setOwnedCard(null);
      setActiveCardNumber(undefined);
      setMembershipStatus('none');
      if (manual) setIsRefreshing(false);
      return;
    }

    if (!manual) {
      setMembershipStatus('loading');
    }

    try {
      const headers = await getAuthHeaders();
      const response = await fetch('/api/membership/my-card', {
        headers,
        credentials: 'include',
        cache: 'no-store',
      });
      const rawText = await response.text();
      const result = rawText ? JSON.parse(rawText) : null;

      if (response.ok && result?.success && result?.hasCard && isActiveBlackCard(result.card)) {
        saveStoredMemberCard(result.card, currentUser.email);
        setActiveCardNumber(result.card.cardNumber);
        setOwnedCard(result.card);
        setMembershipStatus('owned');
      } else {
        clearStoredMemberCard();
        setOwnedCard(null);
        setActiveCardNumber(undefined);
        setMembershipStatus('none');
      }
    } catch {
      setOwnedCard(null);
      setActiveCardNumber(undefined);
      setMembershipStatus('none');
    } finally {
      if (manual) setIsRefreshing(false);
    }
  }, [currentUser?.email]);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onBlackCardUpdated = (event: Event) => {
      const detailCard = (event as CustomEvent<{ card?: MembershipCard | null }>)?.detail?.card;
      if (isActiveBlackCard(detailCard)) {
        saveStoredMemberCard(detailCard, currentUser?.email);
        setOwnedCard(detailCard);
        setActiveCardNumber(detailCard.cardNumber);
        setMembershipStatus('owned');
        setViewMode('landing');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        void loadStatus(true);
      }
    };
    window.addEventListener('lumareel:black-card-updated', onBlackCardUpdated);
    return () => {
      window.removeEventListener('lumareel:black-card-updated', onBlackCardUpdated);
    };
  }, [currentUser?.email, loadStatus]);

  const handleCardIssued = (card: MembershipCard) => {
    if (!isActiveBlackCard(card)) {
      clearStoredMemberCard();
      setOwnedCard(null);
      setActiveCardNumber(undefined);
      setMembershipStatus('none');
      return;
    }
    saveStoredMemberCard(card, currentUser?.email);
    setOwnedCard(card);
    setActiveCardNumber(card.cardNumber);
    setMembershipStatus('owned');
    setViewMode('landing');
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleStartOrder = (context: CardOrderContextData) => {
    setOrderContext(context);
    setViewMode('order');
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  };

  const handleBackToLanding = () => {
    setViewMode('landing');
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  };

  const formatExpiry = (iso?: string) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleDateString(isEn ? 'en-US' : 'fr-FR', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    });
  };

  const memberStatusLabel = (() => {
    const status = String((ownedCard as any)?.cardStatus || (ownedCard as any)?.status || 'active').toLowerCase();
    if (status === 'suspended') return isEn ? 'Suspended' : 'Suspendu';
    if (status === 'revoked') return isEn ? 'Revoked' : 'Révoqué';
    if (status === 'expired') return isEn ? 'Expired' : 'Expiré';
    return isEn ? 'Active member' : 'Membre actif';
  })();

  return (
    <div className="min-h-screen w-full bg-[#FBFBFD] text-[#111111] dark:bg-black dark:text-white transition-colors duration-200">
      {membershipStatus === 'loading' ? (
        <div className="w-full max-w-xl mx-auto px-5 sm:px-8 pt-16 pb-24 space-y-6">
          <SkeletonBlock className="h-12 w-12 mx-auto rounded-full" />
          <SkeletonBlock className="h-10 max-w-sm mx-auto" />
          <SkeletonBlock className="h-32 max-w-md mx-auto" />
        </div>
      ) : membershipStatus === 'owned' && ownedCard ? (
        <div className="w-full max-w-xl mx-auto px-5 sm:px-8 pt-12 sm:pt-20 pb-32 font-agrandir-regular">
          <div className="flex flex-col items-center text-center">
            <div className="w-12 h-12 rounded-full bg-black text-white dark:bg-white dark:text-black flex items-center justify-center mb-6">
              <Check className="w-6 h-6" strokeWidth={2.2} />
            </div>

            <p className="text-[11px] font-agrandir-semibold uppercase tracking-[0.24em] text-neutral-500 dark:text-neutral-400">
              {isEn ? 'CLUB LUMARÉEL · BLACK CARD' : 'CLUB LUMARÉEL · BLACK CARD'}
            </p>

            <h1 className="mt-3 font-agrandir-extrabold text-2xl sm:text-4xl tracking-[-0.025em] leading-[1.08] text-black dark:text-white text-balance">
              {isEn
                ? 'You are a LUMARÉEL Black Card member'
                : 'Vous êtes membre LUMARÉEL Black Card'}
            </h1>

            <p className="mt-3.5 text-sm text-neutral-600 dark:text-neutral-400 max-w-md leading-relaxed">
              {isEn
                ? 'Your membership is confirmed and linked to your LUMARÉEL account.'
                : 'Votre adhésion est confirmée et associée à votre compte LUMARÉEL.'}
            </p>
          </div>

          <dl className="mt-10 border-y border-black/12 dark:border-white/15 divide-y divide-black/10 dark:divide-white/10 text-xs sm:text-sm">
            <div className="py-4 flex items-center justify-between gap-4">
              <dt className="text-neutral-500 dark:text-neutral-400">
                {isEn ? 'Member' : 'Titulaire'}
              </dt>
              <dd className="font-agrandir-extrabold uppercase tracking-wide text-black dark:text-white text-right">
                {ownedCard.cardholderName || currentUser?.name || 'MEMBRE LUMARÉEL'}
              </dd>
            </div>
            <div className="py-4 flex items-center justify-between gap-4">
              <dt className="text-neutral-500 dark:text-neutral-400">
                {isEn ? 'Member number' : 'Numéro membre'}
              </dt>
              <dd className="font-mono font-semibold text-black dark:text-white tabular-nums">
                {ownedCard.cardNumber}
              </dd>
            </div>
            <div className="py-4 flex items-center justify-between gap-4">
              <dt className="text-neutral-500 dark:text-neutral-400">
                {isEn ? 'Status' : 'Statut'}
              </dt>
              <dd className="font-agrandir-semibold text-black dark:text-white">
                {memberStatusLabel}
              </dd>
            </div>
            <div className="py-4 flex items-center justify-between gap-4">
              <dt className="text-neutral-500 dark:text-neutral-400">
                {isEn ? 'Valid until' : 'Valable jusqu’au'}
              </dt>
              <dd className="text-black dark:text-white tabular-nums">
                {formatExpiry(ownedCard.expiresAt)}
              </dd>
            </div>
          </dl>

          <div className="mt-8 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => setCurrentPage('rewards')}
              className="min-h-[48px] px-6 rounded-[4px] bg-black text-white hover:bg-neutral-800 dark:bg-white dark:text-black dark:hover:bg-neutral-200 font-agrandir-extrabold text-xs sm:text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>{isEn ? 'Open Privileges' : 'Accéder aux Privilèges'}</span>
              <ArrowRight className="w-4 h-4" strokeWidth={2} />
            </button>

            <button
              type="button"
              onClick={() => setCurrentPage('profile')}
              className="min-h-[48px] px-6 rounded-[4px] border border-black/20 dark:border-white/20 text-black dark:text-white hover:bg-black/5 dark:hover:bg-white/10 font-agrandir-semibold text-xs sm:text-sm inline-flex items-center justify-center transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>{isEn ? 'My Tickets' : 'Mes Billets'}</span>
            </button>
          </div>

          <div className="mt-6 flex items-center justify-center gap-5 text-xs text-neutral-500 dark:text-neutral-400">
            <button
              type="button"
              onClick={() => setCurrentPage('home')}
              className="hover:text-black dark:hover:text-white transition-colors cursor-pointer"
            >
              {isEn ? 'Explore concerts' : 'Explorer les concerts'}
            </button>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              disabled={isRefreshing}
              onClick={() => loadStatus(true)}
              className="inline-flex items-center gap-1.5 hover:text-black dark:hover:text-white transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span>{isEn ? 'Refresh' : 'Actualiser'}</span>
            </button>
          </div>
        </div>
      ) : viewMode === 'order' ? (
        <LumareelCardOrderPage
          orderContext={orderContext}
          onBack={handleBackToLanding}
          onCardIssued={handleCardIssued}
        />
      ) : (
        <LumareelCardLandingPage
          hasActiveCard={false}
          activeCardNumber={activeCardNumber}
          onStartOrder={handleStartOrder}
          onCardIssued={handleCardIssued}
          onGoToWallet={() => {
            if (isActiveBlackCard(ownedCard)) {
              handleCardIssued(ownedCard);
            } else {
              void loadStatus(true);
            }
          }}
        />
      )}
    </div>
  );
};

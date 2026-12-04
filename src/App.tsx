import React, { useState, useEffect, lazy, Suspense } from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { Navbar } from './components/Navbar';
import { FloatingAppNavbar } from './components/FloatingAppNavbar';
import { DesktopSidebar } from './components/DesktopSidebar';
import { HomeFeed } from './components/HomeFeed';
const DiscoverView = lazy(() => import('./components/DiscoverView').then((module) => ({ default: module.DiscoverView })));
const ConcertDetailView = lazy(() => import('./components/ConcertDetailView').then((module) => ({ default: module.ConcertDetailView })));
const OrganizersView = lazy(() => import('./components/OrganizersView').then((module) => ({ default: module.OrganizersView })));
const CustomerSpace = lazy(() => import('./components/CustomerSpace').then((module) => ({ default: module.CustomerSpace })));
const ProfileView = lazy(() => import('./components/ProfileView').then((module) => ({ default: module.ProfileView })));
const ScannerView = lazy(() => import('./components/ScannerView').then((module) => ({ default: module.ScannerView })));
const LumareelAccessApp = lazy(() => import('./components/LumareelAccessApp').then((module) => ({ default: module.LumareelAccessApp })));
const AdminDashboard = lazy(() => import('./components/AdminDashboard').then((module) => ({ default: module.AdminDashboard })));
import { TicketBatchPrintModal } from './components/TicketBatchPrintModal';
const CheckoutModal = lazy(() => import('./components/CheckoutModal').then((module) => ({ default: module.CheckoutModal })));
const AuthModal = lazy(() => import('./components/AuthModal').then((module) => ({ default: module.AuthModal })));
const LumareelMemberCardPage = lazy(() => import('./components/LumareelMemberCardPage').then((module) => ({ default: module.LumareelMemberCardPage })));
const CardVerificationView = lazy(() => import('./components/CardVerificationView').then((module) => ({ default: module.CardVerificationView })));
const RewardsHubView = lazy(() => import('./components/RewardsHubView').then((module) => ({ default: module.RewardsHubView })));
const BackstageView = lazy(() => import('./components/BackstageView').then((module) => ({ default: module.BackstageView })));
const MediaDetailView = lazy(() => import('./components/MediaDetailView').then((module) => ({ default: module.MediaDetailView })));
const ConcertMemoriesView = lazy(() => import('./components/ConcertMemoriesView').then((module) => ({ default: module.ConcertMemoriesView })));
const ArchiveView = lazy(() => import('./components/ArchiveView').then((module) => ({ default: module.ArchiveView })));
const SuggestionsView = lazy(() => import('./components/SuggestionsView').then((module) => ({ default: module.SuggestionsView })));
const ContactView = lazy(() => import('./components/ContactView').then((module) => ({ default: module.ContactView })));
const AboutView = lazy(() => import('./components/AboutView').then((module) => ({ default: module.AboutView })));
const PartnersView = lazy(() => import('./components/PartnersView').then((module) => ({ default: module.PartnersView })));
const DiscoverDetailView = lazy(() => import('./components/DiscoverDetailView').then((module) => ({ default: module.DiscoverDetailView })));
const PrivilegedAccessView = lazy(() => import('./components/PrivilegedAccessView').then((module) => ({ default: module.PrivilegedAccessView })));
const NotFoundView = lazy(() => import('./components/NotFoundView').then((module) => ({ default: module.NotFoundView })));
import { OfflineIndicator } from './components/OfflineIndicator';
import { AppSplashScreen } from './components/AppSplashScreen';
import { usePWAInstall } from './hooks/usePWAInstall';
import { isActiveBlackCard, saveStoredMemberCard } from './utils/memberCardStorage';
import { lockBodyScroll, scrollWindowToTop } from './utils/scrollLock';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, AlertCircle, Info } from 'lucide-react';
import { isSuperAdminUser } from './utils/adminAccess';

const MainApp: React.FC = () => {
  const { currentPage, setCurrentPage, checkoutEvent, setCheckoutEvent, isAuthModalOpen, toast, showToast, refreshCustomerOrders, refreshEvents, language } = useApp();
  const { isStandalone } = usePWAInstall();
  const [showSplash, setShowSplash] = useState(true);
  const [paymentSuccessNotice, setPaymentSuccessNotice] = useState(false);
  const [paymentSuccessProvider, setPaymentSuccessProvider] = useState('');
  const paymentSuccessLogo = ({
    wave: 'https://developer.jeko.africa/logos/wave.png',
    orange_money: 'https://developer.jeko.africa/logos/orange-money.png',
    orange: 'https://developer.jeko.africa/logos/orange-money.png',
    mtn_momo: 'https://developer.jeko.africa/logos/mtn.png',
    mtn: 'https://developer.jeko.africa/logos/mtn.png',
    moov_money: 'https://developer.jeko.africa/logos/moov-money.png',
    moov: 'https://developer.jeko.africa/logos/moov-money.png',
    djamo: 'https://developer.jeko.africa/logos/djamo.png',
    card: 'https://developer.jeko.africa/logos/visa.svg',
  } as Record<string, string>)[paymentSuccessProvider];

  // Vérification automatique au retour de la page de paiement JekoPay (?payment_status=...&ref=JEKO-...)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const paymentStatus = params.get('payment_status');
    const ref = params.get('ref');
    if (!paymentStatus || !ref || (!ref.startsWith('JEKO-') && !ref.startsWith('PMT-'))) return;

    const cleanUrl = () => {
      try {
        window.history.replaceState({}, '', window.location.pathname);
      } catch {
        // ignore
      }
    };

    let cancelled = false;
    (async () => {
      try {
        if (paymentStatus === 'cancelled') {
          await fetch(`/api/payments/jekopay/verify/${encodeURIComponent(ref)}`).catch(() => null);
          if (!cancelled) {
            showToast(
              language === 'en'
                ? 'Wave / Orange Money payment was cancelled.'
                : 'Le paiement Wave / Orange Money a été annulé.',
              'info'
            );
          }
          return;
        }

        let res: Response | null = null;
        let data: any = null;
        // Le statut du prestataire peut mettre quelques secondes à devenir définitif après le retour Wave.
        for (let attempt = 0; attempt < 6; attempt += 1) {
          res = await fetch(`/api/payments/jekopay/verify/${encodeURIComponent(ref)}`);
          data = await res.json().catch(() => ({}));
          if (cancelled) return;
          const status = data?.transaction?.status;
          if (res.ok && data?.success && (status === 'SUCCESS' || status === 'FAILED' || status === 'CANCELLED' || status === 'EXPIRED')) {
            break;
          }
          if (attempt < 5) {
            // Jèko peut demander 60 s avant la prochaine réconciliation (jusqu'à 5 min).
            // Ne pas arrêter le parcours Black Card après quelques vérifications trop rapprochées.
            const retryAfterHeader = Number(res?.headers.get('Retry-After') || 0);
            const retryAfterBody = Number(
              data?.transaction?.retryAfterSeconds || data?.retryAfterSeconds || 0
            );
            const retryAfterSeconds = Math.min(
              300,
              Math.max(10, retryAfterBody || retryAfterHeader || 60)
            );
            await new Promise((resolve) =>
              window.setTimeout(resolve, retryAfterSeconds * 1000)
            );
          }
        }

        if (res?.ok && data?.success && data?.transaction?.status === 'SUCCESS') {
          await Promise.all([refreshCustomerOrders(), refreshEvents()]);
          setPaymentSuccessProvider(String(data?.transaction?.channel || '').toLowerCase());
          const isCard = ref.startsWith('JEKO-CARD-') || ref.startsWith('PMT-CARD-');
          const isTvPass = ref.startsWith('JEKO-TV-') || ref.startsWith('PMT-TV-');
          if (isCard && isActiveBlackCard(data?.fulfillment?.card)) {
            saveStoredMemberCard(
              data.fulfillment.card,
              data.fulfillment.card.cardholderEmail || data?.transaction?.customerEmail
            );
            window.dispatchEvent(
              new CustomEvent('lumareel:black-card-updated', {
                detail: { card: data.fulfillment.card },
              })
            );
            showToast(
              language === 'en'
                ? 'Payment confirmed. You are now a LUMAREEL Black Card member.'
                : 'Paiement confirmé. Vous êtes membre LUMARÉEL Black Card.',
              'success'
            );
            setCurrentPage('member_card');
          } else if (isCard) {
            window.dispatchEvent(
              new CustomEvent('lumareel:black-card-updated', {
                detail: { card: null },
              })
            );
            showToast(
              language === 'en'
                ? 'Payment confirmed. Finalizing your LUMAREEL Black Card membership.'
                : 'Paiement confirmé. Finalisation de votre statut membre LUMARÉEL Black Card.',
              'info'
            );
            setCurrentPage('member_card');
          } else {
            showToast(
              isTvPass
                ? (language === 'en' ? 'LUMAREEL Backstage access confirmed.' : 'Paiement confirmé. Votre accès Backstage est actif.')
                : (language === 'en' ? 'Payment confirmed! Your tickets are available.' : 'Paiement confirmé. Vos billets sont disponibles.'),
              'success'
            );
            if (isTvPass) setCurrentPage('backstage');
            else setPaymentSuccessNotice(true);
          }
        } else if (
          data?.transaction?.status === 'FAILED' ||
          data?.transaction?.status === 'CANCELLED' ||
          data?.transaction?.status === 'EXPIRED'
        ) {
          showToast(
            language === 'en'
              ? 'Payment was not completed. No ticket has been issued.'
              : 'Le paiement n’a pas abouti. Aucun billet n’a été validé.',
            'error'
          );
          await Promise.all([refreshCustomerOrders(), refreshEvents()]);
        } else {
          showToast(
            language === 'en'
              ? 'Your operator is still confirming the payment. Check your tickets again shortly.'
              : 'La confirmation du paiement prend plus de temps. Vérifiez vos billets dans quelques instants.',
            'info'
          );
        }
      } catch {
        // silently ignore network error on return check
      } finally {
        cleanUrl();
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // Remet le scroll en haut proprement lors d'un changement de page
  useEffect(() => {
    scrollWindowToTop();
  }, [currentPage]);

  // Le tunnel d'achat ne vit que pendant l'action « Acheter un ticket » : on le ferme dès qu'on change de page
  useEffect(() => {
    setCheckoutEvent(null);
  }, [currentPage, setCheckoutEvent]);

  // Bloque le défilement de la page en arrière-plan quand le tunnel d'achat est ouvert
  useEffect(() => {
    if (!checkoutEvent) return;
    return lockBodyScroll();
  }, [checkoutEvent]);

  const isAdminOrScanner =
    currentPage === 'admin' || currentPage === 'gate_scanner' || currentPage === 'access_app';
  const isHomePage = currentPage === 'home' || currentPage === 'discover';
  const isHomeFeed = currentPage === 'home' || currentPage === 'splash';
  const isStandaloneRootTab =
    isHomePage ||
    currentPage === 'client_space' ||
    currentPage === 'member_card' ||
    currentPage === 'card' ||
    currentPage === 'profile';
  const hasVisibleMobileHeader =
    !isAdminOrScanner &&
    currentPage !== 'backstage' &&
    currentPage !== 'event_detail' &&
    (!isStandalone || isHomePage || !isStandaloneRootTab);
  return (
    <div className="min-h-screen w-full max-w-full flex flex-col justify-between font-agrandir-regular relative transition-colors duration-200 bg-[#FBFBFD] text-[#111111] dark:bg-black dark:text-[#EFEFEF] selection:bg-black selection:text-white dark:selection:bg-white dark:selection:text-black">
      <AnimatePresence>
        {showSplash && currentPage === 'home' && (
          <AppSplashScreen onFinish={() => setShowSplash(false)} />
        )}
      </AnimatePresence>

      {/* Indicateur hors-ligne discret pour la PWA */}
      <OfflineIndicator />

      {/* Top Navbar & Desktop Sidebar (Masqués uniquement sur le scanner et la console admin) */}
      {!isAdminOrScanner && (
        <>
          <Navbar />
          <DesktopSidebar />
        </>
      )}

      {/* Dynamic View Router avec transition de page fluide et espacement adapté au mobile web & app */}
      <main
        className={`flex-1 w-full max-w-full min-w-0 relative ${
          !isAdminOrScanner
            ? `${
                isStandalone
                  ? 'pb-[calc(7.5rem+env(safe-area-inset-bottom,0px))]'
                  : isHomeFeed || currentPage === 'member_card' || currentPage === 'card'
                    ? ''
                    : 'pb-10'
              } ${
                hasVisibleMobileHeader && !isHomeFeed
                  ? 'pt-[calc(4.1rem+env(safe-area-inset-top,0px))] md:pt-0'
                  : ''
              } ${isHomeFeed || currentPage === 'member_card' || currentPage === 'card' ? '' : 'md:pb-12'} md:pl-[244px]`
            : ''
        }`}
        style={
          !isAdminOrScanner && !hasVisibleMobileHeader
            ? { paddingTop: 'env(safe-area-inset-top, 0px)' }
            : undefined
        }
      >
        <AnimatePresence mode="wait" onExitComplete={scrollWindowToTop}>
          <motion.div
            key={currentPage}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="w-full max-w-full min-w-0"
          >
            <Suspense fallback={<div className="flex min-h-[45vh] items-center justify-center text-xs text-[var(--lumareel-text-muted)]">Chargement de la page…</div>}>
            {currentPage === 'splash' && <HomeFeed />}
            {currentPage === 'home' && <HomeFeed />}
            {(currentPage === 'discover' || currentPage === 'explore') && <DiscoverView />}
            {currentPage === 'discover_detail' && <DiscoverDetailView />}
            {currentPage === 'privileged_access' && <PrivilegedAccessView />}
            {currentPage === 'event_detail' && <ConcertDetailView />}
            {currentPage === 'organizers' && <OrganizersView />}
            {currentPage === 'client_space' && <CustomerSpace />}
            {currentPage === 'profile' && <ProfileView />}
            {(currentPage === 'card' || currentPage === 'member_card') && <LumareelMemberCardPage />}
            {currentPage === 'card_verify' && <CardVerificationView />}
            {currentPage === 'rewards' && <RewardsHubView />}
            {(currentPage === 'backstage' || currentPage === 'lumareel_tv') && <BackstageView />}
            {currentPage === 'media_detail' && <MediaDetailView />}
            {currentPage === 'flash_drops' && <RewardsHubView initialSection="flash_sales" />}
            {currentPage === 'memories' && <ConcertMemoriesView />}
            {(currentPage === 'archives' || currentPage === 'archive') && <ArchiveView />}
            {currentPage === 'contact' && <ContactView />}
            {currentPage === 'about' && <AboutView />}
            {currentPage === 'partners' && <PartnersView />}
            {currentPage === 'news' && <div className="mx-auto flex min-h-[65vh] max-w-4xl flex-col justify-center px-6 py-16"><p className="text-[10px] uppercase tracking-[0.22em] text-neutral-500">LUMAREEL · ACTUALITÉS</p><h1 className="mt-3 text-3xl font-agrandir-extrabold text-[var(--lumareel-text)]">Actualités</h1><p className="mt-3 max-w-xl text-sm leading-6 text-[var(--lumareel-text-muted)]">Les communiqués et annonces officielles seront publiés ici.</p></div>}
            {currentPage === 'suggestions' && <SuggestionsView />}
            {currentPage === 'gate_scanner' && (
              <Suspense fallback={<div className="flex min-h-[45vh] items-center justify-center text-xs text-[var(--lumareel-text-muted)]">Chargement du scanner…</div>}>
                <ScannerView />
              </Suspense>
            )}
            {currentPage === 'access_app' && (
              <Suspense fallback={<div className="flex min-h-[100dvh] items-center justify-center bg-black text-xs text-neutral-400">Chargement de LUMARÉEL ACCESS…</div>}>
                <LumareelAccessApp />
              </Suspense>
            )}
            {currentPage === 'admin' && (
              <Suspense fallback={<div className="flex min-h-[45vh] items-center justify-center text-xs text-[var(--lumareel-text-muted)]">Chargement de l’administration…</div>}>
                <AdminDashboard />
              </Suspense>
            )}
            {currentPage === 'not_found' && <NotFoundView />}
            </Suspense>
          </motion.div>
        </AnimatePresence>
      </main>

      {/* Barre de Navigation Flottante Mobile (uniquement en mode application installée / standalone) */}
      {!isAdminOrScanner && <FloatingAppNavbar />}

      {paymentSuccessNotice && (
        <div className="fixed inset-0 z-[140] flex items-center justify-center bg-black/75 backdrop-blur-sm px-5 py-8">
          <div className="w-full max-w-md rounded-2xl border border-white/15 bg-[#111111] p-7 text-center text-white shadow-2xl">
            {paymentSuccessLogo && (
              <img
                src={paymentSuccessLogo}
                alt={paymentSuccessProvider}
                className="mx-auto mb-5 h-10 max-w-[112px] object-contain"
              />
            )}
            <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full border border-emerald-400/40 bg-emerald-400/10 text-emerald-300">
              <span className="text-2xl">✓</span>
            </div>
            <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-emerald-300">LUMAREEL</p>
            <h2 className="mt-3 text-xl font-agrandir-extrabold">{language === 'en' ? 'Payment confirmed' : 'Paiement confirmé'}</h2>
            <p className="mt-2 text-sm leading-6 text-white/65">{language === 'en' ? 'Your payment has been confirmed. Your tickets are ready in your account.' : 'Votre paiement a bien été confirmé. Vos billets sont disponibles dans votre compte.'}</p>
            <button
              type="button"
              onClick={() => { setPaymentSuccessNotice(false); setPaymentSuccessProvider(''); setCurrentPage('client_space'); }}
              className="mt-6 min-h-[48px] w-full rounded-lg bg-white px-5 text-xs font-agrandir-extrabold uppercase tracking-wider text-black transition-colors hover:bg-neutral-200"
            >
              {language === 'en' ? 'View my tickets' : 'Voir mes billets'}
            </button>
          </div>
        </div>
      )}

      {/* Active Modals */}
      {checkoutEvent && (
        <Suspense fallback={null}>
          <CheckoutModal />
        </Suspense>
      )}
      {isAuthModalOpen && (
        <Suspense fallback={null}>
          <AuthModal />
        </Suspense>
      )}

      {/* Quiet Luxury Capsule Toast Notification */}
      <AnimatePresence>
        {toast && (
          <div
            className={`fixed inset-x-0 z-[180] flex justify-center px-4 pointer-events-none ${
              isStandalone
                ? 'bottom-[calc(5.25rem+env(safe-area-inset-bottom,0px))] md:bottom-8'
                : 'bottom-[calc(1.25rem+env(safe-area-inset-bottom,0px))] sm:bottom-8'
            }`}
          >
            <motion.div
              key={`${toast.type}-${toast.message}`}
              role="status"
              aria-live="polite"
              initial={{ opacity: 0, y: 14, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.96 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="pointer-events-auto max-w-[min(92vw,420px)] rounded-full bg-[#111111]/95 dark:bg-[#161616]/95 backdrop-blur-md border border-white/15 px-4 py-2.5 shadow-[0_12px_36px_rgba(0,0,0,0.45)] font-agrandir-regular text-xs text-white flex items-center gap-2.5"
            >
              <span
                className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 ${
                  toast.type === 'success'
                    ? 'bg-white text-black'
                    : toast.type === 'error'
                      ? 'bg-white/15 text-white border border-white/30'
                      : 'bg-white/12 text-white'
                }`}
              >
                {toast.type === 'success' ? (
                  <Check className="w-2.5 h-2.5" strokeWidth={2.5} />
                ) : toast.type === 'error' ? (
                  <AlertCircle className="w-2.5 h-2.5" strokeWidth={2.2} />
                ) : (
                  <Info className="w-2.5 h-2.5" strokeWidth={2.2} />
                )}
              </span>
              <span className="min-w-0 leading-snug">{toast.message}</span>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

    </div>
  );
};

/**
 * Dernier filet de sécurité au niveau de toute l'application.
 * Il capture aussi les erreurs qui surviennent avant le montage du tableau admin.
 */
const AdminEmergencyAccess: React.FC<{ error: Error }> = ({ error }) => {
  const { events, setCurrentPage, currentUser } = useApp();
  const [printOpen, setPrintOpen] = useState(false);

  // Aucune interface d'administration ni d'impression ne doit être exposée
  // aux visiteurs ou aux membres lorsqu'une erreur survient dans l'application.
  if (!isSuperAdminUser(currentUser)) {
    return (
      <div className="min-h-screen w-full bg-[#FBFBFD] text-[#111111] dark:bg-black dark:text-white flex items-center justify-center px-6 font-agrandir-regular">
        <div className="w-full max-w-md text-center space-y-4">
          <p className="text-[10px] uppercase tracking-[0.24em] text-black/45 dark:text-white/45">LUMAREEL · CLUB</p>
          <h1 className="text-2xl font-agrandir-extrabold">{'Un problème est survenu'}</h1>
          <p className="text-sm leading-relaxed text-black/55 dark:text-white/55">
            La page n’a pas pu s’afficher correctement. Rechargez l’application pour continuer.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="min-h-[48px] px-6 rounded-full bg-black text-white dark:bg-white dark:text-black text-xs uppercase tracking-wider font-agrandir-extrabold"
          >
            Recharger l’application
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-black text-white p-5 sm:p-10 font-agrandir-regular">
      <div className="max-w-3xl mx-auto mt-8 rounded-3xl border border-[#d4af37]/30 bg-[#101010] p-6 sm:p-8">
        <p className="mb-3 text-xs font-bold uppercase tracking-widest text-[#d4af37]">LUMAREEL · Accès de secours</p>
        <h1 className="mb-3 text-2xl font-bold">Console d’administration</h1>
        <p className="mb-5 text-sm text-neutral-300">
          Une erreur empêche le tableau de bord complet de s’afficher. Vous pouvez néanmoins accéder directement à l’impression des billets.
        </p>
        <div className="mb-5 break-words rounded-xl bg-black p-4 text-xs text-red-300">
          {error.message || 'Erreur JavaScript sans message'}
          {error.stack && <pre className="mt-3 max-h-40 overflow-auto whitespace-pre-wrap text-neutral-500">{error.stack}</pre>}
        </div>
        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={() => setPrintOpen(true)} className="rounded-xl bg-[#d4af37] px-5 py-3 text-sm font-bold text-black">
            Ouvrir l’impression des billets
          </button>
          <button type="button" onClick={() => window.location.reload()} className="rounded-xl border border-white/20 px-5 py-3 text-sm">
            Recharger
          </button>
          <button type="button" onClick={() => setCurrentPage('home')} className="rounded-xl border border-white/20 px-5 py-3 text-sm cursor-pointer">
            Retour à la page précédente
          </button>
        </div>
        <p className="mt-5 text-xs text-neutral-500">{events.length} événement(s) chargés dans cette session.</p>
      </div>
      <TicketBatchPrintModal isOpen={printOpen} onClose={() => setPrintOpen(false)} />
    </div>
  );
};

class AppRootErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[LUMAREEL ROOT RENDER ERROR]', error, info.componentStack);
  }

  render() {
    if (this.state.error) return <AdminEmergencyAccess error={this.state.error} />;
    return this.props.children;
  }
}

export default function App() {
  return (
    <AppProvider>
      <AppRootErrorBoundary>
        <MainApp />
      </AppRootErrorBoundary>
    </AppProvider>
  );
}

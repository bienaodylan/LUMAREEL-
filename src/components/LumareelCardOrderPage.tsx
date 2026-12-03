import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  MapPin,
  RotateCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { isSuperAdminEmail } from '../utils/adminAccess';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { MembershipCard, MembershipPlan } from '../types';
import { isActiveBlackCard, saveStoredMemberCard } from '../utils/memberCardStorage';
import { getAuthHeaders } from '../lib/apiClient';
import {
  CARD_BACK_IMG,
  CARD_FRONT_IMG,
  HalftoneField,
  StageBeam,
  VolumetricBlackCard,
} from './LumareelCardLandingPage';
import { VERIFIED_LOCATIONS, validateDeliveryLocation } from '../utils/locations';

export interface CardOrderContextData {
  frontImageUrl: string;
  backImageUrl: string;
  priceAmount: number;
  currency: string;
  plan: MembershipPlan | null;
  benefits: Array<{ title: string; desc: string }>;
}

interface LumareelCardOrderPageProps {
  orderContext?: CardOrderContextData | null;
  onBack: () => void;
  onCardIssued: (card: MembershipCard) => void;
}

const EASE_CINEMA: [number, number, number, number] = [0.22, 1, 0.36, 1];

const DEFAULT_BENEFITS_FR = [
  { title: 'Place de parking réservée', desc: 'Votre emplacement vous attend à l’arrivée.' },
  { title: 'Accès prioritaire dans la file d’attente', desc: 'Passage dédié aux membres sans attente.' },
  { title: 'Placement VIP aux premiers rangs', desc: 'Au plus près de la scène sur chaque concert.' },
  { title: 'Rafraîchissement offert', desc: 'Une boisson offerte pour savourer la soirée.' },
  { title: 'Accès aux préventes', desc: 'Réservez avant l’ouverture au grand public.' },
  { title: 'Accès aux Meet & Greet', desc: 'Rencontres privilégiées avec les artistes.' },
  { title: 'Réduction chez nos partenaires', desc: 'Tarifs préférentiels chez nos marques partenaires.' },
];

const DEFAULT_BENEFITS_EN = [
  { title: 'Reserved parking spot', desc: 'Your space is already waiting upon arrival.' },
  { title: 'Priority queue access', desc: 'Dedicated member lane without waiting in line.' },
  { title: 'Front-row VIP seating', desc: 'Right up close to the stage at every concert.' },
  { title: 'Complimentary refreshment', desc: 'A drink included to enjoy the evening.' },
  { title: 'Presale access', desc: 'Reserve tickets before general public release.' },
  { title: 'Meet & Greet access', desc: 'Real moments meeting the artists up close.' },
  { title: 'Partner discounts', desc: 'Preferential rates across our partner brands.' },
];

export const LumareelCardOrderPage: React.FC<LumareelCardOrderPageProps> = ({
  orderContext,
  onBack,
  onCardIssued,
}) => {
  const { currentUser, language, showToast, setIsAuthModalOpen } = useApp();
  const { isStandalone } = usePWAInstall();
  const isEn = language === 'en';
  const prefersReducedMotion = useReducedMotion();

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [cardFlipped, setCardFlipped] = useState(false);
  const [perksOpen, setPerksOpen] = useState(false);

  const [applicantName, setApplicantName] = useState('');
  const handoverMode = 'delivery' as const;
  const [applicantEmail, setApplicantEmail] = useState(currentUser?.email || '');
  const [applicantPhone, setApplicantPhone] = useState('');
  const [applicantCountry, setApplicantCountry] = useState("Côte d'Ivoire");
  const [applicantCity, setApplicantCity] = useState('');
  const [applicantAddress, setApplicantAddress] = useState('');
  const [existingCardFound, setExistingCardFound] = useState<MembershipCard | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{
    name?: string;
    email?: string;
    phone?: string;
    country?: string;
    city?: string;
    address?: string;
  }>({});
  const nameInputRef = useRef<HTMLInputElement>(null);
  const emailInputRef = useRef<HTMLInputElement>(null);
  const phoneInputRef = useRef<HTMLInputElement>(null);
  const citySelectRef = useRef<HTMLSelectElement>(null);
  const addressInputRef = useRef<HTMLInputElement>(null);
  const [paymentMethod, setPaymentMethod] = useState<'wave' | 'orange_money' | 'mtn_momo' | 'moov_money' | 'djamo' | 'card'>('wave');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [issuedResult, setIssuedResult] = useState<{
    card: MembershipCard;
    qrDataUrl: string;
  } | null>(null);

  useEffect(() => {
    if (currentUser?.email) {
      setApplicantEmail(currentUser.email);
      if (!applicantName && currentUser.name) {
        setApplicantName(currentUser.name.toUpperCase());
      }
      // Vérifie immédiatement si cette adresse e-mail détient déjà une LUMARÉEL Black Card active
      let active = true;
      (async () => {
        try {
          const headers = await getAuthHeaders();
          const res = await fetch('/api/membership/my-card', {
            headers,
            credentials: 'include',
            cache: 'no-store',
          });
          const data = await res.json().catch(() => null);
          if (active && res.ok && data?.success && data?.hasCard && isActiveBlackCard(data.card)) {
            setExistingCardFound(data.card);
          } else if (active) {
            setExistingCardFound(null);
          }
        } catch {
          // Non-blocking check (l'API initiate re-vérifie côté serveur)
        }
      })();
      return () => {
        active = false;
      };
    }
  }, [currentUser?.email]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [step]);

  const frontImageUrl = orderContext?.frontImageUrl || CARD_FRONT_IMG;
  const backImageUrl = orderContext?.backImageUrl || CARD_BACK_IMG;
  const isFounderPaymentTest = isSuperAdminEmail(currentUser?.email);
  const priceAmount = isFounderPaymentTest
    ? (paymentMethod === 'moov_money' ? 100 : 50)
    : orderContext?.priceAmount ?? orderContext?.plan?.price ?? 50000;
  const currency = orderContext?.currency || orderContext?.plan?.currency || 'FCFA';
  const formattedPrice = `${Number(priceAmount).toLocaleString(isEn ? 'en-US' : 'fr-FR')} ${currency}`;
  const benefits =
    orderContext?.benefits && orderContext.benefits.length > 0
      ? orderContext.benefits
      : isEn
        ? DEFAULT_BENEFITS_EN
        : DEFAULT_BENEFITS_FR;

  const paymentMethods: ReadonlyArray<{
    id: 'wave' | 'orange_money' | 'mtn_momo' | 'moov_money' | 'djamo' | 'card';
    label: string;
    desc: string;
    disabled?: boolean;
  }> = [
    { id: 'wave', label: 'Wave', desc: 'Mobile Money' },
    { id: 'orange_money', label: 'Orange Money', desc: 'Mobile Money' },
    { id: 'mtn_momo', label: 'MTN MoMo', desc: 'Mobile Money' },
    { id: 'moov_money', label: 'Moov Money', desc: 'Mobile Money' },
    { id: 'djamo', label: 'Djamo', desc: 'Mobile Money' },
    { id: 'card', label: 'Visa · Mastercard', desc: isEn ? 'Bank card' : 'Carte bancaire', disabled: true },
  ];

  const stepsMeta = [
    { num: 1 as const, code: '01', label: isEn ? 'Identity' : 'Identité' },
    { num: 2 as const, code: '02', label: isEn ? 'Handover' : 'Remise' },
    { num: 3 as const, code: '03', label: isEn ? 'Payment' : 'Règlement' },
  ];

  const clearFieldError = (key: keyof typeof fieldErrors) => {
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const handleNextStep1 = () => {
    if (!applicantName.trim()) {
      setFieldErrors({
        name: isEn ? 'Enter your full name.' : 'Renseigne ton nom complet.',
      });
      nameInputRef.current?.focus();
      return;
    }
    setFieldErrors({});
    setStep(2);
  };

  const handleNextStep2 = () => {
    const cleanEmail = applicantEmail.trim();
    const cleanPhone = applicantPhone.trim();
    const phoneDigits = cleanPhone.replace(/\D/g, '');
    const nextErrors: typeof fieldErrors = {};

    if (!cleanEmail) {
      nextErrors.email = isEn ? 'Enter your email address.' : 'Renseigne ton adresse e-mail.';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      nextErrors.email = isEn ? 'Invalid email address.' : 'Adresse e-mail invalide.';
    }

    if (!cleanPhone) {
      nextErrors.phone = isEn ? 'Enter your phone number.' : 'Renseigne ton numéro de téléphone.';
    } else if (phoneDigits.length < 8) {
      nextErrors.phone = isEn ? 'Incomplete phone number.' : 'Numéro de téléphone incomplet.';
    }

    if (handoverMode === 'delivery') {
      if (!applicantCity.trim()) {
        nextErrors.city = isEn
          ? 'Select an official city or district.'
          : 'Sélectionne une ville ou commune officielle.';
      }
      const locValidation = validateDeliveryLocation({
        country: applicantCountry,
        city: applicantCity,
        street: applicantAddress,
      });
      if (!locValidation.valid) {
        if (!applicantCity.trim()) {
          nextErrors.city = locValidation.error;
        } else {
          nextErrors.address = locValidation.error;
        }
      }
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      if (nextErrors.email) {
        emailInputRef.current?.focus();
      } else if (nextErrors.phone) {
        phoneInputRef.current?.focus();
      } else if (nextErrors.city) {
        citySelectRef.current?.focus();
      } else if (nextErrors.address) {
        addressInputRef.current?.focus();
      }
      return;
    }

    setFieldErrors({});
    setStep(3);
  };

  const handleConfirmOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      setIsAuthModalOpen(true);
      showToast(
        isEn
          ? 'Sign in or create an account to activate your LUMAREEL Black Card.'
          : 'Connecte-toi ou crée ton compte pour activer ta LUMAREEL Black Card.',
        'info'
      );
      return;
    }

    const cleanName = applicantName.trim();
    const cleanEmail = applicantEmail.trim().toLowerCase();
    if (!cleanName || !cleanEmail) {
      showToast(
        isEn
          ? 'Enter your full name and email address.'
          : 'Renseigne ton nom complet et ton e-mail.',
        'error'
      );
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      showToast(
        isEn
          ? 'Check your email address — it does not look valid.'
          : 'Vérifie ton adresse e-mail, elle ne semble pas valide.',
        'error'
      );
      return;
    }

    try {
      setIsSubmitting(true);
      setIssuedResult(null);
      const locCheck = validateDeliveryLocation({
        country: applicantCountry,
        city: applicantCity,
        street: applicantAddress,
      });
      if (!locCheck.valid || !locCheck.normalized) {
        showToast(locCheck.error || 'Localisation de livraison invalide.', 'error');
        setStep(2);
        return;
      }
      const planId = orderContext?.plan?.id || 'plan_founders_annual';
      const shippingAddress = locCheck.normalized;

      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const initRes = await fetch('/api/payments/jekopay/initiate', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          kind: 'membership_card',
          planId,
          channel: paymentMethod,
          customerName: cleanName,
          customerEmail: cleanEmail,
          customerPhone: applicantPhone.trim(),
          userId: currentUser.id,
          shippingAddress,
        }),
      });
      const initData = await initRes.json().catch(() => null);

      if (!initRes.ok || !initData?.success || !initData?.transaction) {
        throw new Error(
          initData?.error ||
            (isEn
              ? 'Unable to initiate secure payment right now.'
              : 'Impossible de démarrer le paiement sécurisé pour le moment.')
        );
      }

      const tx = initData.transaction;
      if (
        tx.status !== 'PENDING' ||
        tx.mode !== 'live' ||
        typeof tx.paymentUrl !== 'string' ||
        !/^https:\/\//i.test(tx.paymentUrl)
      ) {
        throw new Error(
          isEn
            ? 'The payment provider has not returned a valid secure payment session. No card has been activated.'
            : 'Le prestataire n’a pas fourni de session de paiement sécurisée valide. Aucune carte n’a été activée.'
        );
      }

      // La carte est créée uniquement après confirmation serveur du prestataire.
      // Le retour de paiement est vérifié dans App.tsx puis ouvre directement member_card.
      window.location.assign(tx.paymentUrl);
    } catch (err: any) {
      showToast(
        err?.message ||
          (isEn
            ? 'Could not start payment. No card has been activated.'
            : 'Impossible de démarrer le paiement. Aucune carte n’a été activée.'),
        'error'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  // =========================================================================
  // ÉTAPE 4 — CONFIRMATION STATUT MEMBRE LUMARÉEL BLACK CARD
  // =========================================================================
  if (step === 4 && issuedResult) {
    return (
      <div className="min-h-[100dvh] w-full bg-black text-white font-agrandir-regular relative overflow-x-clip">
        <div className="relative z-10 w-full max-w-xl mx-auto px-5 sm:px-8 pt-16 sm:pt-24 pb-28 flex flex-col items-center text-center">
          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.92 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.5, ease: EASE_CINEMA }}
            className="w-12 h-12 rounded-full bg-white text-black flex items-center justify-center mb-6"
          >
            <CheckCircle2 className="w-6 h-6" strokeWidth={1.9} />
          </motion.div>

          <span className="text-[11px] font-agrandir-semibold uppercase tracking-[0.26em] text-white/55">
            CLUB LUMARÉEL · BLACK CARD
          </span>

          <h1 className="mt-3 font-agrandir-extrabold text-3xl sm:text-4xl leading-[1.06] tracking-[-0.025em] text-white text-balance">
            {isEn
              ? 'You are a LUMARÉEL Black Card member.'
              : 'Vous êtes membre LUMARÉEL Black Card.'}
          </h1>

          <p className="mt-3.5 text-sm sm:text-base text-white/60 max-w-md leading-relaxed text-balance">
            {isEn
              ? 'Your membership is confirmed and active on your LUMARÉEL account.'
              : 'Votre adhésion est confirmée et active sur votre compte LUMARÉEL.'}
          </p>

          <dl className="mt-10 w-full text-left border-y border-white/15 divide-y divide-white/10 text-xs sm:text-sm">
            <div className="py-3.5 flex items-center justify-between gap-4">
              <dt className="text-white/50">{isEn ? 'Member' : 'Titulaire'}</dt>
              <dd className="font-agrandir-extrabold uppercase tracking-wide text-white">
                {issuedResult.card.cardholderName}
              </dd>
            </div>
            <div className="py-3.5 flex items-center justify-between gap-4">
              <dt className="text-white/50">{isEn ? 'Member number' : 'Numéro membre'}</dt>
              <dd className="font-mono text-white tabular-nums">{issuedResult.card.cardNumber}</dd>
            </div>
            <div className="py-3.5 flex items-center justify-between gap-4">
              <dt className="text-white/50">{isEn ? 'Status' : 'Statut'}</dt>
              <dd className="font-agrandir-semibold text-white">
                {isEn ? 'Active member' : 'Membre actif'}
              </dd>
            </div>
          </dl>

          <div className="mt-10">
            <button
              type="button"
              onClick={() => onCardIssued(issuedResult.card)}
              className="min-h-[50px] px-8 rounded-[4px] bg-white hover:bg-neutral-200 text-black font-agrandir-extrabold text-sm inline-flex items-center justify-center gap-2.5 transition-colors cursor-pointer lum-press whitespace-nowrap"
            >
              <span>{isEn ? 'Continue' : 'Continuer'}</span>
              <ArrowRight className="w-4 h-4" strokeWidth={2} />
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Règle stricte : une seule LUMARÉEL Black Card autorisée par adresse e-mail
  if (existingCardFound) {
    return (
      <div className="min-h-[100dvh] w-full bg-black text-white font-agrandir-regular flex items-center justify-center px-5 py-16">
        <div className="w-full max-w-lg text-center space-y-6">
          <div className="w-12 h-12 rounded-full bg-white text-black flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-6 h-6" strokeWidth={1.9} />
          </div>
          <span className="block text-[11px] font-agrandir-semibold uppercase tracking-[0.26em] text-white/55">
            CLUB LUMARÉEL · LUMARÉEL BLACK CARD
          </span>
          <h1 className="font-agrandir-extrabold text-2xl sm:text-3xl text-white">
            {isEn
              ? 'You already hold a LUMARÉEL Black Card.'
              : 'Vous détenez déjà une LUMARÉEL Black Card.'}
          </h1>
          <p className="text-sm text-white/65 leading-relaxed">
            {isEn
              ? `Only one LUMARÉEL Black Card is allowed per email address (${existingCardFound.cardholderEmail}). Your membership is already active.`
              : `Une seule LUMARÉEL Black Card est autorisée par adresse e-mail (${existingCardFound.cardholderEmail}). Votre adhésion est déjà active.`}
          </p>
          <div className="border-y border-white/15 py-4 text-xs flex items-center justify-between">
            <span className="text-white/50">{isEn ? 'Card number' : 'Numéro de carte'}</span>
            <span className="font-mono text-white">{existingCardFound.cardNumber}</span>
          </div>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => onCardIssued(existingCardFound)}
              className="w-full sm:w-auto min-h-[48px] px-7 rounded-[4px] bg-white hover:bg-neutral-200 text-black font-agrandir-extrabold text-sm cursor-pointer"
            >
              {isEn ? 'Open my member status' : 'Voir mon statut membre'}
            </button>
            <button
              type="button"
              onClick={onBack}
              className="w-full sm:w-auto min-h-[48px] px-7 rounded-[4px] border border-white/20 hover:bg-white/10 text-white text-sm cursor-pointer"
            >
              {isEn ? 'Back' : 'Retour'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // PAGE COMPLÈTE D'ACQUISITION — CORRÉLÉE À LA LANDING PAGE (#efebe4 + #000)
  // =========================================================================
  return (
    <div className="min-h-[100dvh] w-full bg-[#efebe4] text-[#111111] font-agrandir-regular pb-[calc(6.5rem+env(safe-area-inset-bottom,0px))] md:pb-16">
      {/* Barre éditoriale supérieure de la page */}
      <div
        className={`w-full border-b border-black/10 bg-[#efebe4]/90 backdrop-blur-md sticky z-30 ${
          isStandalone
            ? 'top-0'
            : 'top-[calc(3.75rem+env(safe-area-inset-top,0px))] md:top-0'
        }`}
      >
        <div className="w-full max-w-[1160px] mx-auto px-5 sm:px-8 h-14 sm:h-16 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 min-h-[40px] pr-3 text-xs sm:text-sm font-agrandir-semibold text-black/70 hover:text-[#111111] transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" strokeWidth={1.8} />
            <span>{isEn ? 'Back to overview' : 'Retour à la présentation'}</span>
          </button>

          <span className="hidden sm:inline text-[11px] font-agrandir-semibold uppercase tracking-[0.26em] text-black/45 whitespace-nowrap">
            LUMAREEL BLACK CARD
          </span>

          {/* Progression discrète en typographie pure (sans pilules) */}
          <nav
            aria-label={isEn ? 'Order steps' : 'Étapes'}
            className="flex items-center gap-2 sm:gap-3 text-[11px] sm:text-xs font-agrandir-semibold"
          >
            {stepsMeta.map((item, idx) => {
              const isCurrent = step === item.num;
              const isDone = step > item.num;
              const canJump = item.num < step;
              return (
                <React.Fragment key={item.num}>
                  {idx > 0 && (
                    <span aria-hidden="true" className="text-black/25">
                      ·
                    </span>
                  )}
                  <button
                    type="button"
                    disabled={!canJump}
                    onClick={() => canJump && setStep(item.num)}
                    className={`whitespace-nowrap transition-colors ${
                      isCurrent
                        ? 'text-[#111111] font-agrandir-extrabold'
                        : isDone
                          ? 'text-black/65 hover:text-[#111111] cursor-pointer'
                          : 'text-black/35 cursor-default'
                    }`}
                  >
                    <span className="tabular-nums mr-1">{item.code}</span>
                    <span className="hidden sm:inline">{item.label}</span>
                  </button>
                </React.Fragment>
              );
            })}
          </nav>
        </div>
      </div>

      {/* Corps principal : Split Studio Noir (gauche sticky) + Configurateur Lin Chaud (droite) */}
      <div className="w-full max-w-[1160px] mx-auto px-5 sm:px-8 pt-7 sm:pt-12 pb-28 lg:pb-24">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
          {/* =============================================================== */}
          {/* COLONNE GAUCHE — SCÈNE PRODUIT 3D (Même ADN que la Landing)     */}
          {/* =============================================================== */}
          <aside className="lg:col-span-5 lg:sticky lg:top-24">
            <div className="relative rounded-[26px] bg-[#080808] text-white p-6 sm:p-8 overflow-hidden shadow-[0_30px_70px_rgba(0,0,0,0.22)]">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  background:
                    'radial-gradient(68% 52% at 50% 24%, rgba(255,255,255,0.12) 0%, rgba(255,255,255,0.025) 48%, rgba(0,0,0,0) 78%)',
                }}
              />
              <HalftoneField tone="light" className="opacity-35" />

              <div className="relative z-10 flex flex-col items-center">
                <div className="w-full flex items-center justify-between text-[10px] font-agrandir-semibold uppercase tracking-[0.26em] text-white/45">
                  <span>LUMAREEL BLACK CARD</span>
                  <button
                    type="button"
                    onClick={() => setCardFlipped((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 text-white/65 hover:text-white transition-colors cursor-pointer tracking-[0.14em]"
                  >
                    <RotateCw className="w-3 h-3" strokeWidth={1.8} />
                    <span>{cardFlipped ? (isEn ? 'Front' : 'Recto') : isEn ? 'Back' : 'Verso'}</span>
                  </button>
                </div>

                {/* Vraie carte 3D interactive */}
                <div className="mt-6 sm:mt-7 w-full max-w-[310px] sm:max-w-[360px]">
                  <VolumetricBlackCard
                    manualFlipped={cardFlipped}
                    onToggleFlip={() => setCardFlipped((prev) => !prev)}
                    shadowTone="dark"
                    openingSweep
                    frontImageUrl={frontImageUrl}
                    backImageUrl={backImageUrl}
                    ariaLabel={
                      isEn ? 'Turn the LUMAREEL Black Card' : 'Retourner la LUMAREEL Black Card'
                    }
                    frontAlt={isEn ? 'LUMAREEL Black Card — Front' : 'LUMAREEL Black Card — Recto'}
                    backAlt={isEn ? 'LUMAREEL Black Card — Back' : 'LUMAREEL Black Card — Verso'}
                  />
                </div>

                {/* Fiche dynamique en direct synchronisée avec la saisie */}
                <dl className="mt-7 w-full border-t border-white/12 divide-y divide-white/10 text-xs">
                  <div className="py-3 flex items-center justify-between gap-4">
                    <dt className="text-white/45">{isEn ? 'Cardholder' : 'Titulaire'}</dt>
                    <dd className="font-agrandir-extrabold uppercase tracking-wider text-white truncate max-w-[60%] text-right">
                      {applicantName.trim() || (isEn ? 'YOUR NAME' : 'VOTRE NOM')}
                    </dd>
                  </div>
                  <div className="py-3 flex items-center justify-between gap-4">
                    <dt className="text-white/45">{isEn ? 'Handover' : 'Remise'}</dt>
                    <dd className="font-agrandir-semibold text-white/85 truncate max-w-[60%] text-right">
                      {[applicantCity.trim(), applicantAddress.trim()].filter(Boolean).join(' · ') || (isEn ? 'Home delivery' : 'Livraison à domicile')}
                    </dd>
                  </div>
                  <div className="py-3 flex items-center justify-between gap-4">
                    <dt className="text-white/45">{isEn ? 'Annual membership' : 'Adhésion annuelle'}</dt>
                    <dd className="font-agrandir-extrabold text-sm text-white tabular-nums">
                      {formattedPrice}
                    </dd>
                  </div>
                </dl>

                {/* Rappel discret des 7 privilèges inclus */}
                <div className="mt-3 w-full border-t border-white/12 pt-3">
                  <button
                    type="button"
                    onClick={() => setPerksOpen((o) => !o)}
                    className="w-full min-h-[36px] flex items-center justify-between text-xs font-agrandir-semibold text-white/70 hover:text-white transition-colors cursor-pointer"
                  >
                    <span>
                      {isEn
                        ? '7 privileges included with your card'
                        : 'Les 7 privilèges inclus avec ta carte'}
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 transition-transform duration-200 ${perksOpen ? 'rotate-180' : ''}`}
                    />
                  </button>
                  <AnimatePresence initial={false}>
                    {perksOpen && (
                      <motion.ul
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.24, ease: EASE_CINEMA }}
                        className="overflow-hidden divide-y divide-white/[0.07] mt-2 text-left"
                      >
                        {benefits.map((b) => (
                          <li key={b.title} className="py-2.5">
                            <p className="text-xs font-agrandir-semibold text-white/90">{b.title}</p>
                            <p className="text-[11px] text-white/45 mt-0.5 leading-snug">{b.desc}</p>
                          </li>
                        ))}
                      </motion.ul>
                    )}
                  </AnimatePresence>
                </div>
              </div>
            </div>
          </aside>

          {/* =============================================================== */}
          {/* COLONNE DROITE — PARCOURS D'ACQUISITION ÉDITORIAL EN 3 TEMPS    */}
          {/* =============================================================== */}
          <div className="lg:col-span-7">
            <div className="pb-7 border-b border-black/10">
              <p className="text-[11px] font-agrandir-semibold uppercase tracking-[0.24em] text-black/45">
                {step === 1
                  ? isEn
                    ? 'Step 01 · Personalization'
                    : 'Étape 01 · Personnalisation'
                  : step === 2
                    ? isEn
                      ? 'Step 02 · Contact & Handover'
                      : 'Étape 02 · Coordonnées & Remise'
                    : isEn
                      ? 'Step 03 · Confirmation & Payment'
                      : 'Étape 03 · Règlement & Activation'}
              </p>
              <h1 className="mt-2 font-agrandir-extrabold text-3xl sm:text-5xl leading-[1.03] tracking-[-0.03em] text-[#111111] text-balance">
                {step === 1
                  ? isEn
                    ? 'Make the LUMAREEL Black Card yours.'
                    : 'Obtenir ma LUMAREEL Black Card.'
                  : step === 2
                    ? isEn
                      ? 'Where should we reach you?'
                      : 'Comment te remettre ta carte ?'
                    : isEn
                      ? 'Choose how you want to pay.'
                      : 'Choisis ton moyen de règlement.'}
              </h1>
              <p className="mt-3 text-sm sm:text-base text-black/60 leading-relaxed max-w-xl">
                {step === 1
                  ? isEn
                    ? 'Active immediately in your LUMAREEL app, with your personal physical card prepared under your name.'
                    : 'Active immédiatement dans ton application LUMAREEL, avec ta vraie carte physique préparée à ton nom.'
                  : step === 2
                    ? isEn
                      ? 'We use these details to link your membership and coordinate your physical card handover.'
                      : 'Ces informations servent à activer ta LUMAREEL Black Card et à organiser la remise de ta carte physique.'
                    : isEn
                      ? 'One annual fee, no hidden charges. Your LUMAREEL Black Card activates right after confirmation.'
                      : 'Un seul règlement pour 12 mois, sans frais caché. Ta LUMAREEL Black Card s’active tout de suite après validation.'}
              </p>
            </div>

            <AnimatePresence mode="wait">
              {step === 1 && (
                <motion.div
                  key="order-step-1"
                  initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={prefersReducedMotion ? undefined : { opacity: 0, y: -8 }}
                  transition={{ duration: 0.25, ease: EASE_CINEMA }}
                  className="pt-8 space-y-8"
                >
                  {/* Nom sur la carte */}
                  <div className="space-y-2.5">
                    <label
                      htmlFor="lum-card-holder-name"
                      className="block text-sm font-agrandir-extrabold text-[#111111]"
                    >
                      {isEn ? 'Your full name' : 'Ton nom complet'}
                    </label>
                    <div
                      className={`rounded-[14px] bg-white border transition-colors ${
                        fieldErrors.name
                          ? 'border-red-600 ring-1 ring-red-600/20'
                          : 'border-black/15 focus-within:border-[#111111]'
                      }`}
                    >
                      <input
                        ref={nameInputRef}
                        id="lum-card-holder-name"
                        type="text"
                        autoComplete="off"
                        value={applicantName}
                        onChange={(e) => {
                          setApplicantName(e.target.value.toUpperCase());
                          clearFieldError('name');
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleNextStep1();
                          }
                        }}
                        placeholder={isEn ? 'YOUR FULL NAME' : 'TON NOM COMPLET'}
                        aria-invalid={Boolean(fieldErrors.name)}
                        required
                        className="w-full min-h-[54px] px-4 py-3.5 rounded-[14px] bg-transparent text-[#111111] font-mono text-sm uppercase tracking-wider outline-none"
                      />
                      {fieldErrors.name && (
                        <p
                          role="alert"
                          className="px-4 pb-2.5 -mt-1.5 flex items-center gap-1.5 text-[11px] font-agrandir-semibold text-red-600"
                        >
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
                          <span>{fieldErrors.name}</span>
                        </p>
                      )}
                    </div>
                    <p className="text-xs text-black/50">
                      {isEn
                        ? 'This name is linked to your LUMAREEL Black Card and checked at VIP entrances.'
                        : 'C’est le nom lié à ta LUMAREEL Black Card et vérifié à l’entrée VIP.'}
                    </p>
                  </div>

                  {/* Livraison à domicile uniquement */}
                  <div className="rounded-[16px] border border-black/10 bg-white p-4 sm:p-5">
                    <div className="flex items-start gap-3">
                      <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-[#111111]" strokeWidth={1.8} />
                      <div>
                        <p className="font-agrandir-extrabold text-sm text-[#111111]">
                          {isEn ? 'Home delivery only' : 'Livraison à domicile uniquement'}
                        </p>
                        <p className="mt-1 text-xs leading-relaxed text-black/60">
                          {isEn
                            ? 'Your physical LUMAREEL Black Card is delivered straight to your home at the address you provide. No trip or concert pickup is needed.'
                            : 'Ta LUMAREEL Black Card physique est livrée directement chez toi, à l’adresse que tu indiques. Tu n’as pas besoin de te déplacer : nous nous chargeons de te la faire parvenir.'}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Formule unique claire */}
                  <div className="p-5 rounded-[16px] bg-white border border-black/10 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <span className="text-[10px] font-agrandir-semibold uppercase tracking-[0.2em] text-black/45 block">
                        {isEn ? 'Membership' : 'Formule annuelle'}
                      </span>
                      <p className="mt-1 font-agrandir-extrabold text-base text-[#111111]">
                        LUMAREEL Black Card
                      </p>
                      <p className="text-xs text-black/55 mt-0.5">
                        {isEn
                          ? '12 months · Physical card + instant app access'
                          : '12 mois · Ta vraie carte physique + accès immédiat dans l’app'}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-agrandir-extrabold text-xl sm:text-2xl tabular-nums text-[#111111]">
                        {formattedPrice}
                      </p>
                      <p className="text-[11px] text-black/45">{isEn ? '/ year' : '/ an'}</p>
                    </div>
                  </div>

                  <div className="pt-2 flex items-center justify-end">
                    <button
                      type="button"
                      onClick={handleNextStep1}
                      className="w-full sm:w-auto min-h-[54px] px-9 rounded-full bg-[#111111] hover:bg-black/85 text-white font-agrandir-extrabold text-sm sm:text-base inline-flex items-center justify-center gap-2.5 transition-colors cursor-pointer lum-press whitespace-nowrap"
                    >
                      <span>{isEn ? 'Continue to contact info' : 'Continuer vers mes coordonnées'}</span>
                      <ArrowRight className="w-4 h-4" strokeWidth={2} />
                    </button>
                  </div>
                </motion.div>
              )}

              {step === 2 && (
                <motion.div
                  key="order-step-2"
                  initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={prefersReducedMotion ? undefined : { opacity: 0, y: -8 }}
                  transition={{ duration: 0.25, ease: EASE_CINEMA }}
                  className="pt-8 space-y-6"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <label
                        htmlFor="lum-card-email"
                        className="text-xs font-agrandir-extrabold text-[#111111] block"
                      >
                        {isEn ? 'Your email *' : 'Ton e-mail *'}
                      </label>
                      <div
                        className={`rounded-[14px] bg-white border transition-colors ${
                          fieldErrors.email
                            ? 'border-red-600 ring-1 ring-red-600/20'
                            : 'border-black/15 focus-within:border-[#111111]'
                        }`}
                      >
                        <input
                          ref={emailInputRef}
                          id="lum-card-email"
                          type="email"
                          autoComplete="off"
                          value={applicantEmail}
                          readOnly={Boolean(currentUser?.email)}
                          onChange={(e) => {
                            if (currentUser?.email) return;
                            setApplicantEmail(e.target.value);
                            clearFieldError('email');
                          }}
                          placeholder="email@domain.com"
                          aria-invalid={Boolean(fieldErrors.email)}
                          required
                          className={`w-full min-h-[52px] px-4 py-3 rounded-[14px] bg-transparent text-[#111111] text-sm outline-none ${
                            currentUser?.email ? 'opacity-70 cursor-not-allowed' : ''
                          }`}
                        />
                        {fieldErrors.email && (
                          <p
                            role="alert"
                            className="px-4 pb-2.5 -mt-1.5 flex items-center gap-1.5 text-[11px] font-agrandir-semibold text-red-600"
                          >
                            <AlertCircle className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
                            <span>{fieldErrors.email}</span>
                          </p>
                        )}
                      </div>
                      <p className="text-[11px] text-black/45">
                        {isEn
                          ? 'One LUMARÉEL Black Card per email address.'
                          : 'Une seule LUMARÉEL Black Card autorisée par adresse e-mail.'}
                      </p>
                    </div>

                    <div className="space-y-2">
                      <label
                        htmlFor="lum-card-phone"
                        className="text-xs font-agrandir-extrabold text-[#111111] block"
                      >
                        {isEn ? 'Your phone number *' : 'Ton numéro de téléphone *'}
                      </label>
                      <div
                        className={`rounded-[14px] bg-white border transition-colors ${
                          fieldErrors.phone
                            ? 'border-red-600 ring-1 ring-red-600/20'
                            : 'border-black/15 focus-within:border-[#111111]'
                        }`}
                      >
                        <input
                          ref={phoneInputRef}
                          id="lum-card-phone"
                          type="tel"
                          autoComplete="off"
                          value={applicantPhone}
                          onChange={(e) => {
                            setApplicantPhone(e.target.value);
                            clearFieldError('phone');
                          }}
                          placeholder="+225 07 00 00 00 00"
                          aria-invalid={Boolean(fieldErrors.phone)}
                          required
                          className="w-full min-h-[52px] px-4 py-3 rounded-[14px] bg-transparent text-[#111111] text-sm outline-none"
                        />
                        {fieldErrors.phone && (
                          <p
                            role="alert"
                            className="px-4 pb-2.5 -mt-1.5 flex items-center gap-1.5 text-[11px] font-agrandir-semibold text-red-600"
                          >
                            <AlertCircle className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
                            <span>{fieldErrors.phone}</span>
                          </p>
                        )}
                      </div>
                    </div>
                  </div>

                  {handoverMode === 'delivery' ? (
                    <div className="space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <label
                            htmlFor="lum-card-country"
                            className="text-xs font-agrandir-extrabold text-[#111111] block"
                          >
                            {isEn ? 'Country *' : 'Pays *'}
                          </label>
                          <div className="rounded-[14px] bg-white border border-black/15 focus-within:border-[#111111] transition-colors">
                            <select
                              id="lum-card-country"
                              value={applicantCountry}
                              onChange={(e) => {
                                setApplicantCountry(e.target.value);
                                setApplicantCity('');
                                clearFieldError('city');
                              }}
                              className="w-full min-h-[52px] px-4 py-3 rounded-[14px] bg-transparent text-[#111111] text-sm outline-none cursor-pointer"
                            >
                              {VERIFIED_LOCATIONS.map((loc) => (
                                <option key={loc.code} value={loc.name}>
                                  {loc.name}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <div className="space-y-2">
                          <label
                            htmlFor="lum-card-city"
                            className="text-xs font-agrandir-extrabold text-[#111111] block"
                          >
                            {isEn ? 'Official city / district *' : 'Ville ou commune officielle *'}
                          </label>
                          <div
                            className={`rounded-[14px] bg-white border transition-colors ${
                              fieldErrors.city
                                ? 'border-red-600 ring-1 ring-red-600/20'
                                : 'border-black/15 focus-within:border-[#111111]'
                            }`}
                          >
                            <select
                              ref={citySelectRef}
                              id="lum-card-city"
                              value={applicantCity}
                              onChange={(e) => {
                                setApplicantCity(e.target.value);
                                clearFieldError('city');
                              }}
                              aria-invalid={Boolean(fieldErrors.city)}
                              className="w-full min-h-[52px] px-4 py-3 rounded-[14px] bg-transparent text-[#111111] text-sm outline-none cursor-pointer"
                            >
                              <option value="">
                                {isEn ? 'Select your city / district...' : 'Choisis ta ville ou commune...'}
                              </option>
                              {(
                                VERIFIED_LOCATIONS.find((l) => l.name === applicantCountry)?.cities || []
                              ).map((cityName) => (
                                <option key={cityName} value={cityName}>
                                  {cityName}
                                </option>
                              ))}
                            </select>
                            {fieldErrors.city && (
                              <p
                                role="alert"
                                className="px-4 pb-2.5 -mt-1.5 flex items-center gap-1.5 text-[11px] font-agrandir-semibold text-red-600"
                              >
                                <AlertCircle className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
                                <span>{fieldErrors.city}</span>
                              </p>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="space-y-2">
                        <label
                          htmlFor="lum-card-address"
                          className="text-xs font-agrandir-extrabold text-[#111111] block"
                        >
                          {isEn ? 'Precise neighborhood / street / landmark *' : 'Quartier, rue ou repère précis *'}
                        </label>
                        <div
                          className={`rounded-[14px] bg-white border transition-colors ${
                            fieldErrors.address
                              ? 'border-red-600 ring-1 ring-red-600/20'
                              : 'border-black/15 focus-within:border-[#111111]'
                          }`}
                        >
                          <input
                            ref={addressInputRef}
                            id="lum-card-address"
                            type="text"
                            autoComplete="off"
                            value={applicantAddress}
                            onChange={(e) => {
                              setApplicantAddress(e.target.value);
                              clearFieldError('address');
                            }}
                            placeholder="Ex: Riviera Palmeraie, Rue des Jardins, près de..."
                            aria-invalid={Boolean(fieldErrors.address)}
                            className="w-full min-h-[52px] px-4 py-3 rounded-[14px] bg-transparent text-[#111111] text-sm outline-none"
                          />
                          {fieldErrors.address && (
                            <p
                              role="alert"
                              className="px-4 pb-2.5 -mt-1.5 flex items-center gap-1.5 text-[11px] font-agrandir-semibold text-red-600"
                            >
                              <AlertCircle className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
                              <span>{fieldErrors.address}</span>
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="p-4 sm:p-5 rounded-[16px] bg-white border border-black/10 flex items-start gap-3">
                      <Sparkles className="w-4 h-4 text-[#111111] shrink-0 mt-0.5" strokeWidth={1.8} />
                      <p className="text-xs sm:text-sm text-black/65 leading-relaxed">
                        {isEn
                          ? 'Your digital LUMAREEL Black Card is active right away in the app, and your physical card will be waiting under your name at the dedicated welcome desk of your next LUMAREEL concert.'
                          : 'Ta LUMAREEL Black Card numérique s’active tout de suite dans l’application, et ta carte physique t’attendra à ton nom à l’accueil dédié lors de ton prochain concert LUMAREEL.'}
                      </p>
                    </div>
                  )}

                  <div className="pt-3 flex flex-col-reverse sm:flex-row items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => setStep(1)}
                      className="w-full sm:w-auto min-h-[52px] px-7 rounded-full border border-black/15 hover:border-black/40 text-[#111111] font-agrandir-semibold text-sm transition-colors cursor-pointer"
                    >
                      {isEn ? 'Back' : 'Retour'}
                    </button>
                    <button
                      type="button"
                      onClick={handleNextStep2}
                      className="w-full sm:w-auto min-h-[54px] px-9 rounded-full bg-[#111111] hover:bg-black/85 text-white font-agrandir-extrabold text-sm sm:text-base inline-flex items-center justify-center gap-2.5 transition-colors cursor-pointer lum-press whitespace-nowrap"
                    >
                      <span>{isEn ? 'Continue to payment' : 'Continuer vers le règlement'}</span>
                      <ArrowRight className="w-4 h-4" strokeWidth={2} />
                    </button>
                  </div>
                </motion.div>
              )}

              {step === 3 && (
                <motion.form
                  key="order-step-3"
                  noValidate
                  onSubmit={handleConfirmOrder}
                  initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={prefersReducedMotion ? undefined : { opacity: 0, y: -8 }}
                  transition={{ duration: 0.25, ease: EASE_CINEMA }}
                  className="pt-8 space-y-7"
                >
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {paymentMethods.map((m) => {
                      const isSelected = paymentMethod === m.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          disabled={Boolean(m.disabled)}
                          onClick={() => {
                            if (!m.disabled) setPaymentMethod(m.id);
                          }}
                          className={`relative min-h-[88px] rounded-[14px] border p-3 text-left transition-all ${
                            m.disabled
                              ? 'cursor-not-allowed border-black/[0.08] bg-[#F4F4F4] opacity-65'
                              : isSelected
                                ? 'border-[#111111] bg-[#111111] text-white shadow-md'
                                : 'border-black/12 bg-white text-[#111111] hover:border-black/35'
                          }`}
                        >
                          {isSelected && (
                            <span className="absolute right-2.5 top-2.5 flex h-4 w-4 items-center justify-center rounded-full bg-white text-black">
                              <Check className="h-2.5 w-2.5" strokeWidth={2.5} />
                            </span>
                          )}
                          <div className="flex h-10 items-center justify-center gap-2">
                            {m.id === 'wave' && <img src="https://developer.jeko.africa/logos/wave.png" alt="Wave" className="max-h-8 max-w-[104px] object-contain" />}
                            {m.id === 'orange_money' && <img src="https://developer.jeko.africa/logos/orange-money.png" alt="Orange Money" className="max-h-8 max-w-[112px] object-contain" />}
                            {m.id === 'mtn_momo' && <img src="https://developer.jeko.africa/logos/mtn.png" alt="MTN Mobile Money" className="max-h-8 max-w-[92px] object-contain" />}
                            {m.id === 'moov_money' && <img src="https://developer.jeko.africa/logos/moov-money.png" alt="Moov Money" className="max-h-8 max-w-[92px] object-contain" />}
                            {m.id === 'djamo' && <img src="https://developer.jeko.africa/logos/djamo.png" alt="Djamo" className="max-h-8 max-w-[100px] object-contain" />}
                            {m.id === 'card' && (
                              <div className="flex items-center justify-center gap-2">
                                <img src="https://developer.jeko.africa/logos/visa.svg" alt="Visa" className="h-7 w-auto max-w-[58px] object-contain" />
                                <img src="https://developer.jeko.africa/logos/mastercard.png" alt="Mastercard" className="h-7 w-auto max-w-[48px] object-contain" />
                              </div>
                            )}
                          </div>
                          <div className={`mt-1 text-center text-[11px] font-agrandir-semibold ${
                            isSelected ? 'text-white/70' : 'text-black/55'
                          }`}>{m.label}</div>
                          {m.disabled && (
                            <div className="mt-0.5 text-center text-[9px] text-black/40">
                              {isEn ? 'Not yet available' : 'Activation à confirmer par Jèko'}
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {/* Récapitulatif net et transparent */}
                  <div className="p-5 sm:p-6 rounded-[18px] bg-white border border-black/10 space-y-3 text-sm">
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-black/60">
                        {isEn
                          ? 'Your LUMAREEL Black Card (1 year)'
                          : 'Ta LUMAREEL Black Card (1 an)'}
                      </span>
                      <span className="font-mono font-semibold text-[#111111] tabular-nums">
                        {formattedPrice}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-black/60">
                        {isEn ? 'Physical card (home delivery)' : 'Carte physique (livraison à domicile)'}
                      </span>
                      <span className="font-agrandir-semibold text-[#111111]">
                        {isEn ? 'Included' : 'Incluse'}
                      </span>
                    </div>
                    <div className="pt-3.5 border-t border-black/10 flex items-center justify-between gap-4 text-base">
                      <span className="font-agrandir-extrabold text-[#111111]">
                        {isEn ? 'Total to pay' : 'Total à payer'}
                      </span>
                      <span className="font-agrandir-extrabold font-mono text-lg text-[#111111] tabular-nums">
                        {formattedPrice}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 text-xs text-black/55">
                    <ShieldCheck className="w-4 h-4 shrink-0 text-black/70" strokeWidth={1.75} />
                    <span>
                      {isEn
                        ? 'Secured via JekoPay. Instant activation in your LUMAREEL space upon validation. Not a bank card.'
                        : 'Paiement sécurisé via JekoPay. Activation immédiate dans ton espace LUMAREEL dès validation. Carte membre dédiée (non bancaire).'}
                    </span>
                  </div>

                  <div className="pt-2 flex flex-col-reverse sm:flex-row items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => setStep(2)}
                      disabled={isSubmitting}
                      className="w-full sm:w-auto min-h-[52px] px-7 rounded-full border border-black/15 hover:border-black/40 text-[#111111] font-agrandir-semibold text-sm transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {isEn ? 'Back' : 'Retour'}
                    </button>
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full sm:w-auto min-h-[54px] px-7 sm:px-9 rounded-full bg-[#111111] hover:bg-black/85 disabled:opacity-60 text-white font-agrandir-extrabold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer lum-press"
                    >
                      <span>
                        {isSubmitting
                          ? isEn
                            ? 'Validating...'
                            : 'Validation...'
                          : isEn
                            ? 'Validate'
                            : 'Valider'}
                      </span>
                      {!isSubmitting && <ArrowRight className="w-4 h-4" strokeWidth={2} />}
                    </button>
                  </div>
                </motion.form>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>
    </div>
  );
};

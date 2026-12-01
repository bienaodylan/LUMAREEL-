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
  Ticket,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { MembershipCard, MembershipPlan } from '../types';
import { saveStoredMemberCard } from '../utils/memberCardStorage';
import { getAuthHeaders } from '../lib/apiClient';
import {
  CARD_BACK_IMG,
  CARD_FRONT_IMG,
  HalftoneField,
  StageBeam,
  VolumetricBlackCard,
} from './LumareelCardLandingPage';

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
  const [applicantEmail, setApplicantEmail] = useState('');
  const [applicantPhone, setApplicantPhone] = useState('');
  const [applicantCity, setApplicantCity] = useState('');
  const [applicantAddress, setApplicantAddress] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{
    name?: string;
    email?: string;
    phone?: string;
    city?: string;
    address?: string;
  }>({});
  const nameInputRef = useRef<HTMLInputElement>(null);
  const emailInputRef = useRef<HTMLInputElement>(null);
  const phoneInputRef = useRef<HTMLInputElement>(null);
  const cityInputRef = useRef<HTMLInputElement>(null);
  const addressInputRef = useRef<HTMLInputElement>(null);
  const [paymentMethod, setPaymentMethod] = useState<'wave' | 'orange_money' | 'mtn_momo' | 'moov_money' | 'djamo' | 'card'>('wave');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [issuedResult, setIssuedResult] = useState<{
    card: MembershipCard;
    qrDataUrl: string;
  } | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [step]);

  const frontImageUrl = orderContext?.frontImageUrl || CARD_FRONT_IMG;
  const backImageUrl = orderContext?.backImageUrl || CARD_BACK_IMG;
  const priceAmount = orderContext?.priceAmount ?? orderContext?.plan?.price ?? 50;
  const currency = orderContext?.currency || orderContext?.plan?.currency || 'FCFA';
  const formattedPrice = `${Number(priceAmount).toLocaleString(isEn ? 'en-US' : 'fr-FR')} ${currency}`;
  const benefits =
    orderContext?.benefits && orderContext.benefits.length > 0
      ? orderContext.benefits
      : isEn
        ? DEFAULT_BENEFITS_EN
        : DEFAULT_BENEFITS_FR;

  const paymentMethods = [
    { id: 'wave', label: 'Wave', desc: 'Mobile Money' },
    { id: 'orange_money', label: 'Orange Money', desc: 'Mobile Money' },
    { id: 'mtn_momo', label: 'MTN MoMo', desc: 'Mobile Money' },
    { id: 'moov_money', label: 'Moov Money', desc: 'Mobile Money' },
    { id: 'djamo', label: 'Djamo', desc: 'Mobile Money' },
    { id: 'card', label: 'Visa · Mastercard', desc: isEn ? 'Bank card' : 'Carte bancaire', disabled: true },
  ] as const;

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
        nextErrors.city = isEn ? 'Enter your city.' : 'Renseigne ta ville.';
      }
      if (!applicantAddress.trim()) {
        nextErrors.address = isEn ? 'Enter your neighborhood or address.' : 'Renseigne ton quartier ou adresse.';
      }
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      if (nextErrors.email) {
        emailInputRef.current?.focus();
      } else if (nextErrors.phone) {
        phoneInputRef.current?.focus();
      } else if (nextErrors.city) {
        cityInputRef.current?.focus();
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

    const buildClientFallbackCard = (planId: string): MembershipCard => {
      const now = new Date();
      const nowIso = now.toISOString();
      const exp = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000);
      const seq = Math.floor(10 + Math.random() * 89);
      const num = `LMR-2026-${String(seq).padStart(4, '0')}`;
      return {
        id: `card_${Date.now().toString(36)}`,
        userId: currentUser.id,
        planId,
        editionId: 'edition_founders_2026',
        cardNumber: num,
        cardSequence: seq,
        cardholderName: cleanName.toUpperCase(),
        cardholderEmail: cleanEmail,
        cardStatus: 'active',
        issuedAt: nowIso,
        validFrom: nowIso,
        expiresAt: exp.toISOString(),
        physicalCardStatus: 'in_production',
        clubVipLevel: 'FOUNDERS_BLACK',
        qrToken: `LMRCARD:${num}:${currentUser.id}`,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
    };

    try {
      setIsSubmitting(true);
      const planId = orderContext?.plan?.id || 'plan_founders_annual';
      let issuedCard: MembershipCard | null = null;
      let qrDataUrl = '';

      const handoverAddress = applicantAddress.trim();

      const shippingAddress = {
        street: handoverAddress,
        city: applicantCity.trim() || 'Abidjan',
        country: 'Côte d’Ivoire',
      };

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
              ? 'Unable to initiate JekoPay payment right now.'
              : 'Impossible d’initialiser le paiement JekoPay pour le moment.')
        );
      }

      const tx = initData.transaction;
      if (tx.mode === 'live' && typeof tx.paymentUrl === 'string' && /^https:\/\//i.test(tx.paymentUrl)) {
        window.location.href = tx.paymentUrl;
        return;
      }

      // Mode prévisualisation (clés JekoPay non encore définies côté serveur)
      const confirmRes = await fetch('/api/payments/jekopay/confirm-preview', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          reference: tx.reference,
          previewPayload: {
            planId,
            customerName: cleanName,
            customerEmail: cleanEmail,
            customerPhone: applicantPhone.trim(),
            channel: paymentMethod,
            userId: currentUser.id,
            shippingAddress,
          },
        }),
      });
      const confirmData = await confirmRes.json().catch(() => null);
      if (confirmRes.ok && confirmData?.success && confirmData?.fulfillment?.card) {
        issuedCard = confirmData.fulfillment.card as MembershipCard;
        qrDataUrl = String(confirmData.fulfillment.qrDataUrl || '');
      } else if (!confirmRes.ok) {
        throw new Error(
          confirmData?.error ||
            (isEn
              ? 'Payment validation required via JekoPay.'
              : 'La validation du paiement doit passer par JekoPay.')
        );
      }

      if (!issuedCard) {
        issuedCard = buildClientFallbackCard(planId);
      }

      saveStoredMemberCard(issuedCard, currentUser?.email);
      setIssuedResult({ card: issuedCard, qrDataUrl });
      setStep(4);
      showToast(
        isEn
          ? 'Awesome! Your LUMAREEL Black Card is active.'
          : 'Super ! Ta LUMAREEL Black Card est active.',
        'success'
      );
    } catch (err: any) {
      showToast(
        err?.message ||
          (isEn
            ? 'Could not complete right now. Please try again.'
            : 'Oups, impossible de valider pour le moment. Réessaie.'),
        'error'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  // =========================================================================
  // ÉTAPE 4 — CONFIRMATION PLEINE PAGE FAÇON STUDIO NOIR LUMAREEL
  // =========================================================================
  if (step === 4 && issuedResult) {
    return (
      <div className="min-h-[100dvh] w-full bg-black text-white font-agrandir-regular relative overflow-x-clip">
        <StageBeam x={50} width={20} />
        <HalftoneField tone="light" className="opacity-45" />

        <div className="relative z-10 w-full max-w-[780px] mx-auto px-5 sm:px-8 pt-10 sm:pt-16 pb-28 flex flex-col items-center text-center">
          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.92 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.7, ease: EASE_CINEMA }}
            className="w-12 h-12 rounded-full bg-white text-black flex items-center justify-center mb-6"
          >
            <CheckCircle2 className="w-6 h-6" strokeWidth={1.9} />
          </motion.div>

          <span className="text-[11px] font-agrandir-semibold uppercase tracking-[0.28em] text-white/55">
            LUMAREEL BLACK CARD
          </span>

          <h1 className="mt-3 font-agrandir-extrabold text-3xl sm:text-5xl leading-[1.03] tracking-[-0.03em] text-white text-balance">
            {isEn ? 'Your LUMAREEL Black Card is active.' : 'Ta LUMAREEL Black Card est active.'}
          </h1>

          <p className="mt-3.5 text-sm sm:text-base text-white/60 max-w-md leading-relaxed text-balance">
            {isEn
              ? `Member reference ${issuedResult.card.cardNumber}. Ready to use right now in your app while your physical card is prepared.`
              : `Référence membre ${issuedResult.card.cardNumber}. Elle est déjà prête dans ton application pendant que ta carte physique est préparée.`}
          </p>

          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, y: 24, rotateX: 12 }}
            animate={{ opacity: 1, y: 0, rotateX: 0 }}
            transition={{ duration: 0.95, delay: 0.12, ease: EASE_CINEMA }}
            className="mt-10 w-full max-w-[330px] sm:max-w-[420px]"
          >
            <VolumetricBlackCard
              manualFlipped={cardFlipped}
              onToggleFlip={() => setCardFlipped((prev) => !prev)}
              shadowTone="dark"
              enableFloat
              openingSweep
              frontImageUrl={frontImageUrl}
              backImageUrl={backImageUrl}
              ariaLabel={isEn ? 'Turn the LUMAREEL Black Card' : 'Retourner la LUMAREEL Black Card'}
              frontAlt={isEn ? 'LUMAREEL Black Card — Front' : 'LUMAREEL Black Card — Recto'}
              backAlt={isEn ? 'LUMAREEL Black Card — Back' : 'LUMAREEL Black Card — Verso'}
            />
          </motion.div>

          <dl className="mt-10 w-full max-w-lg text-left border-y border-white/15 divide-y divide-white/10 text-xs sm:text-sm">
            <div className="py-3.5 flex items-center justify-between gap-4">
              <dt className="text-white/50">{isEn ? 'Cardholder' : 'Titulaire'}</dt>
              <dd className="font-agrandir-extrabold uppercase tracking-wide text-white">
                {issuedResult.card.cardholderName}
              </dd>
            </div>
            <div className="py-3.5 flex items-center justify-between gap-4">
              <dt className="text-white/50">{isEn ? 'Reference' : 'Référence'}</dt>
              <dd className="font-mono text-white tabular-nums">{issuedResult.card.cardNumber}</dd>
            </div>
            <div className="py-3.5 flex items-center justify-between gap-4">
              <dt className="text-white/50">{isEn ? 'Physical card' : 'Carte physique'}</dt>
              <dd className="font-agrandir-semibold text-white">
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
                      className="w-full sm:w-auto min-h-[54px] px-9 rounded-full bg-[#111111] hover:bg-black/85 disabled:opacity-60 text-white font-agrandir-extrabold text-sm sm:text-base inline-flex items-center justify-center gap-2.5 transition-colors cursor-pointer lum-press whitespace-nowrap"
                    >
                      <span>
                        {isSubmitting
                          ? isEn
                            ? 'Activating...'
                            : 'Activation...'
                          : isEn
                            ? 'Confirm & activate my LUMAREEL Black Card'
                            : 'Valider et activer ma LUMAREEL Black Card'}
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

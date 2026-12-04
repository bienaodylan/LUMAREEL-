import React, { useState, useEffect, useRef } from 'react';
import { useApp } from '../context/AppContext';
import { Order, Ticket, TicketCategory } from '../types';
import {
  X,
  ShieldCheck,
  Ticket as TicketIcon,
  CheckCircle2,
  Loader2,
  ArrowRight,
  Printer,
  Mail,
  Clock,
  ArrowLeft,
  Smartphone,
  CreditCard,
  Lock,
  Sparkles,
  ChevronDown,
  ChevronUp,
  Check,
  Search,
} from 'lucide-react';
import { generatePersonalizedTicketEmail } from '../utils/emailTemplate';
import { formatDateLong } from '../utils/dateUtils';
import { getAuthHeaders } from '../lib/apiClient';

type CheckoutStep = 1 | 2 | 3 | 4;
type PaymentOption = 'wave' | 'orange_money' | 'mtn_momo' | 'moov_money' | 'djamo' | 'card';
type CountryOption = 'CI' | 'SN' | 'ML' | 'BF' | 'INT';

export interface CountryOptionItem {
  id: CountryOption;
  name: string;
  flag: string;
  dialCode: string;
}

export const COUNTRIES_CATALOG: CountryOptionItem[] = [
  { id: 'CI', name: "Côte d'Ivoire", flag: '🇨🇮', dialCode: '+225' },
  { id: 'INT', name: 'Guinée', flag: '🇬🇳', dialCode: '+224' },
  { id: 'ML', name: 'Mali', flag: '🇲🇱', dialCode: '+223' },
  { id: 'INT', name: 'Bénin', flag: '🇧🇯', dialCode: '+229' },
  { id: 'INT', name: 'Togo', flag: '🇹🇬', dialCode: '+228' },
  { id: 'SN', name: 'Sénégal', flag: '🇸🇳', dialCode: '+221' },
  { id: 'BF', name: 'Burkina Faso', flag: '🇧🇫', dialCode: '+226' },
  { id: 'INT', name: 'Cameroun', flag: '🇨🇲', dialCode: '+237' },
  { id: 'INT', name: 'Gabon', flag: '🇬🇦', dialCode: '+241' },
  { id: 'INT', name: 'Congo', flag: '🇨🇬', dialCode: '+242' },
  { id: 'INT', name: 'RDC', flag: '🇨🇩', dialCode: '+243' },
  { id: 'INT', name: 'Niger', flag: '🇳🇪', dialCode: '+227' },
  { id: 'INT', name: 'France', flag: '🇫🇷', dialCode: '+33' },
  { id: 'INT', name: 'États-Unis / Canada', flag: '🇺🇸', dialCode: '+1' },
  { id: 'INT', name: 'Royaume-Uni', flag: '🇬🇧', dialCode: '+44' },
  { id: 'INT', name: 'Autre pays / International', flag: '🌍', dialCode: '+' },
];

export const isValidRealEmail = (emailStr: string): boolean => {
  const email = emailStr.trim().toLowerCase();
  if (!email || email.length < 5 || email.length > 254) return false;
  const regex =
    /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;
  if (!regex.test(email)) return false;
  const parts = email.split('@');
  if (parts.length !== 2) return false;
  const domainParts = parts[1].split('.');
  if (domainParts.length < 2) return false;
  const tld = domainParts[domainParts.length - 1];
  if (!tld || tld.length < 2) return false;
  if (
    ['test@test.com', 'a@a.com', 'test@example.com', 'fake@fake.com', 'mail@mail.com'].includes(
      email
    )
  ) {
    return false;
  }
  return true;
};

export const isValidPhoneNumber = (phoneStr: string): boolean => {
  const digits = phoneStr.replace(/[^0-9]/g, '');
  return /^0[157]\d{8}$/.test(digits);
};

export const COUNTRY_DIAL_CODES = COUNTRIES_CATALOG.map((c) => ({
  code: c.dialCode,
  label: `${c.flag} ${c.name} (${c.dialCode})`,
}));

const PAYMENT_OPERATORS: Array<{
  id: PaymentOption;
  labelFr: string;
  labelEn: string;
  sub: string;
  logo: string | null;
  disabled?: boolean;
}> = [
  {
    id: 'wave',
    labelFr: 'Wave',
    labelEn: 'Wave',
    sub: 'Mobile Money',
    logo: 'wave',
  },
  {
    id: 'orange_money',
    labelFr: 'Orange Money',
    labelEn: 'Orange Money',
    sub: 'Mobile Money',
    logo: null,
  },
  {
    id: 'mtn_momo',
    labelFr: 'MTN MoMo',
    labelEn: 'MTN MoMo',
    sub: 'Mobile Money',
    logo: null,
  },
  {
    id: 'moov_money',
    labelFr: 'Moov Money',
    labelEn: 'Moov Money',
    sub: 'Mobile Money',
    logo: null,
  },
  {
    id: 'djamo',
    labelFr: 'Djamo',
    labelEn: 'Djamo',
    sub: 'Mobile Money',
    logo: null,
  },
  {
    id: 'card',
    labelFr: 'Carte bancaire',
    labelEn: 'Bank card',
    sub: 'Visa · Mastercard',
    logo: null,
    disabled: true,
  },
];

const PAYMENT_METHOD_LABELS: Record<PaymentOption, string> = {
  wave: 'Wave',
  orange_money: 'Orange Money',
  mtn_momo: 'MTN MoMo',
  moov_money: 'Moov Money',
  djamo: 'Djamo',
  card: 'Carte bancaire',
};

export const CheckoutModal: React.FC = () => {
  const {
    checkoutEvent,
    setCheckoutEvent,
    checkoutFlashOffer,
    setCheckoutFlashOffer,
    currentUser,
    showToast,
    refreshCustomerOrders,
    refreshEvents,
    setCurrentPage,
    addLocalOrder,
    setIsAuthModalOpen,
    language,
    t,
  } = useApp();

  const isEn = language === 'en';
  const [step, setStep] = useState<CheckoutStep>(1);

  // Étape 1 : Sélection des billets (toutes les catégories démarrent à 0)
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [expandedDetails, setExpandedDetails] = useState<Record<string, boolean>>({});

  const toggleDetails = (catId: string) => {
    setExpandedDetails((prev) => ({ ...prev, [catId]: !prev[catId] }));
  };

  // Étape 2 : Récapitulatif & Compte à rebours de sécurité (20 min)
  const [lockSeconds, setLockSeconds] = useState<number>(20 * 60);
  const [customerName, setCustomerName] = useState<string>('');
  const [customerEmail, setCustomerEmail] = useState<string>('');
  const [customerDialCode, setCustomerDialCode] = useState<string>('+225');
  const [customerPhoneNumber, setCustomerPhoneNumber] = useState<string>('');
  const [fieldErrors, setFieldErrors] = useState<{
    name?: string;
    email?: string;
    phone?: string;
  }>({});

  // Étape 3 : Paiement
  const [, setCountry] = useState<CountryOption>('CI');
  const [paymentMethod, setPaymentMethod] = useState<PaymentOption>('wave');
  const [paymentDialCode, setPaymentDialCode] = useState<string>('+225');
  const [paymentPhoneNumber, setPaymentPhoneNumber] = useState<string>('');
  const [isPaymentCountryDropdownOpen, setIsPaymentCountryDropdownOpen] = useState<boolean>(false);

  // Tiroir des pays & indicatifs téléphoniques
  const [isCountryDrawerOpen, setIsCountryDrawerOpen] = useState<boolean>(false);
  const [countryDrawerTarget] = useState<'customer' | 'payment'>('customer');
  const [countrySearchQuery, setCountrySearchQuery] = useState<string>('');

  const filteredCountries = COUNTRIES_CATALOG.filter((c) => {
    const q = countrySearchQuery.toLowerCase().trim();
    if (!q) return true;
    return (
      c.name.toLowerCase().includes(q) ||
      c.dialCode.toLowerCase().includes(q) ||
      c.id.toLowerCase().includes(q)
    );
  });

  const handleSelectCountry = (c: CountryOptionItem) => {
    if (countryDrawerTarget === 'customer') {
      setCustomerDialCode(c.dialCode);
    } else {
      setPaymentDialCode(c.dialCode);
      setCountry(c.id);
    }
    setIsCountryDrawerOpen(false);
  };

  // Étape 4 : Paiement sécurisé & Résultat
  const [jekopayTx, setJekopayTx] = useState<{
    id: string;
    reference: string;
    status: string;
    amount: number;
    currency: string;
    channel: string;
    paymentUrl?: string;
    mode: 'live' | 'awaiting_keys';
    environment: string;
  } | null>(null);
  const [pendingOrderRef, setPendingOrderRef] = useState<string>('');
  const [gatewayProcessing, setGatewayProcessing] = useState<boolean>(false);
  const [paymentPollDelayMs, setPaymentPollDelayMs] = useState<number>(15000);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [createdOrder, setCreatedOrder] = useState<Order | null>(null);
  const [issuedTickets, setIssuedTickets] = useState<Ticket[]>([]);
  const [showEmailPreview, setShowEmailPreview] = useState<boolean>(false);

  // Coupon fidélité LUMARÉEL Rewards (validé exclusivement côté serveur)
  const [couponInput, setCouponInput] = useState<string>('');
  const [appliedCoupon, setAppliedCoupon] = useState<{
    code: string;
    title: string;
    discountAmount: number;
  } | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [validatingCoupon, setValidatingCoupon] = useState<boolean>(false);

  const activeFlashOffer =
    checkoutEvent && checkoutFlashOffer && checkoutFlashOffer.eventId === checkoutEvent.id
      ? checkoutFlashOffer
      : null;

  const flashTargetCategoryId = activeFlashOffer
    ? activeFlashOffer.ticketCategoryId || checkoutEvent?.categories?.[0]?.id || null
    : null;

  useEffect(() => {
    if (checkoutEvent && checkoutEvent.categories.length > 0) {
      const initial: Record<string, number> = {};
      checkoutEvent.categories.forEach((c) => {
        initial[c.id] = 0;
      });
      if (activeFlashOffer && flashTargetCategoryId && initial[flashTargetCategoryId] !== undefined) {
        const targetCat = checkoutEvent.categories.find((c) => c.id === flashTargetCategoryId);
        const catRemaining = targetCat ? Math.max(0, targetCat.quota - targetCat.sold) : 0;
        const flashRemaining =
          typeof activeFlashOffer.remainingStock === 'number'
            ? Math.max(0, activeFlashOffer.remainingStock)
            : catRemaining;
        if (catRemaining > 0 && flashRemaining > 0) {
          initial[flashTargetCategoryId] = 1;
        }
      }
      setQuantities(initial);
      setStep(1);
      setLockSeconds(20 * 60);
      setJekopayTx(null);
      setPendingOrderRef('');
      setIsPaymentCountryDropdownOpen(false);
      setFieldErrors({});
    }
  }, [checkoutEvent?.id, activeFlashOffer?.flashSaleId]);

  useEffect(() => {
    if (!checkoutEvent || step === 4) return;
    const interval = setInterval(() => {
      setLockSeconds((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [checkoutEvent, step]);

  const scrollBodyRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!checkoutEvent) return;
    if (scrollBodyRef.current) {
      scrollBodyRef.current.scrollTop = 0;
    }
  }, [checkoutEvent?.id, step]);

  const resetCheckoutState = () => {
    setCheckoutEvent(null);
    setCheckoutFlashOffer(null);
    setCreatedOrder(null);
    setIssuedTickets([]);
    setStep(1);
    setJekopayTx(null);
    setPendingOrderRef('');
    setCouponInput('');
    setAppliedCoupon(null);
    setCouponError(null);
  };

  const applyConfirmedOrder = (order: Order, tickets: Ticket[]) => {
    setCreatedOrder(order);
    setIssuedTickets(tickets);
    addLocalOrder(order);
    setJekopayTx(null);
    showToast(
      isEn
        ? 'Payment confirmed! Certified tickets issued.'
        : 'Paiement confirmé ! Vos billets certifiés sont émis.',
      'success'
    );
    refreshEvents();
    refreshCustomerOrders();
  };

  const verifyLiveJekoPayPayment = async (silent = false) => {
    if (!jekopayTx) return;
    if (!silent) setGatewayProcessing(true);
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch(
        `/api/payments/jekopay/verify/${encodeURIComponent(jekopayTx.reference)}`,
        { headers: authHeaders, cache: 'no-store' }
      );
      const data = await res.json().catch(() => null);
      const retryAfterError = Number(data?.retryAfterSeconds || 0);
      if (retryAfterError > 0 && Number.isFinite(retryAfterError)) {
        setPaymentPollDelayMs(Math.min(300000, Math.max(10000, retryAfterError * 1000)));
      }
      if (!res.ok || !data?.success) {
        if (!silent) {
          throw new Error(
            data?.error ||
              (isEn ? 'Unable to verify payment status.' : 'Impossible de vérifier le statut du paiement.')
          );
        }
        return;
      }

      const txStatus = String(data.transaction?.status || '').toUpperCase();
      if (txStatus === 'PENDING') {
        const retrySeconds = Number(data.transaction?.retryAfterSeconds || 60);
        if (Number.isFinite(retrySeconds) && retrySeconds > 0) {
          setPaymentPollDelayMs(Math.min(300000, Math.max(10000, retrySeconds * 1000)));
        }
      }
      if (txStatus === 'SUCCESS' && data.fulfillment?.order) {
        applyConfirmedOrder(
          data.fulfillment.order,
          data.fulfillment.tickets || data.fulfillment.order.tickets || []
        );
        return;
      }

      if (txStatus === 'SUCCESS') {
        await refreshCustomerOrders();
        await refreshEvents();
        showToast(
          isEn
            ? 'Payment confirmed! Your tickets have been sent by email and added to your space.'
            : 'Paiement confirmé ! Vos billets ont été envoyés par e-mail et ajoutés à votre espace.',
          'success'
        );
        resetCheckoutState();
        setCurrentPage('client_space');
        return;
      }

      if ((txStatus === 'FAILED' || txStatus === 'EXPIRED') && !silent) {
        showToast(
          isEn
            ? 'Payment was not completed or expired. Please try again.'
            : 'Le paiement n’a pas abouti ou a expiré. Veuillez réessayer.',
          'error'
        );
      } else if (!silent) {
        showToast(
          isEn
            ? 'Payment still awaiting confirmation from JekoPay.'
            : 'Paiement toujours en attente de confirmation JekoPay.',
          'info'
        );
      }
    } catch (err: any) {
      if (!silent) {
        showToast(err?.message || t('checkout.errUnexpected'), 'error');
      }
    } finally {
      if (!silent) setGatewayProcessing(false);
    }
  };

  useEffect(() => {
    if (!checkoutEvent || step !== 4 || !jekopayTx || createdOrder) return;
    const poll = window.setTimeout(() => {
      void verifyLiveJekoPayPayment(true);
    }, paymentPollDelayMs);
    return () => window.clearTimeout(poll);
  }, [checkoutEvent, step, jekopayTx?.reference, createdOrder, paymentPollDelayMs]);

  if (!checkoutEvent) return null;

  const categories = checkoutEvent.categories || [];

  const getEffectiveCategoryPrice = (cat: TicketCategory): { unitPrice: number; isDiscounted: boolean; originalPrice: number } => {
    if (activeFlashOffer && flashTargetCategoryId === cat.id) {
      let promo = cat.price;
      if (activeFlashOffer.discountType === 'percentage' && activeFlashOffer.discountValue) {
        promo = Math.max(0, Math.round(cat.price * (1 - Math.min(100, activeFlashOffer.discountValue) / 100)));
      } else if (activeFlashOffer.discountType === 'fixed' && activeFlashOffer.discountValue) {
        promo = Math.max(0, Math.round(cat.price - activeFlashOffer.discountValue));
      } else if (typeof activeFlashOffer.promotionalPrice === 'number') {
        promo = Math.min(cat.price, Math.max(0, Math.round(activeFlashOffer.promotionalPrice)));
      }
      return { unitPrice: promo, isDiscounted: promo < cat.price, originalPrice: cat.price };
    }
    return { unitPrice: cat.price, isDiscounted: false, originalPrice: cat.price };
  };

  const totalQuantity = Object.values(quantities).reduce((acc, q) => acc + (q || 0), 0);
  const originalTotalAmount = categories.reduce((sum, cat) => {
    const q = quantities[cat.id] || 0;
    return sum + cat.price * q;
  }, 0);
  const subtotalAfterFlash = categories.reduce((sum, cat) => {
    const q = quantities[cat.id] || 0;
    return sum + getEffectiveCategoryPrice(cat).unitPrice * q;
  }, 0);
  const flashSavingsAmount = Math.max(0, originalTotalAmount - subtotalAfterFlash);
  const couponSavingsAmount = appliedCoupon ? Math.min(subtotalAfterFlash, appliedCoupon.discountAmount) : 0;
  const finalTotalAmount = Math.max(0, subtotalAfterFlash - couponSavingsAmount);

  const handleApplyCoupon = async () => {
    const cleanCode = couponInput.trim().toUpperCase();
    if (!cleanCode || !checkoutEvent) return;
    setCouponError(null);
    setValidatingCoupon(true);
    try {
      const authHeaders = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const selectedItems = Object.entries(quantities)
        .filter(([, q]) => (q || 0) > 0)
        .map(([categoryId, quantity]) => ({ categoryId, quantity }));
      const res = await fetch('/api/member/coupons/validate', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          code: cleanCode,
          email: (customerEmail || currentUser?.email || '').trim().toLowerCase(),
          eventId: checkoutEvent.id,
          items: selectedItems,
          hasFlashSale: Boolean(activeFlashOffer),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.valid) {
        setAppliedCoupon(null);
        setCouponError(data?.error || (isEn ? 'Invalid coupon code.' : 'Code coupon invalide ou non éligible.'));
        return;
      }
      setAppliedCoupon({
        code: data.coupon.code,
        title: data.coupon.title,
        discountAmount: Number(data.discountAmount || 0),
      });
      showToast(
        isEn
          ? `Coupon ${data.coupon.code} applied (-${Number(data.discountAmount || 0).toLocaleString('fr-FR')} FCFA).`
          : `Coupon ${data.coupon.code} appliqué (-${Number(data.discountAmount || 0).toLocaleString('fr-FR')} FCFA).`,
        'success'
      );
    } catch {
      setCouponError(isEn ? 'Unable to verify coupon right now.' : 'Impossible de vérifier le coupon pour le moment.');
    } finally {
      setValidatingCoupon(false);
    }
  };

  const formatCountdown = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const handleQuantityChange = (catId: string, delta: number) => {
    setQuantities((prev) => {
      const current = prev[catId] || 0;
      const updated = Math.max(0, current + delta);
      const otherTotal = Object.entries(prev)
        .filter(([id]) => id !== catId)
        .reduce((sum, [, q]) => sum + q, 0);

      if (activeFlashOffer && flashTargetCategoryId && catId !== flashTargetCategoryId && delta > 0) {
        showToast(
          isEn
            ? 'This flash sale applies exclusively to the featured ticket tier.'
            : 'Cette vente flash s’applique uniquement à la catégorie promotionnelle.',
          'info'
        );
        return prev;
      }

      if (activeFlashOffer && flashTargetCategoryId === catId && delta > 0) {
        const flashMax = Math.min(
          activeFlashOffer.maxPerUser || 8,
          typeof activeFlashOffer.remainingStock === 'number' ? activeFlashOffer.remainingStock : 8
        );
        if (updated > flashMax) {
          showToast(
            isEn
              ? `Flash offer limited to ${flashMax} ticket${flashMax > 1 ? 's' : ''}.`
              : `Offre vente flash limitée à ${flashMax} billet${flashMax > 1 ? 's' : ''}.`,
            'info'
          );
          return prev;
        }
      }

      if (delta > 0 && otherTotal + updated > 8) {
        showToast(
          isEn ? 'Maximum 8 tickets per transaction.' : 'Maximum 8 billets par commande.',
          'error'
        );
        return prev;
      }

      const cat = categories.find((c) => c.id === catId);
      if (cat && delta > 0) {
        const remaining = Math.max(0, cat.quota - cat.sold);
        if (updated > remaining) {
          showToast(
            isEn
              ? 'Stock limit reached for this tier.'
              : 'Stock maximum atteint pour cette catégorie.',
            'error'
          );
          return prev;
        }
      }

      return { ...prev, [catId]: updated };
    });
  };

  const handleProceedToSummary = () => {
    if (totalQuantity === 0) {
      showToast(
        isEn ? 'Please select at least 1 ticket.' : 'Veuillez sélectionner au moins 1 billet.',
        'error'
      );
      return;
    }
    setStep(2);
  };

  const handleProceedToPayment = () => {
    const nextErrors: { name?: string; email?: string } = {};
    if (!customerName.trim()) {
      nextErrors.name = t('checkout.errName');
    }
    const cleanEmail = customerEmail.trim();
    if (!cleanEmail) {
      nextErrors.email = t('checkout.errEmailReq');
    } else if (!isValidRealEmail(cleanEmail)) {
      nextErrors.email = t('checkout.errEmailInvalid');
    }
    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors((prev) => ({ ...prev, ...nextErrors }));
      return;
    }
    setFieldErrors({});
    setStep(3);
  };

  const handleTriggerPayment = async () => {
    if (!currentUser) {
      setIsAuthModalOpen(true);
      showToast(
        isEn
          ? 'Sign in or create an account to complete your ticket booking.'
          : 'Connectez-vous ou créez un compte pour finaliser votre réservation.',
        'info'
      );
      return;
    }
    const pPhone = paymentPhoneNumber.trim();
    if (paymentDialCode !== '+225') {
      setFieldErrors((prev) => ({
        ...prev,
        phone: isEn
          ? 'Direct payment is currently available for Côte d’Ivoire numbers only.'
          : 'Le paiement direct est actuellement disponible uniquement avec un numéro ivoirien.',
      }));
      return;
    }
    if (!pPhone) {
      setFieldErrors((prev) => ({ ...prev, phone: t('checkout.errPhoneReq') }));
      return;
    }
    if (!isValidPhoneNumber(pPhone)) {
      setFieldErrors((prev) => ({
        ...prev,
        phone: isEn
          ? 'Enter a valid Ivorian number starting with 01, 05 or 07.'
          : 'Saisissez un numéro ivoirien valide commençant par 01, 05 ou 07.',
      }));
      return;
    }
    setFieldErrors((prev) => ({ ...prev, phone: undefined }));

    const selectedItems = categories
      .filter((c) => (quantities[c.id] || 0) > 0)
      .map((c) => ({ categoryId: c.id, quantity: quantities[c.id] }));

    if (selectedItems.length === 0) {
      showToast(
        isEn ? 'Please select at least 1 ticket.' : 'Veuillez sélectionner au moins 1 billet.',
        'error'
      );
      return;
    }

    const customerFullPhone = paymentPhoneNumber
      ? `${paymentDialCode} ${paymentPhoneNumber}`.trim()
      : customerPhoneNumber
      ? `${customerDialCode} ${customerPhoneNumber}`.trim()
      : '';

    setIsSubmitting(true);
    const buildPendingClientOrder = (): Order => {
      const nowIso = new Date().toISOString();
      const orderId = `ord_${Date.now().toString(36)}`;
      const reference = `LMR-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
      const issued: Ticket[] = [];
      let ticketIndex = 1;
      selectedItems.forEach((si) => {
        const cat = categories.find((c) => c.id === si.categoryId);
        if (!cat) return;
        for (let i = 0; i < si.quantity; i += 1) {
          const serial = `${reference}-${String(ticketIndex).padStart(2, '0')}`;
          const ticketId = `tkt_${Date.now().toString(36)}_${ticketIndex}`;
          issued.push({
            id: ticketId,
            orderId,
            orderRef: reference,
            eventId: checkoutEvent.id,
            eventTitle: checkoutEvent.title,
            eventDate: checkoutEvent.date,
            eventTime: checkoutEvent.time || '20:00',
            eventVenue: checkoutEvent.venue,
            categoryId: cat.id,
            categoryName: cat.name,
            serialNumber: serial,
            token: `LMR:${ticketId}:${serial}`,
            holderName: customerName.trim(),
            holderEmail: customerEmail.trim(),
            status: 'valid',
            issuedAt: nowIso,
          });
          ticketIndex += 1;
        }
      });

      const primaryCat = categories.find((c) => c.id === selectedItems[0].categoryId) || categories[0];
      return {
        id: orderId,
        reference,
        customerId: currentUser.id,
        customerName: customerName.trim(),
        customerEmail: customerEmail.trim(),
        customerPhone: customerFullPhone,
        eventId: checkoutEvent.id,
        eventTitle: checkoutEvent.title,
        eventDate: checkoutEvent.date,
        eventVenue: checkoutEvent.venue,
        categoryId: primaryCat?.id || selectedItems[0].categoryId,
        categoryName:
          selectedItems.length > 1
            ? `${primaryCat?.name || 'Billet'} (+${selectedItems.length - 1})`
            : primaryCat?.name || 'Billet',
        quantity: totalQuantity,
        unitPrice: primaryCat?.price || Math.round(finalTotalAmount / Math.max(1, totalQuantity)),
        totalAmount: finalTotalAmount,
        currency: 'FCFA',
        paymentProvider: paymentMethod,
        paymentStatus: 'pending',
        paymentRef: `JEKO-${reference}`,
        createdAt: nowIso,
        tickets: issued,
        flashSaleId: activeFlashOffer?.flashSaleId || undefined,
      };
    };

    try {
      const authHeaders = await getAuthHeaders({ 'Content-Type': 'application/json' });

      // 1. Créer la commande en attente côté serveur (Express /api/orders/checkout ou Vercel /api/orders)
      let pendingOrderId = '';
      let pendingRef = '';
      let pendingAmount = finalTotalAmount;

      const checkoutRes = await fetch('/api/orders/checkout', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          customerId: currentUser.id,
          customerName: customerName.trim(),
          customerEmail: customerEmail.trim().toLowerCase(),
          customerPhone: customerFullPhone,
          eventId: checkoutEvent.id,
          categoryId: selectedItems[0].categoryId,
          quantity: totalQuantity,
          items: selectedItems,
          paymentProvider: paymentMethod,
          flashSaleId: activeFlashOffer?.flashSaleId || undefined,
          couponCode: appliedCoupon?.code || undefined,
          eventSnapshot: {
            id: checkoutEvent.id,
            title: checkoutEvent.title,
            date: checkoutEvent.date,
            time: checkoutEvent.time,
            venue: checkoutEvent.venue,
            categories: checkoutEvent.categories,
          },
        }),
      });

      if (checkoutRes.ok) {
        const checkoutData = await checkoutRes.json();
        if (!checkoutData?.success || !checkoutData?.order) {
          throw new Error(
            checkoutData?.error ||
              (isEn ? 'Unable to create booking.' : 'Impossible de créer la réservation.')
          );
        }
        pendingOrderId = checkoutData.order.id;
        pendingRef = checkoutData.order.reference;
        pendingAmount = Number(checkoutData.order.totalAmount || finalTotalAmount);
      } else if (checkoutRes.status === 404) {
        // Environnement Vercel Serverless : persister la commande en attente sur /api/orders
        const clientPending = buildPendingClientOrder();
        const vercelOrderRes = await fetch('/api/orders', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify(clientPending),
        });
        const vercelOrderData = await vercelOrderRes.json().catch(() => null);
        if (!vercelOrderRes.ok || !vercelOrderData?.success) {
          throw new Error(
            vercelOrderData?.error ||
              (isEn ? 'Unable to save booking.' : 'Impossible d’enregistrer la réservation.')
          );
        }
        pendingOrderId = String(vercelOrderData.orderId || '');
        pendingRef = String(vercelOrderData.reference || '');
        pendingAmount = Number(vercelOrderData.totalAmount);
        if (!pendingOrderId || !pendingRef || !Number.isFinite(pendingAmount) || pendingAmount <= 0) {
          throw new Error(isEn ? 'The server returned an invalid booking confirmation.' : 'Le serveur a renvoyé une confirmation de commande invalide.');
        }
      } else {
        const errData = await checkoutRes.json().catch(() => null);
        throw new Error(
          errData?.error ||
            (isEn ? 'Unable to initialize order.' : 'Impossible d’initialiser la commande.')
        );
      }

      // 2. Initialiser le paiement sécurisé
      const initRes = await fetch('/api/payments/jekopay/initiate', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          kind: 'ticket_order',
          orderId: pendingOrderId,
          amount: pendingAmount,
          channel: paymentMethod,
          customerName: customerName.trim(),
          customerEmail: customerEmail.trim().toLowerCase(),
          customerPhone: customerFullPhone,
          userId: currentUser.id,
        }),
      });

      const initData = await initRes.json().catch(() => null);
      if (!initRes.ok || !initData?.success || !initData?.transaction) {
        throw new Error(
          initData?.error ||
            (isEn ? 'Unable to connect to the payment service.' : 'Impossible de joindre le service de paiement.')
        );
      }

      const tx = initData.transaction;
      setPendingOrderRef(pendingRef || tx.reference);
      setPaymentPollDelayMs(15000);
      setJekopayTx(tx);
      setStep(4);

      if (tx.mode === 'live' && typeof tx.paymentUrl === 'string' && /^https:\/\//i.test(tx.paymentUrl)) {
        window.location.href = tx.paymentUrl;
      }
    } catch (err: any) {
      showToast(err?.message || t('checkout.errUnexpected'), 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Handlers de paiement et réinitialisation déplacés avant le rendu conditionnel (Rules of Hooks)

  const handleClose = () => {
    resetCheckoutState();
  };

  const handleReturnHome = () => {
    resetCheckoutState();
    setCurrentPage('home');
  };

  const handleStepBack = () => {
    if (step === 1) {
      handleClose();
    } else if (step === 2) {
      setStep(1);
    } else if (step === 3) {
      setStep(2);
    } else if (step === 4) {
      handleReturnHome();
    }
  };

  const handleGoToCustomerTickets = () => {
    resetCheckoutState();
    setCurrentPage('client_space');
  };

  const selectedOperator =
    PAYMENT_OPERATORS.find((op) => op.id === paymentMethod) || PAYMENT_OPERATORS[0];
  const selectedCountryItem =
    COUNTRIES_CATALOG.find((c) => c.dialCode === paymentDialCode) || COUNTRIES_CATALOG[0];

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-[90] h-[100dvh] w-full bg-black text-white flex flex-col overflow-hidden font-agrandir-regular"
    >
      {/* ========================================================================= */}
      {/* EN-TÊTE PLEINE PAGE AVEC BOUTON RETOUR & RAIL D'ÉTAPES                    */}
      {/* ========================================================================= */}
      <header
        className="shrink-0 z-30 border-b border-white/[0.1] bg-black/95 backdrop-blur-xl"
        style={{ paddingTop: 'max(0.75rem, env(safe-area-inset-top, 0px))' }}
      >
        <div className="w-full max-w-2xl mx-auto px-4 sm:px-6 pb-3.5">
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleStepBack}
              aria-label={t('checkout.back')}
              className="inline-flex items-center gap-2 min-h-[38px] px-3 -ml-1 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.12] text-xs font-agrandir-semibold text-white transition-colors cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" strokeWidth={1.7} />
              <span>{step === 4 ? (isEn ? 'Back to home' : "Retour à l'accueil") : isEn ? 'Back' : 'Retour'}</span>
            </button>

            <div className="flex flex-col items-center justify-center text-center min-w-0">
              {step === 2 || step === 3 ? (
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#121212] border border-white/[0.12]">
                  <Clock className="w-3.5 h-3.5 text-[#FFFFFF]" strokeWidth={1.7} />
                  <span className="font-mono text-xs font-bold text-white tabular-nums">
                    {formatCountdown(lockSeconds)}
                  </span>
                </div>
              ) : (
                <img
                  src="/assets/logo-lumareel.png"
                  alt="LUMAREEL"
                  className="h-5 w-auto object-contain"
                />
              )}
            </div>

            <div className="min-w-[74px] shrink-0" aria-hidden="true" />
          </div>
        </div>
      </header>

      {/* ========================================================================= */}
      {/* CORPS DÉFILANT DE LA PAGE DE RÉSERVATION                                  */}
      {/* ========================================================================= */}
      <div
        ref={scrollBodyRef}
        className="flex-1 min-h-0 w-full overflow-y-auto overscroll-contain touch-pan-y"
        style={{ WebkitOverflowScrolling: 'touch' }}
      >
        <div className="w-full max-w-2xl mx-auto px-4 sm:px-6 pt-5 pb-12">
          {/* ===================================================================== */}
          {/* ÉTAPE 1 : SÉLECTION DES BILLETS                                       */}
          {/* ===================================================================== */}
          {step === 1 && (
            <div className="space-y-5">
              {/* Mini-carte concert */}
              <div className="flex items-center gap-3.5 p-3.5 rounded-[10px] bg-[#0E0E0E] border border-white/[0.12]">
                <img
                  src={
                    checkoutEvent.artistPortrait ||
                    checkoutEvent.officialPoster ||
                    checkoutEvent.bannerImage
                  }
                  alt={checkoutEvent.artist}
                  className="w-16 h-20 object-cover rounded-[8px] shrink-0 border border-white/[0.1]"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] font-agrandir-semibold tracking-[0.2em] text-[#FFFFFF] uppercase truncate">
                    {checkoutEvent.artist}
                  </p>
                  <h2 className="font-agrandir-extrabold text-base sm:text-lg text-white truncate uppercase mt-0.5 leading-tight">
                    {checkoutEvent.title}
                  </h2>
                  <p className="text-xs text-[#9A9A9A] mt-1 truncate">
                    {formatDateLong(checkoutEvent.date, language)} · {checkoutEvent.time} ·{' '}
                    {checkoutEvent.venue}
                  </p>
                </div>
              </div>

              {/* Bandeau Vente Flash active */}
              {activeFlashOffer && (
                <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-[10px] border border-white/25 bg-white/[0.06]">
                  <div className="min-w-0">
                    <p className="text-[10px] uppercase tracking-[0.18em] text-white/60 font-agrandir-semibold">
                      {isEn ? 'Flash Sale Applied' : 'Vente Flash appliquée'}
                    </p>
                    <p className="text-xs text-white font-agrandir-semibold truncate mt-0.5">
                      {activeFlashOffer.ticketCategoryName || activeFlashOffer.title}
                    </p>
                  </div>
                  {activeFlashOffer.discountType === 'percentage' && activeFlashOffer.discountValue ? (
                    <span className="px-2.5 py-1 rounded-full bg-white text-black text-[11px] font-agrandir-extrabold tabular-nums shrink-0">
                      -{activeFlashOffer.discountValue} %
                    </span>
                  ) : flashSavingsAmount > 0 ? (
                    <span className="px-2.5 py-1 rounded-full bg-white text-black text-[11px] font-agrandir-extrabold tabular-nums shrink-0">
                      -{flashSavingsAmount.toLocaleString('fr-FR')} F
                    </span>
                  ) : null}
                </div>
              )}

              {/* Catégories tarifaires */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-agrandir-semibold tracking-[0.2em] text-[#9A9A9A] uppercase">
                    {t('checkout.step1Title')}
                  </span>
                  <span className="text-[10px] font-mono text-[#777]">
                    {activeFlashOffer?.maxPerUser
                      ? `MAX ${activeFlashOffer.maxPerUser} / COMPTE`
                      : 'MAX 8 / CMD'}
                  </span>
                </div>

                {categories.map((cat: TicketCategory) => {
                  const remaining = Math.max(0, cat.quota - cat.sold);
                  const isSoldOut = remaining <= 0;
                  const currentQty = quantities[cat.id] || 0;
                  const isExpanded = !!expandedDetails[cat.id];
                  const hasDetails = Boolean(
                    (cat.description && cat.description.trim() !== '') ||
                      (cat.perks && cat.perks.length > 0)
                  );
                  const fillPercent = cat.quota > 0 ? Math.round((cat.sold / cat.quota) * 100) : 0;
                  const isExclusiveCapacity = cat.quota <= 50;

                  const renderStatBadge = () => {
                    if (isSoldOut) {
                      return (
                        <span className="px-2.5 py-0.5 rounded-full bg-white/[0.04] text-[#777] border border-white/[0.08] text-[10px] font-agrandir-semibold uppercase tracking-wider">
                          {t('checkout.soldOut')}
                        </span>
                      );
                    }
                    if (remaining <= 10 || (cat.quota > 0 && remaining / cat.quota <= 0.1)) {
                      return (
                        <span className="px-2.5 py-0.5 rounded-full bg-rose-950/50 border border-rose-500/35 text-rose-300 text-[10px] font-agrandir-semibold uppercase tracking-wider inline-flex items-center gap-1.5">
                          <span className="w-1.5 h-1.5 rounded-full bg-rose-400" />
                          <span>
                            {remaining} {t('checkout.left')}
                            {language === 'fr' && remaining > 1 ? 's' : ''}
                          </span>
                        </span>
                      );
                    }
                    if (fillPercent >= 60) {
                      return (
                        <span className="px-2.5 py-0.5 rounded-full bg-[#FFFFFF]/10 border border-[#FFFFFF]/35 text-[#FFFFFF] text-[10px] font-agrandir-semibold uppercase tracking-wider">
                          {fillPercent}% {t('checkout.booked')}
                        </span>
                      );
                    }
                    if (isExclusiveCapacity) {
                      return (
                        <span className="px-2.5 py-0.5 rounded-full bg-white/[0.08] border border-white/20 text-white text-[10px] font-agrandir-semibold uppercase tracking-wider">
                          {t('checkout.limitedSeats')}
                        </span>
                      );
                    }
                    return (
                      <span className="px-2.5 py-0.5 rounded-full bg-white/[0.04] border border-white/[0.1] text-[#9A9A9A] text-[10px] font-agrandir-semibold uppercase tracking-wider inline-flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#7FE0A6]" />
                        <span>{t('checkout.available')}</span>
                      </span>
                    );
                  };

                  return (
                    <div
                      key={cat.id}
                      className={`p-4 rounded-[10px] border transition-colors ${
                        currentQty > 0
                          ? 'bg-[#111111] border-[#FFFFFF]/70'
                          : isSoldOut
                          ? 'bg-[#0B0B0B] border-white/[0.06] opacity-50'
                          : 'bg-[#0E0E0E] border-white/[0.12] hover:border-white/25'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3 mb-3">
                        <h3 className="font-agrandir-extrabold text-sm sm:text-base text-white uppercase tracking-tight truncate">
                          {cat.name}
                        </h3>
                        <div className="shrink-0">{renderStatBadge()}</div>
                      </div>

                      <div className="flex items-center justify-between gap-4">
                        <div className="flex items-baseline gap-2.5 flex-wrap">
                          {getEffectiveCategoryPrice(cat).isDiscounted && (
                            <span className="font-mono text-xs text-[#777] line-through tabular-nums">
                              {cat.price.toLocaleString('fr-FR')} F
                            </span>
                          )}
                          <div className="font-mono font-bold text-base sm:text-lg text-white tabular-nums">
                            {getEffectiveCategoryPrice(cat).unitPrice.toLocaleString('fr-FR')}{' '}
                            <span className="text-xs text-[#9A9A9A] font-normal">F CFA</span>
                          </div>
                        </div>

                        {/* Stepper */}
                        <div className="flex items-center bg-black border border-white/[0.14] rounded-full p-1 gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleQuantityChange(cat.id, -1)}
                            disabled={currentQty === 0 || isSoldOut}
                            className="w-8 h-8 rounded-full bg-white/[0.08] hover:bg-white/[0.16] text-white disabled:opacity-25 disabled:cursor-not-allowed flex items-center justify-center font-bold text-sm transition-colors cursor-pointer"
                            aria-label={`Diminuer ${cat.name}`}
                          >
                            −
                          </button>
                          <span className="w-6 text-center font-mono font-bold text-sm text-white tabular-nums select-none">
                            {currentQty}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleQuantityChange(cat.id, 1)}
                            disabled={isSoldOut || currentQty >= remaining}
                            className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-sm transition-colors cursor-pointer disabled:opacity-25 disabled:cursor-not-allowed ${
                              currentQty > 0
                                ? 'bg-[#FFFFFF] hover:bg-[#F2F2F2] text-black'
                                : 'bg-white hover:bg-neutral-200 text-black'
                            }`}
                            aria-label={`Augmenter ${cat.name}`}
                          >
                            +
                          </button>
                        </div>
                      </div>

                      {hasDetails && (
                        <div className="mt-3 pt-2.5 border-t border-white/[0.08]">
                          <button
                            type="button"
                            onClick={() => toggleDetails(cat.id)}
                            className="w-full flex items-center justify-between text-left text-xs text-[#C8C8C8] hover:text-white transition-colors cursor-pointer"
                          >
                            <span className="inline-flex items-center gap-1.5 font-agrandir-semibold">
                              <span>{t('checkout.detailsPerks')}</span>
                              {isExpanded ? (
                                <ChevronUp className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                            </span>
                            {cat.perks && cat.perks.length > 0 && (
                              <span className="text-[10px] text-[#9A9A9A]">
                                {cat.perks.length}{' '}
                                {cat.perks.length > 1
                                  ? t('checkout.perksIncluded')
                                  : t('checkout.perkIncluded')}
                              </span>
                            )}
                          </button>

                          {isExpanded && (
                            <div className="mt-2.5 p-3 rounded-[8px] bg-black/70 border border-white/[0.08] text-xs text-[#C8C8C8] space-y-2">
                              {cat.description && (
                                <p className="text-[#9A9A9A] leading-relaxed">{cat.description}</p>
                              )}
                              {cat.perks && cat.perks.length > 0 && (
                                <div className="flex flex-wrap gap-1.5">
                                  {cat.perks.map((perk, pIdx) => (
                                    <span
                                      key={pIdx}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/[0.05] border border-white/[0.1] text-[11px] text-white"
                                    >
                                      <Check className="w-3 h-3 text-[#FFFFFF]" />
                                      <span>{perk}</span>
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* ===================================================================== */}
          {/* ÉTAPE 2 : RÉCAPITULATIF & TITULAIRE NOMINATIF                         */}
          {/* ===================================================================== */}
          {step === 2 && (
            <div className="space-y-5">
              {/* Récapitulatif style reçu billetterie */}
              <div className="p-4 sm:p-5 rounded-[10px] bg-[#0E0E0E] border border-white/[0.12] space-y-3.5">
                <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/[0.08]">
                  <span className="text-[10px] font-agrandir-semibold uppercase tracking-[0.2em] text-[#9A9A9A]">
                    {t('checkout.orderDetails')}
                  </span>
                  <span className="text-[11px] text-[#C8C8C8] truncate">
                    {checkoutEvent.artist}
                  </span>
                </div>

                <div className="space-y-2 text-xs">
                  {categories
                    .filter((c) => (quantities[c.id] || 0) > 0)
                    .map((cat) => {
                      const q = quantities[cat.id];
                      const pricing = getEffectiveCategoryPrice(cat);
                      const sub = pricing.unitPrice * q;
                      return (
                        <div key={cat.id} className="flex justify-between items-center gap-3">
                          <span className="text-white font-agrandir-semibold">
                            {cat.name}{' '}
                            <span className="text-[#9A9A9A] font-normal">× {q}</span>
                          </span>
                          <div className="flex items-baseline gap-2">
                            {pricing.isDiscounted && (
                              <span className="font-mono text-[11px] text-[#777] line-through tabular-nums">
                                {(cat.price * q).toLocaleString('fr-FR')} F
                              </span>
                            )}
                            <span className="font-mono text-white tabular-nums">
                              {sub.toLocaleString('fr-FR')} F CFA
                            </span>
                          </div>
                        </div>
                      );
                    })}
                </div>

                {flashSavingsAmount > 0 && (
                  <div className="flex justify-between items-center text-[11px] text-white/70 pt-1">
                    <span>{isEn ? 'Flash Sale discount' : 'Réduction Vente Flash'}</span>
                    <span className="font-mono tabular-nums">
                      -{flashSavingsAmount.toLocaleString('fr-FR')} F CFA
                    </span>
                  </div>
                )}

                {appliedCoupon && couponSavingsAmount > 0 && (
                  <div className="flex justify-between items-center text-[11px] text-white/80 pt-1">
                    <span>
                      {isEn ? 'Loyalty coupon' : 'Coupon fidélité'} ({appliedCoupon.code})
                    </span>
                    <span className="font-mono tabular-nums">
                      -{couponSavingsAmount.toLocaleString('fr-FR')} F CFA
                    </span>
                  </div>
                )}

                {/* Code coupon fidélité LUMARÉEL Rewards */}
                <div className="pt-2.5 border-t border-white/[0.08] space-y-1.5">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={couponInput}
                      onChange={(e) => {
                        setCouponInput(e.target.value.toUpperCase());
                        if (couponError) setCouponError(null);
                      }}
                      disabled={Boolean(appliedCoupon) || validatingCoupon}
                      placeholder={isEn ? 'Loyalty coupon code (e.g. LMR-...)' : 'Code coupon fidélité (ex : LMR-...)'}
                      className="flex-1 min-w-0 rounded-[7px] border border-white/[0.14] bg-black px-3 py-2 font-mono text-xs text-white placeholder-[#555] focus:border-white/40 focus:outline-none disabled:opacity-60"
                    />
                    {appliedCoupon ? (
                      <button
                        type="button"
                        onClick={() => {
                          setAppliedCoupon(null);
                          setCouponInput('');
                          setCouponError(null);
                        }}
                        className="px-3 py-2 rounded-[7px] border border-white/20 text-[11px] text-white/80 hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {isEn ? 'Remove' : 'Retirer'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleApplyCoupon()}
                        disabled={!couponInput.trim() || validatingCoupon}
                        className="px-3.5 py-2 rounded-[7px] bg-white text-black text-[11px] font-agrandir-bold uppercase tracking-wider hover:bg-neutral-200 disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {validatingCoupon ? '…' : isEn ? 'Apply' : 'Appliquer'}
                      </button>
                    )}
                  </div>
                  {couponError && (
                    <p className="text-[11px] text-red-400">{couponError}</p>
                  )}
                </div>

                <div className="pt-3 border-t border-dashed border-white/[0.16] flex justify-between items-baseline">
                  <span className="text-xs font-agrandir-extrabold uppercase tracking-wider text-white">
                    {t('checkout.total')}
                  </span>
                  <span className="font-mono font-bold text-lg text-[#FFFFFF] tabular-nums">
                    {finalTotalAmount.toLocaleString('fr-FR')} F CFA
                  </span>
                </div>
              </div>

              {/* Coordonnées nominatives */}
              <div className="p-4 sm:p-5 rounded-[10px] bg-[#0E0E0E] border border-white/[0.12] space-y-4">
                <div>
                  <h3 className="font-agrandir-extrabold text-sm text-white uppercase">
                    {t('checkout.customerDetails')}
                  </h3>
                  <p className="text-[11px] text-[#9A9A9A] mt-0.5">
                    {isEn
                      ? 'Your nominative QR tickets will be delivered to this email.'
                      : 'Vos billets nominatifs avec QR code seront envoyés à cette adresse.'}
                  </p>
                </div>

                <div className="relative z-20 space-y-3.5">
                  <div className="space-y-1.5">
                    <label className="block text-[10px] font-mono uppercase tracking-wider text-[#C8C8C8]">
                      {t('checkout.fullName')} *
                    </label>
                    <div
                      className={`bg-black border rounded-[8px] transition-colors ${
                        fieldErrors.name
                          ? 'border-red-500 ring-1 ring-red-500/25'
                          : 'border-white/[0.16] focus-within:border-[#FFFFFF]'
                      }`}
                    >
                      <input
                        type="text"
                        autoComplete="off"
                        value={customerName}
                        onChange={(e) => {
                          setCustomerName(e.target.value);
                          if (fieldErrors.name) setFieldErrors((prev) => ({ ...prev, name: undefined }));
                        }}
                        placeholder={isEn ? 'Full name' : 'Nom et prénom'}
                        aria-invalid={Boolean(fieldErrors.name)}
                        required
                        className="w-full min-h-[46px] bg-transparent rounded-[8px] px-3.5 text-sm text-white placeholder-[#555] focus:outline-none"
                      />
                      {fieldErrors.name && (
                        <p role="alert" className="relative z-30 block bg-black px-3.5 pb-2 -mt-1 text-[11px] text-red-400">
                          {fieldErrors.name}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-[10px] font-mono uppercase tracking-wider text-[#C8C8C8]">
                      {t('checkout.email')} *
                    </label>
                    <div
                      className={`bg-black border rounded-[8px] transition-colors ${
                        fieldErrors.email
                          ? 'border-red-500 ring-1 ring-red-500/25'
                          : 'border-white/[0.16] focus-within:border-[#FFFFFF]'
                      }`}
                    >
                      <input
                        type="email"
                        autoComplete="off"
                        value={customerEmail}
                        onChange={(e) => {
                          setCustomerEmail(e.target.value);
                          if (fieldErrors.email) setFieldErrors((prev) => ({ ...prev, email: undefined }));
                        }}
                        placeholder="nom@exemple.com"
                        aria-invalid={Boolean(fieldErrors.email)}
                        required
                        className="w-full min-h-[46px] bg-transparent rounded-[8px] px-3.5 text-sm text-white placeholder-[#555] focus:outline-none"
                      />
                      {fieldErrors.email && (
                        <p role="alert" className="relative z-30 block bg-black px-3.5 pb-2 -mt-1 text-[11px] text-red-400">
                          {fieldErrors.email}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ===================================================================== */}
          {/* ÉTAPE 3 : RÈGLEMENT                                           */}
          {/* ===================================================================== */}
          {step === 3 && (
            <div className="space-y-5">
              {/* Bandeau montant net */}
              <div className="p-4 rounded-[10px] bg-[#0E0E0E] border border-white/[0.12] flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[10px] font-mono uppercase tracking-widest text-[#9A9A9A]">
                    {checkoutEvent.artist} · {totalQuantity}{' '}
                    {totalQuantity > 1 ? t('checkout.ticketPlural') : t('checkout.ticketSingle')}
                  </p>
                  <p className="text-xs text-[#C8C8C8] truncate mt-0.5">{customerName}</p>
                </div>
                <div className="text-right shrink-0">
                  <span className="font-mono font-bold text-lg text-[#FFFFFF] tabular-nums">
                    {finalTotalAmount.toLocaleString('fr-FR')} F CFA
                  </span>
                </div>
              </div>

              {/* Grille des opérateurs */}
              <div className="space-y-2">
                <label className="block text-[10px] font-mono uppercase tracking-wider text-[#C8C8C8]">
                  {t('checkout.paymentMethod')} *
                </label>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {PAYMENT_OPERATORS.map((op) => {
                    const isSelected = paymentMethod === op.id;
                    return (
                      <button
                        key={op.id}
                        type="button"
                        disabled={Boolean(op.disabled)}
                        onClick={() => {
                          if (!op.disabled) setPaymentMethod(op.id);
                        }}
                        className={`relative p-3 rounded-[10px] border text-left transition-colors ${
                          op.disabled
                            ? 'bg-[#0E0E0E] border-white/[0.08] text-[#777] cursor-not-allowed opacity-70'
                            : isSelected
                            ? 'bg-[#111111] border-[#FFFFFF] text-white cursor-pointer'
                            : 'bg-[#0E0E0E] border-white/[0.12] text-[#9A9A9A] hover:border-white/25 hover:text-white cursor-pointer'
                        }`}
                      >
                        {isSelected && (
                          <span className="absolute top-2.5 right-2.5 w-4 h-4 rounded-full bg-[#FFFFFF] text-black flex items-center justify-center">
                            <Check className="w-2.5 h-2.5" strokeWidth={2.5} />
                          </span>
                        )}
                        <div className="h-10 flex items-center justify-center">
                          {op.id === 'wave' && (
                            <img src="https://developer.jeko.africa/logos/wave.png" alt="Wave" className="max-h-8 max-w-[104px] object-contain" />
                          )}
                          {op.id === 'orange_money' && (
                            <img src="https://developer.jeko.africa/logos/orange-money.png" alt="Orange Money" className="max-h-8 max-w-[112px] object-contain" />
                          )}
                          {op.id === 'mtn_momo' && (
                            <img src="https://developer.jeko.africa/logos/mtn.png" alt="MTN Mobile Money" className="max-h-8 max-w-[92px] object-contain" />
                          )}
                          {op.id === 'moov_money' && (
                            <img src="https://developer.jeko.africa/logos/moov-money.png" alt="Moov Money" className="max-h-8 max-w-[92px] object-contain" />
                          )}
                          {op.id === 'djamo' && (
                            <img src="https://developer.jeko.africa/logos/djamo.png" alt="Djamo" className="max-h-8 max-w-[100px] object-contain" />
                          )}
                          {op.id === 'card' && (
                            <div className="flex items-center justify-center gap-2">
                              <img src="https://developer.jeko.africa/logos/visa.svg" alt="Visa" className="h-7 w-auto max-w-[58px] object-contain" />
                              <img src="https://developer.jeko.africa/logos/mastercard.png" alt="Mastercard" className="h-7 w-auto max-w-[48px] object-contain" />
                            </div>
                          )}
                        </div>
                        {op.disabled && (
                          <div className="mt-1 text-[9px] font-mono uppercase tracking-wide text-[#777]">
                            {isEn ? 'Awaiting provider activation' : 'Activation à confirmer par Jèko'}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Pays + Numéro Mobile Money OU Notice Carte */}
              {paymentMethod !== 'card' ? (
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <label className="block text-[10px] font-mono uppercase tracking-wider text-[#C8C8C8]">
                      {t('checkout.country')} & {t('checkout.phone')} ({selectedOperator.labelFr}) *
                    </label>

                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setIsPaymentCountryDropdownOpen((prev) => !prev)}
                        className="min-h-[48px] px-3.5 rounded-[8px] bg-[#0E0E0E] hover:bg-[#151515] border border-white/[0.16] text-xs sm:text-sm text-white font-mono font-bold flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
                      >
                        <span className="text-base leading-none">{selectedCountryItem.flag}</span>
                        <span>{paymentDialCode}</span>
                        <ChevronDown
                          className={`w-3.5 h-3.5 text-[#9A9A9A] transition-transform ${
                            isPaymentCountryDropdownOpen ? 'rotate-180' : ''
                          }`}
                        />
                      </button>
                      <input
                        type="tel"
                        value={paymentPhoneNumber}
                        autoComplete="off"
                        onChange={(e) => {
                          setPaymentPhoneNumber(e.target.value);
                          if (fieldErrors.phone) setFieldErrors((prev) => ({ ...prev, phone: undefined }));
                        }}
                        placeholder="07 00 00 00 00"
                        aria-invalid={Boolean(fieldErrors.phone)}
                        className={`flex-1 min-h-[48px] bg-black border rounded-[8px] px-3.5 text-sm text-white font-mono placeholder-[#555] focus:outline-none transition-colors ${
                          fieldErrors.phone
                            ? 'border-red-500 ring-1 ring-red-500/25'
                            : 'border-white/[0.16] focus:border-[#FFFFFF]'
                        }`}
                      />
                    </div>
                    {fieldErrors.phone && (
                      <p role="alert" className="text-[11px] text-red-400 pt-0.5">
                        {fieldErrors.phone}
                      </p>
                    )}
                  </div>

                  {isPaymentCountryDropdownOpen && (
                    <div className="p-3 rounded-[10px] bg-[#0E0E0E] border border-white/[0.14] space-y-2">
                      <div className="relative">
                        <Search className="w-4 h-4 text-[#777] absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={countrySearchQuery}
                          onChange={(e) => setCountrySearchQuery(e.target.value)}
                          placeholder={t('checkout.searchCountry')}
                          className="w-full bg-black border border-white/[0.14] rounded-[8px] pl-9 pr-3 py-2 text-xs text-white placeholder-[#666] focus:outline-none focus:border-[#FFFFFF]"
                        />
                      </div>
                      <div className="max-h-44 overflow-y-auto divide-y divide-white/[0.06]">
                        {filteredCountries.filter((c) => c.id === 'CI').map((c) => {
                          const isCurrent = c.dialCode === paymentDialCode;
                          return (
                            <button
                              key={`${c.name}-${c.dialCode}`}
                              type="button"
                              onClick={() => {
                                setPaymentDialCode(c.dialCode);
                                setCountry(c.id);
                                setIsPaymentCountryDropdownOpen(false);
                              }}
                              className={`w-full py-2 px-2.5 rounded-[6px] flex items-center justify-between text-left transition-colors cursor-pointer ${
                                isCurrent
                                  ? 'bg-white/10 text-white font-agrandir-bold'
                                  : 'hover:bg-white/[0.05] text-[#C8C8C8]'
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span className="text-base">{c.flag}</span>
                                <span className="text-xs truncate">{c.name}</span>
                              </div>
                              <span className="font-mono text-[11px] text-[#9A9A9A] shrink-0">
                                {c.dialCode}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-4 rounded-[10px] bg-[#0E0E0E] border border-white/[0.12] flex items-start gap-3">
                  <Lock className="w-4 h-4 text-[#FFFFFF] shrink-0 mt-0.5" strokeWidth={1.7} />
                  <div className="space-y-1 text-xs">
                    <p className="font-agrandir-extrabold text-white">
                      {isEn
                        ? 'Secure encrypted card payment'
                        : 'Paiement par carte sécurisé et chiffré'}
                    </p>
                    <p className="text-[#9A9A9A] leading-relaxed">
                      {isEn
                        ? 'Your card details are entered on a secure payment page. LUMAREEL never stores your card number.'
                        : 'Vos informations bancaires sont saisies sur une page de paiement sécurisée. LUMAREEL ne stocke jamais votre numéro de carte.'}
                    </p>
                  </div>
                </div>
              )}

              {/* Paiement sécurisé + CTA */}
              <div className="pt-2 space-y-3">
                <div className="flex items-center justify-between text-[11px] text-[#9A9A9A]">
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#FFFFFF]" strokeWidth={1.7} />
                    <span>
                      {isEn ? 'Secure payment' : 'Paiement sécurisé'}
                    </span>
                  </span>
                </div>

                <button
                  type="button"
                  onClick={handleTriggerPayment}
                  disabled={isSubmitting}
                  className="w-full min-h-[52px] rounded-[8px] bg-[#FFFFFF] hover:bg-[#F2F2F2] active:scale-[0.99] text-black font-agrandir-extrabold text-sm uppercase tracking-wider transition-all cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>
                        {isEn ? 'Connecting to the secure payment service...' : 'Connexion au service de paiement sécurisé...'}
                      </span>
                    </>
                  ) : (
                    <>
                      <span>
                        {isEn ? 'Pay' : 'Payer'}
                      </span>
                      <ArrowRight className="w-4 h-4" strokeWidth={1.8} />
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {/* ===================================================================== */}
          {/* ÉTAPE 4 : CONFIRMATION DU PAIEMENT & BILLETS CERTIFIÉS                    */}
          {/* ===================================================================== */}
          {step === 4 && (
            <div className="min-h-full flex items-center justify-center py-6">
              {/* CAS A : PAIEMENT EN COURS */}
              {jekopayTx && !createdOrder && (
                <div className="w-full px-1 space-y-5 text-center">
                  <div className="w-full max-w-sm p-5 sm:p-6 rounded-[12px] bg-[#0E0E0E] border border-white/[0.14] mx-auto relative overflow-hidden">
                    <div className="absolute top-0 inset-x-0 h-[2px] bg-[#FFFFFF]" />

                    <p className="text-[10px] uppercase tracking-[0.22em] text-[#FFFFFF] font-mono font-bold mb-2">
                      PAIEMENT DIRECT · {(PAYMENT_METHOD_LABELS[jekopayTx.channel as PaymentOption] || jekopayTx.channel).toUpperCase()}
                    </p>

                    <h3 className="font-agrandir-extrabold text-xl uppercase tracking-tight text-white mb-4">
                      {isEn
                        ? 'Payment pending confirmation'
                        : 'Paiement réel en attente de confirmation'}
                    </h3>

                    <div className="bg-black p-4 rounded-[8px] border border-white/[0.1] mb-5 text-xs space-y-2 text-left">
                      <div className="flex justify-between gap-2">
                        <span className="text-[#9A9A9A]">{t('checkout.merchant')}</span>
                        <strong className="text-white">LUMAREEL CO.</strong>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-[#9A9A9A]">{t('checkout.amountToConfirm')}</span>
                        <strong className="text-[#FFFFFF] font-mono tabular-nums">
                          {jekopayTx.amount.toLocaleString('fr-FR')} F CFA
                        </strong>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-[#9A9A9A]">{t('checkout.orderRef')}</span>
                        <span className="text-white font-mono">
                          {pendingOrderRef || jekopayTx.reference}
                        </span>
                      </div>
                      {paymentMethod !== 'card' && paymentPhoneNumber && (
                        <div className="flex justify-between gap-2">
                          <span className="text-[#9A9A9A]">{t('checkout.debitedAccount')}</span>
                          <span className="text-white font-mono">
                            {paymentDialCode} {paymentPhoneNumber}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="space-y-3">
                      <p className="text-[11px] text-[#9A9A9A] leading-relaxed">
                        {isEn
                          ? 'Complete your payment via JekoPay. Once confirmed, your official tickets and confirmation emails are sent automatically.'
                          : 'Finalisez votre règlement sur JekoPay. Dès validation réelle, vos billets officiels et vos e-mails de billetterie sont expédiés automatiquement.'}
                      </p>

                      {typeof jekopayTx.paymentUrl === 'string' && /^https:\/\//i.test(jekopayTx.paymentUrl) && (
                        <a
                          href={jekopayTx.paymentUrl}
                          className="w-full min-h-[48px] rounded-[8px] bg-[#FFFFFF] hover:bg-[#F2F2F2] text-black font-agrandir-extrabold text-xs uppercase tracking-wider transition-colors flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <ArrowRight className="w-4 h-4" />
                          <span>
                            {isEn ? 'Continue to JekoPay payment' : 'Ouvrir la page de paiement JekoPay'}
                          </span>
                        </a>
                      )}

                      <button
                        type="button"
                        onClick={() => void verifyLiveJekoPayPayment(false)}
                        disabled={gatewayProcessing}
                        className="w-full min-h-[44px] rounded-[8px] border border-white/25 hover:border-white bg-white/[0.06] hover:bg-white/[0.12] text-white font-agrandir-extrabold text-xs uppercase tracking-wider transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                      >
                        {gatewayProcessing ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>{isEn ? 'Checking payment...' : 'Vérification en cours...'}</span>
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="w-4 h-4" />
                            <span>{isEn ? 'Verify payment status' : 'Vérifier la confirmation du paiement'}</span>
                          </>
                        )}
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={handleReturnHome}
                      className="w-full mt-2.5 min-h-[42px] rounded-[8px] border border-white/[0.12] hover:border-white/30 text-xs font-agrandir-semibold text-[#9A9A9A] hover:text-white transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>{isEn ? 'Back to home' : "Retour à l'accueil"}</span>
                    </button>
                  </div>
                </div>
              )}

              {/* CAS B : BILLETS ÉMIS */}
              {!jekopayTx && createdOrder && (
                <div className="text-center py-2 space-y-5">
                  <div className="w-12 h-12 rounded-full bg-[#0F2A1A] border border-[#7FE0A6]/40 flex items-center justify-center mx-auto text-[#7FE0A6]">
                    <CheckCircle2 className="w-6 h-6" strokeWidth={1.7} />
                  </div>

                  <div>
                    <p className="text-[10px] font-mono tracking-[0.24em] text-[#FFFFFF] uppercase mb-1">
                      {t('checkout.orderSuccess')}
                    </p>
                    <h2 className="font-agrandir-extrabold text-2xl text-white uppercase tracking-tight">
                      {t('checkout.ticketsReady')}
                    </h2>
                    <p className="text-xs text-[#9A9A9A] max-w-md mx-auto mt-1">
                      {isEn ? 'Order' : 'Commande'}{' '}
                      <span className="text-white font-mono">{createdOrder.reference}</span> ·{' '}
                      <span className="text-white">{createdOrder.customerEmail}</span>
                    </p>
                  </div>

                  <div className="flex justify-center">
                    <button
                      type="button"
                      onClick={() => setShowEmailPreview(true)}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#0E0E0E] hover:bg-[#161616] border border-white/[0.16] text-white text-xs font-agrandir-semibold transition-colors cursor-pointer"
                    >
                      <Mail className="w-3.5 h-3.5 text-[#FFFFFF]" />
                      <span>{t('checkout.viewEmail')}</span>
                    </button>
                  </div>

                  <div className="space-y-2.5 text-left">
                    {issuedTickets.map((tkt) => (
                      <div
                        key={tkt.id}
                        className="p-4 bg-[#0E0E0E] border border-white/[0.12] rounded-[10px] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-white font-agrandir-semibold text-sm">
                            <TicketIcon className="w-4 h-4 text-[#FFFFFF] shrink-0" />
                            <span className="font-mono">{tkt.serialNumber}</span>
                            <span className="text-[9px] bg-[#0F2A1A] text-[#7FE0A6] border border-[#7FE0A6]/25 px-2 py-0.5 rounded-full uppercase font-bold">
                              {t('checkout.certified')}
                            </span>
                          </div>
                          <div className="text-[#9A9A9A] text-[11px] mt-1">
                            {tkt.categoryName} · {tkt.holderName}
                          </div>
                        </div>

                        <a
                          href={`/api/customer/tickets/${tkt.id}/print`}
                          target="_blank"
                          rel="noreferrer"
                          className="px-3.5 py-2 border border-white/[0.16] hover:border-white rounded-[8px] bg-black text-white transition-colors flex items-center gap-1.5 text-[11px] font-agrandir-semibold shrink-0 cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>{t('checkout.printPdf')}</span>
                        </a>
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-3 border-t border-white/[0.1]">
                    <button
                      type="button"
                      onClick={handleGoToCustomerTickets}
                      className="w-full sm:w-auto min-h-[48px] px-6 rounded-[8px] bg-[#FFFFFF] hover:bg-[#F2F2F2] text-black text-xs font-agrandir-extrabold tracking-wider uppercase transition-colors flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <span>{t('checkout.accessClientSpace')}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={handleClose}
                      className="w-full sm:w-auto min-h-[48px] px-6 rounded-[8px] border border-white/[0.16] hover:border-white text-[#C8C8C8] hover:text-white transition-colors text-xs font-agrandir-semibold uppercase tracking-wider cursor-pointer"
                    >
                      {t('nav.close')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ========================================================================= */}
      {/* BARRE FIXE BASSE (ÉTAPES 1 & 2)                                           */}
      {/* ========================================================================= */}
      {step < 3 && (
        <footer className="shrink-0 z-30 border-t border-white/[0.12] bg-black/95 backdrop-blur-xl py-4 pb-[max(1rem,env(safe-area-inset-bottom,0px))]">
          <div className="w-full max-w-2xl mx-auto px-4 sm:px-6">
            <div className="flex items-center justify-between gap-3 mb-3">
              <div>
                <span className="text-[10px] font-mono uppercase tracking-widest text-[#9A9A9A] block">
                  {t('checkout.total')}
                </span>
                <span className="font-mono font-bold text-lg sm:text-xl text-white tabular-nums">
                  {finalTotalAmount.toLocaleString('fr-FR')}{' '}
                  <span className="text-xs text-[#FFFFFF]">F CFA</span>
                </span>
              </div>

              <div className="flex items-center gap-2">
                <span
                  className={`px-3 py-1 rounded-full text-xs font-mono font-bold tabular-nums ${
                    totalQuantity > 0
                      ? 'bg-white text-black'
                      : 'bg-white/[0.06] text-[#777] border border-white/[0.08]'
                  }`}
                >
                  {String(totalQuantity).padStart(2, '0')}{' '}
                  {totalQuantity > 1 ? t('checkout.ticketPlural') : t('checkout.ticketSingle')}
                </span>

                {step === 1 && totalQuantity > 0 && (
                  <button
                    type="button"
                    onClick={() => setQuantities({})}
                    className="w-7 h-7 rounded-full bg-white/[0.08] hover:bg-white/[0.16] text-[#C8C8C8] hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                    aria-label={t('checkout.clearSelection')}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {step === 1 && (
              <button
                type="button"
                onClick={handleProceedToSummary}
                disabled={totalQuantity === 0}
                className="w-full min-h-[50px] px-6 rounded-[8px] bg-white hover:bg-neutral-200 text-black font-agrandir-extrabold text-xs sm:text-sm uppercase tracking-wider transition-colors flex items-center justify-center gap-2 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
              >
                <span>{t('checkout.continue')}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            )}

            {step === 2 && (
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="min-h-[50px] px-4 rounded-[8px] border border-white/[0.16] hover:border-white text-xs font-agrandir-semibold text-[#C8C8C8] hover:text-white transition-colors cursor-pointer shrink-0"
                >
                  {t('checkout.back')}
                </button>
                <button
                  type="button"
                  onClick={handleProceedToPayment}
                  className="flex-1 min-h-[50px] px-6 rounded-[8px] bg-[#FFFFFF] hover:bg-[#F2F2F2] text-black font-agrandir-extrabold text-xs sm:text-sm uppercase tracking-wider transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span>{t('checkout.proceedToPayment')}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        </footer>
      )}

        {/* SUBMODAL : APERÇU EMAIL DE CONFIRMATION */}
        {showEmailPreview && createdOrder && (
          <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-4">
            <div className="bg-[#0E0E0E] border border-white/[0.16] rounded-[12px] max-w-2xl w-full max-h-[90dvh] flex flex-col overflow-hidden p-5 space-y-4 shadow-2xl text-left">
              <div className="flex items-center justify-between border-b border-white/[0.1] pb-3">
                <div className="flex items-center gap-2 min-w-0">
                  <Sparkles className="w-4 h-4 text-[#FFFFFF] shrink-0" />
                  <h3 className="font-agrandir-bold text-xs sm:text-sm text-white uppercase truncate">
                    {isEn ? 'CONFIRMATION EMAIL SENT TO' : 'E-MAIL ENVOYÉ À'}{' '}
                    {createdOrder.customerEmail}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowEmailPreview(false)}
                  className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-white hover:bg-white/20 cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="rounded-[8px] border border-white/[0.1] overflow-hidden bg-black h-96">
                <iframe
                  title="Confirmation Email"
                  srcDoc={
                    generatePersonalizedTicketEmail(
                      createdOrder,
                      {
                        title: checkoutEvent.title,
                        artist: checkoutEvent.artist,
                        date: checkoutEvent.date,
                        time: checkoutEvent.time,
                        doorsOpen: checkoutEvent.doorsOpen,
                        venue: checkoutEvent.venue,
                        city: checkoutEvent.city,
                        officialPoster: checkoutEvent.officialPoster,
                        bannerImage: checkoutEvent.bannerImage,
                        infoline: checkoutEvent.infoline,
                      },
                      issuedTickets
                    ).htmlContent
                  }
                  className="w-full h-full border-0"
                  sandbox="allow-same-origin"
                />
              </div>

              <div className="text-right">
                <button
                  type="button"
                  onClick={() => setShowEmailPreview(false)}
                  className="px-5 py-2.5 rounded-[8px] bg-white text-black font-agrandir-extrabold text-xs uppercase cursor-pointer"
                >
                  {t('checkout.closePreview')}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* TIROIR PAYS & INDICATIFS */}
        {isCountryDrawerOpen && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
            <div
              className="fixed inset-0 bg-black/80 backdrop-blur-sm"
              onClick={() => setIsCountryDrawerOpen(false)}
            />
            <div className="relative z-10 w-full max-w-lg bg-[#0E0E0E] border border-white/[0.14] rounded-t-[16px] sm:rounded-[12px] shadow-2xl max-h-[85vh] flex flex-col overflow-hidden text-left">
              <div className="p-5 border-b border-white/[0.1] flex items-center justify-between">
                <div>
                  <h3 className="font-agrandir-extrabold text-base text-white uppercase">
                    {t('checkout.selectCountryTitle')}
                  </h3>
                  <p className="text-[11px] text-[#9A9A9A] mt-0.5">
                    {t('checkout.selectCountryDesc')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsCountryDrawerOpen(false)}
                  className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.14] text-white flex items-center justify-center cursor-pointer"
                  aria-label={t('nav.close')}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-4 border-b border-white/[0.1] bg-[#090909]">
                <div className="relative">
                  <Search className="w-4 h-4 text-[#777] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={countrySearchQuery}
                    onChange={(e) => setCountrySearchQuery(e.target.value)}
                    placeholder={t('checkout.searchCountry')}
                    className="w-full bg-black border border-white/[0.14] rounded-[8px] pl-10 pr-9 py-2.5 text-xs text-white placeholder-[#666] focus:outline-none focus:border-[#FFFFFF]"
                    autoFocus
                  />
                </div>
              </div>

              <div
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y p-4 space-y-1.5 max-h-[58dvh]"
                style={{ WebkitOverflowScrolling: 'touch' }}
              >
                {filteredCountries.map((c) => {
                  const currentDial =
                    countryDrawerTarget === 'customer' ? customerDialCode : paymentDialCode;
                  const isSelected = currentDial === c.dialCode;
                  return (
                    <button
                      key={c.name + c.dialCode}
                      type="button"
                      onClick={() => handleSelectCountry(c)}
                      className={`w-full p-3 rounded-[8px] border flex items-center justify-between transition-colors cursor-pointer text-left ${
                        isSelected
                          ? 'bg-[#111111] border-[#FFFFFF] text-white'
                          : 'bg-[#090909] border-white/[0.08] hover:border-white/25 text-[#C8C8C8]'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="text-xl shrink-0">{c.flag}</span>
                        <span className="font-agrandir-bold text-xs uppercase truncate text-white">
                          {c.name}
                        </span>
                      </div>
                      <span className="font-mono text-xs text-[#FFFFFF] shrink-0">
                        {c.dialCode}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
    </div>
  );
};

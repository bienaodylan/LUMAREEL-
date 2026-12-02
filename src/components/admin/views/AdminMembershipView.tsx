import React, { useState, useEffect, useRef } from 'react';
import { useApp } from '../../../context/AppContext';
import { emitStoreSync, getAuthHeaders } from '../../../lib/apiClient';
import {
  MembershipCard,
  MembershipEdition,
  MembershipPlan,
  MembershipBenefit,
  MembershipRedemption,
} from '../../../types';
import {
  Crown,
  Users,
  CreditCard,
  Radio,
  Search,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  TrendingUp,
  Eye,
  Layers,
  Usb,
  Smartphone,
  Link2,
  Unlink,
  UserPlus,
  ShieldCheck,
  Info,
} from 'lucide-react';

type AdminMembershipSubTab = 'overview' | 'members' | 'reader' | 'editions' | 'benefits';

interface NfcLookupResponse {
  success: boolean;
  found: boolean;
  chipReference?: string;
  credential?: {
    id: string;
    cardId: string;
    chipReference: string;
    chipType: string;
    status: string;
    enrolledAt?: string;
  } | null;
  card?: MembershipCard | null;
  error?: string;
}

const CHIP_TYPE_OPTIONS = [
  { value: 'NFC_UID', label: 'NFC standard (UID carte 13.56 MHz)' },
  { value: 'NTAG_215', label: 'NTAG 215' },
  { value: 'NTAG_216', label: 'NTAG 216' },
  { value: 'MIFARE_CLASSIC', label: 'MIFARE Classic' },
  { value: 'MIFARE_DESFIRE_EV3', label: 'MIFARE DESFire EV3 (UID)' },
  { value: 'USB_HID_RFID', label: 'Lecteur USB RFID / HID' },
];

export const AdminMembershipView: React.FC = () => {
  const { showToast, setCurrentPage } = useApp();

  const [activeSubTab, setActiveSubTab] = useState<AdminMembershipSubTab>('overview');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Data states
  const [stats, setStats] = useState<any>(null);
  const [edition, setEdition] = useState<MembershipEdition | null>(null);
  const [plans, setPlans] = useState<MembershipPlan[]>([]);
  const [cards, setCards] = useState<MembershipCard[]>([]);
  const [benefits, setBenefits] = useState<MembershipBenefit[]>([]);
  const [redemptions, setRedemptions] = useState<MembershipRedemption[]>([]);
  const [recentOrders, setRecentOrders] = useState<any[]>([]);
  const [nfcCredentials, setNfcCredentials] = useState<any[]>([]);

  // Search & Filter
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  // Selected card detail modal
  const [selectedCard, setSelectedCard] = useState<MembershipCard | null>(null);
  const [actionReason, setActionReason] = useState('');
  const [physicalTrackingInput, setPhysicalTrackingInput] = useState('');
  const [planDrafts, setPlanDrafts] = useState<Record<string, { price: string; currency: string }>>({});
  const [savingPlanId, setSavingPlanId] = useState<string | null>(null);
  const [verifyingOrderRef, setVerifyingOrderRef] = useState<string | null>(null);
  const [issuingOrderId, setIssuingOrderId] = useState<string | null>(null);
  const [confirmForceIssueOrderId, setConfirmForceIssueOrderId] = useState<string | null>(null);

  // Real Card Reader / NFC state
  const [readerInput, setReaderInput] = useState('');
  const [lastScannedRaw, setLastScannedRaw] = useState('');
  const [lastScanSource, setLastScanSource] = useState<'usb_hid' | 'web_nfc' | 'manual' | null>(null);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupResult, setLookupResult] = useState<NfcLookupResponse | null>(null);
  const [selectedMemberCardId, setSelectedMemberCardId] = useState('');
  const [selectedChipType, setSelectedChipType] = useState('NFC_UID');
  const [replaceExistingChip, setReplaceExistingChip] = useState(false);
  const [linkingChip, setLinkingChip] = useState(false);
  const [revokingChipKey, setRevokingChipKey] = useState<string | null>(null);
  const [confirmRevokeKey, setConfirmRevokeKey] = useState<string | null>(null);

  // Web NFC native listener (Chrome Android)
  const webNfcSupported = typeof window !== 'undefined' && 'NDEFReader' in window;
  const [isWebNfcListening, setIsWebNfcListening] = useState(false);
  const [webNfcError, setWebNfcError] = useState<string | null>(null);
  const nfcAbortRef = useRef<AbortController | null>(null);
  const usbInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    fetchDashboardData();
    const refreshIfVisible = () => {
      if (document.visibilityState === 'visible') fetchDashboardData(true);
    };
    const intervalId = window.setInterval(refreshIfVisible, 15000);
    document.addEventListener('visibilitychange', refreshIfVisible);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', refreshIfVisible);
      nfcAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (activeSubTab === 'reader') {
      window.setTimeout(() => usbInputRef.current?.focus(), 100);
    }
  }, [activeSubTab]);

  const fetchDashboardData = async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      const authHeaders = await getAuthHeaders({}, { requireAdminKey: true });
      const [ovRes, cardsRes, plansRes, benefitsRes] = await Promise.all([
        fetch('/api/membership/admin/overview', { credentials: 'include', headers: authHeaders }),
        fetch('/api/membership/admin/cards', { credentials: 'include', headers: authHeaders }),
        fetch('/api/membership/plans'),
        fetch('/api/membership/benefits'),
      ]);

      const [ovData, cardsData, plansData, benefitsData] = await Promise.all([
        ovRes.json().catch(() => null),
        cardsRes.json().catch(() => null),
        plansRes.json().catch(() => null),
        benefitsRes.json().catch(() => null),
      ]);

      if (!ovRes.ok || !ovData?.success) {
        const message =
          ovData?.error ||
          `Impossible de charger la base Black Card (HTTP ${ovRes.status}). Vérifiez votre session administrateur.`;
        setLoadError(message);
      } else {
        setLoadError(null);
        setStats(ovData.stats);
        setEdition(ovData.activeEdition);
        setRedemptions(ovData.recentRedemptions || []);
        setRecentOrders(ovData.recentOrders || []);
        setNfcCredentials(ovData.nfcCredentials || []);
        setCards(ovData.cards || []);
      }

      if (cardsRes.ok && cardsData?.success) {
        setCards(cardsData.cards || []);
      }

      if (plansRes.ok && plansData?.success) {
        const fetchedPlans: MembershipPlan[] = plansData.plans || [];
        setPlans(fetchedPlans);
        setPlanDrafts(
          fetchedPlans.reduce<Record<string, { price: string; currency: string }>>((acc, p) => {
            acc[p.id] = { price: String(p.price), currency: p.currency || 'FCFA' };
            return acc;
          }, {})
        );
      }
      if (benefitsRes.ok && benefitsData?.success) {
        setBenefits(benefitsData.benefits || []);
      }
    } catch (err: any) {
      console.error('Error fetching admin membership data:', err);
      setLoadError(err?.message || 'Erreur réseau lors du chargement des adhésions Black Card.');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const resolveOrderCard = (order: any): MembershipCard | undefined => {
    if (order?.linkedCardId) {
      const byId = cards.find((c) => c.id === order.linkedCardId);
      if (byId) return byId;
    }
    const byOrder = cards.find((c) => c.membershipOrderId && c.membershipOrderId === order.id);
    if (byOrder) return byOrder;
    const email = String(order?.customerEmail || '').trim().toLowerCase();
    if (email) {
      return cards.find((c) => String(c.cardholderEmail || '').trim().toLowerCase() === email);
    }
    return undefined;
  };

  const handleSavePlanPrice = async (plan: MembershipPlan) => {
    const draft = planDrafts[plan.id];
    const parsedPrice = Number(draft?.price);
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      showToast('Veuillez saisir un prix valide supérieur à 0.', 'error');
      return;
    }
    const nextCurrency = (draft?.currency || plan.currency || 'FCFA').trim() || 'FCFA';
    try {
      setSavingPlanId(plan.id);
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' }, { requireAdminKey: true });
      const res = await fetch(`/api/membership/plans/${encodeURIComponent(plan.id)}`, {
        method: 'PUT',
        credentials: 'include',
        headers,
        body: JSON.stringify({ price: Math.round(parsedPrice), currency: nextCurrency }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Erreur lors de la mise à jour du tarif.');
      emitStoreSync('membership');
      emitStoreSync('cms_black_card');
      showToast(
        `Tarif Black Card mis à jour : ${Math.round(parsedPrice).toLocaleString('fr-FR')} ${nextCurrency}`,
        'success'
      );
      await fetchDashboardData();
    } catch (err: any) {
      showToast(err.message || 'Impossible de mettre à jour le tarif.', 'error');
    } finally {
      setSavingPlanId(null);
    }
  };

  const handleVerifySubscriptionPayment = async (orderReference: string) => {
    try {
      setVerifyingOrderRef(orderReference);
      const response = await fetch(`/api/payments/jekopay/verify/${encodeURIComponent(orderReference)}`, {
        method: 'GET',
        credentials: 'include',
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.success) {
        throw new Error(data?.error || 'Impossible de vérifier ce paiement auprès de JèkoPay.');
      }
      if (data?.transaction?.status === 'SUCCESS' && data?.fulfillment?.card) {
        showToast('Paiement confirmé : la Black Card est activée.', 'success');
      } else if (data?.transaction?.status === 'SUCCESS') {
        showToast('Paiement confirmé. Utilisez « Attribuer la carte » si elle n’apparaît pas encore.', 'info');
      } else {
        showToast('JèkoPay indique que le paiement est toujours en attente. Aucune carte n’a été activée.', 'info');
      }
      await fetchDashboardData();
    } catch (err: any) {
      showToast(err?.message || 'Vérification du paiement impossible.', 'error');
    } finally {
      setVerifyingOrderRef(null);
    }
  };

  const handleIssueCardForOrder = async (order: any, forceConfirmPaid = false) => {
    try {
      setIssuingOrderId(order.id);
      setConfirmForceIssueOrderId(null);
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' }, { requireAdminKey: true });
      const res = await fetch(`/api/membership/admin/orders/${encodeURIComponent(order.id)}/issue-card`, {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({ forceConfirmPaid }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Impossible d’attribuer la carte à cette commande.');
      }
      emitStoreSync('membership');
      showToast(
        data.alreadyExisted
          ? `Carte déjà attribuée : ${data.card?.cardNumber}`
          : `Black Card attribuée et activée : ${data.card?.cardNumber}`,
        'success'
      );
      await fetchDashboardData();
    } catch (err: any) {
      showToast(err?.message || 'Erreur lors de l’attribution de la carte.', 'error');
    } finally {
      setIssuingOrderId(null);
    }
  };

  const handleUpdateCardStatus = async (cardId: string, newStatus: 'active' | 'suspended' | 'revoked') => {
    try {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' }, { requireAdminKey: true });
      const res = await fetch(`/api/membership/admin/cards/${cardId}/status`, {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({ status: newStatus, reason: actionReason || 'Décision administrative' }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Erreur de mise à jour.');
      emitStoreSync('membership');
      showToast(`Statut de la carte mis à jour : ${newStatus.toUpperCase()}`, 'success');
      setSelectedCard(null);
      setActionReason('');
      fetchDashboardData();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const handleUpdatePhysicalStatus = async (cardId: string, physicalStatus: 'in_production' | 'shipped' | 'delivered') => {
    try {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' }, { requireAdminKey: true });
      const res = await fetch(`/api/membership/admin/cards/${cardId}/physical-status`, {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({ physicalStatus, trackingNumber: physicalTrackingInput.trim() }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Erreur de mise à jour physique.');
      emitStoreSync('membership');
      showToast('Statut de fabrication et livraison mis à jour.', 'success');
      setSelectedCard(null);
      setPhysicalTrackingInput('');
      fetchDashboardData();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const handleRotateQrToken = async (cardId: string) => {
    try {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' }, { requireAdminKey: true });
      const res = await fetch(`/api/membership/admin/cards/${cardId}/rotate-token`, {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({ actorId: 'ADMIN' }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Erreur de rotation du jeton.');
      emitStoreSync('membership');
      showToast('Nouveau jeton QR généré. L’ancien jeton a été révoqué avec succès.', 'success');
      setSelectedCard(null);
      fetchDashboardData();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  // --- REAL CARD READER & NFC LINKING ---
  const handleLookupNfc = async (rawValue: string, source: 'usb_hid' | 'web_nfc' | 'manual') => {
    const cleaned = rawValue.trim();
    if (!cleaned) {
      showToast('Aucun identifiant détecté. Posez une carte sur le lecteur ou saisissez un UID.', 'error');
      return;
    }
    try {
      setLookupLoading(true);
      setLastScannedRaw(cleaned);
      setLastScanSource(source);
      setConfirmRevokeKey(null);
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' }, { requireAdminKey: true });
      const res = await fetch('/api/membership/admin/nfc/lookup', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({ rawUid: cleaned }),
      });
      const data: NfcLookupResponse = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Impossible de vérifier cette carte.');
      }
      setLookupResult(data);
      if (data.found && data.card) {
        showToast(`Carte reconnue : ${data.card.cardholderName} (${data.card.cardNumber})`, 'success');
      } else {
        showToast('Carte lue et non associée — vous pouvez la lier à un membre ci-dessous.', 'info');
      }
    } catch (err: any) {
      showToast(err?.message || 'Erreur lors de la lecture de la carte.', 'error');
    } finally {
      setLookupLoading(false);
    }
  };

  const handleToggleWebNfc = async () => {
    setWebNfcError(null);
    if (isWebNfcListening) {
      nfcAbortRef.current?.abort();
      nfcAbortRef.current = null;
      setIsWebNfcListening(false);
      return;
    }

    if (!webNfcSupported) {
      setWebNfcError(
        'Web NFC n’est pas disponible sur ce navigateur. Utilisez Chrome sur Android (HTTPS) ou un lecteur USB 13.56 MHz sur ordinateur.'
      );
      return;
    }

    try {
      const controller = new AbortController();
      nfcAbortRef.current = controller;
      const ndef = new (window as any).NDEFReader();
      await ndef.scan({ signal: controller.signal });
      setIsWebNfcListening(true);
      showToast('Lecteur NFC actif — approchez la carte au dos du téléphone.', 'info');

      ndef.onreading = (event: any) => {
        let extracted = String(event?.serialNumber || '').trim();
        if (!extracted && event?.message?.records?.length) {
          try {
            const decoder = new TextDecoder();
            for (const record of event.message.records) {
              const decoded = decoder.decode(record.data).trim();
              if (decoded) {
                extracted = decoded;
                break;
              }
            }
          } catch {
            // ignore decode error
          }
        }
        if (extracted) {
          setReaderInput(extracted);
          setSelectedChipType('NFC_UID');
          handleLookupNfc(extracted, 'web_nfc');
        } else {
          setWebNfcError('Carte NFC détectée mais aucun numéro de série lisible n’a été retourné.');
        }
      };

      ndef.onreadingerror = () => {
        setWebNfcError('Impossible de lire cette puce NFC. Maintenez la carte immobile 1 seconde sur le capteur.');
      };
    } catch (err: any) {
      setIsWebNfcListening(false);
      if (err?.name === 'NotAllowedError') {
        setWebNfcError('Autorisation NFC refusée. Activez le NFC dans les paramètres du téléphone et autorisez Chrome.');
      } else {
        setWebNfcError(err?.message || 'Impossible de démarrer le lecteur NFC du téléphone.');
      }
    }
  };

  const handleAssociateNfc = async () => {
    if (!lastScannedRaw) {
      showToast('Scannez d’abord une carte physique avec le lecteur.', 'error');
      return;
    }
    if (!selectedMemberCardId) {
      showToast('Sélectionnez le compte membre à associer.', 'error');
      return;
    }
    try {
      setLinkingChip(true);
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' }, { requireAdminKey: true });
      const res = await fetch('/api/membership/admin/nfc/associate', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({
          cardId: selectedMemberCardId,
          rawUid: lastScannedRaw,
          chipType: selectedChipType,
          replaceExisting: replaceExistingChip,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Impossible de lier cette carte physique.');
      }
      emitStoreSync('membership');
      showToast(`Carte NFC liée avec succès au compte ${data.card?.cardholderName || ''}.`, 'success');
      setReplaceExistingChip(false);
      await fetchDashboardData(true);
      await handleLookupNfc(lastScannedRaw, lastScanSource || 'manual');
    } catch (err: any) {
      showToast(err?.message || 'Erreur lors de la liaison NFC.', 'error');
    } finally {
      setLinkingChip(false);
    }
  };

  const handleRevokeNfc = async (params: { credentialId?: string; cardId?: string; key: string }) => {
    try {
      setRevokingChipKey(params.key);
      setConfirmRevokeKey(null);
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' }, { requireAdminKey: true });
      const res = await fetch('/api/membership/admin/nfc/revoke', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({
          credentialId: params.credentialId,
          cardId: params.cardId,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Impossible de dissocier cette carte NFC.');
      }
      emitStoreSync('membership');
      showToast('Puce NFC dissociée et révoquée.', 'success');
      if (selectedCard && selectedCard.id === params.cardId) {
        setSelectedCard({ ...selectedCard, chipUid: null, chipCredentialId: null, chipType: null });
      }
      await fetchDashboardData(true);
      if (lastScannedRaw) {
        await handleLookupNfc(lastScannedRaw, lastScanSource || 'manual');
      }
    } catch (err: any) {
      showToast(err?.message || 'Erreur lors de la révocation NFC.', 'error');
    } finally {
      setRevokingChipKey(null);
    }
  };

  const openReaderForCard = (card: MembershipCard) => {
    setSelectedCard(null);
    setSelectedMemberCardId(card.id);
    setReplaceExistingChip(Boolean(card.chipUid));
    setActiveSubTab('reader');
  };

  // Filtered Cards
  const filteredCards = cards.filter((c) => {
    const matchesStatus = statusFilter === 'all' || c.cardStatus === statusFilter;
    const q = searchQuery.toLowerCase().trim();
    const matchesQuery =
      !q ||
      c.cardNumber.toLowerCase().includes(q) ||
      c.cardholderName.toLowerCase().includes(q) ||
      c.cardholderEmail.toLowerCase().includes(q);
    return matchesStatus && matchesQuery;
  });

  const paidOrdersWithoutCard = recentOrders.filter(
    (order) => order.paymentStatus === 'completed' && !resolveOrderCard(order)
  );
  const linkedNfcCount = stats?.linkedNfcCards ?? cards.filter((c) => Boolean(c.chipUid)).length;
  const selectedMemberForLink = cards.find((c) => c.id === selectedMemberCardId) || null;

  return (
    <div className="space-y-8 animate-fadeIn">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-5">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#D4AF37]">
            Club &amp; Fidélité · Cartes membres &amp; privilèges
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-white">
            Adhésions &amp; Black Card
          </h1>
          <p className="text-sm text-[#a3a3a3]">
            Suivi réel des adhésions, attribution des cartes, lecteur physique NFC / USB et gestion des formules.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setCurrentPage('member_card')}
            className="inline-flex items-center gap-2 rounded-md border border-white/15 bg-[#121212] px-3.5 py-2 text-xs font-medium text-white transition hover:border-white/30 hover:bg-[#1a1a1a] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Eye className="h-3.5 w-3.5" />
            Voir Black Card publique
          </button>
          <button
            type="button"
            onClick={() => fetchDashboardData(false)}
            className="inline-flex items-center gap-2 rounded-md border border-white/15 bg-[#121212] px-3.5 py-2 text-xs font-medium text-white transition hover:border-white/30 hover:bg-[#1a1a1a] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Actualiser
          </button>
        </div>
      </div>

      {/* Visible API / Permission Error Banner */}
      {loadError && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-rose-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="text-xs font-semibold uppercase tracking-wider text-rose-300">
                Connexion base Black Card interrompue
              </p>
              <p className="text-xs text-rose-100/90">{loadError}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => fetchDashboardData(false)}
            className="rounded-md bg-white px-3 py-1.5 text-xs font-semibold text-black hover:bg-neutral-200 shrink-0 cursor-pointer"
          >
            Réessayer
          </button>
        </div>
      )}

      {/* Alert Banner when paid subscriptions do not yet have an issued card */}
      {paidOrdersWithoutCard.length > 0 && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <UserPlus className="h-5 w-5 text-amber-300 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="text-xs font-semibold uppercase tracking-wider text-amber-200">
                {paidOrdersWithoutCard.length} adhésion(s) payée(s) en attente d’attribution de carte
              </p>
              <p className="text-xs text-amber-100/80">
                {paidOrdersWithoutCard
                  .map((o) => o.customerName || o.customerEmail || o.orderReference)
                  .join(', ')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setActiveSubTab('members')}
            className="rounded-md bg-amber-300 px-3.5 py-2 text-xs font-bold text-black hover:bg-amber-200 shrink-0 cursor-pointer"
          >
            Attribuer les cartes
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-white/10 pb-4">
        {[
          { id: 'overview' as AdminMembershipSubTab, label: 'Vue d’ensemble', icon: TrendingUp },
          {
            id: 'members' as AdminMembershipSubTab,
            label: 'Membres & Souscriptions',
            count: Math.max(cards.length, recentOrders.length),
            icon: Users,
          },
          {
            id: 'reader' as AdminMembershipSubTab,
            label: 'Lecteur NFC & Cartes',
            count: linkedNfcCount,
            icon: Radio,
          },
          { id: 'editions' as AdminMembershipSubTab, label: 'Éditions & Formules', icon: Layers },
          { id: 'benefits' as AdminMembershipSubTab, label: 'Avantages', icon: Crown },
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeSubTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveSubTab(tab.id)}
              className={`inline-flex items-center gap-2 rounded-md px-4 py-2 text-xs font-semibold transition whitespace-nowrap shrink-0 cursor-pointer ${
                isActive
                  ? 'bg-white text-black'
                  : 'border border-white/10 bg-[#0d0d0d] text-[#a3a3a3] hover:border-white/25 hover:text-white'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{tab.label}</span>
              {tab.count !== undefined && (
                <span className={`tabular-nums ${isActive ? 'text-black/70' : 'text-[#737373]'}`}>
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* --- ONGLET 1 : VUE D'ENSEMBLE & KPIS --- */}
      {activeSubTab === 'overview' && (
        <div className="space-y-8 animate-fadeIn">
          {/* Grille des 4 KPIs Majeurs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* KPI 1 : Quota Founders */}
            <div className="p-5 rounded-2xl bg-[#0e0e0e] border border-white/10 space-y-2">
              <div className="flex items-center justify-between text-xs text-neutral-400">
                <span className="font-agrandir-bold uppercase tracking-wider">Quota Attribué</span>
                <Crown className="w-4 h-4 text-white" />
              </div>
              <div className="font-mono text-2xl sm:text-3xl font-extrabold text-white">
                {stats?.allocated ?? 0}{' '}
                <span className="text-base text-neutral-500 font-normal">/ {stats?.quota ?? 100}</span>
              </div>
              <div className="text-[11px] text-neutral-400 flex items-center justify-between">
                <span>Places restantes</span>
                <strong className="text-white font-mono">
                  {stats?.remainingQuota ?? Math.max(0, (stats?.quota ?? 100) - (stats?.allocated ?? 0))}
                </strong>
              </div>
            </div>

            {/* KPI 2 : Cartes Actives */}
            <div className="p-5 rounded-2xl bg-[#0e0e0e] border border-white/10 space-y-2">
              <div className="flex items-center justify-between text-xs text-neutral-400">
                <span className="font-agrandir-bold uppercase tracking-wider">Cartes Actives</span>
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              </div>
              <div className="font-mono text-2xl sm:text-3xl font-extrabold text-emerald-400">
                {stats?.activeCards ?? 0}
              </div>
              <div className="text-[11px] text-neutral-400 flex items-center justify-between">
                <span>Suspendues / Révoquées</span>
                <span className="text-neutral-300 font-mono">
                  {stats?.suspendedCards ?? 0} / {stats?.revokedCards ?? 0}
                </span>
              </div>
            </div>

            {/* KPI 3 : Revenus Membership */}
            <div className="p-5 rounded-2xl bg-[#0e0e0e] border border-white/10 space-y-2">
              <div className="flex items-center justify-between text-xs text-neutral-400">
                <span className="font-agrandir-bold uppercase tracking-wider">Chiffre d’affaires</span>
                <CreditCard className="w-4 h-4 text-white" />
              </div>
              <div className="font-mono text-2xl sm:text-3xl font-extrabold text-white">
                {(stats?.totalRevenue ?? 0).toLocaleString('fr-FR')}{' '}
                <span className="text-sm text-white">FCFA</span>
              </div>
              <div className="text-[11px] text-neutral-400 flex items-center justify-between">
                <span>Paiements confirmés</span>
                <span className="text-neutral-300 font-mono">{stats?.completedOrders ?? 0}</span>
              </div>
            </div>

            {/* KPI 4 : Cartes physiques NFC liées (données réelles) */}
            <button
              type="button"
              onClick={() => setActiveSubTab('reader')}
              className="p-5 rounded-2xl bg-[#0e0e0e] border border-white/10 hover:border-white/30 transition text-left space-y-2 cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs text-neutral-400">
                <span className="font-agrandir-bold uppercase tracking-wider">Cartes NFC Liées</span>
                <Radio className="w-4 h-4 text-emerald-400" />
              </div>
              <div className="font-mono text-2xl sm:text-3xl font-extrabold text-emerald-400">
                {linkedNfcCount}
              </div>
              <div className="text-[11px] text-neutral-400 flex items-center justify-between">
                <span>Lecteur USB · Web NFC</span>
                <span className="text-white underline">Ouvrir lecteur</span>
              </div>
            </button>
          </div>

          {/* Commandes Black Card : paiement et attribution */}
          <section className="rounded-2xl border border-white/10 bg-[#0d0d0d] p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-3">
              <div>
                <h3 className="font-agrandir-bold text-sm uppercase text-white">Commandes Black Card</h3>
                <p className="mt-1 text-[11px] text-neutral-500">
                  Paiements confirmés, attribution de carte et coordonnées de livraison.
                </p>
              </div>
              <span className="font-mono text-xs text-neutral-400">{recentOrders.length} récentes</span>
            </div>
            {recentOrders.length === 0 ? (
              <p className="py-5 text-center text-xs text-neutral-500">Aucune commande enregistrée.</p>
            ) : (
              <div className="divide-y divide-white/5">
                {recentOrders.map((order) => {
                  const issuedCard = resolveOrderCard(order);
                  return (
                    <div
                      key={order.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-3"
                    >
                      <div className="min-w-0">
                        <p className="font-mono text-xs text-white">{order.orderReference}</p>
                        <p className="mt-1 text-xs text-neutral-300">
                          {order.customerName || 'Membre'} · {order.customerEmail || 'E-mail non renseigné'}
                        </p>
                        <p className="mt-1 text-[10px] text-neutral-500">
                          {[order.shippingAddress?.street, order.shippingAddress?.city, order.shippingAddress?.country]
                            .filter(Boolean)
                            .join(', ') || 'Adresse de livraison non renseignée'}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2.5 sm:justify-end shrink-0">
                        <span className="font-mono text-xs text-white">
                          {Number(order.amount || 0).toLocaleString('fr-FR')}{' '}
                          {order.currency === 'XOF' ? 'FCFA' : order.currency}
                        </span>
                        <span
                          className={`text-[9px] uppercase tracking-wider font-bold px-2 py-1 border ${
                            order.paymentStatus === 'completed'
                              ? 'border-emerald-500/30 text-emerald-400'
                              : order.paymentStatus === 'pending'
                              ? 'border-amber-500/30 text-amber-300'
                              : 'border-white/10 text-neutral-400'
                          }`}
                        >
                          {order.paymentStatus === 'completed'
                            ? 'Payée'
                            : order.paymentStatus === 'pending'
                            ? 'En attente'
                            : order.paymentStatus}
                        </span>
                        {issuedCard ? (
                          <button
                            type="button"
                            onClick={() => setSelectedCard(issuedCard)}
                            className="font-mono text-[10px] px-2.5 py-1 rounded-md bg-white/10 text-white hover:bg-white/20 cursor-pointer"
                          >
                            {issuedCard.cardNumber}
                          </button>
                        ) : order.paymentStatus === 'completed' ? (
                          <button
                            type="button"
                            disabled={issuingOrderId === order.id}
                            onClick={() => handleIssueCardForOrder(order, false)}
                            className="rounded-md bg-white px-3 py-1.5 text-[10px] font-bold uppercase text-black hover:bg-neutral-200 disabled:opacity-50 cursor-pointer"
                          >
                            {issuingOrderId === order.id ? 'Attribution…' : 'Attribuer la carte'}
                          </button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Deux colonnes : Dernières Adhésions Membres & Dernières consommations de privilèges */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Dernières Adhésions & Activations de Cartes */}
            <div className="p-6 rounded-2xl bg-[#0d0d0d] border border-white/10 space-y-4">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-white" />
                  <h3 className="font-agrandir-bold text-sm text-white uppercase">Dernières Adhésions</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveSubTab('members')}
                  className="text-xs text-white hover:underline cursor-pointer"
                >
                  Voir tout
                </button>
              </div>

              {recentOrders.length === 0 ? (
                <p className="text-xs text-neutral-500 py-6 text-center">
                  Aucune souscription enregistrée pour le moment.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {recentOrders.slice(0, 5).map((order) => {
                    const issuedCard = resolveOrderCard(order);
                    return (
                      <div
                        key={order.id}
                        className="p-3 rounded-xl bg-white/5 border border-white/5 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-agrandir-bold text-white truncate">
                            {order.customerName || 'Membre'}
                          </div>
                          <div className="text-[10px] text-neutral-400 truncate">
                            {order.customerEmail || order.orderReference}
                          </div>
                          <div className="text-[9px] text-neutral-500 font-mono mt-1">{order.orderReference}</div>
                        </div>
                        <div className="text-right shrink-0">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[9px] font-bold ${
                              order.paymentStatus === 'completed'
                                ? 'bg-emerald-500/20 text-emerald-400'
                                : order.paymentStatus === 'pending'
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-white/10 text-neutral-300'
                            }`}
                          >
                            {order.paymentStatus === 'completed'
                              ? 'Paiement confirmé'
                              : order.paymentStatus === 'pending'
                              ? 'Paiement en attente'
                              : order.paymentStatus}
                          </span>
                          <div className="text-[9px] text-white font-mono mt-1">
                            {issuedCard?.cardNumber || 'Carte non attribuée'}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Dernières consommations de privilèges */}
            <div className="p-6 rounded-2xl bg-[#0d0d0d] border border-white/10 space-y-4">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <div className="flex items-center gap-2">
                  <Crown className="w-4 h-4 text-white" />
                  <h3 className="font-agrandir-bold text-sm text-white uppercase">Consommations de Privilèges</h3>
                </div>
              </div>

              {redemptions.length === 0 ? (
                <p className="text-xs text-neutral-500 py-6 text-center">Aucun avantage consommé récemment.</p>
              ) : (
                <div className="space-y-2.5">
                  {redemptions.slice(0, 5).map((red) => (
                    <div
                      key={red.id}
                      className="p-3 rounded-xl bg-white/5 border border-white/5 flex items-center justify-between text-xs"
                    >
                      <div>
                        <div className="font-agrandir-bold text-white uppercase">{red.benefitName}</div>
                        <div className="text-[10px] text-neutral-400 font-mono">
                          {red.cardNumber} · {red.cardholderName}
                        </div>
                      </div>
                      <div className="text-right">
                        <span className="font-mono text-[9px] text-white">{red.redemptionReference}</span>
                        <div className="text-[9px] text-neutral-500 font-mono mt-0.5">
                          {new Date(red.redeemedAt).toLocaleDateString('fr-FR')}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* --- ONGLET 2 : MEMBRES & SOUSCRIPTIONS --- */}
      {activeSubTab === 'members' && (
        <div className="space-y-6 animate-fadeIn">
          {/* Barre de recherche et filtres */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="relative w-full sm:w-80">
              <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Rechercher (LMR-2026-..., nom, email)..."
                className="w-full bg-[#121212] border border-white/15 rounded-xl pl-9 pr-4 py-2 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-white"
              />
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              {['all', 'active', 'suspended', 'revoked'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1.5 rounded-xl text-xs uppercase font-agrandir-semibold transition-colors cursor-pointer ${
                    statusFilter === st
                      ? 'bg-white text-black font-agrandir-bold'
                      : 'bg-white/5 text-neutral-400 hover:text-white'
                  }`}
                >
                  {st === 'all' ? 'Toutes' : st}
                </button>
              ))}
            </div>
          </div>

          {/* Toutes les souscriptions, y compris celles sans carte encore attribuée */}
          <section className="rounded-2xl border border-white/10 bg-[#0c0c0c] overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-white/10 bg-white/5 px-4 py-3">
              <div>
                <h3 className="text-xs font-agrandir-bold uppercase tracking-wider text-white">
                  Souscriptions enregistrées
                </h3>
                <p className="mt-1 text-[10px] text-neutral-500">
                  Toutes les demandes d’adhésion. Attribuez directement une Black Card aux membres ayant payé.
                </p>
              </div>
              <span className="font-mono text-xs text-neutral-400">{recentOrders.length}</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-[10px] uppercase font-mono tracking-wider text-neutral-400">
                    <th className="py-3 px-4">Membre</th>
                    <th className="py-3 px-4">Référence</th>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Montant</th>
                    <th className="py-3 px-4">Paiement</th>
                    <th className="py-3 px-4">Canal</th>
                    <th className="py-3 px-4">Carte attribuée</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {recentOrders
                    .filter((order) => {
                      const q = searchQuery.toLowerCase().trim();
                      return (
                        !q ||
                        [order.customerName, order.customerEmail, order.orderReference].some((value) =>
                          String(value || '').toLowerCase().includes(q)
                        )
                      );
                    })
                    .map((order) => {
                      const issuedCard = resolveOrderCard(order);
                      const isIssuing = issuingOrderId === order.id;
                      const isConfirmingForce = confirmForceIssueOrderId === order.id;
                      return (
                        <tr key={order.id} className="hover:bg-white/5">
                          <td className="py-3 px-4">
                            <div className="font-agrandir-bold text-white">{order.customerName || 'Membre'}</div>
                            <div className="mt-1 text-[10px] text-neutral-400">
                              {order.customerEmail || 'E-mail non renseigné'}
                            </div>
                            {order.customerPhone && (
                              <div className="mt-0.5 text-[10px] text-neutral-500">{order.customerPhone}</div>
                            )}
                          </td>
                          <td className="py-3 px-4 font-mono text-[10px] text-neutral-300">
                            {order.orderReference}
                          </td>
                          <td className="py-3 px-4 text-neutral-400">
                            {order.createdAt ? new Date(order.createdAt).toLocaleDateString('fr-FR') : '—'}
                          </td>
                          <td className="py-3 px-4 font-mono text-white">
                            {Number(order.amount || 0).toLocaleString('fr-FR')} FCFA
                          </td>
                          <td className="py-3 px-4">
                            <span
                              className={`text-[9px] uppercase font-bold ${
                                order.paymentStatus === 'completed'
                                  ? 'text-emerald-400'
                                  : order.paymentStatus === 'pending'
                                  ? 'text-amber-300'
                                  : 'text-neutral-400'
                              }`}
                            >
                              {order.paymentStatus === 'completed'
                                ? 'Confirmé'
                                : order.paymentStatus === 'pending'
                                ? 'En attente'
                                : order.paymentStatus}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-[10px] text-neutral-300 uppercase">
                            {order.paymentProvider || '—'}
                          </td>
                          <td className="py-3 px-4">
                            {issuedCard ? (
                              <div className="space-y-0.5">
                                <span className="block font-mono text-[10px] text-emerald-400">
                                  {issuedCard.cardNumber}
                                </span>
                                <span className="block text-[9px] text-neutral-400">
                                  {issuedCard.chipUid ? 'NFC liée' : 'NFC non liée'}
                                </span>
                              </div>
                            ) : (
                              <span className="text-[10px] text-amber-300">Non attribuée</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              {issuedCard ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => openReaderForCard(issuedCard)}
                                    className="rounded-md border border-white/15 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-white hover:text-black cursor-pointer"
                                  >
                                    {issuedCard.chipUid ? 'Gérer NFC' : 'Lier NFC'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setSelectedCard(issuedCard)}
                                    className="rounded-md bg-white/10 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-white/20 cursor-pointer"
                                  >
                                    Fiche
                                  </button>
                                </>
                              ) : order.paymentStatus === 'completed' ? (
                                <button
                                  type="button"
                                  disabled={isIssuing}
                                  onClick={() => handleIssueCardForOrder(order, false)}
                                  className="rounded-md bg-white px-3 py-1.5 text-[10px] font-bold uppercase text-black hover:bg-neutral-200 disabled:opacity-50 cursor-pointer"
                                >
                                  {isIssuing ? 'Attribution…' : 'Attribuer la carte'}
                                </button>
                              ) : order.paymentStatus === 'pending' ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={verifyingOrderRef === order.orderReference}
                                    onClick={() => handleVerifySubscriptionPayment(order.orderReference)}
                                    className="rounded-md border border-white/15 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-white hover:text-black disabled:opacity-50 cursor-pointer"
                                  >
                                    {verifyingOrderRef === order.orderReference ? 'Vérif…' : 'Vérifier JèkoPay'}
                                  </button>
                                  {isConfirmingForce ? (
                                    <div className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        disabled={isIssuing}
                                        onClick={() => handleIssueCardForOrder(order, true)}
                                        className="rounded-md bg-emerald-400 px-2.5 py-1 text-[10px] font-bold text-black hover:bg-emerald-300 cursor-pointer"
                                      >
                                        Confirmer
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmForceIssueOrderId(null)}
                                        className="rounded-md border border-white/15 px-2 py-1 text-[10px] text-neutral-300 hover:text-white cursor-pointer"
                                      >
                                        Annuler
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmForceIssueOrderId(order.id)}
                                      className="rounded-md bg-white/10 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-white/20 cursor-pointer"
                                    >
                                      Valider &amp; émettre
                                    </button>
                                  )}
                                </>
                              ) : (
                                <span className="text-[10px] text-neutral-600">—</span>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  {recentOrders.length === 0 && (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-neutral-500">
                        Aucune souscription enregistrée.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Tableau des Membres (Cartes attribuées) */}
          <div className="rounded-2xl border border-white/10 bg-[#0c0c0c] overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-white/10 bg-white/5 px-4 py-3">
              <div>
                <h3 className="text-xs font-agrandir-bold uppercase tracking-wider text-white">
                  Cartes Black Card attribuées
                </h3>
                <p className="mt-1 text-[10px] text-neutral-500">
                  Membres disposant d’un numéro de carte actif, avec statut de liaison NFC physique.
                </p>
              </div>
              <span className="font-mono text-xs text-neutral-400">{filteredCards.length}</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/10 bg-white/[0.03] text-[10px] uppercase font-mono tracking-wider text-neutral-400">
                    <th className="py-3 px-4">#</th>
                    <th className="py-3 px-4">Numéro Permanent</th>
                    <th className="py-3 px-4">Titulaire</th>
                    <th className="py-3 px-4">Validité</th>
                    <th className="py-3 px-4">Statut</th>
                    <th className="py-3 px-4">Puce NFC</th>
                    <th className="py-3 px-4">Livraison</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {filteredCards.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-neutral-500">
                        Aucune carte trouvée pour cette recherche.
                      </td>
                    </tr>
                  ) : (
                    filteredCards.map((c) => (
                      <tr key={c.id} className="hover:bg-white/5 transition-colors">
                        <td className="py-3 px-4 font-mono text-neutral-500">#{c.cardSequence}</td>
                        <td className="py-3 px-4 font-mono font-bold text-white">{c.cardNumber}</td>
                        <td className="py-3 px-4">
                          <div className="font-agrandir-bold text-white">{c.cardholderName}</div>
                          <div className="text-[10px] text-neutral-400 font-mono">{c.cardholderEmail}</div>
                        </td>
                        <td className="py-3 px-4 font-mono text-neutral-300">
                          {c.expiresAt ? new Date(c.expiresAt).toLocaleDateString('fr-FR') : '—'}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[9px] font-agrandir-bold uppercase tracking-wider ${
                              c.cardStatus === 'active'
                                ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                                : c.cardStatus === 'suspended'
                                ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                                : 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
                            }`}
                          >
                            {c.cardStatus}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          {c.chipUid ? (
                            <div className="space-y-0.5">
                              <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-400">
                                <Radio className="w-3 h-3" />
                                Liée
                              </span>
                              <span className="block font-mono text-[9px] text-neutral-500">
                                {String(c.chipUid).slice(0, 14)}…
                              </span>
                            </div>
                          ) : (
                            <span className="text-[10px] text-neutral-500">Non liée</span>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <span className="text-[10px] text-neutral-300 font-mono uppercase">
                            {String(c.physicalCardStatus || 'in_production').replace('_', ' ')}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openReaderForCard(c)}
                              className="px-2.5 py-1.5 rounded-lg border border-white/15 hover:bg-white hover:text-black text-[10px] font-semibold uppercase tracking-wider text-white transition-all cursor-pointer"
                            >
                              NFC
                            </button>
                            <button
                              type="button"
                              onClick={() => setSelectedCard(c)}
                              className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-neutral-200 hover:text-black font-agrandir-bold text-xs uppercase tracking-wider text-white transition-all cursor-pointer"
                            >
                              Gérer
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* --- ONGLET 3 : LECTEUR NFC & CARTES PHYSIQUES --- */}
      {activeSubTab === 'reader' && (
        <div className="space-y-6 animate-fadeIn">
          {/* Honesty / Technical Note */}
          <div className="rounded-2xl border border-white/15 bg-[#0d0d0d] p-4 sm:p-5 flex items-start gap-3">
            <Info className="w-5 h-5 text-white shrink-0 mt-0.5" />
            <div className="space-y-1 text-xs text-neutral-300 leading-relaxed">
              <p className="font-semibold text-white">
                Fonctionnement réel du lecteur de cartes NFC / RFID dans le navigateur
              </p>
              <p>
                • <strong>Sur ordinateur (Windows / Mac)</strong> : branchez un lecteur de cartes NFC/RFID USB 13.56 MHz en mode clavier (HID). Cliquez dans le champ ci-dessous puis posez la carte : le lecteur envoie l’identifiant unique (UID) automatiquement.
              </p>
              <p>
                • <strong>Sur smartphone Android (Chrome)</strong> : utilisez le capteur NFC intégré via Web NFC. (Apple iOS/Safari n’autorise pas encore la lecture NFC depuis un site web.)
              </p>
              <p className="text-neutral-400">
                L’UID lu est converti côté serveur en empreinte sécurisée SHA-256 pour reconnaître la carte physique et la lier au compte membre. L’authentification cryptographique propriétaire NXP DESFire SAM AV3 nécessite quant à elle un logiciel natif dédié au matériel.
              </p>
            </div>
          </div>

          {/* Two Hardware Modes */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Mode 1 : Lecteur USB HID / Saisie UID */}
            <div className="rounded-2xl border border-white/10 bg-[#0d0d0d] p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center text-white">
                    <Usb className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-agrandir-bold uppercase text-white">
                      Lecteur USB (Ordinateur / OTG)
                    </h3>
                    <p className="text-[11px] text-neutral-400">
                      Compatible lecteurs 13.56 MHz HID / RFID USB ou saisie manuelle
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => usbInputRef.current?.focus()}
                  className="text-[10px] uppercase font-semibold px-2.5 py-1 rounded-md border border-white/15 text-neutral-200 hover:bg-white hover:text-black cursor-pointer"
                >
                  Activer focus
                </button>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleLookupNfc(readerInput, 'usb_hid');
                }}
                className="space-y-3"
              >
                <label className="block text-[11px] text-neutral-300">
                  Posez une carte sur le lecteur USB (l’identifiant s’inscrit et se valide tout seul) :
                </label>
                <div className="flex gap-2">
                  <input
                    ref={usbInputRef}
                    type="text"
                    value={readerInput}
                    onChange={(e) => setReaderInput(e.target.value)}
                    placeholder="En attente de lecture USB ou saisir UID (ex: 04:A2:8F...)"
                    autoComplete="off"
                    className="flex-1 bg-[#141414] border border-white/20 rounded-xl px-3.5 py-2.5 text-xs font-mono text-white placeholder-neutral-500 focus:outline-none focus:border-white"
                  />
                  <button
                    type="submit"
                    disabled={lookupLoading || !readerInput.trim()}
                    className="px-4 py-2.5 rounded-xl bg-white text-black text-xs font-bold uppercase hover:bg-neutral-200 disabled:opacity-40 cursor-pointer shrink-0"
                  >
                    {lookupLoading ? 'Lecture…' : 'Identifier'}
                  </button>
                </div>
              </form>
            </div>

            {/* Mode 2 : Capteur Web NFC Natif (Chrome Android) */}
            <div className="rounded-2xl border border-white/10 bg-[#0d0d0d] p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center text-white">
                    <Smartphone className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-agrandir-bold uppercase text-white">
                      Capteur NFC Téléphone (Web NFC)
                    </h3>
                    <p className="text-[11px] text-neutral-400">
                      Lecture directe sans fil sur Chrome Android
                    </p>
                  </div>
                </div>
                <span
                  className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded-full border ${
                    webNfcSupported
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                      : 'border-white/15 bg-white/5 text-neutral-400'
                  }`}
                >
                  {webNfcSupported ? 'Disponible' : 'Non supporté ici'}
                </span>
              </div>

              {webNfcSupported ? (
                <div className="space-y-3">
                  <button
                    type="button"
                    onClick={handleToggleWebNfc}
                    className={`w-full py-3 px-4 rounded-xl text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 transition cursor-pointer ${
                      isWebNfcListening
                        ? 'bg-emerald-400 text-black hover:bg-emerald-300'
                        : 'bg-white text-black hover:bg-neutral-200'
                    }`}
                  >
                    <Radio className={`w-4 h-4 ${isWebNfcListening ? 'animate-pulse' : ''}`} />
                    <span>
                      {isWebNfcListening
                        ? 'Écoute NFC active — approchez la carte (cliquer pour arrêter)'
                        : 'Démarrer la lecture NFC du téléphone'}
                    </span>
                  </button>
                </div>
              ) : (
                <p className="text-xs text-neutral-400 leading-relaxed">
                  Ce navigateur ne dispose pas de l’API Web NFC (ordinateur ou iPhone/Safari). Utilisez le{' '}
                  <strong className="text-white">Lecteur USB</strong> ci-contre sur ordinateur, ou ouvrez cet espace dans{' '}
                  <strong className="text-white">Chrome sur Android</strong>.
                </p>
              )}

              {webNfcError && (
                <p className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg p-2.5">
                  {webNfcError}
                </p>
              )}
            </div>
          </div>

          {/* Result Panel & Member Association */}
          {lookupResult && (
            <div className="rounded-2xl border border-white/20 bg-[#101010] p-5 sm:p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-4">
                <div>
                  <span className="text-[10px] font-mono uppercase tracking-widest text-neutral-400">
                    Résultat de lecture ({lastScanSource === 'web_nfc' ? 'Web NFC' : 'Lecteur USB / Manuel'})
                  </span>
                  <h3 className="text-base font-agrandir-bold text-white mt-1">
                    {lookupResult.found && lookupResult.card
                      ? `Carte reconnue : ${lookupResult.card.cardholderName}`
                      : 'Carte physique vierge (non liée à un compte)'}
                  </h3>
                  <p className="text-[11px] font-mono text-neutral-400 mt-0.5">
                    Empreinte serveur : {lookupResult.chipReference}
                  </p>
                </div>
                <span
                  className={`px-3 py-1 rounded-full text-[10px] font-bold uppercase border self-start ${
                    lookupResult.found
                      ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
                      : 'border-amber-500/30 bg-amber-500/15 text-amber-200'
                  }`}
                >
                  {lookupResult.found ? 'Déjà associée' : 'Prête à lier'}
                </span>
              </div>

              {lookupResult.found && lookupResult.card ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div className="p-3 rounded-xl bg-white/5 border border-white/10">
                      <span className="text-[10px] text-neutral-400 block">Titulaire</span>
                      <strong className="text-white">{lookupResult.card.cardholderName}</strong>
                      <span className="block text-[10px] text-neutral-400 font-mono">
                        {lookupResult.card.cardholderEmail}
                      </span>
                    </div>
                    <div className="p-3 rounded-xl bg-white/5 border border-white/10">
                      <span className="text-[10px] text-neutral-400 block">Numéro Black Card</span>
                      <strong className="font-mono text-white">{lookupResult.card.cardNumber}</strong>
                      <span className="block text-[10px] text-emerald-400 uppercase">
                        Statut : {lookupResult.card.cardStatus}
                      </span>
                    </div>
                    <div className="p-3 rounded-xl bg-white/5 border border-white/10">
                      <span className="text-[10px] text-neutral-400 block">Type de puce</span>
                      <strong className="font-mono text-white">
                        {lookupResult.credential?.chipType || lookupResult.card.chipType || 'NFC_UID'}
                      </strong>
                      <span className="block text-[10px] text-neutral-400">
                        {lookupResult.credential?.enrolledAt
                          ? `Liée le ${new Date(lookupResult.credential.enrolledAt).toLocaleDateString('fr-FR')}`
                          : 'Active'}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setSelectedCard(lookupResult.card || null)}
                      className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold text-white cursor-pointer"
                    >
                      Ouvrir la fiche membre
                    </button>
                    {confirmRevokeKey === (lookupResult.credential?.id || lookupResult.card.id) ? (
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          disabled={Boolean(revokingChipKey)}
                          onClick={() =>
                            handleRevokeNfc({
                              credentialId: lookupResult.credential?.id,
                              cardId: lookupResult.card?.id,
                              key: lookupResult.credential?.id || lookupResult.card!.id,
                            })
                          }
                          className="px-4 py-2 rounded-xl bg-rose-500 text-white text-xs font-bold hover:bg-rose-400 cursor-pointer"
                        >
                          Confirmer la dissociation
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmRevokeKey(null)}
                          className="px-3 py-2 rounded-xl border border-white/15 text-xs text-neutral-300 cursor-pointer"
                        >
                          Annuler
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmRevokeKey(lookupResult.credential?.id || lookupResult.card!.id)
                        }
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-rose-500/40 text-rose-300 hover:bg-rose-500/20 text-xs font-semibold cursor-pointer"
                      >
                        <Unlink className="w-3.5 h-3.5" />
                        Dissocier cette puce NFC
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-[11px] uppercase tracking-wider text-neutral-400 mb-1.5">
                        Compte membre Black Card à lier
                      </label>
                      <select
                        value={selectedMemberCardId}
                        onChange={(e) => {
                          const nextId = e.target.value;
                          setSelectedMemberCardId(nextId);
                          const target = cards.find((c) => c.id === nextId);
                          setReplaceExistingChip(Boolean(target?.chipUid));
                        }}
                        className="w-full bg-[#161616] border border-white/20 rounded-xl px-3 py-2.5 text-xs text-white focus:outline-none focus:border-white"
                      >
                        <option value="">— Sélectionner un membre —</option>
                        {cards
                          .filter((c) => c.cardStatus === 'active')
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.cardholderName} ({c.cardNumber}) · {c.chipUid ? 'NFC déjà liée' : 'Sans NFC'}
                            </option>
                          ))}
                      </select>
                      {cards.filter((c) => c.cardStatus === 'active').length === 0 && (
                        <p className="mt-1.5 text-[11px] text-amber-300">
                          Aucun membre n’a encore de carte active. Attribuez d’abord la carte dans « Membres &amp; Souscriptions ».
                        </p>
                      )}
                    </div>

                    <div>
                      <label className="block text-[11px] uppercase tracking-wider text-neutral-400 mb-1.5">
                        Type de carte physique / lecteur
                      </label>
                      <select
                        value={selectedChipType}
                        onChange={(e) => setSelectedChipType(e.target.value)}
                        className="w-full bg-[#161616] border border-white/20 rounded-xl px-3 py-2.5 text-xs text-white focus:outline-none focus:border-white"
                      >
                        {CHIP_TYPE_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {selectedMemberForLink?.chipUid && (
                    <label className="flex items-center gap-2 text-xs text-amber-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={replaceExistingChip}
                        onChange={(e) => setReplaceExistingChip(e.target.checked)}
                        className="rounded border-white/30"
                      />
                      <span>
                        Ce membre a déjà une carte NFC liée : révoquer l’ancienne puce et la remplacer par celle-ci.
                      </span>
                    </label>
                  )}

                  <button
                    type="button"
                    disabled={linkingChip || !selectedMemberCardId}
                    onClick={handleAssociateNfc}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white text-black text-xs font-bold uppercase tracking-wider hover:bg-neutral-200 disabled:opacity-40 cursor-pointer"
                  >
                    <Link2 className="w-4 h-4" />
                    <span>{linkingChip ? 'Liaison en cours…' : 'Lier cette carte physique au compte'}</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Table des cartes physiques actuellement liées */}
          <div className="rounded-2xl border border-white/10 bg-[#0c0c0c] overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-white/10 bg-white/5 px-4 py-3">
              <div>
                <h3 className="text-xs font-agrandir-bold uppercase tracking-wider text-white">
                  Cartes physiques NFC actuellement liées
                </h3>
                <p className="mt-1 text-[10px] text-neutral-500">
                  Liste synchronisée en base de données des cartes physiques actives reconnues par les scanners.
                </p>
              </div>
              <span className="font-mono text-xs text-neutral-400">
                {cards.filter((c) => Boolean(c.chipUid)).length}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-[10px] uppercase font-mono tracking-wider text-neutral-400">
                    <th className="py-3 px-4">Membre</th>
                    <th className="py-3 px-4">Numéro Black Card</th>
                    <th className="py-3 px-4">Type</th>
                    <th className="py-3 px-4">Empreinte NFC (SHA-256)</th>
                    <th className="py-3 px-4">Date de liaison</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {cards.filter((c) => Boolean(c.chipUid)).length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-neutral-500">
                        Aucune carte physique NFC liée pour le moment. Scannez une carte ci-dessus pour l’associer à un membre.
                      </td>
                    </tr>
                  ) : (
                    cards
                      .filter((c) => Boolean(c.chipUid))
                      .map((c) => {
                        const rowKey = c.chipCredentialId || c.id;
                        const matchingCred = nfcCredentials.find((cr) => cr.cardId === c.id);
                        return (
                          <tr key={c.id} className="hover:bg-white/5">
                            <td className="py-3 px-4">
                              <div className="font-agrandir-bold text-white">{c.cardholderName}</div>
                              <div className="text-[10px] text-neutral-400 font-mono">{c.cardholderEmail}</div>
                            </td>
                            <td className="py-3 px-4 font-mono text-white">{c.cardNumber}</td>
                            <td className="py-3 px-4 font-mono text-[10px] text-neutral-300">
                              {c.chipType || matchingCred?.chipType || 'NFC_UID'}
                            </td>
                            <td className="py-3 px-4 font-mono text-[10px] text-neutral-400">
                              {String(c.chipUid).slice(0, 22)}…
                            </td>
                            <td className="py-3 px-4 text-neutral-400">
                              {c.chipEncodedAt
                                ? new Date(c.chipEncodedAt).toLocaleDateString('fr-FR')
                                : '—'}
                            </td>
                            <td className="py-3 px-4 text-right">
                              {confirmRevokeKey === rowKey ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={revokingChipKey === rowKey}
                                    onClick={() =>
                                      handleRevokeNfc({
                                        credentialId: c.chipCredentialId || matchingCred?.id,
                                        cardId: c.id,
                                        key: rowKey,
                                      })
                                    }
                                    className="rounded-md bg-rose-500 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-rose-400 cursor-pointer"
                                  >
                                    Confirmer
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmRevokeKey(null)}
                                    className="rounded-md border border-white/15 px-2 py-1 text-[10px] text-neutral-300 cursor-pointer"
                                  >
                                    Annuler
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmRevokeKey(rowKey)}
                                  className="rounded-md border border-rose-500/30 px-2.5 py-1 text-[10px] font-semibold text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                                >
                                  Dissocier
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* --- ONGLET 4 : ÉDITIONS & FORMULES --- */}
      {activeSubTab === 'editions' && (
        <div className="space-y-6 animate-fadeIn">
          <div className="p-6 rounded-2xl bg-[#0c0c0c] border border-white/10 space-y-4">
            <div className="flex items-center justify-between border-b border-white/10 pb-4">
              <div>
                <span className="text-[10px] font-agrandir-bold tracking-widest text-white uppercase">
                  ÉDITION COMMERCIALE EN COURS
                </span>
                <h3 className="text-xl font-agrandir-extrabold uppercase text-white mt-1">
                  {edition?.name || 'LUMAREEL FOUNDERS EDITION'}
                </h3>
              </div>
              <span className="px-3 py-1 rounded-full text-xs font-bold uppercase bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                {edition?.status?.toUpperCase() || 'ACTIVE'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div className="p-4 rounded-xl bg-white/5 border border-white/10">
                <span className="text-neutral-400 block mb-1">Code Édition</span>
                <strong className="font-mono text-white text-sm">{edition?.editionCode || 'FOUNDERS_2026'}</strong>
              </div>
              <div className="p-4 rounded-xl bg-white/5 border border-white/10">
                <span className="text-neutral-400 block mb-1">Quota Strict</span>
                <strong className="font-mono text-white text-sm">{edition?.quota || 100} membres max</strong>
              </div>
              <div className="p-4 rounded-xl bg-white/5 border border-white/10">
                <span className="text-neutral-400 block mb-1">Cartes Émises</span>
                <strong className="font-mono text-white text-sm">
                  {stats?.allocated ?? edition?.allocatedCount ?? 0} / {edition?.quota || 100}
                </strong>
              </div>
            </div>
          </div>

          {/* Formules Tarifaires */}
          <div className="space-y-4">
            <h3 className="text-sm font-agrandir-bold uppercase text-white tracking-wider">
              Formules Tarifaires Associées
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {plans.map((p) => {
                const draft = planDrafts[p.id] || { price: String(p.price), currency: p.currency || 'FCFA' };
                const isSaving = savingPlanId === p.id;
                return (
                  <div key={p.id} className="p-5 rounded-2xl bg-[#0e0e0e] border border-white/10 space-y-4">
                    <div className="flex justify-between items-center gap-3">
                      <h4 className="font-agrandir-bold text-white uppercase">{p.name}</h4>
                      <span className="font-mono text-sm font-bold text-white shrink-0">
                        {p.price.toLocaleString('fr-FR')} {p.currency}
                      </span>
                    </div>
                    <p className="text-xs text-neutral-400 font-light">{p.description}</p>

                    <div className="p-3.5 rounded-xl bg-black/70 border border-white/10 space-y-3">
                      <span className="block text-[10px] uppercase tracking-widest text-neutral-400">
                        Administrer le tarif Black Card
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <div className="sm:col-span-2">
                          <label className="block text-[10px] text-neutral-500 mb-1">Prix</label>
                          <input
                            type="number"
                            min={1}
                            step={1}
                            value={draft.price}
                            onChange={(e) =>
                              setPlanDrafts((prev) => ({
                                ...prev,
                                [p.id]: { ...draft, price: e.target.value },
                              }))
                            }
                            className="w-full bg-[#161616] border border-white/15 rounded-lg px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-white/40"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-neutral-500 mb-1">Devise</label>
                          <input
                            type="text"
                            value={draft.currency}
                            onChange={(e) =>
                              setPlanDrafts((prev) => ({
                                ...prev,
                                [p.id]: { ...draft, currency: e.target.value },
                              }))
                            }
                            className="w-full bg-[#161616] border border-white/15 rounded-lg px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-white/40"
                          />
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => handleSavePlanPrice(p)}
                        className="w-full py-2.5 px-4 rounded-lg bg-white text-black text-xs font-agrandir-bold uppercase tracking-wider hover:bg-neutral-200 transition-colors disabled:opacity-50 cursor-pointer"
                      >
                        {isSaving ? 'Enregistrement...' : 'Enregistrer le tarif'}
                      </button>
                    </div>

                    <div className="border-t border-white/10 pt-2 flex justify-between text-[11px] text-neutral-500 font-mono">
                      <span>Durée : {p.durationMonths} mois</span>
                      <span>Carte physique incluse</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* --- ONGLET 5 : CATALOGUE DES AVANTAGES --- */}
      {activeSubTab === 'benefits' && (
        <div className="space-y-6 animate-fadeIn">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {benefits.map((b) => (
              <div
                key={b.id}
                className="p-5 rounded-2xl bg-[#0c0c0c] border border-white/10 space-y-3 flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[9px] font-agrandir-bold uppercase px-2 py-0.5 rounded-full bg-white/15 text-white border border-white/30">
                      {b.benefitType.replace('_', ' ').toUpperCase()}
                    </span>
                    <span className="text-[10px] font-mono text-neutral-400">
                      Limite : {b.perMemberLimit} / membre
                    </span>
                  </div>
                  <h4 className="font-agrandir-bold text-sm text-white uppercase">{b.name}</h4>
                  <p className="text-xs text-neutral-400 font-light leading-relaxed mt-1">{b.description}</p>
                </div>

                <div className="border-t border-white/10 pt-2 flex justify-between items-center text-[10px] text-neutral-500 font-mono">
                  <span>Consommations globales : {b.currentRedemptions}</span>
                  <span className="text-emerald-400">Actif</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* MODAL GESTION DÉTAILLÉE D'UNE CARTE */}
      {selectedCard && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md">
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-[#0e0e0e] border border-white/20 rounded-3xl p-6 sm:p-8 space-y-6 shadow-2xl relative">
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <div>
                <span className="text-[10px] font-agrandir-bold tracking-widest text-white uppercase">
                  GESTION DE CARTE
                </span>
                <h3 className="text-xl font-agrandir-extrabold text-white uppercase mt-0.5">
                  {selectedCard.cardNumber}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCard(null)}
                className="w-8 h-8 rounded-full bg-white/10 text-white hover:bg-white/20 flex items-center justify-center cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Infos Titulaire */}
            <div className="p-4 rounded-xl bg-white/5 border border-white/10 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-neutral-400">Titulaire :</span>
                <strong className="text-white">{selectedCard.cardholderName}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-400">Email :</span>
                <span className="font-mono text-neutral-300">{selectedCard.cardholderEmail}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-400">Statut actuel :</span>
                <span className="font-bold text-white uppercase">{selectedCard.cardStatus}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-400">Statut physique :</span>
                <span className="font-mono text-neutral-300 uppercase">{selectedCard.physicalCardStatus}</span>
              </div>
              <div className="flex justify-between items-center pt-1 border-t border-white/10">
                <span className="text-neutral-400">Carte physique NFC :</span>
                {selectedCard.chipUid ? (
                  <span className="inline-flex items-center gap-1 font-mono text-emerald-400">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Liée ({selectedCard.chipType || 'NFC_UID'})
                  </span>
                ) : (
                  <span className="text-neutral-500">Non liée</span>
                )}
              </div>
            </div>

            {/* Action rapide NFC */}
            <div className="flex flex-wrap items-center justify-between gap-2 p-3.5 rounded-xl bg-white/[0.03] border border-white/10">
              <span className="text-[11px] text-neutral-300">
                {selectedCard.chipUid ? 'Puce physique associée à ce compte' : 'Associer une carte NFC physique'}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => openReaderForCard(selectedCard)}
                  className="px-3 py-1.5 rounded-lg bg-white text-black text-[11px] font-bold uppercase cursor-pointer hover:bg-neutral-200"
                >
                  {selectedCard.chipUid ? 'Remplacer via lecteur' : 'Lier via lecteur'}
                </button>
                {selectedCard.chipUid && (
                  <button
                    type="button"
                    disabled={Boolean(revokingChipKey)}
                    onClick={() =>
                      handleRevokeNfc({
                        credentialId: selectedCard.chipCredentialId || undefined,
                        cardId: selectedCard.id,
                        key: selectedCard.id,
                      })
                    }
                    className="px-3 py-1.5 rounded-lg border border-rose-500/40 text-rose-300 text-[11px] font-semibold hover:bg-rose-500/20 cursor-pointer"
                  >
                    Dissocier
                  </button>
                )}
              </div>
            </div>

            {/* Changement de statut */}
            <div className="space-y-3">
              <label className="block text-[10px] uppercase font-agrandir-bold text-neutral-400">
                Changer le statut du membership :
              </label>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => handleUpdateCardStatus(selectedCard.id, 'active')}
                  className="py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-400 font-agrandir-bold text-xs uppercase cursor-pointer"
                >
                  Activer
                </button>
                <button
                  type="button"
                  onClick={() => handleUpdateCardStatus(selectedCard.id, 'suspended')}
                  className="py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-400 font-agrandir-bold text-xs uppercase cursor-pointer"
                >
                  Suspendre
                </button>
                <button
                  type="button"
                  onClick={() => handleUpdateCardStatus(selectedCard.id, 'revoked')}
                  className="py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-400 font-agrandir-bold text-xs uppercase cursor-pointer"
                >
                  Révoquer
                </button>
              </div>
            </div>

            {/* Suivi Carte Physique */}
            <div className="space-y-2 pt-2 border-t border-white/10">
              <label className="block text-[10px] uppercase font-agrandir-bold text-neutral-400">
                Mettre à jour la fabrication / expédition physique :
              </label>
              <input
                type="text"
                value={physicalTrackingInput}
                onChange={(e) => setPhysicalTrackingInput(e.target.value)}
                placeholder="Numéro de suivi coursier / transporteur..."
                className="w-full bg-[#161616] border border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder-neutral-500 focus:outline-none"
              />
              <div className="grid grid-cols-3 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleUpdatePhysicalStatus(selectedCard.id, 'in_production')}
                  className="py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-neutral-300 text-[10px] font-bold uppercase cursor-pointer"
                >
                  En Fabrication
                </button>
                <button
                  type="button"
                  onClick={() => handleUpdatePhysicalStatus(selectedCard.id, 'shipped')}
                  className="py-1.5 rounded-lg bg-blue-500/20 hover:bg-blue-500/30 text-blue-400 text-[10px] font-bold uppercase cursor-pointer"
                >
                  Expédiée
                </button>
                <button
                  type="button"
                  onClick={() => handleUpdatePhysicalStatus(selectedCard.id, 'delivered')}
                  className="py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-400 text-[10px] font-bold uppercase cursor-pointer"
                >
                  Livrée
                </button>
              </div>
            </div>

            {/* Rotation du jeton QR */}
            <div className="pt-2 border-t border-white/10 flex justify-between items-center">
              <span className="text-[11px] text-neutral-400">En cas de compromission :</span>
              <button
                type="button"
                onClick={() => handleRotateQrToken(selectedCard.id)}
                className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-agrandir-semibold uppercase cursor-pointer"
              >
                Régénérer jeton QR
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

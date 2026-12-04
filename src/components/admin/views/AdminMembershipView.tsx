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
  Link2,
  Unlink,
  UserPlus,
  ShieldCheck,
  Info,
  Package,
  Plus,
  Activity,
  Lock,
  Unlock,
} from 'lucide-react';
import {
  PriceAuditEntry,
  computePriceDeltaPercent,
  isValidPriceChangeReason,
  preventNumberInputArrowStep,
  preventNumberInputScroll,
  validateRegulatedPrice,
} from '../../../utils/priceRegulation';

type AdminMembershipSubTab = 'overview' | 'members' | 'reader' | 'editions' | 'benefits';

interface RegisteredUserSummary {
  id: string;
  email: string;
  name: string;
  phone?: string;
  role?: string;
  createdAt?: string | null;
  hasCard: boolean;
  cardId?: string | null;
  cardNumber?: string | null;
}

interface PhysicalStockItem {
  id: string;
  manufacturerSerial: string;
  batchReference?: string;
  chipType: string;
  chipReference?: string;
  stockStatus: 'received' | 'verified' | 'ready' | 'shipped' | 'delivered' | 'blocked';
  membershipCardId?: string | null;
  notes?: string;
  receivedAt?: string;
  updatedAt?: string;
}

interface MembershipAuditEvent {
  id: string;
  eventType: string;
  cardId?: string | null;
  actorId?: string;
  payload?: Record<string, any>;
  createdAt: string;
}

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
  { value: 'USB_HID_RFID', label: 'Lecteur USB RFID / HID 13.56 MHz' },
  { value: 'NFC_UID', label: 'Puce 13.56 MHz standard (UID)' },
  { value: 'NTAG_215', label: 'NTAG 215' },
  { value: 'NTAG_216', label: 'NTAG 216' },
  { value: 'MIFARE_CLASSIC', label: 'MIFARE Classic' },
  { value: 'MIFARE_DESFIRE_EV3', label: 'MIFARE DESFire EV3 (UID)' },
];

const STOCK_STATUS_OPTIONS: Array<{ value: PhysicalStockItem['stockStatus']; label: string }> = [
  { value: 'received', label: 'Reçue (Stock)' },
  { value: 'verified', label: 'Vérifiée' },
  { value: 'ready', label: 'Prête / Associée' },
  { value: 'shipped', label: 'Expédiée' },
  { value: 'delivered', label: 'Livrée' },
  { value: 'blocked', label: 'Bloquée' },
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
  const [registeredUsers, setRegisteredUsers] = useState<RegisteredUserSummary[]>([]);
  const [physicalStock, setPhysicalStock] = useState<PhysicalStockItem[]>([]);
  const [recentEvents, setRecentEvents] = useState<MembershipAuditEvent[]>([]);

  // Search & Filter
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [linkingFilter, setLinkingFilter] = useState<'all' | 'pending_link' | 'linked'>('all');
  const [fullViewMode, setFullViewMode] = useState<null | 'orders' | 'members' | 'cards' | 'stock'>(null);

  // Direct LUMARÉEL Black Card issuance state
  const [showDirectIssueForm, setShowDirectIssueForm] = useState(false);
  const [directIssueUserId, setDirectIssueUserId] = useState('');
  const [directIssueEmail, setDirectIssueEmail] = useState('');
  const [directIssueName, setDirectIssueName] = useState('');
  const [issuingDirectKey, setIssuingDirectKey] = useState<string | null>(null);

  // Selected card detail modal
  const [selectedCard, setSelectedCard] = useState<MembershipCard | null>(null);
  const [actionReason, setActionReason] = useState('');
  const [physicalTrackingInput, setPhysicalTrackingInput] = useState('');
  const [planDrafts, setPlanDrafts] = useState<Record<string, { price: string; currency: string }>>({});
  const [unlockedPlanIds, setUnlockedPlanIds] = useState<Record<string, boolean>>({});
  const [planReasons, setPlanReasons] = useState<Record<string, string>>({});
  const [planConfirmed, setPlanConfirmed] = useState<Record<string, boolean>>({});
  const [priceAuditLogs, setPriceAuditLogs] = useState<PriceAuditEntry[]>([]);
  const [savingPlanId, setSavingPlanId] = useState<string | null>(null);
  const [verifyingOrderRef, setVerifyingOrderRef] = useState<string | null>(null);
  const [issuingOrderId, setIssuingOrderId] = useState<string | null>(null);
  const [confirmForceIssueOrderId, setConfirmForceIssueOrderId] = useState<string | null>(null);

  // Real USB HID Card Reader state (Phone Web NFC intentionally removed)
  const [readerInput, setReaderInput] = useState('');
  const [lastScannedRaw, setLastScannedRaw] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupResult, setLookupResult] = useState<NfcLookupResponse | null>(null);
  const [selectedMemberCardId, setSelectedMemberCardId] = useState('');
  const [selectedChipType, setSelectedChipType] = useState('USB_HID_RFID');
  const [replaceExistingChip, setReplaceExistingChip] = useState(false);
  const [linkingChip, setLinkingChip] = useState(false);
  const [revokingChipKey, setRevokingChipKey] = useState<string | null>(null);
  const [confirmRevokeKey, setConfirmRevokeKey] = useState<string | null>(null);
  const usbInputRef = useRef<HTMLInputElement | null>(null);

  // Physical card stock form & row actions
  const [stockSerialInput, setStockSerialInput] = useState('');
  const [stockBatchInput, setStockBatchInput] = useState('');
  const [stockUidInput, setStockUidInput] = useState('');
  const [stockChipType, setStockChipType] = useState('USB_HID_RFID');
  const [addingStock, setAddingStock] = useState(false);
  const [stockCardSelection, setStockCardSelection] = useState<Record<string, string>>({});
  const [busyStockId, setBusyStockId] = useState<string | null>(null);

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
        setRegisteredUsers(ovData.registeredUsers || []);
        setPhysicalStock(ovData.physicalStock || []);
        setRecentEvents(ovData.recentEvents || []);
        setCards(ovData.cards || []);
      }

      if (cardsRes.ok && cardsData?.success && (!ovData?.cards || ovData.cards.length === 0)) {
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
      try {
        const auditRes = await fetch('/api/admin/price-audit', {
          credentials: 'include',
          headers: authHeaders,
        });
        const auditData = await auditRes.json().catch(() => null);
        if (auditRes.ok && auditData?.success && Array.isArray(auditData.logs)) {
          setPriceAuditLogs(auditData.logs);
        }
      } catch {
        // non-blocking audit log fetch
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
    const check = validateRegulatedPrice(draft?.price);
    if (!check.valid) {
      showToast(check.error || 'Veuillez saisir un tarif valide (500 à 5 000 000 FCFA).', 'error');
      return;
    }
    const parsedPrice = check.normalizedPrice;
    const priceChanged = parsedPrice !== Math.round(Number(plan.price || 0));
    const reason = (planReasons[plan.id] || '').trim();
    if (priceChanged) {
      if (!unlockedPlanIds[plan.id]) {
        showToast('Déverrouillez d’abord la modification tarifaire.', 'error');
        return;
      }
      if (!isValidPriceChangeReason(reason)) {
        showToast('Un motif explicite (minimum 5 caractères) est obligatoire.', 'error');
        return;
      }
      if (!planConfirmed[plan.id]) {
        showToast('Veuillez confirmer la modification du tarif avant d’enregistrer.', 'error');
        return;
      }
    }
    const nextCurrency = (draft?.currency || plan.currency || 'FCFA').trim() || 'FCFA';
    try {
      setSavingPlanId(plan.id);
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' }, { requireAdminKey: true });
      const res = await fetch(`/api/membership/plans/${encodeURIComponent(plan.id)}`, {
        method: 'PUT',
        credentials: 'include',
        headers,
        body: JSON.stringify({
          price: parsedPrice,
          currency: nextCurrency,
          priceChangeAuthorized: priceChanged,
          priceChangeReason: priceChanged ? reason : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Erreur lors de la mise à jour du tarif.');
      setUnlockedPlanIds((prev) => ({ ...prev, [plan.id]: false }));
      setPlanReasons((prev) => ({ ...prev, [plan.id]: '' }));
      setPlanConfirmed((prev) => ({ ...prev, [plan.id]: false }));
      emitStoreSync('membership');
      emitStoreSync('cms_black_card');
      showToast(
        `Tarif Black Card mis à jour et audité : ${parsedPrice.toLocaleString('fr-FR')} ${nextCurrency}`,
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

  // --- DIRECT BLACK CARD ATTRIBUTION TO ANY MEMBER ---
  const handleIssueDirectCard = async (payload: {
    userId?: string;
    email?: string;
    name?: string;
    phone?: string;
    key: string;
  }) => {
    try {
      setIssuingDirectKey(payload.key);
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' }, { requireAdminKey: true });
      const res = await fetch('/api/membership/admin/cards/issue-direct', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({
          userId: payload.userId || undefined,
          email: payload.email || undefined,
          name: payload.name || undefined,
          phone: payload.phone || undefined,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Impossible d’attribuer la Black Card à ce membre.');
      }
      emitStoreSync('membership');
      showToast(
        data.alreadyExisted
          ? `Ce membre possède déjà la Black Card ${data.card?.cardNumber}`
          : `Black Card ${data.card?.cardNumber} attribuée et activée.`,
        'success'
      );
      setDirectIssueUserId('');
      setDirectIssueEmail('');
      setDirectIssueName('');
      setShowDirectIssueForm(false);
      await fetchDashboardData(true);
    } catch (err: any) {
      showToast(err?.message || 'Attribution directe impossible.', 'error');
    } finally {
      setIssuingDirectKey(null);
    }
  };

  // --- REAL USB HID CARD READER & LINKING ---
  const handleLookupCardReader = async (rawValue: string) => {
    const cleaned = rawValue.trim();
    if (!cleaned) {
      showToast('Aucun identifiant détecté. Posez une carte sur le lecteur USB ou saisissez son UID.', 'error');
      return;
    }
    try {
      setLookupLoading(true);
      setLastScannedRaw(cleaned);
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
        showToast('Carte physique lue et vierge — vous pouvez la lier à un membre ci-dessous.', 'info');
      }
    } catch (err: any) {
      showToast(err?.message || 'Erreur lors de la lecture de la carte.', 'error');
    } finally {
      setLookupLoading(false);
    }
  };

  const handleAssociateCardChip = async () => {
    if (!lastScannedRaw) {
      showToast('Scannez d’abord une carte physique avec le lecteur USB.', 'error');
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
      showToast(`Carte physique liée avec succès au compte ${data.card?.cardholderName || ''}.`, 'success');
      setReplaceExistingChip(false);
      await fetchDashboardData(true);
      await handleLookupCardReader(lastScannedRaw);
    } catch (err: any) {
      showToast(err?.message || 'Erreur lors de la liaison de la carte physique.', 'error');
    } finally {
      setLinkingChip(false);
    }
  };

  const handleRevokeCardChip = async (params: { credentialId?: string; cardId?: string; key: string }) => {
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
        throw new Error(data.error || 'Impossible de dissocier cette carte physique.');
      }
      emitStoreSync('membership');
      showToast('Carte physique dissociée et révoquée.', 'success');
      if (selectedCard && selectedCard.id === params.cardId) {
        setSelectedCard({ ...selectedCard, chipUid: null, chipCredentialId: null, chipType: null });
      }
      await fetchDashboardData(true);
      if (lastScannedRaw) {
        await handleLookupCardReader(lastScannedRaw);
      }
    } catch (err: any) {
      showToast(err?.message || 'Erreur lors de la dissociation.', 'error');
    } finally {
      setRevokingChipKey(null);
    }
  };

  // --- PHYSICAL CARD STOCK (MATÉRIEL) ---
  const handleAddPhysicalStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stockSerialInput.trim()) {
      showToast('Saisissez le numéro de série fabricant de la carte physique.', 'error');
      return;
    }
    try {
      setAddingStock(true);
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' }, { requireAdminKey: true });
      const res = await fetch('/api/membership/admin/physical-card-stock', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({
          manufacturerSerial: stockSerialInput.trim(),
          batchReference: stockBatchInput.trim() || undefined,
          rawUid: stockUidInput.trim() || undefined,
          chipType: stockChipType,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Impossible d’ajouter cette carte au stock matériel.');
      }
      showToast(`Carte physique ${stockSerialInput.trim()} ajoutée au stock.`, 'success');
      setStockSerialInput('');
      setStockBatchInput('');
      setStockUidInput('');
      await fetchDashboardData(true);
    } catch (err: any) {
      showToast(err?.message || 'Erreur lors de l’ajout au stock.', 'error');
    } finally {
      setAddingStock(false);
    }
  };

  const handleUpdateStockStatus = async (stockId: string, stockStatus: PhysicalStockItem['stockStatus']) => {
    try {
      setBusyStockId(stockId);
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' }, { requireAdminKey: true });
      const res = await fetch('/api/membership/admin/physical-card-stock', {
        method: 'PATCH',
        credentials: 'include',
        headers,
        body: JSON.stringify({ id: stockId, stockStatus }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Mise à jour du statut matériel impossible.');
      }
      showToast('Statut de la carte matérielle mis à jour.', 'success');
      await fetchDashboardData(true);
    } catch (err: any) {
      showToast(err?.message || 'Erreur de mise à jour du stock.', 'error');
    } finally {
      setBusyStockId(null);
    }
  };

  const handleAssociateStockToCard = async (stockId: string) => {
    const targetCardId = stockCardSelection[stockId];
    if (!targetCardId) {
      showToast('Sélectionnez d’abord une Black Card membre.', 'error');
      return;
    }
    try {
      setBusyStockId(stockId);
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' }, { requireAdminKey: true });
      const res = await fetch('/api/membership/admin/physical-card-stock', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({
          action: 'associate',
          stockId,
          membershipCardId: targetCardId,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Impossible d’associer cette carte du stock.');
      }
      emitStoreSync('membership');
      showToast('Carte physique du stock associée au membre avec succès.', 'success');
      await fetchDashboardData(true);
    } catch (err: any) {
      showToast(err?.message || 'Association stock impossible.', 'error');
    } finally {
      setBusyStockId(null);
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
    const matchesLinking =
      linkingFilter === 'all'
        ? true
        : linkingFilter === 'pending_link'
          ? !c.chipUid
          : Boolean(c.chipUid);
    const q = searchQuery.toLowerCase().trim();
    const matchesQuery =
      !q ||
      c.cardNumber.toLowerCase().includes(q) ||
      c.cardholderName.toLowerCase().includes(q) ||
      c.cardholderEmail.toLowerCase().includes(q);
    return matchesStatus && matchesLinking && matchesQuery;
  });

  const paidOrdersWithoutCard = recentOrders.filter(
    (order) => order.paymentStatus === 'completed' && !resolveOrderCard(order)
  );
  const pendingPhysicalLinkCount = cards.filter((c) => c.cardStatus === 'active' && !c.chipUid).length;
  const linkedNfcCount = stats?.linkedNfcCards ?? cards.filter((c) => Boolean(c.chipUid)).length;
  const selectedMemberForLink = cards.find((c) => c.id === selectedMemberCardId) || null;
  const LIST_PREVIEW_LIMIT = 8;

  if (fullViewMode) {
    return (
      <div className="space-y-6 animate-fadeIn">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-4">
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => setFullViewMode(null)}
              className="text-xs text-neutral-400 hover:text-white cursor-pointer"
            >
              &larr; Retour à LUMARÉEL Black Card
            </button>
            <h1 className="text-xl font-semibold text-white">
              {fullViewMode === 'orders'
                ? `Toutes les commandes LUMARÉEL Black Card (${recentOrders.length})`
                : fullViewMode === 'members'
                  ? `Tous les membres inscrits (${registeredUsers.length})`
                  : fullViewMode === 'cards'
                    ? `Toutes les cartes LUMARÉEL Black Card (${filteredCards.length})`
                    : `Tout le stock matériel LUMARÉEL Black Card (${physicalStock.length})`}
            </h1>
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filtrer..."
              className="w-full bg-[#121212] border border-white/15 rounded-xl pl-9 pr-4 py-2 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-white"
            />
          </div>
        </div>

        {fullViewMode === 'orders' && (
          <div className="rounded-2xl border border-white/10 bg-[#0d0d0d] divide-y divide-white/5">
            {recentOrders.map((order) => {
              const issuedCard = resolveOrderCard(order);
              return (
                <div key={order.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4">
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
                      {Number(order.amount || 0).toLocaleString('fr-FR')} FCFA
                    </span>
                    <span className="text-[10px] uppercase font-bold px-2 py-1 border border-white/15 text-neutral-300">
                      {order.paymentStatus === 'completed' ? 'Payée (auto)' : order.paymentStatus}
                    </span>
                    {issuedCard ? (
                      <button
                        type="button"
                        onClick={() => {
                          setFullViewMode(null);
                          setSelectedCard(issuedCard);
                        }}
                        className="font-mono text-[10px] px-2.5 py-1 rounded-md bg-white/10 text-white hover:bg-white/20 cursor-pointer"
                      >
                        {issuedCard.cardNumber} · {issuedCard.chipUid ? 'Liée' : 'À lier'}
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {fullViewMode === 'cards' && (
          <div className="rounded-2xl border border-white/10 bg-[#0d0d0d] overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/10 text-[10px] uppercase font-mono text-neutral-400">
                  <th className="py-3 px-4">#</th>
                  <th className="py-3 px-4">Numéro</th>
                  <th className="py-3 px-4">Titulaire</th>
                  <th className="py-3 px-4">Liaison physique</th>
                  <th className="py-3 px-4">Livraison</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {filteredCards.map((c) => (
                  <tr key={c.id} className="hover:bg-white/5">
                    <td className="py-3 px-4 font-mono text-neutral-500">#{c.cardSequence}</td>
                    <td className="py-3 px-4 font-mono font-bold text-white">{c.cardNumber}</td>
                    <td className="py-3 px-4">
                      <div className="font-bold text-white">{c.cardholderName}</div>
                      <div className="text-[10px] text-neutral-400 font-mono">{c.cardholderEmail}</div>
                    </td>
                    <td className="py-3 px-4">
                      {c.chipUid ? (
                        <span className="text-[10px] font-semibold text-emerald-400">Carte physique liée</span>
                      ) : (
                        <span className="text-[10px] font-semibold text-amber-300">En attente de liaison physique</span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-[10px] uppercase text-neutral-300">
                      {String(c.physicalCardStatus || 'in_production').replace('_', ' ')}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setFullViewMode(null);
                          openReaderForCard(c);
                        }}
                        className="px-2.5 py-1 rounded-lg border border-white/15 text-[10px] font-semibold text-white hover:bg-white hover:text-black mr-2 cursor-pointer"
                      >
                        Lier carte
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setFullViewMode(null);
                          setSelectedCard(c);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-white/10 text-[10px] font-bold text-white hover:bg-white hover:text-black cursor-pointer"
                      >
                        Gérer
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {fullViewMode === 'members' && (
          <div className="rounded-2xl border border-white/10 bg-[#0d0d0d] overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/10 text-[10px] uppercase font-mono text-neutral-400">
                  <th className="py-3 px-4">Membre</th>
                  <th className="py-3 px-4">Contact</th>
                  <th className="py-3 px-4">LUMARÉEL Black Card</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {registeredUsers.map((u) => (
                  <tr key={u.id} className="hover:bg-white/5">
                    <td className="py-3 px-4">
                      <div className="font-bold text-white">{u.name}</div>
                      <div className="text-[10px] text-neutral-400 font-mono">{u.email}</div>
                    </td>
                    <td className="py-3 px-4 font-mono text-neutral-400">{u.phone || '—'}</td>
                    <td className="py-3 px-4 font-mono text-white">
                      {u.hasCard ? u.cardNumber || 'Active' : 'Sans carte'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {fullViewMode === 'stock' && (
          <div className="rounded-2xl border border-white/10 bg-[#0d0d0d] overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/10 text-[10px] uppercase font-mono text-neutral-400">
                  <th className="py-3 px-4">N° Série</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Statut</th>
                  <th className="py-3 px-4">Membre lié</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {physicalStock.map((item) => {
                  const assignedCard = item.membershipCardId
                    ? cards.find((c) => c.id === item.membershipCardId)
                    : null;
                  return (
                    <tr key={item.id} className="hover:bg-white/5">
                      <td className="py-3 px-4 font-mono font-bold text-white">{item.manufacturerSerial}</td>
                      <td className="py-3 px-4 font-mono text-neutral-300">{item.chipType}</td>
                      <td className="py-3 px-4 font-mono text-neutral-300 uppercase">{item.stockStatus}</td>
                      <td className="py-3 px-4 text-white">
                        {assignedCard ? `${assignedCard.cardholderName} (${assignedCard.cardNumber})` : 'Disponible'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-8 animate-fadeIn">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-5">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#D4AF37]">
            Club &amp; Fidélité · Cartes membres &amp; privilèges
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-white">
            Adhésions &amp; LUMARÉEL Black Card
          </h1>
          <p className="text-sm text-[#a3a3a3]">
            Activation automatique après paiement confirmé · Liaison physique au lecteur USB, stock et suivi livraison.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setCurrentPage('member_card')}
            className="inline-flex items-center gap-2 rounded-md border border-white/15 bg-[#121212] px-3.5 py-2 text-xs font-medium text-white transition hover:border-white/30 hover:bg-[#1a1a1a] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Eye className="h-3.5 w-3.5" />
            Voir LUMARÉEL Black Card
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
            count: Math.max(registeredUsers.length, cards.length, recentOrders.length),
            icon: Users,
          },
          {
            id: 'reader' as AdminMembershipSubTab,
            label: 'Lecteur USB & Matériel',
            count: linkedNfcCount + physicalStock.length,
            icon: Usb,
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

            {/* KPI 4 : Cartes physiques liées & stock matériel (données réelles) */}
            <button
              type="button"
              onClick={() => setActiveSubTab('reader')}
              className="p-5 rounded-2xl bg-[#0e0e0e] border border-white/10 hover:border-white/30 transition text-left space-y-2 cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs text-neutral-400">
                <span className="font-agrandir-bold uppercase tracking-wider">Cartes Liées &amp; Stock</span>
                <Usb className="w-4 h-4 text-emerald-400" />
              </div>
              <div className="font-mono text-2xl sm:text-3xl font-extrabold text-emerald-400">
                {linkedNfcCount}{' '}
                <span className="text-base text-neutral-500 font-normal">/ {physicalStock.length} stock</span>
              </div>
              <div className="text-[11px] text-neutral-400 flex items-center justify-between">
                <span>Lecteur USB · Matériel</span>
                <span className="text-white underline">Ouvrir lecteur</span>
              </div>
            </button>
          </div>

          {/* Bandeau membres payés en attente de liaison physique */}
          {pendingPhysicalLinkCount > 0 && (
            <div className="rounded-2xl border border-amber-500/35 bg-amber-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-xs font-agrandir-bold uppercase tracking-wider text-amber-200">
                  {pendingPhysicalLinkCount} membre(s) LUMARÉEL Black Card en attente de liaison physique
                </p>
                <p className="text-xs text-amber-100/80 mt-0.5">
                  Leur adhésion est déjà active automatiquement après paiement. Liez leur carte physique au lecteur USB puis mettez à jour l’expédition.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setLinkingFilter('pending_link');
                  setActiveSubTab('members');
                }}
                className="rounded-md bg-white px-3.5 py-2 text-xs font-bold text-black hover:bg-neutral-200 shrink-0 cursor-pointer"
              >
                Voir les cartes à lier ({pendingPhysicalLinkCount})
              </button>
            </div>
          )}

          {/* Commandes LUMARÉEL Black Card (aperçu plafonné à 8 + Voir plus) */}
          <section className="rounded-2xl border border-white/10 bg-[#0d0d0d] p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-3">
              <div>
                <h3 className="font-agrandir-bold text-sm uppercase text-white">
                  Commandes LUMARÉEL Black Card
                </h3>
                <p className="mt-1 text-[11px] text-neutral-500">
                  Paiements confirmés automatiquement après règlement · Statut de liaison physique et adresse vérifiée.
                </p>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <span className="font-mono text-xs text-neutral-400">
                  {Math.min(recentOrders.length, LIST_PREVIEW_LIMIT)} / {recentOrders.length}
                </span>
                {recentOrders.length > LIST_PREVIEW_LIMIT && (
                  <button
                    type="button"
                    onClick={() => setFullViewMode('orders')}
                    className="rounded-lg border border-white/20 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-white hover:text-black transition cursor-pointer"
                  >
                    Voir plus ({recentOrders.length}) &rarr;
                  </button>
                )}
              </div>
            </div>
            {recentOrders.length === 0 ? (
              <p className="py-5 text-center text-xs text-neutral-500">Aucune commande enregistrée.</p>
            ) : (
              <div className="divide-y divide-white/5">
                {recentOrders.slice(0, LIST_PREVIEW_LIMIT).map((order) => {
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
                            onClick={() => openReaderForCard(issuedCard)}
                            className={`font-mono text-[10px] px-2.5 py-1 rounded-md cursor-pointer ${
                              issuedCard.chipUid
                                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                : 'bg-amber-500/15 text-amber-200 border border-amber-500/35 hover:bg-white hover:text-black'
                            }`}
                          >
                            {issuedCard.chipUid ? `${issuedCard.cardNumber} · Liée` : `${issuedCard.cardNumber} · Lier physique`}
                          </button>
                        ) : order.paymentStatus === 'completed' ? (
                          <button
                            type="button"
                            disabled={issuingOrderId === order.id}
                            onClick={() => handleIssueCardForOrder(order, false)}
                            className="rounded-md bg-white px-3 py-1.5 text-[10px] font-bold uppercase text-black hover:bg-neutral-200 disabled:opacity-50 cursor-pointer"
                          >
                            {issuingOrderId === order.id ? 'Synchronisation…' : 'Activer la carte'}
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
          {/* Barre de recherche, filtres et attribution directe */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <div className="relative w-full sm:w-80">
              <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Rechercher (LMR-BC-..., nom, email)..."
                className="w-full bg-[#121212] border border-white/15 rounded-xl pl-9 pr-4 py-2 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-white"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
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
              <button
                type="button"
                onClick={() => setShowDirectIssueForm((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-white text-black text-xs font-bold hover:bg-neutral-200 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Attribuer une Black Card</span>
              </button>
            </div>
          </div>

          {/* Panneau d'attribution directe d'une Black Card à un compte membre */}
          {showDirectIssueForm && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const picked = registeredUsers.find((u) => u.id === directIssueUserId);
                handleIssueDirectCard({
                  userId: picked?.id,
                  email: directIssueEmail.trim() || picked?.email,
                  name: directIssueName.trim() || picked?.name,
                  phone: picked?.phone,
                  key: 'direct_form',
                });
              }}
              className="rounded-2xl border border-white/20 bg-[#101010] p-5 space-y-4"
            >
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <div>
                  <h3 className="text-xs font-agrandir-bold uppercase tracking-wider text-white">
                    Attribuer directement une Black Card
                  </h3>
                  <p className="text-[11px] text-neutral-400 mt-0.5">
                    Sélectionnez un compte membre inscrit ou saisissez son e-mail pour émettre et activer sa carte immédiatement.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowDirectIssueForm(false)}
                  className="text-xs text-neutral-400 hover:text-white cursor-pointer"
                >
                  Fermer
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[10px] uppercase tracking-wider text-neutral-400 mb-1">
                    Compte inscrit
                  </label>
                  <select
                    value={directIssueUserId}
                    onChange={(e) => {
                      const uid = e.target.value;
                      setDirectIssueUserId(uid);
                      const found = registeredUsers.find((u) => u.id === uid);
                      if (found) {
                        setDirectIssueEmail(found.email);
                        setDirectIssueName(found.name);
                      }
                    }}
                    className="w-full bg-[#161616] border border-white/15 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-white"
                  >
                    <option value="">— Choisir un membre inscrit —</option>
                    {registeredUsers
                      .filter((u) => !u.hasCard)
                      .map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name} ({u.email})
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] uppercase tracking-wider text-neutral-400 mb-1">
                    E-mail du membre
                  </label>
                  <input
                    type="email"
                    required
                    value={directIssueEmail}
                    onChange={(e) => setDirectIssueEmail(e.target.value)}
                    placeholder="membre@exemple.com"
                    className="w-full bg-[#161616] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] uppercase tracking-wider text-neutral-400 mb-1">
                    Nom affiché sur la carte
                  </label>
                  <input
                    type="text"
                    value={directIssueName}
                    onChange={(e) => setDirectIssueName(e.target.value)}
                    placeholder="NOM DU MEMBRE"
                    className="w-full bg-[#161616] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-white"
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={issuingDirectKey === 'direct_form' || !directIssueEmail.trim()}
                  className="px-4 py-2 rounded-xl bg-white text-black text-xs font-bold uppercase hover:bg-neutral-200 disabled:opacity-40 cursor-pointer"
                >
                  {issuingDirectKey === 'direct_form' ? 'Attribution…' : 'Émettre & activer la Black Card'}
                </button>
              </div>
            </form>
          )}

          {/* Répertoire complet de tous les membres inscrits */}
          <section className="rounded-2xl border border-white/10 bg-[#0c0c0c] overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-white/10 bg-white/5 px-4 py-3">
              <div>
                <h3 className="text-xs font-agrandir-bold uppercase tracking-wider text-white">
                  Tous les membres inscrits
                </h3>
                <p className="mt-1 text-[10px] text-neutral-500">
                  Liste complète des comptes enregistrés en base avec attribution directe de Black Card.
                </p>
              </div>
              <span className="font-mono text-xs text-neutral-400">{registeredUsers.length}</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-[10px] uppercase font-mono tracking-wider text-neutral-400">
                    <th className="py-3 px-4">Membre</th>
                    <th className="py-3 px-4">Contact</th>
                    <th className="py-3 px-4">Statut Black Card</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {registeredUsers
                    .filter((u) => {
                      const q = searchQuery.toLowerCase().trim();
                      return (
                        !q ||
                        [u.name, u.email, u.cardNumber].some((v) =>
                          String(v || '').toLowerCase().includes(q)
                        )
                      );
                    })
                    .map((u) => {
                      const linkedCard = u.cardId ? cards.find((c) => c.id === u.cardId) : undefined;
                      const isIssuingRow = issuingDirectKey === u.id;
                      return (
                        <tr key={u.id} className="hover:bg-white/5">
                          <td className="py-3 px-4">
                            <div className="font-agrandir-bold text-white">{u.name}</div>
                            <div className="text-[10px] text-neutral-400 font-mono">{u.email}</div>
                          </td>
                          <td className="py-3 px-4 text-[11px] text-neutral-400 font-mono">
                            {u.phone || '—'}
                          </td>
                          <td className="py-3 px-4">
                            {u.hasCard ? (
                              <span className="inline-flex items-center gap-1.5 font-mono text-[10px] text-emerald-400">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                {u.cardNumber || 'Black Card active'}
                              </span>
                            ) : (
                              <span className="text-[10px] text-neutral-500">Aucune Black Card</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right">
                            {linkedCard ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => openReaderForCard(linkedCard)}
                                  className="rounded-md border border-white/15 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-white hover:text-black cursor-pointer"
                                >
                                  {linkedCard.chipUid ? 'Carte physique' : 'Lier USB'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setSelectedCard(linkedCard)}
                                  className="rounded-md bg-white/10 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-white/20 cursor-pointer"
                                >
                                  Gérer
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={isIssuingRow}
                                onClick={() =>
                                  handleIssueDirectCard({
                                    userId: u.id,
                                    email: u.email,
                                    name: u.name,
                                    phone: u.phone,
                                    key: u.id,
                                  })
                                }
                                className="rounded-md bg-white px-3 py-1.5 text-[10px] font-bold uppercase text-black hover:bg-neutral-200 disabled:opacity-50 cursor-pointer"
                              >
                                {isIssuingRow ? 'Attribution…' : 'Attribuer Black Card'}
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  {registeredUsers.length === 0 && (
                    <tr>
                      <td colSpan={4} className="py-8 text-center text-neutral-500">
                        Aucun compte membre enregistré.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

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

          {/* Tableau des Membres LUMARÉEL Black Card (plafonné à 8 + Voir plus) */}
          <div className="rounded-2xl border border-white/10 bg-[#0c0c0c] overflow-hidden">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 bg-white/5 px-4 py-3">
              <div>
                <h3 className="text-xs font-agrandir-bold uppercase tracking-wider text-white">
                  Membres LUMARÉEL Black Card ({filteredCards.length})
                </h3>
                <p className="mt-1 text-[10px] text-neutral-500">
                  Membres activés automatiquement après paiement · Filtrez ceux en attente de liaison physique.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {([
                  { id: 'all', label: 'Tous' },
                  { id: 'pending_link', label: `À lier (${pendingPhysicalLinkCount})` },
                  { id: 'linked', label: `Liées (${linkedNfcCount})` },
                ] as const).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setLinkingFilter(f.id)}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-semibold cursor-pointer ${
                      linkingFilter === f.id
                        ? 'bg-white text-black'
                        : 'bg-white/5 text-neutral-300 hover:bg-white/10'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
                {filteredCards.length > LIST_PREVIEW_LIMIT && (
                  <button
                    type="button"
                    onClick={() => setFullViewMode('cards')}
                    className="px-2.5 py-1 rounded-lg border border-white/20 text-[10px] font-semibold text-white hover:bg-white hover:text-black cursor-pointer"
                  >
                    Voir plus ({filteredCards.length}) &rarr;
                  </button>
                )}
              </div>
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
                    <th className="py-3 px-4">Liaison physique</th>
                    <th className="py-3 px-4">Livraison</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {filteredCards.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-neutral-500">
                        Aucune carte LUMARÉEL Black Card trouvée pour ce filtre.
                      </td>
                    </tr>
                  ) : (
                    filteredCards.slice(0, LIST_PREVIEW_LIMIT).map((c) => (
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
                                Carte physique liée
                              </span>
                              <span className="block font-mono text-[9px] text-neutral-500">
                                {String(c.chipUid).slice(0, 14)}…
                              </span>
                            </div>
                          ) : (
                            <span className="text-[10px] font-semibold text-amber-300">
                              En attente de liaison physique
                            </span>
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
                              {c.chipUid ? 'Remplacer' : 'Lier carte'}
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

      {/* --- ONGLET 3 : LECTEUR USB & MATÉRIEL --- */}
      {activeSubTab === 'reader' && (
        <div className="space-y-6 animate-fadeIn">
          {/* Note technique concise */}
          <div className="rounded-2xl border border-white/15 bg-[#0d0d0d] p-4 sm:p-5 flex items-start gap-3">
            <Info className="w-5 h-5 text-white shrink-0 mt-0.5" />
            <div className="space-y-1 text-xs text-neutral-300 leading-relaxed">
              <p className="font-semibold text-white">
                Lecteur USB (HID) &amp; gestion du stock physique
              </p>
              <p>
                Branchez un lecteur de cartes USB 13.56 MHz en mode clavier (HID) sur votre ordinateur. Cliquez dans le champ ci-dessous puis posez la carte : son identifiant unique (UID) est transmis et converti côté serveur en empreinte sécurisée SHA-256 pour l’associer au compte membre.
              </p>
            </div>
          </div>

          {/* Section 1 : Lecteur USB HID / Saisie UID (Pleine largeur) */}
          <div className="rounded-2xl border border-white/10 bg-[#0d0d0d] p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center text-white">
                  <Usb className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-agrandir-bold uppercase text-white">
                    Lecteur de cartes USB (Ordinateur)
                  </h3>
                  <p className="text-[11px] text-neutral-400">
                    Compatible lecteurs USB 13.56 MHz HID / RFID ou saisie manuelle d’UID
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
                handleLookupCardReader(readerInput);
              }}
              className="space-y-3"
            >
              <label className="block text-[11px] text-neutral-300">
                Posez une carte sur le lecteur USB (l’identifiant s’inscrit et se valide automatiquement) :
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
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
                  className="px-5 py-2.5 rounded-xl bg-white text-black text-xs font-bold uppercase hover:bg-neutral-200 disabled:opacity-40 cursor-pointer shrink-0"
                >
                  {lookupLoading ? 'Lecture…' : 'Identifier la carte'}
                </button>
              </div>
            </form>
          </div>

          {/* Result Panel & Member Association */}
          {lookupResult && (
            <div className="rounded-2xl border border-white/20 bg-[#101010] p-5 sm:p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-4">
                <div>
                  <span className="text-[10px] font-mono uppercase tracking-widest text-neutral-400">
                    Résultat de lecture (Lecteur USB / Manuel)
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
                        {lookupResult.credential?.chipType || lookupResult.card.chipType || 'USB_HID_RFID'}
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
                            handleRevokeCardChip({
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
                        Dissocier cette carte physique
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
                              {c.cardholderName} ({c.cardNumber}) · {c.chipUid ? 'Carte déjà liée' : 'Sans carte liée'}
                            </option>
                          ))}
                      </select>
                      {cards.filter((c) => c.cardStatus === 'active').length === 0 && (
                        <p className="mt-1.5 text-[11px] text-amber-300">
                          Aucun membre n’a encore de carte active. Attribuez d’abord une Black Card dans « Membres &amp; Souscriptions ».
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
                        Ce membre a déjà une carte physique liée : révoquer l’ancienne et la remplacer par celle-ci.
                      </span>
                    </label>
                  )}

                  <button
                    type="button"
                    disabled={linkingChip || !selectedMemberCardId}
                    onClick={handleAssociateCardChip}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white text-black text-xs font-bold uppercase tracking-wider hover:bg-neutral-200 disabled:opacity-40 cursor-pointer"
                  >
                    <Link2 className="w-4 h-4" />
                    <span>{linkingChip ? 'Liaison en cours…' : 'Lier cette carte physique au compte'}</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Section 2 : Stock de cartes physiques (Matériel reçu) */}
          <div className="rounded-2xl border border-white/10 bg-[#0c0c0c] overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-white/10 bg-white/5 px-4 py-3">
              <div className="flex items-center gap-2.5">
                <Package className="w-4 h-4 text-white" />
                <div>
                  <h3 className="text-xs font-agrandir-bold uppercase tracking-wider text-white">
                    Stock matériel de cartes physiques
                  </h3>
                  <p className="mt-0.5 text-[10px] text-neutral-500">
                    Enregistrez vos lots de cartes reçus, mettez à jour leur statut logistique et associez-les directement aux comptes membres.
                  </p>
                </div>
              </div>
              <span className="font-mono text-xs text-neutral-400">{physicalStock.length} en stock</span>
            </div>

            <form onSubmit={handleAddPhysicalStock} className="p-4 border-b border-white/10 bg-[#0e0e0e] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
              <input
                type="text"
                required
                value={stockSerialInput}
                onChange={(e) => setStockSerialInput(e.target.value)}
                placeholder="N° série fabricant (ex: PVC-2026-001)"
                className="bg-[#151515] border border-white/15 rounded-lg px-3 py-2 text-xs font-mono text-white placeholder-neutral-500 focus:outline-none focus:border-white"
              />
              <input
                type="text"
                value={stockBatchInput}
                onChange={(e) => setStockBatchInput(e.target.value)}
                placeholder="Lot / Batch (optionnel)"
                className="bg-[#151515] border border-white/15 rounded-lg px-3 py-2 text-xs font-mono text-white placeholder-neutral-500 focus:outline-none focus:border-white"
              />
              <input
                type="text"
                value={stockUidInput}
                onChange={(e) => setStockUidInput(e.target.value)}
                placeholder="UID lecteur USB (optionnel)"
                className="bg-[#151515] border border-white/15 rounded-lg px-3 py-2 text-xs font-mono text-white placeholder-neutral-500 focus:outline-none focus:border-white"
              />
              <select
                value={stockChipType}
                onChange={(e) => setStockChipType(e.target.value)}
                className="bg-[#151515] border border-white/15 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-white"
              >
                {CHIP_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={addingStock || !stockSerialInput.trim()}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-white text-black px-3 py-2 text-xs font-bold uppercase hover:bg-neutral-200 disabled:opacity-40 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{addingStock ? 'Ajout…' : 'Ajouter au stock'}</span>
              </button>
            </form>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-[10px] uppercase font-mono tracking-wider text-neutral-400">
                    <th className="py-3 px-4">N° Série / Lot</th>
                    <th className="py-3 px-4">Puce / Empreinte</th>
                    <th className="py-3 px-4">Statut matériel</th>
                    <th className="py-3 px-4">Membre associé</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {physicalStock.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-7 text-center text-neutral-500">
                        Aucune carte physique enregistrée dans le stock pour le moment.
                      </td>
                    </tr>
                  ) : (
                    physicalStock.slice(0, LIST_PREVIEW_LIMIT).map((item) => {
                      const assignedCard = item.membershipCardId
                        ? cards.find((c) => c.id === item.membershipCardId)
                        : null;
                      const isBusy = busyStockId === item.id;
                      return (
                        <tr key={item.id} className="hover:bg-white/5">
                          <td className="py-3 px-4">
                            <div className="font-mono font-bold text-white">{item.manufacturerSerial}</div>
                            {item.batchReference && (
                              <div className="text-[10px] text-neutral-500 font-mono">Lot {item.batchReference}</div>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-mono text-[10px] text-neutral-300">{item.chipType}</div>
                            <div className="font-mono text-[10px] text-neutral-500">
                              {item.chipReference ? `${String(item.chipReference).slice(0, 18)}…` : 'Sans UID enregistré'}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <select
                              disabled={isBusy}
                              value={item.stockStatus}
                              onChange={(e) =>
                                handleUpdateStockStatus(
                                  item.id,
                                  e.target.value as PhysicalStockItem['stockStatus']
                                )
                              }
                              className="bg-[#161616] border border-white/15 rounded-lg px-2.5 py-1 text-[11px] text-white focus:outline-none"
                            >
                              {STOCK_STATUS_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="py-3 px-4">
                            {assignedCard ? (
                              <div>
                                <div className="font-semibold text-emerald-400">{assignedCard.cardholderName}</div>
                                <div className="font-mono text-[10px] text-neutral-400">{assignedCard.cardNumber}</div>
                              </div>
                            ) : (
                              <select
                                disabled={isBusy}
                                value={stockCardSelection[item.id] || ''}
                                onChange={(e) =>
                                  setStockCardSelection((prev) => ({
                                    ...prev,
                                    [item.id]: e.target.value,
                                  }))
                                }
                                className="bg-[#161616] border border-white/15 rounded-lg px-2.5 py-1 text-[11px] text-white max-w-[220px]"
                              >
                                <option value="">— Associer à un membre —</option>
                                {cards
                                  .filter((c) => c.cardStatus === 'active')
                                  .map((c) => (
                                    <option key={c.id} value={c.id}>
                                      {c.cardholderName} ({c.cardNumber})
                                    </option>
                                  ))}
                              </select>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right">
                            {assignedCard ? (
                              <button
                                type="button"
                                onClick={() => setSelectedCard(assignedCard)}
                                className="rounded-md bg-white/10 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-white/20 cursor-pointer"
                              >
                                Voir fiche
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={isBusy || !stockCardSelection[item.id]}
                                onClick={() => handleAssociateStockToCard(item.id)}
                                className="rounded-md bg-white px-3 py-1 text-[10px] font-bold uppercase text-black hover:bg-neutral-200 disabled:opacity-40 cursor-pointer"
                              >
                                {isBusy ? 'Liaison…' : 'Associer'}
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
            {physicalStock.length > LIST_PREVIEW_LIMIT && (
              <div className="border-t border-white/10 p-3 flex justify-end">
                <button
                  type="button"
                  onClick={() => setFullViewMode('stock')}
                  className="rounded-lg border border-white/20 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-white hover:text-black cursor-pointer"
                >
                  Voir tout le stock ({physicalStock.length}) &rarr;
                </button>
              </div>
            )}
          </div>

          {/* Section 3 : Cartes physiques actuellement liées */}
          <div className="rounded-2xl border border-white/10 bg-[#0c0c0c] overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-white/10 bg-white/5 px-4 py-3">
              <div>
                <h3 className="text-xs font-agrandir-bold uppercase tracking-wider text-white">
                  Cartes physiques actuellement liées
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
                    <th className="py-3 px-4">Empreinte sécurisée (SHA-256)</th>
                    <th className="py-3 px-4">Date de liaison</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {cards.filter((c) => Boolean(c.chipUid)).length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-neutral-500">
                        Aucune carte physique liée pour le moment. Scannez une carte ci-dessus pour l’associer à un membre.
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
                              {c.chipType || matchingCred?.chipType || 'USB_HID_RFID'}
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
                                      handleRevokeCardChip({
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

          {/* Section 4 : Journal d'audit matériel & cartes */}
          {recentEvents.length > 0 && (
            <div className="rounded-2xl border border-white/10 bg-[#0c0c0c] overflow-hidden">
              <div className="flex items-center justify-between gap-3 border-b border-white/10 bg-white/5 px-4 py-3">
                <div className="flex items-center gap-2">
                  <Activity className="w-4 h-4 text-white" />
                  <h3 className="text-xs font-agrandir-bold uppercase tracking-wider text-white">
                    Journal récent Black Card &amp; Matériel
                  </h3>
                </div>
                <span className="font-mono text-xs text-neutral-400">{recentEvents.length}</span>
              </div>
              <div className="divide-y divide-white/5 max-h-64 overflow-y-auto">
                {recentEvents.slice(0, 15).map((ev) => (
                  <div key={ev.id} className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <span className="font-mono text-[11px] text-white uppercase">{ev.eventType}</span>
                      {ev.actorId && (
                        <span className="ml-2 text-[10px] text-neutral-500">par {ev.actorId}</span>
                      )}
                    </div>
                    <span className="font-mono text-[10px] text-neutral-500 shrink-0">
                      {ev.createdAt ? new Date(ev.createdAt).toLocaleString('fr-FR') : '—'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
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
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] uppercase tracking-widest text-neutral-400">
                          Tarif Black Card (Verrouillé par défaut)
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setUnlockedPlanIds((prev) => ({ ...prev, [p.id]: !prev[p.id] }))
                          }
                          className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider border cursor-pointer ${
                            unlockedPlanIds[p.id]
                              ? 'border-amber-400/50 bg-amber-400/15 text-amber-200'
                              : 'border-white/15 bg-white/5 text-white hover:border-white/35'
                          }`}
                        >
                          {unlockedPlanIds[p.id] ? (
                            <Unlock className="w-3 h-3" />
                          ) : (
                            <Lock className="w-3 h-3" />
                          )}
                          <span>{unlockedPlanIds[p.id] ? 'Déverrouillé' : 'Modifier le tarif'}</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <div className="sm:col-span-2">
                          <label className="block text-[10px] text-neutral-500 mb-1">
                            Prix (FCFA)
                          </label>
                          <input
                            type="number"
                            min={500}
                            max={5000000}
                            step={500}
                            disabled={!unlockedPlanIds[p.id]}
                            value={draft.price}
                            onWheel={preventNumberInputScroll}
                            onKeyDown={preventNumberInputArrowStep}
                            onChange={(e) =>
                              setPlanDrafts((prev) => ({
                                ...prev,
                                [p.id]: { ...draft, price: e.target.value },
                              }))
                            }
                            className="w-full bg-[#161616] border border-white/15 rounded-lg px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-white/40 disabled:opacity-55 disabled:cursor-not-allowed"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-neutral-500 mb-1">Devise</label>
                          <input
                            type="text"
                            disabled={!unlockedPlanIds[p.id]}
                            value={draft.currency}
                            onChange={(e) =>
                              setPlanDrafts((prev) => ({
                                ...prev,
                                [p.id]: { ...draft, currency: e.target.value },
                              }))
                            }
                            className="w-full bg-[#161616] border border-white/15 rounded-lg px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-white/40 disabled:opacity-55"
                          />
                        </div>
                      </div>

                      {unlockedPlanIds[p.id] &&
                        Math.round(Number(draft.price || 0)) !== Math.round(Number(p.price || 0)) && (
                          <div className="rounded-lg border border-amber-400/35 bg-amber-500/10 p-3 space-y-2 text-xs">
                            <p className="font-mono text-amber-200 tabular-nums">
                              {p.price.toLocaleString('fr-FR')} →{' '}
                              {Math.round(Number(draft.price || 0)).toLocaleString('fr-FR')} {draft.currency} (
                              {computePriceDeltaPercent(p.price, Math.round(Number(draft.price || 0))) > 0 ? '+' : ''}
                              {computePriceDeltaPercent(p.price, Math.round(Number(draft.price || 0)))}%)
                            </p>
                            <input
                              type="text"
                              value={planReasons[p.id] || ''}
                              onChange={(e) =>
                                setPlanReasons((prev) => ({ ...prev, [p.id]: e.target.value }))
                              }
                              placeholder="Motif officiel obligatoire (min. 5 caractères)..."
                              className="w-full bg-black/70 border border-white/20 rounded-lg px-3 py-2 text-xs text-white placeholder:text-neutral-500 focus:outline-none focus:border-white"
                            />
                            <label className="flex items-center gap-2 text-[11px] text-white cursor-pointer">
                              <input
                                type="checkbox"
                                checked={Boolean(planConfirmed[p.id])}
                                onChange={(e) =>
                                  setPlanConfirmed((prev) => ({ ...prev, [p.id]: e.target.checked }))
                                }
                                className="w-3.5 h-3.5 accent-white"
                              />
                              <span>Confirmer la modification tarifaire auditée</span>
                            </label>
                          </div>
                        )}

                      <button
                        type="button"
                        disabled={isSaving || !unlockedPlanIds[p.id]}
                        onClick={() => handleSavePlanPrice(p)}
                        className="w-full py-2.5 px-4 rounded-lg bg-white text-black text-xs font-agrandir-bold uppercase tracking-wider hover:bg-neutral-200 transition-colors disabled:opacity-40 cursor-pointer"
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

          {/* Historique des modifications tarifaires (audit réglementé) */}
          <div className="rounded-2xl border border-white/10 bg-[#0c0c0c] overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-white/10 bg-white/5 px-4 py-3">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-white" />
                <h3 className="text-xs font-agrandir-bold uppercase tracking-wider text-white">
                  Historique des modifications tarifaires
                </h3>
              </div>
              <span className="font-mono text-xs text-neutral-400">{priceAuditLogs.length}</span>
            </div>
            {priceAuditLogs.length === 0 ? (
              <p className="px-4 py-6 text-center text-xs text-neutral-500">
                Aucune modification tarifaire enregistrée pour le moment.
              </p>
            ) : (
              <div className="divide-y divide-white/5 max-h-64 overflow-y-auto">
                {priceAuditLogs.slice(0, 20).map((entry) => (
                  <div
                    key={entry.id}
                    className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-white truncate">
                        {entry.itemLabel}{' '}
                        <span className="font-mono text-neutral-300 tabular-nums">
                          ({entry.oldPrice.toLocaleString('fr-FR')} → {entry.newPrice.toLocaleString('fr-FR')}{' '}
                          {entry.currency})
                        </span>
                      </p>
                      <p className="text-[11px] text-neutral-400 truncate">
                        Motif : {entry.reason} · par {entry.actorEmail}
                      </p>
                    </div>
                    <span className="font-mono text-[10px] text-neutral-500 shrink-0">
                      {entry.createdAt ? new Date(entry.createdAt).toLocaleString('fr-FR') : '—'}
                    </span>
                  </div>
                ))}
              </div>
            )}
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

            {/* Action rapide carte physique */}
            <div className="flex flex-wrap items-center justify-between gap-2 p-3.5 rounded-xl bg-white/[0.03] border border-white/10">
              <span className="text-[11px] text-neutral-300">
                {selectedCard.chipUid ? 'Carte physique associée à ce compte' : 'Associer une carte physique via lecteur USB'}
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
                      handleRevokeCardChip({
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

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Ban,
  Calendar,
  CheckCircle2,
  Clock,
  Edit3,
  ExternalLink,
  Gift,
  Image as ImageIcon,
  Loader2,
  Plus,
  Save,
  ShieldAlert,
  Sliders,
  Target,
  Trash2,
  UserCheck,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { apiFetchJson, emitStoreSync } from '../../../lib/apiClient';
import { useApp } from '../../../context/AppContext';
import { MediaPickerModal } from '../MediaPickerModal';

interface LoyaltyRule {
  key: string;
  label: string;
  description: string;
  points: number;
  validationTrigger: string;
  maxPerUser: number | null;
  isActive: boolean;
}

interface LoyaltyChallenge {
  id: string;
  title: string;
  description: string;
  conditions: string;
  points: number;
  ruleKey?: string | null;
  validationMode: 'automatic' | 'admin';
  status: 'draft' | 'active' | 'paused' | 'ended';
  startsAt: string | null;
  endsAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface LoyaltyChallengeValidation {
  id: string;
  challengeId: string;
  userEmail: string;
  userName: string;
  status: 'pending' | 'validated' | 'rejected';
  pointsAwarded: number;
  validatedBy?: string;
  createdAt: string;
  validatedAt?: string;
}

interface ClubSurpriseItem {
  id: string;
  title: string;
  description: string;
  natureLabel: string;
  coverUrl: string;
  availabilityLabel: string;
  conditions: string;
  startsAt: string | null;
  endsAt: string | null;
  status: 'draft' | 'published' | 'archived';
  createdAt: string;
  updatedAt: string;
}

interface ClubFlashSaleItem {
  id: string;
  title: string;
  description: string;
  coverUrl: string;
  priceLabel: string;
  priceAmount: number | null;
  currency: string;
  availabilityLabel: string;
  conditions: string;
  actionLabel: string;
  actionUrl: string;
  eventId: string | null;
  startsAt: string | null;
  endsAt: string | null;
  status: 'draft' | 'published' | 'archived';
  createdAt: string;
  updatedAt: string;
}

interface LoyaltyReferral {
  id: string;
  referrerEmail: string;
  referrerName: string;
  refereeEmail: string;
  refereeName: string;
  referralCode: string;
  status: 'pending' | 'verifying' | 'validated' | 'rejected';
  rewardPoints: number;
  refereeBonusPoints: number;
  rejectionReason?: string;
  createdAt: string;
  validatedAt?: string;
}

interface MemberBalanceRow {
  userKey: string;
  email: string;
  name: string;
  referralCode: string;
  balance: number;
  totalEarned: number;
  referralsCount: number;
  validatedReferrals: number;
}

interface AdminLoyaltyViewProps {
  showToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

type AdminLoyaltyTab = 'challenges' | 'referral' | 'surprises' | 'flash_sales';

const toDateTimeLocal = (iso?: string | null): string => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const toIsoOrNull = (value: string): string | null => {
  if (!value.trim()) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

const formatDateShort = (iso?: string | null): string => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('fr-FR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const isExpiredIso = (endsAt?: string | null): boolean => {
  if (!endsAt) return false;
  const t = new Date(endsAt).getTime();
  return Number.isFinite(t) && t <= Date.now();
};

export const AdminLoyaltyView: React.FC<AdminLoyaltyViewProps> = ({ showToast }) => {
  const { setCurrentPage, events } = useApp();
  const [tab, setTab] = useState<AdminLoyaltyTab>('challenges');
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState<string | null>(null);

  const [rules, setRules] = useState<LoyaltyRule[]>([]);
  const [challenges, setChallenges] = useState<LoyaltyChallenge[]>([]);
  const [challengeValidations, setChallengeValidations] = useState<LoyaltyChallengeValidation[]>([]);
  const [surprises, setSurprises] = useState<ClubSurpriseItem[]>([]);
  const [flashSales, setFlashSales] = useState<ClubFlashSaleItem[]>([]);
  const [referrals, setReferrals] = useState<LoyaltyReferral[]>([]);
  const [members, setMembers] = useState<MemberBalanceRow[]>([]);

  // Media Picker target
  const [pickerTarget, setPickerTarget] = useState<'surprise' | 'flash' | null>(null);

  // Challenge form state
  const [editingChallengeId, setEditingChallengeId] = useState<string | null>(null);
  const [chTitle, setChTitle] = useState('');
  const [chDescription, setChDescription] = useState('');
  const [chConditions, setChConditions] = useState('');
  const [chPoints, setChPoints] = useState<number>(50);
  const [chValidationMode, setChValidationMode] = useState<'automatic' | 'admin'>('admin');
  const [chRuleKey, setChRuleKey] = useState<string>('');
  const [chStatus, setChStatus] = useState<'draft' | 'active' | 'paused' | 'ended'>('active');
  const [chStartsAt, setChStartsAt] = useState('');
  const [chEndsAt, setChEndsAt] = useState('');

  // Member validation for a challenge
  const [validatingChallengeId, setValidatingChallengeId] = useState<string | null>(null);
  const [validateEmail, setValidateEmail] = useState('');
  const [validateName, setValidateName] = useState('');

  // Surprise form state
  const [editingSurpriseId, setEditingSurpriseId] = useState<string | null>(null);
  const [surpTitle, setSurpTitle] = useState('');
  const [surpNature, setSurpNature] = useState('');
  const [surpDescription, setSurpDescription] = useState('');
  const [surpCover, setSurpCover] = useState('');
  const [surpAvailability, setSurpAvailability] = useState('');
  const [surpConditions, setSurpConditions] = useState('');
  const [surpStartsAt, setSurpStartsAt] = useState('');
  const [surpEndsAt, setSurpEndsAt] = useState('');
  const [surpStatus, setSurpStatus] = useState<'draft' | 'published' | 'archived'>('published');

  // Flash sale form state
  const [editingFlashId, setEditingFlashId] = useState<string | null>(null);
  const [flTitle, setFlTitle] = useState('');
  const [flDescription, setFlDescription] = useState('');
  const [flCover, setFlCover] = useState('');
  const [flPriceLabel, setFlPriceLabel] = useState('');
  const [flPriceAmount, setFlPriceAmount] = useState('');
  const [flCurrency, setFlCurrency] = useState('FCFA');
  const [flAvailability, setFlAvailability] = useState('');
  const [flConditions, setFlConditions] = useState('');
  const [flActionLabel, setFlActionLabel] = useState('Accéder à l’offre');
  const [flActionUrl, setFlActionUrl] = useState('');
  const [flEventId, setFlEventId] = useState('');
  const [flStartsAt, setFlStartsAt] = useState('');
  const [flEndsAt, setFlEndsAt] = useState('');
  const [flStatus, setFlStatus] = useState<'draft' | 'published' | 'archived'>('published');

  // Referral filter
  const [referralFilter, setReferralFilter] = useState<'all' | 'pending' | 'verifying' | 'validated' | 'rejected'>('all');

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const overview = await apiFetchJson<{
        success: boolean;
        rules: LoyaltyRule[];
        challenges: LoyaltyChallenge[];
        challengeValidations: LoyaltyChallengeValidation[];
        surprises: ClubSurpriseItem[];
        flashSales: ClubFlashSaleItem[];
        referrals: LoyaltyReferral[];
        members: MemberBalanceRow[];
      }>('/api/admin/loyalty/overview');

      setRules(overview.rules || []);
      setChallenges(overview.challenges || []);
      setChallengeValidations(overview.challengeValidations || []);
      setSurprises(overview.surprises || []);
      setFlashSales(overview.flashSales || []);
      setReferrals(overview.referrals || []);
      setMembers(overview.members || []);
    } catch (err: any) {
      showToast(err.message || 'Impossible de charger Gift Points & Parrainage.', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  // --- Rule Save ---
  const handleSaveRule = async (rule: LoyaltyRule) => {
    setSavingKey(`rule_${rule.key}`);
    try {
      const res = await apiFetchJson<{ success: boolean; rule: LoyaltyRule }>(
        `/api/admin/loyalty/rules/${rule.key}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            points: Number(rule.points) || 0,
            maxPerUser: rule.maxPerUser,
            isActive: rule.isActive,
            description: rule.description,
          }),
        }
      );
      setRules((prev) => prev.map((r) => (r.key === rule.key ? res.rule : r)));
      emitStoreSync('loyalty_rule');
      showToast(`Règle « ${rule.label} » enregistrée.`, 'success');
    } catch (err: any) {
      showToast(err.message || 'Impossible de mettre à jour cette règle.', 'error');
    } finally {
      setSavingKey(null);
    }
  };

  // --- Challenges ---
  const resetChallengeForm = () => {
    setEditingChallengeId(null);
    setChTitle('');
    setChDescription('');
    setChConditions('');
    setChPoints(50);
    setChValidationMode('admin');
    setChRuleKey('');
    setChStatus('active');
    setChStartsAt('');
    setChEndsAt('');
  };

  const startEditChallenge = (ch: LoyaltyChallenge) => {
    setEditingChallengeId(ch.id);
    setChTitle(ch.title);
    setChDescription(ch.description);
    setChConditions(ch.conditions);
    setChPoints(ch.points);
    setChValidationMode(ch.validationMode);
    setChRuleKey(ch.ruleKey || '');
    setChStatus(ch.status);
    setChStartsAt(toDateTimeLocal(ch.startsAt));
    setChEndsAt(toDateTimeLocal(ch.endsAt));
  };

  const handleSaveChallenge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chTitle.trim()) return;
    setSavingKey('challenge_form');
    try {
      const res = await apiFetchJson<{ success: boolean; challenge: LoyaltyChallenge }>(
        '/api/admin/loyalty/challenges',
        {
          method: 'POST',
          body: JSON.stringify({
            id: editingChallengeId || undefined,
            title: chTitle.trim(),
            description: chDescription.trim(),
            conditions: chConditions.trim(),
            points: Math.max(0, Math.round(Number(chPoints) || 0)),
            ruleKey: chValidationMode === 'automatic' && chRuleKey ? chRuleKey : null,
            validationMode: chValidationMode,
            status: chStatus,
            startsAt: toIsoOrNull(chStartsAt),
            endsAt: toIsoOrNull(chEndsAt),
          }),
        }
      );
      setChallenges((prev) => {
        const exists = prev.some((c) => c.id === res.challenge.id);
        return exists
          ? prev.map((c) => (c.id === res.challenge.id ? res.challenge : c))
          : [res.challenge, ...prev];
      });
      resetChallengeForm();
      emitStoreSync('loyalty_challenge');
      showToast(editingChallengeId ? 'Défi mis à jour.' : 'Défi créé.', 'success');
    } catch (err: any) {
      showToast(err.message || 'Impossible d’enregistrer ce défi.', 'error');
    } finally {
      setSavingKey(null);
    }
  };

  const handleQuickChallengeStatus = async (
    ch: LoyaltyChallenge,
    nextStatus: LoyaltyChallenge['status']
  ) => {
    setSavingKey(`ch_status_${ch.id}`);
    try {
      const res = await apiFetchJson<{ success: boolean; challenge: LoyaltyChallenge }>(
        '/api/admin/loyalty/challenges',
        {
          method: 'POST',
          body: JSON.stringify({ id: ch.id, status: nextStatus }),
        }
      );
      setChallenges((prev) => prev.map((c) => (c.id === ch.id ? res.challenge : c)));
      emitStoreSync('loyalty_challenge');
      showToast('Statut du défi mis à jour.', 'info');
    } catch (err: any) {
      showToast(err.message || 'Mise à jour impossible.', 'error');
    } finally {
      setSavingKey(null);
    }
  };

  const handleDeleteChallenge = async (id: string) => {
    setSavingKey(`ch_del_${id}`);
    try {
      await apiFetchJson(`/api/admin/loyalty/challenges/${id}`, { method: 'DELETE' });
      setChallenges((prev) => prev.filter((c) => c.id !== id));
      if (editingChallengeId === id) resetChallengeForm();
      emitStoreSync('loyalty_challenge');
      showToast('Défi supprimé.', 'info');
    } catch (err: any) {
      showToast(err.message || 'Suppression impossible.', 'error');
    } finally {
      setSavingKey(null);
    }
  };

  const handleValidateChallengeForMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validatingChallengeId || !validateEmail.trim()) return;
    setSavingKey(`ch_val_${validatingChallengeId}`);
    try {
      const res = await apiFetchJson<{
        success: boolean;
        validation: LoyaltyChallengeValidation;
        awarded: number;
        balance: number;
      }>(`/api/admin/loyalty/challenges/${validatingChallengeId}/validate`, {
        method: 'POST',
        body: JSON.stringify({
          memberEmail: validateEmail.trim(),
          memberName: validateName.trim() || undefined,
        }),
      });
      setValidatingChallengeId(null);
      setValidateEmail('');
      setValidateName('');
      await loadOverview();
      emitStoreSync('loyalty_challenge_validation');
      showToast(
        res.awarded > 0
          ? `Défi validé : +${res.awarded} Gift Points attribués (solde : ${res.balance} GP).`
          : 'Ce membre a déjà obtenu la validation de ce défi.',
        res.awarded > 0 ? 'success' : 'info'
      );
    } catch (err: any) {
      showToast(err.message || 'Validation impossible.', 'error');
    } finally {
      setSavingKey(null);
    }
  };

  // --- Referrals ---
  const handleUpdateReferralStatus = async (
    referralId: string,
    status: 'pending' | 'verifying' | 'rejected'
  ) => {
    setSavingKey(`ref_${referralId}`);
    try {
      const reason =
        status === 'rejected'
          ? 'Refusé par l’administration (vérification anti-abus).'
          : status === 'verifying'
            ? 'En cours de vérification par l’équipe LUMAREEL.'
            : '';
      const res = await apiFetchJson<{ success: boolean; referral: LoyaltyReferral }>(
        `/api/admin/loyalty/referrals/${referralId}/status`,
        {
          method: 'POST',
          body: JSON.stringify({ status, reason }),
        }
      );
      setReferrals((prev) => prev.map((r) => (r.id === referralId ? res.referral : r)));
      emitStoreSync('loyalty_referral');
      showToast(
        status === 'rejected'
          ? 'Parrainage refusé.'
          : status === 'verifying'
            ? 'Parrainage placé en vérification.'
            : 'Parrainage replacé en attente.',
        'info'
      );
    } catch (err: any) {
      showToast(err.message || 'Impossible de mettre à jour ce parrainage.', 'error');
    } finally {
      setSavingKey(null);
    }
  };

  // --- Surprises ---
  const resetSurpriseForm = () => {
    setEditingSurpriseId(null);
    setSurpTitle('');
    setSurpNature('');
    setSurpDescription('');
    setSurpCover('');
    setSurpAvailability('');
    setSurpConditions('');
    setSurpStartsAt('');
    setSurpEndsAt('');
    setSurpStatus('published');
  };

  const startEditSurprise = (s: ClubSurpriseItem) => {
    setEditingSurpriseId(s.id);
    setSurpTitle(s.title);
    setSurpNature(s.natureLabel);
    setSurpDescription(s.description);
    setSurpCover(s.coverUrl);
    setSurpAvailability(s.availabilityLabel);
    setSurpConditions(s.conditions);
    setSurpStartsAt(toDateTimeLocal(s.startsAt));
    setSurpEndsAt(toDateTimeLocal(s.endsAt));
    setSurpStatus(s.status);
  };

  const handleSaveSurprise = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!surpTitle.trim()) return;
    setSavingKey('surprise_form');
    try {
      const res = await apiFetchJson<{ success: boolean; surprise: ClubSurpriseItem }>(
        '/api/admin/loyalty/surprises',
        {
          method: 'POST',
          body: JSON.stringify({
            id: editingSurpriseId || undefined,
            title: surpTitle.trim(),
            natureLabel: surpNature.trim() || 'Avantage membre',
            description: surpDescription.trim(),
            coverUrl: surpCover.trim(),
            availabilityLabel: surpAvailability.trim(),
            conditions: surpConditions.trim(),
            startsAt: toIsoOrNull(surpStartsAt),
            endsAt: toIsoOrNull(surpEndsAt),
            status: surpStatus,
          }),
        }
      );
      setSurprises((prev) => {
        const exists = prev.some((item) => item.id === res.surprise.id);
        return exists
          ? prev.map((item) => (item.id === res.surprise.id ? res.surprise : item))
          : [res.surprise, ...prev];
      });
      resetSurpriseForm();
      emitStoreSync('loyalty_surprise');
      showToast(editingSurpriseId ? 'Surprise mise à jour.' : 'Surprise enregistrée.', 'success');
    } catch (err: any) {
      showToast(err.message || 'Impossible d’enregistrer cette surprise.', 'error');
    } finally {
      setSavingKey(null);
    }
  };

  const handleToggleSurpriseStatus = async (s: ClubSurpriseItem) => {
    const nextStatus = s.status === 'published' ? 'archived' : 'published';
    setSavingKey(`surp_status_${s.id}`);
    try {
      const res = await apiFetchJson<{ success: boolean; surprise: ClubSurpriseItem }>(
        '/api/admin/loyalty/surprises',
        {
          method: 'POST',
          body: JSON.stringify({ id: s.id, status: nextStatus }),
        }
      );
      setSurprises((prev) => prev.map((item) => (item.id === s.id ? res.surprise : item)));
      emitStoreSync('loyalty_surprise');
      showToast(nextStatus === 'published' ? 'Surprise publiée.' : 'Surprise archivée.', 'info');
    } catch (err: any) {
      showToast(err.message || 'Mise à jour impossible.', 'error');
    } finally {
      setSavingKey(null);
    }
  };

  const handleDeleteSurprise = async (id: string) => {
    setSavingKey(`surp_del_${id}`);
    try {
      await apiFetchJson(`/api/admin/loyalty/surprises/${id}`, { method: 'DELETE' });
      setSurprises((prev) => prev.filter((item) => item.id !== id));
      if (editingSurpriseId === id) resetSurpriseForm();
      emitStoreSync('loyalty_surprise');
      showToast('Surprise supprimée.', 'info');
    } catch (err: any) {
      showToast(err.message || 'Suppression impossible.', 'error');
    } finally {
      setSavingKey(null);
    }
  };

  // --- Flash Sales ---
  const resetFlashForm = () => {
    setEditingFlashId(null);
    setFlTitle('');
    setFlDescription('');
    setFlCover('');
    setFlPriceLabel('');
    setFlPriceAmount('');
    setFlCurrency('FCFA');
    setFlAvailability('');
    setFlConditions('');
    setFlActionLabel('Accéder à l’offre');
    setFlActionUrl('');
    setFlEventId('');
    setFlStartsAt('');
    setFlEndsAt('');
    setFlStatus('published');
  };

  const startEditFlash = (item: ClubFlashSaleItem) => {
    setEditingFlashId(item.id);
    setFlTitle(item.title);
    setFlDescription(item.description);
    setFlCover(item.coverUrl);
    setFlPriceLabel(item.priceLabel);
    setFlPriceAmount(item.priceAmount !== null && item.priceAmount !== undefined ? String(item.priceAmount) : '');
    setFlCurrency(item.currency || 'FCFA');
    setFlAvailability(item.availabilityLabel);
    setFlConditions(item.conditions);
    setFlActionLabel(item.actionLabel || 'Accéder à l’offre');
    setFlActionUrl(item.actionUrl);
    setFlEventId(item.eventId || '');
    setFlStartsAt(toDateTimeLocal(item.startsAt));
    setFlEndsAt(toDateTimeLocal(item.endsAt));
    setFlStatus(item.status);
  };

  const handleSaveFlashSale = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!flTitle.trim()) return;
    setSavingKey('flash_form');
    try {
      const parsedAmount = flPriceAmount.trim() !== '' && Number.isFinite(Number(flPriceAmount))
        ? Number(flPriceAmount)
        : null;
      const res = await apiFetchJson<{ success: boolean; flashSale: ClubFlashSaleItem }>(
        '/api/admin/loyalty/flash-sales',
        {
          method: 'POST',
          body: JSON.stringify({
            id: editingFlashId || undefined,
            title: flTitle.trim(),
            description: flDescription.trim(),
            coverUrl: flCover.trim(),
            priceLabel: flPriceLabel.trim(),
            priceAmount: parsedAmount,
            currency: flCurrency.trim() || 'FCFA',
            availabilityLabel: flAvailability.trim(),
            conditions: flConditions.trim(),
            actionLabel: flActionLabel.trim() || 'Accéder à l’offre',
            actionUrl: flActionUrl.trim(),
            eventId: flEventId || null,
            startsAt: toIsoOrNull(flStartsAt),
            endsAt: toIsoOrNull(flEndsAt),
            status: flStatus,
          }),
        }
      );
      setFlashSales((prev) => {
        const exists = prev.some((item) => item.id === res.flashSale.id);
        return exists
          ? prev.map((item) => (item.id === res.flashSale.id ? res.flashSale : item))
          : [res.flashSale, ...prev];
      });
      resetFlashForm();
      emitStoreSync('loyalty_flash_sale');
      showToast(editingFlashId ? 'Vente flash mise à jour.' : 'Vente flash enregistrée.', 'success');
    } catch (err: any) {
      showToast(err.message || 'Impossible d’enregistrer cette vente flash.', 'error');
    } finally {
      setSavingKey(null);
    }
  };

  const handleToggleFlashStatus = async (item: ClubFlashSaleItem) => {
    const nextStatus = item.status === 'published' ? 'archived' : 'published';
    setSavingKey(`flash_status_${item.id}`);
    try {
      const res = await apiFetchJson<{ success: boolean; flashSale: ClubFlashSaleItem }>(
        '/api/admin/loyalty/flash-sales',
        {
          method: 'POST',
          body: JSON.stringify({ id: item.id, status: nextStatus }),
        }
      );
      setFlashSales((prev) => prev.map((f) => (f.id === item.id ? res.flashSale : f)));
      emitStoreSync('loyalty_flash_sale');
      showToast(nextStatus === 'published' ? 'Vente flash publiée.' : 'Vente flash archivée.', 'info');
    } catch (err: any) {
      showToast(err.message || 'Mise à jour impossible.', 'error');
    } finally {
      setSavingKey(null);
    }
  };

  const handleDeleteFlashSale = async (id: string) => {
    setSavingKey(`flash_del_${id}`);
    try {
      await apiFetchJson(`/api/admin/loyalty/flash-sales/${id}`, { method: 'DELETE' });
      setFlashSales((prev) => prev.filter((f) => f.id !== id));
      if (editingFlashId === id) resetFlashForm();
      emitStoreSync('loyalty_flash_sale');
      showToast('Vente flash supprimée.', 'info');
    } catch (err: any) {
      showToast(err.message || 'Suppression impossible.', 'error');
    } finally {
      setSavingKey(null);
    }
  };

  // --- Computed summaries ---
  const activeChallengesCount = useMemo(
    () => challenges.filter((c) => c.status === 'active').length,
    [challenges]
  );
  const validatedReferralsCount = useMemo(
    () => referrals.filter((r) => r.status === 'validated').length,
    [referrals]
  );
  const publishedSurprisesCount = useMemo(
    () => surprises.filter((s) => s.status === 'published' && !isExpiredIso(s.endsAt)).length,
    [surprises]
  );
  const activeFlashSalesCount = useMemo(
    () => flashSales.filter((f) => f.status === 'published' && !isExpiredIso(f.endsAt)).length,
    [flashSales]
  );

  const referralRules = useMemo(
    () => rules.filter((r) => r.key.includes('referral')),
    [rules]
  );

  const filteredReferrals = useMemo(() => {
    if (referralFilter === 'all') return referrals;
    return referrals.filter((r) => r.status === referralFilter);
  }, [referrals, referralFilter]);

  const challengeMap = useMemo(() => {
    const map = new Map<string, LoyaltyChallenge>();
    challenges.forEach((c) => map.set(c.id, c));
    return map;
  }, [challenges]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-5">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#a3a3a3]">
            Club &amp; Fidélité · Accumulation &amp; Avantages
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-white">
            Gift Points &amp; Parrainage
          </h1>
          <p className="text-sm text-[#a3a3a3]">
            Pilotez les défis, les règles de parrainage, les surprises et les ventes flash publiés sur LUMAREEL.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setCurrentPage('rewards')}
          className="inline-flex items-center gap-2 rounded-md border border-white/15 bg-[#121212] px-3.5 py-2 text-xs font-medium text-white transition hover:border-white/30 hover:bg-[#1a1a1a] whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          Voir Gift Points public
        </button>
      </div>

      {/* Summary metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-4">
          <p className="text-[10px] uppercase tracking-[0.14em] text-[#8a8a8a]">Défis actifs</p>
          <p className="mt-1.5 text-2xl font-semibold tabular-nums text-white">{activeChallengesCount}</p>
        </div>
        <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-4">
          <p className="text-[10px] uppercase tracking-[0.14em] text-[#8a8a8a]">Parrainages validés</p>
          <p className="mt-1.5 text-2xl font-semibold tabular-nums text-white">{validatedReferralsCount}</p>
        </div>
        <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-4">
          <p className="text-[10px] uppercase tracking-[0.14em] text-[#8a8a8a]">Surprises actives</p>
          <p className="mt-1.5 text-2xl font-semibold tabular-nums text-white">{publishedSurprisesCount}</p>
        </div>
        <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-4">
          <p className="text-[10px] uppercase tracking-[0.14em] text-[#8a8a8a]">Ventes flash actives</p>
          <p className="mt-1.5 text-2xl font-semibold tabular-nums text-white">{activeFlashSalesCount}</p>
        </div>
      </div>

      {/* 4 Pillar Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-white/10 pb-4">
        {[
          { id: 'challenges' as const, label: 'Défis', icon: Target },
          { id: 'referral' as const, label: 'Parrainage', icon: Users },
          { id: 'surprises' as const, label: 'Surprises', icon: Gift },
          { id: 'flash_sales' as const, label: 'Ventes flash', icon: Zap },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-2 rounded-md px-4 py-2 text-xs font-semibold transition whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'bg-white text-black'
                  : 'border border-white/10 bg-[#0d0d0d] text-[#a3a3a3] hover:border-white/25 hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="py-20 flex flex-col items-center justify-center gap-3 text-[#8a8a8a] text-xs">
          <Loader2 className="w-5 h-5 animate-spin" />
          <span>Chargement du module Gift Points &amp; Parrainage…</span>
        </div>
      ) : (
        <>
          {/* ==================== TAB 1: DÉFIS ==================== */}
          {tab === 'challenges' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Create / Edit Challenge Form */}
                <form
                  onSubmit={handleSaveChallenge}
                  className="lg:col-span-5 rounded-lg border border-white/10 bg-[#0d0d0d] p-5 space-y-4 self-start"
                >
                  <div className="flex items-center justify-between border-b border-white/10 pb-3">
                    <div>
                      <h2 className="text-sm font-semibold text-white">
                        {editingChallengeId ? 'Modifier le défi' : 'Nouveau défi'}
                      </h2>
                      <p className="text-[11px] text-[#8a8a8a] mt-0.5">
                        Les Gift Points ne sont crédités qu’après validation réelle côté serveur.
                      </p>
                    </div>
                    {editingChallengeId && (
                      <button
                        type="button"
                        onClick={resetChallengeForm}
                        className="p-1.5 rounded-md border border-white/10 text-[#a3a3a3] hover:text-white cursor-pointer"
                        title="Annuler la modification"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-medium text-[#b5b5b5]">Titre du défi *</label>
                    <input
                      type="text"
                      required
                      value={chTitle}
                      onChange={(e) => setChTitle(e.target.value)}
                      placeholder="Ex : Assister à 2 concerts cette saison"
                      className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white placeholder:text-[#666] focus:border-white/30 focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-medium text-[#b5b5b5]">Description</label>
                    <textarea
                      rows={2}
                      value={chDescription}
                      onChange={(e) => setChDescription(e.target.value)}
                      placeholder="Expliquez clairement l’objectif du défi."
                      className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white placeholder:text-[#666] focus:border-white/30 focus:outline-none resize-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-medium text-[#b5b5b5]">Conditions de validation</label>
                    <input
                      type="text"
                      value={chConditions}
                      onChange={(e) => setChConditions(e.target.value)}
                      placeholder="Ex : Billet scanné à l’entrée ou vérification par l’équipe"
                      className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white placeholder:text-[#666] focus:border-white/30 focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-medium text-[#b5b5b5]">Gift Points attribués</label>
                      <input
                        type="number"
                        min={0}
                        required
                        value={chPoints}
                        onChange={(e) => setChPoints(Number(e.target.value))}
                        className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white tabular-nums focus:border-white/30 focus:outline-none"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-medium text-[#b5b5b5]">Statut</label>
                      <select
                        value={chStatus}
                        onChange={(e) => setChStatus(e.target.value as LoyaltyChallenge['status'])}
                        className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white focus:border-white/30 focus:outline-none"
                      >
                        <option value="draft">Brouillon</option>
                        <option value="active">Actif</option>
                        <option value="paused">En pause</option>
                        <option value="ended">Terminé</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-medium text-[#b5b5b5]">Mode de validation</label>
                      <select
                        value={chValidationMode}
                        onChange={(e) => setChValidationMode(e.target.value as 'automatic' | 'admin')}
                        className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white focus:border-white/30 focus:outline-none"
                      >
                        <option value="admin">Validation administrateur</option>
                        <option value="automatic">Automatique (règle serveur)</option>
                      </select>
                    </div>
                    {chValidationMode === 'automatic' && (
                      <div className="space-y-1.5">
                        <label className="block text-[11px] font-medium text-[#b5b5b5]">Règle serveur liée</label>
                        <select
                          value={chRuleKey}
                          onChange={(e) => setChRuleKey(e.target.value)}
                          className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white focus:border-white/30 focus:outline-none"
                        >
                          <option value="">Aucune règle spécifique</option>
                          {rules.map((r) => (
                            <option key={r.key} value={r.key}>
                              {r.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-medium text-[#b5b5b5]">Début (optionnel)</label>
                      <input
                        type="datetime-local"
                        value={chStartsAt}
                        onChange={(e) => setChStartsAt(e.target.value)}
                        className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white focus:border-white/30 focus:outline-none"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-medium text-[#b5b5b5]">Fin (optionnel)</label>
                      <input
                        type="datetime-local"
                        value={chEndsAt}
                        onChange={(e) => setChEndsAt(e.target.value)}
                        className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white focus:border-white/30 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-2">
                    {editingChallengeId && (
                      <button
                        type="button"
                        onClick={resetChallengeForm}
                        className="rounded-md border border-white/15 px-3.5 py-2 text-xs font-medium text-[#b5b5b5] hover:text-white cursor-pointer"
                      >
                        Annuler
                      </button>
                    )}
                    <button
                      type="submit"
                      disabled={savingKey === 'challenge_form'}
                      className="inline-flex items-center gap-1.5 rounded-md bg-white px-4 py-2 text-xs font-semibold text-black hover:bg-neutral-200 disabled:opacity-50 cursor-pointer"
                    >
                      {editingChallengeId ? <Save className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                      <span>{editingChallengeId ? 'Enregistrer' : 'Créer le défi'}</span>
                    </button>
                  </div>
                </form>

                {/* Challenges List */}
                <div className="lg:col-span-7 space-y-4">
                  <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-5 space-y-4">
                    <div className="flex items-center justify-between border-b border-white/10 pb-3">
                      <h2 className="text-sm font-semibold text-white">Défis configurés ({challenges.length})</h2>
                    </div>

                    {challenges.length === 0 ? (
                      <p className="py-10 text-center text-xs text-[#8a8a8a]">
                        Aucun défi configuré pour le moment. Créez votre premier défi pour le rendre visible dans la section Défis.
                      </p>
                    ) : (
                      <div className="space-y-3">
                        {challenges.map((ch) => (
                          <div
                            key={ch.id}
                            className="rounded-md border border-white/10 bg-[#121212] p-4 space-y-3"
                          >
                            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                              <div className="space-y-1 min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <h3 className="text-sm font-semibold text-white">{ch.title}</h3>
                                  <span className="rounded border border-white/15 bg-white/5 px-2 py-0.5 text-[10px] font-semibold tabular-nums text-white">
                                    +{ch.points} GP
                                  </span>
                                  <span
                                    className={`rounded px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider ${
                                      ch.status === 'active'
                                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/25'
                                        : ch.status === 'paused'
                                          ? 'bg-amber-500/15 text-amber-300 border border-amber-500/25'
                                          : 'bg-white/5 text-[#9a9a9a] border border-white/10'
                                    }`}
                                  >
                                    {ch.status === 'active'
                                      ? 'Actif'
                                      : ch.status === 'paused'
                                        ? 'En pause'
                                        : ch.status === 'ended'
                                          ? 'Terminé'
                                          : 'Brouillon'}
                                  </span>
                                </div>
                                {ch.description && (
                                  <p className="text-xs text-[#a3a3a3] leading-relaxed">{ch.description}</p>
                                )}
                                {ch.conditions && (
                                  <p className="text-[11px] text-[#7a7a7a]">Conditions : {ch.conditions}</p>
                                )}
                                <div className="flex flex-wrap items-center gap-3 pt-1 text-[10px] text-[#7a7a7a]">
                                  <span>
                                    Validation :{' '}
                                    {ch.validationMode === 'automatic' ? 'Automatique' : 'Administrateur'}
                                  </span>
                                  {(ch.startsAt || ch.endsAt) && (
                                    <span className="inline-flex items-center gap-1">
                                      <Calendar className="w-3 h-3" />
                                      {ch.startsAt ? formatDateShort(ch.startsAt) : 'Immédiat'} →{' '}
                                      {ch.endsAt ? formatDateShort(ch.endsAt) : 'Sans fin'}
                                    </span>
                                  )}
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setValidatingChallengeId(
                                      validatingChallengeId === ch.id ? null : ch.id
                                    );
                                    setValidateEmail('');
                                    setValidateName('');
                                  }}
                                  className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-white/10 cursor-pointer"
                                  title="Valider ce défi pour un membre"
                                >
                                  <UserCheck className="w-3.5 h-3.5" />
                                  <span>Valider</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={savingKey === `ch_status_${ch.id}`}
                                  onClick={() =>
                                    handleQuickChallengeStatus(
                                      ch,
                                      ch.status === 'active' ? 'paused' : 'active'
                                    )
                                  }
                                  className="rounded-md border border-white/10 px-2.5 py-1.5 text-[11px] text-[#b5b5b5] hover:border-white/25 hover:text-white cursor-pointer"
                                >
                                  {ch.status === 'active' ? 'Mettre en pause' : 'Activer'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => startEditChallenge(ch)}
                                  className="p-1.5 rounded-md border border-white/10 text-[#b5b5b5] hover:text-white hover:border-white/25 cursor-pointer"
                                  title="Modifier"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={savingKey === `ch_del_${ch.id}`}
                                  onClick={() => handleDeleteChallenge(ch.id)}
                                  className="p-1.5 rounded-md border border-white/10 text-red-400 hover:bg-red-500/10 cursor-pointer"
                                  title="Supprimer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>

                            {/* Inline member validation form */}
                            {validatingChallengeId === ch.id && (
                              <form
                                onSubmit={handleValidateChallengeForMember}
                                className="mt-2 pt-3 border-t border-white/10 space-y-2.5"
                              >
                                <p className="text-[11px] text-[#b5b5b5]">
                                  Attribuer la validation de « {ch.title} » (+{ch.points} GP) à un membre vérifié :
                                </p>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                  <input
                                    type="email"
                                    required
                                    list="loyalty-members-datalist"
                                    value={validateEmail}
                                    onChange={(e) => setValidateEmail(e.target.value)}
                                    placeholder="Email du membre"
                                    className="rounded-md border border-white/15 bg-black px-3 py-1.5 text-xs text-white placeholder:text-[#666] focus:outline-none focus:border-white/35"
                                  />
                                  <input
                                    type="text"
                                    value={validateName}
                                    onChange={(e) => setValidateName(e.target.value)}
                                    placeholder="Nom (optionnel)"
                                    className="rounded-md border border-white/15 bg-black px-3 py-1.5 text-xs text-white placeholder:text-[#666] focus:outline-none focus:border-white/35"
                                  />
                                </div>
                                <datalist id="loyalty-members-datalist">
                                  {members.map((m) => (
                                    <option key={m.userKey} value={m.email}>
                                      {m.name}
                                    </option>
                                  ))}
                                </datalist>
                                <div className="flex items-center justify-end gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setValidatingChallengeId(null)}
                                    className="rounded-md border border-white/10 px-3 py-1.5 text-[11px] text-[#a3a3a3] hover:text-white cursor-pointer"
                                  >
                                    Fermer
                                  </button>
                                  <button
                                    type="submit"
                                    disabled={savingKey === `ch_val_${ch.id}`}
                                    className="inline-flex items-center gap-1.5 rounded-md bg-white px-3.5 py-1.5 text-[11px] font-semibold text-black hover:bg-neutral-200 disabled:opacity-50 cursor-pointer"
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    <span>Confirmer la validation</span>
                                  </button>
                                </div>
                              </form>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Recent challenge validations */}
                  {challengeValidations.length > 0 && (
                    <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-5 space-y-3">
                      <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-[#a3a3a3]">
                        Validations de défis récentes ({challengeValidations.length})
                      </h3>
                      <div className="divide-y divide-white/10 max-h-60 overflow-y-auto pr-1">
                        {challengeValidations.slice(0, 20).map((val) => {
                          const challengeTitle =
                            challengeMap.get(val.challengeId)?.title || 'Défi LUMAREEL';
                          return (
                            <div
                              key={val.id}
                              className="py-2.5 flex items-center justify-between gap-3 text-xs"
                            >
                              <div className="min-w-0">
                                <p className="font-medium text-white truncate">{challengeTitle}</p>
                                <p className="text-[11px] text-[#8a8a8a] truncate">
                                  {val.userName || val.userEmail} ({val.userEmail}) ·{' '}
                                  {formatDateShort(val.validatedAt || val.createdAt)}
                                </p>
                              </div>
                              <span className="shrink-0 font-semibold tabular-nums text-emerald-300">
                                +{val.pointsAwarded} GP
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Automatic Earning Rules */}
              <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-5 space-y-4">
                <div className="flex items-start gap-2.5 border-b border-white/10 pb-3">
                  <Sliders className="w-4 h-4 text-[#a3a3a3] mt-0.5 shrink-0" />
                  <div>
                    <h2 className="text-sm font-semibold text-white">
                      Règles automatiques d’acquisition de Gift Points
                    </h2>
                    <p className="text-[11px] text-[#8a8a8a] mt-0.5">
                      Ces règles attribuent automatiquement des Gift Points lors d’actions vérifiées côté serveur (achats confirmés, parrainages validés, activations de carte).
                    </p>
                  </div>
                </div>

                <div className="space-y-2.5">
                  {rules.map((rule) => (
                    <div
                      key={rule.key}
                      className="rounded-md border border-white/10 bg-[#121212] p-3.5 grid grid-cols-1 lg:grid-cols-12 gap-3 items-center"
                    >
                      <div className="lg:col-span-5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-semibold text-white">{rule.label}</span>
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-white/5 text-[#8a8a8a]">
                            {rule.key}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#8a8a8a] mt-1">{rule.description}</p>
                      </div>

                      <div className="lg:col-span-2">
                        <label className="block text-[10px] uppercase tracking-wider text-[#7a7a7a] mb-1">
                          Gift Points
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={rule.points}
                          onChange={(e) =>
                            setRules((prev) =>
                              prev.map((r) =>
                                r.key === rule.key ? { ...r, points: Number(e.target.value) } : r
                              )
                            )
                          }
                          className="w-full rounded-md border border-white/10 bg-black px-3 py-1.5 text-xs font-semibold tabular-nums text-white"
                        />
                      </div>

                      <div className="lg:col-span-2">
                        <label className="block text-[10px] uppercase tracking-wider text-[#7a7a7a] mb-1">
                          Plafond / membre
                        </label>
                        <input
                          type="number"
                          min={1}
                          placeholder="Illimité"
                          value={rule.maxPerUser ?? ''}
                          onChange={(e) =>
                            setRules((prev) =>
                              prev.map((r) =>
                                r.key === rule.key
                                  ? {
                                      ...r,
                                      maxPerUser:
                                        e.target.value === '' ? null : Number(e.target.value),
                                    }
                                  : r
                              )
                            )
                          }
                          className="w-full rounded-md border border-white/10 bg-black px-3 py-1.5 text-xs text-white"
                        />
                      </div>

                      <div className="lg:col-span-3 flex items-center justify-end gap-3">
                        <label className="flex items-center gap-1.5 text-xs text-[#b5b5b5] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={rule.isActive}
                            onChange={(e) =>
                              setRules((prev) =>
                                prev.map((r) =>
                                  r.key === rule.key ? { ...r, isActive: e.target.checked } : r
                                )
                              )
                            }
                            className="accent-white"
                          />
                          <span>Active</span>
                        </label>
                        <button
                          type="button"
                          disabled={savingKey === `rule_${rule.key}`}
                          onClick={() => handleSaveRule(rule)}
                          className="inline-flex items-center gap-1.5 rounded-md bg-white px-3 py-1.5 text-[11px] font-semibold text-black hover:bg-neutral-200 disabled:opacity-50 cursor-pointer"
                        >
                          <Save className="w-3.5 h-3.5" />
                          <span>Enregistrer</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ==================== TAB 2: PARRAINAGE ==================== */}
          {tab === 'referral' && (
            <div className="space-y-6">
              {/* Referral Rules Quick Config */}
              {referralRules.length > 0 && (
                <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-5 space-y-4">
                  <div className="border-b border-white/10 pb-3">
                    <h2 className="text-sm font-semibold text-white">Règles de parrainage actives</h2>
                    <p className="text-[11px] text-[#8a8a8a] mt-0.5">
                      Définissez le nombre de Gift Points attribués automatiquement lorsqu’un parrainage remplit les conditions réelles.
                    </p>
                  </div>
                  <div className="space-y-2.5">
                    {referralRules.map((rule) => (
                      <div
                        key={rule.key}
                        className="rounded-md border border-white/10 bg-[#121212] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-white">{rule.label}</p>
                          <p className="text-[11px] text-[#8a8a8a] mt-0.5">{rule.description}</p>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <div className="w-28">
                            <input
                              type="number"
                              min={0}
                              value={rule.points}
                              onChange={(e) =>
                                setRules((prev) =>
                                  prev.map((r) =>
                                    r.key === rule.key
                                      ? { ...r, points: Number(e.target.value) }
                                      : r
                                  )
                                )
                              }
                              className="w-full rounded-md border border-white/10 bg-black px-3 py-1.5 text-xs font-semibold tabular-nums text-white"
                            />
                          </div>
                          <label className="flex items-center gap-1.5 text-xs text-[#b5b5b5] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={rule.isActive}
                              onChange={(e) =>
                                setRules((prev) =>
                                  prev.map((r) =>
                                    r.key === rule.key ? { ...r, isActive: e.target.checked } : r
                                  )
                                )
                              }
                              className="accent-white"
                            />
                            <span>Actif</span>
                          </label>
                          <button
                            type="button"
                            disabled={savingKey === `rule_${rule.key}`}
                            onClick={() => handleSaveRule(rule)}
                            className="inline-flex items-center gap-1.5 rounded-md bg-white px-3 py-1.5 text-[11px] font-semibold text-black hover:bg-neutral-200 disabled:opacity-50 cursor-pointer"
                          >
                            <Save className="w-3.5 h-3.5" />
                            <span>Enregistrer</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Referrals Tracking & Anti-abuse Moderation */}
                <div className="lg:col-span-7 rounded-lg border border-white/10 bg-[#0d0d0d] p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-3">
                    <div className="flex items-center gap-2">
                      <ShieldAlert className="w-4 h-4 text-[#a3a3a3]" />
                      <h2 className="text-sm font-semibold text-white">
                        Suivi des parrainages ({filteredReferrals.length})
                      </h2>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          { id: 'all', label: 'Tous' },
                          { id: 'pending', label: 'En attente' },
                          { id: 'verifying', label: 'En vérification' },
                          { id: 'validated', label: 'Validés' },
                          { id: 'rejected', label: 'Refusés' },
                        ] as const
                      ).map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setReferralFilter(f.id)}
                          className={`rounded px-2.5 py-1 text-[10px] font-semibold transition cursor-pointer ${
                            referralFilter === f.id
                              ? 'bg-white text-black'
                              : 'border border-white/10 bg-[#141414] text-[#9a9a9a] hover:text-white'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {filteredReferrals.length === 0 ? (
                    <p className="py-10 text-center text-xs text-[#8a8a8a]">
                      Aucun parrainage dans cette catégorie pour le moment.
                    </p>
                  ) : (
                    <div className="space-y-2.5 max-h-[460px] overflow-y-auto pr-1">
                      {filteredReferrals.map((ref) => (
                        <div
                          key={ref.id}
                          className="rounded-md border border-white/10 bg-[#121212] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-xs font-semibold text-white truncate">
                              {ref.referrerEmail} → {ref.refereeEmail}
                            </p>
                            <p className="text-[11px] text-[#8a8a8a]">
                              Code {ref.referralCode} · {formatDateShort(ref.createdAt)}
                              {ref.status === 'validated' && ref.rewardPoints > 0
                                ? ` · +${ref.rewardPoints} GP`
                                : ''}
                            </p>
                            {ref.rejectionReason && (
                              <p className="text-[10px] text-[#a3a3a3]">{ref.rejectionReason}</p>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <span
                              className={`rounded px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${
                                ref.status === 'validated'
                                  ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/25'
                                  : ref.status === 'rejected'
                                    ? 'bg-red-500/15 text-red-300 border border-red-500/25'
                                    : ref.status === 'verifying'
                                      ? 'bg-white/10 text-white border border-white/20'
                                      : 'bg-amber-500/15 text-amber-300 border border-amber-500/25'
                              }`}
                            >
                              {ref.status === 'validated'
                                ? 'Validé'
                                : ref.status === 'rejected'
                                  ? 'Refusé'
                                  : ref.status === 'verifying'
                                    ? 'En vérification'
                                    : 'En attente'}
                            </span>

                            {ref.status !== 'validated' && (
                              <>
                                {ref.status !== 'verifying' && (
                                  <button
                                    type="button"
                                    disabled={savingKey === `ref_${ref.id}`}
                                    onClick={() => handleUpdateReferralStatus(ref.id, 'verifying')}
                                    className="rounded border border-white/15 px-2 py-1 text-[10px] text-[#d4d4d4] hover:bg-white/10 cursor-pointer"
                                    title="Placer en vérification"
                                  >
                                    Vérifier
                                  </button>
                                )}
                                {ref.status !== 'rejected' && (
                                  <button
                                    type="button"
                                    disabled={savingKey === `ref_${ref.id}`}
                                    onClick={() => handleUpdateReferralStatus(ref.id, 'rejected')}
                                    className="p-1.5 rounded border border-red-500/25 bg-red-500/10 text-red-300 hover:bg-red-500/20 cursor-pointer"
                                    title="Refuser ce parrainage"
                                  >
                                    <Ban className="w-3 h-3" />
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Member Balances (Read-only, accumulation-only) */}
                <div className="lg:col-span-5 rounded-lg border border-white/10 bg-[#0d0d0d] p-5 space-y-4">
                  <div className="border-b border-white/10 pb-3">
                    <h2 className="text-sm font-semibold text-white">
                      Soldes Gift Points des membres ({members.length})
                    </h2>
                    <p className="text-[11px] text-[#8a8a8a] mt-0.5">
                      Lecture seule · Cumul calculé côté serveur sans perte ni réinitialisation.
                    </p>
                  </div>

                  {members.length === 0 ? (
                    <p className="py-10 text-center text-xs text-[#8a8a8a]">
                      Aucun membre enregistré pour le moment.
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1">
                      {members.map((m) => (
                        <div
                          key={m.userKey}
                          className="rounded-md border border-white/10 bg-[#121212] p-3 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-white truncate">{m.name}</p>
                            <p className="text-[11px] text-[#8a8a8a] truncate">{m.email}</p>
                            <p className="text-[10px] font-mono text-[#6f6f6f] mt-0.5">
                              {m.referralCode} · {m.validatedReferrals} parrainage(s) validé(s)
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="text-sm font-semibold tabular-nums text-white">
                              {m.balance.toLocaleString('fr-FR')} GP
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ==================== TAB 3: SURPRISES ==================== */}
          {tab === 'surprises' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Create / Edit Surprise Form */}
              <form
                onSubmit={handleSaveSurprise}
                className="lg:col-span-5 rounded-lg border border-white/10 bg-[#0d0d0d] p-5 space-y-4 self-start"
              >
                <div className="flex items-center justify-between border-b border-white/10 pb-3">
                  <div>
                    <h2 className="text-sm font-semibold text-white">
                      {editingSurpriseId ? 'Modifier la surprise' : 'Nouvelle surprise'}
                    </h2>
                    <p className="text-[11px] text-[#8a8a8a] mt-0.5">
                      Cadeau, privilège ou attention spéciale offerte par LUMAREEL (sans dépense de points).
                    </p>
                  </div>
                  {editingSurpriseId && (
                    <button
                      type="button"
                      onClick={resetSurpriseForm}
                      className="p-1.5 rounded-md border border-white/10 text-[#a3a3a3] hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[11px] font-medium text-[#b5b5b5]">Titre *</label>
                  <input
                    type="text"
                    required
                    value={surpTitle}
                    onChange={(e) => setSurpTitle(e.target.value)}
                    placeholder="Ex : Invitation répétition privée"
                    className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white placeholder:text-[#666] focus:border-white/30 focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-medium text-[#b5b5b5]">Nature / Badge</label>
                    <input
                      type="text"
                      value={surpNature}
                      onChange={(e) => setSurpNature(e.target.value)}
                      placeholder="Ex : Accès privé, Cadeau"
                      className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white placeholder:text-[#666] focus:border-white/30 focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-medium text-[#b5b5b5]">Statut</label>
                    <select
                      value={surpStatus}
                      onChange={(e) => setSurpStatus(e.target.value as ClubSurpriseItem['status'])}
                      className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white focus:border-white/30 focus:outline-none"
                    >
                      <option value="draft">Brouillon</option>
                      <option value="published">Publiée</option>
                      <option value="archived">Archivée</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[11px] font-medium text-[#b5b5b5]">Description</label>
                  <textarea
                    rows={3}
                    value={surpDescription}
                    onChange={(e) => setSurpDescription(e.target.value)}
                    placeholder="Décrivez précisément la surprise et comment les membres peuvent en bénéficier."
                    className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white placeholder:text-[#666] focus:border-white/30 focus:outline-none resize-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[11px] font-medium text-[#b5b5b5]">Visuel (optionnel)</label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={surpCover}
                      onChange={(e) => setSurpCover(e.target.value)}
                      placeholder="https://… ou sélection depuis la médiathèque"
                      className="flex-1 rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs font-mono text-white placeholder:text-[#666] focus:border-white/30 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setPickerTarget('surprise')}
                      className="rounded-md border border-white/15 bg-[#181818] px-3 text-white hover:bg-[#222] cursor-pointer"
                      title="Choisir dans la médiathèque"
                    >
                      <ImageIcon className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-medium text-[#b5b5b5]">Disponibilité</label>
                    <input
                      type="text"
                      value={surpAvailability}
                      onChange={(e) => setSurpAvailability(e.target.value)}
                      placeholder="Ex : Membres LUMAREEL"
                      className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white placeholder:text-[#666] focus:border-white/30 focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-medium text-[#b5b5b5]">Conditions</label>
                    <input
                      type="text"
                      value={surpConditions}
                      onChange={(e) => setSurpConditions(e.target.value)}
                      placeholder="Ex : Sur présentation du compte"
                      className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white placeholder:text-[#666] focus:border-white/30 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-medium text-[#b5b5b5]">Début (optionnel)</label>
                    <input
                      type="datetime-local"
                      value={surpStartsAt}
                      onChange={(e) => setSurpStartsAt(e.target.value)}
                      className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white focus:border-white/30 focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-medium text-[#b5b5b5]">Fin (optionnel)</label>
                    <input
                      type="datetime-local"
                      value={surpEndsAt}
                      onChange={(e) => setSurpEndsAt(e.target.value)}
                      className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white focus:border-white/30 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-2">
                  {editingSurpriseId && (
                    <button
                      type="button"
                      onClick={resetSurpriseForm}
                      className="rounded-md border border-white/15 px-3.5 py-2 text-xs font-medium text-[#b5b5b5] hover:text-white cursor-pointer"
                    >
                      Annuler
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={savingKey === 'surprise_form'}
                    className="inline-flex items-center gap-1.5 rounded-md bg-white px-4 py-2 text-xs font-semibold text-black hover:bg-neutral-200 disabled:opacity-50 cursor-pointer"
                  >
                    {editingSurpriseId ? <Save className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                    <span>{editingSurpriseId ? 'Enregistrer' : 'Publier la surprise'}</span>
                  </button>
                </div>
              </form>

              {/* Surprises List */}
              <div className="lg:col-span-7 rounded-lg border border-white/10 bg-[#0d0d0d] p-5 space-y-4">
                <div className="border-b border-white/10 pb-3">
                  <h2 className="text-sm font-semibold text-white">
                    Surprises configurées ({surprises.length})
                  </h2>
                </div>

                {surprises.length === 0 ? (
                  <p className="py-10 text-center text-xs text-[#8a8a8a]">
                    Aucune surprise publiée pour le moment. Tant qu’aucune surprise n’est publiée, la page publique affiche un état vide sobre.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {surprises.map((s) => {
                      const expired = isExpiredIso(s.endsAt);
                      return (
                        <div
                          key={s.id}
                          className="rounded-md border border-white/10 bg-[#121212] p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                        >
                          <div className="flex items-start gap-3 min-w-0">
                            {s.coverUrl ? (
                              <img
                                src={s.coverUrl}
                                alt={s.title}
                                className="w-14 h-14 rounded-md object-cover border border-white/10 shrink-0"
                              />
                            ) : (
                              <div className="w-14 h-14 rounded-md border border-white/10 bg-white/[0.03] flex items-center justify-center shrink-0">
                                <Gift className="w-5 h-5 text-[#666]" />
                              </div>
                            )}
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <h3 className="text-sm font-semibold text-white">{s.title}</h3>
                                {s.natureLabel && (
                                  <span className="rounded border border-white/15 bg-white/5 px-2 py-0.5 text-[10px] text-[#d4d4d4]">
                                    {s.natureLabel}
                                  </span>
                                )}
                                <span
                                  className={`rounded px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider ${
                                    expired
                                      ? 'bg-red-500/15 text-red-300 border border-red-500/25'
                                      : s.status === 'published'
                                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/25'
                                        : 'bg-white/5 text-[#9a9a9a] border border-white/10'
                                  }`}
                                >
                                  {expired
                                    ? 'Expirée'
                                    : s.status === 'published'
                                      ? 'Publiée'
                                      : s.status === 'archived'
                                        ? 'Archivée'
                                        : 'Brouillon'}
                                </span>
                              </div>
                              {s.description && (
                                <p className="text-xs text-[#a3a3a3] line-clamp-2">{s.description}</p>
                              )}
                              <div className="flex flex-wrap items-center gap-3 text-[10px] text-[#7a7a7a]">
                                {s.availabilityLabel && <span>{s.availabilityLabel}</span>}
                                {(s.startsAt || s.endsAt) && (
                                  <span className="inline-flex items-center gap-1">
                                    <Clock className="w-3 h-3" />
                                    {s.startsAt ? formatDateShort(s.startsAt) : 'Immédiat'} →{' '}
                                    {s.endsAt ? formatDateShort(s.endsAt) : 'Sans fin'}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={savingKey === `surp_status_${s.id}`}
                              onClick={() => handleToggleSurpriseStatus(s)}
                              className="rounded-md border border-white/10 px-2.5 py-1.5 text-[11px] text-[#b5b5b5] hover:border-white/25 hover:text-white cursor-pointer"
                            >
                              {s.status === 'published' ? 'Archiver' : 'Publier'}
                            </button>
                            <button
                              type="button"
                              onClick={() => startEditSurprise(s)}
                              className="p-1.5 rounded-md border border-white/10 text-[#b5b5b5] hover:text-white hover:border-white/25 cursor-pointer"
                              title="Modifier"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={savingKey === `surp_del_${s.id}`}
                              onClick={() => handleDeleteSurprise(s.id)}
                              className="p-1.5 rounded-md border border-white/10 text-red-400 hover:bg-red-500/10 cursor-pointer"
                              title="Supprimer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ==================== TAB 4: VENTES FLASH ==================== */}
          {tab === 'flash_sales' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Create / Edit Flash Sale Form */}
              <form
                onSubmit={handleSaveFlashSale}
                className="lg:col-span-5 rounded-lg border border-white/10 bg-[#0d0d0d] p-5 space-y-4 self-start"
              >
                <div className="flex items-center justify-between border-b border-white/10 pb-3">
                  <div>
                    <h2 className="text-sm font-semibold text-white">
                      {editingFlashId ? 'Modifier la vente flash' : 'Nouvelle vente flash'}
                    </h2>
                    <p className="text-[11px] text-[#8a8a8a] mt-0.5">
                      Offre ponctuelle limitée dans le temps. Les offres expirées sont automatiquement masquées du site public.
                    </p>
                  </div>
                  {editingFlashId && (
                    <button
                      type="button"
                      onClick={resetFlashForm}
                      className="p-1.5 rounded-md border border-white/10 text-[#a3a3a3] hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[11px] font-medium text-[#b5b5b5]">Titre de l’offre *</label>
                  <input
                    type="text"
                    required
                    value={flTitle}
                    onChange={(e) => setFlTitle(e.target.value)}
                    placeholder="Ex : Prévente membre — Tarif lancement"
                    className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white placeholder:text-[#666] focus:border-white/30 focus:outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[11px] font-medium text-[#b5b5b5]">Description</label>
                  <textarea
                    rows={2}
                    value={flDescription}
                    onChange={(e) => setFlDescription(e.target.value)}
                    placeholder="Détails de l’offre temporaire."
                    className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white placeholder:text-[#666] focus:border-white/30 focus:outline-none resize-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="sm:col-span-1 space-y-1.5">
                    <label className="block text-[11px] font-medium text-[#b5b5b5]">Tarif / Avantage</label>
                    <input
                      type="text"
                      value={flPriceLabel}
                      onChange={(e) => setFlPriceLabel(e.target.value)}
                      placeholder="Ex : -20 % membres"
                      className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white placeholder:text-[#666] focus:border-white/30 focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-medium text-[#b5b5b5]">Montant (opt.)</label>
                    <input
                      type="number"
                      min={0}
                      value={flPriceAmount}
                      onChange={(e) => setFlPriceAmount(e.target.value)}
                      placeholder="Ex : 15000"
                      className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs tabular-nums text-white placeholder:text-[#666] focus:border-white/30 focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-medium text-[#b5b5b5]">Devise</label>
                    <select
                      value={flCurrency}
                      onChange={(e) => setFlCurrency(e.target.value)}
                      className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white focus:border-white/30 focus:outline-none"
                    >
                      <option value="FCFA">FCFA</option>
                      <option value="EUR">EUR</option>
                      <option value="USD">USD</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[11px] font-medium text-[#b5b5b5]">Visuel (optionnel)</label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={flCover}
                      onChange={(e) => setFlCover(e.target.value)}
                      placeholder="https://… ou sélection depuis la médiathèque"
                      className="flex-1 rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs font-mono text-white placeholder:text-[#666] focus:border-white/30 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setPickerTarget('flash')}
                      className="rounded-md border border-white/15 bg-[#181818] px-3 text-white hover:bg-[#222] cursor-pointer"
                      title="Choisir dans la médiathèque"
                    >
                      <ImageIcon className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-medium text-[#b5b5b5]">Événement lié (optionnel)</label>
                    <select
                      value={flEventId}
                      onChange={(e) => setFlEventId(e.target.value)}
                      className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white focus:border-white/30 focus:outline-none"
                    >
                      <option value="">Aucun événement lié</option>
                      {events.map((ev) => (
                        <option key={ev.id} value={ev.id}>
                          {ev.title}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-medium text-[#b5b5b5]">Statut</label>
                    <select
                      value={flStatus}
                      onChange={(e) => setFlStatus(e.target.value as ClubFlashSaleItem['status'])}
                      className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white focus:border-white/30 focus:outline-none"
                    >
                      <option value="draft">Brouillon</option>
                      <option value="published">Publiée</option>
                      <option value="archived">Archivée</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-medium text-[#b5b5b5]">Début de validité</label>
                    <input
                      type="datetime-local"
                      value={flStartsAt}
                      onChange={(e) => setFlStartsAt(e.target.value)}
                      className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white focus:border-white/30 focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-medium text-[#b5b5b5]">Fin de validité</label>
                    <input
                      type="datetime-local"
                      value={flEndsAt}
                      onChange={(e) => setFlEndsAt(e.target.value)}
                      className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white focus:border-white/30 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-medium text-[#b5b5b5]">Disponibilité (opt.)</label>
                    <input
                      type="text"
                      value={flAvailability}
                      onChange={(e) => setFlAvailability(e.target.value)}
                      placeholder="Ex : 50 places disponibles"
                      className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white placeholder:text-[#666] focus:border-white/30 focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-medium text-[#b5b5b5]">Conditions (opt.)</label>
                    <input
                      type="text"
                      value={flConditions}
                      onChange={(e) => setFlConditions(e.target.value)}
                      placeholder="Ex : 1 billet par compte"
                      className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white placeholder:text-[#666] focus:border-white/30 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-medium text-[#b5b5b5]">Libellé du bouton</label>
                    <input
                      type="text"
                      value={flActionLabel}
                      onChange={(e) => setFlActionLabel(e.target.value)}
                      placeholder="Accéder à l’offre"
                      className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white placeholder:text-[#666] focus:border-white/30 focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-medium text-[#b5b5b5]">Lien externe (opt.)</label>
                    <input
                      type="text"
                      value={flActionUrl}
                      onChange={(e) => setFlActionUrl(e.target.value)}
                      placeholder="https://… (si aucun événement lié)"
                      className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs font-mono text-white placeholder:text-[#666] focus:border-white/30 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-2">
                  {editingFlashId && (
                    <button
                      type="button"
                      onClick={resetFlashForm}
                      className="rounded-md border border-white/15 px-3.5 py-2 text-xs font-medium text-[#b5b5b5] hover:text-white cursor-pointer"
                    >
                      Annuler
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={savingKey === 'flash_form'}
                    className="inline-flex items-center gap-1.5 rounded-md bg-white px-4 py-2 text-xs font-semibold text-black hover:bg-neutral-200 disabled:opacity-50 cursor-pointer"
                  >
                    {editingFlashId ? <Save className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                    <span>{editingFlashId ? 'Enregistrer' : 'Publier la vente flash'}</span>
                  </button>
                </div>
              </form>

              {/* Flash Sales List */}
              <div className="lg:col-span-7 rounded-lg border border-white/10 bg-[#0d0d0d] p-5 space-y-4">
                <div className="border-b border-white/10 pb-3">
                  <h2 className="text-sm font-semibold text-white">
                    Ventes flash configurées ({flashSales.length})
                  </h2>
                </div>

                {flashSales.length === 0 ? (
                  <p className="py-10 text-center text-xs text-[#8a8a8a]">
                    Aucune vente flash configurée pour le moment. Les offres actives apparaîtront automatiquement dans la carte Ventes flash.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {flashSales.map((item) => {
                      const expired = isExpiredIso(item.endsAt);
                      const linkedEv = item.eventId
                        ? events.find((ev) => ev.id === item.eventId)
                        : null;
                      return (
                        <div
                          key={item.id}
                          className="rounded-md border border-white/10 bg-[#121212] p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                        >
                          <div className="flex items-start gap-3 min-w-0">
                            {item.coverUrl ? (
                              <img
                                src={item.coverUrl}
                                alt={item.title}
                                className="w-14 h-14 rounded-md object-cover border border-white/10 shrink-0"
                              />
                            ) : (
                              <div className="w-14 h-14 rounded-md border border-white/10 bg-white/[0.03] flex items-center justify-center shrink-0">
                                <Zap className="w-5 h-5 text-[#666]" />
                              </div>
                            )}
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <h3 className="text-sm font-semibold text-white">{item.title}</h3>
                                {(item.priceLabel || item.priceAmount !== null) && (
                                  <span className="rounded border border-white/15 bg-white/5 px-2 py-0.5 text-[10px] font-semibold text-white">
                                    {item.priceLabel ||
                                      `${Number(item.priceAmount).toLocaleString('fr-FR')} ${item.currency}`}
                                  </span>
                                )}
                                <span
                                  className={`rounded px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider ${
                                    expired
                                      ? 'bg-red-500/15 text-red-300 border border-red-500/25'
                                      : item.status === 'published'
                                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/25'
                                        : 'bg-white/5 text-[#9a9a9a] border border-white/10'
                                  }`}
                                >
                                  {expired
                                    ? 'Expirée'
                                    : item.status === 'published'
                                      ? 'Publiée'
                                      : item.status === 'archived'
                                        ? 'Archivée'
                                        : 'Brouillon'}
                                </span>
                              </div>
                              {item.description && (
                                <p className="text-xs text-[#a3a3a3] line-clamp-2">{item.description}</p>
                              )}
                              <div className="flex flex-wrap items-center gap-3 text-[10px] text-[#7a7a7a]">
                                {linkedEv && <span>Événement : {linkedEv.title}</span>}
                                {item.availabilityLabel && <span>{item.availabilityLabel}</span>}
                                {(item.startsAt || item.endsAt) && (
                                  <span className="inline-flex items-center gap-1">
                                    <Clock className="w-3 h-3" />
                                    {item.startsAt ? formatDateShort(item.startsAt) : 'Immédiat'} →{' '}
                                    {item.endsAt ? formatDateShort(item.endsAt) : 'Sans fin'}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={savingKey === `flash_status_${item.id}`}
                              onClick={() => handleToggleFlashStatus(item)}
                              className="rounded-md border border-white/10 px-2.5 py-1.5 text-[11px] text-[#b5b5b5] hover:border-white/25 hover:text-white cursor-pointer"
                            >
                              {item.status === 'published' ? 'Archiver' : 'Publier'}
                            </button>
                            <button
                              type="button"
                              onClick={() => startEditFlash(item)}
                              className="p-1.5 rounded-md border border-white/10 text-[#b5b5b5] hover:text-white hover:border-white/25 cursor-pointer"
                              title="Modifier"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={savingKey === `flash_del_${item.id}`}
                              onClick={() => handleDeleteFlashSale(item.id)}
                              className="p-1.5 rounded-md border border-white/10 text-red-400 hover:bg-red-500/10 cursor-pointer"
                              title="Supprimer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}

      <MediaPickerModal
        isOpen={pickerTarget !== null}
        onClose={() => setPickerTarget(null)}
        defaultFolder="rewards"
        title={
          pickerTarget === 'flash'
            ? 'Choisir un visuel de vente flash'
            : 'Choisir un visuel de surprise'
        }
        onSelect={(url) => {
          if (pickerTarget === 'flash') {
            setFlCover(url);
          } else if (pickerTarget === 'surprise') {
            setSurpCover(url);
          }
          setPickerTarget(null);
        }}
      />
    </div>
  );
};

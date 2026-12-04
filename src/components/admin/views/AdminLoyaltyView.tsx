import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Award,
  Ban,
  Bell,
  Calendar,
  CheckCircle2,
  Clock,
  Edit3,
  ExternalLink,
  Eye,
  Gift,
  Image as ImageIcon,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Search,
  ShieldAlert,
  Sliders,
  Sparkles,
  Target,
  Trash2,
  Upload,
  UserCheck,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { apiFetchJson, emitStoreSync, getAuthHeaders } from '../../../lib/apiClient';
import { useApp } from '../../../context/AppContext';
import { MediaPickerModal } from '../MediaPickerModal';
import { SurpriseRevealStage } from '../../rewards/SurpriseRevealStage';
import type { SurpriseRevealStyle } from '../../rewards/types';
import {
  AdminLoyaltyKpis,
  AdminLoyaltyPolicy,
  AdminLoyaltyRedemptionRow,
  AdminLoyaltyRewardRow,
  AdminLoyaltySecurityReport,
  AdminLoyaltyTxRow,
  AdminRewardsGovernancePanel,
} from './AdminRewardsGovernancePanel';
import { AdminRewardsAutomationSuite } from './AdminRewardsAutomationSuite';
import { AdminSurpriseManagementSuite } from './AdminSurpriseManagementSuite';
import { AdminReconciliationSuite } from './AdminReconciliationSuite';

interface LoyaltyRule {
  key: string;
  label: string;
  description: string;
  points: number;
  validationTrigger: string;
  maxPerUser: number | null;
  dailyLimit?: number | null;
  isActive: boolean;
}

interface LoyaltyChallenge {
  id: string;
  title: string;
  description: string;
  conditions: string;
  points: number;
  challengeType?: 'task' | 'quiz' | 'poll' | 'prediction' | 'community';
  quizQuestions?: Array<{ id: string; question: string; options: Array<{ id: string; text: string }> }>;
  quizAnswerKey?: Record<string, string>;
  passingScore?: number;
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

type SurpriseRewardType =
  | 'car'
  | 'concert_ticket'
  | 'vip_ticket'
  | 'backstage_access'
  | 'gift_points'
  | 'experience'
  | 'physical_gift'
  | 'exclusive_surprise'
  | 'partner_perk'
  | 'custom';

interface ClubSurpriseItem {
  id: string;
  internalName?: string;
  title: string;
  description: string;
  natureLabel: string;
  coverUrl: string;
  teaserCoverUrl?: string;
  revealStyle?: SurpriseRevealStyle;
  availabilityLabel: string;
  conditions: string;
  requiresSecretCode?: boolean;
  secretCode?: string;
  rewardType?: SurpriseRewardType;
  rewardPoints?: number | null;
  rewardTitle?: string;
  rewardSubtitle?: string;
  eventId?: string | null;
  stockLimit?: number | null;
  claimedCount?: number;
  maxPerUser?: number | null;
  startsAt: string | null;
  endsAt: string | null;
  status: 'draft' | 'published' | 'disabled' | 'archived';
  createdAt: string;
  updatedAt: string;
}

interface ClubFlashSaleItem {
  id: string;
  title: string;
  description: string;
  coverUrl: string;
  flashMode?: 'exchange' | 'unlock';
  pointsCost?: number;
  cashComplementAmount?: number | null;
  priceLabel: string;
  priceAmount: number | null;
  originalPrice?: number | null;
  promotionalPrice?: number | null;
  discountType?: 'percentage' | 'fixed';
  discountValue?: number | null;
  currency: string;
  availabilityLabel: string;
  conditions: string;
  actionLabel: string;
  actionUrl: string;
  eventId: string | null;
  ticketCategoryId?: string | null;
  ticketCategoryName?: string;
  stockLimit?: number | null;
  claimedCount?: number;
  maxPerUser?: number | null;
  isFeatured?: boolean;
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

interface SearchableMember {
  userId?: string | null;
  email: string;
  name: string;
  firstName?: string;
  lastName?: string;
  avatarUrl?: string | null;
  referralCode?: string;
  balance: number;
  earned: number;
}

interface NotificationSettingRow {
  sectionKey: string;
  label: string;
  enabled: boolean;
  defaultTitle: string;
  defaultMessage: string;
  targetPage: string;
  updatedAt?: string;
}

type AdminLoyaltyTab =
  | 'dashboard'
  | 'rules_policy'
  | 'rewards_catalog'
  | 'flash_sales'
  | 'rewards_automation'
  | 'surprise_management'
  | 'validations_decisions'
  | 'performance_budget'
  | 'account_reconciliation'
  | 'challenges'
  | 'referral'
  | 'surprises'
  | 'security_audit'
  | 'manual_award'
  | 'notifications';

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
  const [tab, setTab] = useState<AdminLoyaltyTab>('dashboard');
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState<string | null>(null);

  const [kpis, setKpis] = useState<AdminLoyaltyKpis | null>(null);
  const [rules, setRules] = useState<LoyaltyRule[]>([]);
  const [rewards, setRewards] = useState<AdminLoyaltyRewardRow[]>([]);
  const [redemptions, setRedemptions] = useState<AdminLoyaltyRedemptionRow[]>([]);
  const [transactions, setTransactions] = useState<AdminLoyaltyTxRow[]>([]);
  const [securityReport, setSecurityReport] = useState<AdminLoyaltySecurityReport | null>(null);
  const [policy, setPolicy] = useState<AdminLoyaltyPolicy>({
    pointsExpire: false,
    expirationMonths: null,
    cashConvertible: false,
    transferable: false,
    autoReverseOnRefund: true,
  });
  const [challenges, setChallenges] = useState<LoyaltyChallenge[]>([]);
  const [challengeValidations, setChallengeValidations] = useState<LoyaltyChallengeValidation[]>([]);
  const [surprises, setSurprises] = useState<ClubSurpriseItem[]>([]);
  const [flashSales, setFlashSales] = useState<ClubFlashSaleItem[]>([]);
  const [referrals, setReferrals] = useState<LoyaltyReferral[]>([]);
  const [members, setMembers] = useState<MemberBalanceRow[]>([]);

  // Media Picker target
  const [pickerTarget, setPickerTarget] = useState<'surprise' | 'surprise_teaser' | 'flash' | null>(null);

  // Challenge form state
  const [editingChallengeId, setEditingChallengeId] = useState<string | null>(null);
  const [chTitle, setChTitle] = useState('');
  const [chDescription, setChDescription] = useState('');
  const [chConditions, setChConditions] = useState('');
  const [chType, setChType] = useState<'task' | 'quiz' | 'poll' | 'prediction' | 'community'>('task');
  const [chQuizQuestions, setChQuizQuestions] = useState<Array<{ id: string; question: string; options: Array<{ id: string; text: string }>; correctOptionId: string }>>([
    { id: 'q1', question: '', options: [{ id: 'a', text: '' }, { id: 'b', text: '' }, { id: 'c', text: '' }, { id: 'd', text: '' }], correctOptionId: 'a' },
  ]);
  const [chPassingScore, setChPassingScore] = useState(70);
  const [chPoints, setChPoints] = useState<number>(50);
  const [chValidationMode, setChValidationMode] = useState<'automatic' | 'admin'>('admin');
  const [chRuleKey, setChRuleKey] = useState<string>('');
  const [chStatus, setChStatus] = useState<'draft' | 'active' | 'paused' | 'ended'>('active');
  const [chStartsAt, setChStartsAt] = useState('');
  const [chEndsAt, setChEndsAt] = useState('');
  const [chNotifyMembers, setChNotifyMembers] = useState(false);
  const [chNotifyTitle, setChNotifyTitle] = useState('');
  const [chNotifyMessage, setChNotifyMessage] = useState('');

  // Member validation for a challenge
  const [validatingChallengeId, setValidatingChallengeId] = useState<string | null>(null);
  const [validateEmail, setValidateEmail] = useState('');
  const [validateName, setValidateName] = useState('');

  // Surprise Studio form state
  const [surpriseStudioStep, setSurpriseStudioStep] = useState<'general' | 'reward' | 'studio'>('general');
  const [editingSurpriseId, setEditingSurpriseId] = useState<string | null>(null);
  const [surpInternalName, setSurpInternalName] = useState('');
  const [surpTitle, setSurpTitle] = useState('');
  const [surpNature, setSurpNature] = useState('');
  const [surpDescription, setSurpDescription] = useState('');
  const [surpCover, setSurpCover] = useState('');
  const [surpTeaserCover, setSurpTeaserCover] = useState('');
  const [surpRevealStyle, setSurpRevealStyle] = useState<SurpriseRevealStyle>('spotlight_veil');
  const [surpAvailability, setSurpAvailability] = useState('');
  const [surpConditions, setSurpConditions] = useState('');
  const [surpRequiresSecretCode, setSurpRequiresSecretCode] = useState(true);
  const [surpSecretCode, setSurpSecretCode] = useState('1234');
  const [surpRewardType, setSurpRewardType] = useState<SurpriseRewardType>('car');
  const [surpRewardPoints, setSurpRewardPoints] = useState('');
  const [surpRewardTitle, setSurpRewardTitle] = useState('');
  const [surpRewardSubtitle, setSurpRewardSubtitle] = useState('');
  const [surpEventId, setSurpEventId] = useState('');
  const [surpStockLimit, setSurpStockLimit] = useState('');
  const [surpMaxPerUser, setSurpMaxPerUser] = useState('1');
  const [surpStartsAt, setSurpStartsAt] = useState('');
  const [surpEndsAt, setSurpEndsAt] = useState('');
  const [surpStatus, setSurpStatus] = useState<'draft' | 'published' | 'disabled' | 'archived'>('published');
  const [surpNotifyMembers, setSurpNotifyMembers] = useState(false);
  const [surpNotifyTitle, setSurpNotifyTitle] = useState('');
  const [surpNotifyMessage, setSurpNotifyMessage] = useState('');
  const [surpUploadingSlot, setSurpUploadingSlot] = useState<'cover' | 'teaser' | null>(null);
  const [previewSurpriseData, setPreviewSurpriseData] = useState<{
    rewardType: SurpriseRewardType;
    revealStyle: SurpriseRevealStyle;
    rewardTitle: string;
    rewardSubtitle: string;
    rewardPoints: number | null;
    coverUrl: string;
    teaserCoverUrl: string;
    natureLabel: string;
  } | null>(null);

  // Flash sale form state
  const [editingFlashId, setEditingFlashId] = useState<string | null>(null);
  const [flTitle, setFlTitle] = useState('');
  const [flDescription, setFlDescription] = useState('');
  const [flCover, setFlCover] = useState('');
  const [flFlashMode, setFlFlashMode] = useState<'exchange' | 'unlock'>('unlock');
  const [flPointsCost, setFlPointsCost] = useState('0');
  const [flCashComplement, setFlCashComplement] = useState('');
  const [flPriceLabel, setFlPriceLabel] = useState('');
  const [flPriceAmount, setFlPriceAmount] = useState('');
  const [flOriginalPrice, setFlOriginalPrice] = useState('');
  const [flDiscountType, setFlDiscountType] = useState<'percentage' | 'fixed'>('percentage');
  const [flDiscountValue, setFlDiscountValue] = useState('50');
  const [flCurrency, setFlCurrency] = useState('FCFA');
  const [flStockLimit, setFlStockLimit] = useState('');
  const [flMaxPerUser, setFlMaxPerUser] = useState('1');
  const [flIsFeatured, setFlIsFeatured] = useState(false);
  const [flAvailability, setFlAvailability] = useState('');
  const [flConditions, setFlConditions] = useState('');
  const [flActionLabel, setFlActionLabel] = useState('Acheter');
  const [flActionUrl, setFlActionUrl] = useState('');
  const [flEventId, setFlEventId] = useState('');
  const [flTicketCategoryId, setFlTicketCategoryId] = useState('');
  const [flStartsAt, setFlStartsAt] = useState('');
  const [flEndsAt, setFlEndsAt] = useState('');
  const [flStatus, setFlStatus] = useState<'draft' | 'published' | 'archived'>('published');
  const [flNotifyMembers, setFlNotifyMembers] = useState(false);
  const [flNotifyTitle, setFlNotifyTitle] = useState('');
  const [flNotifyMessage, setFlNotifyMessage] = useState('');

  // Referral filter
  const [referralFilter, setReferralFilter] = useState<'all' | 'pending' | 'verifying' | 'validated' | 'rejected'>('all');

  // Manual Gift Points attribution state
  const [memberQuery, setMemberQuery] = useState('');
  const [memberResults, setMemberResults] = useState<SearchableMember[]>([]);
  const [searchingMembers, setSearchingMembers] = useState(false);
  const [selectedMember, setSelectedMember] = useState<SearchableMember | null>(null);
  const [manualPointsInput, setManualPointsInput] = useState('');
  const [manualReason, setManualReason] = useState('');
  const [manualNotifyMember, setManualNotifyMember] = useState(true);
  const [manualConfirmOpen, setManualConfirmOpen] = useState(false);
  const [manualIdempotencyKey, setManualIdempotencyKey] = useState('');
  const [manualSubmitting, setManualSubmitting] = useState(false);
  const [manualFeedback, setManualFeedback] = useState<{
    memberName: string;
    memberEmail: string;
    pointsAdded: number;
    newBalance: number;
    notified: boolean;
  } | null>(null);

  // Notification settings state
  const [notificationSettings, setNotificationSettings] = useState<NotificationSettingRow[]>([]);
  const [pushConfigured, setPushConfigured] = useState(false);
  const [loadingNotifSettings, setLoadingNotifSettings] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const overview = await apiFetchJson<{
        success: boolean;
        kpis?: AdminLoyaltyKpis;
        rules: LoyaltyRule[];
        rewards?: AdminLoyaltyRewardRow[];
        redemptions?: AdminLoyaltyRedemptionRow[];
        transactions?: AdminLoyaltyTxRow[];
        securityReport?: AdminLoyaltySecurityReport;
        policy?: AdminLoyaltyPolicy;
        challenges: LoyaltyChallenge[];
        challengeValidations: LoyaltyChallengeValidation[];
        surprises: ClubSurpriseItem[];
        flashSales: ClubFlashSaleItem[];
        referrals: LoyaltyReferral[];
        members: MemberBalanceRow[];
      }>('/api/admin/loyalty/overview', { requireAdminKey: true });

      if (overview.kpis) setKpis(overview.kpis);
      setRules(overview.rules || []);
      setRewards(overview.rewards || []);
      setRedemptions(overview.redemptions || []);
      setTransactions(overview.transactions || []);
      if (overview.securityReport) setSecurityReport(overview.securityReport);
      if (overview.policy) setPolicy(overview.policy);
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

  // Search real members for manual Gift Points attribution
  const searchMembers = useCallback(async (queryText: string) => {
    setSearchingMembers(true);
    try {
      const data = await apiFetchJson<{ success: boolean; members: SearchableMember[] }>(
        `/api/admin/loyalty/members/search?q=${encodeURIComponent(queryText.trim())}`,
        { requireAdminKey: true }
      );
      setMemberResults(data.members || []);
    } catch (err: any) {
      showToast(err.message || 'Impossible de rechercher les membres.', 'error');
    } finally {
      setSearchingMembers(false);
    }
  }, [showToast]);

  useEffect(() => {
    if (tab !== 'manual_award') return;
    const handle = window.setTimeout(() => {
      void searchMembers(memberQuery);
    }, 220);
    return () => window.clearTimeout(handle);
  }, [tab, memberQuery, searchMembers]);

  // Load notification settings when opening the Notifications tab
  const loadNotificationSettings = useCallback(async () => {
    setLoadingNotifSettings(true);
    try {
      const data = await apiFetchJson<{
        success: boolean;
        settings: NotificationSettingRow[];
        pushConfigured: boolean;
      }>('/api/admin/loyalty/notification-settings', { requireAdminKey: true });
      setNotificationSettings(data.settings || []);
      setPushConfigured(Boolean(data.pushConfigured));
    } catch (err: any) {
      showToast(err.message || 'Impossible de charger les réglages de notification.', 'error');
    } finally {
      setLoadingNotifSettings(false);
    }
  }, [showToast]);

  useEffect(() => {
    if (tab === 'notifications') {
      void loadNotificationSettings();
    }
  }, [tab, loadNotificationSettings]);

  const handleRequestManualConfirmation = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMember) {
      showToast('Veuillez sélectionner un membre.', 'error');
      return;
    }
    const pts = Math.floor(Number(manualPointsInput));
    if (!Number.isFinite(pts) || pts <= 0) {
      showToast('Veuillez saisir un nombre entier strictement positif de Gift Points.', 'error');
      return;
    }
    setManualIdempotencyKey(`manual-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
    setManualConfirmOpen(true);
  };

  const handleConfirmManualAward = async () => {
    if (!selectedMember || manualSubmitting) return;
    const pts = Math.floor(Number(manualPointsInput));
    if (!Number.isFinite(pts) || pts <= 0) return;

    setManualSubmitting(true);
    try {
      const res = await apiFetchJson<{
        success: boolean;
        created: boolean;
        balance: number;
        earned: number;
        notification?: unknown;
      }>('/api/admin/loyalty/award-manual', {
        method: 'POST',
        requireAdminKey: true,
        body: JSON.stringify({
          recipientEmail: selectedMember.email,
          recipientName: selectedMember.name,
          recipientUserId: selectedMember.userId || undefined,
          points: pts,
          reason: manualReason.trim() || undefined,
          idempotencyKey: manualIdempotencyKey || `manual-${Date.now()}`,
          notify: manualNotifyMember,
        }),
      });

      const updatedMember: SearchableMember = {
        ...selectedMember,
        balance: res.balance,
        earned: res.earned,
      };
      setSelectedMember(updatedMember);
      setMemberResults((prev) =>
        prev.map((m) =>
          m.email.toLowerCase() === selectedMember.email.toLowerCase() ? updatedMember : m
        )
      );
      setManualFeedback({
        memberName: selectedMember.name,
        memberEmail: selectedMember.email,
        pointsAdded: pts,
        newBalance: res.balance,
        notified: Boolean(res.notification),
      });
      setManualPointsInput('');
      setManualReason('');
      setManualConfirmOpen(false);
      await loadOverview();
      emitStoreSync('loyalty_manual_award');
      showToast(
        `+${pts} Gift Points attribués à ${selectedMember.name} (nouveau solde : ${res.balance} GP).`,
        'success'
      );
    } catch (err: any) {
      showToast(err.message || 'Impossible d’attribuer ces Gift Points.', 'error');
    } finally {
      setManualSubmitting(false);
    }
  };

  const handleSaveNotificationSetting = async (row: NotificationSettingRow) => {
    setSavingKey(`notif_${row.sectionKey}`);
    try {
      const res = await apiFetchJson<{ success: boolean; setting: NotificationSettingRow }>(
        `/api/admin/loyalty/notification-settings/${encodeURIComponent(row.sectionKey)}`,
        {
          method: 'PUT',
          requireAdminKey: true,
          body: JSON.stringify({
            enabled: row.enabled,
            defaultTitle: row.defaultTitle.trim(),
            defaultMessage: row.defaultMessage.trim(),
          }),
        }
      );
      setNotificationSettings((prev) =>
        prev.map((item) => (item.sectionKey === row.sectionKey ? res.setting : item))
      );
      showToast(`Réglage « ${row.label} » enregistré.`, 'success');
    } catch (err: any) {
      showToast(err.message || 'Impossible d’enregistrer ce réglage.', 'error');
    } finally {
      setSavingKey(null);
    }
  };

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
    setChType('task');
    setChQuizQuestions([{ id: 'q1', question: '', options: [{ id: 'a', text: '' }, { id: 'b', text: '' }, { id: 'c', text: '' }, { id: 'd', text: '' }], correctOptionId: 'a' }]);
    setChPassingScore(70);
    setChPoints(50);
    setChValidationMode('admin');
    setChRuleKey('');
    setChStatus('active');
    setChStartsAt('');
    setChEndsAt('');
    setChNotifyMembers(false);
    setChNotifyTitle('');
    setChNotifyMessage('');
  };

  const startEditChallenge = (ch: LoyaltyChallenge) => {
    setEditingChallengeId(ch.id);
    setChTitle(ch.title);
    setChDescription(ch.description);
    setChConditions(ch.conditions);
    setChType(ch.challengeType || 'task');
    setChQuizQuestions((ch.quizQuestions || []).map((q, index) => ({
      id: q.id || `q${index + 1}`,
      question: q.question || '',
      options: (q.options || []).map((option, optionIndex) => ({ id: option.id || `o${optionIndex + 1}`, text: option.text || '' })),
      correctOptionId: ch.quizAnswerKey?.[q.id] || q.options?.[0]?.id || 'o1',
    })).length ? (ch.quizQuestions || []).map((q, index) => ({
      id: q.id || `q${index + 1}`,
      question: q.question || '',
      options: (q.options || []).map((option, optionIndex) => ({ id: option.id || `o${optionIndex + 1}`, text: option.text || '' })),
      correctOptionId: ch.quizAnswerKey?.[q.id] || q.options?.[0]?.id || 'o1',
    })) : [{ id: 'q1', question: '', options: [{ id: 'a', text: '' }, { id: 'b', text: '' }, { id: 'c', text: '' }, { id: 'd', text: '' }], correctOptionId: 'a' }]);
    setChPassingScore(ch.passingScore || 70);
    setChPoints(ch.points);
    setChValidationMode(ch.validationMode);
    setChRuleKey(ch.ruleKey || '');
    setChStatus(ch.status);
    setChStartsAt(toDateTimeLocal(ch.startsAt));
    setChEndsAt(toDateTimeLocal(ch.endsAt));
    setChNotifyMembers(false);
    setChNotifyTitle('');
    setChNotifyMessage('');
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
            challengeType: chType,
            quizQuestions: chQuizQuestions,
            passingScore: chPassingScore,
            points: Math.max(0, Math.round(Number(chPoints) || 0)),
            ruleKey: chValidationMode === 'automatic' && chRuleKey ? chRuleKey : null,
            validationMode: chValidationMode,
            status: chStatus,
            startsAt: toIsoOrNull(chStartsAt),
            endsAt: toIsoOrNull(chEndsAt),
            notifyMembers: chStatus === 'active' ? chNotifyMembers : false,
            notifyTitle: chNotifyTitle.trim() || undefined,
            notifyMessage: chNotifyMessage.trim() || undefined,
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

  // --- Surprises Studio ---
  const resetSurpriseForm = () => {
    setEditingSurpriseId(null);
    setSurpriseStudioStep('general');
    setSurpInternalName('');
    setSurpTitle('');
    setSurpNature('');
    setSurpDescription('');
    setSurpCover('');
    setSurpTeaserCover('');
    setSurpRevealStyle('spotlight_veil');
    setSurpAvailability('');
    setSurpConditions('');
    setSurpRequiresSecretCode(true);
    setSurpSecretCode('1234');
    setSurpRewardType('car');
    setSurpRewardPoints('');
    setSurpRewardTitle('');
    setSurpRewardSubtitle('');
    setSurpEventId('');
    setSurpStockLimit('');
    setSurpMaxPerUser('1');
    setSurpStartsAt('');
    setSurpEndsAt('');
    setSurpStatus('published');
    setSurpNotifyMembers(false);
    setSurpNotifyTitle('');
    setSurpNotifyMessage('');
  };

  const startEditSurprise = (s: ClubSurpriseItem) => {
    setEditingSurpriseId(s.id);
    setSurpriseStudioStep('general');
    setSurpInternalName(s.internalName || '');
    setSurpTitle(s.title);
    setSurpNature(s.natureLabel);
    setSurpDescription(s.description);
    setSurpCover(s.coverUrl);
    setSurpTeaserCover(s.teaserCoverUrl || '');
    setSurpRevealStyle(s.revealStyle || 'spotlight_veil');
    setSurpAvailability(s.availabilityLabel);
    setSurpConditions(s.conditions);
    setSurpRequiresSecretCode(Boolean(s.requiresSecretCode));
    setSurpSecretCode(s.secretCode || '1234');
    setSurpRewardType(s.rewardType || 'exclusive_surprise');
    setSurpRewardPoints(s.rewardPoints ? String(s.rewardPoints) : '');
    setSurpRewardTitle(s.rewardTitle || '');
    setSurpRewardSubtitle(s.rewardSubtitle || '');
    setSurpEventId(s.eventId || '');
    setSurpStockLimit(s.stockLimit ? String(s.stockLimit) : '');
    setSurpMaxPerUser(s.maxPerUser ? String(s.maxPerUser) : '1');
    setSurpStartsAt(toDateTimeLocal(s.startsAt));
    setSurpEndsAt(toDateTimeLocal(s.endsAt));
    setSurpStatus(s.status);
    setSurpNotifyMembers(false);
    setSurpNotifyTitle('');
    setSurpNotifyMessage('');
  };

  const handleUploadSurpriseFile = async (
    slot: 'cover' | 'teaser',
    file: File | null
  ) => {
    if (!file) return;
    setSurpUploadingSlot(slot);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('folder', 'rewards');
      const headers: Record<string, string> = { ...(await getAuthHeaders()) };
      delete headers['Content-Type'];
      const res = await fetch('/api/admin/media/upload', {
        method: 'POST',
        headers,
        body: formData,
      });
      const json = await res.json().catch(() => ({}));
      const url = json?.media?.url || json?.url || '';
      if (!res.ok || !url) {
        throw new Error(json?.error || 'Importation du visuel impossible.');
      }
      if (slot === 'cover') setSurpCover(url);
      else setSurpTeaserCover(url);
      showToast('Visuel importé et prêt.', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Importation impossible.', 'error');
    } finally {
      setSurpUploadingSlot(null);
    }
  };


  const openCurrentSurprisePreview = () => {
    setPreviewSurpriseData({
      rewardType: surpRewardType,
      revealStyle: surpRevealStyle,
      rewardTitle: surpRewardTitle.trim() || surpTitle.trim() || 'Votre récompense LUMAREEL',
      rewardSubtitle:
        surpRewardSubtitle.trim() ||
        'Votre surprise a été confirmée sur votre compte membre.',
      rewardPoints:
        surpRewardType === 'gift_points' && Number(surpRewardPoints) > 0
          ? Math.floor(Number(surpRewardPoints))
          : null,
      coverUrl: surpCover.trim(),
      teaserCoverUrl: surpTeaserCover.trim(),
      natureLabel: surpNature.trim() || 'Code secret',
    });
  };

  const handleSaveSurprise = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!surpTitle.trim()) {
      setSurpriseStudioStep('general');
      showToast('Le titre de la surprise est requis.', 'error');
      return;
    }
    const cleanCode = surpSecretCode.replace(/\D/g, '').slice(0, 4);
    if (surpRequiresSecretCode && !/^\d{4}$/.test(cleanCode)) {
      setSurpriseStudioStep('reward');
      showToast('Le code secret doit contenir exactement 4 chiffres (ex. 1234).', 'error');
      return;
    }
    const parsedRewardPoints =
      surpRewardType === 'gift_points' &&
      surpRewardPoints.trim() !== '' &&
      Number.isFinite(Number(surpRewardPoints)) &&
      Number(surpRewardPoints) > 0
        ? Math.floor(Number(surpRewardPoints))
        : null;
    const parsedStockLimit =
      surpStockLimit.trim() !== '' && Number(surpStockLimit) > 0
        ? Math.floor(Number(surpStockLimit))
        : null;
    const parsedMaxPerUser =
      surpMaxPerUser.trim() !== '' && Number(surpMaxPerUser) > 0
        ? Math.floor(Number(surpMaxPerUser))
        : 1;
    setSavingKey('surprise_form');
    try {
      const res = await apiFetchJson<{ success: boolean; surprise: ClubSurpriseItem }>(
        '/api/admin/loyalty/surprises',
        {
          method: 'POST',
          body: JSON.stringify({
            id: editingSurpriseId || undefined,
            internalName: surpInternalName.trim(),
            title: surpTitle.trim(),
            natureLabel: surpNature.trim() || (surpRequiresSecretCode ? 'Code secret' : 'Avantage membre'),
            description: surpDescription.trim(),
            coverUrl: surpCover.trim(),
            teaserCoverUrl: surpTeaserCover.trim(),
            revealStyle: surpRevealStyle,
            availabilityLabel: surpAvailability.trim(),
            conditions: surpConditions.trim(),
            requiresSecretCode: surpRequiresSecretCode,
            secretCode: surpRequiresSecretCode ? cleanCode : '',
            rewardType: surpRewardType,
            rewardPoints: parsedRewardPoints,
            rewardTitle: surpRequiresSecretCode ? surpRewardTitle.trim() : '',
            rewardSubtitle: surpRequiresSecretCode ? surpRewardSubtitle.trim() : '',
            eventId: surpEventId || null,
            stockLimit: parsedStockLimit,
            maxPerUser: parsedMaxPerUser,
            startsAt: toIsoOrNull(surpStartsAt),
            endsAt: toIsoOrNull(surpEndsAt),
            status: surpStatus,
            notifyMembers: surpStatus === 'published' ? surpNotifyMembers : false,
            notifyTitle: surpNotifyTitle.trim() || undefined,
            notifyMessage: surpNotifyMessage.trim() || undefined,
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
  const selectedFlashEvent = useMemo(
    () => (flEventId ? events.find((ev) => ev.id === flEventId) || null : null),
    [events, flEventId]
  );

  const selectedFlashCategory = useMemo(() => {
    if (!selectedFlashEvent) return null;
    if (flTicketCategoryId) {
      return selectedFlashEvent.categories.find((c) => c.id === flTicketCategoryId) || null;
    }
    return selectedFlashEvent.categories[0] || null;
  }, [selectedFlashEvent, flTicketCategoryId]);

  const computedFlashPricingPreview = useMemo(() => {
    const basePrice =
      selectedFlashCategory && Number.isFinite(selectedFlashCategory.price)
        ? selectedFlashCategory.price
        : flOriginalPrice.trim() !== '' && Number.isFinite(Number(flOriginalPrice))
          ? Math.max(0, Number(flOriginalPrice))
          : null;
    const discVal =
      flDiscountValue.trim() !== '' && Number.isFinite(Number(flDiscountValue))
        ? Math.max(0, Number(flDiscountValue))
        : null;

    if (basePrice === null) {
      return { basePrice: null, promoPrice: null, discountLabel: '' };
    }

    let promo = basePrice;
    let discountLabel = '';
    if (discVal !== null && discVal > 0) {
      if (flDiscountType === 'percentage') {
        const pct = Math.min(99, discVal);
        promo = Math.max(0, Math.round(basePrice * (1 - pct / 100)));
        discountLabel = `-${Math.round(pct)} %`;
      } else {
        promo = Math.max(0, Math.round(basePrice - discVal));
        discountLabel = `-${Math.round(discVal).toLocaleString('fr-FR')} ${flCurrency}`;
      }
    }
    return { basePrice, promoPrice: promo, discountLabel };
  }, [selectedFlashCategory, flOriginalPrice, flDiscountType, flDiscountValue, flCurrency]);

  const resetFlashForm = () => {
    setEditingFlashId(null);
    setFlTitle('');
    setFlDescription('');
    setFlCover('');
    setFlFlashMode('unlock');
    setFlPointsCost('0');
    setFlCashComplement('');
    setFlPriceLabel('');
    setFlPriceAmount('');
    setFlOriginalPrice('');
    setFlDiscountType('percentage');
    setFlDiscountValue('50');
    setFlCurrency('FCFA');
    setFlStockLimit('');
    setFlMaxPerUser('1');
    setFlIsFeatured(false);
    setFlAvailability('');
    setFlConditions('');
    setFlActionLabel('Acheter');
    setFlActionUrl('');
    setFlEventId('');
    setFlTicketCategoryId('');
    setFlStartsAt('');
    setFlEndsAt('');
    setFlStatus('published');
    setFlNotifyMembers(false);
    setFlNotifyTitle('');
    setFlNotifyMessage('');
  };

  const startEditFlash = (item: ClubFlashSaleItem) => {
    setEditingFlashId(item.id);
    setFlTitle(item.title);
    setFlDescription(item.description);
    setFlCover(item.coverUrl);
    setFlFlashMode(item.flashMode === 'exchange' ? 'exchange' : 'unlock');
    setFlPointsCost(String(item.pointsCost ?? 0));
    setFlCashComplement(
      item.cashComplementAmount !== null && item.cashComplementAmount !== undefined
        ? String(item.cashComplementAmount)
        : ''
    );
    setFlPriceLabel(item.priceLabel);
    setFlPriceAmount(
      item.promotionalPrice !== null && item.promotionalPrice !== undefined
        ? String(item.promotionalPrice)
        : item.priceAmount !== null && item.priceAmount !== undefined
          ? String(item.priceAmount)
          : ''
    );
    setFlOriginalPrice(
      item.originalPrice !== null && item.originalPrice !== undefined
        ? String(item.originalPrice)
        : ''
    );
    setFlDiscountType(item.discountType === 'fixed' ? 'fixed' : 'percentage');
    setFlDiscountValue(
      item.discountValue !== null && item.discountValue !== undefined
        ? String(item.discountValue)
        : ''
    );
    setFlCurrency(item.currency || 'FCFA');
    setFlStockLimit(item.stockLimit !== null && item.stockLimit !== undefined ? String(item.stockLimit) : '');
    setFlMaxPerUser(item.maxPerUser !== null && item.maxPerUser !== undefined ? String(item.maxPerUser) : '1');
    setFlIsFeatured(Boolean(item.isFeatured));
    setFlAvailability(item.availabilityLabel);
    setFlConditions(item.conditions);
    setFlActionLabel(item.actionLabel || 'Acheter');
    setFlActionUrl(item.actionUrl);
    setFlEventId(item.eventId || '');
    setFlTicketCategoryId(item.ticketCategoryId || '');
    setFlStartsAt(toDateTimeLocal(item.startsAt));
    setFlEndsAt(toDateTimeLocal(item.endsAt));
    setFlStatus(item.status);
    setFlNotifyMembers(false);
    setFlNotifyTitle('');
    setFlNotifyMessage('');
  };

  const handleSaveFlashSale = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!flTitle.trim()) return;
    setSavingKey('flash_form');
    try {
      const parsedOriginalPrice =
        computedFlashPricingPreview.basePrice !== null
          ? computedFlashPricingPreview.basePrice
          : flOriginalPrice.trim() !== '' && Number.isFinite(Number(flOriginalPrice))
            ? Number(flOriginalPrice)
            : null;
      const parsedDiscountValue =
        flDiscountValue.trim() !== '' && Number.isFinite(Number(flDiscountValue))
          ? Math.max(0, Number(flDiscountValue))
          : null;
      const parsedPromoPrice =
        computedFlashPricingPreview.promoPrice !== null
          ? computedFlashPricingPreview.promoPrice
          : flPriceAmount.trim() !== '' && Number.isFinite(Number(flPriceAmount))
            ? Number(flPriceAmount)
            : null;
      const parsedStockLimit =
        flStockLimit.trim() !== '' && Number.isFinite(Number(flStockLimit)) && Number(flStockLimit) > 0
          ? Math.floor(Number(flStockLimit))
          : null;
      const parsedMaxPerUser =
        flMaxPerUser.trim() !== '' && Number.isFinite(Number(flMaxPerUser)) && Number(flMaxPerUser) > 0
          ? Math.floor(Number(flMaxPerUser))
          : 1;
      const effectiveCover =
        flCover.trim() ||
        selectedFlashEvent?.bannerImage ||
        selectedFlashEvent?.officialPoster ||
        selectedFlashEvent?.coverImage ||
        '';
      const effectivePriceLabel =
        flPriceLabel.trim() ||
        (computedFlashPricingPreview.discountLabel && parsedPromoPrice !== null
          ? `${computedFlashPricingPreview.discountLabel} · ${parsedPromoPrice.toLocaleString('fr-FR')} ${flCurrency}`
          : '');

      const res = await apiFetchJson<{ success: boolean; flashSale: ClubFlashSaleItem }>(
        '/api/admin/loyalty/flash-sales',
        {
          method: 'POST',
          body: JSON.stringify({
            id: editingFlashId || undefined,
            title: flTitle.trim(),
            description: flDescription.trim(),
            coverUrl: effectiveCover,
            flashMode: flFlashMode,
            pointsCost: Math.max(0, Math.round(Number(flPointsCost) || 0)),
            cashComplementAmount:
              flFlashMode === 'unlock' && flCashComplement.trim() !== '' && Number.isFinite(Number(flCashComplement))
                ? Math.max(0, Math.round(Number(flCashComplement)))
                : null,
            priceLabel: effectivePriceLabel,
            priceAmount: flFlashMode === 'exchange' ? null : parsedPromoPrice,
            originalPrice: parsedOriginalPrice,
            promotionalPrice: flFlashMode === 'exchange' ? null : parsedPromoPrice,
            discountType: flDiscountType,
            discountValue: parsedDiscountValue,
            currency: flCurrency.trim() || 'FCFA',
            stockLimit: parsedStockLimit,
            maxPerUser: parsedMaxPerUser,
            isFeatured: flIsFeatured,
            availabilityLabel: flAvailability.trim(),
            conditions: flConditions.trim(),
            actionLabel: flActionLabel.trim() || 'Acheter',
            actionUrl: flActionUrl.trim(),
            eventId: flEventId || null,
            ticketCategoryId: selectedFlashCategory?.id || flTicketCategoryId || null,
            ticketCategoryName: selectedFlashCategory?.name || '',
            startsAt: toIsoOrNull(flStartsAt),
            endsAt: toIsoOrNull(flEndsAt),
            status: flStatus,
            notifyMembers: flStatus === 'published' ? flNotifyMembers : false,
            notifyTitle: flNotifyTitle.trim() || undefined,
            notifyMessage: flNotifyMessage.trim() || undefined,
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
            Club LUMAREEL · Défis · Parrainage · Surprises · Ventes Flash
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-white">
            Les Privilèges
          </h1>
          <p className="text-sm text-[#a3a3a3]">
            Pilotez les défis, le parrainage, les surprises, les ventes flash et les Gift Points.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setCurrentPage('rewards')}
          className="inline-flex items-center gap-2 rounded-md border border-white/15 bg-[#121212] px-3.5 py-2 text-xs font-medium text-white transition hover:border-white/30 hover:bg-[#1a1a1a] whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          Voir Les Privilèges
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

      {/* 6 Primary Spaces inside Club & Fidélité */}
      <div className="space-y-3 border-b border-white/10 pb-4">
        <div className="flex flex-wrap items-center gap-2">
          {([
            {
              id: 'gift_points_space',
              label: '1. Gift Points & Parrainage',
              icon: Sparkles,
              active: [
                'dashboard',
                'rules_policy',
                'challenges',
                'referral',
                'surprises',
                'security_audit',
                'manual_award',
                'notifications',
              ].includes(tab),
              targetTab: 'dashboard' as AdminLoyaltyTab,
            },
            {
              id: 'rewards_catalog',
              label: '2. Rewards & Catalogue',
              icon: Gift,
              active: tab === 'rewards_catalog',
              targetTab: 'rewards_catalog' as AdminLoyaltyTab,
            },
            {
              id: 'flash_sales',
              label: '3. Flash Rewards',
              icon: Zap,
              active: tab === 'flash_sales',
              targetTab: 'flash_sales' as AdminLoyaltyTab,
            },
            {
              id: 'rewards_automation',
              label: '4. Rewards Automation',
              icon: Sliders,
              active: tab === 'rewards_automation',
              targetTab: 'rewards_automation' as AdminLoyaltyTab,
            },
            {
              id: 'surprise_management',
              label: '5. Surprise Management',
              icon: Sparkles,
              active: tab === 'surprise_management',
              targetTab: 'surprise_management' as AdminLoyaltyTab,
            },
            {
              id: 'validations_decisions',
              label: '6. Validations & Décisions',
              icon: ShieldAlert,
              active: tab === 'validations_decisions',
              targetTab: 'validations_decisions' as AdminLoyaltyTab,
            },
            {
              id: 'performance_budget',
              label: '7. Performance & Budget',
              icon: Award,
              active: tab === 'performance_budget',
              targetTab: 'performance_budget' as AdminLoyaltyTab,
            },
            {
              id: 'account_reconciliation',
              label: '8. Account Reconciliation',
              icon: UserCheck,
              active: tab === 'account_reconciliation',
              targetTab: 'account_reconciliation' as AdminLoyaltyTab,
            },
          ]).map((space) => {
            const Icon = space.icon;
            return (
              <button
                key={space.id}
                type="button"
                onClick={() => setTab(space.targetTab)}
                className={`inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-xs font-semibold transition whitespace-nowrap shrink-0 cursor-pointer ${
                  space.active
                    ? 'bg-white text-black'
                    : 'border border-white/10 bg-[#0d0d0d] text-[#a3a3a3] hover:border-white/25 hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{space.label}</span>
              </button>
            );
          })}
        </div>

        {/* Sub-navigation inside Space 1 (Gift Points & Parrainage) */}
        {[
          'dashboard',
          'rules_policy',
          'challenges',
          'referral',
          'surprises',
          'security_audit',
          'manual_award',
          'notifications',
        ].includes(tab) && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            {[
              { id: 'dashboard' as const, label: 'Vue d’ensemble', icon: Sparkles },
              { id: 'rules_policy' as const, label: 'Barème & Politique', icon: Sliders },
              { id: 'referral' as const, label: 'Parrainage', icon: Users },
              { id: 'challenges' as const, label: 'Défis & Quiz', icon: Target },
              { id: 'surprises' as const, label: 'Surprises', icon: Gift },
              { id: 'security_audit' as const, label: 'Sécurité & Ledger', icon: ShieldAlert },
              { id: 'manual_award' as const, label: 'Ajustement / Attribution', icon: Award },
              { id: 'notifications' as const, label: 'Notifications', icon: Bell },
            ].map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-[11px] font-medium transition whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'border border-white/30 bg-white/10 text-white'
                      : 'border border-transparent text-[#8a8a8a] hover:text-white'
                  }`}
                >
                  <Icon className="h-3 w-3" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {loading ? (
        <div className="py-20 flex flex-col items-center justify-center gap-3 text-[#8a8a8a] text-xs">
          <Loader2 className="w-5 h-5 animate-spin" />
          <span>Chargement du module LUMARÉEL REWARDS…</span>
        </div>
      ) : (
        <>
          {(tab === 'dashboard' ||
            tab === 'rules_policy' ||
            tab === 'rewards_catalog' ||
            tab === 'security_audit') && (
            <AdminRewardsGovernancePanel
              mode={tab}
              kpis={kpis}
              rules={rules}
              setRules={setRules}
              rewards={rewards}
              redemptions={redemptions}
              transactions={transactions}
              policy={policy}
              setPolicy={setPolicy}
              securityReport={securityReport}
              members={members}
              onRefresh={loadOverview}
              showToast={showToast}
            />
          )}

          {tab === 'rewards_automation' && (
            <AdminRewardsAutomationSuite
              mode="automation"
              onRefreshParent={loadOverview}
              showToast={showToast}
            />
          )}

          {tab === 'surprise_management' && (
            <AdminSurpriseManagementSuite
              onRefreshParent={loadOverview}
              showToast={showToast}
            />
          )}

          {tab === 'validations_decisions' && (
            <AdminRewardsAutomationSuite
              mode="approvals"
              onRefreshParent={loadOverview}
              showToast={showToast}
            />
          )}

          {tab === 'performance_budget' && (
            <AdminRewardsAutomationSuite
              mode="performance"
              onRefreshParent={loadOverview}
              showToast={showToast}
            />
          )}

          {tab === 'account_reconciliation' && (
            <AdminReconciliationSuite
              onRefreshParent={loadOverview}
              showToast={showToast}
            />
          )}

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

                  <div className="space-y-2">
                    <label className="block text-[11px] font-medium text-[#b5b5b5]">Type d’activité</label>
                    <select value={chType} onChange={(e) => setChType(e.target.value as typeof chType)} className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white focus:border-white/30 focus:outline-none">
                      <option value="task">Défi classique</option>
                      <option value="quiz">Quiz à points</option>
                      <option value="poll">Sondage</option>
                      <option value="prediction">Pronostic</option>
                      <option value="community">Défi communautaire</option>
                    </select>
                  </div>

                  {chType === 'quiz' && (
                    <div className="space-y-4 rounded-lg border border-white/10 bg-[#101010] p-3">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <p className="text-xs font-semibold text-white">Questions du quiz</p>
                          <p className="mt-1 text-[10px] text-[#888]">Les bonnes réponses restent privées et sont vérifiées côté serveur.</p>
                        </div>
                        <div className="flex items-center gap-2">
                          <label className="text-[10px] text-[#aaa]">Réussite (%)</label>
                          <input type="number" min={1} max={100} value={chPassingScore} onChange={(e) => setChPassingScore(Math.min(100, Math.max(1, Number(e.target.value) || 70)))} className="w-16 rounded-md border border-white/10 bg-[#181818] px-2 py-1.5 text-xs text-white" />
                        </div>
                      </div>
                      {chQuizQuestions.map((question, questionIndex) => (
                        <div key={question.id} className="space-y-2 border-t border-white/10 pt-3">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] uppercase tracking-wider text-[#aaa]">Question {questionIndex + 1}</span>
                            {chQuizQuestions.length > 1 && <button type="button" onClick={() => setChQuizQuestions((prev) => prev.filter((q) => q.id !== question.id))} className="text-[10px] text-[#aaa] hover:text-white">Supprimer</button>}
                          </div>
                          <textarea rows={2} value={question.question} onChange={(e) => setChQuizQuestions((prev) => prev.map((q) => q.id === question.id ? { ...q, question: e.target.value } : q))} placeholder="Écrivez la question…" className="w-full rounded-md border border-white/10 bg-[#181818] px-3 py-2 text-xs text-white placeholder:text-[#666] focus:outline-none" />
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {question.options.map((option) => (
                              <div key={option.id} className={`flex items-center gap-2 border px-2 py-1.5 ${question.correctOptionId === option.id ? 'border-white/60 bg-white/[0.06]' : 'border-white/10'}`}>
                                <input type="radio" name={`correct-${question.id}`} checked={question.correctOptionId === option.id} onChange={() => setChQuizQuestions((prev) => prev.map((q) => q.id === question.id ? { ...q, correctOptionId: option.id } : q))} aria-label="Bonne réponse" />
                                <input value={option.text} onChange={(e) => setChQuizQuestions((prev) => prev.map((q) => q.id === question.id ? { ...q, options: q.options.map((o) => o.id === option.id ? { ...o, text: e.target.value } : o) } : q))} placeholder={`Réponse ${option.id.toUpperCase()}`} className="min-w-0 flex-1 bg-transparent text-xs text-white outline-none placeholder:text-[#666]" />
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                      <button type="button" onClick={() => setChQuizQuestions((prev) => [...prev, { id: `q${Date.now()}`, question: '', options: [{ id: 'a', text: '' }, { id: 'b', text: '' }, { id: 'c', text: '' }, { id: 'd', text: '' }], correctOptionId: 'a' }])} className="w-full border border-dashed border-white/20 px-3 py-2 text-xs text-white hover:bg-white/[0.04]">+ Ajouter une question</button>
                    </div>
                  )}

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

                  {chStatus === 'active' && (
                    <div className="rounded-md border border-white/10 bg-[#141414] p-3 space-y-2">
                      <label className="flex items-center gap-2 text-xs font-medium text-white cursor-pointer">
                        <input
                          type="checkbox"
                          checked={chNotifyMembers}
                          onChange={(e) => setChNotifyMembers(e.target.checked)}
                          className="accent-white"
                        />
                        <Bell className="h-3.5 w-3.5 text-[#a3a3a3]" />
                        <span>Notifier les membres lors de la publication</span>
                      </label>
                      {chNotifyMembers && (
                        <div className="space-y-2 pt-1">
                          <input
                            type="text"
                            value={chNotifyTitle}
                            onChange={(e) => setChNotifyTitle(e.target.value)}
                            placeholder="Titre de notification (optionnel)"
                            className="w-full rounded-md border border-white/10 bg-black px-2.5 py-1.5 text-xs text-white placeholder:text-[#666] focus:border-white/30 focus:outline-none"
                          />
                          <input
                            type="text"
                            value={chNotifyMessage}
                            onChange={(e) => setChNotifyMessage(e.target.value)}
                            placeholder="Message personnalisé (optionnel)"
                            className="w-full rounded-md border border-white/10 bg-black px-2.5 py-1.5 text-xs text-white placeholder:text-[#666] focus:border-white/30 focus:outline-none"
                          />
                        </div>
                      )}
                    </div>
                  )}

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
              {/* Studio Création / Édition Surprise structuré en 3 sections */}
              <form
                onSubmit={handleSaveSurprise}
                className="lg:col-span-6 rounded-lg border border-white/10 bg-[#0d0d0d] p-5 space-y-4 self-start"
              >
                <div className="flex items-center justify-between border-b border-white/10 pb-3">
                  <div>
                    <h2 className="text-sm font-semibold text-white">
                      {editingSurpriseId ? 'Studio Surprise — Édition' : 'Studio Surprise — Nouvelle'}
                    </h2>
                    <p className="text-[11px] text-[#8a8a8a] mt-0.5">
                      Configurez le code secret, la récompense et la mise en scène visuelle de révélation.
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={openCurrentSurprisePreview}
                      className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#151515] hover:border-white/35 px-2.5 py-1.5 text-[11px] font-medium text-white cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Aperçu</span>
                    </button>
                    {editingSurpriseId && (
                      <button
                        type="button"
                        onClick={resetSurpriseForm}
                        className="p-1.5 rounded-md border border-white/10 text-[#a3a3a3] hover:text-white cursor-pointer"
                        title="Annuler l'édition"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Sous-sections compactes du Studio */}
                <div className="grid grid-cols-3 gap-1.5 rounded-md bg-black/60 p-1 border border-white/10">
                  {(
                    [
                      { id: 'general', label: '1. Général' },
                      { id: 'reward', label: '2. Code & Lot' },
                      { id: 'studio', label: '3. Visuel & Aperçu' },
                    ] as const
                  ).map((step) => (
                    <button
                      key={step.id}
                      type="button"
                      onClick={() => setSurpriseStudioStep(step.id)}
                      className={`rounded px-2.5 py-1.5 text-[11px] font-medium transition cursor-pointer ${
                        surpriseStudioStep === step.id
                          ? 'bg-white text-black font-semibold'
                          : 'text-[#9a9a9a] hover:text-white'
                      }`}
                    >
                      {step.label}
                    </button>
                  ))}
                </div>

                {/* SECTION 1 : GÉNÉRAL & STATUT */}
                {surpriseStudioStep === 'general' && (
                  <div className="space-y-3.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <label className="block text-[11px] font-medium text-[#b5b5b5]">Titre public *</label>
                        <input
                          type="text"
                          required
                          value={surpTitle}
                          onChange={(e) => setSurpTitle(e.target.value)}
                          placeholder="Ex : Code secret LUMAREEL"
                          className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white placeholder:text-[#666] focus:border-white/30 focus:outline-none"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="block text-[11px] font-medium text-[#b5b5b5]">Nom interne (admin)</label>
                        <input
                          type="text"
                          value={surpInternalName}
                          onChange={(e) => setSurpInternalName(e.target.value)}
                          placeholder="Ex : Campagne vidéo Avril"
                          className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white placeholder:text-[#666] focus:border-white/30 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <label className="block text-[11px] font-medium text-[#b5b5b5]">Nature / Badge</label>
                        <input
                          type="text"
                          value={surpNature}
                          onChange={(e) => setSurpNature(e.target.value)}
                          placeholder="Ex : Code secret, Grand Lot"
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
                          <option value="published">Active / Publiée</option>
                          <option value="disabled">Désactivée</option>
                          <option value="archived">Archivée</option>
                        </select>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-medium text-[#b5b5b5]">Description courte (optionnel)</label>
                      <textarea
                        rows={2}
                        value={surpDescription}
                        onChange={(e) => setSurpDescription(e.target.value)}
                        placeholder="Ex : Repérez les indices dans nos vidéos et entrez le code à 4 chiffres."
                        className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white placeholder:text-[#666] focus:border-white/30 focus:outline-none resize-none"
                      />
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

                    {surpStatus === 'published' && (
                      <div className="rounded-md border border-white/10 bg-[#141414] p-3 space-y-2">
                        <label className="flex items-center gap-2 text-xs font-medium text-white cursor-pointer">
                          <input
                            type="checkbox"
                            checked={surpNotifyMembers}
                            onChange={(e) => setSurpNotifyMembers(e.target.checked)}
                            className="accent-white"
                          />
                          <Bell className="h-3.5 w-3.5 text-[#a3a3a3]" />
                          <span>Notifier les membres à la publication</span>
                        </label>
                        {surpNotifyMembers && (
                          <div className="space-y-2 pt-1">
                            <input
                              type="text"
                              value={surpNotifyTitle}
                              onChange={(e) => setSurpNotifyTitle(e.target.value)}
                              placeholder="Titre de notification (optionnel)"
                              className="w-full rounded-md border border-white/10 bg-black px-2.5 py-1.5 text-xs text-white placeholder:text-[#666] focus:border-white/30 focus:outline-none"
                            />
                            <input
                              type="text"
                              value={surpNotifyMessage}
                              onChange={(e) => setSurpNotifyMessage(e.target.value)}
                              placeholder="Message personnalisé (optionnel)"
                              className="w-full rounded-md border border-white/10 bg-black px-2.5 py-1.5 text-xs text-white placeholder:text-[#666] focus:border-white/30 focus:outline-none"
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* SECTION 2 : RÉCOMPENSE & CODE SECRET */}
                {surpriseStudioStep === 'reward' && (
                  <div className="space-y-3.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <label className="block text-[11px] font-medium text-[#b5b5b5]">Type de récompense</label>
                        <select
                          value={surpRewardType}
                          onChange={(e) => setSurpRewardType(e.target.value as SurpriseRewardType)}
                          className="w-full rounded-md border border-white/15 bg-[#141414] px-3 py-2 text-xs text-white focus:border-white/40 focus:outline-none"
                        >
                          <option value="car">Voiture / Grand Lot</option>
                          <option value="concert_ticket">Ticket de concert</option>
                          <option value="vip_ticket">Ticket VIP</option>
                          <option value="backstage_access">Accès Backstage</option>
                          <option value="gift_points">Gift Points (crédit auto)</option>
                          <option value="physical_gift">Cadeau physique</option>
                          <option value="experience">Expérience privée</option>
                          <option value="exclusive_surprise">Surprise exclusive</option>
                          <option value="partner_perk">Avantage partenaire</option>
                          <option value="custom">Personnalisé</option>
                        </select>
                      </div>

                      {surpRewardType === 'gift_points' ? (
                        <div className="space-y-1.5">
                          <label className="block text-[11px] font-medium text-[#b5b5b5]">Gift Points crédités *</label>
                          <input
                            type="number"
                            min={1}
                            value={surpRewardPoints}
                            onChange={(e) => setSurpRewardPoints(e.target.value)}
                            placeholder="Ex : 250"
                            className="w-full rounded-md border border-white/15 bg-[#141414] px-3 py-2 text-xs tabular-nums text-white placeholder:text-[#666] focus:border-white/40 focus:outline-none"
                          />
                        </div>
                      ) : surpRewardType === 'concert_ticket' ||
                        surpRewardType === 'vip_ticket' ||
                        surpRewardType === 'backstage_access' ? (
                        <div className="space-y-1.5">
                          <label className="block text-[11px] font-medium text-[#b5b5b5]">Concert associé (opt.)</label>
                          <select
                            value={surpEventId}
                            onChange={(e) => setSurpEventId(e.target.value)}
                            className="w-full rounded-md border border-white/15 bg-[#141414] px-3 py-2 text-xs text-white focus:border-white/40 focus:outline-none"
                          >
                            <option value="">Aucun concert spécifique</option>
                            {events.map((ev) => (
                              <option key={ev.id} value={ev.id}>
                                {ev.title}
                              </option>
                            ))}
                          </select>
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          <label className="block text-[11px] font-medium text-[#b5b5b5]">Conditions (opt.)</label>
                          <input
                            type="text"
                            value={surpConditions}
                            onChange={(e) => setSurpConditions(e.target.value)}
                            placeholder="Ex : 1 utilisation par compte"
                            className="w-full rounded-md border border-white/15 bg-[#141414] px-3 py-2 text-xs text-white placeholder:text-[#666] focus:border-white/40 focus:outline-none"
                          />
                        </div>
                      )}
                    </div>

                    <div className="rounded-md border border-white/15 bg-[#141414] p-3.5 space-y-3">
                      <label className="flex items-center gap-2 text-xs font-semibold text-white cursor-pointer">
                        <input
                          type="checkbox"
                          checked={surpRequiresSecretCode}
                          onChange={(e) => setSurpRequiresSecretCode(e.target.checked)}
                          className="accent-white"
                        />
                        <span>Protéger par code secret à 4 chiffres</span>
                      </label>

                      {surpRequiresSecretCode && (
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-white/10">
                          <div className="space-y-1">
                            <label className="block text-[10px] uppercase tracking-wider text-[#9a9a9a]">
                              Code à 4 chiffres *
                            </label>
                            <input
                              type="text"
                              inputMode="numeric"
                              maxLength={4}
                              value={surpSecretCode}
                              onChange={(e) => setSurpSecretCode(e.target.value.replace(/\D/g, '').slice(0, 4))}
                              placeholder="1234"
                              className="w-full rounded-md border border-white/15 bg-black px-3 py-2 text-sm font-mono font-bold tracking-[0.25em] text-center text-white focus:border-white/40 focus:outline-none"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="block text-[10px] uppercase tracking-wider text-[#9a9a9a]">
                              Utilisations max
                            </label>
                            <input
                              type="number"
                              min={1}
                              value={surpStockLimit}
                              onChange={(e) => setSurpStockLimit(e.target.value)}
                              placeholder="Illimité"
                              className="w-full rounded-md border border-white/15 bg-black px-3 py-2 text-xs tabular-nums text-white placeholder:text-[#666] focus:border-white/40 focus:outline-none"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="block text-[10px] uppercase tracking-wider text-[#9a9a9a]">
                              Max / membre
                            </label>
                            <input
                              type="number"
                              min={1}
                              value={surpMaxPerUser}
                              onChange={(e) => setSurpMaxPerUser(e.target.value)}
                              placeholder="1"
                              className="w-full rounded-md border border-white/15 bg-black px-3 py-2 text-xs tabular-nums text-white placeholder:text-[#666] focus:border-white/40 focus:outline-none"
                            />
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-medium text-[#b5b5b5]">Titre dévoilé après saisie *</label>
                      <input
                        type="text"
                        value={surpRewardTitle}
                        onChange={(e) => setSurpRewardTitle(e.target.value)}
                        placeholder="Ex : Voiture — Grand Lot LUMAREEL"
                        className="w-full rounded-md border border-white/15 bg-[#141414] px-3 py-2 text-xs text-white placeholder:text-[#666] focus:border-white/40 focus:outline-none"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-medium text-[#b5b5b5]">Message de confirmation révélé</label>
                      <input
                        type="text"
                        value={surpRewardSubtitle}
                        onChange={(e) => setSurpRewardSubtitle(e.target.value)}
                        placeholder="Ex : Votre lot est confirmé et enregistré sur votre compte membre."
                        className="w-full rounded-md border border-white/15 bg-[#141414] px-3 py-2 text-xs text-white placeholder:text-[#666] focus:border-white/40 focus:outline-none"
                      />
                    </div>
                  </div>
                )}

                {/* SECTION 3 : STUDIO VISUEL, IA & ANIMATION */}
                {surpriseStudioStep === 'studio' && (
                  <div className="space-y-4">
                    {/* Style de révélation */}
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-medium text-[#b5b5b5]">Animation de révélation</label>
                      <select
                        value={surpRevealStyle}
                        onChange={(e) => setSurpRevealStyle(e.target.value as SurpriseRevealStyle)}
                        className="w-full rounded-md border border-white/15 bg-[#141414] px-3 py-2 text-xs text-white focus:border-white/40 focus:outline-none"
                      >
                        <option value="spotlight_veil">Voile & faisceau studio (recommandé)</option>
                        <option value="curtain_lift">Lever de rideau vertical</option>
                        <option value="studio_zoom">Zoom caméra progressif</option>
                        <option value="card_reveal">Révélation carte 3D</option>
                      </select>
                    </div>

                    {/* Visuel final révélé : Upload direct + Médiathèque */}
                    <div className="space-y-2">
                      <label className="block text-[11px] font-medium text-[#b5b5b5]">
                        Visuel final révélé (voiture, pass, cadeau…)
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={surpCover}
                          onChange={(e) => setSurpCover(e.target.value)}
                          placeholder="/assets/surprise-car-reveal.jpg ou URL"
                          className="flex-1 rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs font-mono text-white placeholder:text-[#666] focus:border-white/30 focus:outline-none"
                        />
                        <label
                          className="rounded-md border border-white/15 bg-[#181818] px-3 py-2 text-white hover:bg-[#222] cursor-pointer inline-flex items-center justify-center"
                          title="Importer un fichier image"
                        >
                          {surpUploadingSlot === 'cover' ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Upload className="w-4 h-4" />
                          )}
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0] || null;
                              void handleUploadSurpriseFile('cover', file);
                              e.target.value = '';
                            }}
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => setPickerTarget('surprise')}
                          className="rounded-md border border-white/15 bg-[#181818] px-3 text-white hover:bg-[#222] cursor-pointer"
                          title="Médiathèque"
                        >
                          <ImageIcon className="w-4 h-4" />
                        </button>
                      </div>
                      {surpCover && (
                        <div className="relative aspect-[16/9] w-full rounded-md overflow-hidden border border-white/12 bg-black">
                          <img src={surpCover} alt="Visuel révélé" className="w-full h-full object-cover" />
                        </div>
                      )}
                    </div>

                    {/* Visuel initial voilé (optionnel) */}
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-medium text-[#b5b5b5]">
                        Visuel initial voilé (optionnel)
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={surpTeaserCover}
                          onChange={(e) => setSurpTeaserCover(e.target.value)}
                          placeholder="Laisser vide pour silhouette studio auto"
                          className="flex-1 rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs font-mono text-white placeholder:text-[#666] focus:border-white/30 focus:outline-none"
                        />
                        <label
                          className="rounded-md border border-white/15 bg-[#181818] px-3 py-2 text-white hover:bg-[#222] cursor-pointer inline-flex items-center justify-center"
                          title="Importer un visuel initial"
                        >
                          {surpUploadingSlot === 'teaser' ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Upload className="w-4 h-4" />
                          )}
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0] || null;
                              void handleUploadSurpriseFile('teaser', file);
                              e.target.value = '';
                            }}
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => setPickerTarget('surprise_teaser')}
                          className="rounded-md border border-white/15 bg-[#181818] px-3 text-white hover:bg-[#222] cursor-pointer"
                          title="Médiathèque"
                        >
                          <ImageIcon className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Préréglages Studio LUMAREEL */}
                    <div className="rounded-md border border-white/15 bg-[#141414] p-3.5 space-y-2.5">
                      <span className="block text-xs font-semibold text-white">
                        Visuels Studio LUMAREEL
                      </span>
                      <div className="grid grid-cols-2 gap-2">
                        {[
                          {
                            label: 'Studio Voiture',
                            url: '/assets/surprise-car-reveal.jpg',
                          },
                          {
                            label: 'Scène auto',
                            url: '',
                          },
                        ].map((preset) => {
                          const isSelected = surpCover.trim() === preset.url;
                          return (
                            <button
                              key={preset.label}
                              type="button"
                              onClick={() => {
                                setSurpCover(preset.url);
                                showToast(
                                  preset.url
                                    ? 'Visuel studio appliqué.'
                                    : 'Scène studio automatique activée.',
                                  'success'
                                );
                              }}
                              className={`rounded-md border px-3 py-2 text-left text-[11px] font-medium transition-colors cursor-pointer ${
                                isSelected
                                  ? 'border-white bg-white text-black'
                                  : 'border-white/15 bg-black text-white hover:border-white/35'
                              }`}
                            >
                              {preset.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Générateur IA — état explicite tant que le fournisseur d'images n'est pas connecté */}
                    <div className="rounded-md border border-white/10 bg-[#101010] p-3.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
                          <Sparkles className="w-3.5 h-3.5 opacity-70" />
                          <span>Génération de visuel par IA</span>
                        </span>
                        <span className="text-[10px] uppercase tracking-wider text-[#8c8c8c] border border-white/15 rounded px-2 py-0.5">
                          Non connecté
                        </span>
                      </div>
                      <p className="text-[11px] text-[#8c8c8c] leading-relaxed">
                        Connectez une clé API de génération d’images sur le serveur pour générer des visuels directement ici. En attendant, importez un fichier image, choisissez un média ou utilisez un visuel Studio ci-dessus.
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={openCurrentSurprisePreview}
                      className="w-full rounded-md border border-white/20 bg-black hover:bg-white/5 px-3.5 py-2.5 text-xs font-semibold text-white inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Eye className="w-4 h-4" />
                      <span>Prévisualiser la révélation avant publication</span>
                    </button>
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 pt-3 border-t border-white/10">
                  <div className="flex items-center gap-1.5">
                    {surpriseStudioStep !== 'general' && (
                      <button
                        type="button"
                        onClick={() =>
                          setSurpriseStudioStep(
                            surpriseStudioStep === 'studio' ? 'reward' : 'general'
                          )
                        }
                        className="rounded-md border border-white/15 px-3 py-2 text-xs text-[#b5b5b5] hover:text-white cursor-pointer"
                      >
                        Précédent
                      </button>
                    )}
                    {surpriseStudioStep !== 'studio' && (
                      <button
                        type="button"
                        onClick={() =>
                          setSurpriseStudioStep(
                            surpriseStudioStep === 'general' ? 'reward' : 'studio'
                          )
                        }
                        className="rounded-md border border-white/15 px-3 py-2 text-xs text-white hover:bg-white/10 cursor-pointer"
                      >
                        Suivant
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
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
                      <span>{editingSurpriseId ? 'Enregistrer' : 'Publier'}</span>
                    </button>
                  </div>
                </div>
              </form>

              {/* Surprises List */}
              <div className="lg:col-span-6 rounded-lg border border-white/10 bg-[#0d0d0d] p-5 space-y-4">
                <div className="border-b border-white/10 pb-3">
                  <h2 className="text-sm font-semibold text-white">
                    Surprises configurées ({surprises.length})
                  </h2>
                </div>

                {surprises.length === 0 ? (
                  <p className="py-10 text-center text-xs text-[#8a8a8a]">
                    Aucune surprise publiée pour le moment.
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
                                className="w-16 h-12 rounded-md object-cover border border-white/10 shrink-0"
                              />
                            ) : (
                              <div className="w-16 h-12 rounded-md border border-white/10 bg-white/[0.03] flex items-center justify-center shrink-0">
                                <Gift className="w-4 h-4 text-[#666]" />
                              </div>
                            )}
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <h3 className="text-sm font-semibold text-white">{s.title}</h3>
                                <span
                                  className={`rounded px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider ${
                                    expired || s.status === 'disabled'
                                      ? 'bg-red-500/15 text-red-300 border border-red-500/25'
                                      : s.status === 'published'
                                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/25'
                                        : 'bg-white/5 text-[#9a9a9a] border border-white/10'
                                  }`}
                                >
                                  {expired
                                    ? 'Expirée'
                                    : s.status === 'published'
                                      ? 'Active'
                                      : s.status === 'disabled'
                                        ? 'Désactivée'
                                        : s.status === 'archived'
                                          ? 'Archivée'
                                          : 'Brouillon'}
                                </span>
                              </div>
                              {s.requiresSecretCode && (
                                <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px]">
                                  <span className="rounded border border-white/20 bg-white/10 px-2 py-0.5 font-mono font-semibold text-white">
                                    Code : {s.secretCode || '—'}
                                  </span>
                                  {s.rewardTitle && (
                                    <span className="text-white/85 font-medium truncate">
                                      {s.rewardTitle}
                                    </span>
                                  )}
                                </div>
                              )}
                              <div className="flex flex-wrap items-center gap-3 text-[10px] text-[#7a7a7a]">
                                <span className="tabular-nums">
                                  Déblocages : {s.claimedCount || 0}
                                  {s.stockLimit ? ` / ${s.stockLimit}` : ''}
                                </span>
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
                              onClick={() =>
                                setPreviewSurpriseData({
                                  rewardType: s.rewardType || 'exclusive_surprise',
                                  revealStyle: s.revealStyle || 'spotlight_veil',
                                  rewardTitle: s.rewardTitle || s.title,
                                  rewardSubtitle: s.rewardSubtitle || s.description || '',
                                  rewardPoints: s.rewardPoints ?? null,
                                  coverUrl: s.coverUrl || '',
                                  teaserCoverUrl: s.teaserCoverUrl || '',
                                  natureLabel: s.natureLabel || 'Code secret',
                                })
                              }
                              className="p-1.5 rounded-md border border-white/10 text-[#b5b5b5] hover:text-white hover:border-white/25 cursor-pointer"
                              title="Prévisualiser la révélation"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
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

                {/* Mode Flash Rewards (Mode A : Échange en points / Mode B : Déblocage + Tarif préférentiel) */}
                <div className="rounded-md border border-white/15 bg-[#141414] p-3.5 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-medium text-[#b5b5b5]">Mode Flash Rewards</label>
                      <select
                        value={flFlashMode}
                        onChange={(e) => setFlFlashMode(e.target.value as 'exchange' | 'unlock')}
                        className="w-full rounded-md border border-white/10 bg-black px-3 py-2 text-xs text-white focus:border-white/30 focus:outline-none"
                      >
                        <option value="exchange">Mode A · Échange 100% points</option>
                        <option value="unlock">Mode B · Déblocage points + tarif</option>
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-medium text-[#b5b5b5]">Coût en Gift Points</label>
                      <input
                        type="number"
                        min={0}
                        value={flPointsCost}
                        onChange={(e) => setFlPointsCost(e.target.value)}
                        placeholder="200"
                        className="w-full rounded-md border border-white/10 bg-black px-3 py-2 text-xs font-mono text-white"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-medium text-[#b5b5b5]">
                        Complément ({flCurrency})
                      </label>
                      <input
                        type="number"
                        min={0}
                        disabled={flFlashMode === 'exchange'}
                        value={flFlashMode === 'exchange' ? '' : flCashComplement}
                        onChange={(e) => setFlCashComplement(e.target.value)}
                        placeholder={flFlashMode === 'exchange' ? '0 (Mode A)' : 'Ex: 10000'}
                        className="w-full rounded-md border border-white/10 bg-black px-3 py-2 text-xs font-mono text-white disabled:opacity-45"
                      />
                    </div>
                  </div>
                </div>

                {/* Concert & Catégorie de billet liée */}
                <div className="rounded-md border border-white/15 bg-[#141414] p-3.5 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-medium text-[#b5b5b5]">Concert / Événement lié</label>
                      <select
                        value={flEventId}
                        onChange={(e) => {
                          const nextEventId = e.target.value;
                          setFlEventId(nextEventId);
                          const ev = events.find((item) => item.id === nextEventId);
                          setFlTicketCategoryId(ev?.categories?.[0]?.id || '');
                        }}
                        className="w-full rounded-md border border-white/10 bg-black px-3 py-2 text-xs text-white focus:border-white/30 focus:outline-none"
                      >
                        <option value="">Offre autonome (sans concert)</option>
                        {events.map((ev) => (
                          <option key={ev.id} value={ev.id}>
                            {ev.title}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-medium text-[#b5b5b5]">Catégorie de billet</label>
                      <select
                        value={flTicketCategoryId}
                        disabled={!selectedFlashEvent}
                        onChange={(e) => setFlTicketCategoryId(e.target.value)}
                        className="w-full rounded-md border border-white/10 bg-black px-3 py-2 text-xs text-white focus:border-white/30 focus:outline-none disabled:opacity-45"
                      >
                        {!selectedFlashEvent ? (
                          <option value="">Sélectionner un concert</option>
                        ) : (
                          selectedFlashEvent.categories.map((cat) => (
                            <option key={cat.id} value={cat.id}>
                              {cat.name} — {cat.price.toLocaleString('fr-FR')} {flCurrency}
                            </option>
                          ))
                        )}
                      </select>
                    </div>
                  </div>

                  {/* Tarification & Réduction automatique */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-white/10">
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-medium text-[#b5b5b5]">Type de réduction</label>
                      <select
                        value={flDiscountType}
                        onChange={(e) => setFlDiscountType(e.target.value as 'percentage' | 'fixed')}
                        className="w-full rounded-md border border-white/10 bg-black px-3 py-2 text-xs text-white focus:border-white/30 focus:outline-none"
                      >
                        <option value="percentage">Pourcentage (%)</option>
                        <option value="fixed">Montant fixe ({flCurrency})</option>
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-medium text-[#b5b5b5]">
                        {flDiscountType === 'percentage' ? 'Réduction (%)' : `Réduction (${flCurrency})`}
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={flDiscountType === 'percentage' ? 99 : undefined}
                        value={flDiscountValue}
                        onChange={(e) => setFlDiscountValue(e.target.value)}
                        placeholder={flDiscountType === 'percentage' ? '50' : '5000'}
                        className="w-full rounded-md border border-white/10 bg-black px-3 py-2 text-xs tabular-nums text-white placeholder:text-[#666] focus:border-white/30 focus:outline-none"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-medium text-[#b5b5b5]">
                        {selectedFlashCategory ? 'Prix original (auto)' : 'Prix original'}
                      </label>
                      <input
                        type="number"
                        min={0}
                        disabled={Boolean(selectedFlashCategory)}
                        value={selectedFlashCategory ? String(selectedFlashCategory.price) : flOriginalPrice}
                        onChange={(e) => setFlOriginalPrice(e.target.value)}
                        placeholder="20000"
                        className="w-full rounded-md border border-white/10 bg-black px-3 py-2 text-xs tabular-nums text-white placeholder:text-[#666] focus:border-white/30 focus:outline-none disabled:opacity-60"
                      />
                    </div>
                  </div>

                  {computedFlashPricingPreview.basePrice !== null &&
                    computedFlashPricingPreview.promoPrice !== null && (
                      <div className="rounded bg-black/70 border border-white/10 px-3 py-2 flex items-center justify-between gap-3 text-xs">
                        <span className="text-[#9a9a9a]">Aperçu tarifaire serveur :</span>
                        <div className="flex items-center gap-2 tabular-nums">
                          {computedFlashPricingPreview.promoPrice < computedFlashPricingPreview.basePrice && (
                            <span className="line-through text-[#777]">
                              {computedFlashPricingPreview.basePrice.toLocaleString('fr-FR')} {flCurrency}
                            </span>
                          )}
                          <span className="font-bold text-white">
                            {computedFlashPricingPreview.promoPrice.toLocaleString('fr-FR')} {flCurrency}
                          </span>
                          {computedFlashPricingPreview.discountLabel && (
                            <span className="rounded bg-white text-black px-1.5 py-0.5 text-[10px] font-bold">
                              {computedFlashPricingPreview.discountLabel}
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-medium text-[#b5b5b5]">Libellé tarif (opt.)</label>
                    <input
                      type="text"
                      value={flPriceLabel}
                      onChange={(e) => setFlPriceLabel(e.target.value)}
                      placeholder="Auto si vide"
                      className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs text-white placeholder:text-[#666] focus:border-white/30 focus:outline-none"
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

                <div className="space-y-1.5">
                  <label className="block text-[11px] font-medium text-[#b5b5b5]">Visuel (auto depuis le concert si vide)</label>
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
                    <label className="block text-[11px] font-medium text-[#b5b5b5]">Stock promotionnel</label>
                    <input
                      type="number"
                      min={1}
                      value={flStockLimit}
                      onChange={(e) => setFlStockLimit(e.target.value)}
                      placeholder="Ex : 1"
                      className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs tabular-nums text-white placeholder:text-[#666] focus:border-white/30 focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-medium text-[#b5b5b5]">Limite par utilisateur</label>
                    <input
                      type="number"
                      min={1}
                      value={flMaxPerUser}
                      onChange={(e) => setFlMaxPerUser(e.target.value)}
                      placeholder="Ex : 1"
                      className="w-full rounded-md border border-white/10 bg-[#141414] px-3 py-2 text-xs tabular-nums text-white placeholder:text-[#666] focus:border-white/30 focus:outline-none"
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
                      placeholder="Ex : 1 seul billet disponible"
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

                <label className="flex items-center gap-2 rounded-md border border-white/10 bg-[#141414] px-3 py-2.5 text-xs text-white cursor-pointer">
                  <input
                    type="checkbox"
                    checked={flIsFeatured}
                    onChange={(e) => setFlIsFeatured(e.target.checked)}
                    className="accent-white"
                  />
                  <span>Mettre cette offre en avant (carte élargie sur la page Ventes Flash)</span>
                </label>

                {flStatus === 'published' && (
                  <div className="rounded-md border border-white/10 bg-[#141414] p-3 space-y-2">
                    <label className="flex items-center gap-2 text-xs font-medium text-white cursor-pointer">
                      <input
                        type="checkbox"
                        checked={flNotifyMembers}
                        onChange={(e) => setFlNotifyMembers(e.target.checked)}
                        className="accent-white"
                      />
                      <Bell className="h-3.5 w-3.5 text-[#a3a3a3]" />
                      <span>Notifier les membres lors de la publication</span>
                    </label>
                    {flNotifyMembers && (
                      <div className="space-y-2 pt-1">
                        <input
                          type="text"
                          value={flNotifyTitle}
                          onChange={(e) => setFlNotifyTitle(e.target.value)}
                          placeholder="Titre de notification (optionnel)"
                          className="w-full rounded-md border border-white/10 bg-black px-2.5 py-1.5 text-xs text-white placeholder:text-[#666] focus:border-white/30 focus:outline-none"
                        />
                        <input
                          type="text"
                          value={flNotifyMessage}
                          onChange={(e) => setFlNotifyMessage(e.target.value)}
                          placeholder="Message personnalisé (optionnel)"
                          className="w-full rounded-md border border-white/10 bg-black px-2.5 py-1.5 text-xs text-white placeholder:text-[#666] focus:border-white/30 focus:outline-none"
                        />
                      </div>
                    )}
                  </div>
                )}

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
                      const scheduled =
                        Boolean(item.startsAt) && new Date(item.startsAt as string).getTime() > Date.now();
                      const soldOut =
                        typeof item.stockLimit === 'number' &&
                        item.stockLimit > 0 &&
                        (item.claimedCount || 0) >= item.stockLimit;
                      const linkedEv = item.eventId
                        ? events.find((ev) => ev.id === item.eventId)
                        : null;
                      const linkedCat =
                        linkedEv && item.ticketCategoryId
                          ? linkedEv.categories.find((c) => c.id === item.ticketCategoryId)
                          : null;
                      const origPrice = item.originalPrice ?? linkedCat?.price ?? null;
                      const promoPrice = item.promotionalPrice ?? item.priceAmount ?? null;
                      const statusLabel = expired
                        ? 'Expirée'
                        : item.status === 'archived'
                          ? 'Archivée'
                          : item.status === 'draft'
                            ? 'Brouillon'
                            : soldOut
                              ? 'Épuisée'
                              : scheduled
                                ? 'Programmée'
                                : 'Active';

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
                                {promoPrice !== null ? (
                                  <span className="rounded border border-white/15 bg-white/5 px-2 py-0.5 text-[10px] font-semibold text-white tabular-nums inline-flex items-center gap-1.5">
                                    {origPrice !== null && promoPrice < origPrice && (
                                      <span className="line-through text-white/45">
                                        {Number(origPrice).toLocaleString('fr-FR')}
                                      </span>
                                    )}
                                    <span>
                                      {Number(promoPrice).toLocaleString('fr-FR')} {item.currency}
                                    </span>
                                  </span>
                                ) : (
                                  item.priceLabel && (
                                    <span className="rounded border border-white/15 bg-white/5 px-2 py-0.5 text-[10px] font-semibold text-white">
                                      {item.priceLabel}
                                    </span>
                                  )
                                )}
                                <span
                                  className={`rounded px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider ${
                                    expired || soldOut
                                      ? 'bg-red-500/15 text-red-300 border border-red-500/25'
                                      : statusLabel === 'Active'
                                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/25'
                                        : 'bg-white/5 text-[#9a9a9a] border border-white/10'
                                  }`}
                                >
                                  {statusLabel}
                                </span>
                              </div>
                              {item.description && (
                                <p className="text-xs text-[#a3a3a3] line-clamp-2">{item.description}</p>
                              )}
                              <div className="flex flex-wrap items-center gap-3 text-[10px] text-[#7a7a7a]">
                                {linkedEv && (
                                  <span>
                                    {linkedEv.title}
                                    {linkedCat?.name || item.ticketCategoryName
                                      ? ` · ${linkedCat?.name || item.ticketCategoryName}`
                                      : ''}
                                  </span>
                                )}
                                {typeof item.stockLimit === 'number' && item.stockLimit > 0 && (
                                  <span className="text-white/80 font-medium tabular-nums">
                                    Ventes : {item.claimedCount || 0}/{item.stockLimit}
                                  </span>
                                )}
                                {typeof item.maxPerUser === 'number' && item.maxPerUser > 0 && (
                                  <span className="tabular-nums">Max {item.maxPerUser}/compte</span>
                                )}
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

          {/* ==================== TAB 5: ATTRIBUER DES POINTS ==================== */}
          {tab === 'manual_award' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Left: Search real member */}
              <div className="lg:col-span-6 rounded-lg border border-white/10 bg-[#0d0d0d] p-5 space-y-4">
                <div className="border-b border-white/10 pb-3">
                  <h2 className="text-sm font-semibold text-white">
                    Rechercher un membre LUMAREEL
                  </h2>
                  <p className="text-[11px] text-[#8a8a8a] mt-0.5">
                    Recherchez par nom, adresse e-mail ou identifiant pour consulter son solde réel et lui attribuer des Gift Points.
                  </p>
                </div>

                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#737373]" />
                  <input
                    type="text"
                    value={memberQuery}
                    onChange={(e) => setMemberQuery(e.target.value)}
                    placeholder="Nom, prénom, e-mail ou identifiant…"
                    className="w-full rounded-md border border-white/15 bg-[#141414] py-2 pl-9 pr-3 text-xs text-white placeholder:text-[#666] focus:border-white/35 focus:outline-none"
                  />
                </div>

                {searchingMembers ? (
                  <div className="py-10 flex items-center justify-center gap-2 text-xs text-[#8a8a8a]">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Recherche en cours…</span>
                  </div>
                ) : memberResults.length === 0 ? (
                  <p className="py-10 text-center text-xs text-[#8a8a8a]">
                    Aucun membre trouvé pour cette recherche.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-[440px] overflow-y-auto pr-1">
                    {memberResults.map((member) => {
                      const isSelected =
                        selectedMember?.email.toLowerCase() === member.email.toLowerCase();
                      const initials = (member.name || member.email || 'M')
                        .split(/\s+/)
                        .slice(0, 2)
                        .map((part) => part[0]?.toUpperCase() || '')
                        .join('');
                      return (
                        <button
                          key={member.email}
                          type="button"
                          onClick={() => {
                            setSelectedMember(member);
                            setManualConfirmOpen(false);
                            setManualFeedback(null);
                          }}
                          className={`w-full text-left rounded-md border p-3 flex items-center justify-between gap-3 transition cursor-pointer ${
                            isSelected
                              ? 'border-white bg-white/[0.08]'
                              : 'border-white/10 bg-[#121212] hover:border-white/25'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            {member.avatarUrl ? (
                              <img
                                src={member.avatarUrl}
                                alt={member.name}
                                className="h-9 w-9 rounded-full object-cover border border-white/15 shrink-0"
                              />
                            ) : (
                              <div className="h-9 w-9 rounded-full border border-white/15 bg-white/5 flex items-center justify-center text-xs font-semibold text-white shrink-0">
                                {initials || 'M'}
                              </div>
                            )}
                            <div className="min-w-0">
                              <p className="truncate text-xs font-semibold text-white">
                                {member.name}
                              </p>
                              <p className="truncate text-[11px] text-[#8a8a8a]">{member.email}</p>
                              {member.userId && (
                                <p className="truncate text-[10px] font-mono text-[#666]">
                                  ID : {member.userId}
                                </p>
                              )}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="text-xs font-semibold tabular-nums text-white">
                              {member.balance.toLocaleString('fr-FR')} GP
                            </p>
                            <p className="text-[10px] text-[#737373]">Solde actuel</p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Right: Attribution form + explicit confirmation step */}
              <div className="lg:col-span-6 rounded-lg border border-white/10 bg-[#0d0d0d] p-5 space-y-5 self-start">
                <div className="border-b border-white/10 pb-3">
                  <h2 className="text-sm font-semibold text-white">
                    Attribution manuelle de Gift Points
                  </h2>
                  <p className="text-[11px] text-[#8a8a8a] mt-0.5">
                    Action sécurisée côté serveur, idempotente et additive : le solde existant du membre est intégralement préservé.
                  </p>
                </div>

                {manualFeedback && (
                  <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 p-3.5 space-y-1">
                    <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>
                        +{manualFeedback.pointsAdded.toLocaleString('fr-FR')} Gift Points attribués à{' '}
                        {manualFeedback.memberName}
                      </span>
                    </div>
                    <p className="text-[11px] text-emerald-200/80">
                      Nouveau solde réel : {manualFeedback.newBalance.toLocaleString('fr-FR')} GP ·{' '}
                      {manualFeedback.notified
                        ? 'Notification envoyée dans l’application.'
                        : 'Aucune notification envoyée.'}
                    </p>
                  </div>
                )}

                {!selectedMember ? (
                  <div className="rounded-md border border-dashed border-white/10 bg-[#121212] py-12 px-6 text-center space-y-2">
                    <Award className="h-6 w-6 mx-auto text-[#666]" />
                    <p className="text-xs text-[#a3a3a3]">
                      Sélectionnez un membre dans la liste de gauche pour consulter son profil et lui attribuer des Gift Points.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {/* Selected member summary card */}
                    <div className="rounded-md border border-white/15 bg-[#121212] p-4 flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <p className="text-[10px] uppercase tracking-[0.14em] text-[#8a8a8a]">
                          Membre sélectionné
                        </p>
                        <p className="text-sm font-semibold text-white truncate mt-0.5">
                          {selectedMember.name}
                        </p>
                        <p className="text-xs text-[#a3a3a3] truncate">{selectedMember.email}</p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-[10px] uppercase tracking-[0.14em] text-[#8a8a8a]">
                          Solde actuel
                        </p>
                        <p className="text-xl font-semibold tabular-nums text-white mt-0.5">
                          {selectedMember.balance.toLocaleString('fr-FR')} GP
                        </p>
                      </div>
                    </div>

                    {!manualConfirmOpen ? (
                      <form onSubmit={handleRequestManualConfirmation} className="space-y-4">
                        <div className="space-y-1.5">
                          <label className="block text-[11px] font-medium text-[#b5b5b5]">
                            Nombre de Gift Points à ajouter *
                          </label>
                          <input
                            type="number"
                            min={1}
                            step={1}
                            required
                            value={manualPointsInput}
                            onChange={(e) => setManualPointsInput(e.target.value)}
                            placeholder="Ex : 100"
                            className="w-full rounded-md border border-white/15 bg-[#141414] px-3 py-2 text-sm font-semibold tabular-nums text-white placeholder:text-[#666] focus:border-white/35 focus:outline-none"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label className="block text-[11px] font-medium text-[#b5b5b5]">
                            Motif ou commentaire (optionnel)
                          </label>
                          <input
                            type="text"
                            value={manualReason}
                            onChange={(e) => setManualReason(e.target.value)}
                            placeholder="Ex : Récompense spéciale LUMAREEL"
                            className="w-full rounded-md border border-white/15 bg-[#141414] px-3 py-2 text-xs text-white placeholder:text-[#666] focus:border-white/35 focus:outline-none"
                          />
                        </div>

                        <label className="flex items-center gap-2 text-xs text-[#d4d4d4] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={manualNotifyMember}
                            onChange={(e) => setManualNotifyMember(e.target.checked)}
                            className="accent-white"
                          />
                          <span>Notifier ce membre dans l’application</span>
                        </label>

                        <div className="flex justify-end pt-1">
                          <button
                            type="submit"
                            className="inline-flex items-center gap-2 rounded-md bg-white px-4 py-2 text-xs font-semibold text-black hover:bg-neutral-200 cursor-pointer"
                          >
                            <Award className="w-3.5 h-3.5" />
                            <span>Vérifier avant attribution</span>
                          </button>
                        </div>
                      </form>
                    ) : (
                      <div className="rounded-lg border border-white/25 bg-[#141414] p-4 space-y-4">
                        <div className="flex items-start gap-2.5">
                          <AlertCircle className="h-4 w-4 text-white shrink-0 mt-0.5" />
                          <div>
                            <h3 className="text-xs font-semibold text-white">
                              Confirmer l’attribution de Gift Points
                            </h3>
                            <p className="text-[11px] text-[#a3a3a3] mt-0.5">
                              Vérifiez ces informations avant de créditer le compte du membre.
                            </p>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-3 rounded-md border border-white/10 bg-black/50 p-3 text-xs">
                          <div>
                            <p className="text-[10px] uppercase tracking-wider text-[#737373]">
                              Destinataire
                            </p>
                            <p className="font-medium text-white truncate mt-0.5">
                              {selectedMember.name}
                            </p>
                            <p className="text-[11px] text-[#8a8a8a] truncate">
                              {selectedMember.email}
                            </p>
                          </div>
                          <div>
                            <p className="text-[10px] uppercase tracking-wider text-[#737373]">
                              Points à ajouter
                            </p>
                            <p className="text-base font-semibold tabular-nums text-white mt-0.5">
                              +{Math.floor(Number(manualPointsInput)).toLocaleString('fr-FR')} GP
                            </p>
                          </div>
                          <div>
                            <p className="text-[10px] uppercase tracking-wider text-[#737373]">
                              Solde actuel → Nouveau solde
                            </p>
                            <p className="font-semibold tabular-nums text-white mt-0.5">
                              {selectedMember.balance.toLocaleString('fr-FR')} GP →{' '}
                              {(
                                selectedMember.balance + Math.floor(Number(manualPointsInput))
                              ).toLocaleString('fr-FR')}{' '}
                              GP
                            </p>
                          </div>
                          <div>
                            <p className="text-[10px] uppercase tracking-wider text-[#737373]">
                              Notification in-app
                            </p>
                            <p className="font-medium text-white mt-0.5">
                              {manualNotifyMember ? 'Activée' : 'Désactivée'}
                            </p>
                          </div>
                          {manualReason.trim() && (
                            <div className="col-span-2 pt-1 border-t border-white/10">
                              <p className="text-[10px] uppercase tracking-wider text-[#737373]">
                                Motif
                              </p>
                              <p className="text-xs text-[#d4d4d4] mt-0.5">{manualReason.trim()}</p>
                            </div>
                          )}
                        </div>

                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            disabled={manualSubmitting}
                            onClick={() => setManualConfirmOpen(false)}
                            className="rounded-md border border-white/15 px-3.5 py-2 text-xs font-medium text-[#b5b5b5] hover:text-white disabled:opacity-50 cursor-pointer"
                          >
                            Modifier
                          </button>
                          <button
                            type="button"
                            disabled={manualSubmitting}
                            onClick={handleConfirmManualAward}
                            className="inline-flex items-center gap-2 rounded-md bg-white px-4 py-2 text-xs font-semibold text-black hover:bg-neutral-200 disabled:opacity-50 cursor-pointer"
                          >
                            {manualSubmitting ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            )}
                            <span>Confirmer l’attribution</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ==================== TAB 6: NOTIFICATIONS ==================== */}
          {tab === 'notifications' && (
            <div className="space-y-5">
              {/* Honest capability status */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/[0.06] p-4 space-y-1">
                  <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>Notifications in-app : actives</span>
                  </div>
                  <p className="text-[11px] text-[#b5b5b5] leading-relaxed">
                    Les compteurs de nouveautés et le centre de notifications dans Mon compte sont opérationnels en temps réel pour tous les membres connectés.
                  </p>
                </div>

                <div className="rounded-lg border border-white/15 bg-[#0d0d0d] p-4 space-y-1">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#d4d4d4]">
                    <AlertCircle className="h-4 w-4 shrink-0 text-[#8a8a8a]" />
                    <span>
                      Notifications push appareil : {pushConfigured ? 'configurées' : 'non configurées'}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#8a8a8a] leading-relaxed">
                    {pushConfigured
                      ? 'Un service push externe est actif.'
                      : 'Aucun service push externe (Web Push / FCM) n’est configuré sur cet environnement. Les alertes restent diffusées de manière fiable dans l’application.'}
                  </p>
                </div>
              </div>

              {/* Per-section settings */}
              <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-5 space-y-4">
                <div className="border-b border-white/10 pb-3">
                  <h2 className="text-sm font-semibold text-white">
                    Paramètres des notifications par section
                  </h2>
                  <p className="text-[11px] text-[#8a8a8a] mt-0.5">
                    Activez ou désactivez les alertes par défaut et personnalisez le titre et le message utilisés lors d’une publication.
                  </p>
                </div>

                {loadingNotifSettings ? (
                  <div className="py-10 flex items-center justify-center gap-2 text-xs text-[#8a8a8a]">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Chargement des paramètres…</span>
                  </div>
                ) : notificationSettings.length === 0 ? (
                  <p className="py-8 text-center text-xs text-[#8a8a8a]">
                    Aucun paramètre disponible pour le moment.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {notificationSettings.map((setting) => (
                      <div
                        key={setting.sectionKey}
                        className="rounded-md border border-white/10 bg-[#121212] p-4 space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <p className="text-xs font-semibold text-white">{setting.label}</p>
                            <p className="text-[10px] font-mono text-[#737373]">
                              Section : {setting.sectionKey} · Destination : {setting.targetPage}
                            </p>
                          </div>

                          <div className="flex items-center gap-3">
                            <label className="flex items-center gap-1.5 text-xs text-[#d4d4d4] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={setting.enabled}
                                onChange={(e) =>
                                  setNotificationSettings((prev) =>
                                    prev.map((item) =>
                                      item.sectionKey === setting.sectionKey
                                        ? { ...item, enabled: e.target.checked }
                                        : item
                                    )
                                  )
                                }
                                className="accent-white"
                              />
                              <span>{setting.enabled ? 'Activée' : 'Désactivée'}</span>
                            </label>
                            <button
                              type="button"
                              disabled={savingKey === `notif_${setting.sectionKey}`}
                              onClick={() => handleSaveNotificationSetting(setting)}
                              className="inline-flex items-center gap-1.5 rounded-md bg-white px-3 py-1.5 text-[11px] font-semibold text-black hover:bg-neutral-200 disabled:opacity-50 cursor-pointer"
                            >
                              {savingKey === `notif_${setting.sectionKey}` ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Save className="w-3.5 h-3.5" />
                              )}
                              <span>Enregistrer</span>
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          <div className="space-y-1">
                            <label className="block text-[10px] uppercase tracking-wider text-[#7a7a7a]">
                              Titre par défaut
                            </label>
                            <input
                              type="text"
                              value={setting.defaultTitle}
                              onChange={(e) =>
                                setNotificationSettings((prev) =>
                                  prev.map((item) =>
                                    item.sectionKey === setting.sectionKey
                                      ? { ...item, defaultTitle: e.target.value }
                                      : item
                                  )
                                )
                              }
                              className="w-full rounded-md border border-white/10 bg-black px-3 py-1.5 text-xs text-white focus:border-white/30 focus:outline-none"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="block text-[10px] uppercase tracking-wider text-[#7a7a7a]">
                              Message par défaut
                            </label>
                            <input
                              type="text"
                              value={setting.defaultMessage}
                              onChange={(e) =>
                                setNotificationSettings((prev) =>
                                  prev.map((item) =>
                                    item.sectionKey === setting.sectionKey
                                      ? { ...item, defaultMessage: e.target.value }
                                      : item
                                  )
                                )
                              }
                              className="w-full rounded-md border border-white/10 bg-black px-3 py-1.5 text-xs text-white focus:border-white/30 focus:outline-none"
                            />
                          </div>
                        </div>
                      </div>
                    ))}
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
            : pickerTarget === 'surprise_teaser'
              ? 'Choisir un visuel initial voilé'
              : 'Choisir un visuel de surprise'
        }
        onSelect={(url) => {
          if (pickerTarget === 'flash') {
            setFlCover(url);
          } else if (pickerTarget === 'surprise_teaser') {
            setSurpTeaserCover(url);
          } else if (pickerTarget === 'surprise') {
            setSurpCover(url);
          }
          setPickerTarget(null);
        }}
      />

      {/* MODALE DE PRÉVISUALISATION EN DIRECT DE LA RÉVÉLATION SURPRISE */}
      {previewSurpriseData && (
        <div
          className="fixed inset-0 z-[120] bg-black/80 backdrop-blur-md flex items-center justify-center p-4 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label="Prévisualisation de la surprise"
        >
          <div className="w-full max-w-2xl">
            <SurpriseRevealStage
              rewardType={previewSurpriseData.rewardType}
              revealStyle={previewSurpriseData.revealStyle}
              rewardTitle={previewSurpriseData.rewardTitle}
              rewardSubtitle={previewSurpriseData.rewardSubtitle}
              rewardPoints={previewSurpriseData.rewardPoints}
              coverUrl={previewSurpriseData.coverUrl}
              teaserCoverUrl={previewSurpriseData.teaserCoverUrl}
              natureLabel={previewSurpriseData.natureLabel}
              previewMode
              onClose={() => setPreviewSurpriseData(null)}
            />
          </div>
        </div>
      )}
    </div>
  );
};

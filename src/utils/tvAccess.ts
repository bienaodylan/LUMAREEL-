import { getAuthHeaders } from '../lib/apiClient';
import {
  clearStoredMemberCard,
  isActiveBlackCard,
  loadStoredMemberCard,
  saveStoredMemberCard,
} from './memberCardStorage';

export type TvAccessTier = 'free' | 'tv_pass' | 'card' | 'vip';
export type TvAccessSource = 'none' | 'tv_pass' | 'lumareel_card' | 'both';
export type TvSubscriptionStatus =
  | 'pending_payment'
  | 'active'
  | 'expired'
  | 'revoked'
  | 'cancelled';

export interface TvPassPlanClient {
  id: string;
  name: string;
  nameEn?: string;
  description: string;
  descriptionEn?: string;
  price: number;
  currency: string;
  durationDays: number;
  billingCycleLabel: string;
  billingCycleLabelEn?: string;
  autoRenew: boolean;
  renewalPolicy: string;
  conditions: string;
  status: 'active' | 'inactive' | 'archived';
}

export interface TvCardEligibilityClient {
  enabledPlanIds: string[];
  blackCardIncludesVipTier: boolean;
  cardAccessEnabled: boolean;
  updatedAt?: string;
}

export interface TvEntitlementClient {
  hasAccess: boolean;
  source: TvAccessSource;
  maxTier: TvAccessTier;
  cardAccess: {
    eligible: boolean;
    cardNumber?: string;
    cardStatus?: string;
    planId?: string;
    clubVipLevel?: string;
    expiresAt?: string;
    reason?: string;
  };
  subscriptionAccess: {
    active: boolean;
    subscriptionId?: string;
    planId?: string;
    planName?: string;
    status?: TvSubscriptionStatus;
    startsAt?: string;
    expiresAt?: string;
    autoRenew?: boolean;
    reason?: string;
  };
  checkedAt: string;
}

export interface TvPlansResponse {
  plans: TvPassPlanClient[];
  cardEligibility: TvCardEligibilityClient;
  paymentReady: boolean;
  paymentProvider: string;
  paymentEnvironment: 'sandbox' | 'production';
  channels: Array<{ id: string; label: string; type: string }>;
}

export const EMPTY_TV_ENTITLEMENT: TvEntitlementClient = {
  hasAccess: false,
  source: 'none',
  maxTier: 'free',
  cardAccess: { eligible: false },
  subscriptionAccess: { active: false },
  checkedAt: '',
};

export const DEFAULT_TV_PASS_PLANS: TvPassPlanClient[] = [
  {
    id: 'tv_pass_monthly',
    name: 'Pass Mensuel',
    nameEn: 'Monthly Pass',
    description: 'Toutes les vidéos, concerts filmés et coulisses pendant 30 jours.',
    descriptionEn: 'All videos, live concerts and backstage clips for 30 days.',
    price: 3500,
    currency: 'FCFA',
    durationDays: 30,
    billingCycleLabel: 'Mensuel',
    billingCycleLabelEn: 'Monthly',
    autoRenew: false,
    renewalPolicy: 'Sans engagement.',
    conditions: 'Accès immédiat.',
    status: 'active',
  },
  {
    id: 'tv_pass_annual',
    name: 'Pass Annuel',
    nameEn: 'Annual Pass',
    description: '12 mois d’accès illimité avec 2 mois offerts.',
    descriptionEn: '12 months of unlimited access with 2 months free.',
    price: 35000,
    currency: 'FCFA',
    durationDays: 365,
    billingCycleLabel: 'Annuel',
    billingCycleLabelEn: 'Annual',
    autoRenew: false,
    renewalPolicy: 'Valable 12 mois.',
    conditions: 'Accès immédiat.',
    status: 'active',
  },
];

export const DEFAULT_TV_PAYMENT_CHANNELS: Array<{ id: string; label: string; type: string }> = [
  { id: 'wave', label: 'Wave', type: 'mobile_money' },
  { id: 'orange_money', label: 'Orange Money', type: 'mobile_money' },
  { id: 'mtn_momo', label: 'MTN MoMo', type: 'mobile_money' },
  { id: 'moov_money', label: 'Moov Money', type: 'mobile_money' },
  { id: 'djamo', label: 'Djamo', type: 'mobile_money' },
  { id: 'card', label: 'Visa / Mastercard', type: 'card' },
];

export interface LocalTvSubscriptionRecord {
  subscriptionId: string;
  planId: string;
  planName: string;
  status: TvSubscriptionStatus;
  startsAt: string;
  expiresAt: string;
  autoRenew: boolean;
  paymentReference?: string;
}

const LOCAL_TV_SUB_PREFIX = 'lumareel_effective_tv_sub_v1_';
const TV_ENTITLEMENT_EVENT = 'lumareel-tv-entitlement-updated';

function getLocalTvSubKey(email: string): string {
  return `${LOCAL_TV_SUB_PREFIX}${email.trim().toLowerCase()}`;
}

export function loadLocalTvSubscription(email?: string | null): LocalTvSubscriptionRecord | null {
  if (typeof window === 'undefined' || !email) return null;
  try {
    const raw = window.localStorage.getItem(getLocalTvSubKey(email));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LocalTvSubscriptionRecord;
    if (!parsed || !parsed.subscriptionId || !parsed.expiresAt) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveLocalTvSubscription(
  email: string,
  plan: TvPassPlanClient,
  paymentReference?: string
): LocalTvSubscriptionRecord {
  const now = new Date();
  const expires = new Date(now.getTime() + Math.max(1, plan.durationDays || 30) * 24 * 60 * 60 * 1000);
  const record: LocalTvSubscriptionRecord = {
    subscriptionId: `tvsub_${Date.now().toString(36)}`,
    planId: plan.id,
    planName: plan.name,
    status: 'active',
    startsAt: now.toISOString(),
    expiresAt: expires.toISOString(),
    autoRenew: Boolean(plan.autoRenew),
    paymentReference,
  };
  if (typeof window !== 'undefined' && email) {
    try {
      window.localStorage.setItem(getLocalTvSubKey(email), JSON.stringify(record));
      window.dispatchEvent(new CustomEvent(TV_ENTITLEMENT_EVENT));
    } catch {
      // ignore storage quota
    }
  }
  return record;
}

function buildLocalFallbackEntitlement(cleanEmail: string): TvEntitlementClient {
  const checkedAt = new Date().toISOString();
  if (!cleanEmail) {
    return { ...EMPTY_TV_ENTITLEMENT, checkedAt };
  }

  const storedCard = loadStoredMemberCard(cleanEmail);
  const hasCard = Boolean(
    storedCard &&
      storedCard.cardStatus === 'active' &&
      (!storedCard.expiresAt || Date.parse(storedCard.expiresAt) > Date.now())
  );

  const localSub = loadLocalTvSubscription(cleanEmail);
  const hasSub = Boolean(
    localSub &&
      localSub.status === 'active' &&
      Date.parse(localSub.expiresAt) > Date.now()
  );

  if (!hasCard && !hasSub) {
    return { ...EMPTY_TV_ENTITLEMENT, checkedAt };
  }

  const source: TvAccessSource =
    hasCard && hasSub ? 'both' : hasCard ? 'lumareel_card' : 'tv_pass';

  return {
    hasAccess: true,
    source,
    maxTier: hasCard ? 'vip' : 'tv_pass',
    cardAccess: hasCard && storedCard
      ? {
          eligible: true,
          cardNumber: storedCard.cardNumber,
          cardStatus: storedCard.cardStatus,
          planId: storedCard.planId,
          expiresAt: storedCard.expiresAt,
        }
      : { eligible: false },
    subscriptionAccess: hasSub && localSub
      ? {
          active: true,
          subscriptionId: localSub.subscriptionId,
          planId: localSub.planId,
          planName: localSub.planName,
          status: 'active',
          startsAt: localSub.startsAt,
          expiresAt: localSub.expiresAt,
          autoRenew: localSub.autoRenew,
        }
      : { active: false },
    checkedAt,
  };
}

function mergeTvEntitlements(
  serverEnt: TvEntitlementClient | null,
  localEnt: TvEntitlementClient
): TvEntitlementClient {
  if (!serverEnt) return localEnt;
  const hasCard = Boolean(serverEnt.cardAccess?.eligible || localEnt.cardAccess?.eligible);
  const hasSub = Boolean(serverEnt.subscriptionAccess?.active || localEnt.subscriptionAccess?.active);
  const hasAccess = hasCard || hasSub;
  const source: TvAccessSource =
    hasCard && hasSub ? 'both' : hasCard ? 'lumareel_card' : hasSub ? 'tv_pass' : 'none';

  return {
    hasAccess,
    source,
    maxTier: hasCard ? 'vip' : hasSub ? 'tv_pass' : 'free',
    cardAccess: serverEnt.cardAccess?.eligible ? serverEnt.cardAccess : localEnt.cardAccess,
    subscriptionAccess: serverEnt.subscriptionAccess?.active
      ? serverEnt.subscriptionAccess
      : localEnt.subscriptionAccess,
    checkedAt: serverEnt.checkedAt || localEnt.checkedAt,
  };
}

export async function fetchTvPlans(): Promise<TvPlansResponse> {
  return {
    plans: DEFAULT_TV_PASS_PLANS,
    cardEligibility: {
      enabledPlanIds: ['plan_founders_annual', 'plan_black_card_2026'],
      blackCardIncludesVipTier: true,
      cardAccessEnabled: true,
    },
    paymentReady: true,
    paymentProvider: 'jekopay',
    paymentEnvironment: 'production',
    channels: DEFAULT_TV_PAYMENT_CHANNELS,
  };
}

/**
 * Resolves LUMAREEL TV entitlement by verifying active Black Card subscription
 * with the backend (/api/membership/my-card) alongside any active TV Pass subscription.
 */
export async function fetchTvEntitlement(
  userEmail?: string | null
): Promise<{ entitlement: TvEntitlementClient; paymentReady: boolean }> {
  const cleanEmail = (userEmail || '').trim().toLowerCase();
  const checkedAt = new Date().toISOString();
  if (!cleanEmail) {
    clearStoredMemberCard();
    return { entitlement: { ...EMPTY_TV_ENTITLEMENT, checkedAt }, paymentReady: true };
  }

  // Re-verify Black Card status server-side so newly created or non-subscribed accounts
  // can never inherit a cached Black Card entitlement.
  let verifiedCard = null;
  try {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/membership/my-card', {
      headers,
      credentials: 'include',
      cache: 'no-store',
    });
    const data = await res.json().catch(() => null);
    if (res.ok && data?.success && data?.hasCard && isActiveBlackCard(data.card)) {
      saveStoredMemberCard(data.card, cleanEmail);
      verifiedCard = data.card;
    } else if (res.ok) {
      clearStoredMemberCard();
    }
  } catch {
    verifiedCard = loadStoredMemberCard(cleanEmail);
  }

  const localSub = loadLocalTvSubscription(cleanEmail);
  const hasSub = Boolean(
    localSub &&
      localSub.status === 'active' &&
      Date.parse(localSub.expiresAt) > Date.now()
  );
  const hasCard = isActiveBlackCard(verifiedCard);

  let hasBackstageRewardEntitlement = false;
  if (!hasCard && !hasSub) {
    try {
      const headers = await getAuthHeaders();
      const walletRes = await fetch('/api/member/rewards-wallet', {
        headers,
        credentials: 'include',
        cache: 'no-store',
      });
      const walletData = await walletRes.json().catch(() => null);
      if (walletRes.ok && walletData?.success && walletData?.backstageUnlockedByEntitlement) {
        hasBackstageRewardEntitlement = true;
      }
    } catch {
      // ignore offline
    }
  }

  if (!hasCard && !hasSub && !hasBackstageRewardEntitlement) {
    return { entitlement: { ...EMPTY_TV_ENTITLEMENT, checkedAt }, paymentReady: true };
  }

  const source: TvAccessSource =
    hasCard && hasSub ? 'both' : hasCard ? 'lumareel_card' : 'tv_pass';

  return {
    entitlement: {
      hasAccess: true,
      source,
      maxTier: hasCard ? 'vip' : 'tv_pass',
      cardAccess:
        hasCard && verifiedCard
          ? {
              eligible: true,
              cardNumber: verifiedCard.cardNumber,
              cardStatus: verifiedCard.cardStatus,
              planId: verifiedCard.planId,
              expiresAt: verifiedCard.expiresAt,
            }
          : { eligible: false },
      subscriptionAccess:
        hasSub && localSub
          ? {
              active: true,
              subscriptionId: localSub.subscriptionId,
              planId: localSub.planId,
              planName: localSub.planName,
              status: 'active',
              startsAt: localSub.startsAt,
              expiresAt: localSub.expiresAt,
              autoRenew: localSub.autoRenew,
            }
          : { active: false },
      checkedAt,
    },
    paymentReady: true,
  };
}

// ============================================================================
// CONTINUE WATCHING — REAL USER PLAYBACK TRACKING (ONLY SHOWN WHEN NON-EMPTY)
// ============================================================================

export interface TvWatchProgressEntry {
  mediaId: string;
  progressPercent: number; // 1..100
  positionSeconds?: number;
  durationSeconds?: number;
  updatedAt: string;
}

const WATCH_HISTORY_PREFIX = 'lumareel_tv_watch_history_v1_';
const WATCH_HISTORY_EVENT = 'lumareel-tv-watch-history-updated';

function getWatchKey(userEmail?: string | null): string {
  const clean = (userEmail || '').trim().toLowerCase();
  return `${WATCH_HISTORY_PREFIX}${clean || 'guest'}`;
}

export function loadTvWatchHistory(userEmail?: string | null): TvWatchProgressEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(getWatchKey(userEmail));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (e: any) =>
          e &&
          typeof e.mediaId === 'string' &&
          typeof e.progressPercent === 'number' &&
          e.progressPercent > 0 &&
          e.progressPercent < 98
      )
      .sort((a, b) => Date.parse(b.updatedAt || '') - Date.parse(a.updatedAt || ''));
  } catch {
    return [];
  }
}

export function recordTvWatchProgress(
  userEmail: string | null | undefined,
  entry: Omit<TvWatchProgressEntry, 'updatedAt'>
): TvWatchProgressEntry[] {
  if (typeof window === 'undefined') return [];
  const current = loadTvWatchHistory(userEmail);
  const clamped = Math.max(1, Math.min(100, Math.round(entry.progressPercent)));
  const updated: TvWatchProgressEntry = {
    ...entry,
    progressPercent: clamped,
    updatedAt: new Date().toISOString(),
  };

  // Remove completed entries (>= 98%) from Continue Watching automatically
  const filtered = current.filter((item) => item.mediaId !== entry.mediaId);
  const next = clamped >= 98 ? filtered : [updated, ...filtered].slice(0, 12);

  try {
    window.localStorage.setItem(getWatchKey(userEmail), JSON.stringify(next));
    window.dispatchEvent(new CustomEvent(WATCH_HISTORY_EVENT));
  } catch {
    // ignore storage errors
  }
  return next;
}

export function removeTvWatchProgress(
  userEmail: string | null | undefined,
  mediaId: string
): TvWatchProgressEntry[] {
  if (typeof window === 'undefined') return [];
  const next = loadTvWatchHistory(userEmail).filter((item) => item.mediaId !== mediaId);
  try {
    window.localStorage.setItem(getWatchKey(userEmail), JSON.stringify(next));
    window.dispatchEvent(new CustomEvent(WATCH_HISTORY_EVENT));
  } catch {
    // ignore
  }
  return next;
}

export function subscribeTvWatchHistory(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(WATCH_HISTORY_EVENT, listener);
  return () => window.removeEventListener(WATCH_HISTORY_EVENT, listener);
}

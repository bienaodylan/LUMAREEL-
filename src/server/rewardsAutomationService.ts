import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { db } from './db.js';
import { ecosystemService } from './ecosystemService.js';
import type { Order, Ticket } from '../types/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, '../../data');
const STORE_PATH = path.join(DATA_DIR, 'rewards-automation-store.json');

export type BenefitCategory = 'A' | 'B' | 'C';

export type EntitlementType =
  | 'early_access'
  | 'backstage_access'
  | 'vip_upgrade'
  | 'free_ticket'
  | 'meet_and_greet'
  | 'physical_gift'
  | 'partner_gift'
  | 'priority_booking'
  | 'coupon';

export type EntitlementStatus =
  | 'pending'
  | 'available'
  | 'reserved'
  | 'used'
  | 'partially_used'
  | 'expired'
  | 'cancelled'
  | 'pending_admin_review';

export type PhysicalFulfillmentStatus =
  | 'reserved'
  | 'preparing'
  | 'ready'
  | 'delivered'
  | 'cancelled';

export interface ZeroResetSnapshotItem {
  email: string;
  userId?: string;
  previousBalance: number;
  earned: number;
  spent: number;
  transactionCount: number;
  adjustmentTxId?: string | null;
}

export interface ZeroResetReport {
  id: string;
  batchKey: string;
  executedBy: string;
  executedAt: string;
  reason: string;
  accountsScanned: number;
  accountsAffected: number;
  totalPointsZeroed: number;
  legacyVouchersPaused: number;
  allBalancesZero: boolean;
  historyPreserved: boolean;
  ordersAndTicketsUntouched: boolean;
  snapshots: ZeroResetSnapshotItem[];
}

export interface LoyaltyEventBudget {
  id: string;
  eventId: string | null; // null = budget global programme
  label: string;
  currency: string;
  totalBudgetFcfa: number;
  reservedBudgetFcfa: number;
  consumedBudgetFcfa: number;
  maxCouponAmountFcfa: number;
  maxDiscountPercent: number;
  maxCouponsTotal: number;
  issuedCouponsCount: number;
  maxCouponsPerMember: number;
  allowedEventIds: string[];
  eligibleCategoryIds: string[];
  allowStacking: boolean;
  startsAt: string | null;
  endsAt: string | null;
  isActive: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface LoyaltyAutomationRule {
  id: string;
  code: string;
  name: string;
  description: string;
  triggerType: 'event_attendance' | 'order_confirmed' | 'inactivity_scan' | 'milestone_scan' | 'birthday_scan';
  benefitCategory: BenefitCategory;
  entitlementType: EntitlementType;
  conditions: {
    minAttendedEvents?: number;
    minConfirmedOrders?: number;
    minPointsBalance?: number;
    inactiveDaysMin?: number;
    birthdayMonthOnly?: boolean;
  };
  rewardPayload: {
    title: string;
    description?: string;
    durationDays?: number;
    discountType?: 'percentage' | 'fixed';
    discountValue?: number;
    maxDiscountFcfa?: number;
    allowStacking?: boolean;
    stockLimit?: number | null;
    grantedCount?: number;
  };
  autoExecute: boolean; // Toujours false pour Catégories B et C
  cooldownDays: number;
  maxPerMember: number;
  allowedEventIds: string[];
  isActive: boolean;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface LoyaltySegment {
  id: string;
  code: string;
  name: string;
  segmentType:
    | 'most_loyal'
    | 'multi_event'
    | 'repeat_buyers'
    | 'inactive_members'
    | 'points_threshold'
    | 'registered_birthday'
    | 'event_attendees';
  criteriaLabel: string;
  criteria: Record<string, unknown>;
  memberCount: number;
  memberEmails: string[];
  proposedAdvantage: string;
  estimatedCostFcfa: number;
  computedAt: string;
}

export interface RewardsIntelligenceRecommendation {
  id: string;
  segmentCode: string;
  segmentName: string;
  title: string;
  explanation: string;
  rationaleMetrics: Record<string, string | number>;
  recommendedCategory: BenefitCategory;
  entitlementType: EntitlementType;
  suggestedOffer: {
    title: string;
    discountType?: 'percentage' | 'fixed';
    discountValue?: number;
    maxDiscountFcfa?: number;
    durationDays?: number;
  };
  targetEmails: string[];
  targetCount: number;
  estimatedCostFcfa: number;
  requiresApproval: boolean;
  generatedAt: string;
}

export interface LoyaltyCampaignRecord {
  id: string;
  title: string;
  description: string;
  benefitCategory: BenefitCategory;
  campaignType: 'coupon_campaign' | 'discount' | 'free_ticket' | 'vip_upgrade' | 'message_campaign' | 'exceptional_gift' | 'category_a_drop';
  segmentCode?: string | null;
  targetEmails: string[];
  targetCount: number;
  budgetId: string | null;
  discountType?: 'percentage' | 'fixed' | 'free_ticket' | 'perk';
  discountValue: number;
  maxDiscountFcfa: number;
  maxCoupons: number;
  estimatedCostFcfa: number;
  allowedEventIds: string[];
  eligibleCategoryIds: string[];
  allowStacking: boolean;
  messageTitle: string;
  messageBody: string;
  expiresAt: string | null;
  status: 'draft' | 'pending_approval' | 'needs_verification' | 'approved' | 'rejected' | 'executed' | 'cancelled';
  reason: string;
  createdBy: string;
  approvedBy?: string | null;
  approvedAt?: string | null;
  rejectedReason?: string | null;
  executionStats: {
    couponsIssued: number;
    entitlementsIssued: number;
    notificationsSent: number;
    notificationsSkippedByPrefs: number;
    notificationsDeduplicated: number;
  };
  createdAt: string;
  updatedAt: string;
}

export interface LoyaltyApprovalRequest {
  id: string;
  requestType:
    | 'category_a_benefit'
    | 'coupon_campaign'
    | 'discount'
    | 'free_ticket'
    | 'vip_upgrade'
    | 'message_campaign'
    | 'exceptional_gift';
  benefitCategory: BenefitCategory;
  campaignId?: string | null;
  targetMemberEmail?: string | null;
  title: string;
  summary: string;
  eligibilityCriteria: string;
  beneficiaryCount: number;
  beneficiaryEmails: string[];
  discountLabel?: string;
  estimatedMaxCostFcfa: number;
  budgetId?: string | null;
  expiresAt?: string | null;
  payload: Record<string, any>;
  status: 'pending' | 'needs_verification' | 'approved' | 'rejected' | 'modified_approved';
  decisionNote?: string | null;
  decidedBy?: string | null;
  decidedAt?: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface LoyaltyCouponRecord {
  id: string;
  code: string;
  campaignId?: string | null;
  budgetId?: string | null;
  memberEmail: string;
  title: string;
  discountType: 'percentage' | 'fixed';
  discountValue: number;
  maxDiscountFcfa: number;
  faceValueFcfa: number;
  consumedDiscountFcfa: number;
  allowedEventIds: string[];
  eligibleCategoryIds: string[];
  allowStacking: boolean;
  maxUses: number;
  usesCount: number;
  status: 'available' | 'reserved' | 'used' | 'expired' | 'cancelled' | 'pending_admin_review';
  reservedOrderId?: string | null;
  reservedAmountFcfa?: number;
  reservedUntil?: string | null;
  usedOrderId?: string | null;
  usedAt?: string | null;
  expiresAt: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface MemberEntitlementRecord {
  id: string;
  code: string;
  memberEmail: string;
  entitlementType: EntitlementType;
  benefitCategory: BenefitCategory;
  title: string;
  description: string;
  status: EntitlementStatus;
  fulfillmentStatus?: PhysicalFulfillmentStatus | null;
  maxUses: number;
  remainingUses: number;
  source: string;
  sourceRef?: string | null;
  linkedOrderId?: string | null;
  linkedTicketIds?: string[];
  linkedCouponCode?: string | null;
  eventId?: string | null;
  metadata?: Record<string, unknown>;
  grantedBy: string;
  grantedAt: string;
  expiresAt: string | null;
  updatedAt: string;
}

export interface EntitlementUsageRecord {
  id: string;
  entitlementId: string;
  memberEmail: string;
  action: string;
  actorEmail: string;
  actorRole: string;
  referenceId?: string | null;
  note?: string;
  createdAt: string;
}

export interface AutomationRunLog {
  id: string;
  runType: 'manual_scan' | 'scheduled_scan' | 'event_trigger';
  triggeredBy: string;
  rulesEvaluated: number;
  categoryAGranted: number;
  approvalsQueued: number;
  recommendationsGenerated: number;
  notes: string[];
  createdAt: string;
}

interface RewardsAutomationStoreData {
  zeroResetReports: ZeroResetReport[];
  budgets: LoyaltyEventBudget[];
  automationRules: LoyaltyAutomationRule[];
  segments: LoyaltySegment[];
  recommendations: RewardsIntelligenceRecommendation[];
  campaigns: LoyaltyCampaignRecord[];
  approvalRequests: LoyaltyApprovalRequest[];
  coupons: LoyaltyCouponRecord[];
  entitlements: MemberEntitlementRecord[];
  entitlementUsages: EntitlementUsageRecord[];
  automationRuns: AutomationRunLog[];
  sentNotificationKeys: string[];
}

const normalizeEmail = (email?: string | null): string =>
  String(email || '').trim().toLowerCase();

const isIsoExpired = (iso?: string | null): boolean => {
  if (!iso) return false;
  const ts = Date.parse(iso);
  return Number.isFinite(ts) && ts <= Date.now();
};

const createDefaultRules = (): LoyaltyAutomationRule[] => {
  const now = new Date().toISOString();
  return [
    {
      id: 'arule_cat_a_backstage_3',
      code: 'cat_a_backstage_3_events',
      name: 'Accès Backstage après 3 événements',
      description:
        'Catégorie A — Débloque automatiquement un accès Backstage (30 jours) dès 3 présences vérifiées.',
      triggerType: 'event_attendance',
      benefitCategory: 'A',
      entitlementType: 'backstage_access',
      conditions: { minAttendedEvents: 3 },
      rewardPayload: {
        title: 'Accès Backstage Privilège (30 jours)',
        description: 'Accès complet aux vidéos et coulisses LUMARÉEL Backstage pendant 30 jours.',
        durationDays: 30,
        stockLimit: 500,
        grantedCount: 0,
      },
      autoExecute: true,
      cooldownDays: 90,
      maxPerMember: 2,
      allowedEventIds: [],
      isActive: true,
      updatedBy: 'system',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'arule_cat_a_early_access',
      code: 'cat_a_early_access_loyal',
      name: 'Accès anticipé billetterie (2 commandes)',
      description:
        'Catégorie A — Attribue automatiquement un droit d’accès anticipé dès 2 commandes confirmées.',
      triggerType: 'order_confirmed',
      benefitCategory: 'A',
      entitlementType: 'early_access',
      conditions: { minConfirmedOrders: 2 },
      rewardPayload: {
        title: 'Accès Anticipé Billetterie LUMARÉEL',
        description: 'Accès prioritaire 24h avant l’ouverture publique des prochains événements.',
        durationDays: 60,
        stockLimit: 1000,
        grantedCount: 0,
      },
      autoExecute: true,
      cooldownDays: 60,
      maxPerMember: 3,
      allowedEventIds: [],
      isActive: true,
      updatedBy: 'system',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'arule_cat_b_reactivation_10',
      code: 'cat_b_reactivation_coupon_10pct',
      name: 'Coupon réactivation inactifs (-10 %)',
      description:
        'Catégorie B — Détecte les membres inactifs (>45 jours) et soumet un coupon -10 % à validation admin.',
      triggerType: 'inactivity_scan',
      benefitCategory: 'B',
      entitlementType: 'coupon',
      conditions: { inactiveDaysMin: 45, minConfirmedOrders: 1 },
      rewardPayload: {
        title: 'Coupon Réactivation -10 %',
        description: 'Valable sur un billet éligible, non cumulable avec les Ventes Flash.',
        durationDays: 21,
        discountType: 'percentage',
        discountValue: 10,
        maxDiscountFcfa: 5000,
        allowStacking: false,
      },
      autoExecute: false, // STRICT : Catégorie B jamais automatique
      cooldownDays: 90,
      maxPerMember: 1,
      allowedEventIds: [],
      isActive: true,
      updatedBy: 'system',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'arule_cat_c_vip_upgrade',
      code: 'cat_c_vip_upgrade_top_loyal',
      name: 'Proposition Surclassement VIP (Top Fidèles)',
      description:
        'Catégorie C — Prépare une proposition de surclassement VIP à valider manuellement dès 5 commandes.',
      triggerType: 'milestone_scan',
      benefitCategory: 'C',
      entitlementType: 'vip_upgrade',
      conditions: { minConfirmedOrders: 5 },
      rewardPayload: {
        title: 'Surclassement VIP Nominatif',
        description: 'Accès zone VIP vérifiable au contrôle d’entrée (validation admin requise).',
        durationDays: 90,
      },
      autoExecute: false, // STRICT : Catégorie C jamais automatique
      cooldownDays: 180,
      maxPerMember: 1,
      allowedEventIds: [],
      isActive: true,
      updatedBy: 'system',
      createdAt: now,
      updatedAt: now,
    },
  ];
};

const createDefaultBudget = (): LoyaltyEventBudget => {
  const now = new Date().toISOString();
  return {
    id: 'bud_global_default',
    eventId: null,
    label: 'Budget Promotionnel Global LUMARÉEL Rewards',
    currency: 'FCFA',
    totalBudgetFcfa: 250000,
    reservedBudgetFcfa: 0,
    consumedBudgetFcfa: 0,
    maxCouponAmountFcfa: 10000,
    maxDiscountPercent: 15,
    maxCouponsTotal: 50,
    issuedCouponsCount: 0,
    maxCouponsPerMember: 1,
    allowedEventIds: [],
    eligibleCategoryIds: [],
    allowStacking: false,
    startsAt: null,
    endsAt: null,
    isActive: true,
    createdBy: 'system',
    createdAt: now,
    updatedAt: now,
  };
};

class RewardsAutomationService {
  private store: RewardsAutomationStoreData;

  constructor() {
    this.store = this.loadStore();
  }

  private createEmptyStore(): RewardsAutomationStoreData {
    return {
      zeroResetReports: [],
      budgets: [createDefaultBudget()],
      automationRules: createDefaultRules(),
      segments: [],
      recommendations: [],
      campaigns: [],
      approvalRequests: [],
      coupons: [],
      entitlements: [],
      entitlementUsages: [],
      automationRuns: [],
      sentNotificationKeys: [],
    };
  }

  private loadStore(): RewardsAutomationStoreData {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      if (fs.existsSync(STORE_PATH)) {
        const parsed = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8'));
        const base = this.createEmptyStore();
        return {
          ...base,
          ...parsed,
          budgets: Array.isArray(parsed.budgets) && parsed.budgets.length > 0 ? parsed.budgets : base.budgets,
          automationRules:
            Array.isArray(parsed.automationRules) && parsed.automationRules.length > 0
              ? parsed.automationRules
              : base.automationRules,
        };
      }
    } catch (err) {
      console.warn('[REWARDS AUTOMATION LOAD WARN]', err);
    }
    const fresh = this.createEmptyStore();
    this.saveStore(fresh);
    return fresh;
  }

  private saveStore(data: RewardsAutomationStoreData = this.store): void {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      fs.writeFileSync(STORE_PATH, JSON.stringify(data, null, 2), 'utf8');
    } catch (err) {
      console.warn('[REWARDS AUTOMATION PERSIST WARN]', err);
    }
  }

  // ============================================================================
  // 1. REMISE À ZÉRO INITIALE PROPRE & IDEMPOTENTE (SECTION 3)
  // ============================================================================
  public executeGlobalZeroReset(params: {
    batchKey: string;
    actorEmail: string;
    reason?: string;
  }): { alreadyExecuted: boolean; report: ZeroResetReport } {
    const cleanBatchKey = String(params.batchKey || '').trim();
    if (!cleanBatchKey) {
      throw new Error('Identifiant de lot (batchKey) requis pour garantir l’idempotence.');
    }
    const existing = this.store.zeroResetReports.find((r) => r.batchKey === cleanBatchKey);
    if (existing) {
      return { alreadyExecuted: true, report: existing };
    }

    const actor = normalizeEmail(params.actorEmail) || 'system';
    const reason =
      String(params.reason || '').trim() ||
      'Remise à zéro initiale propre — LUMARÉEL Rewards & Automation System';

    // 1. Identifier tous les comptes de fidélité & sauvegarder l'état logique
    const accounts = ecosystemService.listAllLoyaltyAccountsForAutomation();
    const snapshots: ZeroResetSnapshotItem[] = [];
    let accountsAffected = 0;
    let totalPointsZeroed = 0;

    for (const acc of accounts) {
      let adjustmentTxId: string | null = null;
      if (acc.balance !== 0) {
        accountsAffected += 1;
        totalPointsZeroed += Math.abs(acc.balance);
        const adj = ecosystemService.postLedgerEntry({
          email: acc.email,
          userId: acc.userId,
          points: -acc.balance,
          transactionType: 'adjustment',
          actionType: 'zero_reset',
          reason: `Régularisation administrative — Remise à zéro initiale (${cleanBatchKey})`,
          description: `${reason} — Solde ramené de ${acc.balance} GP à 0 GP par ${actor}.`,
          source: 'zero_reset',
          triggerRef: cleanBatchKey,
          idempotencyKey: `zero_reset:${cleanBatchKey}:${acc.email}`,
          createdBy: actor,
          metadata: {
            resetBatchKey: cleanBatchKey,
            previousBalance: acc.balance,
            reason,
          },
          notify: false,
        });
        adjustmentTxId = adj.transaction.id;
      }

      snapshots.push({
        email: acc.email,
        userId: acc.userId,
        previousBalance: acc.balance,
        earned: acc.earned,
        spent: acc.spent,
        transactionCount: acc.transactionCount,
        adjustmentTxId,
      });
    }

    // 2. Placer les anciens bons/récompenses non utilisés en révision administrative (sans supprimer)
    const pausedLegacy = ecosystemService.pauseActiveRedemptionsForZeroReset(cleanBatchKey);

    // 3. Vérification finale que tous les soldes disponibles sont bien à 0
    const postAccounts = ecosystemService.listAllLoyaltyAccountsForAutomation();
    const nonZeroRemaining = postAccounts.filter((a) => a.balance !== 0).length;

    const report: ZeroResetReport = {
      id: `zrst_${crypto.randomBytes(6).toString('hex')}`,
      batchKey: cleanBatchKey,
      executedBy: actor,
      executedAt: new Date().toISOString(),
      reason,
      accountsScanned: accounts.length,
      accountsAffected,
      totalPointsZeroed,
      legacyVouchersPaused: pausedLegacy.pausedCount,
      allBalancesZero: nonZeroRemaining === 0,
      historyPreserved: true,
      ordersAndTicketsUntouched: true,
      snapshots,
    };

    this.store.zeroResetReports.unshift(report);
    ecosystemService.recordAudit(actor, 'loyalty_zero_reset', 'loyalty_system', report.id, {
      batchKey: cleanBatchKey,
      accountsScanned: report.accountsScanned,
      accountsAffected: report.accountsAffected,
      totalPointsZeroed: report.totalPointsZeroed,
      legacyVouchersPaused: report.legacyVouchersPaused,
      allBalancesZero: report.allBalancesZero,
    });
    this.saveStore();
    return { alreadyExecuted: false, report };
  }

  public getZeroResetReports(): ZeroResetReport[] {
    return this.store.zeroResetReports;
  }

  // ============================================================================
  // 2. CONTRÔLE FINANCIER & BUDGETS PAR ÉVÉNEMENT (SECTION 9)
  // ============================================================================
  public listBudgets(): LoyaltyEventBudget[] {
    return this.store.budgets;
  }

  public getBudgetRemaining(budget: LoyaltyEventBudget): number {
    return Math.max(
      0,
      Math.round(budget.totalBudgetFcfa - budget.reservedBudgetFcfa - budget.consumedBudgetFcfa)
    );
  }

  public saveEventBudget(
    actorEmail: string,
    input: Partial<LoyaltyEventBudget> & { id?: string; label: string; totalBudgetFcfa: number }
  ): LoyaltyEventBudget {
    const now = new Date().toISOString();
    const totalBudgetFcfa = Math.max(0, Math.round(Number(input.totalBudgetFcfa)));
    const maxCouponAmountFcfa = Math.max(0, Math.round(Number(input.maxCouponAmountFcfa ?? 10000)));
    const maxDiscountPercent = Math.min(100, Math.max(0, Number(input.maxDiscountPercent ?? 15)));
    const maxCouponsTotal = Math.max(0, Math.round(Number(input.maxCouponsTotal ?? 50)));
    const maxCouponsPerMember = Math.max(1, Math.round(Number(input.maxCouponsPerMember ?? 1)));

    const existing = input.id ? this.store.budgets.find((b) => b.id === input.id) : undefined;
    if (existing) {
      const committed = existing.reservedBudgetFcfa + existing.consumedBudgetFcfa;
      if (totalBudgetFcfa < committed) {
        throw new Error(
          `Le budget total (${totalBudgetFcfa} FCFA) ne peut pas être inférieur aux montants déjà réservés et consommés (${committed} FCFA).`
        );
      }
      existing.eventId = input.eventId === undefined ? existing.eventId : input.eventId || null;
      existing.label = String(input.label || existing.label).trim().slice(0, 140);
      existing.totalBudgetFcfa = totalBudgetFcfa;
      existing.maxCouponAmountFcfa = maxCouponAmountFcfa;
      existing.maxDiscountPercent = maxDiscountPercent;
      existing.maxCouponsTotal = maxCouponsTotal;
      existing.maxCouponsPerMember = maxCouponsPerMember;
      existing.allowedEventIds = Array.isArray(input.allowedEventIds)
        ? input.allowedEventIds.filter(Boolean)
        : existing.allowedEventIds;
      existing.eligibleCategoryIds = Array.isArray(input.eligibleCategoryIds)
        ? input.eligibleCategoryIds.filter(Boolean)
        : existing.eligibleCategoryIds;
      existing.allowStacking =
        typeof input.allowStacking === 'boolean' ? input.allowStacking : existing.allowStacking;
      existing.startsAt = input.startsAt !== undefined ? input.startsAt || null : existing.startsAt;
      existing.endsAt = input.endsAt !== undefined ? input.endsAt || null : existing.endsAt;
      existing.isActive = typeof input.isActive === 'boolean' ? input.isActive : existing.isActive;
      existing.updatedAt = now;
      ecosystemService.recordAudit(actorEmail, 'update_loyalty_budget', 'loyalty_budget', existing.id, {
        totalBudgetFcfa,
        eventId: existing.eventId,
      });
      this.saveStore();
      return existing;
    }

    const created: LoyaltyEventBudget = {
      id: `bud_${crypto.randomBytes(6).toString('hex')}`,
      eventId: input.eventId || null,
      label: String(input.label || 'Budget Promotionnel').trim().slice(0, 140),
      currency: 'FCFA',
      totalBudgetFcfa,
      reservedBudgetFcfa: 0,
      consumedBudgetFcfa: 0,
      maxCouponAmountFcfa,
      maxDiscountPercent,
      maxCouponsTotal,
      issuedCouponsCount: 0,
      maxCouponsPerMember,
      allowedEventIds: Array.isArray(input.allowedEventIds)
        ? input.allowedEventIds.filter(Boolean)
        : input.eventId
          ? [input.eventId]
          : [],
      eligibleCategoryIds: Array.isArray(input.eligibleCategoryIds)
        ? input.eligibleCategoryIds.filter(Boolean)
        : [],
      allowStacking: Boolean(input.allowStacking),
      startsAt: input.startsAt || null,
      endsAt: input.endsAt || null,
      isActive: input.isActive !== false,
      createdBy: normalizeEmail(actorEmail) || 'admin',
      createdAt: now,
      updatedAt: now,
    };
    this.store.budgets.unshift(created);
    ecosystemService.recordAudit(actorEmail, 'create_loyalty_budget', 'loyalty_budget', created.id, {
      totalBudgetFcfa,
      eventId: created.eventId,
    });
    this.saveStore();
    return created;
  }

  private resolveBudgetForCampaign(budgetId?: string | null, allowedEventIds?: string[]): LoyaltyEventBudget {
    if (budgetId) {
      const found = this.store.budgets.find((b) => b.id === budgetId);
      if (found) return found;
    }
    if (Array.isArray(allowedEventIds) && allowedEventIds.length === 1) {
      const byEvent = this.store.budgets.find(
        (b) => b.isActive && b.eventId === allowedEventIds[0]
      );
      if (byEvent) return byEvent;
    }
    const fallback = this.store.budgets.find((b) => b.isActive && !b.eventId) || this.store.budgets[0];
    if (!fallback) {
      const created = createDefaultBudget();
      this.store.budgets.push(created);
      return created;
    }
    return fallback;
  }

  private reserveBudgetAtomic(budgetId: string, amountFcfa: number, couponsToIssue = 0): void {
    const budget = this.store.budgets.find((b) => b.id === budgetId);
    if (!budget) throw new Error('Budget promotionnel introuvable.');
    if (!budget.isActive) throw new Error('Ce budget promotionnel est désactivé.');
    const safeAmount = Math.max(0, Math.round(amountFcfa));
    const remaining = this.getBudgetRemaining(budget);
    if (safeAmount > remaining) {
      throw new Error(
        `Budget insuffisant (${remaining.toLocaleString('fr-FR')} FCFA disponibles pour ${safeAmount.toLocaleString('fr-FR')} FCFA requis).`
      );
    }
    if (couponsToIssue > 0 && budget.issuedCouponsCount + couponsToIssue > budget.maxCouponsTotal) {
      throw new Error(
        `Plafond de coupons dépassé (${budget.issuedCouponsCount}/${budget.maxCouponsTotal} déjà émis).`
      );
    }
    budget.reservedBudgetFcfa += safeAmount;
    budget.issuedCouponsCount += couponsToIssue;
    budget.updatedAt = new Date().toISOString();
  }

  private consumeBudgetFromReserved(budgetId: string | null | undefined, reservedAmount: number, actualConsumed: number): void {
    if (!budgetId) return;
    const budget = this.store.budgets.find((b) => b.id === budgetId);
    if (!budget) return;
    const rel = Math.min(budget.reservedBudgetFcfa, Math.max(0, Math.round(reservedAmount)));
    budget.reservedBudgetFcfa -= rel;
    const cons = Math.max(0, Math.round(actualConsumed));
    // Garde-fou strict : jamais dépasser totalBudgetFcfa
    const maxAllowedConsumed = Math.max(0, budget.totalBudgetFcfa - budget.reservedBudgetFcfa - budget.consumedBudgetFcfa);
    budget.consumedBudgetFcfa += Math.min(cons, maxAllowedConsumed);
    budget.updatedAt = new Date().toISOString();
  }

  private releaseBudgetReservation(budgetId: string | null | undefined, amountFcfa: number): void {
    if (!budgetId) return;
    const budget = this.store.budgets.find((b) => b.id === budgetId);
    if (!budget) return;
    const rel = Math.min(budget.reservedBudgetFcfa, Math.max(0, Math.round(amountFcfa)));
    budget.reservedBudgetFcfa -= rel;
    budget.updatedAt = new Date().toISOString();
  }

  // ============================================================================
  // 3. MOTEUR DE RÈGLES DÉTERMINISTES (SECTION 6)
  // ============================================================================
  public listAutomationRules(): LoyaltyAutomationRule[] {
    return this.store.automationRules;
  }

  public saveAutomationRule(
    actorEmail: string,
    input: Partial<LoyaltyAutomationRule> & { id?: string; code?: string; name: string; benefitCategory: BenefitCategory }
  ): LoyaltyAutomationRule {
    const now = new Date().toISOString();
    const cat = input.benefitCategory;
    if (!['A', 'B', 'C'].includes(cat)) {
      throw new Error('Catégorie d’avantage invalide (A, B ou C requis).');
    }
    // GARDE-FOU INVIOLABLE : Catégorie B et C NE PEUVENT JAMAIS être auto-exécutées
    if ((cat === 'B' || cat === 'C') && input.autoExecute === true) {
      throw new Error(
        `Sécurité commerciale : les avantages de catégorie ${cat} ne peuvent jamais être attribués automatiquement sans validation administrateur.`
      );
    }
    const safeAuto = cat === 'A' ? Boolean(input.autoExecute) : false;

    const existing = input.id
      ? this.store.automationRules.find((r) => r.id === input.id)
      : input.code
        ? this.store.automationRules.find((r) => r.code === input.code)
        : undefined;

    if (existing) {
      existing.name = String(input.name || existing.name).trim().slice(0, 140);
      existing.description = String(input.description ?? existing.description).trim().slice(0, 400);
      existing.benefitCategory = cat;
      existing.entitlementType = input.entitlementType || existing.entitlementType;
      existing.triggerType = input.triggerType || existing.triggerType;
      existing.conditions = { ...existing.conditions, ...(input.conditions || {}) };
      existing.rewardPayload = { ...existing.rewardPayload, ...(input.rewardPayload || {}) };
      existing.autoExecute = safeAuto;
      existing.cooldownDays = Math.max(1, Math.round(Number(input.cooldownDays ?? existing.cooldownDays)));
      existing.maxPerMember = Math.max(1, Math.round(Number(input.maxPerMember ?? existing.maxPerMember)));
      existing.allowedEventIds = Array.isArray(input.allowedEventIds)
        ? input.allowedEventIds.filter(Boolean)
        : existing.allowedEventIds;
      existing.isActive = typeof input.isActive === 'boolean' ? input.isActive : existing.isActive;
      existing.updatedBy = normalizeEmail(actorEmail) || 'admin';
      existing.updatedAt = now;
      ecosystemService.recordAudit(actorEmail, 'update_automation_rule', 'loyalty_automation_rule', existing.id, {
        benefitCategory: cat,
        autoExecute: safeAuto,
        isActive: existing.isActive,
      });
      this.saveStore();
      return existing;
    }

    const code =
      String(input.code || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_]+/g, '_') || `rule_${crypto.randomBytes(4).toString('hex')}`;

    const created: LoyaltyAutomationRule = {
      id: `arule_${crypto.randomBytes(6).toString('hex')}`,
      code,
      name: String(input.name).trim().slice(0, 140),
      description: String(input.description || '').trim().slice(0, 400),
      triggerType: input.triggerType || 'order_confirmed',
      benefitCategory: cat,
      entitlementType: input.entitlementType || (cat === 'B' ? 'coupon' : cat === 'C' ? 'vip_upgrade' : 'early_access'),
      conditions: input.conditions || {},
      rewardPayload: input.rewardPayload || { title: String(input.name).trim() },
      autoExecute: safeAuto,
      cooldownDays: Math.max(1, Math.round(Number(input.cooldownDays ?? 30))),
      maxPerMember: Math.max(1, Math.round(Number(input.maxPerMember ?? 1))),
      allowedEventIds: Array.isArray(input.allowedEventIds) ? input.allowedEventIds.filter(Boolean) : [],
      isActive: input.isActive !== false,
      updatedBy: normalizeEmail(actorEmail) || 'admin',
      createdAt: now,
      updatedAt: now,
    };
    this.store.automationRules.unshift(created);
    ecosystemService.recordAudit(actorEmail, 'create_automation_rule', 'loyalty_automation_rule', created.id, {
      benefitCategory: cat,
      autoExecute: safeAuto,
    });
    this.saveStore();
    return created;
  }

  // Agrège les statistiques comportementales réelles de chaque membre (Commandes + Points + Présences)
  private buildMemberBehavioralProfiles() {
    const accounts = ecosystemService.listAllLoyaltyAccountsForAutomation();
    const allOrders = db.getAllOrders().filter((o) => o.paymentStatus === 'completed');

    const map = new Map<
      string,
      {
        email: string;
        name: string;
        birthDate: string | null;
        balance: number;
        earned: number;
        attendanceCount: number;
        confirmedOrdersCount: number;
        totalSpentFcfa: number;
        distinctEventIds: string[];
        lastOrderAt: string | null;
        lastActivityAt: string | null;
        daysSinceLastActivity: number;
        notificationPreferences: Record<string, boolean>;
      }
    >();

    for (const acc of accounts) {
      map.set(acc.email, {
        email: acc.email,
        name: acc.name,
        birthDate: acc.birthDate || null,
        balance: acc.balance,
        earned: acc.earned,
        attendanceCount: acc.attendanceCount,
        confirmedOrdersCount: 0,
        totalSpentFcfa: 0,
        distinctEventIds: [],
        lastOrderAt: null,
        lastActivityAt: acc.lastActivityAt,
        daysSinceLastActivity: 0,
        notificationPreferences: acc.notificationPreferences as unknown as Record<string, boolean>,
      });
    }

    for (const order of allOrders) {
      const email = normalizeEmail(order.customerEmail);
      if (!email) continue;
      let entry = map.get(email);
      if (!entry) {
        entry = {
          email,
          name: order.customerName || email.split('@')[0],
          birthDate: null,
          balance: 0,
          earned: 0,
          attendanceCount: 0,
          confirmedOrdersCount: 0,
          totalSpentFcfa: 0,
          distinctEventIds: [],
          lastOrderAt: null,
          lastActivityAt: order.paidAt || order.createdAt,
          daysSinceLastActivity: 0,
          notificationPreferences: { clubAndBenefits: true, promotionsAndOffers: true },
        };
        map.set(email, entry);
      }
      entry.confirmedOrdersCount += 1;
      entry.totalSpentFcfa += Number(order.totalAmount || 0);
      if (order.eventId && !entry.distinctEventIds.includes(order.eventId)) {
        entry.distinctEventIds.push(order.eventId);
      }
      const orderTs = order.paidAt || order.createdAt;
      if (!entry.lastOrderAt || orderTs > entry.lastOrderAt) {
        entry.lastOrderAt = orderTs;
      }
      if (!entry.lastActivityAt || orderTs > entry.lastActivityAt) {
        entry.lastActivityAt = orderTs;
      }
    }

    const nowMs = Date.now();
    for (const entry of map.values()) {
      if (entry.lastActivityAt) {
        const ts = Date.parse(entry.lastActivityAt);
        entry.daysSinceLastActivity = Number.isFinite(ts)
          ? Math.max(0, Math.floor((nowMs - ts) / (1000 * 60 * 60 * 24)))
          : 0;
      }
    }

    return Array.from(map.values());
  }

  // ============================================================================
  // 4. REWARDS INTELLIGENCE — ANALYSE & RECOMMANDATIONS EXPLICABLES (READ/PROPOSE ONLY)
  // ============================================================================
  public computeSegmentsAndIntelligence(): {
    segments: LoyaltySegment[];
    recommendations: RewardsIntelligenceRecommendation[];
  } {
    const profiles = this.buildMemberBehavioralProfiles();
    const now = new Date();
    const nowIso = now.toISOString();
    const currentMonth = now.getMonth() + 1;
    const events = db.getAllEvents();

    const mostLoyal = profiles
      .filter((p) => p.confirmedOrdersCount >= 2 || p.earned >= 150)
      .sort((a, b) => b.totalSpentFcfa - a.totalSpentFcfa || b.earned - a.earned);

    const multiEvent = profiles.filter(
      (p) => p.distinctEventIds.length >= 2 || p.attendanceCount >= 2
    );

    const repeatBuyers = profiles.filter((p) => p.confirmedOrdersCount >= 2);

    const inactiveMembers = profiles.filter(
      (p) => p.confirmedOrdersCount >= 1 && p.daysSinceLastActivity >= 45
    );

    const pointsThreshold = profiles.filter((p) => p.balance >= 100);

    const registeredBirthday = profiles.filter((p) => {
      if (!p.birthDate) return false;
      const parts = String(p.birthDate).split('-');
      const month = Number(parts[1]);
      return Number.isFinite(month) && month === currentMonth;
    });

    const segments: LoyaltySegment[] = [
      {
        id: 'seg_most_loyal',
        code: 'most_loyal',
        name: 'Membres les plus fidèles',
        segmentType: 'most_loyal',
        criteriaLabel: '≥ 2 commandes confirmées ou ≥ 150 GP cumulés',
        criteria: { minConfirmedOrders: 2, orMinEarnedPoints: 150 },
        memberCount: mostLoyal.length,
        memberEmails: mostLoyal.map((m) => m.email),
        proposedAdvantage: 'Accès Backstage / Accès anticipé (Cat. A) ou Surclassement VIP (Cat. C)',
        estimatedCostFcfa: 0,
        computedAt: nowIso,
      },
      {
        id: 'seg_multi_event',
        code: 'multi_event',
        name: 'Participants multi-événements',
        segmentType: 'multi_event',
        criteriaLabel: 'Présents ou acheteurs sur ≥ 2 événements distincts',
        criteria: { minDistinctEvents: 2 },
        memberCount: multiEvent.length,
        memberEmails: multiEvent.map((m) => m.email),
        proposedAdvantage: 'Accès Backstage 30 jours (Catégorie A — coût direct 0 FCFA)',
        estimatedCostFcfa: 0,
        computedAt: nowIso,
      },
      {
        id: 'seg_repeat_buyers',
        code: 'repeat_buyers',
        name: 'Acheteurs récurrents',
        segmentType: 'repeat_buyers',
        criteriaLabel: '≥ 2 commandes payées confirmées',
        criteria: { minConfirmedOrders: 2 },
        memberCount: repeatBuyers.length,
        memberEmails: repeatBuyers.map((m) => m.email),
        proposedAdvantage: 'Accès anticipé 24h (Cat. A) ou Coupon -5 % plafonné (Cat. B)',
        estimatedCostFcfa: repeatBuyers.length * 2500,
        computedAt: nowIso,
      },
      {
        id: 'seg_inactive_45d',
        code: 'inactive_members',
        name: 'Membres inactifs (> 45 jours)',
        segmentType: 'inactive_members',
        criteriaLabel: '≥ 1 commande passée et aucune activité depuis ≥ 45 jours',
        criteria: { minConfirmedOrders: 1, inactiveDaysMin: 45 },
        memberCount: inactiveMembers.length,
        memberEmails: inactiveMembers.map((m) => m.email),
        proposedAdvantage: 'Campagne de réactivation -10 % plafonnée à 5 000 FCFA (validation admin)',
        estimatedCostFcfa: inactiveMembers.length * 5000,
        computedAt: nowIso,
      },
      {
        id: 'seg_points_100',
        code: 'points_threshold',
        name: 'Seuil Gift Points (≥ 100 GP)',
        segmentType: 'points_threshold',
        criteriaLabel: 'Solde disponible actuel ≥ 100 Gift Points',
        criteria: { minBalance: 100 },
        memberCount: pointsThreshold.length,
        memberEmails: pointsThreshold.map((m) => m.email),
        proposedAdvantage: 'Mise en avant du catalogue Rewards (Catégorie A)',
        estimatedCostFcfa: 0,
        computedAt: nowIso,
      },
      {
        id: 'seg_birthday',
        code: 'registered_birthday',
        name: 'Anniversaires du mois',
        segmentType: 'registered_birthday',
        criteriaLabel: `Date d’anniversaire enregistrée ce mois-ci (mois ${currentMonth})`,
        criteria: { birthdayMonth: currentMonth },
        memberCount: registeredBirthday.length,
        memberEmails: registeredBirthday.map((m) => m.email),
        proposedAdvantage: 'Attention personnalisée ou coupon anniversaire (validation admin)',
        estimatedCostFcfa: registeredBirthday.length * 5000,
        computedAt: nowIso,
      },
    ];

    // Segment dynamique par événement publié
    for (const ev of events.slice(0, 3)) {
      const evMembers = profiles.filter((p) => p.distinctEventIds.includes(ev.id));
      segments.push({
        id: `seg_ev_${ev.id}`,
        code: `event_${ev.id}`,
        name: `Public — ${ev.title}`,
        segmentType: 'event_attendees',
        criteriaLabel: `Acheteurs confirmés pour ${ev.title}`,
        criteria: { eventId: ev.id },
        memberCount: evMembers.length,
        memberEmails: evMembers.map((m) => m.email),
        proposedAdvantage: 'Accès anticipé prochaine édition (Cat. A)',
        estimatedCostFcfa: 0,
        computedAt: nowIso,
      });
    }

    // Recommandations explicables (strictement en lecture/proposition : ne modifie aucun solde ni coupon)
    const recommendations: RewardsIntelligenceRecommendation[] = [];

    if (multiEvent.length > 0) {
      recommendations.push({
        id: `rec_backstage_${multiEvent.length}`,
        segmentCode: 'multi_event',
        segmentName: 'Participants multi-événements',
        title: 'Récompenser la fidélité multi-événements sans réduire les prix',
        explanation: `${multiEvent.length} membre(s) ont participé à au moins 2 événements LUMARÉEL. Un accès Backstage 30 jours (Catégorie A) renforce l’attachement à la marque avec un coût direct nul sur la billetterie.`,
        rationaleMetrics: {
          membresEligibles: multiEvent.length,
          coutDirectFcfa: 0,
          categorieRecommandee: 'A',
        },
        recommendedCategory: 'A',
        entitlementType: 'backstage_access',
        suggestedOffer: {
          title: 'Accès Backstage Privilège 30 jours',
          durationDays: 30,
        },
        targetEmails: multiEvent.map((m) => m.email),
        targetCount: multiEvent.length,
        estimatedCostFcfa: 0,
        requiresApproval: false,
        generatedAt: nowIso,
      });
    }

    if (inactiveMembers.length > 0) {
      const est = inactiveMembers.length * 5000;
      recommendations.push({
        id: `rec_reactivation_${inactiveMembers.length}`,
        segmentCode: 'inactive_members',
        segmentName: 'Membres inactifs (> 45 jours)',
        title: 'Relancer les anciens acheteurs inactifs avec un coupon plafonné',
        explanation: `${inactiveMembers.length} acheteur(s) n’ont effectué aucune action depuis plus de 45 jours. Une offre -10 % plafonnée à 5 000 FCFA (non cumulable Ventes Flash) peut relancer la conversion tout en maîtrisant la marge.`,
        rationaleMetrics: {
          membresInactifs: inactiveMembers.length,
          plafondParCouponFcfa: 5000,
          coutMaxEstimeFcfa: est,
        },
        recommendedCategory: 'B',
        entitlementType: 'coupon',
        suggestedOffer: {
          title: 'Coupon Réactivation -10 % (plafonné 5 000 FCFA)',
          discountType: 'percentage',
          discountValue: 10,
          maxDiscountFcfa: 5000,
          durationDays: 21,
        },
        targetEmails: inactiveMembers.map((m) => m.email),
        targetCount: inactiveMembers.length,
        estimatedCostFcfa: est,
        requiresApproval: true,
        generatedAt: nowIso,
      });
    }

    if (mostLoyal.length > 0) {
      const top3 = mostLoyal.slice(0, 3);
      recommendations.push({
        id: `rec_vip_top_${top3.length}`,
        segmentCode: 'most_loyal',
        segmentName: 'Top Membres Fidèles',
        title: 'Proposer un privilège exceptionnel (Catégorie C) aux meilleurs clients',
        explanation: `Les ${top3.length} membre(s) les plus fidèles cumulent un chiffre d’affaires élevé. Un surclassement VIP nominatif (soumis à validation humaine) maximise la rétention sans dégrader le prix facial des billets.`,
        rationaleMetrics: {
          topMembres: top3.length,
          chiffreAffairesCumuleFcfa: top3.reduce((s, m) => s + m.totalSpentFcfa, 0),
        },
        recommendedCategory: 'C',
        entitlementType: 'vip_upgrade',
        suggestedOffer: {
          title: 'Surclassement VIP Nominatif',
          durationDays: 90,
        },
        targetEmails: top3.map((m) => m.email),
        targetCount: top3.length,
        estimatedCostFcfa: 0,
        requiresApproval: true,
        generatedAt: nowIso,
      });
    }

    this.store.segments = segments;
    this.store.recommendations = recommendations;
    this.saveStore();
    return { segments, recommendations };
  }

  // Exécution du moteur déterministe (Cat. A auto si autorisé + stock OK, Cat. B/C toujours en file d'approbation)
  public runAutomationEngine(params: {
    triggeredBy: string;
    runType?: 'manual_scan' | 'scheduled_scan' | 'event_trigger';
  }): { run: AutomationRunLog; segments: LoyaltySegment[]; recommendations: RewardsIntelligenceRecommendation[] } {
    const actor = normalizeEmail(params.triggeredBy) || 'system';
    const profiles = this.buildMemberBehavioralProfiles();
    const { segments, recommendations } = this.computeSegmentsAndIntelligence();

    let rulesEvaluated = 0;
    let categoryAGranted = 0;
    let approvalsQueued = 0;
    const notes: string[] = [];

    for (const rule of this.store.automationRules) {
      if (!rule.isActive) continue;
      rulesEvaluated += 1;

      const eligibleMembers = profiles.filter((p) => {
        if (rule.conditions.minAttendedEvents && p.attendanceCount < rule.conditions.minAttendedEvents) {
          return false;
        }
        if (rule.conditions.minConfirmedOrders && p.confirmedOrdersCount < rule.conditions.minConfirmedOrders) {
          return false;
        }
        if (rule.conditions.minPointsBalance && p.balance < rule.conditions.minPointsBalance) {
          return false;
        }
        if (rule.conditions.inactiveDaysMin && p.daysSinceLastActivity < rule.conditions.inactiveDaysMin) {
          return false;
        }
        return true;
      });

      if (eligibleMembers.length === 0) continue;

      if (rule.benefitCategory === 'A' && rule.autoExecute) {
        // Catégorie A : attribution automatique autorisée avec contrôle de stock, cooldown & plafond par membre
        for (const member of eligibleMembers) {
          const stockLimit = rule.rewardPayload.stockLimit;
          const grantedCount = Number(rule.rewardPayload.grantedCount || 0);
          if (stockLimit !== null && stockLimit !== undefined && grantedCount >= stockLimit) {
            notes.push(`Stock épuisé pour la règle Catégorie A "${rule.name}".`);
            break;
          }

          const existingForMember = this.store.entitlements.filter(
            (e) => e.memberEmail === member.email && e.sourceRef === rule.code && e.status !== 'cancelled'
          );
          if (existingForMember.length >= rule.maxPerMember) continue;

          const lastGrant = existingForMember[0];
          if (lastGrant) {
            const ageDays = (Date.now() - Date.parse(lastGrant.grantedAt)) / (1000 * 60 * 60 * 24);
            if (ageDays < rule.cooldownDays) continue;
          }

          const expiresAt = rule.rewardPayload.durationDays
            ? new Date(Date.now() + rule.rewardPayload.durationDays * 86400000).toISOString()
            : null;

          this.issueEntitlementInternal({
            memberEmail: member.email,
            entitlementType: rule.entitlementType,
            benefitCategory: 'A',
            title: rule.rewardPayload.title || rule.name,
            description: rule.rewardPayload.description || rule.description,
            source: 'automation_rule',
            sourceRef: rule.code,
            grantedBy: `rules_engine:${actor}`,
            expiresAt,
            notifyMember: true,
            dedupeKey: `catA:${rule.code}:${member.email}:${existingForMember.length + 1}`,
          });

          rule.rewardPayload.grantedCount = grantedCount + 1;
          categoryAGranted += 1;
        }
      } else {
        // Catégorie B ou C : JAMAIS auto-distribué -> file de validation humaine obligatoire
        const pendingAlready = this.store.approvalRequests.some(
          (a) =>
            (a.status === 'pending' || a.status === 'needs_verification') &&
            a.payload?.ruleCode === rule.code
        );
        if (pendingAlready) continue;

        const emails = eligibleMembers.map((m) => m.email);
        const maxPerCoupon = Number(rule.rewardPayload.maxDiscountFcfa || 5000);
        const estCost = rule.benefitCategory === 'B' ? emails.length * maxPerCoupon : 0;

        this.createApprovalRequestInternal({
          requestType: rule.benefitCategory === 'B' ? 'coupon_campaign' : rule.entitlementType === 'free_ticket' ? 'free_ticket' : 'vip_upgrade',
          benefitCategory: rule.benefitCategory,
          title: `[Proposition Auto] ${rule.name}`,
          summary: `${emails.length} membre(s) éligible(s) détecté(s) par la règle "${rule.name}". Validation administrateur obligatoire.`,
          eligibilityCriteria: rule.description,
          beneficiaryEmails: emails,
          discountLabel:
            rule.benefitCategory === 'B'
              ? rule.rewardPayload.discountType === 'fixed'
                ? `-${rule.rewardPayload.discountValue || 0} FCFA`
                : `-${rule.rewardPayload.discountValue || 10} % (max ${maxPerCoupon.toLocaleString('fr-FR')} FCFA)`
              : rule.rewardPayload.title,
          estimatedMaxCostFcfa: estCost,
          expiresAt: rule.rewardPayload.durationDays
            ? new Date(Date.now() + rule.rewardPayload.durationDays * 86400000).toISOString()
            : null,
          payload: {
            ruleCode: rule.code,
            entitlementType: rule.entitlementType,
            rewardPayload: rule.rewardPayload,
            allowedEventIds: rule.allowedEventIds,
          },
          createdBy: `rules_engine:${actor}`,
        });
        approvalsQueued += 1;
        notes.push(
          `Proposition Catégorie ${rule.benefitCategory} mise en attente d’approbation (${emails.length} membre(s)).`
        );
      }
    }

    const run: AutomationRunLog = {
      id: `arun_${crypto.randomBytes(6).toString('hex')}`,
      runType: params.runType || 'manual_scan',
      triggeredBy: actor,
      rulesEvaluated,
      categoryAGranted,
      approvalsQueued,
      recommendationsGenerated: recommendations.length,
      notes,
      createdAt: new Date().toISOString(),
    };
    this.store.automationRuns.unshift(run);
    this.store.automationRuns = this.store.automationRuns.slice(0, 100);
    this.saveStore();
    return { run, segments, recommendations };
  }

  // ============================================================================
  // 5. CAMPAGNES, PROPOSITIONS & WORKFLOW DE VALIDATION HUMAINE (SECTIONS 5, 8)
  // ============================================================================
  public createCampaignAndSubmitForApproval(params: {
    actorEmail: string;
    title: string;
    description?: string;
    benefitCategory: BenefitCategory;
    campaignType?: LoyaltyCampaignRecord['campaignType'];
    segmentCode?: string | null;
    targetEmails: string[];
    budgetId?: string | null;
    discountType?: 'percentage' | 'fixed' | 'free_ticket' | 'perk';
    discountValue?: number;
    maxDiscountFcfa?: number;
    allowedEventIds?: string[];
    eligibleCategoryIds?: string[];
    allowStacking?: boolean;
    messageTitle?: string;
    messageBody?: string;
    expiresAt?: string | null;
    reason?: string;
    eventIdForFreeTicket?: string | null;
    categoryIdForFreeTicket?: string | null;
    entitlementType?: EntitlementType;
  }): { campaign: LoyaltyCampaignRecord; approvalRequest: LoyaltyApprovalRequest } {
    const actor = normalizeEmail(params.actorEmail) || 'admin';
    const cleanEmails = Array.from(
      new Set((params.targetEmails || []).map(normalizeEmail).filter((e) => e.includes('@')))
    );
    if (cleanEmails.length === 0) {
      throw new Error('Au moins un membre bénéficiaire valide est requis pour créer une campagne.');
    }

    const cat = params.benefitCategory;
    const allowedEventIds = Array.isArray(params.allowedEventIds)
      ? params.allowedEventIds.filter(Boolean)
      : [];
    const eligibleCategoryIds = Array.isArray(params.eligibleCategoryIds)
      ? params.eligibleCategoryIds.filter(Boolean)
      : [];

    const budget = this.resolveBudgetForCampaign(params.budgetId, allowedEventIds);
    const discountType = params.discountType || (cat === 'B' ? 'percentage' : cat === 'C' ? 'free_ticket' : 'perk');
    const discountValue = Math.max(0, Number(params.discountValue || 0));
    const maxDiscountFcfa =
      discountType === 'fixed'
        ? Math.min(budget.maxCouponAmountFcfa || discountValue, discountValue)
        : Math.min(budget.maxCouponAmountFcfa || 10000, Math.max(500, Number(params.maxDiscountFcfa || 5000)));

    if (cat === 'B') {
      if (discountType === 'percentage' && discountValue > budget.maxDiscountPercent) {
        throw new Error(
          `Réduction refusée : ${discountValue}% dépasse le plafond autorisé du budget (${budget.maxDiscountPercent}%).`
        );
      }
      if (discountType === 'fixed' && discountValue > budget.maxCouponAmountFcfa) {
        throw new Error(
          `Montant refusé : ${discountValue.toLocaleString('fr-FR')} FCFA dépasse le plafond par coupon (${budget.maxCouponAmountFcfa.toLocaleString('fr-FR')} FCFA).`
        );
      }
    }

    const estimatedCostFcfa =
      cat === 'B' ? cleanEmails.length * maxDiscountFcfa : 0;

    if (cat === 'B') {
      const remaining = this.getBudgetRemaining(budget);
      if (estimatedCostFcfa > remaining) {
        throw new Error(
          `Coût estimé (${estimatedCostFcfa.toLocaleString('fr-FR')} FCFA) supérieur au budget restant (${remaining.toLocaleString('fr-FR')} FCFA).`
        );
      }
    }

    const now = new Date().toISOString();
    const campaign: LoyaltyCampaignRecord = {
      id: `cmp_${crypto.randomBytes(6).toString('hex')}`,
      title: String(params.title || '').trim().slice(0, 140),
      description: String(params.description || '').trim().slice(0, 500),
      benefitCategory: cat,
      campaignType:
        params.campaignType ||
        (cat === 'B' ? 'coupon_campaign' : cat === 'C' ? 'free_ticket' : 'message_campaign'),
      segmentCode: params.segmentCode || null,
      targetEmails: cleanEmails,
      targetCount: cleanEmails.length,
      budgetId: cat === 'B' ? budget.id : null,
      discountType,
      discountValue,
      maxDiscountFcfa,
      maxCoupons: cat === 'B' ? cleanEmails.length : 0,
      estimatedCostFcfa,
      allowedEventIds,
      eligibleCategoryIds,
      allowStacking: Boolean(params.allowStacking && budget.allowStacking),
      messageTitle: String(params.messageTitle || params.title || '').trim().slice(0, 140),
      messageBody: String(params.messageBody || params.description || '').trim().slice(0, 1000),
      expiresAt: params.expiresAt || new Date(Date.now() + 30 * 86400000).toISOString(),
      status: 'pending_approval',
      reason: String(params.reason || 'Campagne fidélité préparée pour validation').trim().slice(0, 300),
      createdBy: actor,
      executionStats: {
        couponsIssued: 0,
        entitlementsIssued: 0,
        notificationsSent: 0,
        notificationsSkippedByPrefs: 0,
        notificationsDeduplicated: 0,
      },
      createdAt: now,
      updatedAt: now,
    };

    this.store.campaigns.unshift(campaign);

    const requestType: LoyaltyApprovalRequest['requestType'] =
      campaign.campaignType === 'free_ticket'
        ? 'free_ticket'
        : campaign.campaignType === 'vip_upgrade'
          ? 'vip_upgrade'
          : campaign.campaignType === 'exceptional_gift'
            ? 'exceptional_gift'
            : campaign.campaignType === 'message_campaign'
              ? 'message_campaign'
              : campaign.campaignType === 'category_a_drop' || cat === 'A'
                ? 'category_a_benefit'
                : 'coupon_campaign';

    const approvalRequest = this.createApprovalRequestInternal({
      requestType,
      benefitCategory: cat,
      campaignId: campaign.id,
      targetMemberEmail: cleanEmails.length === 1 ? cleanEmails[0] : null,
      title: campaign.title,
      summary: campaign.description || campaign.reason,
      eligibilityCriteria: params.segmentCode
        ? `Segment : ${params.segmentCode} (${cleanEmails.length} membre(s))`
        : `Sélection nominative (${cleanEmails.length} membre(s))`,
      beneficiaryEmails: cleanEmails,
      discountLabel:
        cat === 'B'
          ? discountType === 'fixed'
            ? `-${discountValue.toLocaleString('fr-FR')} FCFA`
            : `-${discountValue} % (max ${maxDiscountFcfa.toLocaleString('fr-FR')} FCFA)`
          : campaign.campaignType,
      estimatedMaxCostFcfa: estimatedCostFcfa,
      budgetId: campaign.budgetId,
      expiresAt: campaign.expiresAt,
      payload: {
        campaignId: campaign.id,
        eventIdForFreeTicket: params.eventIdForFreeTicket || allowedEventIds[0] || null,
        categoryIdForFreeTicket: params.categoryIdForFreeTicket || eligibleCategoryIds[0] || null,
        entitlementType:
          params.entitlementType ||
          (requestType === 'free_ticket'
            ? 'free_ticket'
            : requestType === 'vip_upgrade'
              ? 'vip_upgrade'
              : requestType === 'exceptional_gift'
                ? 'physical_gift'
                : 'coupon'),
      },
      createdBy: actor,
    });

    ecosystemService.recordAudit(actor, 'submit_loyalty_campaign_approval', 'loyalty_campaign', campaign.id, {
      benefitCategory: cat,
      targetCount: cleanEmails.length,
      estimatedCostFcfa,
    });
    this.saveStore();
    return { campaign, approvalRequest };
  }

  private createApprovalRequestInternal(params: {
    requestType: LoyaltyApprovalRequest['requestType'];
    benefitCategory: BenefitCategory;
    campaignId?: string | null;
    targetMemberEmail?: string | null;
    title: string;
    summary: string;
    eligibilityCriteria: string;
    beneficiaryEmails: string[];
    discountLabel?: string;
    estimatedMaxCostFcfa: number;
    budgetId?: string | null;
    expiresAt?: string | null;
    payload: Record<string, any>;
    createdBy: string;
  }): LoyaltyApprovalRequest {
    const now = new Date().toISOString();
    const req: LoyaltyApprovalRequest = {
      id: `apr_${crypto.randomBytes(6).toString('hex')}`,
      requestType: params.requestType,
      benefitCategory: params.benefitCategory,
      campaignId: params.campaignId || null,
      targetMemberEmail: params.targetMemberEmail || null,
      title: params.title,
      summary: params.summary,
      eligibilityCriteria: params.eligibilityCriteria,
      beneficiaryCount: params.beneficiaryEmails.length,
      beneficiaryEmails: params.beneficiaryEmails,
      discountLabel: params.discountLabel,
      estimatedMaxCostFcfa: Math.max(0, Math.round(params.estimatedMaxCostFcfa)),
      budgetId: params.budgetId || null,
      expiresAt: params.expiresAt || null,
      payload: params.payload || {},
      status: 'pending',
      createdBy: params.createdBy,
      createdAt: now,
      updatedAt: now,
    };
    this.store.approvalRequests.unshift(req);
    return req;
  }

  public decideApprovalRequest(params: {
    approvalId: string;
    decision: 'approve' | 'reject' | 'modify' | 'request_verification';
    actorEmail: string;
    actorRole: string;
    note?: string;
    modifications?: {
      discountValue?: number;
      maxDiscountFcfa?: number;
      expiresAt?: string | null;
      messageTitle?: string;
      messageBody?: string;
      eventIdForFreeTicket?: string;
      categoryIdForFreeTicket?: string;
    };
  }): {
    approval: LoyaltyApprovalRequest;
    issuedCoupons: LoyaltyCouponRecord[];
    issuedEntitlements: MemberEntitlementRecord[];
    issuedOrders: Order[];
    issuedTickets: Ticket[];
  } {
    // GARDE-FOU SÉCURITÉ : seul super_admin peut décider (jamais gate_agent)
    if (params.actorRole !== 'super_admin') {
      throw new Error(
        'Accès refusé : seuls les administrateurs complets peuvent valider ou rejeter une décision commerciale.'
      );
    }

    const req = this.store.approvalRequests.find((a) => a.id === params.approvalId);
    if (!req) {
      throw new Error('Demande d’approbation introuvable.');
    }
    if (!['pending', 'needs_verification'].includes(req.status)) {
      throw new Error(`Cette demande a déjà été traitée (statut : ${req.status}).`);
    }

    const actor = normalizeEmail(params.actorEmail) || 'admin';
    const now = new Date().toISOString();
    const campaign = req.campaignId
      ? this.store.campaigns.find((c) => c.id === req.campaignId)
      : undefined;

    if (params.decision === 'request_verification') {
      req.status = 'needs_verification';
      req.decisionNote = String(params.note || 'Vérification complémentaire demandée.').trim();
      req.decidedBy = actor;
      req.updatedAt = now;
      if (campaign) {
        campaign.status = 'needs_verification';
        campaign.updatedAt = now;
      }
      ecosystemService.recordAudit(actor, 'loyalty_approval_needs_verification', 'loyalty_approval', req.id, {
        note: req.decisionNote,
      });
      this.saveStore();
      return { approval: req, issuedCoupons: [], issuedEntitlements: [], issuedOrders: [], issuedTickets: [] };
    }

    if (params.decision === 'reject') {
      req.status = 'rejected';
      req.decisionNote = String(params.note || 'Refusé par l’administration.').trim();
      req.decidedBy = actor;
      req.decidedAt = now;
      req.updatedAt = now;
      if (campaign) {
        campaign.status = 'rejected';
        campaign.rejectedReason = req.decisionNote;
        campaign.updatedAt = now;
      }
      ecosystemService.recordAudit(actor, 'loyalty_approval_rejected', 'loyalty_approval', req.id, {
        note: req.decisionNote,
      });
      this.saveStore();
      return { approval: req, issuedCoupons: [], issuedEntitlements: [], issuedOrders: [], issuedTickets: [] };
    }

    // Modifications optionnelles avant validation
    if (params.decision === 'modify' && params.modifications) {
      if (campaign) {
        if (typeof params.modifications.discountValue === 'number' && params.modifications.discountValue > 0) {
          campaign.discountValue = params.modifications.discountValue;
        }
        if (typeof params.modifications.maxDiscountFcfa === 'number' && params.modifications.maxDiscountFcfa > 0) {
          campaign.maxDiscountFcfa = params.modifications.maxDiscountFcfa;
          campaign.estimatedCostFcfa = campaign.targetCount * campaign.maxDiscountFcfa;
          req.estimatedMaxCostFcfa = campaign.estimatedCostFcfa;
        }
        if (params.modifications.expiresAt !== undefined) {
          campaign.expiresAt = params.modifications.expiresAt;
          req.expiresAt = params.modifications.expiresAt;
        }
        if (params.modifications.messageTitle) campaign.messageTitle = params.modifications.messageTitle;
        if (params.modifications.messageBody) campaign.messageBody = params.modifications.messageBody;
      }
      if (params.modifications.eventIdForFreeTicket) {
        req.payload.eventIdForFreeTicket = params.modifications.eventIdForFreeTicket;
      }
      if (params.modifications.categoryIdForFreeTicket) {
        req.payload.categoryIdForFreeTicket = params.modifications.categoryIdForFreeTicket;
      }
    }

    const issuedCoupons: LoyaltyCouponRecord[] = [];
    const issuedEntitlements: MemberEntitlementRecord[] = [];
    const issuedOrders: Order[] = [];
    const issuedTickets: Ticket[] = [];

    // EXÉCUTION RÉELLE SELON LA CATÉGORIE APPROUVÉE
    if (req.benefitCategory === 'B' || req.requestType === 'coupon_campaign' || req.requestType === 'discount') {
      const allowedEventIds: string[] =
        campaign?.allowedEventIds || req.payload?.allowedEventIds || [];
      const eligibleCategoryIds: string[] = campaign?.eligibleCategoryIds || [];
      const budget = this.resolveBudgetForCampaign(req.budgetId || campaign?.budgetId, allowedEventIds);

      const discountType: 'percentage' | 'fixed' =
        campaign?.discountType === 'fixed' || req.payload?.rewardPayload?.discountType === 'fixed'
          ? 'fixed'
          : 'percentage';
      const discountValue = Number(
        campaign?.discountValue || req.payload?.rewardPayload?.discountValue || 10
      );
      const maxDiscountFcfa = Math.min(
        budget.maxCouponAmountFcfa || 10000,
        Math.max(
          500,
          Number(
            campaign?.maxDiscountFcfa ||
              req.payload?.rewardPayload?.maxDiscountFcfa ||
              (discountType === 'fixed' ? discountValue : 5000)
          )
        )
      );

      if (discountType === 'percentage' && discountValue > budget.maxDiscountPercent) {
        throw new Error(
          `Impossible d’approuver : la réduction (${discountValue}%) dépasse le plafond du budget (${budget.maxDiscountPercent}%).`
        );
      }

      const totalFaceValue = req.beneficiaryEmails.length * maxDiscountFcfa;
      // Réservation atomique du budget (bloque immédiatement si dépassement)
      this.reserveBudgetAtomic(budget.id, totalFaceValue, req.beneficiaryEmails.length);

      for (const email of req.beneficiaryEmails) {
        const couponCode = `LMR-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
        const coupon: LoyaltyCouponRecord = {
          id: `cpn_${crypto.randomBytes(6).toString('hex')}`,
          code: couponCode,
          campaignId: campaign?.id || null,
          budgetId: budget.id,
          memberEmail: email,
          title: campaign?.title || req.title,
          discountType,
          discountValue,
          maxDiscountFcfa,
          faceValueFcfa: maxDiscountFcfa,
          consumedDiscountFcfa: 0,
          allowedEventIds,
          eligibleCategoryIds,
          allowStacking: Boolean(campaign?.allowStacking && budget.allowStacking),
          maxUses: 1,
          usesCount: 0,
          status: 'available',
          expiresAt: campaign?.expiresAt || req.expiresAt || new Date(Date.now() + 30 * 86400000).toISOString(),
          createdBy: actor,
          createdAt: now,
          updatedAt: now,
        };
        this.store.coupons.unshift(coupon);
        issuedCoupons.push(coupon);

        const ent = this.issueEntitlementInternal({
          memberEmail: email,
          entitlementType: 'coupon',
          benefitCategory: 'B',
          title: coupon.title,
          description: `${discountType === 'percentage' ? `-${discountValue}%` : `-${discountValue.toLocaleString('fr-FR')} FCFA`} (plafond ${maxDiscountFcfa.toLocaleString('fr-FR')} FCFA) — Code ${couponCode}`,
          source: campaign ? 'approved_campaign' : 'approved_proposal',
          sourceRef: campaign?.id || req.id,
          linkedCouponCode: couponCode,
          eventId: allowedEventIds.length === 1 ? allowedEventIds[0] : null,
          grantedBy: actor,
          expiresAt: coupon.expiresAt,
          notifyMember: false,
        });
        issuedEntitlements.push(ent);

        // Notification membre respectant ses préférences & dédupliquée
        const notifRes = this.notifyMemberWithPrefs({
          email,
          channel: 'promotionsAndOffers',
          dedupeKey: `campaign_approved:${req.id}:${email}`,
          title: campaign?.messageTitle || `Nouveau coupon LUMARÉEL : ${couponCode}`,
          body:
            campaign?.messageBody ||
            `Votre avantage "${coupon.title}" est disponible. Utilisez le code ${couponCode} lors de votre commande.`,
          type: 'reward',
        });
        if (campaign) {
          if (notifRes === 'sent') campaign.executionStats.notificationsSent += 1;
          else if (notifRes === 'skipped_pref') campaign.executionStats.notificationsSkippedByPrefs += 1;
          else campaign.executionStats.notificationsDeduplicated += 1;
        }
      }

      if (campaign) {
        campaign.executionStats.couponsIssued = issuedCoupons.length;
        campaign.executionStats.entitlementsIssued = issuedEntitlements.length;
      }
    } else if (req.requestType === 'free_ticket') {
      // CATÉGORIE C — BILLET GRATUIT : GÉNÈRE UNE VRAIE COMMANDE + UN VRAI BILLET QR VÉRIFIABLE
      const eventId = String(req.payload?.eventIdForFreeTicket || '');
      const event = eventId
        ? db.getEvent(eventId)
        : db.getAllEvents().find((e) => e.status === 'published');
      if (!event) {
        throw new Error('Aucun événement publié disponible pour émettre le billet gratuit.');
      }
      const requestedCatId = String(req.payload?.categoryIdForFreeTicket || '');
      const category =
        event.categories.find((c) => c.id === requestedCatId) ||
        event.categories.find((c) => c.quota - c.sold > 0) ||
        event.categories[0];
      if (!category) {
        throw new Error('Aucune catégorie de billet disponible sur cet événement.');
      }

      for (const email of req.beneficiaryEmails) {
        const userRecord = db.getUserByEmail(email);
        const memberName = userRecord?.name || email.split('@')[0];
        const grantCode = `FREE-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

        const pendingRes = db.createPendingOrder({
          customerId: userRecord?.id || `loyalty_${email}`,
          customerName: memberName,
          customerEmail: email,
          eventId: event.id,
          categoryId: category.id,
          quantity: 1,
          paymentProvider: 'loyalty_free_ticket',
          couponPricing: {
            couponId: null,
            couponCode: grantCode,
            discountAmount: category.price,
            isFreeLoyaltyTicket: true,
          },
        });
        if (!pendingRes.success || !pendingRes.order) {
          throw new Error(pendingRes.error || 'Impossible de créer la commande billet gratuit.');
        }

        const confirmed = db.confirmPaymentAndIssueTickets(
          pendingRes.order.id,
          `LOYALTY_APPROVED_${req.id}`
        );
        if (!confirmed.success || !confirmed.order || !confirmed.tickets?.length) {
          throw new Error(confirmed.error || 'Échec de l’émission du billet QR gratuit.');
        }

        issuedOrders.push(confirmed.order);
        issuedTickets.push(...confirmed.tickets);

        const ent = this.issueEntitlementInternal({
          memberEmail: email,
          entitlementType: 'free_ticket',
          benefitCategory: 'C',
          title: `Billet offert — ${event.title} (${category.name})`,
          description: `Commande ${confirmed.order.reference} — Billet QR officiel émis et vérifiable au contrôle d’entrée.`,
          source: 'approved_category_c',
          sourceRef: req.id,
          linkedOrderId: confirmed.order.id,
          linkedTicketIds: confirmed.tickets.map((t) => t.id),
          eventId: event.id,
          grantedBy: actor,
          expiresAt: null,
          notifyMember: true,
          dedupeKey: `free_ticket:${req.id}:${email}`,
        });
        issuedEntitlements.push(ent);
      }
    } else {
      // CATÉGORIE C (VIP upgrade, Meet & Greet, cadeau physique) ou campagne message approuvée
      const entType: EntitlementType =
        (req.payload?.entitlementType as EntitlementType) ||
        (req.requestType === 'vip_upgrade'
          ? 'vip_upgrade'
          : req.requestType === 'exceptional_gift'
            ? 'physical_gift'
            : 'early_access');

      for (const email of req.beneficiaryEmails) {
        if (req.requestType !== 'message_campaign') {
          const ent = this.issueEntitlementInternal({
            memberEmail: email,
            entitlementType: entType,
            benefitCategory: req.benefitCategory,
            title: req.title,
            description: req.summary,
            source: 'approved_category_c',
            sourceRef: req.id,
            fulfillmentStatus: entType === 'physical_gift' ? 'reserved' : null,
            grantedBy: actor,
            expiresAt: req.expiresAt || null,
            notifyMember: true,
            dedupeKey: `ent_approved:${req.id}:${email}`,
          });
          issuedEntitlements.push(ent);
        } else {
          const notifRes = this.notifyMemberWithPrefs({
            email,
            channel: 'clubAndBenefits',
            dedupeKey: `msg_campaign:${req.id}:${email}`,
            title: campaign?.messageTitle || req.title,
            body: campaign?.messageBody || req.summary,
            type: 'system',
          });
          if (campaign) {
            if (notifRes === 'sent') campaign.executionStats.notificationsSent += 1;
            else if (notifRes === 'skipped_pref') campaign.executionStats.notificationsSkippedByPrefs += 1;
            else campaign.executionStats.notificationsDeduplicated += 1;
          }
        }
      }
      if (campaign) {
        campaign.executionStats.entitlementsIssued = issuedEntitlements.length;
      }
    }

    req.status = params.decision === 'modify' ? 'modified_approved' : 'approved';
    req.decisionNote = String(params.note || 'Approuvé par l’administration.').trim();
    req.decidedBy = actor;
    req.decidedAt = now;
    req.updatedAt = now;

    if (campaign) {
      campaign.status = 'executed';
      campaign.approvedBy = actor;
      campaign.approvedAt = now;
      campaign.updatedAt = now;
    }

    ecosystemService.recordAudit(actor, 'loyalty_approval_approved', 'loyalty_approval', req.id, {
      decision: params.decision,
      couponsIssued: issuedCoupons.length,
      entitlementsIssued: issuedEntitlements.length,
      freeOrdersIssued: issuedOrders.length,
    });
    this.saveStore();

    return {
      approval: req,
      issuedCoupons,
      issuedEntitlements,
      issuedOrders,
      issuedTickets,
    };
  }

  // ============================================================================
  // 6. MOTEUR DE COUPONS & INTÉGRATION RÉELLE BILLETTERIE (SECTION 10)
  // ============================================================================
  public validateCouponForCheckout(params: {
    code: string;
    memberEmail: string;
    eventId: string;
    categoryIds: string[];
    subtotalFcfa: number;
    hasFlashSale: boolean;
  }): {
    valid: boolean;
    error?: string;
    coupon?: LoyaltyCouponRecord;
    discountAmount: number;
    finalTotal: number;
  } {
    const cleanCode = String(params.code || '').trim().toUpperCase();
    const email = normalizeEmail(params.memberEmail);
    const subtotal = Math.max(0, Math.round(Number(params.subtotalFcfa || 0)));

    if (!cleanCode) {
      return { valid: false, error: 'Veuillez saisir un code coupon.', discountAmount: 0, finalTotal: subtotal };
    }

    const coupon = this.store.coupons.find((c) => c.code.toUpperCase() === cleanCode);
    if (!coupon) {
      return { valid: false, error: 'Code coupon introuvable.', discountAmount: 0, finalTotal: subtotal };
    }

    // Expire automatiquement si dépassé
    if (coupon.status === 'available' && isIsoExpired(coupon.expiresAt)) {
      coupon.status = 'expired';
      coupon.updatedAt = new Date().toISOString();
      this.saveStore();
    }

    if (coupon.status === 'used' || coupon.usesCount >= coupon.maxUses) {
      return { valid: false, error: 'Ce coupon a déjà été utilisé.', discountAmount: 0, finalTotal: subtotal };
    }
    if (coupon.status === 'reserved') {
      // Libérer automatiquement si une réservation précédente a expiré (> 20 min)
      if (coupon.reservedUntil && isIsoExpired(coupon.reservedUntil)) {
        coupon.status = 'available';
        coupon.reservedOrderId = null;
        coupon.reservedUntil = null;
        coupon.updatedAt = new Date().toISOString();
        this.saveStore();
      } else {
        return {
          valid: false,
          error: 'Ce coupon est actuellement réservé sur une commande en cours de paiement.',
          discountAmount: 0,
          finalTotal: subtotal,
        };
      }
    }
    if (coupon.status === 'pending_admin_review') {
      return {
        valid: false,
        error: 'Ce bon est en attente de révision administrative.',
        discountAmount: 0,
        finalTotal: subtotal,
      };
    }
    if (coupon.status !== 'available') {
      return {
        valid: false,
        error: `Ce coupon n’est plus utilisable (statut : ${coupon.status}).`,
        discountAmount: 0,
        finalTotal: subtotal,
      };
    }

    // Propriété nominative stricte
    if (coupon.memberEmail && coupon.memberEmail !== email) {
      return {
        valid: false,
        error: 'Ce coupon nominatif est réservé à un autre compte membre.',
        discountAmount: 0,
        finalTotal: subtotal,
      };
    }

    // Contrôle événement autorisé
    if (coupon.allowedEventIds.length > 0 && !coupon.allowedEventIds.includes(params.eventId)) {
      return {
        valid: false,
        error: 'Ce coupon n’est pas valable pour cet événement.',
        discountAmount: 0,
        finalTotal: subtotal,
      };
    }

    // Contrôle catégorie de billet éligible
    if (
      coupon.eligibleCategoryIds.length > 0 &&
      !params.categoryIds.some((cid) => coupon.eligibleCategoryIds.includes(cid))
    ) {
      return {
        valid: false,
        error: 'Ce coupon ne s’applique pas à la catégorie de billet sélectionnée.',
        discountAmount: 0,
        finalTotal: subtotal,
      };
    }

    // Contrôle anti-cumul avec Ventes Flash ou autres promotions
    if (params.hasFlashSale && !coupon.allowStacking) {
      return {
        valid: false,
        error: 'Ce coupon n’est pas cumulable avec une Vente Flash active.',
        discountAmount: 0,
        finalTotal: subtotal,
      };
    }

    // Calcul serveur autoritaire de la réduction
    let rawDiscount =
      coupon.discountType === 'percentage'
        ? Math.round((subtotal * coupon.discountValue) / 100)
        : Math.round(coupon.discountValue);

    if (coupon.maxDiscountFcfa > 0) {
      rawDiscount = Math.min(rawDiscount, coupon.maxDiscountFcfa);
    }
    const discountAmount = Math.max(0, Math.min(subtotal, rawDiscount));
    const finalTotal = Math.max(0, subtotal - discountAmount);

    return {
      valid: true,
      coupon,
      discountAmount,
      finalTotal,
    };
  }

  public reserveCouponForOrder(params: {
    code: string;
    memberEmail: string;
    orderId: string;
    eventId: string;
    categoryIds: string[];
    subtotalFcfa: number;
    hasFlashSale: boolean;
  }): { coupon: LoyaltyCouponRecord; discountAmount: number; finalTotal: number } {
    const check = this.validateCouponForCheckout(params);
    if (!check.valid || !check.coupon) {
      throw new Error(check.error || 'Coupon invalide.');
    }
    const coupon = check.coupon;
    coupon.status = 'reserved';
    coupon.reservedOrderId = params.orderId;
    coupon.reservedAmountFcfa = check.discountAmount;
    coupon.reservedUntil = new Date(Date.now() + 20 * 60 * 1000).toISOString();
    coupon.updatedAt = new Date().toISOString();

    const ent = this.store.entitlements.find((e) => e.linkedCouponCode === coupon.code);
    if (ent && ent.status === 'available') {
      ent.status = 'reserved';
      ent.updatedAt = new Date().toISOString();
    }

    this.saveStore();
    return {
      coupon,
      discountAmount: check.discountAmount,
      finalTotal: check.finalTotal,
    };
  }

  public consumeReservedCouponForOrder(orderId: string): LoyaltyCouponRecord | null {
    const coupon = this.store.coupons.find(
      (c) => c.reservedOrderId === orderId && c.status === 'reserved'
    );
    if (!coupon) return null;

    const now = new Date().toISOString();
    const consumedDiscount = Number(coupon.reservedAmountFcfa || 0);
    coupon.usesCount += 1;
    coupon.consumedDiscountFcfa += consumedDiscount;
    coupon.status = coupon.usesCount >= coupon.maxUses ? 'used' : 'available';
    coupon.usedOrderId = orderId;
    coupon.usedAt = now;
    coupon.reservedOrderId = null;
    coupon.reservedUntil = null;
    coupon.updatedAt = now;

    // Convertir le budget réservé (valeur faciale) en budget consommé réel (économie réalisée si réduction < faceValue)
    this.consumeBudgetFromReserved(coupon.budgetId, coupon.faceValueFcfa, consumedDiscount);

    const ent = this.store.entitlements.find((e) => e.linkedCouponCode === coupon.code);
    if (ent) {
      ent.remainingUses = Math.max(0, ent.remainingUses - 1);
      ent.status = ent.remainingUses === 0 ? 'used' : 'partially_used';
      ent.linkedOrderId = orderId;
      ent.updatedAt = now;
      this.recordEntitlementUsage({
        entitlementId: ent.id,
        memberEmail: coupon.memberEmail,
        action: 'coupon_consumed',
        actorEmail: coupon.memberEmail,
        actorRole: 'customer',
        referenceId: orderId,
        note: `Coupon ${coupon.code} consommé (-${consumedDiscount.toLocaleString('fr-FR')} FCFA)`,
      });
    }

    this.saveStore();
    return coupon;
  }

  public releaseReservedCouponForOrder(orderId: string, reason = 'Paiement échoué ou annulé'): LoyaltyCouponRecord | null {
    const coupon = this.store.coupons.find(
      (c) => c.reservedOrderId === orderId && c.status === 'reserved'
    );
    if (!coupon) return null;

    const now = new Date().toISOString();
    coupon.status = isIsoExpired(coupon.expiresAt) ? 'expired' : 'available';
    coupon.reservedOrderId = null;
    coupon.reservedAmountFcfa = 0;
    coupon.reservedUntil = null;
    coupon.updatedAt = now;

    const ent = this.store.entitlements.find((e) => e.linkedCouponCode === coupon.code);
    if (ent && ent.status === 'reserved') {
      ent.status = coupon.status === 'expired' ? 'expired' : 'available';
      ent.updatedAt = now;
      this.recordEntitlementUsage({
        entitlementId: ent.id,
        memberEmail: coupon.memberEmail,
        action: 'coupon_released',
        actorEmail: 'system',
        actorRole: 'system',
        referenceId: orderId,
        note: reason,
      });
    }

    this.saveStore();
    return coupon;
  }

  // ============================================================================
  // 7. GESTION INDIVIDUELLE DES DROITS (ENTITLEMENTS), BACKSTAGE & CADEAUX PHYSIQUES
  // ============================================================================
  private issueEntitlementInternal(params: {
    memberEmail: string;
    entitlementType: EntitlementType;
    benefitCategory: BenefitCategory;
    title: string;
    description: string;
    source: string;
    sourceRef?: string | null;
    linkedOrderId?: string | null;
    linkedTicketIds?: string[];
    linkedCouponCode?: string | null;
    eventId?: string | null;
    fulfillmentStatus?: PhysicalFulfillmentStatus | null;
    maxUses?: number;
    grantedBy: string;
    expiresAt: string | null;
    notifyMember?: boolean;
    dedupeKey?: string;
  }): MemberEntitlementRecord {
    const now = new Date().toISOString();
    const email = normalizeEmail(params.memberEmail);
    const maxUses = Math.max(1, Math.round(Number(params.maxUses ?? 1)));
    const code = `ENT-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

    const ent: MemberEntitlementRecord = {
      id: `ent_${crypto.randomBytes(6).toString('hex')}`,
      code,
      memberEmail: email,
      entitlementType: params.entitlementType,
      benefitCategory: params.benefitCategory,
      title: params.title,
      description: params.description,
      status: 'available',
      fulfillmentStatus:
        params.fulfillmentStatus !== undefined
          ? params.fulfillmentStatus
          : params.entitlementType === 'physical_gift'
            ? 'reserved'
            : null,
      maxUses,
      remainingUses: maxUses,
      source: params.source,
      sourceRef: params.sourceRef || null,
      linkedOrderId: params.linkedOrderId || null,
      linkedTicketIds: params.linkedTicketIds || [],
      linkedCouponCode: params.linkedCouponCode || null,
      eventId: params.eventId || null,
      grantedBy: params.grantedBy,
      grantedAt: now,
      expiresAt: params.expiresAt,
      updatedAt: now,
    };

    this.store.entitlements.unshift(ent);
    this.recordEntitlementUsage({
      entitlementId: ent.id,
      memberEmail: email,
      action: 'granted',
      actorEmail: params.grantedBy,
      actorRole: params.grantedBy.startsWith('rules_engine:') ? 'system' : 'super_admin',
      referenceId: params.sourceRef || null,
      note: `Attribution Catégorie ${params.benefitCategory} : ${params.title}`,
    });

    if (params.notifyMember) {
      this.notifyMemberWithPrefs({
        email,
        channel: 'clubAndBenefits',
        dedupeKey: params.dedupeKey || `ent:${ent.id}`,
        title: `Nouvel avantage LUMARÉEL débloqué`,
        body: `${params.title} — ${params.description}`,
        type: 'reward',
      });
    }

    return ent;
  }

  private recordEntitlementUsage(params: Omit<EntitlementUsageRecord, 'id' | 'createdAt'>): void {
    this.store.entitlementUsages.unshift({
      id: `euse_${crypto.randomBytes(6).toString('hex')}`,
      ...params,
      createdAt: new Date().toISOString(),
    });
    this.store.entitlementUsages = this.store.entitlementUsages.slice(0, 500);
  }

  private notifyMemberWithPrefs(params: {
    email: string;
    channel: 'promotionsAndOffers' | 'clubAndBenefits';
    dedupeKey: string;
    title: string;
    body: string;
    type: 'reward' | 'system';
  }): 'sent' | 'skipped_pref' | 'deduplicated' {
    const email = normalizeEmail(params.email);
    if (this.store.sentNotificationKeys.includes(params.dedupeKey)) {
      return 'deduplicated';
    }
    const acc = ecosystemService
      .listAllLoyaltyAccountsForAutomation()
      .find((a) => a.email === email);
    const prefs = acc?.notificationPreferences;
    if (prefs && prefs[params.channel] === false) {
      return 'skipped_pref';
    }
    ecosystemService.pushNotification({
      email,
      type: params.type,
      title: params.title,
      body: params.body,
      linkPage: 'rewards',
      dedupKey: params.dedupeKey,
    });
    this.store.sentNotificationKeys.push(params.dedupeKey);
    if (this.store.sentNotificationKeys.length > 2000) {
      this.store.sentNotificationKeys = this.store.sentNotificationKeys.slice(-1500);
    }
    return 'sent';
  }

  // Vérification réelle pour LUMARÉEL Backstage (Section 12)
  public hasActiveBackstageEntitlement(memberEmail?: string | null): {
    hasAccess: boolean;
    entitlement?: MemberEntitlementRecord;
  } {
    const email = normalizeEmail(memberEmail);
    if (!email) return { hasAccess: false };
    const found = this.store.entitlements.find(
      (e) =>
        e.memberEmail === email &&
        e.entitlementType === 'backstage_access' &&
        (e.status === 'available' || e.status === 'partially_used') &&
        !isIsoExpired(e.expiresAt)
    );
    return found ? { hasAccess: true, entitlement: found } : { hasAccess: false };
  }

  // Mise à jour du parcours de remise cadeau physique (reserved -> preparing -> ready -> delivered)
  public updatePhysicalGiftFulfillment(params: {
    entitlementId: string;
    nextStatus: PhysicalFulfillmentStatus;
    actorEmail: string;
    actorRole: string;
    note?: string;
  }): MemberEntitlementRecord {
    if (!['super_admin', 'gate_agent'].includes(params.actorRole)) {
      throw new Error('Accès refusé pour la mise à jour de remise cadeau.');
    }
    const ent = this.store.entitlements.find((e) => e.id === params.entitlementId);
    if (!ent) throw new Error('Droit / cadeau physique introuvable.');
    if (ent.entitlementType !== 'physical_gift') {
      throw new Error('Ce droit n’est pas un cadeau physique.');
    }

    const allowedFlow: Record<PhysicalFulfillmentStatus, PhysicalFulfillmentStatus[]> = {
      reserved: ['preparing', 'ready', 'cancelled'],
      preparing: ['ready', 'delivered', 'cancelled'],
      ready: ['delivered', 'cancelled'],
      delivered: [],
      cancelled: [],
    };
    const current = ent.fulfillmentStatus || 'reserved';
    if (current !== params.nextStatus && !allowedFlow[current].includes(params.nextStatus)) {
      throw new Error(`Transition de remise invalide : ${current} -> ${params.nextStatus}.`);
    }

    const now = new Date().toISOString();
    ent.fulfillmentStatus = params.nextStatus;
    if (params.nextStatus === 'delivered') {
      ent.remainingUses = 0;
      ent.status = 'used';
    } else if (params.nextStatus === 'cancelled') {
      ent.status = 'cancelled';
    }
    ent.updatedAt = now;

    this.recordEntitlementUsage({
      entitlementId: ent.id,
      memberEmail: ent.memberEmail,
      action: `physical_gift_${params.nextStatus}`,
      actorEmail: normalizeEmail(params.actorEmail) || 'staff',
      actorRole: params.actorRole,
      note: params.note || `Statut remise mis à jour : ${params.nextStatus}`,
    });

    if (params.nextStatus === 'ready' || params.nextStatus === 'delivered') {
      ecosystemService.pushNotification({
        email: ent.memberEmail,
        type: 'reward',
        title:
          params.nextStatus === 'ready'
            ? `Votre cadeau "${ent.title}" est prêt au retrait`
            : `Remise confirmée : ${ent.title}`,
        body:
          params.nextStatus === 'ready'
            ? `Présentez votre code ${ent.code} au point d’accueil LUMARÉEL.`
            : `Votre cadeau a été remis et confirmé (${ent.code}).`,
        linkPage: 'rewards',
      });
    }

    this.saveStore();
    return ent;
  }

  // Vérification sur place par Gate Agent (LUMARÉEL ACCESS) ou Super Admin
  public verifyAndConsumeEntitlementAtGate(params: {
    codeOrId: string;
    actorEmail: string;
    actorRole: string;
    consume?: boolean;
    note?: string;
  }): { valid: boolean; message: string; entitlement?: MemberEntitlementRecord } {
    if (!['super_admin', 'gate_agent'].includes(params.actorRole)) {
      throw new Error('Accès refusé : rôle non autorisé pour le contrôle des privilèges.');
    }
    const needle = String(params.codeOrId || '').trim().toUpperCase();
    const ent = this.store.entitlements.find(
      (e) => e.code.toUpperCase() === needle || e.id.toUpperCase() === needle
    );
    if (!ent) {
      return { valid: false, message: 'Code privilège introuvable.' };
    }

    // Gate agent limité aux privilèges physiques/sur place uniquement
    const gateAllowedTypes: EntitlementType[] = [
      'vip_upgrade',
      'meet_and_greet',
      'physical_gift',
      'free_ticket',
      'early_access',
    ];
    if (params.actorRole === 'gate_agent' && !gateAllowedTypes.includes(ent.entitlementType)) {
      return {
        valid: false,
        message: 'Cet avantage ne relève pas du contrôle d’accès terrain.',
      };
    }

    if (isIsoExpired(ent.expiresAt)) {
      ent.status = 'expired';
      this.saveStore();
      return { valid: false, message: 'Ce privilège a expiré.', entitlement: ent };
    }
    if (!['available', 'partially_used'].includes(ent.status) || ent.remainingUses <= 0) {
      return {
        valid: false,
        message: `Ce privilège n’est plus disponible (statut : ${ent.status}).`,
        entitlement: ent,
      };
    }

    if (params.consume) {
      ent.remainingUses = Math.max(0, ent.remainingUses - 1);
      ent.status = ent.remainingUses === 0 ? 'used' : 'partially_used';
      if (ent.entitlementType === 'physical_gift') {
        ent.fulfillmentStatus = 'delivered';
      }
      ent.updatedAt = new Date().toISOString();
      this.recordEntitlementUsage({
        entitlementId: ent.id,
        memberEmail: ent.memberEmail,
        action: 'gate_consumed',
        actorEmail: normalizeEmail(params.actorEmail),
        actorRole: params.actorRole,
        note: params.note || 'Validé et consommé au contrôle d’accès',
      });
      this.saveStore();
    }

    return {
      valid: true,
      message: params.consume
        ? `Privilège "${ent.title}" validé et consommé.`
        : `Privilège "${ent.title}" valide (${ent.remainingUses} utilisation(s) restante(s)).`,
      entitlement: ent,
    };
  }

  // Portefeuille strictement limité au membre authentifié (Section 15 & 16)
  public getMemberRewardsWallet(authenticatedMemberEmail: string, requestedEmail?: string | null) {
    const authEmail = normalizeEmail(authenticatedMemberEmail);
    const reqEmail = normalizeEmail(requestedEmail);
    if (!authEmail) {
      throw new Error('Authentification requise.');
    }
    if (reqEmail && reqEmail !== authEmail) {
      throw new Error('Accès refusé : un membre ne peut consulter que ses propres avantages et coupons.');
    }

    const now = new Date().toISOString();
    let changed = false;
    for (const c of this.store.coupons) {
      if (c.memberEmail === authEmail && c.status === 'available' && isIsoExpired(c.expiresAt)) {
        c.status = 'expired';
        c.updatedAt = now;
        changed = true;
      }
    }
    for (const e of this.store.entitlements) {
      if (e.memberEmail === authEmail && e.status === 'available' && isIsoExpired(e.expiresAt)) {
        e.status = 'expired';
        e.updatedAt = now;
        changed = true;
      }
    }
    if (changed) this.saveStore();

    const coupons = this.store.coupons.filter((c) => c.memberEmail === authEmail);
    const entitlements = this.store.entitlements.filter((e) => e.memberEmail === authEmail);
    const pendingProposals = this.store.approvalRequests
      .filter(
        (a) =>
          (a.status === 'pending' || a.status === 'needs_verification') &&
          a.beneficiaryEmails.includes(authEmail)
      )
      .map((a) => ({
        id: a.id,
        title: a.title,
        benefitCategory: a.benefitCategory,
        status: 'pending_admin_approval' as const,
        createdAt: a.createdAt,
      }));

    return {
      memberEmail: authEmail,
      backstageUnlockedByEntitlement: this.hasActiveBackstageEntitlement(authEmail).hasAccess,
      coupons,
      entitlements,
      pendingProposals,
    };
  }

  // ============================================================================
  // 8. VUE ADMIN COMPLÈTE & MÉTRIQUES DE PERFORMANCE FINANCIÈRE (SECTIONS 9, 14)
  // ============================================================================
  public getPerformanceMetrics() {
    const plannedBudgetFcfa = this.store.budgets.reduce((s, b) => s + b.totalBudgetFcfa, 0);
    const reservedBudgetFcfa = this.store.budgets.reduce((s, b) => s + b.reservedBudgetFcfa, 0);
    const consumedDiscountsFcfa = this.store.budgets.reduce((s, b) => s + b.consumedBudgetFcfa, 0);
    const remainingBudgetFcfa = Math.max(0, plannedBudgetFcfa - reservedBudgetFcfa - consumedDiscountsFcfa);

    const totalCouponsIssued = this.store.coupons.length;
    const totalCouponsUsed = this.store.coupons.filter((c) => c.status === 'used').length;
    const totalCouponsAvailable = this.store.coupons.filter((c) => c.status === 'available').length;
    const totalCouponsReserved = this.store.coupons.filter((c) => c.status === 'reserved').length;

    const totalCouponFaceValueFcfa = this.store.coupons.reduce((s, c) => s + c.faceValueFcfa, 0);
    const realEconomicCostFcfa = this.store.coupons.reduce((s, c) => s + c.consumedDiscountFcfa, 0);

    const rewardedMemberEmails = new Set<string>([
      ...this.store.coupons.map((c) => c.memberEmail),
      ...this.store.entitlements.map((e) => e.memberEmail),
    ]);

    const redemptionRatePercent =
      totalCouponsIssued > 0 ? Math.round((totalCouponsUsed / totalCouponsIssued) * 100) : 0;

    return {
      plannedBudgetFcfa,
      reservedBudgetFcfa,
      consumedDiscountsFcfa,
      remainingBudgetFcfa,
      totalCouponFaceValueFcfa,
      realEconomicCostFcfa,
      totalCouponsIssued,
      totalCouponsUsed,
      totalCouponsAvailable,
      totalCouponsReserved,
      redemptionRatePercent,
      totalEntitlementsIssued: this.store.entitlements.length,
      categoryAEntitlements: this.store.entitlements.filter((e) => e.benefitCategory === 'A').length,
      categoryBEntitlements: this.store.entitlements.filter((e) => e.benefitCategory === 'B').length,
      categoryCEntitlements: this.store.entitlements.filter((e) => e.benefitCategory === 'C').length,
      rewardedMembersCount: rewardedMemberEmails.size,
      pendingApprovalsCount: this.store.approvalRequests.filter(
        (a) => a.status === 'pending' || a.status === 'needs_verification'
      ).length,
    };
  }

  public getAdminOverview() {
    // Recalcul léger des segments & recommandations à la volée (read-only)
    const { segments, recommendations } = this.computeSegmentsAndIntelligence();
    return {
      zeroResetReports: this.store.zeroResetReports,
      legacyVouchersPendingReview: ecosystemService.getLegacyRedemptionsPendingReview(),
      budgets: this.store.budgets.map((b) => ({
        ...b,
        remainingBudgetFcfa: this.getBudgetRemaining(b),
      })),
      automationRules: this.store.automationRules,
      segments,
      recommendations,
      campaigns: this.store.campaigns,
      approvalRequests: this.store.approvalRequests,
      coupons: this.store.coupons,
      entitlements: this.store.entitlements,
      entitlementUsages: this.store.entitlementUsages.slice(0, 100),
      automationRuns: this.store.automationRuns.slice(0, 40),
      performance: this.getPerformanceMetrics(),
    };
  }
}

export const rewardsAutomationService = new RewardsAutomationService();

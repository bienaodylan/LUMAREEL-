import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { db } from './db.js';
import { ecosystemService } from './ecosystemService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, '../../data');
const STORE_PATH = path.join(DATA_DIR, 'surprise-engine-store.json');

export type SurpriseCategory = 'digital' | 'event' | 'physical' | 'community' | 'mystery';

export type SurpriseRewardKind =
  | 'backstage_access'
  | 'exclusive_content'
  | 'early_ticketing'
  | 'digital_badge'
  | 'private_playlist'
  | 'category_upgrade'
  | 'vip_access'
  | 'free_ticket'
  | 'meet_and_greet'
  | 'fast_track'
  | 'merchandising'
  | 'vip_box'
  | 'physical_gift'
  | 'partner_gift'
  | 'private_session'
  | 'closed_community_event'
  | 'partner_privilege';

export type SurpriseCostCategory =
  | 'digital_zero_cost'
  | 'capacity_limited'
  | 'physical_inventory'
  | 'event_limited'
  | 'commercial_revenue';

export type SurpriseAttributionMode = 'automatic' | 'targeted' | 'random' | 'manual';

export type SurpriseLifecycleStatus =
  | 'detected'
  | 'eligible'
  | 'pending_approval'
  | 'approved'
  | 'rejected'
  | 'assigned'
  | 'revealed'
  | 'reserved'
  | 'partially_used'
  | 'redeemed'
  | 'expired'
  | 'cancelled';

export type PhysicalGiftStatus =
  | 'available'
  | 'reserved'
  | 'preparing'
  | 'ready'
  | 'delivered'
  | 'cancelled';

export interface SurpriseCatalogItem {
  id: string;
  code: string;
  title: string;
  description: string;
  category: SurpriseCategory;
  rewardKind: SurpriseRewardKind;
  costCategory: SurpriseCostCategory;
  unitEstimatedCostFcfa: number;
  stockTotal: number | null; // null = illimité (ex: digital pur)
  stockReserved: number;
  stockUsed: number;
  maxUsesPerEntitlement: number;
  validityDays: number;
  requiresAdminApproval: boolean;
  conditionsText: string;
  usageInstructions: string;
  linkedEventId?: string | null;
  linkedTicketCategoryId?: string | null;
  isMysteryCompatible: boolean;
  isActive: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface SurpriseRule {
  id: string;
  code: string;
  name: string;
  description: string;
  surpriseId: string;
  triggerType:
    | 'event_attendance_milestone'
    | 'order_loyalty'
    | 'account_seniority'
    | 'points_threshold'
    | 'inactivity_winback'
    | 'birthday_surprise'
    | 'community_engagement';
  conditions: {
    minAttendedEvents?: number;
    minConfirmedOrders?: number;
    minSeniorityDays?: number;
    minPointsBalance?: number;
    inactiveDaysMin?: number;
    birthdayMonthOnly?: boolean;
    requireConsent?: boolean;
  };
  autoAssign: boolean;
  requiresApproval: boolean;
  cooldownDays: number;
  maxPerMember: number;
  maxBeneficiaries: number | null;
  assignedCount: number;
  isMysteryDelivery: boolean;
  isActive: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface SurpriseCampaign {
  id: string;
  code: string;
  title: string;
  description: string;
  attributionMode: SurpriseAttributionMode;
  surpriseId: string;
  isMystery: boolean;
  status: 'draft' | 'pending_approval' | 'approved' | 'rejected' | 'executed' | 'cancelled';
  criteria: Record<string, unknown>;
  eligibleEmailsSnapshot: string[];
  selectedEmails: string[];
  targetBeneficiariesCount: number;
  budgetCapFcfa: number;
  estimatedCostFcfa: number;
  realCostFcfa: number;
  requiresApproval: boolean;
  legalVerificationRequired: boolean;
  legalVerifiedBy: string | null;
  legalVerifiedAt: string | null;
  drawSeedHash: string | null;
  eligibilitySnapshotHash: string | null;
  drawLockedAt: string | null;
  validityDays: number;
  conditionsText: string;
  createdBy: string;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  executedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SurpriseEntitlement {
  id: string;
  entitlementCode: string;
  memberEmail: string;
  memberUserId?: string;
  surpriseId: string;
  surpriseTitle: string;
  surpriseDescription: string;
  category: SurpriseCategory;
  rewardKind: SurpriseRewardKind;
  costCategory: SurpriseCostCategory;
  attributionMode: SurpriseAttributionMode;
  campaignId: string | null;
  ruleId: string | null;
  status: SurpriseLifecycleStatus;
  isMystery: boolean;
  mysteryTeaserTitle: string;
  mysteryRevealed: boolean;
  maxUses: number;
  remainingUses: number;
  unitCostFcfa: number;
  conditionsText: string;
  usageInstructions: string;
  linkedEventId: string | null;
  linkedOrderId: string | null;
  linkedOrderReference: string | null;
  linkedTicketIds: string[];
  physicalStatus: PhysicalGiftStatus | null;
  physicalDeliveryNote: string | null;
  physicalDeliveredBy: string | null;
  physicalDeliveredAt: string | null;
  assignedBy: string;
  assignedReason: string;
  assignedAt: string;
  revealedAt: string | null;
  redeemedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SurpriseRedemptionRecord {
  id: string;
  entitlementId: string;
  entitlementCode: string;
  memberEmail: string;
  redeemedBy: string;
  actorRole: string;
  channel: 'member_space' | 'ticketing' | 'backstage' | 'gate_access' | 'admin';
  note: string;
  createdAt: string;
}

export interface SurpriseAuditLog {
  id: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  entityType: 'catalog' | 'rule' | 'campaign' | 'entitlement' | 'redemption' | 'budget';
  entityId: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface SurpriseBudgetConfig {
  globalMonthlyBudgetFcfa: number;
  eventBudgetsFcfa: Record<string, number>;
  updatedBy: string;
  updatedAt: string;
}

export interface SurpriseIntelligenceRecommendation {
  id: string;
  kind: 'loyal_members' | 'very_active' | 'inactive_winback' | 'deserving_profiles' | 'top_appreciated';
  title: string;
  explanation: string;
  recommendedSurpriseId: string;
  recommendedSurpriseTitle: string;
  suggestedMode: SurpriseAttributionMode;
  targetEmails: string[];
  estimatedQuantity: number;
  estimatedCostFcfa: number;
  requiresAdminValidation: boolean;
  metrics: Record<string, string | number>;
}

interface SurpriseEngineStore {
  catalog: SurpriseCatalogItem[];
  rules: SurpriseRule[];
  campaigns: SurpriseCampaign[];
  entitlements: SurpriseEntitlement[];
  redemptions: SurpriseRedemptionRecord[];
  auditLogs: SurpriseAuditLog[];
  budget: SurpriseBudgetConfig;
}

const HIGH_IMPACT_COST_CATEGORIES: ReadonlySet<SurpriseCostCategory> = new Set([
  'physical_inventory',
  'event_limited',
  'commercial_revenue',
]);

function normalizeEmail(email: string): string {
  return String(email || '').trim().toLowerCase();
}

function assertSuperAdmin(actorRole: string): void {
  const role = String(actorRole || '').toLowerCase();
  if (role !== 'super_admin' && role !== 'admin') {
    throw new Error('Accès refusé : seuls les administrateurs complets LUMARÉEL disposent des droits de gestion du Surprise Engine.');
  }
}

function assertGateOrAdmin(actorRole: string): void {
  const role = String(actorRole || '').toLowerCase();
  if (role !== 'super_admin' && role !== 'admin' && role !== 'gate_agent') {
    throw new Error('Accès refusé : vérification terrain réservée aux agents ACCESS et administrateurs.');
  }
}

function defaultSeedCatalog(): SurpriseCatalogItem[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'surp_cat_backstage_14d',
      code: 'SURP-DIG-BACKSTAGE',
      title: 'Accès Backstage Privé (14 jours)',
      description: 'Débloque instantanément les coulisses vidéo, interviews et archives Backstage LUMARÉEL.',
      category: 'digital',
      rewardKind: 'backstage_access',
      costCategory: 'digital_zero_cost',
      unitEstimatedCostFcfa: 0,
      stockTotal: null,
      stockReserved: 0,
      stockUsed: 0,
      maxUsesPerEntitlement: 1,
      validityDays: 14,
      requiresAdminApproval: false,
      conditionsText: 'Valable 14 jours dès attribution. Complémentaire aux avantages Black Card.',
      usageInstructions: 'Rendez-vous dans l’onglet Backstage : votre accès est actif automatiquement.',
      linkedEventId: null,
      linkedTicketCategoryId: null,
      isMysteryCompatible: true,
      isActive: true,
      createdBy: 'system',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'surp_cat_early_ticketing',
      code: 'SURP-DIG-EARLY',
      title: 'Accès Anticipé Billetterie (48h)',
      description: 'Invitation prioritaire pour réserver vos places avant l’ouverture publique des ventes.',
      category: 'digital',
      rewardKind: 'early_ticketing',
      costCategory: 'digital_zero_cost',
      unitEstimatedCostFcfa: 0,
      stockTotal: null,
      stockReserved: 0,
      stockUsed: 0,
      maxUsesPerEntitlement: 1,
      validityDays: 30,
      requiresAdminApproval: false,
      conditionsText: 'Personnel et non cessible. Valable sur la prochaine mise en vente LUMARÉEL.',
      usageInstructions: 'Présentez votre code d’accès anticipé lors de l’ouverture privée.',
      linkedEventId: null,
      linkedTicketCategoryId: null,
      isMysteryCompatible: true,
      isActive: true,
      createdBy: 'system',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'surp_cat_vip_upgrade',
      code: 'SURP-EVT-UPGRADE',
      title: 'Surclassement VIP Concert',
      description: 'Surclassement privilégié en zone VIP avec coupe-file contrôlé à l’entrée ACCESS.',
      category: 'event',
      rewardKind: 'category_upgrade',
      costCategory: 'event_limited',
      unitEstimatedCostFcfa: 25000,
      stockTotal: 25,
      stockReserved: 0,
      stockUsed: 0,
      maxUsesPerEntitlement: 1,
      validityDays: 60,
      requiresAdminApproval: true,
      conditionsText: 'Validation administrative requise. Stock limité par événement.',
      usageInstructions: 'Votre billet surclassé avec QR code est généré dans Mes commandes.',
      linkedEventId: null,
      linkedTicketCategoryId: null,
      isMysteryCompatible: true,
      isActive: true,
      createdBy: 'system',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'surp_cat_free_ticket',
      code: 'SURP-EVT-TICKET',
      title: 'Invitation Billet Officiel Offert',
      description: 'Un billet officiel LUMARÉEL offert avec commande réelle et QR code scannable à l’entrée.',
      category: 'event',
      rewardKind: 'free_ticket',
      costCategory: 'commercial_revenue',
      unitEstimatedCostFcfa: 35000,
      stockTotal: 15,
      stockReserved: 0,
      stockUsed: 0,
      maxUsesPerEntitlement: 1,
      validityDays: 60,
      requiresAdminApproval: true,
      conditionsText: 'Validation administrative obligatoire. Génère une commande officielle à 0 FCFA.',
      usageInstructions: 'Retrouvez votre billet QR dans Mes commandes et présentez-le à l’entrée.',
      linkedEventId: null,
      linkedTicketCategoryId: null,
      isMysteryCompatible: true,
      isActive: true,
      createdBy: 'system',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'surp_cat_physical_box',
      code: 'SURP-PHY-BOX',
      title: 'Coffret Physique Édition LUMARÉEL',
      description: 'Objet collector numéroté remis en main propre lors d’un événement ou point retrait officiel.',
      category: 'physical',
      rewardKind: 'vip_box',
      costCategory: 'physical_inventory',
      unitEstimatedCostFcfa: 30000,
      stockTotal: 20,
      stockReserved: 0,
      stockUsed: 0,
      maxUsesPerEntitlement: 1,
      validityDays: 90,
      requiresAdminApproval: true,
      conditionsText: 'Stock physique limité. Remise tracée et confirmée au point retrait.',
      usageInstructions: 'Présentez votre code surprise au comptoir LUMARÉEL pour remise tracée.',
      linkedEventId: null,
      linkedTicketCategoryId: null,
      isMysteryCompatible: true,
      isActive: true,
      createdBy: 'system',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'surp_cat_community_session',
      code: 'SURP-COM-SESSION',
      title: 'Invitation Session Privée Communauté',
      description: 'Accès exclusif à une session d’écoute ou rencontre communautaire en comité restreint.',
      category: 'community',
      rewardKind: 'private_session',
      costCategory: 'capacity_limited',
      unitEstimatedCostFcfa: 5000,
      stockTotal: 40,
      stockReserved: 0,
      stockUsed: 0,
      maxUsesPerEntitlement: 1,
      validityDays: 45,
      requiresAdminApproval: true,
      conditionsText: 'Places limitées. Confirmation requise avant la session.',
      usageInstructions: 'Activez votre invitation dans Mes surprises pour confirmer votre place.',
      linkedEventId: null,
      linkedTicketCategoryId: null,
      isMysteryCompatible: true,
      isActive: true,
      createdBy: 'system',
      createdAt: now,
      updatedAt: now,
    },
  ];
}

function defaultSeedRules(): SurpriseRule[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'srule_attendance_backstage',
      code: 'AUTO_ATTENDANCE_BACKSTAGE',
      name: 'Fidélité Scène → Accès Backstage 14j',
      description: 'Attribue automatiquement un accès Backstage surprise aux membres ayant au moins 2 présences scannées.',
      surpriseId: 'surp_cat_backstage_14d',
      triggerType: 'event_attendance_milestone',
      conditions: { minAttendedEvents: 2 },
      autoAssign: true,
      requiresApproval: false,
      cooldownDays: 60,
      maxPerMember: 2,
      maxBeneficiaries: 500,
      assignedCount: 0,
      isMysteryDelivery: true,
      isActive: true,
      createdBy: 'system',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'srule_repeat_buyer_vip',
      code: 'PROPOSE_VIP_REPEAT_BUYER',
      name: 'Acheteur Régulier → Proposition Surclassement VIP',
      description: 'Détecte les membres avec 3+ commandes payées et prépare une proposition soumise à validation admin.',
      surpriseId: 'surp_cat_vip_upgrade',
      triggerType: 'order_loyalty',
      conditions: { minConfirmedOrders: 3 },
      autoAssign: false,
      requiresApproval: true,
      cooldownDays: 90,
      maxPerMember: 1,
      maxBeneficiaries: 25,
      assignedCount: 0,
      isMysteryDelivery: true,
      isActive: true,
      createdBy: 'system',
      createdAt: now,
      updatedAt: now,
    },
  ];
}

class SurpriseEngineService {
  private store: SurpriseEngineStore;
  // In-process atomic concurrency lock to block simultaneous double-redemption from two devices
  private inFlightRedemptions: Set<string> = new Set();

  constructor() {
    this.store = this.loadStore();
  }

  private loadStore(): SurpriseEngineStore {
    try {
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      if (fs.existsSync(STORE_PATH)) {
        const raw = fs.readFileSync(STORE_PATH, 'utf-8');
        const parsed = JSON.parse(raw);
        return {
          catalog: Array.isArray(parsed.catalog) && parsed.catalog.length > 0 ? parsed.catalog : defaultSeedCatalog(),
          rules: Array.isArray(parsed.rules) ? parsed.rules : defaultSeedRules(),
          campaigns: Array.isArray(parsed.campaigns) ? parsed.campaigns : [],
          entitlements: Array.isArray(parsed.entitlements) ? parsed.entitlements : [],
          redemptions: Array.isArray(parsed.redemptions) ? parsed.redemptions : [],
          auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
          budget: parsed.budget || {
            globalMonthlyBudgetFcfa: 1500000,
            eventBudgetsFcfa: {},
            updatedBy: 'system',
            updatedAt: new Date().toISOString(),
          },
        };
      }
    } catch (err) {
      console.warn('Surprise engine store fallback:', err);
    }
    const initial: SurpriseEngineStore = {
      catalog: defaultSeedCatalog(),
      rules: defaultSeedRules(),
      campaigns: [],
      entitlements: [],
      redemptions: [],
      auditLogs: [],
      budget: {
        globalMonthlyBudgetFcfa: 1500000,
        eventBudgetsFcfa: {},
        updatedBy: 'system',
        updatedAt: new Date().toISOString(),
      },
    };
    this.store = initial;
    this.persist();
    return initial;
  }

  private persist(): void {
    try {
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(STORE_PATH, JSON.stringify(this.store, null, 2), 'utf-8');
    } catch (err) {
      console.warn('Failed to persist surprise engine store:', err);
    }
  }

  private recordAudit(
    actorEmail: string,
    actorRole: string,
    action: string,
    entityType: SurpriseAuditLog['entityType'],
    entityId: string,
    details: Record<string, unknown> = {}
  ): void {
    this.store.auditLogs.unshift({
      id: `saud_${crypto.randomBytes(6).toString('hex')}`,
      actorEmail: normalizeEmail(actorEmail) || 'system',
      actorRole: String(actorRole || 'system'),
      action,
      entityType,
      entityId,
      details,
      createdAt: new Date().toISOString(),
    });
    if (this.store.auditLogs.length > 800) {
      this.store.auditLogs = this.store.auditLogs.slice(0, 800);
    }
    try {
      ecosystemService.recordAudit(actorEmail, `surprise:${action}`, `surprise_${entityType}`, entityId, details);
    } catch {
      // non-blocking
    }
  }

  private getRemainingStock(item: SurpriseCatalogItem): number {
    if (item.stockTotal === null) return Number.MAX_SAFE_INTEGER;
    return Math.max(0, item.stockTotal - item.stockReserved - item.stockUsed);
  }

  public getBudgetSummary() {
    const nowMonth = new Date().toISOString().slice(0, 7);
    const monthEntitlements = this.store.entitlements.filter(
      (e) =>
        e.createdAt.slice(0, 7) === nowMonth &&
        e.status !== 'cancelled' &&
        e.status !== 'rejected'
    );
    const pendingCampaigns = this.store.campaigns.filter((c) => c.status === 'pending_approval');
    const consumedFcfa = monthEntitlements.reduce((s, e) => s + Number(e.unitCostFcfa || 0), 0);
    const reservedFcfa = pendingCampaigns.reduce((s, c) => s + Number(c.estimatedCostFcfa || 0), 0);
    const globalCap = Math.max(0, Number(this.store.budget.globalMonthlyBudgetFcfa || 0));
    const remainingFcfa = Math.max(0, globalCap - consumedFcfa - reservedFcfa);

    return {
      month: nowMonth,
      globalMonthlyBudgetFcfa: globalCap,
      consumedFcfa,
      reservedFcfa,
      remainingFcfa,
      eventBudgetsFcfa: { ...(this.store.budget.eventBudgetsFcfa || {}) },
      updatedBy: this.store.budget.updatedBy,
      updatedAt: this.store.budget.updatedAt,
    };
  }

  public updateBudgetConfig(params: {
    actorEmail: string;
    actorRole: string;
    globalMonthlyBudgetFcfa?: number;
    eventBudgetsFcfa?: Record<string, number>;
  }) {
    assertSuperAdmin(params.actorRole);
    if (typeof params.globalMonthlyBudgetFcfa === 'number') {
      if (!Number.isFinite(params.globalMonthlyBudgetFcfa) || params.globalMonthlyBudgetFcfa < 0) {
        throw new Error('Budget mensuel invalide.');
      }
      this.store.budget.globalMonthlyBudgetFcfa = Math.round(params.globalMonthlyBudgetFcfa);
    }
    if (params.eventBudgetsFcfa && typeof params.eventBudgetsFcfa === 'object') {
      const clean: Record<string, number> = { ...this.store.budget.eventBudgetsFcfa };
      for (const [k, v] of Object.entries(params.eventBudgetsFcfa)) {
        if (Number.isFinite(Number(v)) && Number(v) >= 0) {
          clean[k] = Math.round(Number(v));
        }
      }
      this.store.budget.eventBudgetsFcfa = clean;
    }
    this.store.budget.updatedBy = normalizeEmail(params.actorEmail);
    this.store.budget.updatedAt = new Date().toISOString();
    this.recordAudit(params.actorEmail, params.actorRole, 'update_budget', 'budget', 'global', {
      globalMonthlyBudgetFcfa: this.store.budget.globalMonthlyBudgetFcfa,
    });
    this.persist();
    return this.getBudgetSummary();
  }

  /**
   * Construit le profil analytique réel de chaque membre à partir des données existantes (commandes, billets scannés, points, activité).
   */
  private buildMemberSignals() {
    const accounts = ecosystemService.listAllLoyaltyAccountsForAutomation();
    const users = db.getAllUsers();
    const allOrders = db.getAllOrders();
    const allTickets: any[] = typeof (db as any).getAllTickets === 'function' ? (db as any).getAllTickets() : [];

    const map = new Map<
      string,
      {
        email: string;
        userId?: string;
        name: string;
        createdAt: string | null;
        lastActivityAt: string | null;
        balance: number;
        earned: number;
        confirmedOrdersCount: number;
        totalSpentFcfa: number;
        attendedEventsCount: number;
        referralsCount: number;
        birthDate: string | null;
        marketingConsent: boolean;
        surprisesReceivedCount: number;
        surprisesRedeemedCount: number;
      }
    >();

    for (const u of users) {
      if (!u.email) continue;
      const email = normalizeEmail(u.email);
      map.set(email, {
        email,
        userId: u.id,
        name: u.name || email.split('@')[0],
        createdAt: u.createdAt || null,
        lastActivityAt: u.createdAt || null,
        balance: 0,
        earned: 0,
        confirmedOrdersCount: 0,
        totalSpentFcfa: 0,
        attendedEventsCount: 0,
        referralsCount: 0,
        birthDate: null,
        marketingConsent: true,
        surprisesReceivedCount: 0,
        surprisesRedeemedCount: 0,
      });
    }

    for (const a of accounts) {
      const email = normalizeEmail(a.email);
      const existing = map.get(email);
      const base = existing || {
        email,
        userId: a.userId,
        name: a.name || email.split('@')[0],
        createdAt: a.createdAt || null,
        lastActivityAt: a.lastActivityAt || null,
        balance: 0,
        earned: 0,
        confirmedOrdersCount: 0,
        totalSpentFcfa: 0,
        attendedEventsCount: 0,
        referralsCount: 0,
        birthDate: null,
        marketingConsent: true,
        surprisesReceivedCount: 0,
        surprisesRedeemedCount: 0,
      };
      base.balance = a.balance;
      base.earned = a.earned;
      base.attendedEventsCount = Math.max(base.attendedEventsCount, a.attendanceCount || 0);
      base.referralsCount = a.validatedReferralsCount || 0;
      base.birthDate = a.birthDate || null;
      base.marketingConsent = a.notificationPreferences?.clubAndBenefits !== false;
      if (a.lastActivityAt && (!base.lastActivityAt || a.lastActivityAt > base.lastActivityAt)) {
        base.lastActivityAt = a.lastActivityAt;
      }
      map.set(email, base);
    }

    for (const o of allOrders) {
      if (!o.customerEmail) continue;
      const email = normalizeEmail(o.customerEmail);
      const entry = map.get(email);
      if (!entry) continue;
      if (o.paymentStatus === 'completed') {
        entry.confirmedOrdersCount += 1;
        entry.totalSpentFcfa += Number(o.totalAmount || 0);
        if (!entry.lastActivityAt || o.createdAt > entry.lastActivityAt) {
          entry.lastActivityAt = o.createdAt;
        }
      }
    }

    // Real attendance counted strictly from scanned/used QR tickets
    const scannedByEmail = new Map<string, number>();
    for (const t of allTickets) {
      const email = normalizeEmail(t.holderEmail || '');
      if (!email) continue;
      if (t.status === 'used' || t.status === 'scanned' || t.scannedAt) {
        scannedByEmail.set(email, (scannedByEmail.get(email) || 0) + 1);
      }
    }
    for (const [email, count] of scannedByEmail.entries()) {
      const entry = map.get(email);
      if (entry) entry.attendedEventsCount = Math.max(entry.attendedEventsCount, count);
    }

    for (const ent of this.store.entitlements) {
      const entry = map.get(ent.memberEmail);
      if (!entry) continue;
      if (ent.status !== 'cancelled' && ent.status !== 'rejected') {
        entry.surprisesReceivedCount += 1;
      }
      if (ent.status === 'redeemed' || ent.status === 'partially_used') {
        entry.surprisesRedeemedCount += 1;
      }
    }

    return Array.from(map.values());
  }

  // --- CATALOG MANAGEMENT ---
  public createCatalogItem(params: {
    actorEmail: string;
    actorRole: string;
    title: string;
    description?: string;
    category: SurpriseCategory;
    rewardKind: SurpriseRewardKind;
    costCategory: SurpriseCostCategory;
    unitEstimatedCostFcfa?: number;
    stockTotal?: number | null;
    maxUsesPerEntitlement?: number;
    validityDays?: number;
    requiresAdminApproval?: boolean;
    conditionsText?: string;
    usageInstructions?: string;
    linkedEventId?: string | null;
    linkedTicketCategoryId?: string | null;
    isMysteryCompatible?: boolean;
  }): SurpriseCatalogItem {
    assertSuperAdmin(params.actorRole);
    const title = String(params.title || '').trim();
    if (!title) throw new Error('Le titre de la surprise est obligatoire.');

    const isHighImpact = HIGH_IMPACT_COST_CATEGORIES.has(params.costCategory);
    const requiresAdminApproval = isHighImpact ? true : Boolean(params.requiresAdminApproval);
    const stockTotal =
      params.stockTotal === null || params.stockTotal === undefined || params.stockTotal === ('' as any)
        ? null
        : Math.max(0, Math.round(Number(params.stockTotal)));
    if (isHighImpact && stockTotal === null) {
      throw new Error('Un stock maximum réel est obligatoire pour une surprise physique, événementielle ou à impact commercial.');
    }

    const now = new Date().toISOString();
    const item: SurpriseCatalogItem = {
      id: `surp_cat_${crypto.randomBytes(5).toString('hex')}`,
      code: `SURP-${params.category.slice(0, 3).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
      title,
      description: String(params.description || '').trim(),
      category: params.category,
      rewardKind: params.rewardKind,
      costCategory: params.costCategory,
      unitEstimatedCostFcfa: Math.max(0, Math.round(Number(params.unitEstimatedCostFcfa || 0))),
      stockTotal,
      stockReserved: 0,
      stockUsed: 0,
      maxUsesPerEntitlement: Math.max(1, Math.round(Number(params.maxUsesPerEntitlement || 1))),
      validityDays: Math.max(1, Math.round(Number(params.validityDays || 30))),
      requiresAdminApproval,
      conditionsText: String(params.conditionsText || 'Personnel et non cessible. Soumis aux conditions LUMARÉEL.').trim(),
      usageInstructions: String(params.usageInstructions || 'Consultez votre espace Membre > Mes surprises pour activer cet avantage.').trim(),
      linkedEventId: params.linkedEventId || null,
      linkedTicketCategoryId: params.linkedTicketCategoryId || null,
      isMysteryCompatible: params.isMysteryCompatible !== false,
      isActive: true,
      createdBy: normalizeEmail(params.actorEmail),
      createdAt: now,
      updatedAt: now,
    };

    this.store.catalog.unshift(item);
    this.recordAudit(params.actorEmail, params.actorRole, 'create_catalog_item', 'catalog', item.id, {
      code: item.code,
      title: item.title,
      costCategory: item.costCategory,
      stockTotal: item.stockTotal,
    });
    this.persist();
    return item;
  }

  public updateCatalogItem(params: {
    id: string;
    actorEmail: string;
    actorRole: string;
    patch: Partial<Pick<
      SurpriseCatalogItem,
      | 'title'
      | 'description'
      | 'unitEstimatedCostFcfa'
      | 'stockTotal'
      | 'validityDays'
      | 'conditionsText'
      | 'usageInstructions'
      | 'isActive'
      | 'isMysteryCompatible'
      | 'linkedEventId'
      | 'linkedTicketCategoryId'
    >>;
  }): SurpriseCatalogItem {
    assertSuperAdmin(params.actorRole);
    const item = this.store.catalog.find((c) => c.id === params.id);
    if (!item) throw new Error('Surprise catalogue introuvable.');

    if (params.patch.stockTotal !== undefined && params.patch.stockTotal !== null) {
      const nextStock = Math.max(0, Math.round(Number(params.patch.stockTotal)));
      if (nextStock < item.stockReserved + item.stockUsed) {
        throw new Error(
          `Stock total (${nextStock}) inférieur au stock déjà réservé/consommé (${item.stockReserved + item.stockUsed}).`
        );
      }
      item.stockTotal = nextStock;
    }
    if (params.patch.title !== undefined) item.title = String(params.patch.title).trim() || item.title;
    if (params.patch.description !== undefined) item.description = String(params.patch.description).trim();
    if (params.patch.unitEstimatedCostFcfa !== undefined) {
      item.unitEstimatedCostFcfa = Math.max(0, Math.round(Number(params.patch.unitEstimatedCostFcfa)));
    }
    if (params.patch.validityDays !== undefined) {
      item.validityDays = Math.max(1, Math.round(Number(params.patch.validityDays)));
    }
    if (params.patch.conditionsText !== undefined) item.conditionsText = String(params.patch.conditionsText).trim();
    if (params.patch.usageInstructions !== undefined) item.usageInstructions = String(params.patch.usageInstructions).trim();
    if (typeof params.patch.isActive === 'boolean') item.isActive = params.patch.isActive;
    if (typeof params.patch.isMysteryCompatible === 'boolean') item.isMysteryCompatible = params.patch.isMysteryCompatible;
    if (params.patch.linkedEventId !== undefined) item.linkedEventId = params.patch.linkedEventId;
    if (params.patch.linkedTicketCategoryId !== undefined) item.linkedTicketCategoryId = params.patch.linkedTicketCategoryId;

    item.updatedAt = new Date().toISOString();
    this.recordAudit(params.actorEmail, params.actorRole, 'update_catalog_item', 'catalog', item.id, params.patch as Record<string, unknown>);
    this.persist();
    return item;
  }

  // --- RULES ENGINE ---
  public createRule(params: {
    actorEmail: string;
    actorRole: string;
    name: string;
    description?: string;
    surpriseId: string;
    triggerType: SurpriseRule['triggerType'];
    conditions: SurpriseRule['conditions'];
    autoAssign: boolean;
    requiresApproval?: boolean;
    cooldownDays?: number;
    maxPerMember?: number;
    maxBeneficiaries?: number | null;
    isMysteryDelivery?: boolean;
  }): SurpriseRule {
    assertSuperAdmin(params.actorRole);
    const catalogItem = this.store.catalog.find((c) => c.id === params.surpriseId && c.isActive);
    if (!catalogItem) throw new Error('Surprise catalogue introuvable ou inactive.');

    const mustApprove = catalogItem.requiresAdminApproval || HIGH_IMPACT_COST_CATEGORIES.has(catalogItem.costCategory);
    if (params.autoAssign && (mustApprove || params.requiresApproval)) {
      throw new Error(
        'Sécurité financière : une surprise à impact élevé ou soumise à validation administrative ne peut pas être configurée en attribution automatique directe.'
      );
    }

    const now = new Date().toISOString();
    const rule: SurpriseRule = {
      id: `srule_${crypto.randomBytes(5).toString('hex')}`,
      code: `RULE-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      name: String(params.name || '').trim() || `Règle ${catalogItem.title}`,
      description: String(params.description || '').trim(),
      surpriseId: catalogItem.id,
      triggerType: params.triggerType,
      conditions: params.conditions || {},
      autoAssign: Boolean(params.autoAssign) && !mustApprove,
      requiresApproval: mustApprove || Boolean(params.requiresApproval),
      cooldownDays: Math.max(0, Math.round(Number(params.cooldownDays ?? 30))),
      maxPerMember: Math.max(1, Math.round(Number(params.maxPerMember ?? 1))),
      maxBeneficiaries:
        params.maxBeneficiaries === null || params.maxBeneficiaries === undefined
          ? null
          : Math.max(1, Math.round(Number(params.maxBeneficiaries))),
      assignedCount: 0,
      isMysteryDelivery: params.isMysteryDelivery !== false,
      isActive: true,
      createdBy: normalizeEmail(params.actorEmail),
      createdAt: now,
      updatedAt: now,
    };

    this.store.rules.unshift(rule);
    this.recordAudit(params.actorEmail, params.actorRole, 'create_rule', 'rule', rule.id, {
      name: rule.name,
      surpriseId: rule.surpriseId,
      autoAssign: rule.autoAssign,
      requiresApproval: rule.requiresApproval,
    });
    this.persist();
    return rule;
  }

  public toggleRule(params: { id: string; isActive: boolean; actorEmail: string; actorRole: string }): SurpriseRule {
    assertSuperAdmin(params.actorRole);
    const rule = this.store.rules.find((r) => r.id === params.id);
    if (!rule) throw new Error('Règle surprise introuvable.');
    rule.isActive = Boolean(params.isActive);
    rule.updatedAt = new Date().toISOString();
    this.recordAudit(params.actorEmail, params.actorRole, 'toggle_rule', 'rule', rule.id, { isActive: rule.isActive });
    this.persist();
    return rule;
  }

  private memberMatchesConditions(
    member: ReturnType<SurpriseEngineService['buildMemberSignals']>[number],
    cond: Record<string, unknown>
  ): boolean {
    const nowMs = Date.now();
    if (typeof cond.minAttendedEvents === 'number' && member.attendedEventsCount < cond.minAttendedEvents) {
      return false;
    }
    if (typeof cond.minConfirmedOrders === 'number' && member.confirmedOrdersCount < cond.minConfirmedOrders) {
      return false;
    }
    if (typeof cond.minPointsBalance === 'number' && member.balance < cond.minPointsBalance) {
      return false;
    }
    if (typeof cond.minSeniorityDays === 'number' && cond.minSeniorityDays > 0) {
      if (!member.createdAt) return false;
      const days = (nowMs - new Date(member.createdAt).getTime()) / 86400000;
      if (days < cond.minSeniorityDays) return false;
    }
    if (typeof cond.inactiveDaysMin === 'number' && cond.inactiveDaysMin > 0) {
      if (!member.lastActivityAt) return false;
      const days = (nowMs - new Date(member.lastActivityAt).getTime()) / 86400000;
      if (days < cond.inactiveDaysMin) return false;
    }
    if (cond.birthdayMonthOnly === true) {
      if (!member.birthDate) return false;
      const currentMonth = new Date().getUTCMonth() + 1;
      const bMonth = Number(String(member.birthDate).slice(5, 7));
      if (bMonth !== currentMonth) return false;
    }
    if (cond.requireConsent === true && !member.marketingConsent) {
      return false;
    }
    return true;
  }

  private memberPassesRuleCooldownAndCap(email: string, rule: SurpriseRule): boolean {
    const clean = normalizeEmail(email);
    const matching = this.store.entitlements.filter(
      (e) =>
        e.memberEmail === clean &&
        (e.ruleId === rule.id || e.surpriseId === rule.surpriseId) &&
        e.status !== 'cancelled' &&
        e.status !== 'rejected'
    );
    if (matching.length >= rule.maxPerMember) return false;
    if (rule.cooldownDays > 0 && matching.length > 0) {
      const latest = matching
        .map((e) => new Date(e.assignedAt).getTime())
        .sort((a, b) => b - a)[0];
      if (Date.now() - latest < rule.cooldownDays * 86400000) return false;
    }
    return true;
  }

  /**
   * Émet réellement un entitlement surprise + exécute les intégrations obligatoires (Billetterie QR, Backstage, Cadeau Physique, Notification).
   */
  private issueEntitlementInternal(params: {
    memberEmail: string;
    catalogItem: SurpriseCatalogItem;
    attributionMode: SurpriseAttributionMode;
    isMystery: boolean;
    assignedBy: string;
    assignedReason: string;
    campaignId?: string | null;
    ruleId?: string | null;
    validityDays?: number;
    conditionsText?: string;
    linkedEventId?: string | null;
    linkedTicketCategoryId?: string | null;
    consumeReservedStock?: boolean;
  }): SurpriseEntitlement {
    const email = normalizeEmail(params.memberEmail);
    if (!email) throw new Error('Email bénéficiaire requis.');

    const item = params.catalogItem;
    if (!item.isActive) {
      throw new Error(`La surprise "${item.title}" n’est plus active.`);
    }

    // Stock guard
    if (item.stockTotal !== null) {
      if (params.consumeReservedStock) {
        if (item.stockReserved > 0) {
          item.stockReserved = Math.max(0, item.stockReserved - 1);
          item.stockUsed += 1;
        } else if (this.getRemainingStock(item) > 0) {
          item.stockUsed += 1;
        } else {
          throw new Error(`Stock épuisé pour la surprise "${item.title}".`);
        }
      } else {
        if (this.getRemainingStock(item) <= 0) {
          throw new Error(`Stock épuisé pour la surprise "${item.title}".`);
        }
        item.stockUsed += 1;
      }
      item.updatedAt = new Date().toISOString();
    }

    // Budget guard (if not already pre-reserved by campaign)
    if (!params.consumeReservedStock && item.unitEstimatedCostFcfa > 0) {
      const budget = this.getBudgetSummary();
      if (item.unitEstimatedCostFcfa > budget.remainingFcfa) {
        // Rollback stock increment
        if (item.stockTotal !== null) item.stockUsed = Math.max(0, item.stockUsed - 1);
        throw new Error(
          `Budget mensuel Surprises insuffisant (${budget.remainingFcfa} FCFA restants pour ${item.unitEstimatedCostFcfa} FCFA requis).`
        );
      }
    }

    // REAL TICKETING INTEGRATION for free_ticket or category_upgrade
    let linkedOrderId: string | null = null;
    let linkedOrderReference: string | null = null;
    let linkedTicketIds: string[] = [];
    let resolvedEventId: string | null = params.linkedEventId || item.linkedEventId || null;

    if (item.rewardKind === 'free_ticket' || item.rewardKind === 'category_upgrade') {
      const targetEvent =
        (resolvedEventId ? db.getEvent(resolvedEventId) : null) ||
        db.getAllEvents().find((e) => e.status === 'published');
      if (targetEvent) {
        resolvedEventId = targetEvent.id;
        const requestedCat = params.linkedTicketCategoryId || item.linkedTicketCategoryId || '';
        const targetCategory =
          (requestedCat && targetEvent.categories.find((c) => c.id === requestedCat)) ||
          (item.rewardKind === 'category_upgrade'
            ? targetEvent.categories.find((c) => /vip|gold|prestige/i.test(c.name) && c.quota - c.sold > 0)
            : null) ||
          targetEvent.categories.find((c) => c.quota - c.sold > 0) ||
          targetEvent.categories[0];

        if (targetCategory) {
          const userRec = db.getUserByEmail(email);
          const grantCode = `SURP-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
          const pendingOrder = db.createPendingOrder({
            customerId: userRec?.id || `surprise_${email}`,
            customerName: userRec?.name || email.split('@')[0],
            customerEmail: email,
            eventId: targetEvent.id,
            categoryId: targetCategory.id,
            quantity: 1,
            paymentProvider: 'loyalty_free_ticket',
            couponPricing: {
              couponId: null,
              couponCode: grantCode,
              discountAmount: targetCategory.price,
              isFreeLoyaltyTicket: true,
            },
          });
          if (pendingOrder.success && pendingOrder.order) {
            const confirmed = db.confirmPaymentAndIssueTickets(
              pendingOrder.order.id,
              `SURPRISE_GRANT_${grantCode}`
            );
            if (confirmed.success && confirmed.order && confirmed.tickets?.length) {
              linkedOrderId = confirmed.order.id;
              linkedOrderReference = confirmed.order.reference;
              linkedTicketIds = confirmed.tickets.map((t) => t.id);
            }
          }
        }
      }
    }

    const now = new Date();
    const validityDays = Math.max(1, Number(params.validityDays || item.validityDays || 30));
    const expiresAt = new Date(now.getTime() + validityDays * 86400000).toISOString();
    const userRec = db.getUserByEmail(email);
    const code = `LMR-SRP-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

    const isPhysical = item.category === 'physical' || item.costCategory === 'physical_inventory';
    const entitlement: SurpriseEntitlement = {
      id: `sent_${crypto.randomBytes(6).toString('hex')}`,
      entitlementCode: code,
      memberEmail: email,
      memberUserId: userRec?.id,
      surpriseId: item.id,
      surpriseTitle: item.title,
      surpriseDescription: item.description,
      category: params.isMystery ? 'mystery' : item.category,
      rewardKind: item.rewardKind,
      costCategory: item.costCategory,
      attributionMode: params.attributionMode,
      campaignId: params.campaignId || null,
      ruleId: params.ruleId || null,
      status: params.isMystery ? 'assigned' : 'revealed',
      isMystery: Boolean(params.isMystery),
      mysteryTeaserTitle: 'Quelque chose vous attend.',
      mysteryRevealed: !params.isMystery,
      maxUses: Math.max(1, item.maxUsesPerEntitlement || 1),
      remainingUses: Math.max(1, item.maxUsesPerEntitlement || 1),
      unitCostFcfa: item.unitEstimatedCostFcfa,
      conditionsText: params.conditionsText || item.conditionsText,
      usageInstructions: item.usageInstructions,
      linkedEventId: resolvedEventId,
      linkedOrderId,
      linkedOrderReference,
      linkedTicketIds,
      physicalStatus: isPhysical ? 'reserved' : null,
      physicalDeliveryNote: isPhysical ? 'Cadeau réservé en inventaire LUMARÉEL.' : null,
      physicalDeliveredBy: null,
      physicalDeliveredAt: null,
      assignedBy: normalizeEmail(params.assignedBy),
      assignedReason: params.assignedReason,
      assignedAt: now.toISOString(),
      revealedAt: params.isMystery ? null : now.toISOString(),
      redeemedAt: null,
      expiresAt,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };

    this.store.entitlements.unshift(entitlement);

    // Send real member notification via ecosystemService
    try {
      ecosystemService.pushNotification({
        email,
        type: 'surprise',
        title: params.isMystery ? 'Quelque chose vous attend.' : `Nouvelle surprise : ${item.title}`,
        body: params.isMystery
          ? 'LUMARÉEL a déposé une surprise dans votre espace membre. Venez la découvrir.'
          : `${item.title} est disponible dans votre espace Membre > Mes surprises.`,
        linkPage: 'rewards',
        dedupKey: `surprise_assigned:${entitlement.id}`,
      });
    } catch {
      // non-blocking
    }

    return entitlement;
  }

  // --- MECHANISM 1: AUTOMATIC DETECTION & ATTRIBUTION ---
  public runAutomaticDetection(params: { actorEmail: string; actorRole: string }) {
    assertSuperAdmin(params.actorRole);
    const members = this.buildMemberSignals();
    const activeRules = this.store.rules.filter((r) => r.isActive);

    const autoAssigned: SurpriseEntitlement[] = [];
    const proposedCampaigns: SurpriseCampaign[] = [];
    const skippedReasons: Array<{ ruleId: string; reason: string }> = [];

    for (const rule of activeRules) {
      const catalogItem = this.store.catalog.find((c) => c.id === rule.surpriseId && c.isActive);
      if (!catalogItem) {
        skippedReasons.push({ ruleId: rule.id, reason: 'Surprise catalogue inactive ou introuvable.' });
        continue;
      }

      const eligibleMembers = members.filter(
        (m) =>
          this.memberMatchesConditions(m, rule.conditions) &&
          this.memberPassesRuleCooldownAndCap(m.email, rule)
      );

      if (eligibleMembers.length === 0) continue;

      const remainingRuleQuota =
        rule.maxBeneficiaries !== null ? Math.max(0, rule.maxBeneficiaries - rule.assignedCount) : eligibleMembers.length;
      const remainingStock = this.getRemainingStock(catalogItem);
      const maxToProcess = Math.min(eligibleMembers.length, remainingRuleQuota, remainingStock);

      if (maxToProcess <= 0) {
        skippedReasons.push({ ruleId: rule.id, reason: 'Quota règle ou stock épuisé.' });
        continue;
      }

      const selected = eligibleMembers.slice(0, maxToProcess);
      const mustApprove =
        rule.requiresApproval ||
        catalogItem.requiresAdminApproval ||
        HIGH_IMPACT_COST_CATEGORIES.has(catalogItem.costCategory);

      if (rule.autoAssign && !mustApprove) {
        for (const m of selected) {
          const ent = this.issueEntitlementInternal({
            memberEmail: m.email,
            catalogItem,
            attributionMode: 'automatic',
            isMystery: rule.isMysteryDelivery,
            assignedBy: params.actorEmail,
            assignedReason: `Règle automatique : ${rule.name}`,
            ruleId: rule.id,
          });
          autoAssigned.push(ent);
          rule.assignedCount += 1;
        }
        rule.updatedAt = new Date().toISOString();
      } else {
        // High-impact or requiresApproval -> create a pending_approval campaign (NEVER auto-execute!)
        const camp = this.createTargetedCampaign({
          actorEmail: params.actorEmail,
          actorRole: params.actorRole,
          title: `[Auto-détection] ${rule.name}`,
          description: `Proposition générée par la règle "${rule.name}" (${selected.length} membre(s) éligible(s)). Validation administrative requise.`,
          surpriseId: catalogItem.id,
          isMystery: rule.isMysteryDelivery,
          criteria: { ruleId: rule.id, ...rule.conditions },
          explicitEmails: selected.map((m) => m.email),
          forceRequireApproval: true,
        });
        proposedCampaigns.push(camp);
      }
    }

    this.recordAudit(params.actorEmail, params.actorRole, 'run_automatic_detection', 'rule', 'batch', {
      autoAssignedCount: autoAssigned.length,
      proposedCampaignsCount: proposedCampaigns.length,
    });
    this.persist();

    return {
      autoAssigned,
      proposedCampaigns,
      skippedReasons,
    };
  }

  // --- MECHANISM 2: TARGETED CAMPAIGN ---
  public createTargetedCampaign(params: {
    actorEmail: string;
    actorRole: string;
    title: string;
    description?: string;
    surpriseId: string;
    isMystery?: boolean;
    criteria?: Record<string, unknown>;
    explicitEmails?: string[];
    budgetCapFcfa?: number;
    validityDays?: number;
    conditionsText?: string;
    forceRequireApproval?: boolean;
  }): SurpriseCampaign {
    assertSuperAdmin(params.actorRole);
    const catalogItem = this.store.catalog.find((c) => c.id === params.surpriseId && c.isActive);
    if (!catalogItem) throw new Error('Surprise catalogue introuvable ou inactive.');

    const members = this.buildMemberSignals();
    let eligibleEmails: string[];
    if (Array.isArray(params.explicitEmails) && params.explicitEmails.length > 0) {
      eligibleEmails = Array.from(new Set(params.explicitEmails.map((e) => normalizeEmail(e)).filter(Boolean)));
    } else {
      eligibleEmails = members
        .filter((m) => this.memberMatchesConditions(m, params.criteria || {}))
        .map((m) => m.email);
    }

    if (eligibleEmails.length === 0) {
      throw new Error('Aucun membre éligible ne correspond aux critères de cette campagne ciblée.');
    }

    const remainingStock = this.getRemainingStock(catalogItem);
    if (eligibleEmails.length > remainingStock) {
      throw new Error(
        `Stock insuffisant pour "${catalogItem.title}" : ${remainingStock} disponible(s) pour ${eligibleEmails.length} bénéficiaire(s) ciblé(s).`
      );
    }

    const estimatedCostFcfa = eligibleEmails.length * catalogItem.unitEstimatedCostFcfa;
    const budget = this.getBudgetSummary();
    if (estimatedCostFcfa > budget.remainingFcfa) {
      throw new Error(
        `Budget Surprises dépassé : coût estimé ${estimatedCostFcfa} FCFA > budget disponible ${budget.remainingFcfa} FCFA.`
      );
    }

    const budgetCapFcfa =
      typeof params.budgetCapFcfa === 'number' && params.budgetCapFcfa >= 0
        ? Math.round(params.budgetCapFcfa)
        : estimatedCostFcfa;
    if (estimatedCostFcfa > budgetCapFcfa && budgetCapFcfa > 0) {
      throw new Error(`Le coût estimé (${estimatedCostFcfa} FCFA) dépasse le plafond de campagne (${budgetCapFcfa} FCFA).`);
    }

    // Reserve stock immediately while pending approval
    if (catalogItem.stockTotal !== null) {
      catalogItem.stockReserved += eligibleEmails.length;
      catalogItem.updatedAt = new Date().toISOString();
    }

    const requiresApproval =
      Boolean(params.forceRequireApproval) ||
      catalogItem.requiresAdminApproval ||
      HIGH_IMPACT_COST_CATEGORIES.has(catalogItem.costCategory) ||
      estimatedCostFcfa > 0 ||
      eligibleEmails.length > 10;

    const now = new Date().toISOString();
    const campaign: SurpriseCampaign = {
      id: `scamp_${crypto.randomBytes(6).toString('hex')}`,
      code: `SCMP-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      title: String(params.title || '').trim() || `Campagne ciblée — ${catalogItem.title}`,
      description: String(params.description || '').trim(),
      attributionMode: 'targeted',
      surpriseId: catalogItem.id,
      isMystery: params.isMystery !== false,
      status: requiresApproval ? 'pending_approval' : 'approved',
      criteria: params.criteria || {},
      eligibleEmailsSnapshot: eligibleEmails,
      selectedEmails: eligibleEmails,
      targetBeneficiariesCount: eligibleEmails.length,
      budgetCapFcfa,
      estimatedCostFcfa,
      realCostFcfa: 0,
      requiresApproval,
      legalVerificationRequired: false,
      legalVerifiedBy: null,
      legalVerifiedAt: null,
      drawSeedHash: null,
      eligibilitySnapshotHash: crypto
        .createHash('sha256')
        .update(JSON.stringify([...eligibleEmails].sort()))
        .digest('hex'),
      drawLockedAt: null,
      validityDays: Math.max(1, Number(params.validityDays || catalogItem.validityDays)),
      conditionsText: String(params.conditionsText || catalogItem.conditionsText).trim(),
      createdBy: normalizeEmail(params.actorEmail),
      decidedBy: requiresApproval ? null : normalizeEmail(params.actorEmail),
      decidedAt: requiresApproval ? null : now,
      decisionNote: requiresApproval ? null : 'Auto-approuvé (catégorie digitale sans coût financier)',
      executedAt: null,
      createdAt: now,
      updatedAt: now,
    };

    this.store.campaigns.unshift(campaign);
    this.recordAudit(params.actorEmail, params.actorRole, 'create_targeted_campaign', 'campaign', campaign.id, {
      code: campaign.code,
      beneficiaries: eligibleEmails.length,
      estimatedCostFcfa,
      requiresApproval,
    });

    // If zero-cost low-impact and approval not required, execute immediately
    if (!requiresApproval) {
      this.executeApprovedCampaignInternal(campaign, params.actorEmail, params.actorRole);
    }

    this.persist();
    return campaign;
  }

  // --- MECHANISM 3: CRYPTOGRAPHIC RANDOM DRAW ---
  public createRandomDrawCampaign(params: {
    actorEmail: string;
    actorRole: string;
    title: string;
    description?: string;
    surpriseId: string;
    targetBeneficiariesCount: number;
    isMystery?: boolean;
    criteria?: Record<string, unknown>;
    explicitEligibleEmails?: string[];
    legalVerificationRequired?: boolean;
    validityDays?: number;
    conditionsText?: string;
  }): SurpriseCampaign {
    assertSuperAdmin(params.actorRole);
    const catalogItem = this.store.catalog.find((c) => c.id === params.surpriseId && c.isActive);
    if (!catalogItem) throw new Error('Surprise catalogue introuvable ou inactive.');

    const lockedCount = Math.round(Number(params.targetBeneficiariesCount || 0));
    if (!Number.isFinite(lockedCount) || lockedCount <= 0) {
      throw new Error('Le nombre de gagnants doit être défini et verrouillé avant le tirage (> 0).');
    }

    const members = this.buildMemberSignals();
    let eligiblePool: string[];
    if (Array.isArray(params.explicitEligibleEmails) && params.explicitEligibleEmails.length > 0) {
      eligiblePool = Array.from(
        new Set(params.explicitEligibleEmails.map((e) => normalizeEmail(e)).filter(Boolean))
      ).sort();
    } else {
      eligiblePool = Array.from(
        new Set(
          members
            .filter((m) => this.memberMatchesConditions(m, params.criteria || {}))
            .map((m) => m.email)
        )
      ).sort();
    }

    if (eligiblePool.length < lockedCount) {
      throw new Error(
        `Pool éligible insuffisant (${eligiblePool.length} membres éligibles pour ${lockedCount} gagnants demandés).`
      );
    }

    const remainingStock = this.getRemainingStock(catalogItem);
    if (lockedCount > remainingStock) {
      throw new Error(`Stock insuffisant : ${remainingStock} disponible(s) pour ${lockedCount} gagnant(s).`);
    }

    const estimatedCostFcfa = lockedCount * catalogItem.unitEstimatedCostFcfa;
    const budget = this.getBudgetSummary();
    if (estimatedCostFcfa > budget.remainingFcfa) {
      throw new Error(
        `Budget Surprises dépassé : ${estimatedCostFcfa} FCFA requis pour ${budget.remainingFcfa} FCFA disponibles.`
      );
    }

    // Cryptographically unbiased server-side Fisher-Yates shuffle using crypto.randomInt
    const poolCopy = [...eligiblePool];
    const entropyBytes = crypto.randomBytes(32);
    for (let i = poolCopy.length - 1; i > 0; i--) {
      const j = crypto.randomInt(0, i + 1);
      const tmp = poolCopy[i];
      poolCopy[i] = poolCopy[j];
      poolCopy[j] = tmp;
    }
    const winners = poolCopy.slice(0, lockedCount);

    // Guarantee zero duplicates
    if (new Set(winners).size !== winners.length) {
      throw new Error('Erreur interne d’unicité du tirage aléatoire.');
    }

    const eligibilitySnapshotHash = crypto
      .createHash('sha256')
      .update(JSON.stringify({ pool: eligiblePool, lockedCount, surpriseId: catalogItem.id }))
      .digest('hex');

    const now = new Date().toISOString();
    const drawSeedHash = crypto
      .createHash('sha256')
      .update(
        JSON.stringify({
          entropy: entropyBytes.toString('hex'),
          eligibilitySnapshotHash,
          winners,
          drawnAt: now,
        })
      )
      .digest('hex');

    // Reserve stock for winners until admin validates & distributes
    if (catalogItem.stockTotal !== null) {
      catalogItem.stockReserved += lockedCount;
      catalogItem.updatedAt = now;
    }

    const campaign: SurpriseCampaign = {
      id: `scamp_${crypto.randomBytes(6).toString('hex')}`,
      code: `DRAW-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      title: String(params.title || '').trim() || `Tirage aléatoire — ${catalogItem.title}`,
      description: String(params.description || '').trim(),
      attributionMode: 'random',
      surpriseId: catalogItem.id,
      isMystery: params.isMystery !== false,
      status: 'pending_approval', // Random draws always go through admin verification before distribution
      criteria: params.criteria || {},
      eligibleEmailsSnapshot: eligiblePool,
      selectedEmails: winners,
      targetBeneficiariesCount: lockedCount,
      budgetCapFcfa: estimatedCostFcfa,
      estimatedCostFcfa,
      realCostFcfa: 0,
      requiresApproval: true,
      legalVerificationRequired: Boolean(params.legalVerificationRequired),
      legalVerifiedBy: null,
      legalVerifiedAt: null,
      drawSeedHash,
      eligibilitySnapshotHash,
      drawLockedAt: now,
      validityDays: Math.max(1, Number(params.validityDays || catalogItem.validityDays)),
      conditionsText: String(params.conditionsText || catalogItem.conditionsText).trim(),
      createdBy: normalizeEmail(params.actorEmail),
      decidedBy: null,
      decidedAt: null,
      decisionNote: null,
      executedAt: null,
      createdAt: now,
      updatedAt: now,
    };

    this.store.campaigns.unshift(campaign);
    this.recordAudit(params.actorEmail, params.actorRole, 'create_random_draw', 'campaign', campaign.id, {
      code: campaign.code,
      eligiblePoolCount: eligiblePool.length,
      lockedWinnersCount: lockedCount,
      drawSeedHash,
      eligibilitySnapshotHash,
      legalVerificationRequired: campaign.legalVerificationRequired,
    });
    this.persist();
    return campaign;
  }

  public verifyRandomDrawLegality(params: {
    campaignId: string;
    actorEmail: string;
    actorRole: string;
    note?: string;
  }): SurpriseCampaign {
    assertSuperAdmin(params.actorRole);
    const camp = this.store.campaigns.find((c) => c.id === params.campaignId);
    if (!camp) throw new Error('Campagne de tirage introuvable.');
    camp.legalVerifiedBy = normalizeEmail(params.actorEmail);
    camp.legalVerifiedAt = new Date().toISOString();
    camp.updatedAt = camp.legalVerifiedAt;
    this.recordAudit(params.actorEmail, params.actorRole, 'verify_random_draw_legality', 'campaign', camp.id, {
      note: params.note || 'Conformité légale validée',
    });
    this.persist();
    return camp;
  }

  // --- ADMIN CAMPAIGN APPROVAL / REJECTION ---
  private executeApprovedCampaignInternal(campaign: SurpriseCampaign, actorEmail: string, actorRole: string) {
    if (campaign.executedAt) return [];
    const catalogItem = this.store.catalog.find((c) => c.id === campaign.surpriseId);
    if (!catalogItem) throw new Error('Surprise catalogue introuvable.');

    const issued: SurpriseEntitlement[] = [];
    for (const email of campaign.selectedEmails) {
      const ent = this.issueEntitlementInternal({
        memberEmail: email,
        catalogItem,
        attributionMode: campaign.attributionMode,
        isMystery: campaign.isMystery,
        assignedBy: actorEmail,
        assignedReason: `Campagne validée ${campaign.code} : ${campaign.title}`,
        campaignId: campaign.id,
        validityDays: campaign.validityDays,
        conditionsText: campaign.conditionsText,
        consumeReservedStock: true,
      });
      issued.push(ent);
    }

    campaign.realCostFcfa = issued.reduce((s, e) => s + e.unitCostFcfa, 0);
    campaign.status = 'executed';
    campaign.executedAt = new Date().toISOString();
    campaign.updatedAt = campaign.executedAt;

    this.recordAudit(actorEmail, actorRole, 'execute_campaign', 'campaign', campaign.id, {
      code: campaign.code,
      issuedCount: issued.length,
      realCostFcfa: campaign.realCostFcfa,
    });
    return issued;
  }

  public decideCampaign(params: {
    campaignId: string;
    decision: 'approved' | 'rejected';
    actorEmail: string;
    actorRole: string;
    note: string;
  }) {
    assertSuperAdmin(params.actorRole);
    const cleanNote = String(params.note || '').trim();
    if (!cleanNote) throw new Error('Un motif administratif est requis pour valider ou refuser une campagne.');

    const campaign = this.store.campaigns.find((c) => c.id === params.campaignId);
    if (!campaign) throw new Error('Campagne introuvable.');
    if (campaign.status !== 'pending_approval') {
      throw new Error(`Cette campagne ne peut plus être décidée (statut actuel : ${campaign.status}).`);
    }

    if (
      params.decision === 'approved' &&
      campaign.legalVerificationRequired &&
      !campaign.legalVerifiedAt
    ) {
      throw new Error('Vérification légale obligatoire avant d’approuver et distribuer ce tirage aléatoire.');
    }

    const now = new Date().toISOString();
    campaign.decidedBy = normalizeEmail(params.actorEmail);
    campaign.decidedAt = now;
    campaign.decisionNote = cleanNote;
    campaign.updatedAt = now;

    if (params.decision === 'rejected') {
      campaign.status = 'rejected';
      // Release reserved stock
      const catalogItem = this.store.catalog.find((c) => c.id === campaign.surpriseId);
      if (catalogItem && catalogItem.stockTotal !== null) {
        catalogItem.stockReserved = Math.max(0, catalogItem.stockReserved - campaign.selectedEmails.length);
        catalogItem.updatedAt = now;
      }
      this.recordAudit(params.actorEmail, params.actorRole, 'reject_campaign', 'campaign', campaign.id, {
        code: campaign.code,
        note: cleanNote,
      });
      this.persist();
      return { campaign, issuedEntitlements: [] };
    }

    campaign.status = 'approved';
    const issuedEntitlements = this.executeApprovedCampaignInternal(campaign, params.actorEmail, params.actorRole);
    this.persist();
    return { campaign, issuedEntitlements };
  }

  // --- MECHANISM 4: MANUAL ATTRIBUTION ---
  public assignManualSurprise(params: {
    actorEmail: string;
    actorRole: string;
    memberEmails: string[];
    surpriseId: string;
    reason: string;
    isMystery?: boolean;
    validityDays?: number;
    conditionsText?: string;
    linkedEventId?: string | null;
    linkedTicketCategoryId?: string | null;
  }): SurpriseEntitlement[] {
    assertSuperAdmin(params.actorRole);
    const cleanReason = String(params.reason || '').trim();
    if (!cleanReason) {
      throw new Error('Un motif explicite est obligatoire pour toute attribution manuelle.');
    }
    const cleanEmails = Array.from(
      new Set((params.memberEmails || []).map((e) => normalizeEmail(e)).filter(Boolean))
    );
    if (cleanEmails.length === 0) {
      throw new Error('Sélectionnez au moins un membre bénéficiaire.');
    }

    const catalogItem = this.store.catalog.find((c) => c.id === params.surpriseId && c.isActive);
    if (!catalogItem) throw new Error('Surprise catalogue introuvable ou inactive.');

    const remainingStock = this.getRemainingStock(catalogItem);
    if (cleanEmails.length > remainingStock) {
      throw new Error(`Stock insuffisant : ${remainingStock} disponible(s) pour ${cleanEmails.length} membre(s).`);
    }

    const totalCost = cleanEmails.length * catalogItem.unitEstimatedCostFcfa;
    const budget = this.getBudgetSummary();
    if (totalCost > budget.remainingFcfa) {
      throw new Error(`Budget mensuel insuffisant : ${totalCost} FCFA requis pour ${budget.remainingFcfa} FCFA restants.`);
    }

    const issued: SurpriseEntitlement[] = [];
    for (const email of cleanEmails) {
      const ent = this.issueEntitlementInternal({
        memberEmail: email,
        catalogItem,
        attributionMode: 'manual',
        isMystery: params.isMystery !== false,
        assignedBy: params.actorEmail,
        assignedReason: cleanReason,
        validityDays: params.validityDays,
        conditionsText: params.conditionsText,
        linkedEventId: params.linkedEventId,
        linkedTicketCategoryId: params.linkedTicketCategoryId,
      });
      issued.push(ent);
    }

    this.recordAudit(params.actorEmail, params.actorRole, 'manual_assign_surprise', 'entitlement', issued[0]?.id || 'batch', {
      surpriseId: catalogItem.id,
      recipientsCount: issued.length,
      reason: cleanReason,
      totalCostFcfa: totalCost,
    });
    this.persist();
    return issued;
  }

  // --- MEMBER LIFECYCLE: EXPIRY, REVEAL, ATOMIC REDEEM ---
  public expireOverdueSurprises(): number {
    const nowMs = Date.now();
    let expiredCount = 0;
    for (const ent of this.store.entitlements) {
      if (
        ent.expiresAt &&
        new Date(ent.expiresAt).getTime() < nowMs &&
        ['assigned', 'revealed', 'reserved', 'partially_used'].includes(ent.status)
      ) {
        ent.status = 'expired';
        ent.updatedAt = new Date().toISOString();
        expiredCount += 1;
      }
    }
    if (expiredCount > 0) this.persist();
    return expiredCount;
  }

  public getMemberSurprises(memberEmail: string) {
    this.expireOverdueSurprises();
    const email = normalizeEmail(memberEmail);
    const list = this.store.entitlements
      .filter((e) => e.memberEmail === email)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    // Strictly mask unrevealed mystery reward details until genuinely revealed via POST /reveal
    return list.map((ent) => {
      if (ent.isMystery && !ent.mysteryRevealed && ent.status === 'assigned') {
        return {
          id: ent.id,
          entitlementCode: null,
          status: ent.status,
          isMystery: true,
          mysteryRevealed: false,
          mysteryTeaserTitle: ent.mysteryTeaserTitle || 'Quelque chose vous attend.',
          surpriseTitle: 'Surprise mystère',
          surpriseDescription: 'Une attention offerte par LUMARÉEL vous attend. Cliquez pour découvrir votre surprise.',
          category: 'mystery' as SurpriseCategory,
          rewardKind: null,
          conditionsText: null,
          usageInstructions: null,
          maxUses: ent.maxUses,
          remainingUses: ent.remainingUses,
          linkedOrderId: null,
          linkedOrderReference: null,
          linkedTicketIds: [],
          physicalStatus: null,
          assignedAt: ent.assignedAt,
          revealedAt: null,
          redeemedAt: null,
          expiresAt: ent.expiresAt,
        };
      }
      return {
        id: ent.id,
        entitlementCode: ent.entitlementCode,
        status: ent.status,
        isMystery: ent.isMystery,
        mysteryRevealed: ent.mysteryRevealed,
        mysteryTeaserTitle: ent.mysteryTeaserTitle,
        surpriseTitle: ent.surpriseTitle,
        surpriseDescription: ent.surpriseDescription,
        category: ent.category,
        rewardKind: ent.rewardKind,
        conditionsText: ent.conditionsText,
        usageInstructions: ent.usageInstructions,
        maxUses: ent.maxUses,
        remainingUses: ent.remainingUses,
        linkedOrderId: ent.linkedOrderId,
        linkedOrderReference: ent.linkedOrderReference,
        linkedTicketIds: ent.linkedTicketIds,
        physicalStatus: ent.physicalStatus,
        assignedAt: ent.assignedAt,
        revealedAt: ent.revealedAt,
        redeemedAt: ent.redeemedAt,
        expiresAt: ent.expiresAt,
      };
    });
  }

  public revealMemberSurprise(params: { entitlementId: string; memberEmail: string }): SurpriseEntitlement {
    this.expireOverdueSurprises();
    const email = normalizeEmail(params.memberEmail);
    const ent = this.store.entitlements.find((e) => e.id === params.entitlementId);
    if (!ent) {
      throw new Error('Surprise introuvable.');
    }
    if (ent.memberEmail !== email) {
      throw new Error('Accès refusé : cette surprise appartient à un autre membre.');
    }
    if (ent.status === 'expired' || (ent.expiresAt && new Date(ent.expiresAt).getTime() < Date.now())) {
      ent.status = 'expired';
      this.persist();
      throw new Error('Cette surprise a expiré et ne peut plus être révélée.');
    }
    if (ent.status === 'cancelled' || ent.status === 'rejected') {
      throw new Error('Cette surprise a été annulée.');
    }
    // Verify real assigned reward exists (never reveal a fake empty reward!)
    if (!ent.surpriseId || !ent.surpriseTitle) {
      throw new Error('Aucun avantage réel n’est rattaché à cette surprise.');
    }

    if (!ent.mysteryRevealed) {
      const now = new Date().toISOString();
      ent.mysteryRevealed = true;
      ent.revealedAt = now;
      if (ent.status === 'assigned') {
        ent.status = 'revealed';
      }
      ent.updatedAt = now;
      this.recordAudit(email, 'member', 'reveal_surprise', 'entitlement', ent.id, {
        entitlementCode: ent.entitlementCode,
        surpriseTitle: ent.surpriseTitle,
      });
      this.persist();
    }

    return ent;
  }

  /**
   * Utilisation atomique d'une surprise (anti-double-utilisation simultanée sur deux appareils).
   */
  public redeemSurprise(params: {
    entitlementId: string;
    actorEmail: string;
    actorRole: string;
    channel?: SurpriseRedemptionRecord['channel'];
    note?: string;
  }) {
    this.expireOverdueSurprises();
    const lockKey = params.entitlementId;
    if (this.inFlightRedemptions.has(lockKey)) {
      throw new Error('Utilisation déjà en cours sur un autre appareil. Veuillez patienter.');
    }
    this.inFlightRedemptions.add(lockKey);

    try {
      const actorEmail = normalizeEmail(params.actorEmail);
      const role = String(params.actorRole || 'member').toLowerCase();
      const ent = this.store.entitlements.find((e) => e.id === params.entitlementId);
      if (!ent) throw new Error('Surprise introuvable.');

      const isStaff = role === 'super_admin' || role === 'admin' || role === 'gate_agent';
      if (!isStaff && ent.memberEmail !== actorEmail) {
        throw new Error('Accès refusé : vous ne pouvez pas utiliser la surprise d’un autre membre.');
      }

      if (ent.expiresAt && new Date(ent.expiresAt).getTime() < Date.now()) {
        ent.status = 'expired';
        this.persist();
        throw new Error('Cette surprise a expiré.');
      }

      if (ent.status === 'redeemed' || ent.remainingUses <= 0) {
        throw new Error('Cette surprise a déjà été entièrement utilisée.');
      }

      if (!['assigned', 'revealed', 'reserved', 'partially_used'].includes(ent.status)) {
        throw new Error(`Cette surprise n’est pas utilisable dans son état actuel (${ent.status}).`);
      }

      const now = new Date().toISOString();
      if (!ent.mysteryRevealed) {
        ent.mysteryRevealed = true;
        ent.revealedAt = now;
      }

      ent.remainingUses = Math.max(0, ent.remainingUses - 1);
      ent.status = ent.remainingUses === 0 ? 'redeemed' : 'partially_used';
      if (ent.remainingUses === 0) {
        ent.redeemedAt = now;
      }
      if (ent.physicalStatus && ent.remainingUses === 0) {
        ent.physicalStatus = 'delivered';
        ent.physicalDeliveredBy = actorEmail;
        ent.physicalDeliveredAt = now;
      }
      ent.updatedAt = now;

      const record: SurpriseRedemptionRecord = {
        id: `sred_${crypto.randomBytes(6).toString('hex')}`,
        entitlementId: ent.id,
        entitlementCode: ent.entitlementCode,
        memberEmail: ent.memberEmail,
        redeemedBy: actorEmail,
        actorRole: role,
        channel: params.channel || (isStaff ? 'gate_access' : 'member_space'),
        note: String(params.note || 'Utilisation validée').trim(),
        createdAt: now,
      };
      this.store.redemptions.unshift(record);

      this.recordAudit(actorEmail, role, 'redeem_surprise', 'redemption', record.id, {
        entitlementId: ent.id,
        entitlementCode: ent.entitlementCode,
        remainingUses: ent.remainingUses,
        status: ent.status,
      });
      this.persist();

      return { entitlement: ent, redemption: record };
    } finally {
      this.inFlightRedemptions.delete(lockKey);
    }
  }

  // --- PHYSICAL GIFT FULFILLMENT & ACCESS CONTROL (GATE AGENT) ---
  public updatePhysicalFulfillment(params: {
    entitlementId: string;
    nextStatus: PhysicalGiftStatus;
    actorEmail: string;
    actorRole: string;
    note?: string;
  }): SurpriseEntitlement {
    assertGateOrAdmin(params.actorRole);
    const ent = this.store.entitlements.find((e) => e.id === params.entitlementId);
    if (!ent) throw new Error('Surprise introuvable.');
    if (!ent.physicalStatus && ent.category !== 'physical' && ent.costCategory !== 'physical_inventory') {
      throw new Error('Cette surprise n’est pas un cadeau physique suivi en inventaire.');
    }

    const allowedTransitions: Record<PhysicalGiftStatus, PhysicalGiftStatus[]> = {
      available: ['reserved', 'cancelled'],
      reserved: ['preparing', 'ready', 'delivered', 'cancelled'],
      preparing: ['ready', 'delivered', 'cancelled'],
      ready: ['delivered', 'cancelled'],
      delivered: [],
      cancelled: [],
    };

    const current: PhysicalGiftStatus = ent.physicalStatus || 'reserved';
    if (current !== params.nextStatus && !allowedTransitions[current].includes(params.nextStatus)) {
      throw new Error(`Transition logistique invalide : ${current} → ${params.nextStatus}.`);
    }

    const now = new Date().toISOString();
    ent.physicalStatus = params.nextStatus;
    if (params.note) ent.physicalDeliveryNote = String(params.note).trim();

    if (params.nextStatus === 'delivered') {
      ent.physicalDeliveredBy = normalizeEmail(params.actorEmail);
      ent.physicalDeliveredAt = now;
      ent.remainingUses = 0;
      ent.status = 'redeemed';
      ent.redeemedAt = now;
    } else if (params.nextStatus === 'cancelled') {
      ent.status = 'cancelled';
      // Return stock to inventory if cancelled before delivery
      const cat = this.store.catalog.find((c) => c.id === ent.surpriseId);
      if (cat && cat.stockTotal !== null && cat.stockUsed > 0) {
        cat.stockUsed -= 1;
        cat.updatedAt = now;
      }
    }

    ent.updatedAt = now;
    this.recordAudit(params.actorEmail, params.actorRole, 'update_physical_fulfillment', 'entitlement', ent.id, {
      previousStatus: current,
      nextStatus: params.nextStatus,
      note: params.note || '',
    });
    this.persist();
    return ent;
  }

  public verifySurpriseByCode(params: { code: string; actorRole: string }) {
    assertGateOrAdmin(params.actorRole);
    this.expireOverdueSurprises();
    const cleanCode = String(params.code || '').trim().toUpperCase();
    const ent = this.store.entitlements.find((e) => e.entitlementCode.toUpperCase() === cleanCode);
    if (!ent) {
      return { valid: false, reason: 'Code surprise introuvable.' };
    }
    const isUsable =
      ['assigned', 'revealed', 'reserved', 'partially_used'].includes(ent.status) &&
      ent.remainingUses > 0 &&
      (!ent.expiresAt || new Date(ent.expiresAt).getTime() >= Date.now());
    return {
      valid: isUsable,
      reason: isUsable ? 'Surprise valide et prête à être vérifiée / remise.' : `Non utilisable (${ent.status}).`,
      entitlement: {
        id: ent.id,
        entitlementCode: ent.entitlementCode,
        memberEmail: ent.memberEmail,
        surpriseTitle: ent.surpriseTitle,
        category: ent.category,
        rewardKind: ent.rewardKind,
        status: ent.status,
        remainingUses: ent.remainingUses,
        physicalStatus: ent.physicalStatus,
        linkedOrderReference: ent.linkedOrderReference,
        expiresAt: ent.expiresAt,
      },
    };
  }

  // --- REAL BACKSTAGE INTEGRATION CHECK ---
  public hasActiveBackstageSurprise(memberEmail: string): boolean {
    this.expireOverdueSurprises();
    const email = normalizeEmail(memberEmail);
    if (!email) return false;
    const nowMs = Date.now();
    return this.store.entitlements.some(
      (e) =>
        e.memberEmail === email &&
        e.rewardKind === 'backstage_access' &&
        ['assigned', 'revealed', 'reserved', 'partially_used', 'redeemed'].includes(e.status) &&
        (!e.expiresAt || new Date(e.expiresAt).getTime() >= nowMs)
    );
  }

  // --- SURPRISE INTELLIGENCE (READ-ONLY ANALYTICS & RECOMMENDATIONS) ---
  public getSurpriseIntelligence(): SurpriseIntelligenceRecommendation[] {
    const members = this.buildMemberSignals();
    const nowMs = Date.now();
    const recs: SurpriseIntelligenceRecommendation[] = [];

    const backstageCat =
      this.store.catalog.find((c) => c.rewardKind === 'backstage_access' && c.isActive) ||
      this.store.catalog[0];
    const vipCat =
      this.store.catalog.find((c) => c.rewardKind === 'category_upgrade' && c.isActive) ||
      this.store.catalog[0];
    const earlyCat =
      this.store.catalog.find((c) => c.rewardKind === 'early_ticketing' && c.isActive) ||
      this.store.catalog[0];

    const loyalMembers = members.filter((m) => m.attendedEventsCount >= 2 || m.confirmedOrdersCount >= 2);
    if (loyalMembers.length > 0 && vipCat) {
      recs.push({
        id: 'intel_loyal_vip',
        kind: 'loyal_members',
        title: 'Récompenser les membres fidèles multi-événements',
        explanation: `${loyalMembers.length} membre(s) cumulent au moins 2 présences ou commandes payées vérifiées et n’ont pas encore atteint leur plafond de surprise.`,
        recommendedSurpriseId: vipCat.id,
        recommendedSurpriseTitle: vipCat.title,
        suggestedMode: 'targeted',
        targetEmails: loyalMembers.map((m) => m.email),
        estimatedQuantity: Math.min(loyalMembers.length, this.getRemainingStock(vipCat)),
        estimatedCostFcfa: Math.min(loyalMembers.length, this.getRemainingStock(vipCat)) * vipCat.unitEstimatedCostFcfa,
        requiresAdminValidation: true,
        metrics: { eligibleCount: loyalMembers.length, avgOrders: Number((loyalMembers.reduce((s, m) => s + m.confirmedOrdersCount, 0) / loyalMembers.length).toFixed(1)) },
      });
    }

    const inactiveMembers = members.filter((m) => {
      if (!m.lastActivityAt) return false;
      const days = (nowMs - new Date(m.lastActivityAt).getTime()) / 86400000;
      return days >= 30;
    });
    if (inactiveMembers.length > 0 && backstageCat) {
      recs.push({
        id: 'intel_inactive_winback',
        kind: 'inactive_winback',
        title: 'Réactiver les membres inactifs depuis 30+ jours',
        explanation: `${inactiveMembers.length} membre(s) n’ont pas eu d’activité récente. Une surprise digitale Backstage (coût marginal nul) relance l’engagement sans impacter la marge billetterie.`,
        recommendedSurpriseId: backstageCat.id,
        recommendedSurpriseTitle: backstageCat.title,
        suggestedMode: 'targeted',
        targetEmails: inactiveMembers.map((m) => m.email),
        estimatedQuantity: inactiveMembers.length,
        estimatedCostFcfa: 0,
        requiresAdminValidation: false,
        metrics: { inactiveCount: inactiveMembers.length, unitCostFcfa: 0 },
      });
    }

    const deservingWithoutSurprise = members.filter(
      (m) => m.surprisesReceivedCount === 0 && (m.confirmedOrdersCount >= 1 || m.balance > 0)
    );
    if (deservingWithoutSurprise.length > 0 && earlyCat) {
      recs.push({
        id: 'intel_deserving_first',
        kind: 'deserving_profiles',
        title: 'Première surprise pour membres actifs jamais récompensés',
        explanation: `${deservingWithoutSurprise.length} membre(s) actifs n’ont encore jamais reçu de surprise spontanée LUMARÉEL.`,
        recommendedSurpriseId: earlyCat.id,
        recommendedSurpriseTitle: earlyCat.title,
        suggestedMode: 'random',
        targetEmails: deservingWithoutSurprise.map((m) => m.email),
        estimatedQuantity: Math.min(5, deservingWithoutSurprise.length),
        estimatedCostFcfa: Math.min(5, deservingWithoutSurprise.length) * earlyCat.unitEstimatedCostFcfa,
        requiresAdminValidation: true,
        metrics: { neverRewardedCount: deservingWithoutSurprise.length },
      });
    }

    return recs;
  }

  // --- ADMIN OVERVIEW & ANALYTICS ---
  public getAdminOverview() {
    this.expireOverdueSurprises();
    const entitlements = this.store.entitlements;
    const totalDistributed = entitlements.filter((e) => e.status !== 'cancelled' && e.status !== 'rejected').length;
    const mysteryTotal = entitlements.filter((e) => e.isMystery).length;
    const mysteryRevealed = entitlements.filter((e) => e.isMystery && e.mysteryRevealed).length;
    const redeemedCount = entitlements.filter((e) => e.status === 'redeemed' || e.status === 'partially_used').length;
    const expiredCount = entitlements.filter((e) => e.status === 'expired').length;
    const pendingValidations = this.store.campaigns.filter((c) => c.status === 'pending_approval');

    const byCategory: Record<string, { distributed: number; redeemed: number; costFcfa: number }> = {};
    for (const e of entitlements) {
      if (e.status === 'cancelled' || e.status === 'rejected') continue;
      if (!byCategory[e.category]) byCategory[e.category] = { distributed: 0, redeemed: 0, costFcfa: 0 };
      byCategory[e.category].distributed += 1;
      if (e.status === 'redeemed' || e.status === 'partially_used') byCategory[e.category].redeemed += 1;
      byCategory[e.category].costFcfa += Number(e.unitCostFcfa || 0);
    }

    const members = this.buildMemberSignals();

    return {
      kpis: {
        totalDistributed,
        activeCount: entitlements.filter((e) => ['assigned', 'revealed', 'reserved', 'partially_used'].includes(e.status)).length,
        redeemedCount,
        expiredCount,
        pendingValidationsCount: pendingValidations.length,
        mysteryRevealRate: mysteryTotal > 0 ? Math.round((mysteryRevealed / mysteryTotal) * 100) : 0,
        usageRate: totalDistributed > 0 ? Math.round((redeemedCount / totalDistributed) * 100) : 0,
        totalRealCostFcfa: entitlements
          .filter((e) => e.status !== 'cancelled' && e.status !== 'rejected')
          .reduce((s, e) => s + Number(e.unitCostFcfa || 0), 0),
      },
      budget: this.getBudgetSummary(),
      catalog: this.store.catalog.map((c) => ({
        ...c,
        stockRemaining: c.stockTotal === null ? null : this.getRemainingStock(c),
      })),
      rules: this.store.rules,
      campaigns: this.store.campaigns,
      entitlements: this.store.entitlements.slice(0, 250),
      redemptions: this.store.redemptions.slice(0, 150),
      auditLogs: this.store.auditLogs.slice(0, 150),
      analytics: {
        byCategory,
        byMode: {
          automatic: entitlements.filter((e) => e.attributionMode === 'automatic').length,
          targeted: entitlements.filter((e) => e.attributionMode === 'targeted').length,
          random: entitlements.filter((e) => e.attributionMode === 'random').length,
          manual: entitlements.filter((e) => e.attributionMode === 'manual').length,
        },
        physicalFulfillment: {
          reserved: entitlements.filter((e) => e.physicalStatus === 'reserved').length,
          preparing: entitlements.filter((e) => e.physicalStatus === 'preparing').length,
          ready: entitlements.filter((e) => e.physicalStatus === 'ready').length,
          delivered: entitlements.filter((e) => e.physicalStatus === 'delivered').length,
        },
      },
      intelligence: this.getSurpriseIntelligence(),
      membersDirectory: members.map((m) => ({
        email: m.email,
        name: m.name,
        balance: m.balance,
        confirmedOrdersCount: m.confirmedOrdersCount,
        attendedEventsCount: m.attendedEventsCount,
        surprisesReceivedCount: m.surprisesReceivedCount,
      })),
    };
  }
}

export const surpriseEngineService = new SurpriseEngineService();

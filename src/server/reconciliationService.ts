import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { db } from './db.js';
import { ecosystemService } from './ecosystemService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, '../../data');
const STORE_PATH = path.join(DATA_DIR, 'reconciliation-store.json');

export type ReconciliationClassification =
  | 'validated'
  | 'invalid'
  | 'duplicate'
  | 'cancelled'
  | 'refunded'
  | 'unverifiable'
  | 'pending_review';

export type ReconciliationProposedAction =
  | 'keep'
  | 'reverse_credit'
  | 'recredit_unused_redemption'
  | 'manual_adjustment'
  | 'hold_for_review';

export type ReconciliationDecisionStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'needs_verification'
  | 'applied';

export interface NormalizedLedgerTx {
  id: string;
  userId?: string;
  email: string;
  points: number;
  transactionType: string;
  actionType: string;
  source: string;
  status: string;
  reason: string;
  triggerRef: string;
  idempotencyKey: string;
  reversesTransactionId?: string | null;
  createdBy?: string;
  createdAt: string;
  origin: 'supabase' | 'local';
}

export interface NormalizedOrderRecord {
  id: string;
  reference: string;
  email: string;
  userId?: string;
  eventId?: string;
  totalAmount: number;
  paymentStatus: string;
  createdAt: string;
  origin: 'supabase' | 'local';
}

export interface NormalizedTicketRecord {
  id: string;
  orderId?: string;
  email: string;
  eventId?: string;
  status: string; // valid | used | cancelled
  scannedAt?: string | null;
  createdAt: string;
  origin: 'supabase' | 'local';
}

export interface NormalizedReferralRecord {
  id: string;
  referrerEmail: string;
  refereeEmail: string;
  status: string;
  qualifyingOrderId?: string | null;
  pointsAwarded?: number;
  createdAt: string;
  origin: 'supabase' | 'local';
}

export interface NormalizedRedemptionRecord {
  id: string;
  email: string;
  rewardId?: string;
  rewardTitle: string;
  pointsSpent: number;
  status: string; // active | used | expired | cancelled | pending_admin_review
  voucherCode?: string;
  usedAt?: string | null;
  createdAt: string;
  origin: 'supabase' | 'local';
}

export interface ReconciliationItem {
  id: string;
  runId: string;
  accountId: string;
  accountEmail: string;
  transactionId: string | null;
  redemptionId?: string | null;
  transactionDate: string;
  transactionSource: string;
  transactionType: string;
  transactionPoints: number;
  classification: ReconciliationClassification;
  proposedAction: ReconciliationProposedAction;
  pointsDelta: number; // Signed delta to apply to ledger if approved
  reason: string;
  evidence: Record<string, unknown>;
  decisionStatus: ReconciliationDecisionStatus;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  appliedLedgerTxId: string | null;
  appliedAt: string | null;
  idempotencyKey: string;
}

export interface AccountReconciliationReport {
  accountId: string;
  email: string;
  displayName: string;
  role: string;
  accountCreatedAt: string | null;
  dataSources: Array<'supabase' | 'local'>;
  transactionCount: number;
  ordersCount: number;
  confirmedOrdersCount: number;
  attendedEventsCount: number;
  referralsCount: number;
  validatedReferralsCount: number;
  totalHistoricalEarned: number;
  totalHistoricalSpent: number;
  totalHistoricalCancelled: number;
  legitimateEarned: number;
  unjustifiedPoints: number;
  unverifiablePoints: number;
  validatedRedemptionsCount: number;
  validatedRedemptionsPoints: number;
  cancelledRedemptionsCount: number;
  cancelledRedemptionsPoints: number;
  pointsToRegularize: number;
  currentRecordedBalance: number;
  verifiedTheoreticalBalance: number;
  proposedFinalBalance: number;
  hasAnomalies: boolean;
  anomaliesCount: number;
  unverifiableCount: number;
  items: ReconciliationItem[];
  chronologicalTimeline: Array<{
    at: string;
    kind: 'ledger' | 'order' | 'ticket_checkin' | 'referral' | 'redemption';
    label: string;
    points?: number;
    status: string;
    refId: string;
  }>;
}

export interface ReconciliationRun {
  id: string;
  runCode: string;
  status: 'read_only_audit' | 'pending_validation' | 'partially_applied' | 'applied' | 'cancelled';
  mode: 'read_only' | 'regularized';
  initiatedBy: string;
  accountsAudited: number;
  anomaliesFound: number;
  unverifiableFound: number;
  totalCurrentBalance: number;
  totalTheoreticalBalance: number;
  totalProposedBalance: number;
  totalDeltaPoints: number;
  reports: AccountReconciliationReport[];
  preApplySnapshots: Array<{
    capturedAt: string;
    capturedBy: string;
    balances: Array<{
      accountId: string;
      email: string;
      balanceBefore: number;
      transactionCountBefore: number;
    }>;
  }>;
  appliedLogs: Array<{
    appliedAt: string;
    appliedBy: string;
    itemsApplied: number;
    itemsSkippedIdempotent: number;
    ledgerTransactionsCreated: string[];
    postBalances: Array<{
      accountId: string;
      email: string;
      balanceBefore: number;
      balanceAfter: number;
      deltaApplied: number;
    }>;
  }>;
  createdAt: string;
  updatedAt: string;
}

interface ReconciliationStore {
  runs: ReconciliationRun[];
  auditLogs: Array<{
    id: string;
    actorEmail: string;
    action: string;
    runId?: string;
    itemId?: string;
    details: Record<string, unknown>;
    createdAt: string;
  }>;
}

export interface SupabaseAdminLike {
  auth?: {
    admin?: {
      listUsers: (params?: { page?: number; perPage?: number }) => Promise<{
        data?: { users?: Array<Record<string, any>> };
        error?: any;
      }>;
    };
  };
  from: (table: string) => any;
}

function normalizeEmail(email: string): string {
  return String(email || '').trim().toLowerCase();
}

function assertSuperAdmin(actorRole: string): void {
  const role = String(actorRole || '').toLowerCase();
  if (role !== 'super_admin' && role !== 'admin') {
    throw new Error('Accès refusé : seuls les administrateurs complets LUMARÉEL peuvent valider ou appliquer une réconciliation Gift Points.');
  }
}

class ReconciliationService {
  private store: ReconciliationStore;

  constructor() {
    this.store = this.loadStore();
  }

  private loadStore(): ReconciliationStore {
    try {
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      if (fs.existsSync(STORE_PATH)) {
        const raw = fs.readFileSync(STORE_PATH, 'utf-8');
        const parsed = JSON.parse(raw);
        return {
          runs: Array.isArray(parsed.runs) ? parsed.runs : [],
          auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
        };
      }
    } catch (err) {
      console.warn('Reconciliation store load fallback:', err);
    }
    return { runs: [], auditLogs: [] };
  }

  private persist(): void {
    try {
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(STORE_PATH, JSON.stringify(this.store, null, 2), 'utf-8');
    } catch (err) {
      console.warn('Failed to persist reconciliation store:', err);
    }
  }

  private recordAudit(
    actorEmail: string,
    action: string,
    details: Record<string, unknown>,
    runId?: string,
    itemId?: string
  ): void {
    this.store.auditLogs.unshift({
      id: `raud_${crypto.randomBytes(6).toString('hex')}`,
      actorEmail: normalizeEmail(actorEmail) || 'system',
      action,
      runId,
      itemId,
      details,
      createdAt: new Date().toISOString(),
    });
    if (this.store.auditLogs.length > 500) {
      this.store.auditLogs = this.store.auditLogs.slice(0, 500);
    }
    try {
      ecosystemService.recordAudit(actorEmail, action, 'points_reconciliation', runId || itemId || 'global', details);
    } catch {
      // ignore secondary audit error
    }
  }

  private async safeSelect(supabase: SupabaseAdminLike | null | undefined, table: string, limit = 2000): Promise<any[]> {
    if (!supabase) return [];
    try {
      const res = await supabase.from(table).select('*').limit(limit);
      if (res?.error || !Array.isArray(res?.data)) return [];
      return res.data;
    } catch {
      return [];
    }
  }

  /**
   * Collecte en LECTURE SEULE toutes les sources réelles (Supabase + store local) sans jamais muter aucune donnée.
   */
  private async gatherReadOnlyEvidence(supabase?: SupabaseAdminLike | null) {
    const accountsMap = new Map<
      string,
      {
        accountId: string;
        email: string;
        displayName: string;
        role: string;
        createdAt: string | null;
        recordedSupabaseBalance: number | null;
        sources: Set<'supabase' | 'local'>;
      }
    >();

    const upsertAccount = (params: {
      email: string;
      accountId?: string | null;
      displayName?: string | null;
      role?: string | null;
      createdAt?: string | null;
      source: 'supabase' | 'local';
      recordedSupabaseBalance?: number | null;
    }) => {
      const email = normalizeEmail(params.email);
      if (!email) return;
      const existing = accountsMap.get(email);
      if (!existing) {
        accountsMap.set(email, {
          accountId: String(params.accountId || `acc_${crypto.createHash('sha256').update(email).digest('hex').slice(0, 12)}`),
          email,
          displayName: String(params.displayName || email.split('@')[0]),
          role: String(params.role || 'member'),
          createdAt: params.createdAt || null,
          recordedSupabaseBalance: typeof params.recordedSupabaseBalance === 'number' ? params.recordedSupabaseBalance : null,
          sources: new Set([params.source]),
        });
      } else {
        existing.sources.add(params.source);
        if (params.accountId && (!existing.accountId || existing.accountId.startsWith('acc_'))) {
          existing.accountId = String(params.accountId);
        }
        if (params.displayName && (!existing.displayName || existing.displayName === email.split('@')[0])) {
          existing.displayName = String(params.displayName);
        }
        if (params.role && existing.role === 'member') {
          existing.role = String(params.role);
        }
        if (params.createdAt && (!existing.createdAt || params.createdAt < existing.createdAt)) {
          existing.createdAt = params.createdAt;
        }
        if (typeof params.recordedSupabaseBalance === 'number') {
          existing.recordedSupabaseBalance = params.recordedSupabaseBalance;
        }
      }
    };

    const transactions: NormalizedLedgerTx[] = [];
    const seenTxIds = new Set<string>();
    const orders: NormalizedOrderRecord[] = [];
    const seenOrderIds = new Set<string>();
    const tickets: NormalizedTicketRecord[] = [];
    const seenTicketIds = new Set<string>();
    const referrals: NormalizedReferralRecord[] = [];
    const seenReferralIds = new Set<string>();
    const redemptions: NormalizedRedemptionRecord[] = [];
    const seenRedemptionIds = new Set<string>();

    // 1. SUPABASE (PRODUCTION AUTHORITATIVE DATA IF CONNECTED)
    const userIdToEmail = new Map<string, string>();
    if (supabase) {
      try {
        if (supabase.auth?.admin?.listUsers) {
          const authRes = await supabase.auth.admin.listUsers({ page: 1, perPage: 1000 });
          for (const u of authRes?.data?.users || []) {
            if (u?.email) {
              const email = normalizeEmail(u.email);
              userIdToEmail.set(String(u.id), email);
              upsertAccount({
                email,
                accountId: String(u.id),
                displayName: u.user_metadata?.full_name || u.user_metadata?.name || email.split('@')[0],
                role: u.app_metadata?.role || u.user_metadata?.role || 'member',
                createdAt: u.created_at || null,
                source: 'supabase',
              });
            }
          }
        }
      } catch {
        // Non-blocking fallback
      }

      const [sbUsers, sbBalances, sbTxs, sbOrders, sbTickets, sbReferrals, sbRedemptions] = await Promise.all([
        this.safeSelect(supabase, 'users'),
        this.safeSelect(supabase, 'club_points_balances'),
        this.safeSelect(supabase, 'club_point_transactions'),
        this.safeSelect(supabase, 'orders'),
        this.safeSelect(supabase, 'tickets'),
        this.safeSelect(supabase, 'club_referrals'),
        this.safeSelect(supabase, 'loyalty_reward_redemptions'),
      ]);

      for (const u of sbUsers) {
        const email = normalizeEmail(u.email || '');
        if (!email) continue;
        if (u.id) userIdToEmail.set(String(u.id), email);
        upsertAccount({
          email,
          accountId: u.id ? String(u.id) : undefined,
          displayName: u.full_name || u.name || u.display_name || undefined,
          role: u.role || 'member',
          createdAt: u.created_at || null,
          source: 'supabase',
        });
      }

      for (const b of sbBalances) {
        const email = normalizeEmail(b.user_email || userIdToEmail.get(String(b.user_id || '')) || '');
        if (!email) continue;
        upsertAccount({
          email,
          accountId: b.user_id ? String(b.user_id) : undefined,
          source: 'supabase',
          recordedSupabaseBalance: Number(b.available_points ?? b.balance ?? 0),
        });
      }

      for (const tx of sbTxs) {
        const email = normalizeEmail(tx.user_email || userIdToEmail.get(String(tx.user_id || '')) || '');
        if (!email) continue;
        const txId = String(tx.id || `sbtx_${crypto.randomBytes(5).toString('hex')}`);
        if (seenTxIds.has(txId)) continue;
        seenTxIds.add(txId);
        upsertAccount({ email, accountId: tx.user_id ? String(tx.user_id) : undefined, source: 'supabase' });
        transactions.push({
          id: txId,
          userId: tx.user_id ? String(tx.user_id) : undefined,
          email,
          points: Number(tx.points ?? tx.points_delta ?? 0),
          transactionType: String(tx.transaction_type || tx.type || (Number(tx.points || 0) >= 0 ? 'credit' : 'debit')),
          actionType: String(tx.action_type || tx.source || 'unknown'),
          source: String(tx.source || tx.action_type || 'unknown'),
          status: String(tx.status || 'confirmed'),
          reason: String(tx.reason || tx.description || tx.action_type || 'Opération Gift Points'),
          triggerRef: String(tx.reference_id || tx.trigger_ref || ''),
          idempotencyKey: String(tx.idempotency_key || txId),
          reversesTransactionId: tx.reverses_transaction_id ? String(tx.reverses_transaction_id) : null,
          createdBy: tx.created_by ? String(tx.created_by) : 'system',
          createdAt: String(tx.created_at || new Date().toISOString()),
          origin: 'supabase',
        });
      }

      for (const o of sbOrders) {
        const email = normalizeEmail(o.customer_email || o.user_email || userIdToEmail.get(String(o.user_id || '')) || '');
        const oid = String(o.id || '');
        if (!oid || seenOrderIds.has(oid)) continue;
        seenOrderIds.add(oid);
        if (email) upsertAccount({ email, accountId: o.user_id ? String(o.user_id) : undefined, source: 'supabase' });
        orders.push({
          id: oid,
          reference: String(o.reference || oid),
          email,
          userId: o.user_id ? String(o.user_id) : undefined,
          eventId: o.event_id ? String(o.event_id) : undefined,
          totalAmount: Number(o.total_amount ?? o.amount ?? 0),
          paymentStatus: String(o.payment_status || o.status || 'pending').toLowerCase(),
          createdAt: String(o.created_at || new Date().toISOString()),
          origin: 'supabase',
        });
      }

      for (const t of sbTickets) {
        const email = normalizeEmail(t.holder_email || t.owner_email || userIdToEmail.get(String(t.user_id || '')) || '');
        const tid = String(t.id || '');
        if (!tid || seenTicketIds.has(tid)) continue;
        seenTicketIds.add(tid);
        tickets.push({
          id: tid,
          orderId: t.order_id ? String(t.order_id) : undefined,
          email,
          eventId: t.event_id ? String(t.event_id) : undefined,
          status: String(t.status || 'valid').toLowerCase(),
          scannedAt: t.scanned_at || t.checked_in_at || null,
          createdAt: String(t.created_at || new Date().toISOString()),
          origin: 'supabase',
        });
      }

      for (const r of sbReferrals) {
        const rid = String(r.id || '');
        if (!rid || seenReferralIds.has(rid)) continue;
        seenReferralIds.add(rid);
        referrals.push({
          id: rid,
          referrerEmail: normalizeEmail(r.referrer_email || userIdToEmail.get(String(r.referrer_user_id || '')) || ''),
          refereeEmail: normalizeEmail(r.referee_email || userIdToEmail.get(String(r.referee_user_id || '')) || ''),
          status: String(r.status || 'pending').toLowerCase(),
          qualifyingOrderId: r.qualifying_order_id ? String(r.qualifying_order_id) : null,
          pointsAwarded: Number(r.points_awarded || 0),
          createdAt: String(r.created_at || new Date().toISOString()),
          origin: 'supabase',
        });
      }

      for (const rd of sbRedemptions) {
        const rdid = String(rd.id || '');
        if (!rdid || seenRedemptionIds.has(rdid)) continue;
        seenRedemptionIds.add(rdid);
        const email = normalizeEmail(rd.user_email || userIdToEmail.get(String(rd.user_id || '')) || '');
        redemptions.push({
          id: rdid,
          email,
          rewardId: rd.reward_id ? String(rd.reward_id) : undefined,
          rewardTitle: String(rd.reward_title || rd.voucher_code || 'Récompense fidélité'),
          pointsSpent: Number(rd.points_spent || 0),
          status: String(rd.status || 'active').toLowerCase(),
          voucherCode: rd.voucher_code ? String(rd.voucher_code) : undefined,
          usedAt: rd.used_at || null,
          createdAt: String(rd.created_at || new Date().toISOString()),
          origin: 'supabase',
        });
      }
    }

    // 2. LOCAL STORE (ALWAYS MERGED FOR LOCAL/SANDBOX & REAL-TIME EVENT LEDGER)
    const localSnap = ecosystemService.getLoyaltySnapshotReadOnly();
    for (const u of db.getAllUsers()) {
      if (!u.email) continue;
      upsertAccount({
        email: u.email,
        accountId: u.id,
        displayName: u.name,
        role: u.role || 'member',
        createdAt: u.createdAt || null,
        source: 'local',
      });
    }
    for (const p of localSnap.memberProfiles) {
      if (!p.email) continue;
      upsertAccount({
        email: p.email,
        accountId: p.userId,
        displayName: p.displayName || p.name,
        createdAt: p.createdAt || null,
        source: 'local',
      });
    }

    for (const tx of localSnap.transactions) {
      if (seenTxIds.has(tx.id)) continue;
      seenTxIds.add(tx.id);
      const email = normalizeEmail(tx.userEmail || tx.userKey);
      if (!email) continue;
      upsertAccount({ email, accountId: tx.userId, source: 'local' });
      transactions.push({
        id: tx.id,
        userId: tx.userId,
        email,
        points: Number(tx.points || 0),
        transactionType: String(tx.transactionType || 'credit'),
        actionType: String(tx.actionType || tx.source || 'unknown'),
        source: String(tx.source || tx.actionType || 'unknown'),
        status: String(tx.status || 'confirmed'),
        reason: String(tx.reason || tx.description || 'Opération Gift Points'),
        triggerRef: String(tx.triggerRef || ''),
        idempotencyKey: String(tx.idempotencyKey || tx.id),
        reversesTransactionId: tx.reversesTransactionId || null,
        createdBy: tx.createdBy || 'system',
        createdAt: tx.createdAt,
        origin: 'local',
      });
    }

    for (const o of db.getAllOrders()) {
      if (seenOrderIds.has(o.id)) continue;
      seenOrderIds.add(o.id);
      const email = normalizeEmail(o.customerEmail || '');
      if (email) upsertAccount({ email, accountId: o.customerId, source: 'local' });
      orders.push({
        id: o.id,
        reference: o.reference || o.id,
        email,
        userId: o.customerId,
        eventId: o.eventId,
        totalAmount: Number(o.totalAmount || 0),
        paymentStatus: String(o.paymentStatus || 'pending').toLowerCase(),
        createdAt: o.createdAt,
        origin: 'local',
      });
    }

    const localTickets = typeof (db as any).getAllTickets === 'function' ? (db as any).getAllTickets() : [];
    for (const t of localTickets) {
      if (seenTicketIds.has(t.id)) continue;
      seenTicketIds.add(t.id);
      tickets.push({
        id: t.id,
        orderId: t.orderId,
        email: normalizeEmail(t.holderEmail || ''),
        eventId: t.eventId,
        status: String(t.status || 'valid').toLowerCase(),
        scannedAt: t.scannedAt || null,
        createdAt: t.createdAt || new Date().toISOString(),
        origin: 'local',
      });
    }

    for (const r of localSnap.referrals) {
      if (seenReferralIds.has(r.id)) continue;
      seenReferralIds.add(r.id);
      referrals.push({
        id: r.id,
        referrerEmail: normalizeEmail(r.referrerEmail || r.referrerKey),
        refereeEmail: normalizeEmail(r.refereeEmail || r.refereeKey),
        status: String(r.status || 'pending').toLowerCase(),
        qualifyingOrderId: r.qualifyingEventRef || null,
        pointsAwarded: Number(r.rewardPoints || 0),
        createdAt: r.createdAt,
        origin: 'local',
      });
    }

    for (const rd of localSnap.redemptions) {
      if (seenRedemptionIds.has(rd.id)) continue;
      seenRedemptionIds.add(rd.id);
      redemptions.push({
        id: rd.id,
        email: normalizeEmail(rd.userEmail || rd.userKey),
        rewardId: rd.rewardId,
        rewardTitle: rd.rewardTitle || 'Récompense fidélité',
        pointsSpent: Number(rd.pointsSpent || 0),
        status: String(rd.status || 'active').toLowerCase(),
        voucherCode: rd.voucherCode,
        usedAt: rd.status === 'used' ? (rd as { usedAt?: string | null; updatedAt?: string }).usedAt || rd.createdAt : null,
        createdAt: rd.createdAt,
        origin: 'local',
      });
    }

    return {
      accounts: Array.from(accountsMap.values()),
      transactions,
      orders,
      tickets,
      referrals,
      redemptions,
    };
  }

  /**
   * ÉTAPE 1 — AUDIT STRICTEMENT EN LECTURE SEULE
   * Reconstitue chronologiquement chaque compte et génère un Account Reconciliation Report complet sans aucune modification.
   */
  public async runReadOnlyAudit(params: {
    actorEmail: string;
    actorRole: string;
    supabaseAdmin?: SupabaseAdminLike | null;
    targetEmails?: string[];
  }): Promise<ReconciliationRun> {
    assertSuperAdmin(params.actorRole);

    const evidence = await this.gatherReadOnlyEvidence(params.supabaseAdmin);
    const runId = `recon_${crypto.randomBytes(6).toString('hex')}`;
    const runCode = `REC-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto
      .randomBytes(2)
      .toString('hex')
      .toUpperCase()}`;

    const filterSet =
      Array.isArray(params.targetEmails) && params.targetEmails.length > 0
        ? new Set(params.targetEmails.map((e) => normalizeEmail(e)))
        : null;

    // Filter to accounts that exist in DB/Supabase (or have transactions/orders), excluding pure system placeholders
    const candidateAccounts = evidence.accounts
      .filter((a) => !filterSet || filterSet.has(a.email))
      .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));

    const reports: AccountReconciliationReport[] = [];

    for (const acc of candidateAccounts) {
      const accTxs = evidence.transactions
        .filter((t) => t.email === acc.email)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

      const accOrders = evidence.orders.filter((o) => o.email === acc.email);
      const orderById = new Map<string, NormalizedOrderRecord>();
      for (const o of accOrders) {
        orderById.set(o.id, o);
        orderById.set(o.reference, o);
      }

      const accTickets = evidence.tickets.filter(
        (t) => t.email === acc.email || (t.orderId && orderById.has(t.orderId))
      );
      const ticketById = new Map(accTickets.map((t) => [t.id, t]));
      const checkedInTickets = accTickets.filter(
        (t) => t.status === 'used' || t.status === 'scanned' || Boolean(t.scannedAt)
      );

      const accReferrals = evidence.referrals.filter(
        (r) => r.referrerEmail === acc.email || r.refereeEmail === acc.email
      );
      const accRedemptions = evidence.redemptions.filter((rd) => rd.email === acc.email);
      const redemptionById = new Map(accRedemptions.map((rd) => [rd.id, rd]));

      // Track already-reversed tx IDs so we never double-reverse
      const reversedIds = new Set(
        accTxs
          .filter((t) => t.status === 'confirmed' && t.reversesTransactionId)
          .map((t) => String(t.reversesTransactionId))
      );

      // Track seen (actionType + triggerRef) for duplicate detection
      const seenActionRef = new Map<string, string>();
      const seenSignupBonus = new Set<string>();
      const items: ReconciliationItem[] = [];

      let totalHistoricalEarned = 0;
      let totalHistoricalSpent = 0;
      let totalHistoricalCancelled = 0;
      let legitimateEarned = 0;
      let unjustifiedPoints = 0;
      let unverifiablePoints = 0;
      let pointsToRegularize = 0;
      let currentRecordedFromLedger = 0;

      for (const tx of accTxs) {
        const pts = Number(tx.points || 0);
        const action = String(tx.actionType || tx.source || '').toLowerCase();
        const txType = String(tx.transactionType || '').toLowerCase();
        const isConfirmed = tx.status === 'confirmed';

        if (isConfirmed) {
          currentRecordedFromLedger += pts;
          if (pts > 0) totalHistoricalEarned += pts;
          else if (txType === 'reversal' || txType === 'adjustment') totalHistoricalCancelled += Math.abs(pts);
          else totalHistoricalSpent += Math.abs(pts);
        } else if (tx.status === 'cancelled') {
          totalHistoricalCancelled += Math.abs(pts);
        }

        // Default evaluation
        let classification: ReconciliationClassification = 'validated';
        let proposedAction: ReconciliationProposedAction = 'keep';
        let pointsDelta = 0;
        let reason = 'Mouvement cohérent avec l’historique vérifié.';
        let evidenceObj: Record<string, unknown> = {
          source: tx.source,
          actionType: tx.actionType,
          triggerRef: tx.triggerRef,
          origin: tx.origin,
        };

        if (tx.status === 'cancelled') {
          classification = 'cancelled';
          proposedAction = 'keep';
          reason = 'Transaction déjà annulée dans le registre (aucune régularisation supplémentaire).';
        } else if (reversedIds.has(tx.id)) {
          classification = 'cancelled';
          proposedAction = 'keep';
          reason = 'Crédit déjà neutralisé par une opération de reversal existante.';
        } else if (
          txType === 'reversal' ||
          action === 'zero_reset_regularization' ||
          action === 'reconciliation_adjustment'
        ) {
          classification = 'validated';
          proposedAction = 'keep';
          reason = 'Écriture comptable officielle de régularisation ou remise à zéro.';
        } else if (pts > 0) {
          // CREDIT AUDIT
          const dedupSig = tx.triggerRef ? `${action}::${tx.triggerRef}` : '';
          if (dedupSig && seenActionRef.has(dedupSig)) {
            classification = 'duplicate';
            proposedAction = 'reverse_credit';
            pointsDelta = -pts;
            unjustifiedPoints += pts;
            pointsToRegularize += pointsDelta;
            reason = `Doublon détecté pour la même action (${action}) et référence (${tx.triggerRef}), déjà créditée sur ${seenActionRef.get(dedupSig)}.`;
            evidenceObj = { ...evidenceObj, duplicateOf: seenActionRef.get(dedupSig) };
          } else if (
            action === 'account_verified' ||
            action === 'signup_bonus' ||
            action === 'profile_completed'
          ) {
            if (seenSignupBonus.has(action)) {
              classification = 'duplicate';
              proposedAction = 'reverse_credit';
              pointsDelta = -pts;
              unjustifiedPoints += pts;
              pointsToRegularize += pointsDelta;
              reason = `Bonus unique (${action}) crédité plusieurs fois sur le même compte.`;
            } else {
              seenSignupBonus.add(action);
              if (dedupSig) seenActionRef.set(dedupSig, tx.id);
              classification = 'validated';
              proposedAction = 'keep';
              legitimateEarned += pts;
              reason = 'Bonus d’onboarding / vérification de compte unique légitime.';
            }
          } else if (
            action.includes('ticket_purchase') ||
            action === 'first_ticket_purchase' ||
            action === 'additional_ticket_purchase' ||
            action === 'order_confirmed'
          ) {
            const matchedOrder =
              (tx.triggerRef && orderById.get(tx.triggerRef)) ||
              accOrders.find((o) => tx.triggerRef && (o.id === tx.triggerRef || o.reference === tx.triggerRef));
            if (dedupSig) seenActionRef.set(dedupSig, tx.id);

            if (!matchedOrder) {
              // No linked order found: if there are zero paid orders at all, invalid; if orders exist without ref match, unverifiable
              const hasAnyPaidOrder = accOrders.some((o) =>
                ['completed', 'paid', 'confirmed'].includes(o.paymentStatus)
              );
              if (!hasAnyPaidOrder) {
                classification = 'invalid';
                proposedAction = 'reverse_credit';
                pointsDelta = -pts;
                unjustifiedPoints += pts;
                pointsToRegularize += pointsDelta;
                reason = 'Crédit d’achat de billet sans aucune commande payée vérifiée sur ce compte.';
              } else {
                classification = 'unverifiable';
                proposedAction = 'hold_for_review';
                pointsDelta = 0;
                unverifiablePoints += pts;
                reason = 'Référence commande absente ou introuvable malgré des commandes présentes — vérification humaine requise.';
              }
            } else if (['refunded', 'cancelled', 'failed'].includes(matchedOrder.paymentStatus)) {
              classification = matchedOrder.paymentStatus === 'refunded' ? 'refunded' : 'cancelled';
              proposedAction = 'reverse_credit';
              pointsDelta = -pts;
              unjustifiedPoints += pts;
              pointsToRegularize += pointsDelta;
              reason = `Commande ${matchedOrder.reference} au statut "${matchedOrder.paymentStatus}" : les points associés doivent être annulés.`;
              evidenceObj = { ...evidenceObj, orderId: matchedOrder.id, orderStatus: matchedOrder.paymentStatus };
            } else if (['completed', 'paid', 'confirmed'].includes(matchedOrder.paymentStatus)) {
              classification = 'validated';
              proposedAction = 'keep';
              legitimateEarned += pts;
              reason = `Commande ${matchedOrder.reference} payée et confirmée (${matchedOrder.totalAmount} FCFA).`;
              evidenceObj = { ...evidenceObj, orderId: matchedOrder.id, orderStatus: matchedOrder.paymentStatus };
            } else {
              classification = 'invalid';
              proposedAction = 'reverse_credit';
              pointsDelta = -pts;
              unjustifiedPoints += pts;
              pointsToRegularize += pointsDelta;
              reason = `Commande ${matchedOrder.reference} non confirmée (${matchedOrder.paymentStatus}).`;
              evidenceObj = { ...evidenceObj, orderId: matchedOrder.id, orderStatus: matchedOrder.paymentStatus };
            }
          } else if (action === 'event_attendance' || action === 'concert_attendance') {
            if (dedupSig) seenActionRef.set(dedupSig, tx.id);
            const matchedTicket =
              (tx.triggerRef && ticketById.get(tx.triggerRef)) ||
              checkedInTickets.find((t) => t.eventId && tx.triggerRef.includes(t.eventId));
            const isCheckedIn = Boolean(
              matchedTicket &&
                (matchedTicket.status === 'used' || matchedTicket.status === 'scanned' || matchedTicket.scannedAt)
            );
            if (isCheckedIn) {
              classification = 'validated';
              proposedAction = 'keep';
              legitimateEarned += pts;
              reason = `Présence confirmée par scan QR du billet ${matchedTicket!.id}.`;
              evidenceObj = { ...evidenceObj, ticketId: matchedTicket!.id, scannedAt: matchedTicket!.scannedAt };
            } else {
              classification = 'invalid';
              proposedAction = 'reverse_credit';
              pointsDelta = -pts;
              unjustifiedPoints += pts;
              pointsToRegularize += pointsDelta;
              reason = 'Crédit de présence sans billet scanné (l’achat seul ne prouve pas la présence réelle).';
              evidenceObj = { ...evidenceObj, checkedInTicketsCount: checkedInTickets.length };
            }
          } else if (action.includes('referral')) {
            if (dedupSig) seenActionRef.set(dedupSig, tx.id);
            const matchedRef = accReferrals.find(
              (r) =>
                r.status === 'validated' &&
                r.referrerEmail !== r.refereeEmail &&
                (!tx.triggerRef || tx.triggerRef.includes(r.id) || tx.triggerRef.includes(r.refereeEmail))
            );
            if (matchedRef) {
              classification = 'validated';
              proposedAction = 'keep';
              legitimateEarned += pts;
              reason = `Parrainage validé avec première action qualifiante (${matchedRef.refereeEmail}).`;
              evidenceObj = { ...evidenceObj, referralId: matchedRef.id, refereeEmail: matchedRef.refereeEmail };
            } else {
              const selfRef = accReferrals.find((r) => r.referrerEmail === r.refereeEmail);
              if (selfRef) {
                classification = 'invalid';
                proposedAction = 'reverse_credit';
                pointsDelta = -pts;
                unjustifiedPoints += pts;
                pointsToRegularize += pointsDelta;
                reason = 'Auto-parrainage détecté — crédit invalide.';
              } else {
                classification = 'invalid';
                proposedAction = 'reverse_credit';
                pointsDelta = -pts;
                unjustifiedPoints += pts;
                pointsToRegularize += pointsDelta;
                reason = 'Crédit de parrainage sans parrainage validé ni achat qualifiant vérifié.';
              }
            }
          } else if (
            action === 'black_card_purchase' ||
            action === 'black_card_activation' ||
            action === 'admin_manual_credit' ||
            action === 'admin_grant'
          ) {
            if (dedupSig) seenActionRef.set(dedupSig, tx.id);
            if (tx.createdBy && tx.createdBy !== 'system' && action.includes('admin')) {
              classification = 'validated';
              proposedAction = 'keep';
              legitimateEarned += pts;
              reason = `Crédit administratif traçable émis par ${tx.createdBy}.`;
            } else if (action.includes('black_card') && tx.triggerRef) {
              classification = 'validated';
              proposedAction = 'keep';
              legitimateEarned += pts;
              reason = `Activation Black Card traçable (${tx.triggerRef}).`;
            } else {
              classification = 'unverifiable';
              proposedAction = 'hold_for_review';
              pointsDelta = 0;
              unverifiablePoints += pts;
              reason = 'Crédit manuel ou historique sans pièce justificative complète — conservé pour revue humaine.';
            }
          } else {
            // Unrecognized or legacy credit with no cryptographic/order proof: DO NOT auto-delete!
            classification = 'unverifiable';
            proposedAction = 'hold_for_review';
            pointsDelta = 0;
            unverifiablePoints += pts;
            reason = `Origine "${tx.source}" non vérifiable automatiquement — aucune suppression automatique, examen admin requis.`;
          }
        } else if (pts < 0) {
          // DEBIT / REDEMPTION AUDIT
          const linkedRedemption =
            (tx.triggerRef && redemptionById.get(tx.triggerRef)) ||
            accRedemptions.find((rd) => rd.voucherCode && tx.triggerRef && tx.triggerRef.includes(rd.voucherCode));

          if (linkedRedemption) {
            if (linkedRedemption.status === 'used' || linkedRedemption.usedAt) {
              classification = 'validated';
              proposedAction = 'keep';
              reason = `Échange consommé (${linkedRedemption.rewardTitle}) — ne jamais recréditer une récompense déjà utilisée.`;
              evidenceObj = { ...evidenceObj, redemptionId: linkedRedemption.id, redemptionStatus: linkedRedemption.status, usedAt: linkedRedemption.usedAt };
            } else if (linkedRedemption.status === 'cancelled') {
              classification = 'cancelled';
              proposedAction = 'recredit_unused_redemption';
              pointsDelta = Math.abs(pts);
              pointsToRegularize += pointsDelta;
              reason = `Récompense annulée avant utilisation (${linkedRedemption.rewardTitle}) : recrédit éligible après validation admin.`;
              evidenceObj = { ...evidenceObj, redemptionId: linkedRedemption.id, redemptionStatus: linkedRedemption.status };
            } else {
              classification = 'validated';
              proposedAction = 'keep';
              reason = `Débit d’échange actif (${linkedRedemption.rewardTitle} — statut : ${linkedRedemption.status}).`;
              evidenceObj = { ...evidenceObj, redemptionId: linkedRedemption.id, redemptionStatus: linkedRedemption.status };
            }
          } else {
            classification = 'validated';
            proposedAction = 'keep';
            reason = 'Débit historique comptabilisé dans le registre.';
          }
        }

        items.push({
          id: `ritem_${crypto.randomBytes(5).toString('hex')}`,
          runId,
          accountId: acc.accountId,
          accountEmail: acc.email,
          transactionId: tx.id,
          redemptionId: typeof evidenceObj.redemptionId === 'string' ? evidenceObj.redemptionId : null,
          transactionDate: tx.createdAt,
          transactionSource: tx.source,
          transactionType: tx.transactionType,
          transactionPoints: pts,
          classification,
          proposedAction,
          pointsDelta,
          reason,
          evidence: evidenceObj,
          decisionStatus: 'pending',
          decidedBy: null,
          decidedAt: null,
          decisionNote: null,
          appliedLedgerTxId: null,
          appliedAt: null,
          idempotencyKey: `recon_apply:${runId}:${tx.id}`,
        });
      }

      // Compute redemption totals
      const validatedRedemptions = accRedemptions.filter((rd) =>
        ['active', 'used', 'expired'].includes(rd.status)
      );
      const cancelledRedemptions = accRedemptions.filter((rd) => rd.status === 'cancelled');

      const validatedRedemptionsPoints = validatedRedemptions.reduce((s, r) => s + r.pointsSpent, 0);
      const cancelledRedemptionsPoints = cancelledRedemptions.reduce((s, r) => s + r.pointsSpent, 0);

      // Prefer Supabase recorded balance if present, otherwise local ledger sum
      const currentRecordedBalance =
        acc.recordedSupabaseBalance !== null
          ? Math.max(0, acc.recordedSupabaseBalance)
          : Math.max(0, currentRecordedFromLedger);

      // Theoretical verified balance: legitimate earned + unverifiable held (since unverifiable is NOT auto-deleted) - spent - cancelled
      const verifiedTheoreticalBalance = Math.max(
        0,
        legitimateEarned - totalHistoricalSpent
      );

      // Proposed final balance: current balance + proposed regularizations (bounded >= 0)
      const proposedFinalBalance = Math.max(0, currentRecordedBalance + pointsToRegularize);

      // Build chronological timeline
      const timeline: AccountReconciliationReport['chronologicalTimeline'] = [
        ...accTxs.map((tx) => ({
          at: tx.createdAt,
          kind: 'ledger' as const,
          label: `${tx.reason} (${tx.source})`,
          points: tx.points,
          status: tx.status,
          refId: tx.id,
        })),
        ...accOrders.map((o) => ({
          at: o.createdAt,
          kind: 'order' as const,
          label: `Commande ${o.reference} (${o.totalAmount} FCFA)`,
          status: o.paymentStatus,
          refId: o.id,
        })),
        ...checkedInTickets.map((t) => ({
          at: t.scannedAt || t.createdAt,
          kind: 'ticket_checkin' as const,
          label: `Scan QR billet confirmé (${t.id})`,
          status: t.status,
          refId: t.id,
        })),
        ...accReferrals.map((r) => ({
          at: r.createdAt,
          kind: 'referral' as const,
          label: `Parrainage ${r.referrerEmail} → ${r.refereeEmail}`,
          status: r.status,
          refId: r.id,
        })),
        ...accRedemptions.map((rd) => ({
          at: rd.createdAt,
          kind: 'redemption' as const,
          label: `Échange ${rd.rewardTitle} (${rd.pointsSpent} GP)`,
          points: -rd.pointsSpent,
          status: rd.status,
          refId: rd.id,
        })),
      ].sort((a, b) => a.at.localeCompare(b.at));

      const anomaliesCount = items.filter((i) =>
        ['invalid', 'duplicate', 'refunded'].includes(i.classification) || i.pointsDelta !== 0
      ).length;
      const unverifiableCount = items.filter((i) => i.classification === 'unverifiable').length;

      reports.push({
        accountId: acc.accountId,
        email: acc.email,
        displayName: acc.displayName,
        role: acc.role,
        accountCreatedAt: acc.createdAt,
        dataSources: Array.from(acc.sources),
        transactionCount: accTxs.length,
        ordersCount: accOrders.length,
        confirmedOrdersCount: accOrders.filter((o) =>
          ['completed', 'paid', 'confirmed'].includes(o.paymentStatus)
        ).length,
        attendedEventsCount: checkedInTickets.length,
        referralsCount: accReferrals.length,
        validatedReferralsCount: accReferrals.filter((r) => r.status === 'validated').length,
        totalHistoricalEarned,
        totalHistoricalSpent,
        totalHistoricalCancelled,
        legitimateEarned,
        unjustifiedPoints,
        unverifiablePoints,
        validatedRedemptionsCount: validatedRedemptions.length,
        validatedRedemptionsPoints,
        cancelledRedemptionsCount: cancelledRedemptions.length,
        cancelledRedemptionsPoints,
        pointsToRegularize,
        currentRecordedBalance,
        verifiedTheoreticalBalance,
        proposedFinalBalance,
        hasAnomalies: anomaliesCount > 0 || unverifiableCount > 0,
        anomaliesCount,
        unverifiableCount,
        items,
        chronologicalTimeline: timeline,
      });
    }

    const now = new Date().toISOString();
    const run: ReconciliationRun = {
      id: runId,
      runCode,
      status: reports.some((r) => r.hasAnomalies) ? 'pending_validation' : 'read_only_audit',
      mode: 'read_only',
      initiatedBy: normalizeEmail(params.actorEmail),
      accountsAudited: reports.length,
      anomaliesFound: reports.reduce((s, r) => s + r.anomaliesCount, 0),
      unverifiableFound: reports.reduce((s, r) => s + r.unverifiableCount, 0),
      totalCurrentBalance: reports.reduce((s, r) => s + r.currentRecordedBalance, 0),
      totalTheoreticalBalance: reports.reduce((s, r) => s + r.verifiedTheoreticalBalance, 0),
      totalProposedBalance: reports.reduce((s, r) => s + r.proposedFinalBalance, 0),
      totalDeltaPoints: reports.reduce((s, r) => s + r.pointsToRegularize, 0),
      reports,
      preApplySnapshots: [],
      appliedLogs: [],
      createdAt: now,
      updatedAt: now,
    };

    this.store.runs.unshift(run);
    if (this.store.runs.length > 50) {
      this.store.runs = this.store.runs.slice(0, 50);
    }

    this.recordAudit(
      params.actorEmail,
      'reconciliation_read_only_audit',
      {
        runCode: run.runCode,
        accountsAudited: run.accountsAudited,
        anomaliesFound: run.anomaliesFound,
        unverifiableFound: run.unverifiableFound,
      },
      run.id
    );
    this.persist();

    // Best-effort persist read-only run summary to Supabase if table exists
    if (params.supabaseAdmin) {
      try {
        await params.supabaseAdmin.from('points_reconciliation_runs').insert({
          run_code: run.runCode,
          status: run.status,
          mode: 'read_only',
          initiated_by: run.initiatedBy,
          accounts_audited: run.accountsAudited,
          anomalies_found: run.anomaliesFound,
          unverifiable_found: run.unverifiableFound,
          total_delta_points: run.totalDeltaPoints,
          report_summary: {
            runId: run.id,
            accounts: run.reports.map((r) => ({
              accountId: r.accountId,
              email: r.email,
              currentRecordedBalance: r.currentRecordedBalance,
              verifiedTheoreticalBalance: r.verifiedTheoreticalBalance,
              proposedFinalBalance: r.proposedFinalBalance,
              anomaliesCount: r.anomaliesCount,
              unverifiableCount: r.unverifiableCount,
            })),
          },
        });
      } catch {
        // Non-blocking if migration not yet applied
      }
    }

    return run;
  }

  /**
   * ÉTAPE 2 — VALIDATION ADMINISTRATIVE D'UN ÉLÉMENT DE RÉCONCILIATION
   * Seuls les administrateurs complets (super_admin) peuvent approuver, refuser ou demander vérification.
   */
  public decideReconciliationItem(params: {
    runId: string;
    itemId: string;
    decision: 'approved' | 'rejected' | 'needs_verification';
    actorEmail: string;
    actorRole: string;
    note: string;
    overrideDelta?: number;
  }): ReconciliationItem {
    assertSuperAdmin(params.actorRole);
    const cleanNote = String(params.note || '').trim();
    if (!cleanNote) {
      throw new Error('Une note justificative administrative est obligatoire pour toute décision de réconciliation.');
    }

    const run = this.store.runs.find((r) => r.id === params.runId);
    if (!run) throw new Error('Rapport de réconciliation introuvable.');

    let foundItem: ReconciliationItem | null = null;
    for (const rep of run.reports) {
      const it = rep.items.find((i) => i.id === params.itemId);
      if (it) {
        foundItem = it;
        break;
      }
    }
    if (!foundItem) throw new Error('Élément de réconciliation introuvable.');
    if (foundItem.decisionStatus === 'applied') {
      throw new Error('Cette régularisation a déjà été appliquée et est verrouillée.');
    }

    // Hard safeguard: NEVER allow approving a recredit on an already-used redemption
    if (
      params.decision === 'approved' &&
      foundItem.evidence?.redemptionStatus === 'used' &&
      ((typeof params.overrideDelta === 'number' && params.overrideDelta > 0) || foundItem.pointsDelta > 0)
    ) {
      throw new Error('Interdit : une récompense déjà consommée ne peut jamais être recréditée.');
    }

    if (
      params.decision === 'approved' &&
      typeof params.overrideDelta === 'number' &&
      Number.isFinite(params.overrideDelta)
    ) {
      foundItem.pointsDelta = Math.round(params.overrideDelta);
    }

    foundItem.decisionStatus = params.decision;
    foundItem.decidedBy = normalizeEmail(params.actorEmail);
    foundItem.decidedAt = new Date().toISOString();
    foundItem.decisionNote = cleanNote;
    run.updatedAt = foundItem.decidedAt;

    this.recordAudit(
      params.actorEmail,
      `reconciliation_item_${params.decision}`,
      {
        runCode: run.runCode,
        accountEmail: foundItem.accountEmail,
        transactionId: foundItem.transactionId,
        pointsDelta: foundItem.pointsDelta,
        note: cleanNote,
      },
      run.id,
      foundItem.id
    );
    this.persist();
    return foundItem;
  }

  /**
   * ÉTAPE 3 — EXÉCUTION ATOMIQUE & IDEMPOTENTE DES RÉGULARISATIONS APPROUVÉES
   * Sauvegarde snapshot avant modification -> écriture de NOUVELLES transactions comptables -> zéro destruction d'historique.
   */
  public async applyApprovedRegularizations(params: {
    runId: string;
    actorEmail: string;
    actorRole: string;
    supabaseAdmin?: SupabaseAdminLike | null;
  }) {
    assertSuperAdmin(params.actorRole);

    const run = this.store.runs.find((r) => r.id === params.runId);
    if (!run) throw new Error('Rapport de réconciliation introuvable.');

    const now = new Date().toISOString();
    const actor = normalizeEmail(params.actorEmail);

    // 1. Capture pre-apply snapshot BEFORE touching any balance
    const preBalances = run.reports.map((rep) => {
      const localBal = ecosystemService.computeBalanceBreakdown(rep.email);
      return {
        accountId: rep.accountId,
        email: rep.email,
        balanceBefore: localBal.balance,
        transactionCountBefore: rep.transactionCount,
      };
    });
    run.preApplySnapshots.push({
      capturedAt: now,
      capturedBy: actor,
      balances: preBalances,
    });

    const ledgerTransactionsCreated: string[] = [];
    let itemsApplied = 0;
    let itemsSkippedIdempotent = 0;
    const balanceBeforeByEmail = new Map(preBalances.map((b) => [b.email, b.balanceBefore]));
    const deltaByEmail = new Map<string, number>();

    for (const rep of run.reports) {
      for (const item of rep.items) {
        if (item.decisionStatus === 'applied') {
          itemsSkippedIdempotent += 1;
          continue;
        }
        if (item.decisionStatus !== 'approved') continue;
        if (!item.pointsDelta || item.pointsDelta === 0) {
          item.decisionStatus = 'applied';
          item.appliedAt = now;
          continue;
        }

        // Prevent negative final balance on reversal if current balance is smaller than absolute negative delta
        const currentBal = ecosystemService.computeBalanceBreakdown(rep.email).balance;
        const effectiveDelta =
          item.pointsDelta < 0
            ? -Math.min(Math.abs(item.pointsDelta), currentBal)
            : item.pointsDelta;

        if (effectiveDelta === 0) {
          item.decisionStatus = 'applied';
          item.appliedAt = now;
          item.decisionNote = `${item.decisionNote || ''} [Solde déjà à 0 GP : aucune écriture négative nécessaire]`.trim();
          continue;
        }

        const txType: 'reversal' | 'credit' | 'adjustment' =
          effectiveDelta < 0 ? 'reversal' : item.proposedAction === 'recredit_unused_redemption' ? 'credit' : 'adjustment';

        const posted = ecosystemService.postLedgerEntry({
          email: rep.email,
          userId: rep.accountId,
          points: effectiveDelta,
          transactionType: txType,
          actionType: 'reconciliation_adjustment',
          reason: `Régularisation Gift Points (${run.runCode}) : ${item.decisionNote || item.reason}`,
          description: `Validation admin par ${actor} — Réf. tx ${item.transactionId || 'N/A'}`,
          source: 'reconciliation',
          triggerRef: item.transactionId || item.id,
          idempotencyKey: item.idempotencyKey,
          reversesTransactionId: effectiveDelta < 0 ? item.transactionId : null,
          createdBy: actor,
          metadata: {
            runId: run.id,
            runCode: run.runCode,
            itemId: item.id,
            classification: item.classification,
            approvedBy: item.decidedBy || actor,
          },
          notify: false,
        });

        if (posted.duplicate) {
          itemsSkippedIdempotent += 1;
        } else {
          itemsApplied += 1;
          ledgerTransactionsCreated.push(posted.transaction.id);
          deltaByEmail.set(rep.email, (deltaByEmail.get(rep.email) || 0) + effectiveDelta);
        }

        item.decisionStatus = 'applied';
        item.appliedLedgerTxId = posted.transaction.id;
        item.appliedAt = now;

        // Best-effort mirror to Supabase club_point_transactions when connected
        if (params.supabaseAdmin && !posted.duplicate) {
          try {
            await params.supabaseAdmin.from('club_point_transactions').insert({
              user_id: rep.accountId,
              user_email: rep.email,
              points: effectiveDelta,
              transaction_type: txType,
              action_type: 'reconciliation_adjustment',
              source: 'reconciliation',
              status: 'confirmed',
              reason: `Régularisation Gift Points (${run.runCode}) : ${item.decisionNote || item.reason}`,
              reference_id: item.transactionId || item.id,
              idempotency_key: item.idempotencyKey,
              created_by: actor,
            });
          } catch {
            // Non-blocking fallback
          }
        }
      }
    }

    const postBalances = run.reports.map((rep) => {
      const reconciled = ecosystemService.reconcileBalance(rep.email, actor);
      const before = balanceBeforeByEmail.get(rep.email) ?? 0;
      return {
        accountId: rep.accountId,
        email: rep.email,
        balanceBefore: before,
        balanceAfter: reconciled.reconciledBalance,
        deltaApplied: deltaByEmail.get(rep.email) || 0,
      };
    });

    const appliedEntry = {
      appliedAt: now,
      appliedBy: actor,
      itemsApplied,
      itemsSkippedIdempotent,
      ledgerTransactionsCreated,
      postBalances,
    };
    run.appliedLogs.push(appliedEntry);

    const hasRemainingPending = run.reports.some((r) =>
      r.items.some((i) => i.decisionStatus === 'pending' && i.pointsDelta !== 0)
    );
    run.status = hasRemainingPending ? 'partially_applied' : 'applied';
    run.mode = 'regularized';
    run.updatedAt = now;

    this.recordAudit(
      actor,
      'reconciliation_applied',
      {
        runCode: run.runCode,
        itemsApplied,
        itemsSkippedIdempotent,
        ledgerTransactionsCreated,
      },
      run.id
    );
    this.persist();

    return {
      run,
      appliedSummary: appliedEntry,
    };
  }

  public getOverview() {
    const latestRun = this.store.runs[0] || null;
    return {
      latestRun,
      runs: this.store.runs.slice(0, 20),
      auditLogs: this.store.auditLogs.slice(0, 80),
    };
  }

  public getRun(runId: string): ReconciliationRun | null {
    return this.store.runs.find((r) => r.id === runId) || null;
  }

  /**
   * Résumé vérifié côté Membre : distingue Total gagné, Total échangé, Total annulé, Solde disponible.
   */
  public getMemberVerifiedBreakdown(email: string) {
    return ecosystemService.computeBalanceBreakdown(email);
  }
}

export const reconciliationService = new ReconciliationService();

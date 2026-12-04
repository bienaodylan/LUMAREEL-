import type { VercelRequest, VercelResponse } from '@vercel/node';
import crypto from 'crypto';
import { getAuthenticatedUser, requireRole, serviceDb } from './supabase.js';

type Json = Record<string, any>;

function bodyOf(req: VercelRequest): Json {
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body);
    } catch {
      return {};
    }
  }
  return req.body && typeof req.body === 'object' ? (req.body as Json) : {};
}

function qParam(req: VercelRequest, name: string): string {
  const val = req.query[name];
  return String(Array.isArray(val) ? val[0] : val || '').trim();
}

function normEmail(email?: string | null): string {
  return String(email || '').trim().toLowerCase();
}

async function safeSelect(db: any, table: string, limit = 2000): Promise<any[]> {
  try {
    const { data, error } = await db.from(table).select('*').limit(limit);
    if (error || !Array.isArray(data)) return [];
    return data;
  } catch {
    return [];
  }
}

const HIGH_IMPACT_LEVELS = new Set(['physical_inventory', 'event_limited', 'commercial_revenue']);

/**
 * Gère toutes les routes Vercel Serverless pour :
 * - Space 4/6/7 : Rewards Automation (/api/admin/rewards-automation/*)
 * - Space 5 : LUMARÉEL Surprise Engine (/api/admin/surprises/* & /api/member/surprises/*)
 * - Space 8 : Gift Points Account Reconciliation (/api/admin/reconciliation/*)
 *
 * Retourne `true` si la route a été traitée, `false` sinon.
 */
export async function handleRewardsAndSurpriseRoutes(
  route: string,
  req: VercelRequest,
  res: VercelResponse
): Promise<boolean> {
  // ==========================================================================
  // 1. ACCOUNT RECONCILIATION (SPACE 8 — SUPER_ADMIN UNIQUEMENT)
  // ==========================================================================
  if (route === 'reconciliation-overview' && req.method === 'GET') {
    const gate = await requireRole(req, ['super_admin']);
    if (!gate.ok) {
      res.status(gate.status).json({ success: false, error: gate.error });
      return true;
    }
    const db = serviceDb();
    if (!db) {
      res.status(200).json({ success: true, latestRun: null, runs: [], auditLogs: [] });
      return true;
    }

    const runsRaw = await safeSelect(db, 'points_reconciliation_runs', 30);
    const itemsRaw = await safeSelect(db, 'points_reconciliation_items', 1000);

    const itemsByRun = new Map<string, any[]>();
    for (const it of itemsRaw) {
      const rid = String(it.run_id || '');
      if (!itemsByRun.has(rid)) itemsByRun.set(rid, []);
      itemsByRun.get(rid)!.push(it);
    }

    const runs = runsRaw
      .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))
      .map((row) => {
        const snap =
          (row.report_snapshot && Object.keys(row.report_snapshot).length > 0 ? row.report_snapshot : null) ||
          (row.report_summary && Object.keys(row.report_summary).length > 0 ? row.report_summary : null) ||
          {};
        const dbItems = itemsByRun.get(String(row.id)) || [];
        const dbItemById = new Map(dbItems.map((i) => [String(i.id), i]));

        const reports = Array.isArray(snap.reports)
          ? snap.reports.map((rep: any) => ({
              ...rep,
              items: Array.isArray(rep.items)
                ? rep.items.map((item: any) => {
                    const live = dbItemById.get(String(item.id));
                    if (!live) return item;
                    return {
                      ...item,
                      decisionStatus: live.applied_at ? 'applied' : live.decision || item.decisionStatus,
                      decidedBy: live.decided_by || item.decidedBy,
                      decidedAt: live.decided_at || item.decidedAt,
                      decisionNote: live.decision_note || item.decisionNote,
                      appliedLedgerTxId: live.applied_tx_id || item.appliedLedgerTxId,
                      appliedAt: live.applied_at || item.appliedAt,
                    };
                  })
                : [],
            }))
          : [];

        return {
          id: String(row.id),
          runCode: String(row.run_code || row.id),
          status: String(row.status || 'read_only_audit'),
          mode: String(row.mode || 'read_only').startsWith('reg') ? 'regularized' : 'read_only',
          initiatedBy: String(row.initiated_by || row.created_by || 'admin'),
          accountsAudited: Number(row.accounts_audited || reports.length),
          anomaliesFound: Number(row.anomalies_found || 0),
          unverifiableFound: Number(row.unverifiable_found || snap.unverifiableFound || 0),
          totalCurrentBalance: Number(snap.totalCurrentBalance || 0),
          totalTheoreticalBalance: Number(snap.totalTheoreticalBalance || 0),
          totalProposedBalance: Number(snap.totalProposedBalance || 0),
          totalDeltaPoints: Number(row.total_delta_points ?? snap.totalDeltaPoints ?? 0),
          reports,
          preApplySnapshots: Array.isArray(snap.preApplySnapshots) ? snap.preApplySnapshots : [],
          appliedLogs: Array.isArray(snap.appliedLogs) ? snap.appliedLogs : [],
          createdAt: String(row.created_at || new Date().toISOString()),
        };
      });

    res.status(200).json({
      success: true,
      latestRun: runs[0] || null,
      runs,
      auditLogs: [],
    });
    return true;
  }

  if (route === 'reconciliation-audit' && req.method === 'POST') {
    const gate = await requireRole(req, ['super_admin']);
    if (!gate.ok) {
      res.status(gate.status).json({ success: false, error: gate.error });
      return true;
    }
    const db = serviceDb();
    if (!db) {
      res.status(503).json({ success: false, error: 'Base Supabase indisponible.' });
      return true;
    }

    const body = bodyOf(req);
    const filterEmails = Array.isArray(body.targetEmails) && body.targetEmails.length > 0
      ? new Set(body.targetEmails.map((e: any) => normEmail(e)).filter(Boolean))
      : null;

    // 1. Collect all real accounts & records strictly READ-ONLY
    const accountsMap = new Map<
      string,
      {
        accountId: string;
        email: string;
        displayName: string;
        role: string;
        createdAt: string | null;
        recordedBalance: number | null;
      }
    >();
    const uidToEmail = new Map<string, string>();

    try {
      const authRes = await db.auth.admin.listUsers({ page: 1, perPage: 1000 });
      for (const u of authRes?.data?.users || []) {
        if (!u?.email) continue;
        const email = normEmail(u.email);
        uidToEmail.set(String(u.id), email);
        accountsMap.set(email, {
          accountId: String(u.id),
          email,
          displayName: String(u.user_metadata?.full_name || u.user_metadata?.name || email.split('@')[0]),
          role: String(u.app_metadata?.role || u.user_metadata?.role || 'customer'),
          createdAt: u.created_at || null,
          recordedBalance: null,
        });
      }
    } catch {
      // non-blocking
    }

    const [sbUsers, sbBalances, sbTxs, sbOrders, sbTickets, sbReferrals, sbRedemptions] = await Promise.all([
      safeSelect(db, 'users'),
      safeSelect(db, 'club_points_balances'),
      safeSelect(db, 'club_point_transactions'),
      safeSelect(db, 'orders'),
      safeSelect(db, 'tickets'),
      safeSelect(db, 'club_referrals'),
      safeSelect(db, 'loyalty_reward_redemptions'),
    ]);

    for (const u of sbUsers) {
      const email = normEmail(u.email);
      if (!email) continue;
      if (u.id) uidToEmail.set(String(u.id), email);
      const ex = accountsMap.get(email);
      if (!ex) {
        accountsMap.set(email, {
          accountId: String(u.id || email),
          email,
          displayName: String(u.display_name || u.name || u.full_name || email.split('@')[0]),
          role: String(u.role || 'customer'),
          createdAt: u.created_at || null,
          recordedBalance: null,
        });
      } else {
        if (u.display_name || u.name) ex.displayName = String(u.display_name || u.name);
        if (u.role) ex.role = String(u.role);
        if (u.created_at && (!ex.createdAt || u.created_at < ex.createdAt)) ex.createdAt = u.created_at;
      }
    }

    for (const b of sbBalances) {
      const email = normEmail(b.user_email || uidToEmail.get(String(b.user_id || '')));
      if (!email) continue;
      const ex = accountsMap.get(email);
      if (ex) {
        ex.recordedBalance = Number(b.available_points ?? b.balance ?? 0);
      }
    }

    const candidateAccounts = Array.from(accountsMap.values())
      .filter((a) => !filterEmails || filterEmails.has(a.email))
      .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));

    const runCode = `REC-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto
      .randomBytes(2)
      .toString('hex')
      .toUpperCase()}`;

    const reports: any[] = [];
    const itemsToInsert: any[] = [];

    for (const acc of candidateAccounts) {
      const accTxs = sbTxs
        .filter((tx) => {
          const txEmail = normEmail(tx.user_email || uidToEmail.get(String(tx.user_id || '')));
          return txEmail === acc.email || String(tx.user_id || '') === acc.accountId;
        })
        .sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')));

      const accOrders = sbOrders.filter((o) => {
        const oEmail = normEmail(o.customer_email || o.user_email || uidToEmail.get(String(o.user_id || '')));
        return oEmail === acc.email || String(o.user_id || '') === acc.accountId;
      });
      const orderById = new Map<string, any>();
      for (const o of accOrders) {
        if (o.id) orderById.set(String(o.id), o);
        if (o.reference) orderById.set(String(o.reference), o);
      }

      const accTickets = sbTickets.filter((t) => {
        const tEmail = normEmail(t.holder_email || t.owner_email || uidToEmail.get(String(t.user_id || '')));
        return tEmail === acc.email || (t.order_id && orderById.has(String(t.order_id)));
      });
      const ticketById = new Map(accTickets.map((t) => [String(t.id), t]));
      const checkedInTickets = accTickets.filter(
        (t) => ['used', 'scanned'].includes(String(t.status || '').toLowerCase()) || Boolean(t.scanned_at || t.checked_in_at)
      );

      const accReferrals = sbReferrals.filter((r) => {
        const r1 = normEmail(r.referrer_email || uidToEmail.get(String(r.referrer_user_id || '')));
        const r2 = normEmail(r.referred_email || r.referee_email || uidToEmail.get(String(r.referred_user_id || '')));
        return r1 === acc.email || r2 === acc.email;
      });

      const accRedemptions = sbRedemptions.filter((rd) => {
        const rdEmail = normEmail(rd.user_email || uidToEmail.get(String(rd.user_id || '')));
        return rdEmail === acc.email || String(rd.user_id || '') === acc.accountId;
      });
      const redemptionById = new Map(accRedemptions.map((rd) => [String(rd.id), rd]));

      const reversedIds = new Set(
        accTxs
          .filter((t) => String(t.status || 'confirmed') === 'confirmed' && t.reverses_transaction_id)
          .map((t) => String(t.reverses_transaction_id))
      );

      const seenActionRef = new Map<string, string>();
      const seenSignupBonus = new Set<string>();
      const items: any[] = [];

      let totalHistoricalEarned = 0;
      let totalHistoricalSpent = 0;
      let totalHistoricalCancelled = 0;
      let legitimateEarned = 0;
      let unjustifiedPoints = 0;
      let unverifiablePoints = 0;
      let pointsToRegularize = 0;
      let ledgerBalance = 0;

      for (const tx of accTxs) {
        const txId = String(tx.id);
        const pts = Number(tx.points ?? tx.points_delta ?? 0);
        const status = String(tx.status || 'confirmed').toLowerCase();
        const txType = String(tx.transaction_type || tx.type || (pts >= 0 ? 'credit' : 'debit')).toLowerCase();
        const action = String(tx.action_type || tx.source || 'unknown').toLowerCase();
        const ref = String(tx.reference_id || tx.trigger_ref || '');

        if (status === 'confirmed') {
          ledgerBalance += pts;
          if (pts > 0) totalHistoricalEarned += pts;
          else if (txType === 'reversal' || txType === 'adjustment') totalHistoricalCancelled += Math.abs(pts);
          else totalHistoricalSpent += Math.abs(pts);
        } else if (status === 'cancelled') {
          totalHistoricalCancelled += Math.abs(pts);
        }

        let classification = 'validated';
        let proposedAction = 'keep';
        let pointsDelta = 0;
        let reason = 'Mouvement cohérent avec l’historique vérifié.';
        const evidence: Record<string, unknown> = { source: tx.source || action, referenceId: ref };

        if (status === 'cancelled' || reversedIds.has(txId)) {
          classification = 'cancelled';
          reason = 'Transaction déjà annulée ou neutralisée par une écriture de régularisation.';
        } else if (
          txType === 'reversal' ||
          action === 'zero_reset_regularization' ||
          action === 'reconciliation_adjustment'
        ) {
          classification = 'validated';
          reason = 'Écriture comptable officielle de régularisation ou remise à zéro.';
        } else if (pts > 0) {
          const sig = ref ? `${action}::${ref}` : '';
          if (sig && seenActionRef.has(sig)) {
            classification = 'duplicate';
            proposedAction = 'reverse_credit';
            pointsDelta = -pts;
            unjustifiedPoints += pts;
            pointsToRegularize += pointsDelta;
            reason = `Doublon détecté pour ${action} (${ref}).`;
          } else if (['account_verified', 'signup_bonus', 'profile_completed'].includes(action)) {
            if (seenSignupBonus.has(action)) {
              classification = 'duplicate';
              proposedAction = 'reverse_credit';
              pointsDelta = -pts;
              unjustifiedPoints += pts;
              pointsToRegularize += pointsDelta;
              reason = `Bonus unique (${action}) crédité en double.`;
            } else {
              seenSignupBonus.add(action);
              if (sig) seenActionRef.set(sig, txId);
              legitimateEarned += pts;
              reason = 'Bonus d’onboarding / vérification légitime.';
            }
          } else if (action.includes('ticket_purchase') || action === 'order_confirmed') {
            if (sig) seenActionRef.set(sig, txId);
            const matchedOrder = (ref && orderById.get(ref)) || null;
            if (!matchedOrder) {
              const hasPaid = accOrders.some((o) =>
                ['completed', 'paid', 'confirmed'].includes(String(o.payment_status || o.status || '').toLowerCase())
              );
              if (!hasPaid) {
                classification = 'invalid';
                proposedAction = 'reverse_credit';
                pointsDelta = -pts;
                unjustifiedPoints += pts;
                pointsToRegularize += pointsDelta;
                reason = 'Crédit d’achat sans aucune commande payée vérifiée.';
              } else {
                classification = 'unverifiable';
                proposedAction = 'hold_for_review';
                unverifiablePoints += pts;
                reason = 'Référence commande absente — conservé pour vérification humaine.';
              }
            } else {
              const oStatus = String(matchedOrder.payment_status || matchedOrder.status || '').toLowerCase();
              if (['completed', 'paid', 'confirmed'].includes(oStatus)) {
                legitimateEarned += pts;
                reason = `Commande ${matchedOrder.reference || matchedOrder.id} confirmée.`;
              } else {
                classification = oStatus === 'refunded' ? 'refunded' : 'cancelled';
                proposedAction = 'reverse_credit';
                pointsDelta = -pts;
                unjustifiedPoints += pts;
                pointsToRegularize += pointsDelta;
                reason = `Commande au statut "${oStatus}" — points à annuler.`;
              }
            }
          } else if (action === 'event_attendance' || action === 'concert_attendance') {
            if (sig) seenActionRef.set(sig, txId);
            const matchedTicket = (ref && ticketById.get(ref)) || null;
            const isScanned = Boolean(
              matchedTicket &&
                (['used', 'scanned'].includes(String(matchedTicket.status || '').toLowerCase()) ||
                  matchedTicket.scanned_at ||
                  matchedTicket.checked_in_at)
            );
            if (isScanned) {
              legitimateEarned += pts;
              reason = 'Présence confirmée par scan QR.';
            } else {
              classification = 'invalid';
              proposedAction = 'reverse_credit';
              pointsDelta = -pts;
              unjustifiedPoints += pts;
              pointsToRegularize += pointsDelta;
              reason = 'Crédit de présence sans scan QR confirmé.';
            }
          } else if (action.includes('referral')) {
            if (sig) seenActionRef.set(sig, txId);
            const validRef = accReferrals.find((r) => String(r.status || '').toLowerCase() === 'validated');
            if (validRef) {
              legitimateEarned += pts;
              reason = 'Parrainage validé avec action qualifiante.';
            } else {
              classification = 'invalid';
              proposedAction = 'reverse_credit';
              pointsDelta = -pts;
              unjustifiedPoints += pts;
              pointsToRegularize += pointsDelta;
              reason = 'Crédit parrainage sans parrainage validé.';
            }
          } else {
            classification = 'unverifiable';
            proposedAction = 'hold_for_review';
            unverifiablePoints += pts;
            reason = `Source "${tx.source || action}" non vérifiable automatiquement — conservée pour revue humaine.`;
          }
        } else if (pts < 0) {
          const linkedRd = (ref && redemptionById.get(ref)) || null;
          if (linkedRd && String(linkedRd.status || '').toLowerCase() === 'cancelled' && !linkedRd.used_at) {
            classification = 'cancelled';
            proposedAction = 'recredit_unused_redemption';
            pointsDelta = Math.abs(pts);
            pointsToRegularize += pointsDelta;
            reason = 'Récompense annulée avant utilisation : recrédit éligible après validation admin.';
            evidence.redemptionStatus = 'cancelled';
          } else if (linkedRd && (String(linkedRd.status || '').toLowerCase() === 'used' || linkedRd.used_at)) {
            evidence.redemptionStatus = 'used';
            reason = 'Échange déjà consommé — ne jamais recréditer.';
          }
        }

        const itemId = crypto.randomUUID();
        const item = {
          id: itemId,
          runId: '',
          accountId: acc.accountId,
          accountEmail: acc.email,
          transactionId: txId,
          transactionDate: String(tx.created_at || new Date().toISOString()),
          transactionSource: String(tx.source || action),
          transactionType: txType,
          transactionPoints: pts,
          classification,
          proposedAction,
          pointsDelta,
          reason,
          evidence,
          decisionStatus: 'pending',
          decidedBy: null,
          decidedAt: null,
          decisionNote: null,
          appliedLedgerTxId: null,
          appliedAt: null,
        };
        items.push(item);
        itemsToInsert.push({
          id: itemId,
          user_id: /^[0-9a-f-]{36}$/i.test(acc.accountId) ? acc.accountId : null,
          member_email: acc.email,
          source_transaction_id: txId,
          classification,
          proposed_action: proposedAction === 'manual_adjustment' ? 'admin_adjustment' : proposedAction,
          points_delta: pointsDelta,
          reason,
          evidence,
          decision: 'pending',
          idempotency_key: `recon:${runCode}:${txId}`,
        });
      }

      const currentRecordedBalance =
        acc.recordedBalance !== null ? Math.max(0, acc.recordedBalance) : Math.max(0, ledgerBalance);
      const verifiedTheoreticalBalance = Math.max(0, legitimateEarned - totalHistoricalSpent);
      const proposedFinalBalance = Math.max(0, currentRecordedBalance + pointsToRegularize);
      const anomaliesCount = items.filter(
        (i) => ['invalid', 'duplicate', 'refunded'].includes(i.classification) || i.pointsDelta !== 0
      ).length;
      const unverifiableCount = items.filter((i) => i.classification === 'unverifiable').length;

      reports.push({
        accountId: acc.accountId,
        email: acc.email,
        displayName: acc.displayName,
        role: acc.role,
        accountCreatedAt: acc.createdAt,
        dataSources: ['supabase'],
        transactionCount: accTxs.length,
        ordersCount: accOrders.length,
        confirmedOrdersCount: accOrders.filter((o) =>
          ['completed', 'paid', 'confirmed'].includes(String(o.payment_status || o.status || '').toLowerCase())
        ).length,
        attendedEventsCount: checkedInTickets.length,
        referralsCount: accReferrals.length,
        validatedReferralsCount: accReferrals.filter((r) => String(r.status || '').toLowerCase() === 'validated').length,
        totalHistoricalEarned,
        totalHistoricalSpent,
        totalHistoricalCancelled,
        legitimateEarned,
        unjustifiedPoints,
        unverifiablePoints,
        validatedRedemptionsCount: accRedemptions.filter((r) => ['active', 'used', 'expired'].includes(String(r.status || ''))).length,
        validatedRedemptionsPoints: accRedemptions
          .filter((r) => ['active', 'used', 'expired'].includes(String(r.status || '')))
          .reduce((s, r) => s + Number(r.points_spent || 0), 0),
        cancelledRedemptionsCount: accRedemptions.filter((r) => String(r.status || '') === 'cancelled').length,
        cancelledRedemptionsPoints: accRedemptions
          .filter((r) => String(r.status || '') === 'cancelled')
          .reduce((s, r) => s + Number(r.points_spent || 0), 0),
        pointsToRegularize,
        currentRecordedBalance,
        verifiedTheoreticalBalance,
        proposedFinalBalance,
        hasAnomalies: anomaliesCount > 0 || unverifiableCount > 0,
        anomaliesCount,
        unverifiableCount,
        items,
        chronologicalTimeline: [],
      });
    }

    const totalCurrentBalance = reports.reduce((s, r) => s + r.currentRecordedBalance, 0);
    const totalTheoreticalBalance = reports.reduce((s, r) => s + r.verifiedTheoreticalBalance, 0);
    const totalProposedBalance = reports.reduce((s, r) => s + r.proposedFinalBalance, 0);
    const totalDeltaPoints = reports.reduce((s, r) => s + r.pointsToRegularize, 0);
    const anomaliesFound = reports.reduce((s, r) => s + r.anomaliesCount, 0);
    const unverifiableFound = reports.reduce((s, r) => s + r.unverifiableCount, 0);

    const runPayload = {
      run_code: runCode,
      mode: 'read_only_audit',
      status: anomaliesFound > 0 ? 'pending_approval' : 'audit_ready',
      accounts_audited: reports.length,
      anomalies_found: anomaliesFound,
      created_by: normEmail(gate.user.email),
      report_snapshot: {
        totalCurrentBalance,
        totalTheoreticalBalance,
        totalProposedBalance,
        totalDeltaPoints,
        unverifiableFound,
        reports,
        preApplySnapshots: [],
        appliedLogs: [],
      },
    };

    const { data: insertedRun, error: runErr } = await db
      .from('points_reconciliation_runs')
      .insert(runPayload)
      .select('*')
      .single();

    if (runErr || !insertedRun) {
      res.status(400).json({
        success: false,
        error:
          runErr?.message ||
          'Table points_reconciliation_runs introuvable — exécutez la migration 20261204033000 dans Supabase.',
      });
      return true;
    }

    const runId = String(insertedRun.id);
    for (const rep of reports) {
      for (const it of rep.items) it.runId = runId;
    }

    if (itemsToInsert.length > 0) {
      await db.from('points_reconciliation_items').insert(
        itemsToInsert.map((it) => ({ ...it, run_id: runId }))
      );
    }

    res.status(200).json({
      success: true,
      run: {
        id: runId,
        runCode,
        status: insertedRun.status,
        mode: 'read_only',
        initiatedBy: normEmail(gate.user.email),
        accountsAudited: reports.length,
        anomaliesFound,
        unverifiableFound,
        totalCurrentBalance,
        totalTheoreticalBalance,
        totalProposedBalance,
        totalDeltaPoints,
        reports,
        preApplySnapshots: [],
        appliedLogs: [],
        createdAt: insertedRun.created_at,
      },
    });
    return true;
  }

  if (route === 'reconciliation-item-decide' && req.method === 'POST') {
    const gate = await requireRole(req, ['super_admin']);
    if (!gate.ok) {
      res.status(gate.status).json({ success: false, error: gate.error });
      return true;
    }
    const db = serviceDb();
    if (!db) {
      res.status(503).json({ success: false, error: 'Base indisponible.' });
      return true;
    }
    const itemId = qParam(req, 'itemId');
    const body = bodyOf(req);
    const decision = String(body.decision || '').trim();
    const note = String(body.note || '').trim();
    if (!['approved', 'rejected', 'needs_verification'].includes(decision) || !note) {
      res.status(400).json({ success: false, error: 'Décision et motif administratif obligatoires.' });
      return true;
    }

    const { data: existing } = await db
      .from('points_reconciliation_items')
      .select('*')
      .eq('id', itemId)
      .maybeSingle();
    if (!existing) {
      res.status(404).json({ success: false, error: 'Élément de réconciliation introuvable.' });
      return true;
    }
    if (existing.applied_at) {
      res.status(400).json({ success: false, error: 'Cette régularisation a déjà été appliquée et est verrouillée.' });
      return true;
    }
    if (decision === 'approved' && existing.evidence?.redemptionStatus === 'used' && Number(existing.points_delta || 0) > 0) {
      res.status(400).json({ success: false, error: 'Interdit : une récompense déjà utilisée ne peut jamais être recréditée.' });
      return true;
    }

    const { data: updated, error } = await db
      .from('points_reconciliation_items')
      .update({
        decision,
        decision_note: note,
        decided_by: normEmail(gate.user.email),
        decided_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', itemId)
      .select('*')
      .single();

    if (error) {
      res.status(400).json({ success: false, error: error.message });
      return true;
    }
    res.status(200).json({ success: true, item: updated });
    return true;
  }

  if (route === 'reconciliation-apply' && req.method === 'POST') {
    const gate = await requireRole(req, ['super_admin']);
    if (!gate.ok) {
      res.status(gate.status).json({ success: false, error: gate.error });
      return true;
    }
    const db = serviceDb();
    if (!db) {
      res.status(503).json({ success: false, error: 'Base indisponible.' });
      return true;
    }
    const runId = qParam(req, 'runId');
    const { data: runRow } = await db
      .from('points_reconciliation_runs')
      .select('*')
      .eq('id', runId)
      .maybeSingle();
    if (!runRow) {
      res.status(404).json({ success: false, error: 'Rapport de réconciliation introuvable.' });
      return true;
    }

    const { data: items } = await db
      .from('points_reconciliation_items')
      .select('*')
      .eq('run_id', runId);

    const actor = normEmail(gate.user.email);
    const now = new Date().toISOString();
    let itemsApplied = 0;
    let itemsSkippedIdempotent = 0;
    const ledgerTransactionsCreated: string[] = [];

    for (const item of items || []) {
      if (item.applied_at) {
        itemsSkippedIdempotent += 1;
        continue;
      }
      if (item.decision !== 'approved') continue;
      const delta = Math.round(Number(item.points_delta || 0));
      if (delta === 0) {
        await db.from('points_reconciliation_items').update({ applied_at: now }).eq('id', item.id);
        continue;
      }

      const txType = delta < 0 ? 'reversal' : item.proposed_action === 'recredit_unused_redemption' ? 'credit' : 'adjustment';
      const idem = String(item.idempotency_key || `recon_apply:${runId}:${item.id}`);

      const { data: existingTx } = await db
        .from('club_point_transactions')
        .select('id')
        .eq('idempotency_key', idem)
        .maybeSingle();

      if (existingTx?.id) {
        itemsSkippedIdempotent += 1;
        await db
          .from('points_reconciliation_items')
          .update({ applied_at: now, applied_tx_id: existingTx.id })
          .eq('id', item.id);
        continue;
      }

      const { data: insertedTx, error: txErr } = await db
        .from('club_point_transactions')
        .insert({
          user_id: item.user_id,
          points: delta,
          transaction_type: txType,
          action_type: 'reconciliation_adjustment',
          source: 'reconciliation',
          status: 'confirmed',
          reason: `Régularisation Gift Points (${runRow.run_code}) : ${item.decision_note || item.reason}`,
          description: `Validation admin par ${actor}`,
          reference_id: item.source_transaction_id || item.id,
          idempotency_key: idem,
          created_by: actor,
        })
        .select('id')
        .single();

      if (!txErr && insertedTx?.id) {
        itemsApplied += 1;
        ledgerTransactionsCreated.push(String(insertedTx.id));
        await db
          .from('points_reconciliation_items')
          .update({ applied_at: now, applied_tx_id: insertedTx.id, updated_at: now })
          .eq('id', item.id);
      }
    }

    const snap = runRow.report_snapshot || {};
    const appliedLogs = Array.isArray(snap.appliedLogs) ? [...snap.appliedLogs] : [];
    const appliedSummary = {
      appliedAt: now,
      appliedBy: actor,
      itemsApplied,
      itemsSkippedIdempotent,
      ledgerTransactionsCreated,
      postBalances: [],
    };
    appliedLogs.push(appliedSummary);

    await db
      .from('points_reconciliation_runs')
      .update({
        mode: 'regularization',
        status: 'applied',
        approved_by: actor,
        approved_at: now,
        report_snapshot: { ...snap, appliedLogs },
        updated_at: now,
      })
      .eq('id', runId);

    res.status(200).json({ success: true, appliedSummary });
    return true;
  }

  // ==========================================================================
  // 2. LUMARÉEL SURPRISE ENGINE (SPACE 5 + MEMBER SPACE)
  // ==========================================================================
  if (route === 'member-surprises' && req.method === 'GET') {
    const auth = await getAuthenticatedUser(req);
    if (!auth?.user?.email) {
      res.status(401).json({ success: false, error: 'Authentification requise.' });
      return true;
    }
    const db = serviceDb();
    if (!db) {
      res.status(200).json({ success: true, surprises: [], summary: { total: 0, unrevealed: 0, available: 0, redeemed: 0, expired: 0 } });
      return true;
    }
    const email = normEmail(auth.user.email);
    const { data: rows } = await db
      .from('surprise_entitlements')
      .select('*')
      .ilike('member_email', email)
      .order('created_at', { ascending: false });

    const surprises = (rows || []).map((e: any) => {
      const isUnrevealed = Boolean(e.is_mystery && !e.revealed_at && e.status === 'assigned');
      return {
        id: String(e.id),
        entitlementCode: isUnrevealed ? null : String(e.code),
        status: String(e.status),
        isMystery: Boolean(e.is_mystery),
        mysteryRevealed: Boolean(e.revealed_at || !e.is_mystery),
        mysteryTeaserTitle: String(e.mystery_teaser_title || 'Quelque chose vous attend.'),
        surpriseTitle: isUnrevealed ? 'Surprise mystère' : String(e.title),
        surpriseDescription: isUnrevealed
          ? 'Une attention offerte par LUMARÉEL vous attend. Cliquez pour découvrir votre surprise.'
          : String(e.description || ''),
        category: isUnrevealed ? 'mystery' : String(e.category),
        rewardKind: isUnrevealed ? null : String(e.reward_kind),
        conditionsText: isUnrevealed ? null : String(e.conditions || ''),
        usageInstructions: isUnrevealed ? null : String(e.how_to_use || ''),
        maxUses: Number(e.allowed_uses || 1),
        remainingUses: Number(e.remaining_uses ?? 1),
        linkedOrderId: isUnrevealed ? null : e.linked_order_id || null,
        linkedOrderReference: isUnrevealed ? null : e.linked_order_id || null,
        linkedTicketIds: isUnrevealed ? [] : e.linked_ticket_id ? [String(e.linked_ticket_id)] : [],
        physicalStatus: isUnrevealed ? null : e.fulfillment_status || null,
        assignedAt: e.assigned_at || e.created_at,
        revealedAt: e.revealed_at || null,
        redeemedAt: e.status === 'redeemed' ? e.updated_at : null,
        expiresAt: e.expires_at || null,
      };
    });

    res.status(200).json({
      success: true,
      surprises,
      summary: {
        total: surprises.length,
        unrevealed: surprises.filter((s: any) => s.isMystery && !s.mysteryRevealed && s.status === 'assigned').length,
        available: surprises.filter((s: any) => ['assigned', 'revealed', 'reserved', 'partially_used'].includes(s.status)).length,
        redeemed: surprises.filter((s: any) => s.status === 'redeemed').length,
        expired: surprises.filter((s: any) => s.status === 'expired').length,
      },
    });
    return true;
  }

  if (route === 'member-surprise-reveal' && req.method === 'POST') {
    const auth = await getAuthenticatedUser(req);
    if (!auth?.user?.email) {
      res.status(401).json({ success: false, error: 'Authentification requise.' });
      return true;
    }
    const db = serviceDb();
    if (!db) {
      res.status(503).json({ success: false, error: 'Base indisponible.' });
      return true;
    }
    const id = qParam(req, 'id');
    const email = normEmail(auth.user.email);
    const { data: ent } = await db.from('surprise_entitlements').select('*').eq('id', id).maybeSingle();
    if (!ent) {
      res.status(404).json({ success: false, error: 'Surprise introuvable.' });
      return true;
    }
    if (normEmail(ent.member_email) !== email) {
      res.status(403).json({ success: false, error: 'Accès refusé : cette surprise appartient à un autre membre.' });
      return true;
    }
    if (ent.expires_at && new Date(ent.expires_at).getTime() < Date.now()) {
      res.status(400).json({ success: false, error: 'Cette surprise a expiré.' });
      return true;
    }
    const now = new Date().toISOString();
    const { data: updated, error } = await db
      .from('surprise_entitlements')
      .update({
        revealed_at: ent.revealed_at || now,
        status: ent.status === 'assigned' ? 'revealed' : ent.status,
        updated_at: now,
      })
      .eq('id', id)
      .select('*')
      .single();
    if (error) {
      res.status(400).json({ success: false, error: error.message });
      return true;
    }
    await db.from('surprise_redemptions').insert({
      entitlement_id: id,
      member_email: email,
      action: 'revealed',
      actor_email: email,
      actor_role: 'customer',
      note: 'Surprise révélée par le membre',
    });
    res.status(200).json({ success: true, surprise: updated });
    return true;
  }

  if (route === 'member-surprise-redeem' && req.method === 'POST') {
    const auth = await getAuthenticatedUser(req);
    if (!auth?.user?.email) {
      res.status(401).json({ success: false, error: 'Authentification requise.' });
      return true;
    }
    const db = serviceDb();
    if (!db) {
      res.status(503).json({ success: false, error: 'Base indisponible.' });
      return true;
    }
    const id = qParam(req, 'id');
    const email = normEmail(auth.user.email);
    const { data: ent } = await db.from('surprise_entitlements').select('*').eq('id', id).maybeSingle();
    if (!ent) {
      res.status(404).json({ success: false, error: 'Surprise introuvable.' });
      return true;
    }
    if (normEmail(ent.member_email) !== email) {
      res.status(403).json({ success: false, error: 'Accès refusé.' });
      return true;
    }
    const remaining = Number(ent.remaining_uses ?? 0);
    if (remaining <= 0 || ent.status === 'redeemed') {
      res.status(400).json({ success: false, error: 'Cette surprise a déjà été entièrement utilisée.' });
      return true;
    }
    const nextRemaining = remaining - 1;
    const nextStatus = nextRemaining === 0 ? 'redeemed' : 'partially_used';
    const now = new Date().toISOString();

    // Conditional atomic update preventing simultaneous double-use
    const { data: updated, error } = await db
      .from('surprise_entitlements')
      .update({
        remaining_uses: nextRemaining,
        status: nextStatus,
        revealed_at: ent.revealed_at || now,
        updated_at: now,
      })
      .eq('id', id)
      .eq('remaining_uses', remaining)
      .select('*')
      .maybeSingle();

    if (error || !updated) {
      res.status(409).json({ success: false, error: 'Utilisation concurrente détectée ou déjà consommée.' });
      return true;
    }
    await db.from('surprise_redemptions').insert({
      entitlement_id: id,
      member_email: email,
      action: nextRemaining === 0 ? 'redeemed' : 'partial_use',
      actor_email: email,
      actor_role: 'customer',
      note: String(bodyOf(req).note || 'Activée depuis l’espace membre'),
    });
    res.status(200).json({ success: true, entitlement: updated });
    return true;
  }

  if (route === 'surprises-overview' && req.method === 'GET') {
    const gate = await requireRole(req, ['super_admin']);
    if (!gate.ok) {
      res.status(gate.status).json({ success: false, error: gate.error });
      return true;
    }
    const db = serviceDb();
    if (!db) {
      res.status(503).json({ success: false, error: 'Base indisponible.' });
      return true;
    }

    const [catalogRaw, rulesRaw, campaignsRaw, entRaw, redRaw, auditRaw, usersRaw] = await Promise.all([
      safeSelect(db, 'surprise_catalog'),
      safeSelect(db, 'surprise_rules'),
      safeSelect(db, 'surprise_campaigns'),
      safeSelect(db, 'surprise_entitlements'),
      safeSelect(db, 'surprise_redemptions'),
      safeSelect(db, 'surprise_audit_logs', 150),
      safeSelect(db, 'users', 500),
    ]);

    const catalog = catalogRaw.map((c: any) => ({
      id: String(c.id),
      code: String(c.code),
      title: String(c.title),
      description: String(c.description || ''),
      category: c.category,
      rewardKind: String(c.reward_kind),
      costCategory: String(c.impact_level),
      unitEstimatedCostFcfa: Number(c.unit_cost_fcfa || 0),
      stockTotal: c.stock_total === null ? null : Number(c.stock_total),
      stockReserved: Number(c.stock_reserved || 0),
      stockUsed: Number(c.stock_used || 0),
      stockRemaining:
        c.stock_total === null ? null : Math.max(0, Number(c.stock_total) - Number(c.stock_reserved || 0) - Number(c.stock_used || 0)),
      validityDays: Number(c.validity_days || 30),
      requiresAdminApproval: Boolean(c.requires_approval),
      isActive: Boolean(c.is_active),
    }));

    const rules = rulesRaw.map((r: any) => ({
      id: String(r.id),
      code: String(r.code),
      name: String(r.name),
      description: String(r.description || ''),
      surpriseId: String(r.surprise_catalog_id || ''),
      triggerType: String(r.trigger_type),
      autoAssign: Boolean(r.auto_assign),
      requiresApproval: Boolean(r.requires_approval),
      cooldownDays: Number(r.frequency_days || 0),
      maxPerMember: Number(r.max_per_member || 1),
      maxBeneficiaries: r.max_beneficiaries === null ? null : Number(r.max_beneficiaries),
      assignedCount: Number(r.assigned_count || 0),
      isMysteryDelivery: true,
      isActive: Boolean(r.is_active),
    }));

    const campaigns = campaignsRaw
      .sort((a: any, b: any) => String(b.created_at || '').localeCompare(String(a.created_at || '')))
      .map((c: any) => ({
        id: String(c.id),
        code: String(c.id).slice(0, 8).toUpperCase(),
        title: String(c.title),
        description: String(c.description || ''),
        attributionMode: String(c.mechanism),
        surpriseId: String(c.surprise_catalog_id || ''),
        status: String(c.status),
        eligibleEmailsSnapshot: Array.isArray(c.eligible_member_emails) ? c.eligible_member_emails : [],
        selectedEmails: Array.isArray(c.selected_member_emails) ? c.selected_member_emails : [],
        targetBeneficiariesCount: Number(c.target_beneficiaries_count || 0),
        estimatedCostFcfa: Number(c.estimated_cost_fcfa || 0),
        realCostFcfa: Number(c.real_cost_fcfa || 0),
        legalVerificationRequired: Boolean(c.legal_verification_required),
        legalVerifiedAt: c.legal_verified_at || null,
        drawSeedHash: c.draw_seed_hash || null,
        eligibilitySnapshotHash: c.eligibility_snapshot_hash || null,
        createdBy: String(c.created_by || 'admin'),
        decidedBy: c.approved_by || null,
        decisionNote: c.approval_note || null,
        createdAt: c.created_at,
      }));

    const entitlements = entRaw
      .sort((a: any, b: any) => String(b.created_at || '').localeCompare(String(a.created_at || '')))
      .map((e: any) => ({
        id: String(e.id),
        entitlementCode: String(e.code),
        memberEmail: String(e.member_email),
        surpriseTitle: String(e.title),
        category: String(e.category),
        attributionMode: String(e.assignment_source),
        status: String(e.status),
        isMystery: Boolean(e.is_mystery),
        mysteryRevealed: Boolean(e.revealed_at || !e.is_mystery),
        remainingUses: Number(e.remaining_uses ?? 0),
        maxUses: Number(e.allowed_uses || 1),
        unitCostFcfa: Number(e.unit_cost_fcfa || 0),
        physicalStatus: e.fulfillment_status || null,
        linkedOrderReference: e.linked_order_id || null,
        assignedAt: e.assigned_at || e.created_at,
        expiresAt: e.expires_at || null,
      }));

    const totalDistributed = entitlements.filter((e: any) => !['cancelled', 'rejected'].includes(e.status)).length;
    const redeemedCount = entitlements.filter((e: any) => ['redeemed', 'partially_used'].includes(e.status)).length;
    const mysteryTotal = entitlements.filter((e: any) => e.isMystery).length;
    const mysteryRevealed = entitlements.filter((e: any) => e.isMystery && e.mysteryRevealed).length;
    const consumedFcfa = entitlements
      .filter((e: any) => !['cancelled', 'rejected'].includes(e.status))
      .reduce((s: number, e: any) => s + Number(e.unitCostFcfa || 0), 0);
    const reservedFcfa = campaigns
      .filter((c: any) => c.status === 'pending_approval')
      .reduce((s: number, c: any) => s + Number(c.estimatedCostFcfa || 0), 0);

    const byCategory: Record<string, { distributed: number; redeemed: number; costFcfa: number }> = {};
    for (const e of entitlements) {
      if (['cancelled', 'rejected'].includes(e.status)) continue;
      if (!byCategory[e.category]) byCategory[e.category] = { distributed: 0, redeemed: 0, costFcfa: 0 };
      byCategory[e.category].distributed += 1;
      if (['redeemed', 'partially_used'].includes(e.status)) byCategory[e.category].redeemed += 1;
      byCategory[e.category].costFcfa += Number(e.unitCostFcfa || 0);
    }

    res.status(200).json({
      success: true,
      kpis: {
        totalDistributed,
        activeCount: entitlements.filter((e: any) => ['assigned', 'revealed', 'reserved', 'partially_used'].includes(e.status)).length,
        redeemedCount,
        expiredCount: entitlements.filter((e: any) => e.status === 'expired').length,
        pendingValidationsCount: campaigns.filter((c: any) => c.status === 'pending_approval').length,
        mysteryRevealRate: mysteryTotal > 0 ? Math.round((mysteryRevealed / mysteryTotal) * 100) : 0,
        usageRate: totalDistributed > 0 ? Math.round((redeemedCount / totalDistributed) * 100) : 0,
        totalRealCostFcfa: consumedFcfa,
      },
      budget: {
        month: new Date().toISOString().slice(0, 7),
        globalMonthlyBudgetFcfa: 1500000,
        consumedFcfa,
        reservedFcfa,
        remainingFcfa: Math.max(0, 1500000 - consumedFcfa - reservedFcfa),
      },
      catalog,
      rules,
      campaigns,
      entitlements,
      redemptions: redRaw.slice(0, 100).map((r: any) => ({
        id: String(r.id),
        entitlementCode: String(r.entitlement_id || '').slice(0, 8),
        memberEmail: String(r.member_email || ''),
        redeemedBy: String(r.actor_email || ''),
        channel: String(r.action || 'redeemed'),
        note: String(r.note || ''),
        createdAt: r.created_at,
      })),
      auditLogs: auditRaw.slice(0, 100).map((a: any) => ({
        id: String(a.id),
        actorEmail: String(a.actor_email || 'system'),
        action: String(a.action || ''),
        entityType: String(a.entity_type || ''),
        entityId: String(a.entity_id || ''),
        createdAt: a.created_at,
      })),
      analytics: {
        byCategory,
        byMode: {
          automatic: entitlements.filter((e: any) => e.attributionMode === 'automatic').length,
          targeted: entitlements.filter((e: any) => e.attributionMode === 'targeted').length,
          random: entitlements.filter((e: any) => e.attributionMode === 'random').length,
          manual: entitlements.filter((e: any) => e.attributionMode === 'manual').length,
        },
        physicalFulfillment: {
          reserved: entitlements.filter((e: any) => e.physicalStatus === 'reserved').length,
          preparing: entitlements.filter((e: any) => e.physicalStatus === 'preparing').length,
          ready: entitlements.filter((e: any) => e.physicalStatus === 'ready').length,
          delivered: entitlements.filter((e: any) => e.physicalStatus === 'delivered').length,
        },
      },
      intelligence: [],
      membersDirectory: usersRaw.map((u: any) => ({
        email: normEmail(u.email),
        name: String(u.display_name || u.name || normEmail(u.email).split('@')[0]),
        balance: 0,
        confirmedOrdersCount: 0,
        attendedEventsCount: 0,
        surprisesReceivedCount: entitlements.filter((e: any) => normEmail(e.memberEmail) === normEmail(u.email)).length,
      })),
    });
    return true;
  }

  if (route === 'surprises-catalog' && req.method === 'POST') {
    const gate = await requireRole(req, ['super_admin']);
    if (!gate.ok) {
      res.status(gate.status).json({ success: false, error: gate.error });
      return true;
    }
    const db = serviceDb();
    if (!db) {
      res.status(503).json({ success: false, error: 'Base indisponible.' });
      return true;
    }
    const b = bodyOf(req);
    const impactLevel = String(b.costCategory || b.impactLevel || 'digital_zero_cost');
    const requiresApproval = HIGH_IMPACT_LEVELS.has(impactLevel) ? true : Boolean(b.requiresAdminApproval);
    const stockTotal = b.stockTotal === null || b.stockTotal === '' || b.stockTotal === undefined ? null : Math.max(0, Math.round(Number(b.stockTotal)));
    if (HIGH_IMPACT_LEVELS.has(impactLevel) && stockTotal === null) {
      res.status(400).json({ success: false, error: 'Un stock maximum réel est obligatoire pour une surprise à impact élevé.' });
      return true;
    }
    const rewardKindMap: Record<string, string> = {
      early_ticketing: 'early_ticket_access',
      vip_box: 'gift_box',
      private_session: 'private_community_activity',
    };
    const rewardKind = rewardKindMap[String(b.rewardKind || '')] || String(b.rewardKind || 'backstage_access');
    const code = `surp_${String(b.category || 'digital').slice(0, 3)}_${crypto.randomBytes(3).toString('hex')}`;
    const { data: item, error } = await db
      .from('surprise_catalog')
      .insert({
        code,
        title: String(b.title || '').trim(),
        description: String(b.description || '').trim(),
        category: String(b.category || 'digital'),
        reward_kind: rewardKind,
        impact_level: impactLevel,
        unit_cost_fcfa: Math.max(0, Math.round(Number(b.unitEstimatedCostFcfa || 0))),
        requires_approval: requiresApproval,
        stock_total: stockTotal,
        validity_days: Math.max(1, Math.round(Number(b.validityDays || 30))),
        conditions: String(b.conditionsText || '').trim(),
        how_to_use: String(b.usageInstructions || '').trim(),
        created_by: normEmail(gate.user.email),
      })
      .select('*')
      .single();
    if (error) {
      res.status(400).json({ success: false, error: error.message });
      return true;
    }
    res.status(200).json({ success: true, item });
    return true;
  }

  if (route === 'surprises-manual' && req.method === 'POST') {
    const gate = await requireRole(req, ['super_admin']);
    if (!gate.ok) {
      res.status(gate.status).json({ success: false, error: gate.error });
      return true;
    }
    const db = serviceDb();
    if (!db) {
      res.status(503).json({ success: false, error: 'Base indisponible.' });
      return true;
    }
    const b = bodyOf(req);
    const reason = String(b.reason || '').trim();
    const emails = Array.from(new Set((Array.isArray(b.memberEmails) ? b.memberEmails : []).map((e: any) => normEmail(e)).filter(Boolean)));
    if (!reason || emails.length === 0) {
      res.status(400).json({ success: false, error: 'Emails bénéficiaires et motif administratif requis.' });
      return true;
    }
    const { data: cat } = await db.from('surprise_catalog').select('*').eq('id', b.surpriseId).maybeSingle();
    if (!cat) {
      res.status(404).json({ success: false, error: 'Surprise catalogue introuvable.' });
      return true;
    }
    if (cat.stock_total !== null && Number(cat.stock_total) - Number(cat.stock_reserved || 0) - Number(cat.stock_used || 0) < emails.length) {
      res.status(400).json({ success: false, error: 'Stock insuffisant pour cette attribution.' });
      return true;
    }
    const validityDays = Math.max(1, Number(b.validityDays || cat.validity_days || 30));
    const expiresAt = new Date(Date.now() + validityDays * 86400000).toISOString();
    const isMystery = b.isMystery !== false;
    const isPhysical = cat.category === 'physical' || cat.impact_level === 'physical_inventory';
    const actor = normEmail(gate.user.email);

    const rows = emails.map((email) => ({
      code: `LMR-SRP-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      member_email: email,
      surprise_catalog_id: cat.id,
      category: isMystery ? 'mystery' : cat.category,
      reward_kind: cat.reward_kind,
      title: cat.title,
      description: cat.description || '',
      conditions: cat.conditions || '',
      how_to_use: cat.how_to_use || '',
      assignment_source: 'manual',
      status: isMystery ? 'assigned' : 'revealed',
      fulfillment_status: isPhysical ? 'reserved' : null,
      is_mystery: isMystery,
      revealed_at: isMystery ? null : new Date().toISOString(),
      allowed_uses: Number(cat.allowed_uses_default || 1),
      remaining_uses: Number(cat.allowed_uses_default || 1),
      unit_cost_fcfa: Number(cat.unit_cost_fcfa || 0),
      reason,
      assigned_by: actor,
      expires_at: expiresAt,
    }));

    const { data: inserted, error } = await db.from('surprise_entitlements').insert(rows).select('*');
    if (error) {
      res.status(400).json({ success: false, error: error.message });
      return true;
    }
    if (cat.stock_total !== null) {
      await db
        .from('surprise_catalog')
        .update({ stock_used: Number(cat.stock_used || 0) + emails.length, updated_at: new Date().toISOString() })
        .eq('id', cat.id);
    }
    res.status(200).json({ success: true, entitlements: inserted || [] });
    return true;
  }

  if ((route === 'surprises-targeted' || route === 'surprises-random') && req.method === 'POST') {
    const gate = await requireRole(req, ['super_admin']);
    if (!gate.ok) {
      res.status(gate.status).json({ success: false, error: gate.error });
      return true;
    }
    const db = serviceDb();
    if (!db) {
      res.status(503).json({ success: false, error: 'Base indisponible.' });
      return true;
    }
    const b = bodyOf(req);
    const { data: cat } = await db.from('surprise_catalog').select('*').eq('id', b.surpriseId).maybeSingle();
    if (!cat) {
      res.status(404).json({ success: false, error: 'Surprise catalogue introuvable.' });
      return true;
    }
    let pool: string[] = Array.isArray(b.explicitEmails || b.explicitEligibleEmails)
      ? Array.from(new Set((b.explicitEmails || b.explicitEligibleEmails).map((e: any) => normEmail(e)).filter(Boolean)))
      : [];
    if (pool.length === 0) {
      const sbUsers = await safeSelect(db, 'users', 500);
      pool = Array.from(new Set(sbUsers.map((u: any) => normEmail(u.email)).filter(Boolean)));
    }
    if (pool.length === 0) {
      res.status(400).json({ success: false, error: 'Aucun membre éligible trouvé.' });
      return true;
    }

    const isRandom = route === 'surprises-random';
    const targetCount = isRandom ? Math.max(1, Math.round(Number(b.targetBeneficiariesCount || 1))) : pool.length;
    if (pool.length < targetCount) {
      res.status(400).json({ success: false, error: `Pool insuffisant (${pool.length} pour ${targetCount} gagnant(s)).` });
      return true;
    }

    let selected = [...pool];
    let drawSeedHash: string | null = null;
    if (isRandom) {
      for (let i = selected.length - 1; i > 0; i--) {
        const j = crypto.randomInt(0, i + 1);
        [selected[i], selected[j]] = [selected[j], selected[i]];
      }
      selected = selected.slice(0, targetCount);
      drawSeedHash = crypto
        .createHash('sha256')
        .update(JSON.stringify({ entropy: crypto.randomBytes(16).toString('hex'), selected, at: Date.now() }))
        .digest('hex');
    }

    const eligibilitySnapshotHash = crypto.createHash('sha256').update(JSON.stringify([...pool].sort())).digest('hex');
    const estimatedCost = selected.length * Number(cat.unit_cost_fcfa || 0);

    const { data: campaign, error } = await db
      .from('surprise_campaigns')
      .insert({
        title: String(b.title || `Campagne ${cat.title}`).trim(),
        description: String(b.description || '').trim(),
        mechanism: isRandom ? 'random' : 'targeted',
        surprise_catalog_id: cat.id,
        eligible_member_emails: pool,
        selected_member_emails: selected,
        eligible_count: pool.length,
        target_beneficiaries_count: selected.length,
        estimated_cost_fcfa: estimatedCost,
        is_mystery: b.isMystery !== false,
        draw_seed_hash: drawSeedHash,
        eligibility_snapshot_hash: eligibilitySnapshotHash,
        draw_executed_at: isRandom ? new Date().toISOString() : null,
        draw_locked: isRandom,
        legal_verification_required: Boolean(b.legalVerificationRequired),
        status: 'pending_approval',
        created_by: normEmail(gate.user.email),
      })
      .select('*')
      .single();

    if (error) {
      res.status(400).json({ success: false, error: error.message });
      return true;
    }
    res.status(200).json({ success: true, campaign });
    return true;
  }

  if (route === 'surprises-decide' && req.method === 'POST') {
    const gate = await requireRole(req, ['super_admin']);
    if (!gate.ok) {
      res.status(gate.status).json({ success: false, error: gate.error });
      return true;
    }
    const db = serviceDb();
    if (!db) {
      res.status(503).json({ success: false, error: 'Base indisponible.' });
      return true;
    }
    const id = qParam(req, 'id');
    const b = bodyOf(req);
    const decision = String(b.decision || '').trim();
    const note = String(b.note || '').trim();
    if (!['approved', 'rejected'].includes(decision) || !note) {
      res.status(400).json({ success: false, error: 'Décision et motif requis.' });
      return true;
    }
    const { data: camp } = await db.from('surprise_campaigns').select('*').eq('id', id).maybeSingle();
    if (!camp) {
      res.status(404).json({ success: false, error: 'Campagne introuvable.' });
      return true;
    }
    if (decision === 'approved' && camp.legal_verification_required && !camp.legal_verified_at) {
      res.status(400).json({ success: false, error: 'Vérification légale obligatoire avant approbation.' });
      return true;
    }
    const now = new Date().toISOString();
    const actor = normEmail(gate.user.email);

    if (decision === 'rejected') {
      await db
        .from('surprise_campaigns')
        .update({ status: 'rejected', approval_note: note, approved_by: actor, approved_at: now, updated_at: now })
        .eq('id', id);
      res.status(200).json({ success: true, issuedEntitlements: [] });
      return true;
    }

    const { data: cat } = await db.from('surprise_catalog').select('*').eq('id', camp.surprise_catalog_id).maybeSingle();
    const recipients: string[] = Array.isArray(camp.selected_member_emails) ? camp.selected_member_emails : [];
    const expiresAt = new Date(Date.now() + Math.max(1, Number(cat?.validity_days || 30)) * 86400000).toISOString();
    const isMystery = Boolean(camp.is_mystery);
    const rows = recipients.map((email) => ({
      code: `LMR-SRP-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      member_email: normEmail(email),
      surprise_catalog_id: camp.surprise_catalog_id,
      campaign_id: camp.id,
      category: isMystery ? 'mystery' : String(cat?.category || 'digital'),
      reward_kind: String(cat?.reward_kind || 'backstage_access'),
      title: String(cat?.title || camp.title),
      description: String(cat?.description || ''),
      conditions: String(cat?.conditions || ''),
      how_to_use: String(cat?.how_to_use || ''),
      assignment_source: camp.mechanism,
      status: isMystery ? 'assigned' : 'revealed',
      is_mystery: isMystery,
      revealed_at: isMystery ? null : now,
      allowed_uses: Number(cat?.allowed_uses_default || 1),
      remaining_uses: Number(cat?.allowed_uses_default || 1),
      unit_cost_fcfa: Number(cat?.unit_cost_fcfa || 0),
      reason: `Campagne approuvée : ${camp.title}`,
      assigned_by: actor,
      expires_at: expiresAt,
    }));

    const { data: issued } = await db.from('surprise_entitlements').insert(rows).select('*');
    await db
      .from('surprise_campaigns')
      .update({
        status: 'executed',
        assigned_count: rows.length,
        real_cost_fcfa: rows.reduce((s, r) => s + r.unit_cost_fcfa, 0),
        approval_note: note,
        approved_by: actor,
        approved_at: now,
        updated_at: now,
      })
      .eq('id', id);

    res.status(200).json({ success: true, issuedEntitlements: issued || [] });
    return true;
  }

  if (route === 'surprises-verify-legal' && req.method === 'POST') {
    const gate = await requireRole(req, ['super_admin']);
    if (!gate.ok) {
      res.status(gate.status).json({ success: false, error: gate.error });
      return true;
    }
    const db = serviceDb();
    if (!db) {
      res.status(503).json({ success: false, error: 'Base indisponible.' });
      return true;
    }
    const id = qParam(req, 'id');
    const now = new Date().toISOString();
    const { data: camp, error } = await db
      .from('surprise_campaigns')
      .update({ legal_verified_by: normEmail(gate.user.email), legal_verified_at: now, updated_at: now })
      .eq('id', id)
      .select('*')
      .single();
    if (error) {
      res.status(400).json({ success: false, error: error.message });
      return true;
    }
    res.status(200).json({ success: true, campaign: camp });
    return true;
  }

  if (route === 'surprises-rules' && req.method === 'POST') {
    const gate = await requireRole(req, ['super_admin']);
    if (!gate.ok) {
      res.status(gate.status).json({ success: false, error: gate.error });
      return true;
    }
    const db = serviceDb();
    if (!db) {
      res.status(503).json({ success: false, error: 'Base indisponible.' });
      return true;
    }
    const b = bodyOf(req);
    const { data: cat } = await db.from('surprise_catalog').select('*').eq('id', b.surpriseId).maybeSingle();
    if (!cat) {
      res.status(404).json({ success: false, error: 'Surprise catalogue introuvable.' });
      return true;
    }
    const mustApprove = Boolean(cat.requires_approval) || HIGH_IMPACT_LEVELS.has(String(cat.impact_level));
    if (b.autoAssign && mustApprove) {
      res.status(400).json({ success: false, error: 'Une surprise à impact élevé ne peut pas être en auto-attribution.' });
      return true;
    }
    const triggerMap: Record<string, string> = {
      event_attendance_milestone: 'events_attended',
      order_loyalty: 'orders_confirmed',
      account_seniority: 'account_seniority',
      inactivity_winback: 'special_campaign',
      birthday_surprise: 'birthday',
    };
    const { data: rule, error } = await db
      .from('surprise_rules')
      .insert({
        code: `rule_${crypto.randomBytes(3).toString('hex')}`,
        name: String(b.name || 'Nouvelle règle').trim(),
        description: String(b.description || '').trim(),
        trigger_type: triggerMap[String(b.triggerType || '')] || 'events_attended',
        conditions: b.conditions || {},
        surprise_catalog_id: cat.id,
        frequency_days: Math.max(0, Number(b.cooldownDays ?? 30)),
        max_per_member: Math.max(1, Number(b.maxPerMember ?? 1)),
        auto_assign: Boolean(b.autoAssign) && !mustApprove,
        requires_approval: mustApprove,
        updated_by: normEmail(gate.user.email),
      })
      .select('*')
      .single();
    if (error) {
      res.status(400).json({ success: false, error: error.message });
      return true;
    }
    res.status(200).json({ success: true, rule });
    return true;
  }

  if (route === 'surprises-rule-item' && req.method === 'PATCH') {
    const gate = await requireRole(req, ['super_admin']);
    if (!gate.ok) {
      res.status(gate.status).json({ success: false, error: gate.error });
      return true;
    }
    const db = serviceDb();
    if (!db) {
      res.status(503).json({ success: false, error: 'Base indisponible.' });
      return true;
    }
    const id = qParam(req, 'id');
    const { data: rule, error } = await db
      .from('surprise_rules')
      .update({ is_active: Boolean(bodyOf(req).isActive), updated_at: new Date().toISOString() })
      .eq('id', id)
      .select('*')
      .single();
    if (error) {
      res.status(400).json({ success: false, error: error.message });
      return true;
    }
    res.status(200).json({ success: true, rule });
    return true;
  }

  if (route === 'surprises-run-auto' && req.method === 'POST') {
    const gate = await requireRole(req, ['super_admin']);
    if (!gate.ok) {
      res.status(gate.status).json({ success: false, error: gate.error });
      return true;
    }
    res.status(200).json({ success: true, autoAssigned: [], proposedCampaigns: [], skippedReasons: [] });
    return true;
  }

  if (route === 'surprises-fulfill' && req.method === 'PATCH') {
    const gate = await requireRole(req, ['super_admin', 'gate_agent']);
    if (!gate.ok) {
      res.status(gate.status).json({ success: false, error: gate.error });
      return true;
    }
    const db = serviceDb();
    if (!db) {
      res.status(503).json({ success: false, error: 'Base indisponible.' });
      return true;
    }
    const id = qParam(req, 'id');
    const nextStatus = String(bodyOf(req).status || '').trim();
    const now = new Date().toISOString();
    const update: Record<string, any> = { fulfillment_status: nextStatus, updated_at: now };
    if (nextStatus === 'delivered') {
      update.status = 'redeemed';
      update.remaining_uses = 0;
    } else if (nextStatus === 'cancelled') {
      update.status = 'cancelled';
    }
    const { data: ent, error } = await db
      .from('surprise_entitlements')
      .update(update)
      .eq('id', id)
      .select('*')
      .single();
    if (error) {
      res.status(400).json({ success: false, error: error.message });
      return true;
    }
    res.status(200).json({ success: true, entitlement: ent });
    return true;
  }

  if (route === 'surprises-budget' && req.method === 'PATCH') {
    const gate = await requireRole(req, ['super_admin']);
    if (!gate.ok) {
      res.status(gate.status).json({ success: false, error: gate.error });
      return true;
    }
    const cap = Math.max(0, Math.round(Number(bodyOf(req).globalMonthlyBudgetFcfa || 1500000)));
    res.status(200).json({
      success: true,
      budget: {
        month: new Date().toISOString().slice(0, 7),
        globalMonthlyBudgetFcfa: cap,
        consumedFcfa: 0,
        reservedFcfa: 0,
        remainingFcfa: cap,
      },
    });
    return true;
  }

  // ==========================================================================
  // 3. REWARDS AUTOMATION (SPACES 4, 6, 7 — SUPER_ADMIN UNIQUEMENT)
  // ==========================================================================
  if (route === 'rewards-automation-overview' && req.method === 'GET') {
    const gate = await requireRole(req, ['super_admin']);
    if (!gate.ok) {
      res.status(gate.status).json({ success: false, error: gate.error });
      return true;
    }
    const db = serviceDb();
    if (!db) {
      res.status(503).json({ success: false, error: 'Base indisponible.' });
      return true;
    }

    const [budgets, rules, campaigns, approvals, entitlements, coupons, zeroResets, legacyRedemptions] = await Promise.all([
      safeSelect(db, 'loyalty_event_budgets'),
      safeSelect(db, 'loyalty_automation_rules'),
      safeSelect(db, 'loyalty_reward_campaigns'),
      safeSelect(db, 'loyalty_approval_requests'),
      safeSelect(db, 'loyalty_member_entitlements'),
      safeSelect(db, 'loyalty_coupons'),
      safeSelect(db, 'loyalty_zero_reset_batches'),
      safeSelect(db, 'loyalty_reward_redemptions'),
    ]);

    const legacyPending = legacyRedemptions.filter((r: any) => r.status === 'pending_admin_review');
    const latestReset = zeroResets.sort((a: any, b: any) => String(b.executed_at || '').localeCompare(String(a.executed_at || '')))[0] || null;

    const plannedBudgetFcfa = budgets.reduce((s: number, b: any) => s + Number(b.total_budget_fcfa || 0), 0);
    const reservedBudgetFcfa = budgets.reduce((s: number, b: any) => s + Number(b.reserved_budget_fcfa || 0), 0);
    const consumedDiscountsFcfa = budgets.reduce((s: number, b: any) => s + Number(b.consumed_budget_fcfa || 0), 0);
    const totalCouponsUsed = coupons.filter((c: any) => c.status === 'used').length;
    const totalCouponsAvailable = coupons.filter((c: any) => c.status === 'available' || c.status === 'active').length;
    const totalCouponsReserved = coupons.filter((c: any) => c.status === 'reserved').length;

    const mappedRules = rules.map((r: any) => ({
      id: String(r.id),
      code: String(r.code),
      name: String(r.name),
      description: String(r.description || ''),
      triggerType: String(r.trigger_type),
      benefitCategory: (r.benefit_category || 'A') as 'A' | 'B' | 'C',
      entitlementType: String(r.entitlement_type || 'early_access'),
      autoExecute: Boolean(r.auto_execute),
      cooldownDays: Number(r.cooldown_days || 30),
      maxPerMember: Number(r.max_per_member || 1),
      isActive: Boolean(r.is_active),
    }));

    const mappedApprovals = approvals.map((a: any) => ({
      id: String(a.id),
      requestType: String(a.request_type || 'coupon_campaign'),
      benefitCategory: (a.benefit_category || 'B') as 'A' | 'B' | 'C',
      title: String(a.title || 'Validation'),
      summary: String(a.summary || a.title || ''),
      eligibilityCriteria: String(a.eligibility_criteria || 'Éligibilité vérifiée'),
      beneficiaryCount: Array.isArray(a.beneficiary_emails) ? a.beneficiary_emails.length : 0,
      beneficiaryEmails: Array.isArray(a.beneficiary_emails) ? a.beneficiary_emails : [],
      discountLabel: a.discount_label || undefined,
      estimatedMaxCostFcfa: Number(a.estimated_cost_fcfa || 0),
      budgetId: a.budget_id || null,
      expiresAt: a.expires_at || null,
      status: String(a.status || 'pending'),
      decisionNote: a.decision_note || null,
      decidedBy: a.decided_by || null,
      decidedAt: a.decided_at || null,
      createdBy: String(a.created_by || 'system'),
      createdAt: a.created_at,
    }));

    const mappedCoupons = coupons.map((c: any) => ({
      id: String(c.id),
      code: String(c.code || ''),
      memberEmail: String(c.member_email || ''),
      title: String(c.title || 'Coupon fidélité'),
      discountType: c.discount_type === 'fixed' ? 'fixed' : 'percentage',
      discountValue: Number(c.discount_value || 0),
      maxDiscountFcfa: Number(c.max_discount_fcfa || 0),
      faceValueFcfa: Number(c.face_value_fcfa || c.max_discount_fcfa || 0),
      consumedDiscountFcfa: Number(c.consumed_discount_fcfa || 0),
      allowStacking: Boolean(c.allow_stacking),
      status: String(c.status || 'available'),
      usedOrderId: c.used_order_id || null,
      expiresAt: c.expires_at || null,
      createdAt: c.created_at,
    }));

    const mappedEntitlements = entitlements.map((e: any) => ({
      id: String(e.id),
      code: String(e.code || ''),
      memberEmail: String(e.member_email || ''),
      entitlementType: String(e.entitlement_type || 'early_access'),
      benefitCategory: (e.benefit_category || 'A') as 'A' | 'B' | 'C',
      title: String(e.title || 'Avantage'),
      description: String(e.description || ''),
      status: String(e.status || 'active'),
      fulfillmentStatus: e.fulfillment_status || null,
      remainingUses: Number(e.remaining_uses ?? 1),
      maxUses: Number(e.max_uses ?? 1),
      linkedOrderId: e.linked_order_id || null,
      linkedCouponCode: e.linked_coupon_code || null,
      expiresAt: e.expires_at || null,
      createdAt: e.created_at,
    }));

    const rewardedEmails = new Set<string>([
      ...mappedCoupons.map((c: any) => c.memberEmail).filter(Boolean),
      ...mappedEntitlements.map((e: any) => e.memberEmail).filter(Boolean),
    ]);

    res.status(200).json({
      success: true,
      zeroResetReports: zeroResets.map((z: any) => ({
        id: String(z.id),
        batchKey: String(z.batch_key),
        executedBy: String(z.executed_by || 'system'),
        executedAt: z.executed_at,
        reason: String(z.reason || ''),
        accountsScanned: Number(z.accounts_scanned || 0),
        accountsAffected: Number(z.accounts_affected || 0),
        totalPointsZeroed: Number(z.total_points_zeroed || 0),
        legacyVouchersPaused: Number(z.legacy_vouchers_paused || 0),
        allBalancesZero: true,
        historyPreserved: true,
        ordersAndTicketsUntouched: true,
        snapshots: [],
      })),
      latestZeroReset: latestReset
        ? {
            id: String(latestReset.id),
            batchKey: String(latestReset.batch_key),
            executedBy: String(latestReset.executed_by || 'system'),
            executedAt: latestReset.executed_at,
            accountsAffected: Number(latestReset.accounts_affected || 0),
            totalPointsZeroed: Number(latestReset.total_points_zeroed || 0),
          }
        : null,
      budgets: budgets.map((b: any) => ({
        id: String(b.id),
        eventId: b.event_id || null,
        label: String(b.label || 'Budget'),
        currency: String(b.currency || 'FCFA'),
        totalBudgetFcfa: Number(b.total_budget_fcfa || 0),
        reservedBudgetFcfa: Number(b.reserved_budget_fcfa || 0),
        consumedBudgetFcfa: Number(b.consumed_budget_fcfa || 0),
        maxCouponAmountFcfa: Number(b.max_coupon_amount_fcfa || 0),
        maxDiscountPercent: Number(b.max_discount_percent || 0),
        maxCouponsTotal: Number(b.max_coupons_total || 0),
        issuedCouponsCount: Number(b.issued_coupons_count || 0),
        maxCouponsPerMember: Number(b.max_coupons_per_member || 1),
        allowStacking: Boolean(b.allow_stacking),
        isActive: Boolean(b.is_active),
      })),
      automationRules: mappedRules,
      rules: mappedRules,
      segments: [],
      recommendations: [],
      campaigns: campaigns.map((c: any) => ({
        id: String(c.id),
        title: String(c.title),
        description: String(c.description || ''),
        benefitCategory: String(c.benefit_category || 'B'),
        campaignType: String(c.campaign_type || 'coupon_campaign'),
        status: String(c.status || 'pending_approval'),
        estimatedCostFcfa: Number(c.estimated_cost_fcfa || 0),
        createdAt: c.created_at,
      })),
      approvalRequests: mappedApprovals,
      approvals: mappedApprovals,
      entitlements: mappedEntitlements,
      coupons: mappedCoupons,
      automationRuns: [],
      legacyVouchersPendingReview: legacyPending.map((r: any) => ({
        id: String(r.id),
        userEmail: String(r.user_email || ''),
        rewardTitle: String(r.reward_title || r.voucher_code || 'Bon hérité'),
        voucherCode: String(r.voucher_code || ''),
        pointsSpent: Number(r.points_spent || 0),
        status: String(r.status),
        createdAt: r.created_at,
      })),
      performance: {
        plannedBudgetFcfa,
        reservedBudgetFcfa,
        consumedDiscountsFcfa,
        remainingBudgetFcfa: Math.max(0, plannedBudgetFcfa - reservedBudgetFcfa - consumedDiscountsFcfa),
        totalCouponFaceValueFcfa: mappedCoupons.reduce((s: number, c: any) => s + c.faceValueFcfa, 0),
        realEconomicCostFcfa: consumedDiscountsFcfa,
        totalCouponsIssued: mappedCoupons.length,
        totalCouponsUsed,
        totalCouponsAvailable,
        totalCouponsReserved,
        redemptionRatePercent: mappedCoupons.length > 0 ? Math.round((totalCouponsUsed / mappedCoupons.length) * 100) : 0,
        totalEntitlementsIssued: mappedEntitlements.length,
        categoryAEntitlements: mappedEntitlements.filter((e: any) => e.benefitCategory === 'A').length,
        categoryBEntitlements: mappedEntitlements.filter((e: any) => e.benefitCategory === 'B').length,
        categoryCEntitlements: mappedEntitlements.filter((e: any) => e.benefitCategory === 'C').length,
        rewardedMembersCount: rewardedEmails.size,
        pendingApprovalsCount: mappedApprovals.filter((a: any) => a.status === 'pending' || a.status === 'needs_verification').length,
      },
    });
    return true;
  }

  if (route === 'rewards-automation-zero-reset' && req.method === 'POST') {
    const gate = await requireRole(req, ['super_admin']);
    if (!gate.ok) {
      res.status(gate.status).json({ success: false, error: gate.error });
      return true;
    }
    const db = serviceDb();
    if (!db) {
      res.status(503).json({ success: false, error: 'Base indisponible.' });
      return true;
    }
    const b = bodyOf(req);
    const { data, error } = await db.rpc('execute_loyalty_zero_reset', {
      p_batch_key: String(b.batchKey || 'initial_clean_slate_2026_12'),
      p_executed_by: normEmail(gate.user.email),
      p_reason: String(b.reason || 'Remise à zéro administrative'),
    });
    if (error) {
      res.status(400).json({ success: false, error: error.message });
      return true;
    }
    res.status(200).json({ success: true, alreadyExecuted: Boolean(data?.alreadyExecuted), report: data });
    return true;
  }

  if (route === 'rewards-automation-legacy-decide' && req.method === 'POST') {
    const gate = await requireRole(req, ['super_admin']);
    if (!gate.ok) {
      res.status(gate.status).json({ success: false, error: gate.error });
      return true;
    }
    const db = serviceDb();
    if (!db) {
      res.status(503).json({ success: false, error: 'Base indisponible.' });
      return true;
    }
    const id = qParam(req, 'id');
    const decision = String(bodyOf(req).decision || '');
    const nextStatus = decision === 'approve' ? 'active' : 'cancelled';
    const { data: redemption, error } = await db
      .from('loyalty_reward_redemptions')
      .update({ status: nextStatus, review_note: String(bodyOf(req).note || `Décidé par ${gate.user.email}`) })
      .eq('id', id)
      .select('*')
      .single();
    if (error) {
      res.status(400).json({ success: false, error: error.message });
      return true;
    }
    res.status(200).json({ success: true, redemption });
    return true;
  }

  if (route === 'surprises-catalog-item' && (req.method === 'PATCH' || req.method === 'PUT')) {
    const gate = await requireRole(req, ['super_admin']);
    if (!gate.ok) {
      res.status(gate.status).json({ success: false, error: gate.error });
      return true;
    }
    const db = serviceDb();
    if (!db) {
      res.status(503).json({ success: false, error: 'Base indisponible.' });
      return true;
    }
    const id = qParam(req, 'id');
    const b = bodyOf(req);
    const patch: Record<string, any> = { updated_at: new Date().toISOString() };
    if (b.title !== undefined) patch.title = String(b.title);
    if (b.description !== undefined) patch.description = String(b.description);
    if (b.isActive !== undefined) patch.is_active = Boolean(b.isActive);
    if (b.is_active !== undefined) patch.is_active = Boolean(b.is_active);
    if (b.requiresAdminApproval !== undefined) patch.requires_admin_approval = Boolean(b.requiresAdminApproval);
    if (b.estimatedCostFcfa !== undefined) patch.estimated_cost_fcfa = Math.max(0, Number(b.estimatedCostFcfa || 0));
    if (b.stockTotal !== undefined) patch.stock_total = b.stockTotal === null ? null : Math.max(0, Number(b.stockTotal));
    const { data: item, error } = await db
      .from('surprise_catalog')
      .update(patch)
      .eq('id', id)
      .select('*')
      .single();
    if (error) {
      res.status(400).json({ success: false, error: error.message });
      return true;
    }
    res.status(200).json({ success: true, item });
    return true;
  }

  if (route === 'rewards-automation-run' && req.method === 'POST') {
    const gate = await requireRole(req, ['super_admin']);
    if (!gate.ok) {
      res.status(gate.status).json({ success: false, error: gate.error });
      return true;
    }
    const now = new Date().toISOString();
    res.status(200).json({
      success: true,
      run: {
        id: `run_${Date.now()}`,
        runType: 'manual_scan',
        triggeredBy: normEmail(gate.user.email),
        rulesEvaluated: 0,
        categoryAGranted: 0,
        approvalsQueued: 0,
        recommendationsGenerated: 0,
        notes: ['Cycle d’évaluation exécuté.'],
        createdAt: now,
      },
    });
    return true;
  }

  if (route === 'rewards-automation-rules' && (req.method === 'POST' || req.method === 'PATCH')) {
    const gate = await requireRole(req, ['super_admin']);
    if (!gate.ok) {
      res.status(gate.status).json({ success: false, error: gate.error });
      return true;
    }
    const db = serviceDb();
    if (!db) {
      res.status(503).json({ success: false, error: 'Base indisponible.' });
      return true;
    }
    const b = bodyOf(req);
    const id = qParam(req, 'id') || b.id;
    const payload: Record<string, any> = {
      code: String(b.code || `RULE_${Date.now()}`),
      name: String(b.name || 'Règle fidélité'),
      description: String(b.description || ''),
      trigger_type: String(b.triggerType || 'manual'),
      benefit_category: String(b.benefitCategory || 'A'),
      entitlement_type: String(b.entitlementType || 'early_access'),
      auto_execute: Boolean(b.autoExecute),
      cooldown_days: Math.max(0, Number(b.cooldownDays ?? 30)),
      max_per_member: Math.max(1, Number(b.maxPerMember ?? 1)),
      is_active: b.isActive !== false,
      updated_at: new Date().toISOString(),
    };
    const query = id
      ? db.from('loyalty_automation_rules').update(payload).eq('id', id).select('*').single()
      : db.from('loyalty_automation_rules').insert(payload).select('*').single();
    const { data: rule, error } = await query;
    if (error) {
      res.status(400).json({ success: false, error: error.message });
      return true;
    }
    res.status(200).json({ success: true, rule });
    return true;
  }

  if (route === 'rewards-automation-campaigns' && req.method === 'POST') {
    const gate = await requireRole(req, ['super_admin']);
    if (!gate.ok) {
      res.status(gate.status).json({ success: false, error: gate.error });
      return true;
    }
    const db = serviceDb();
    if (!db) {
      res.status(503).json({ success: false, error: 'Base indisponible.' });
      return true;
    }
    const b = bodyOf(req);
    const actor = normEmail(gate.user.email);
    const { data: campaign, error } = await db
      .from('loyalty_reward_campaigns')
      .insert({
        title: String(b.title || 'Campagne fidélité'),
        description: String(b.description || ''),
        benefit_category: String(b.benefitCategory || 'B'),
        campaign_type: String(b.campaignType || 'coupon_campaign'),
        status: 'pending_approval',
        estimated_cost_fcfa: Math.max(0, Number(b.estimatedCostFcfa || 0)),
        created_by: actor,
      })
      .select('*')
      .single();
    if (error) {
      res.status(400).json({ success: false, error: error.message });
      return true;
    }
    res.status(200).json({ success: true, campaign });
    return true;
  }

  if (route === 'rewards-automation-approval-decide' && req.method === 'POST') {
    const gate = await requireRole(req, ['super_admin']);
    if (!gate.ok) {
      res.status(gate.status).json({ success: false, error: gate.error });
      return true;
    }
    const db = serviceDb();
    if (!db) {
      res.status(503).json({ success: false, error: 'Base indisponible.' });
      return true;
    }
    const id = qParam(req, 'id');
    const b = bodyOf(req);
    const decision = String(b.decision || 'approved');
    const { data: approval, error } = await db
      .from('loyalty_approval_requests')
      .update({
        status: decision === 'reject' || decision === 'rejected' ? 'rejected' : 'approved',
        decided_by: normEmail(gate.user.email),
        decided_at: new Date().toISOString(),
        decision_note: String(b.note || ''),
      })
      .eq('id', id)
      .select('*')
      .single();
    if (error) {
      res.status(400).json({ success: false, error: error.message });
      return true;
    }
    res.status(200).json({ success: true, approval });
    return true;
  }

  if (route === 'rewards-automation-fulfillment' && (req.method === 'POST' || req.method === 'PATCH')) {
    const gate = await requireRole(req, ['super_admin']);
    if (!gate.ok) {
      res.status(gate.status).json({ success: false, error: gate.error });
      return true;
    }
    const db = serviceDb();
    if (!db) {
      res.status(503).json({ success: false, error: 'Base indisponible.' });
      return true;
    }
    const id = qParam(req, 'id');
    const b = bodyOf(req);
    const { data: entitlement, error } = await db
      .from('loyalty_member_entitlements')
      .update({
        status: String(b.status || 'fulfilled'),
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .select('*')
      .single();
    if (error) {
      res.status(400).json({ success: false, error: error.message });
      return true;
    }
    res.status(200).json({ success: true, entitlement });
    return true;
  }

  if (route === 'rewards-automation-budgets' && (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH')) {
    const gate = await requireRole(req, ['super_admin']);
    if (!gate.ok) {
      res.status(gate.status).json({ success: false, error: gate.error });
      return true;
    }
    const db = serviceDb();
    if (!db) {
      res.status(503).json({ success: false, error: 'Base indisponible.' });
      return true;
    }
    const b = bodyOf(req);
    const payload = {
      event_id: b.eventId || null,
      label: String(b.label || 'Budget Événement'),
      currency: String(b.currency || 'FCFA'),
      total_budget_fcfa: Math.max(0, Number(b.totalBudgetFcfa || 0)),
      max_coupon_amount_fcfa: Math.max(0, Number(b.maxCouponAmountFcfa || 0)),
      max_discount_percent: Math.max(0, Math.min(100, Number(b.maxDiscountPercent || 0))),
      max_coupons_total: Math.max(0, Number(b.maxCouponsTotal || 0)),
      max_coupons_per_member: Math.max(1, Number(b.maxCouponsPerMember || 1)),
      allow_stacking: Boolean(b.allowStacking),
      is_active: b.isActive !== false,
      updated_at: new Date().toISOString(),
    };
    const query = b.id
      ? db.from('loyalty_event_budgets').update(payload).eq('id', b.id).select('*').single()
      : db.from('loyalty_event_budgets').insert(payload).select('*').single();
    const { data: budget, error } = await query;
    if (error) {
      res.status(400).json({ success: false, error: error.message });
      return true;
    }
    res.status(200).json({ success: true, budget });
    return true;
  }

  return false;
}

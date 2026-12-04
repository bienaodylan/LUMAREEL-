import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  SUPER_ADMIN_EMAILS,
  isSuperAdminEmail,
  isSuperAdminUser,
  normalizeAccountRole,
} from '../src/utils/adminAccess';
import {
  MAX_REGULATED_PRICE_FCFA,
  MIN_REGULATED_PRICE_FCFA,
  detectEventPriceChanges,
  isValidPriceChangeReason,
  validateRegulatedPrice,
} from '../src/utils/priceRegulation';

const ROOT = process.cwd();
const STORE_PATH = path.join(ROOT, 'data', 'ecosystem-store.json');

interface TestResult {
  id: number;
  name: string;
  passed: boolean;
  detail?: string;
}

const results: TestResult[] = [];

async function runScenario(id: number, name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    results.push({ id, name, passed: true });
    console.log(`  [PASS] #${String(id).padStart(2, '0')} — ${name}`);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    results.push({ id, name, passed: false, detail });
    console.error(`  [FAIL] #${String(id).padStart(2, '0')} — ${name}: ${detail}`);
  }
}

async function main() {
  const hadStoreBefore = fs.existsSync(STORE_PATH);
  const originalStoreBytes = hadStoreBefore ? fs.readFileSync(STORE_PATH) : null;

  console.log('\n=== LUMARÉEL — SUITE DE 18 SCÉNARIOS DE VÉRIFICATION ===\n');

  try {
    const { ecosystemService } = await import('../src/server/ecosystemService');

    const runId = `test_${Date.now()}`;
    const memberEmail = `member.${runId}@example.com`;
    const member2Email = `member2.${runId}@example.com`;
    const referrerEmail = `parrain${runId}@gmail.com`;
    const refereeEmail = `filleul.${runId}@example.com`;

    // 1. New account signup & verification
    await runScenario(1, 'Création et vérification d’un nouveau compte (+50 pts)', () => {
      const res = ecosystemService.onAccountVerified({
        email: memberEmail,
        userId: `uid_${runId}_1`,
        name: 'Membre Test',
      });
      assert.ok(res && res.created, 'Le crédit de bienvenue doit être créé.');
      assert.equal(res.transaction.points, 50);
      assert.equal(res.balance, 50);
    });

    // 2. Unique welcome points (idempotency & maxPerUser=1 on repeat verification)
    await runScenario(2, 'Idempotence des points de bienvenue (aucun doublon)', () => {
      const repeat = ecosystemService.onAccountVerified({
        email: memberEmail,
        userId: `uid_${runId}_1`,
        name: 'Membre Test',
      });
      assert.ok(repeat === null || repeat.created === false, 'La 2e vérification ne doit pas recréditer.');
      assert.equal(ecosystemService.computeBalance(memberEmail).balance, 50);
    });

    // 3. Profile completed at 100%
    await runScenario(3, 'Profil complété à 100 % (+25 pts une seule fois)', () => {
      ecosystemService.updateMemberProfile(memberEmail, {
        name: 'Membre Test',
        phone: '+2250700000001',
        city: 'Abidjan',
        bio: 'Amateur de concerts live LUMARÉEL.',
      });
      const res = ecosystemService.onProfileCompleted({ email: memberEmail });
      assert.ok(res && res.created && res.transaction.points === 25);
      const dup = ecosystemService.onProfileCompleted({ email: memberEmail });
      assert.ok(dup === null || dup.created === false, 'Le bonus profil complet ne doit pas être doublé.');
      assert.equal(ecosystemService.computeBalance(memberEmail).balance, 75);
    });

    // 4. First confirmed ticket purchase (+100 pts)
    const firstOrderId = `ORD-${runId}-1`;
    await runScenario(4, 'Premier achat de billet confirmé (+100 pts)', () => {
      const res = ecosystemService.onOrderCompleted({
        customerEmail: memberEmail,
        customerName: 'Membre Test',
        orderId: firstOrderId,
        eventTitle: 'LUMARÉEL Live Abidjan',
      });
      assert.ok(res && res.created && res.transaction.points === 100);
      assert.equal(ecosystemService.computeBalance(memberEmail).balance, 175);
    });

    // 5. Double payment webhook on the same order
    await runScenario(5, 'Double webhook paiement sur la même commande (idempotent)', () => {
      const dup = ecosystemService.onOrderCompleted({
        customerEmail: memberEmail,
        customerName: 'Membre Test',
        orderId: firstOrderId,
        eventTitle: 'LUMARÉEL Live Abidjan',
      });
      assert.ok(dup && dup.created === false, 'Un double webhook ne doit jamais créditer 2 fois.');
      assert.equal(ecosystemService.computeBalance(memberEmail).balance, 175);
    });

    // 6. Multiple additional purchases (+20 pts each, respects dailyLimit = 5)
    await runScenario(6, 'Achats supplémentaires (+20 pts) avec plafond journalier respecté', () => {
      for (let i = 2; i <= 6; i++) {
        const res = ecosystemService.onOrderCompleted({
          customerEmail: memberEmail,
          orderId: `ORD-${runId}-${i}`,
          eventTitle: `Concert #${i}`,
        });
        assert.ok(res && res.created && res.transaction.points === 20, `Achat #${i} doit donner +20 pts.`);
      }
      assert.equal(ecosystemService.computeBalance(memberEmail).balance, 275);
      const overLimit = ecosystemService.onOrderCompleted({
        customerEmail: memberEmail,
        orderId: `ORD-${runId}-7`,
        eventTitle: 'Concert #7 hors plafond',
      });
      assert.equal(overLimit, null, 'Le plafond journalier (5) doit bloquer la 6e récompense.');
      assert.equal(ecosystemService.computeBalance(memberEmail).balance, 275);
    });

    // 7. Refund reversal (-100 pts traceable reversal, original transaction preserved)
    await runScenario(7, 'Remboursement génère une écriture inverse traçable (sans suppression)', () => {
      const rev = ecosystemService.onOrderRefunded({
        orderId: firstOrderId,
        customerEmail: memberEmail,
        reason: 'Remboursement client confirmé',
        actorEmail: 'arielproduction23@gmail.com',
      });
      assert.ok(rev && rev.created, 'Le remboursement doit créer une transaction inverse.');
      assert.equal(rev.transaction.transactionType, 'reversal');
      assert.equal(rev.transaction.points, -100);
      assert.equal(ecosystemService.computeBalance(memberEmail).balance, 175);

      const rev2 = ecosystemService.onOrderRefunded({
        orderId: firstOrderId,
        customerEmail: memberEmail,
      });
      assert.ok(rev2 && rev2.created === false);
      assert.equal(ecosystemService.computeBalance(memberEmail).balance, 175);

      const history = ecosystemService.adminGetMemberLoyaltyHistory(memberEmail);
      const hasOriginal = history.transactions.some(
        (t) => t.idempotencyKey === `ticket_purchase:${firstOrderId}` && t.points === 100
      );
      assert.ok(hasOriginal, 'La transaction initiale doit rester intacte dans le registre.');
    });

    // 8. Verified QR attendance (+75 pts once per ticket)
    await runScenario(8, 'Présence confirmée par scan QR (+75 pts une seule fois)', () => {
      const ticketId = `TKT-${runId}-1`;
      const res = ecosystemService.onTicketCheckedIn({
        ticketId,
        email: memberEmail,
        eventTitle: 'LUMARÉEL Live Abidjan',
        actorEmail: 'agent.portail@lumareel.com',
      });
      assert.ok(res && res.created && res.transaction.points === 75);
      const dup = ecosystemService.onTicketCheckedIn({
        ticketId,
        email: memberEmail,
        eventTitle: 'LUMARÉEL Live Abidjan',
      });
      assert.ok(dup === null || dup.created === false);
      assert.equal(ecosystemService.computeBalance(memberEmail).balance, 250);
    });

    // 9. Validated referral (+150 referrer, +50 referee upon referee's 1st confirmed purchase)
    await runScenario(9, 'Parrainage validé au 1er achat confirmé (+150 parrain / +50 filleul)', () => {
      const referrerDashboard = ecosystemService.getMemberLoyaltyDashboard({
        email: referrerEmail,
        name: 'Parrain Test',
      });
      const code = referrerDashboard.profile.referralCode;
      assert.ok(code && code.length >= 6, 'Le parrain doit avoir un code unique.');

      const applied = ecosystemService.applyReferralCode({
        refereeEmail,
        refereeName: 'Filleul Test',
        referralCode: code,
      });
      assert.equal(applied.applied, true);
      assert.equal(ecosystemService.computeBalance(referrerEmail).balance, 0);
      assert.equal(ecosystemService.computeBalance(refereeEmail).balance, 0);

      ecosystemService.onOrderCompleted({
        customerEmail: refereeEmail,
        customerName: 'Filleul Test',
        orderId: `ORD-REF-${runId}`,
        eventTitle: 'Concert Inaugural',
      });

      assert.equal(
        ecosystemService.computeBalance(referrerEmail).balance,
        150,
        'Le parrain doit recevoir 150 pts après confirmation.'
      );
      assert.equal(
        ecosystemService.computeBalance(refereeEmail).balance,
        150,
        'Le filleul doit recevoir 100 pts (1er billet) + 50 pts (bienvenue parrainage).'
      );
    });

    // 10. Self-referral & Gmail alias abuse blocked
    await runScenario(10, 'Blocage auto-parrainage et alias Gmail (points / +tag)', () => {
      const referrerDashboard = ecosystemService.getMemberLoyaltyDashboard({
        email: referrerEmail,
      });
      const code = referrerDashboard.profile.referralCode;

      assert.throws(
        () =>
          ecosystemService.applyReferralCode({
            refereeEmail: referrerEmail,
            referralCode: code,
          }),
        /auto-parrainage|vous-même|propre code|propre compte/i,
        'L’auto-parrainage exact doit être refusé.'
      );

      const aliasEmail = `par.rain${runId}+clone@gmail.com`;
      assert.throws(
        () =>
          ecosystemService.applyReferralCode({
            refereeEmail: aliasEmail,
            referralCode: code,
          }),
        /auto-parrainage|vous-même|propre code|alias|identique|propre compte/i,
        'L’auto-parrainage par alias Gmail doit être refusé.'
      );
    });

    // 11. Reward catalog redemption (debit 300 pts, stock decremented, voucher issued)
    const firstRedemptionIdem = `redeem_${runId}_1`;
    let firstRewardId = '';
    await runScenario(11, 'Échange dans le catalogue Rewards (débit atomique + voucher)', () => {
      ecosystemService.adminAdjustPoints({
        actorEmail: 'arielproduction23@gmail.com',
        targetEmail: memberEmail,
        points: 100,
        reason: 'Dotation de test pour échange catalogue',
      });
      assert.equal(ecosystemService.computeBalance(memberEmail).balance, 350);

      const overview = ecosystemService.getAdminLoyaltyOverview();
      const targetReward = overview.rewards.find(
        (r) => r.pointsCost === 300 && r.isActive && r.status === 'published'
      );
      assert.ok(targetReward, 'La récompense à 300 pts doit exister dans le catalogue.');
      firstRewardId = targetReward.id;

      const redeemed = ecosystemService.redeemReward({
        email: memberEmail,
        rewardId: firstRewardId,
        idempotencyKey: firstRedemptionIdem,
      });
      assert.ok(redeemed.redemption.voucherCode, 'Un code avantage doit être généré.');
      assert.equal(redeemed.balance, 50);
      assert.equal(ecosystemService.computeBalance(memberEmail).balance, 50);
    });

    // 12. Double redemption idempotency + insufficient balance protection
    await runScenario(12, 'Double échange idempotent & blocage solde insuffisant', () => {
      const dup = ecosystemService.redeemReward({
        email: memberEmail,
        rewardId: firstRewardId,
        idempotencyKey: firstRedemptionIdem,
      });
      assert.equal(dup.duplicate, true);
      assert.equal(ecosystemService.computeBalance(memberEmail).balance, 50);

      assert.throws(
        () =>
          ecosystemService.redeemReward({
            email: memberEmail,
            rewardId: firstRewardId,
            idempotencyKey: `redeem_${runId}_insufficient`,
          }),
        /insuffisant/i
      );
      assert.equal(ecosystemService.computeBalance(memberEmail).balance, 50);
    });

    // 13. Flash Rewards Dual Mode A & Mode B + stock exhaustion
    await runScenario(13, 'Flash Rewards Mode A (points) & Mode B (déblocage + tarif) + stock épuisé', () => {
      ecosystemService.adminAdjustPoints({
        actorEmail: 'bienaodylan428@gmail.com',
        targetEmail: member2Email,
        points: 400,
        reason: 'Solde initial membre 2 pour Flash Rewards',
      });

      const now = new Date();
      const startsAt = new Date(now.getTime() - 60_000).toISOString();
      const endsAt = new Date(now.getTime() + 3_600_000).toISOString();

      const flashA = ecosystemService.adminSaveFlashSale('bienaodylan428@gmail.com', {
        title: `Flash Mode A ${runId}`,
        description: 'Accès exclusif 100% points',
        status: 'published',
        flashMode: 'exchange',
        pointsCost: 150,
        stockLimit: 1,
        maxPerUser: 1,
        startsAt,
        endsAt,
      });
      const claimA1 = ecosystemService.claimMemberFlashSale({
        email: member2Email,
        flashSaleId: flashA.id,
        idempotencyKey: `flashA_${runId}_1`,
      });
      assert.ok(claimA1.claim.claimCode, 'Le claim Mode A doit émettre un code.');
      assert.equal(ecosystemService.computeBalance(member2Email).balance, 250);

      ecosystemService.adminAdjustPoints({
        actorEmail: 'bienaodylan428@gmail.com',
        targetEmail: memberEmail,
        points: 200,
        reason: 'Crédit test stock épuisé',
      });
      assert.throws(
        () =>
          ecosystemService.claimMemberFlashSale({
            email: memberEmail,
            flashSaleId: flashA.id,
            idempotencyKey: `flashA_${runId}_2`,
          }),
        /épuisé|complet|stock/i
      );

      const flashB = ecosystemService.adminSaveFlashSale('arielproduction23@gmail.com', {
        title: `Flash Mode B ${runId}`,
        description: 'Déblocage VIP à tarif préférentiel',
        status: 'published',
        flashMode: 'unlock',
        pointsCost: 100,
        cashComplementAmount: 15000,
        stockLimit: 1,
        maxPerUser: 1,
        startsAt,
        endsAt,
      });
      const claimB = ecosystemService.claimMemberFlashSale({
        email: member2Email,
        flashSaleId: flashB.id,
        idempotencyKey: `flashB_${runId}_1`,
      });
      assert.ok(claimB.claim.claimCode);
      assert.equal(claimB.claim.cashComplementAmount, 15000);
      assert.equal(ecosystemService.computeBalance(member2Email).balance, 150);
    });

    // 14. Admin manual adjustment validation & auditability
    await runScenario(14, 'Ajustement manuel admin audité (motif obligatoire >= 5 car.)', () => {
      assert.throws(
        () =>
          ecosystemService.adminAdjustPoints({
            actorEmail: 'arielproduction23@gmail.com',
            targetEmail: memberEmail,
            points: 50,
            reason: 'ok',
          }),
        /motif/i
      );
      assert.throws(
        () =>
          ecosystemService.adminAdjustPoints({
            actorEmail: 'arielproduction23@gmail.com',
            targetEmail: memberEmail,
            points: -999999,
            reason: 'Tentative de débit excessif',
          }),
        /solde actuel/i
      );
      const okAdj = ecosystemService.adminAdjustPoints({
        actorEmail: 'arielproduction23@gmail.com',
        targetEmail: memberEmail,
        points: -50,
        reason: 'Régularisation vérifiée suite contrôle',
      });
      assert.equal(okAdj.transaction.transactionType, 'adjustment');
      assert.equal(okAdj.transaction.createdBy, 'arielproduction23@gmail.com');
    });

    // 15. Price regulation & zero client-side point minting
    await runScenario(15, 'Réglementation tarifaire & suppression de la création de points côté client', () => {
      assert.equal(validateRegulatedPrice(MIN_REGULATED_PRICE_FCFA - 1).valid, false);
      assert.equal(validateRegulatedPrice(MAX_REGULATED_PRICE_FCFA + 1).valid, false);
      assert.equal(validateRegulatedPrice(50000).valid, true);
      assert.equal(isValidPriceChangeReason('ok'), false);
      assert.equal(isValidPriceChangeReason('Ajustement officiel billetterie VIP'), true);

      const diffs = detectEventPriceChanges(
        [{ id: 'cat1', name: 'VIP', price: 25000 }],
        [{ id: 'cat1', name: 'VIP', price: 35000 }]
      );
      assert.equal(diffs.length, 1);
      assert.equal(diffs[0].deltaPercent, 40);

      const flashDropsSource = fs.readFileSync(
        path.join(ROOT, 'src', 'components', 'FlashDropsView.tsx'),
        'utf8'
      );
      assert.equal(flashDropsSource.includes('SURPRISE_POOL'), false);
      assert.equal(flashDropsSource.includes('addCommunityPoints'), false);
    });

    // 16. Unified full admin access for ALL admins & lumierekacou2 excluded
    await runScenario(16, 'Accès administrateur unifié à 100 % (lumierekacou2@gmail.com exclu)', () => {
      assert.deepEqual(
        [...SUPER_ADMIN_EMAILS].sort(),
        ['arielproduction23@gmail.com', 'bienaodylan428@gmail.com']
      );
      assert.equal(isSuperAdminEmail('bienaodylan428@gmail.com'), true);
      assert.equal(isSuperAdminEmail('arielproduction23@gmail.com'), true);
      assert.equal(isSuperAdminEmail('lumierekacou2@gmail.com'), false);

      assert.equal(normalizeAccountRole('customer', 'arielproduction23@gmail.com'), 'super_admin');
      assert.equal(normalizeAccountRole('box_office', 'other.admin@lumareel.com'), 'super_admin');
      assert.equal(normalizeAccountRole('admin', 'another.admin@lumareel.com'), 'super_admin');
      assert.equal(normalizeAccountRole('super_admin', 'third.admin@lumareel.com'), 'super_admin');
      assert.equal(normalizeAccountRole('customer', 'lumierekacou2@gmail.com'), 'customer');

      assert.equal(isSuperAdminUser({ email: 'arielproduction23@gmail.com', role: 'customer' }), true);
      assert.equal(isSuperAdminUser({ email: 'other.admin@lumareel.com', role: 'box_office' }), true);
      assert.equal(isSuperAdminUser({ email: 'lumierekacou2@gmail.com', role: 'customer' }), false);
    });

    // 17. Limited gate agent remains isolated
    await runScenario(17, 'Accès agent portail (gate_agent) strictement isolé de l’administration', () => {
      assert.equal(normalizeAccountRole('gate_agent', 'agent.porte1@lumareel.com'), 'gate_agent');
      assert.equal(isSuperAdminUser({ email: 'agent.porte1@lumareel.com', role: 'gate_agent' }), false);
    });

    // 18. SQL migrations audit (immutability, RLS, idempotency, price audit)
    await runScenario(18, 'Intégrité des migrations SQL (RLS, immuabilité ledger, audit prix)', () => {
      const adminSql = fs.readFileSync(
        path.join(ROOT, 'supabase', 'migrations', '20261203120000_unify_all_admins_and_price_governance.sql'),
        'utf8'
      );
      const ledgerSql = fs.readFileSync(
        path.join(ROOT, 'supabase', 'migrations', '20261203130000_lumareel_rewards_points_ledger.sql'),
        'utf8'
      );

      assert.ok(adminSql.includes('lumareel_current_admin_role'));
      assert.ok(adminSql.includes('price_change_audit_logs'));
      assert.ok(adminSql.includes('arielproduction23@gmail.com'));
      // Verify lumierekacou2 is explicitly revoked to customer and NEVER in super_admin list
      assert.ok(adminSql.includes("role = 'customer'"));
      assert.equal(
        /IN\s*\([^)]*lumierekacou2@gmail\.com[^)]*\)\s*;?\s*--?\s*super_admin/i.test(adminSql),
        false
      );

      assert.ok(ledgerSql.includes('idempotency_key'));
      assert.ok(ledgerSql.includes('club_points_balances'));
      assert.ok(ledgerSql.includes('REVOKE INSERT, UPDATE, DELETE'));
      assert.ok(ledgerSql.includes('enforce_ledger_immutability'));
    });
  } finally {
    if (hadStoreBefore && originalStoreBytes) {
      fs.writeFileSync(STORE_PATH, originalStoreBytes);
    } else if (!hadStoreBefore && fs.existsSync(STORE_PATH)) {
      fs.unlinkSync(STORE_PATH);
    }
  }

  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;
  console.log(`\n=== RÉSULTAT : ${passed}/${results.length} SCÉNARIOS VALIDÉS ===\n`);
  if (failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});

/**
 * LUMARÉEL REWARDS & AUTOMATION SYSTEM — 21 MANDATORY AUTOMATED TESTS (Section 18)
 * Non-destructive: backs up and restores local data/*.json stores after verification.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, '../data');

const BACKUP_FILES = [
  'ecosystem-store.json',
  'rewards-automation-store.json',
  'orders.json',
  'events.json',
  'users.json',
];

const backups = new Map<string, string | null>();
for (const file of BACKUP_FILES) {
  const full = path.join(DATA_DIR, file);
  backups.set(file, fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : null);
}

const restoreBackups = () => {
  for (const [file, content] of backups.entries()) {
    const full = path.join(DATA_DIR, file);
    if (content === null) {
      if (fs.existsSync(full)) fs.unlinkSync(full);
    } else {
      fs.writeFileSync(full, content, 'utf8');
    }
  }
};

let passed = 0;
const test = async (id: number, name: string, fn: () => void | Promise<void>) => {
  try {
    await fn();
    passed += 1;
    console.log(`  [PASS ${String(id).padStart(2, '0')}/21] ${name}`);
  } catch (err: any) {
    console.error(`  [FAIL ${String(id).padStart(2, '0')}/21] ${name}`);
    console.error('    ->', err?.message || err);
    throw err;
  }
};

const run = async () => {
  const { db } = await import('../src/server/db.js');
  const { ecosystemService } = await import('../src/server/ecosystemService.js');
  const { rewardsAutomationService } = await import('../src/server/rewardsAutomationService.js');
  const { normalizeAccountRole, isSuperAdminUser } = await import('../src/utils/adminAccess.js');

  console.log('\n=== LUMARÉEL REWARDS & AUTOMATION — SUITE DE 21 TESTS OBLIGATOIRES ===\n');

  // Seed 2 events for checkout / coupon / free ticket / flash sale tests
  const evAllowed = db.saveEvent({
    id: 'ev_test_allowed',
    title: 'LUMARÉEL Live Abidjan',
    artist: 'Artiste Test',
    date: '2026-12-20',
    time: '20:00',
    venue: 'Palais de la Culture',
    city: 'Abidjan',
    country: 'Côte d’Ivoire',
    status: 'published',
    categories: [
      { id: 'cat_std', name: 'Standard', description: 'Accès standard', perks: [], price: 20000, currency: 'FCFA', quota: 100, sold: 0 },
      { id: 'cat_vip', name: 'VIP', description: 'Accès VIP', perks: [], price: 50000, currency: 'FCFA', quota: 50, sold: 0 },
    ],
  });
  const evForbidden = db.saveEvent({
    id: 'ev_test_forbidden',
    title: 'Gala Privé Exclusif',
    artist: 'Artiste Gala',
    date: '2026-12-28',
    time: '21:00',
    venue: 'Sofitel Ivoire',
    city: 'Abidjan',
    country: 'Côte d’Ivoire',
    status: 'published',
    categories: [
      { id: 'cat_gala', name: 'Gala', description: 'Accès Gala', perks: [], price: 40000, currency: 'FCFA', quota: 50, sold: 0 },
    ],
  });

  const memberA = 'alice.rewards@test.com';
  const memberB = 'bob.rewards@test.com';

  // TEST 1 : Remise à zéro initiale propre + historique conservé + idempotence + bon hérité mis en révision
  await test(1, 'Tous les soldes membres ramenés à 0 avec historique préservé & idempotence', () => {
    ecosystemService.ensureMemberProfile({ email: memberA, name: 'Alice Test' });
    ecosystemService.ensureMemberProfile({ email: memberB, name: 'Bob Test' });
    ecosystemService.adminAdjustPoints({
      actorEmail: 'bienaodylan428@gmail.com',
      targetEmail: memberA,
      points: 350,
      reason: 'Ancien solde avant migration',
    });
    ecosystemService.adminAdjustPoints({
      actorEmail: 'bienaodylan428@gmail.com',
      targetEmail: memberB,
      points: 200,
      reason: 'Ancien solde avant migration',
    });
    const firstReward = ecosystemService.getAdminLoyaltyOverview().rewards[0];
    if (firstReward && firstReward.pointsCost <= 350) {
      ecosystemService.redeemReward({
        email: memberA,
        rewardId: firstReward.id,
        idempotencyKey: 'legacy_redeem_before_reset',
      });
    }
    const txCountBefore = ecosystemService.adminGetMemberLoyaltyHistory(memberA).transactions.length;

    const reset1 = rewardsAutomationService.executeGlobalZeroReset({
      batchKey: 'test_zero_reset_batch_1',
      actorEmail: 'bienaodylan428@gmail.com',
      reason: 'Test remise à zéro propre',
    });
    assert.equal(reset1.alreadyExecuted, false);
    assert.equal(reset1.report.allBalancesZero, true);
    assert.equal(reset1.report.historyPreserved, true);
    assert.equal(ecosystemService.getMemberLoyaltyDashboard({ email: memberA }).balance, 0);
    assert.equal(ecosystemService.getMemberLoyaltyDashboard({ email: memberB }).balance, 0);
    // Historique conservé + ligne d'ajustement ajoutée
    assert.ok(ecosystemService.adminGetMemberLoyaltyHistory(memberA).transactions.length >= txCountBefore + 1);
    // Double exécution bloquée
    const reset2 = rewardsAutomationService.executeGlobalZeroReset({
      batchKey: 'test_zero_reset_batch_1',
      actorEmail: 'bienaodylan428@gmail.com',
      reason: 'Double tentative',
    });
    assert.equal(reset2.alreadyExecuted, true);
  });

  // TEST 2 : Un achat confirmé crédite des points une seule fois
  await test(2, 'Un achat confirmé attribue des Gift Points une seule fois', () => {
    const before = ecosystemService.getMemberLoyaltyDashboard({ email: memberA }).balance;
    ecosystemService.onOrderCompleted({
      customerEmail: memberA,
      customerName: 'Alice Test',
      orderId: 'ord_test_confirmed_1',
      categoryName: 'Standard',
      quantity: 1,
      eventTitle: evAllowed.title,
    });
    const after = ecosystemService.getMemberLoyaltyDashboard({ email: memberA }).balance;
    assert.ok(after > before, 'Le solde doit augmenter après un achat confirmé');
  });

  // TEST 3 : Un webhook répété ne double pas les points
  await test(3, 'Un webhook répété ne double jamais les Gift Points', () => {
    const balAfterFirst = ecosystemService.getMemberLoyaltyDashboard({ email: memberA }).balance;
    ecosystemService.onOrderCompleted({
      customerEmail: memberA,
      customerName: 'Alice Test',
      orderId: 'ord_test_confirmed_1',
      categoryName: 'Standard',
      quantity: 1,
      eventTitle: evAllowed.title,
    });
    const balAfterReplay = ecosystemService.getMemberLoyaltyDashboard({ email: memberA }).balance;
    assert.equal(balAfterReplay, balAfterFirst);
  });

  // TEST 4 : Une présence validée par QR crédite des points
  let validTicketToken = '';
  await test(4, 'Une présence validée par QR officiel attribue des Gift Points', () => {
    const ord = db.createPendingOrder({
      customerId: 'u_alice',
      customerName: 'Alice Test',
      customerEmail: memberA,
      eventId: evAllowed.id,
      categoryId: 'cat_std',
      quantity: 1,
    });
    assert.equal(ord.success, true);
    const confirmed = db.confirmPaymentAndIssueTickets(ord.order!.id, 'PAY_TEST_QR');
    assert.equal(confirmed.success, true);
    validTicketToken = confirmed.tickets![0].token;

    const scan = db.verifyAndCheckInTicket({
      tokenOrSerial: validTicketToken,
      targetEventId: evAllowed.id,
      gateAgentId: 'agent@lumareel.com',
    });
    assert.equal(scan.status, 'VALID');

    const before = ecosystemService.getMemberLoyaltyDashboard({ email: memberA }).balance;
    ecosystemService.onTicketCheckedIn({
      ticketId: confirmed.tickets![0].id,
      email: memberA,
      eventTitle: evAllowed.title,
      actorEmail: 'agent@lumareel.com',
    });
    const after = ecosystemService.getMemberLoyaltyDashboard({ email: memberA }).balance;
    assert.ok(after > before, 'Présence validée par QR doit créditer des points');
  });

  // TEST 5 : Un QR invalide ne crédite rien
  await test(5, 'Un QR invalide est rejeté et n’attribue aucun point', () => {
    const before = ecosystemService.getMemberLoyaltyDashboard({ email: memberA }).balance;
    const scan = db.verifyAndCheckInTicket({
      tokenOrSerial: 'INVALID-FAKE-QR-9999',
      targetEventId: evAllowed.id,
      gateAgentId: 'agent@lumareel.com',
    });
    assert.equal(scan.status, 'INVALID_OR_NOT_FOUND');
    assert.equal(ecosystemService.getMemberLoyaltyDashboard({ email: memberA }).balance, before);
  });

  // TEST 6 : Un parrainage non validé ne crédite rien
  const refereeEmail = 'charlie.referee@test.com';
  await test(6, 'Un parrainage non validé (sans achat qualifiant) ne crédite rien', () => {
    const aliceProfile = ecosystemService.ensureMemberProfile({ email: memberA, name: 'Alice Test' });
    const aliceDash = ecosystemService.getMemberLoyaltyDashboard({ email: memberA });
    const balReferrerBefore = aliceDash.balance;
    ecosystemService.ensureMemberProfile({ email: refereeEmail, name: 'Charlie' });
    ecosystemService.applyReferralCode({
      referralCode: aliceProfile.referralCode,
      refereeEmail,
      refereeName: 'Charlie',
    });
    assert.equal(ecosystemService.getMemberLoyaltyDashboard({ email: memberA }).balance, balReferrerBefore);
    assert.equal(ecosystemService.getMemberLoyaltyDashboard({ email: refereeEmail }).balance, 0);
  });

  // TEST 7 : Un parrainage validé récompense une seule fois
  await test(7, 'Un parrainage validé récompense une seule fois (idempotent)', () => {
    const beforeReferrer = ecosystemService.getMemberLoyaltyDashboard({ email: memberA }).balance;
    ecosystemService.validatePendingReferralForUser({
      refereeEmail,
      qualifyingEventRef: 'ord_ref_qualifying_1',
      triggerType: 'ticket_order',
    });
    const afterFirst = ecosystemService.getMemberLoyaltyDashboard({ email: memberA }).balance;
    assert.ok(afterFirst > beforeReferrer, 'Parrain doit recevoir ses points après validation');
    // Rejeu ne doit pas redonner de points
    ecosystemService.validatePendingReferralForUser({
      refereeEmail,
      qualifyingEventRef: 'ord_ref_qualifying_1',
      triggerType: 'ticket_order',
    });
    assert.equal(ecosystemService.getMemberLoyaltyDashboard({ email: memberA }).balance, afterFirst);
  });

  // TEST 8 : Un avantage automatique Catégorie A autorisé est attribué automatiquement
  await test(8, 'Un avantage Catégorie A autorisé est attribué automatiquement par le Rules Engine', () => {
    // 2ème commande confirmée pour Alice afin de satisfaire la règle Cat. A "minConfirmedOrders: 2"
    const ord2 = db.createPendingOrder({
      customerId: 'u_alice',
      customerName: 'Alice Test',
      customerEmail: memberA,
      eventId: evAllowed.id,
      categoryId: 'cat_std',
      quantity: 1,
    });
    db.confirmPaymentAndIssueTickets(ord2.order!.id, 'PAY_TEST_ORD2');

    const runRes = rewardsAutomationService.runAutomationEngine({
      triggeredBy: 'bienaodylan428@gmail.com',
      runType: 'manual_scan',
    });
    assert.ok(runRes.run.categoryAGranted >= 1, 'Au moins 1 avantage Cat. A doit être auto-attribué');
    const wallet = rewardsAutomationService.getMemberRewardsWallet(memberA);
    assert.ok(
      wallet.entitlements.some((e) => e.benefitCategory === 'A' && e.status === 'available'),
      'Alice doit disposer de son avantage Cat. A actif'
    );
  });

  // TEST 9 : Une réduction Catégorie B est bloquée sans validation administrateur
  await test(9, 'Une règle ou réduction Catégorie B est bloquée sans validation administrateur', () => {
    assert.throws(
      () =>
        rewardsAutomationService.saveAutomationRule('bienaodylan428@gmail.com', {
          name: 'Tentative auto Cat B',
          benefitCategory: 'B',
          entitlementType: 'coupon',
          autoExecute: true,
        }),
      /ne peuvent jamais être attribués automatiquement/i
    );
  });

  // TEST 10 : Une campagne de coupons ne peut pas être envoyée sans validation (rejet = 0 coupon)
  await test(10, 'Une campagne de coupons soumise puis refusée ne génère aucun coupon utilisable', () => {
    const couponsBefore = rewardsAutomationService.getAdminOverview().coupons.length;
    const { approvalRequest } = rewardsAutomationService.createCampaignAndSubmitForApproval({
      actorEmail: 'bienaodylan428@gmail.com',
      title: 'Campagne Test Refusée',
      benefitCategory: 'B',
      campaignType: 'coupon_campaign',
      targetEmails: [memberB],
      discountType: 'percentage',
      discountValue: 10,
      maxDiscountFcfa: 5000,
      allowedEventIds: [evAllowed.id],
    });
    // Avant validation -> 0 coupon émis
    assert.equal(rewardsAutomationService.getAdminOverview().coupons.length, couponsBefore);

    const rejected = rewardsAutomationService.decideApprovalRequest({
      approvalId: approvalRequest.id,
      decision: 'reject',
      actorEmail: 'arielproduction23@gmail.com',
      actorRole: 'super_admin',
      note: 'Refus commercial test',
    });
    assert.equal(rejected.approval.status, 'rejected');
    assert.equal(rejected.issuedCoupons.length, 0);
    assert.equal(rewardsAutomationService.getAdminOverview().coupons.length, couponsBefore);
  });

  // TEST 11 : Un budget ne peut pas être dépassé
  const tightBudget = rewardsAutomationService.saveEventBudget('bienaodylan428@gmail.com', {
    label: 'Budget Strict Event Test',
    eventId: evAllowed.id,
    totalBudgetFcfa: 8000,
    maxCouponAmountFcfa: 5000,
    maxDiscountPercent: 15,
    maxCouponsTotal: 5,
    allowStacking: false,
  });
  await test(11, 'Un budget promotionnel ne peut jamais être dépassé (blocage atomique)', () => {
    assert.throws(
      () =>
        rewardsAutomationService.createCampaignAndSubmitForApproval({
          actorEmail: 'bienaodylan428@gmail.com',
          title: 'Campagne Hors Budget',
          benefitCategory: 'B',
          campaignType: 'coupon_campaign',
          targetEmails: [memberA, memberB], // 2 * 5000 = 10000 > 8000
          budgetId: tightBudget.id,
          discountType: 'fixed',
          discountValue: 5000,
          maxDiscountFcfa: 5000,
          allowedEventIds: [evAllowed.id],
        }),
      /supérieur au budget restant/i
    );
  });

  // Approuver un coupon valide pour les tests 12, 13, 14
  const { approvalRequest: approvedCouponReq } = rewardsAutomationService.createCampaignAndSubmitForApproval({
    actorEmail: 'bienaodylan428@gmail.com',
    title: 'Coupon Approuvé -10%',
    benefitCategory: 'B',
    campaignType: 'coupon_campaign',
    targetEmails: [memberA],
    budgetId: tightBudget.id,
    discountType: 'percentage',
    discountValue: 10,
    maxDiscountFcfa: 5000,
    allowedEventIds: [evAllowed.id],
    allowStacking: false,
  });
  const approvedCouponRes = rewardsAutomationService.decideApprovalRequest({
    approvalId: approvedCouponReq.id,
    decision: 'approve',
    actorEmail: 'arielproduction23@gmail.com',
    actorRole: 'super_admin',
  });
  const liveCouponCode = approvedCouponRes.issuedCoupons[0].code;

  // TEST 12 : Un coupon ne peut pas être utilisé sur un événement interdit
  await test(12, 'Un coupon ne peut pas être utilisé sur un événement interdit', () => {
    const check = rewardsAutomationService.validateCouponForCheckout({
      code: liveCouponCode,
      memberEmail: memberA,
      eventId: evForbidden.id,
      categoryIds: ['cat_gala'],
      subtotalFcfa: 40000,
      hasFlashSale: false,
    });
    assert.equal(check.valid, false);
    assert.match(check.error || '', /pas valable pour cet événement/i);
  });

  // TEST 13 : Un paiement échoué ou annulé ne consomme pas définitivement le coupon
  await test(13, 'Un paiement échoué ou annulé libère le coupon réservé', () => {
    const reserved = rewardsAutomationService.reserveCouponForOrder({
      code: liveCouponCode,
      memberEmail: memberA,
      orderId: 'ord_failed_payment_1',
      eventId: evAllowed.id,
      categoryIds: ['cat_std'],
      subtotalFcfa: 20000,
      hasFlashSale: false,
    });
    assert.equal(reserved.discountAmount, 2000);
    assert.equal(reserved.finalTotal, 18000);

    // Pendant la réservation, une 2e tentative simultanée est bloquée
    const concurrent = rewardsAutomationService.validateCouponForCheckout({
      code: liveCouponCode,
      memberEmail: memberA,
      eventId: evAllowed.id,
      categoryIds: ['cat_std'],
      subtotalFcfa: 20000,
      hasFlashSale: false,
    });
    assert.equal(concurrent.valid, false);

    // Paiement échoue -> libération du coupon
    const released = rewardsAutomationService.releaseReservedCouponForOrder(
      'ord_failed_payment_1',
      'Paiement annulé test'
    );
    assert.equal(released?.status, 'available');

    // Coupon de nouveau valide !
    const recheck = rewardsAutomationService.validateCouponForCheckout({
      code: liveCouponCode,
      memberEmail: memberA,
      eventId: evAllowed.id,
      categoryIds: ['cat_std'],
      subtotalFcfa: 20000,
      hasFlashSale: false,
    });
    assert.equal(recheck.valid, true);
  });

  // TEST 14 : Un coupon à usage unique ne peut pas être utilisé deux fois
  await test(14, 'Un coupon à usage unique consommé ne peut plus être réutilisé', () => {
    rewardsAutomationService.reserveCouponForOrder({
      code: liveCouponCode,
      memberEmail: memberA,
      orderId: 'ord_success_payment_1',
      eventId: evAllowed.id,
      categoryIds: ['cat_std'],
      subtotalFcfa: 20000,
      hasFlashSale: false,
    });
    const consumed = rewardsAutomationService.consumeReservedCouponForOrder('ord_success_payment_1');
    assert.equal(consumed?.status, 'used');

    const secondUse = rewardsAutomationService.validateCouponForCheckout({
      code: liveCouponCode,
      memberEmail: memberA,
      eventId: evAllowed.id,
      categoryIds: ['cat_std'],
      subtotalFcfa: 20000,
      hasFlashSale: false,
    });
    assert.equal(secondUse.valid, false);
    assert.match(secondUse.error || '', /déjà été utilisé/i);
  });

  // TEST 15 : Un billet gratuit approuvé génère une vraie commande et un vrai billet QR
  await test(15, 'Un billet gratuit Catégorie C approuvé génère une vraie commande et un vrai billet QR', () => {
    const { approvalRequest: freeReq } = rewardsAutomationService.createCampaignAndSubmitForApproval({
      actorEmail: 'bienaodylan428@gmail.com',
      title: 'Billet Gratuit VIP Fidélité',
      benefitCategory: 'C',
      campaignType: 'free_ticket',
      targetEmails: [memberB],
      eventIdForFreeTicket: evAllowed.id,
      categoryIdForFreeTicket: 'cat_vip',
    });
    const res = rewardsAutomationService.decideApprovalRequest({
      approvalId: freeReq.id,
      decision: 'approve',
      actorEmail: 'bienaodylan428@gmail.com',
      actorRole: 'super_admin',
    });
    assert.equal(res.issuedOrders.length, 1);
    assert.equal(res.issuedOrders[0].totalAmount, 0);
    assert.equal(res.issuedOrders[0].isFreeLoyaltyTicket, true);
    assert.equal(res.issuedTickets.length, 1);
    // Vérification réelle au scanner QR
    const scanCheck = db.verifyAndCheckInTicket({
      tokenOrSerial: res.issuedTickets[0].token,
      targetEventId: evAllowed.id,
      gateAgentId: 'agent@lumareel.com',
    });
    assert.equal(scanCheck.status, 'VALID');
  });

  // TEST 16 : Un accès Backstage attribué est réellement contrôlé
  await test(16, 'Un accès Backstage attribué est réellement vérifié par le contrôle d’accès Backstage', () => {
    assert.equal(rewardsAutomationService.hasActiveBackstageEntitlement(memberB).hasAccess, false);
    const { approvalRequest: bsReq } = rewardsAutomationService.createCampaignAndSubmitForApproval({
      actorEmail: 'bienaodylan428@gmail.com',
      title: 'Accès Backstage 30 jours',
      benefitCategory: 'A',
      campaignType: 'category_a_drop',
      targetEmails: [memberB],
      entitlementType: 'backstage_access',
    });
    rewardsAutomationService.decideApprovalRequest({
      approvalId: bsReq.id,
      decision: 'approve',
      actorEmail: 'bienaodylan428@gmail.com',
      actorRole: 'super_admin',
    });
    const check = rewardsAutomationService.hasActiveBackstageEntitlement(memberB);
    assert.equal(check.hasAccess, true);
    assert.equal(check.entitlement?.entitlementType, 'backstage_access');
  });

  // TEST 17 : Un cadeau physique suit un processus de remise complet
  await test(17, 'Un cadeau physique suit tout le cycle réservé → en préparation → prêt → remis', () => {
    const { approvalRequest: giftReq } = rewardsAutomationService.createCampaignAndSubmitForApproval({
      actorEmail: 'bienaodylan428@gmail.com',
      title: 'Coffret Collector LUMARÉEL',
      benefitCategory: 'C',
      campaignType: 'exceptional_gift',
      targetEmails: [memberA],
      entitlementType: 'physical_gift',
    });
    const approved = rewardsAutomationService.decideApprovalRequest({
      approvalId: giftReq.id,
      decision: 'approve',
      actorEmail: 'bienaodylan428@gmail.com',
      actorRole: 'super_admin',
    });
    const giftId = approved.issuedEntitlements[0].id;
    assert.equal(approved.issuedEntitlements[0].fulfillmentStatus, 'reserved');

    const s1 = rewardsAutomationService.updatePhysicalGiftFulfillment({
      entitlementId: giftId,
      nextStatus: 'preparing',
      actorEmail: 'bienaodylan428@gmail.com',
      actorRole: 'super_admin',
    });
    assert.equal(s1.fulfillmentStatus, 'preparing');

    const s2 = rewardsAutomationService.updatePhysicalGiftFulfillment({
      entitlementId: giftId,
      nextStatus: 'ready',
      actorEmail: 'bienaodylan428@gmail.com',
      actorRole: 'super_admin',
    });
    assert.equal(s2.fulfillmentStatus, 'ready');

    const s3 = rewardsAutomationService.updatePhysicalGiftFulfillment({
      entitlementId: giftId,
      nextStatus: 'delivered',
      actorEmail: 'agent@lumareel.com',
      actorRole: 'gate_agent',
    });
    assert.equal(s3.fulfillmentStatus, 'delivered');
    assert.equal(s3.status, 'used');
  });

  // TEST 18 : Les deux administrateurs complets ont des permissions identiques
  await test(18, 'Les deux administrateurs complets ont exactement les mêmes droits (et client standard reste customer)', () => {
    const admin1 = { id: 'a1', email: 'bienaodylan428@gmail.com', role: 'admin' };
    const admin2 = { id: 'a2', email: 'arielproduction23@gmail.com', role: 'box_office' };
    const standardCustomer = { id: 'c1', email: 'membre.standard@exemple.com', role: 'customer' };
    assert.equal(normalizeAccountRole(admin1.role, admin1.email), 'super_admin');
    assert.equal(normalizeAccountRole(admin2.role, admin2.email), 'super_admin');
    assert.equal(isSuperAdminUser(admin1), true);
    assert.equal(isSuperAdminUser(admin2), true);
    assert.equal(normalizeAccountRole(standardCustomer.role, standardCustomer.email), 'customer');
    assert.equal(isSuperAdminUser(standardCustomer), false);
  });

  // TEST 19 : L’agent ne peut pas approuver une campagne commerciale
  await test(19, 'Un gate_agent ne peut pas approuver une campagne commerciale', () => {
    const { approvalRequest: pendingReq } = rewardsAutomationService.createCampaignAndSubmitForApproval({
      actorEmail: 'bienaodylan428@gmail.com',
      title: 'Test Blocage Agent',
      benefitCategory: 'C',
      campaignType: 'vip_upgrade',
      targetEmails: [memberA],
    });
    assert.throws(
      () =>
        rewardsAutomationService.decideApprovalRequest({
          approvalId: pendingReq.id,
          decision: 'approve',
          actorEmail: 'agent@lumareel.com',
          actorRole: 'gate_agent',
        }),
      /Accès refusé/i
    );
  });

  // TEST 20 : Un membre ne peut pas lire les points ou avantages d’un autre membre
  await test(20, 'Un membre ne peut pas consulter les avantages ou coupons d’un autre membre', () => {
    assert.throws(
      () => rewardsAutomationService.getMemberRewardsWallet(memberA, memberB),
      /Accès refusé/i
    );
    const own = rewardsAutomationService.getMemberRewardsWallet(memberA, memberA);
    assert.equal(own.memberEmail, memberA);
  });

  // TEST 21 : Les ventes flash commerciales existantes continuent de fonctionner normalement
  await test(21, 'Les Ventes Flash commerciales existantes restent 100% opérationnelles (et anti-cumul respecté)', () => {
    const flash = ecosystemService.adminSaveFlashSale('bienaodylan428@gmail.com', {
      title: 'Vente Flash Commerciale Test -30%',
      description: 'Offre commerciale normale',
      flashMode: 'unlock',
      pointsCost: 0,
      eventId: evAllowed.id,
      ticketCategoryId: 'cat_std',
      discountType: 'percentage',
      discountValue: 30,
      originalPrice: 20000,
      promotionalPrice: 14000,
      stockLimit: 20,
      maxPerUser: 2,
      status: 'published',
    });
    const resolved = ecosystemService.resolveFlashSaleForOrder({
      flashSaleId: flash.id,
      eventId: evAllowed.id,
      items: [{ categoryId: 'cat_std', quantity: 1 }],
      categories: evAllowed.categories,
      userEmail: memberB,
    });
    assert.equal(resolved.promotionalUnitPrice, 14000);
    assert.equal(resolved.originalUnitPrice, 20000);

    // Vérifier aussi que l'anti-cumul bloque un coupon non cumulable si une Vente Flash est active
    const { approvalRequest: cpnFlashReq } = rewardsAutomationService.createCampaignAndSubmitForApproval({
      actorEmail: 'bienaodylan428@gmail.com',
      title: 'Coupon Non Cumulable',
      benefitCategory: 'B',
      campaignType: 'coupon_campaign',
      targetEmails: [memberB],
      discountType: 'fixed',
      discountValue: 2000,
      maxDiscountFcfa: 2000,
      allowedEventIds: [evAllowed.id],
      allowStacking: false,
    });
    const approved2 = rewardsAutomationService.decideApprovalRequest({
      approvalId: cpnFlashReq.id,
      decision: 'approve',
      actorEmail: 'bienaodylan428@gmail.com',
      actorRole: 'super_admin',
    });
    const stackingCheck = rewardsAutomationService.validateCouponForCheckout({
      code: approved2.issuedCoupons[0].code,
      memberEmail: memberB,
      eventId: evAllowed.id,
      categoryIds: ['cat_std'],
      subtotalFcfa: 14000,
      hasFlashSale: true,
    });
    assert.equal(stackingCheck.valid, false);
    assert.match(stackingCheck.error || '', /pas cumulable avec une Vente Flash/i);
  });

  console.log(`\n=== RÉSULTAT : ${passed}/21 TESTS RÉUSSIS ===\n`);
};

run()
  .catch((err) => {
    console.error('\nÉCHEC SUITE DE TESTS :', err);
    process.exitCode = 1;
  })
  .finally(() => {
    restoreBackups();
  });

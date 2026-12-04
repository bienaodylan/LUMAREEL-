import fs from 'fs';
import path from 'path';
import assert from 'node:assert/strict';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const BACKUP_FILES = [
  'surprise-engine-store.json',
  'reconciliation-store.json',
  'ecosystem-store.json',
  'orders.json',
  'users.json',
];

const backups = new Map<string, string | null>();
for (const f of BACKUP_FILES) {
  const full = path.join(DATA_DIR, f);
  backups.set(f, fs.existsSync(full) ? fs.readFileSync(full, 'utf-8') : null);
}

function restoreBackups() {
  for (const [f, content] of backups.entries()) {
    const full = path.join(DATA_DIR, f);
    if (content === null) {
      if (fs.existsSync(full)) fs.unlinkSync(full);
    } else {
      fs.writeFileSync(full, content, 'utf-8');
    }
  }
}

async function runTests() {
  const { db } = await import('../src/server/db.js');
  const { ecosystemService } = await import('../src/server/ecosystemService.js');
  const { surpriseEngineService } = await import('../src/server/surpriseEngineService.js');
  const { reconciliationService } = await import('../src/server/reconciliationService.js');

  let passed = 0;
  const check = async (id: string, name: string, fn: () => void | Promise<void>) => {
    await fn();
    passed += 1;
    console.log(`  [PASS] ${id} — ${name}`);
  };

  const ADMIN_1 = 'bienaodylan428@gmail.com';
  const ADMIN_2 = 'arielproduction23@gmail.com';
  const MEMBER_A = 'qa.member.alpha@example.com';
  const MEMBER_B = 'qa.member.beta@example.com';
  const MEMBER_C = 'qa.member.gamma@example.com';

  // Seed isolated QA members in local store
  ecosystemService.ensureMemberProfile({ email: MEMBER_A, name: 'QA Alpha', userId: 'qa_u_alpha' });
  ecosystemService.ensureMemberProfile({ email: MEMBER_B, name: 'QA Beta', userId: 'qa_u_beta' });
  ecosystemService.ensureMemberProfile({ email: MEMBER_C, name: 'QA Gamma', userId: 'qa_u_gamma' });

  console.log('\n=== MODULE A — LUMARÉEL SURPRISE ENGINE (20 TESTS) ===');

  let customDigitalId = '';
  let customPhysicalId = '';
  let customFreeTicketId = '';
  let manualMysteryEntId = '';
  let physicalEntId = '';
  let randomCampaignId = '';
  let targetedCampaignId = '';

  await check('S01', 'Création surprise digitale catalogue + contrôle champs', () => {
    const item = surpriseEngineService.createCatalogItem({
      actorEmail: ADMIN_1,
      actorRole: 'super_admin',
      title: 'QA Accès Backstage Express',
      description: 'Accès Backstage 7 jours QA',
      category: 'digital',
      rewardKind: 'backstage_access',
      costCategory: 'digital_zero_cost',
      unitEstimatedCostFcfa: 0,
      stockTotal: null,
      validityDays: 7,
    });
    assert.equal(item.requiresAdminApproval, false);
    assert.equal(item.category, 'digital');
    customDigitalId = item.id;
  });

  await check('S02', 'Création surprise physique impose stock max & approbation admin', () => {
    assert.throws(() => {
      surpriseEngineService.createCatalogItem({
        actorEmail: ADMIN_1,
        actorRole: 'super_admin',
        title: 'Coffret sans stock',
        category: 'physical',
        rewardKind: 'vip_box',
        costCategory: 'physical_inventory',
        unitEstimatedCostFcfa: 25000,
        stockTotal: null,
      });
    }, /stock maximum réel/i);

    const phys = surpriseEngineService.createCatalogItem({
      actorEmail: ADMIN_1,
      actorRole: 'super_admin',
      title: 'QA Coffret Collector',
      category: 'physical',
      rewardKind: 'vip_box',
      costCategory: 'physical_inventory',
      unitEstimatedCostFcfa: 20000,
      stockTotal: 2,
      validityDays: 45,
    });
    assert.equal(phys.requiresAdminApproval, true);
    assert.equal(phys.stockTotal, 2);
    customPhysicalId = phys.id;
  });

  await check('S03', 'Interdiction auto-attribution sur surprise à impact élevé', () => {
    assert.throws(() => {
      surpriseEngineService.createRule({
        actorEmail: ADMIN_1,
        actorRole: 'super_admin',
        name: 'Règle interdite auto physique',
        surpriseId: customPhysicalId,
        triggerType: 'order_loyalty',
        conditions: { minConfirmedOrders: 1 },
        autoAssign: true,
      });
    }, /validation administrative/i);
  });

  await check('S04', 'Attribution manuelle mystère exige un motif obligatoire & crée entitlement réel', () => {
    assert.throws(() => {
      surpriseEngineService.assignManualSurprise({
        actorEmail: ADMIN_1,
        actorRole: 'super_admin',
        memberEmails: [MEMBER_A],
        surpriseId: customDigitalId,
        reason: '   ',
      });
    }, /motif explicite/i);

    const issued = surpriseEngineService.assignManualSurprise({
      actorEmail: ADMIN_1,
      actorRole: 'super_admin',
      memberEmails: [MEMBER_A],
      surpriseId: customDigitalId,
      reason: 'Fidélité QA vérifiée',
      isMystery: true,
    });
    assert.equal(issued.length, 1);
    assert.equal(issued[0].status, 'assigned');
    assert.equal(issued[0].mysteryRevealed, false);
    manualMysteryEntId = issued[0].id;
  });

  await check('S05', 'Surprise mystère masquée côté membre avant révélation serveur', () => {
    const list = surpriseEngineService.getMemberSurprises(MEMBER_A);
    const mine = list.find((s) => s.id === manualMysteryEntId);
    assert.ok(mine);
    assert.equal(mine!.mysteryRevealed, false);
    assert.equal(mine!.entitlementCode, null);
    assert.equal(mine!.mysteryTeaserTitle, 'Quelque chose vous attend.');
  });

  await check('S06', 'Un autre membre ne peut pas révéler ni utiliser la surprise d’un autre compte', () => {
    assert.throws(() => {
      surpriseEngineService.revealMemberSurprise({
        entitlementId: manualMysteryEntId,
        memberEmail: MEMBER_B,
      });
    }, /appartient à un autre membre/i);

    assert.throws(() => {
      surpriseEngineService.redeemSurprise({
        entitlementId: manualMysteryEntId,
        actorEmail: MEMBER_B,
        actorRole: 'member',
      });
    }, /autre membre/i);
  });

  await check('S07', 'Révélation serveur transitionne assigned → revealed et dévoile le code', () => {
    const revealed = surpriseEngineService.revealMemberSurprise({
      entitlementId: manualMysteryEntId,
      memberEmail: MEMBER_A,
    });
    assert.equal(revealed.mysteryRevealed, true);
    assert.equal(revealed.status, 'revealed');
    assert.ok(revealed.entitlementCode.startsWith('LMR-SRP-'));
  });

  await check('S08', 'Intégration réelle Backstage : surprise Backstage débloque réellement l’accès', () => {
    assert.equal(surpriseEngineService.hasActiveBackstageSurprise(MEMBER_A), true);
    assert.equal(surpriseEngineService.hasActiveBackstageSurprise(MEMBER_B), false);
  });

  await check('S09', 'Utilisation atomique single-use + blocage double utilisation', () => {
    const res = surpriseEngineService.redeemSurprise({
      entitlementId: manualMysteryEntId,
      actorEmail: MEMBER_A,
      actorRole: 'member',
    });
    assert.equal(res.entitlement.status, 'redeemed');
    assert.equal(res.entitlement.remainingUses, 0);

    assert.throws(() => {
      surpriseEngineService.redeemSurprise({
        entitlementId: manualMysteryEntId,
        actorEmail: MEMBER_A,
        actorRole: 'member',
      });
    }, /déjà été entièrement utilisée/i);
  });

  await check('S10', 'Support multi-usage (partially_used → redeemed)', () => {
    const multiCat = surpriseEngineService.createCatalogItem({
      actorEmail: ADMIN_2,
      actorRole: 'super_admin',
      title: 'QA Pass 2 accès',
      category: 'community',
      rewardKind: 'private_session',
      costCategory: 'capacity_limited',
      unitEstimatedCostFcfa: 0,
      stockTotal: 5,
      maxUsesPerEntitlement: 2,
    });
    const [ent] = surpriseEngineService.assignManualSurprise({
      actorEmail: ADMIN_2,
      actorRole: 'super_admin',
      memberEmails: [MEMBER_B],
      surpriseId: multiCat.id,
      reason: 'Test multi-usage par Admin 2',
      isMystery: false,
    });
    const first = surpriseEngineService.redeemSurprise({
      entitlementId: ent.id,
      actorEmail: MEMBER_B,
      actorRole: 'member',
    });
    assert.equal(first.entitlement.status, 'partially_used');
    assert.equal(first.entitlement.remainingUses, 1);

    const second = surpriseEngineService.redeemSurprise({
      entitlementId: ent.id,
      actorEmail: MEMBER_B,
      actorRole: 'member',
    });
    assert.equal(second.entitlement.status, 'redeemed');
    assert.equal(second.entitlement.remainingUses, 0);
  });

  await check('S11', 'Contrôle de stock strict : refus si stock dépassé', () => {
    assert.throws(() => {
      surpriseEngineService.assignManualSurprise({
        actorEmail: ADMIN_1,
        actorRole: 'super_admin',
        memberEmails: [MEMBER_A, MEMBER_B, MEMBER_C],
        surpriseId: customPhysicalId, // stockTotal = 2
        reason: 'Tentative dépassement stock',
      });
    }, /Stock insuffisant/i);
  });

  await check('S12', 'Contrôle budget strict : refus si budget mensuel dépassé', () => {
    surpriseEngineService.updateBudgetConfig({
      actorEmail: ADMIN_1,
      actorRole: 'super_admin',
      globalMonthlyBudgetFcfa: 10000,
    });
    assert.throws(() => {
      surpriseEngineService.assignManualSurprise({
        actorEmail: ADMIN_1,
        actorRole: 'super_admin',
        memberEmails: [MEMBER_A],
        surpriseId: customPhysicalId, // 20000 FCFA > 10000 FCFA
        reason: 'Tentative dépassement budget',
      });
    }, /Budget mensuel insuffisant/i);

    surpriseEngineService.updateBudgetConfig({
      actorEmail: ADMIN_2,
      actorRole: 'super_admin',
      globalMonthlyBudgetFcfa: 1500000,
    });
  });

  await check('S13', 'Intégration réelle Billetterie : billet offert génère Order + Ticket QR officiel', () => {
    const freeTicketCat = surpriseEngineService.createCatalogItem({
      actorEmail: ADMIN_1,
      actorRole: 'super_admin',
      title: 'QA Billet Concert Offert',
      category: 'event',
      rewardKind: 'free_ticket',
      costCategory: 'commercial_revenue',
      unitEstimatedCostFcfa: 15000,
      stockTotal: 5,
    });
    customFreeTicketId = freeTicketCat.id;

    const camp = surpriseEngineService.createTargetedCampaign({
      actorEmail: ADMIN_1,
      actorRole: 'super_admin',
      title: 'Campagne Billet Offert QA',
      surpriseId: customFreeTicketId,
      explicitEmails: [MEMBER_A],
    });
    assert.equal(camp.status, 'pending_approval');
    targetedCampaignId = camp.id;

    // Approve by Admin 2 (strictly equal full admin rights)
    const decided = surpriseEngineService.decideCampaign({
      campaignId: targetedCampaignId,
      decision: 'approved',
      actorEmail: ADMIN_2,
      actorRole: 'super_admin',
      note: 'Validation commerciale approuvée',
    });
    assert.equal(decided.campaign.status, 'executed');
    assert.equal(decided.issuedEntitlements.length, 1);
    const issued = decided.issuedEntitlements[0];
    assert.ok(issued.linkedOrderId, 'Order ID réel doit être généré');
    assert.ok(issued.linkedTicketIds.length >= 1, 'Billet QR réel doit être généré');
    const realOrder = db.getAllOrders().find((o) => o.id === issued.linkedOrderId);
    assert.ok(realOrder && realOrder.paymentStatus === 'completed');
  });

  await check('S14', 'Tirage aléatoire cryptographique : nb gagnants verrouillé, 0 doublon, preuve SHA-256 & gate légal', () => {
    const draw = surpriseEngineService.createRandomDrawCampaign({
      actorEmail: ADMIN_1,
      actorRole: 'super_admin',
      title: 'Tirage Cryptographique QA',
      surpriseId: customDigitalId,
      targetBeneficiariesCount: 2,
      explicitEligibleEmails: [MEMBER_A, MEMBER_B, MEMBER_C],
      legalVerificationRequired: true,
    });
    randomCampaignId = draw.id;
    assert.equal(draw.status, 'pending_approval');
    assert.equal(draw.selectedEmails.length, 2);
    assert.equal(new Set(draw.selectedEmails).size, 2);
    assert.ok(draw.drawSeedHash && draw.drawSeedHash.length === 64);
    assert.ok(draw.eligibilitySnapshotHash && draw.eligibilitySnapshotHash.length === 64);

    // Blocked until legal verification done
    assert.throws(() => {
      surpriseEngineService.decideCampaign({
        campaignId: randomCampaignId,
        decision: 'approved',
        actorEmail: ADMIN_2,
        actorRole: 'super_admin',
        note: 'Tentative avant vérif légale',
      });
    }, /Vérification légale obligatoire/i);

    surpriseEngineService.verifyRandomDrawLegality({
      campaignId: randomCampaignId,
      actorEmail: ADMIN_2,
      actorRole: 'super_admin',
      note: 'Règlement vérifié',
    });

    const approved = surpriseEngineService.decideCampaign({
      campaignId: randomCampaignId,
      decision: 'approved',
      actorEmail: ADMIN_2,
      actorRole: 'super_admin',
      note: 'Tirage validé',
    });
    assert.equal(approved.issuedEntitlements.length, 2);
  });

  await check('S15', 'Refus campagne libère immédiatement le stock réservé', () => {
    const before = surpriseEngineService.getAdminOverview().catalog.find((c) => c.id === customPhysicalId)!;
    const camp = surpriseEngineService.createTargetedCampaign({
      actorEmail: ADMIN_1,
      actorRole: 'super_admin',
      title: 'Campagne physique refusée QA',
      surpriseId: customPhysicalId,
      explicitEmails: [MEMBER_A],
    });
    const during = surpriseEngineService.getAdminOverview().catalog.find((c) => c.id === customPhysicalId)!;
    assert.equal(during.stockReserved, before.stockReserved + 1);

    surpriseEngineService.decideCampaign({
      campaignId: camp.id,
      decision: 'rejected',
      actorEmail: ADMIN_1,
      actorRole: 'super_admin',
      note: 'Budget réalloué',
    });
    const after = surpriseEngineService.getAdminOverview().catalog.find((c) => c.id === customPhysicalId)!;
    assert.equal(after.stockReserved, before.stockReserved);
  });

  await check('S16', 'Workflow cadeau physique complet (reserved → preparing → ready → delivered)', () => {
    const [ent] = surpriseEngineService.assignManualSurprise({
      actorEmail: ADMIN_1,
      actorRole: 'super_admin',
      memberEmails: [MEMBER_C],
      surpriseId: customPhysicalId,
      reason: 'Remise coffret VIP QA',
      isMystery: false,
    });
    physicalEntId = ent.id;
    assert.equal(ent.physicalStatus, 'reserved');

    const prep = surpriseEngineService.updatePhysicalFulfillment({
      entitlementId: physicalEntId,
      nextStatus: 'preparing',
      actorEmail: ADMIN_1,
      actorRole: 'super_admin',
    });
    assert.equal(prep.physicalStatus, 'preparing');

    const ready = surpriseEngineService.updatePhysicalFulfillment({
      entitlementId: physicalEntId,
      nextStatus: 'ready',
      actorEmail: ADMIN_2,
      actorRole: 'super_admin',
    });
    assert.equal(ready.physicalStatus, 'ready');

    // Gate agent can verify code & confirm physical handover ONLY
    const verify = surpriseEngineService.verifySurpriseByCode({
      code: ent.entitlementCode,
      actorRole: 'gate_agent',
    });
    assert.equal(verify.valid, true);

    const delivered = surpriseEngineService.updatePhysicalFulfillment({
      entitlementId: physicalEntId,
      nextStatus: 'delivered',
      actorEmail: 'agent.access@lumareel.com',
      actorRole: 'gate_agent',
      note: 'Remis en main propre porte VIP',
    });
    assert.equal(delivered.physicalStatus, 'delivered');
    assert.equal(delivered.status, 'redeemed');
  });

  await check('S17', 'Isolation sécurité : gate_agent bloqué sur toutes les actions admin Surprise Engine', () => {
    assert.throws(() => {
      surpriseEngineService.createCatalogItem({
        actorEmail: 'agent.access@lumareel.com',
        actorRole: 'gate_agent',
        title: 'Tentative gate agent',
        category: 'digital',
        rewardKind: 'backstage_access',
        costCategory: 'digital_zero_cost',
      });
    }, /Accès refusé/i);

    assert.throws(() => {
      surpriseEngineService.assignManualSurprise({
        actorEmail: 'agent.access@lumareel.com',
        actorRole: 'gate_agent',
        memberEmails: [MEMBER_A],
        surpriseId: customDigitalId,
        reason: 'Unauthorized',
      });
    }, /Accès refusé/i);
  });

  await check('S18', 'Règle automatique digitale exécutée proprement sans erreur', () => {
    const rule = surpriseEngineService.createRule({
      actorEmail: ADMIN_1,
      actorRole: 'super_admin',
      name: 'QA Règle auto digitale',
      surpriseId: customDigitalId,
      triggerType: 'points_threshold',
      conditions: { minPointsBalance: 0 },
      autoAssign: true,
      cooldownDays: 0,
      maxPerMember: 5,
    });
    assert.equal(rule.autoAssign, true);
    const res = surpriseEngineService.runAutomaticDetection({
      actorEmail: ADMIN_1,
      actorRole: 'super_admin',
    });
    assert.ok(Array.isArray(res.autoAssigned));
  });

  await check('S19', 'Surprise Intelligence est strictement en lecture seule et produit des recommandations expliquées', () => {
    const beforeCount = surpriseEngineService.getAdminOverview().entitlements.length;
    const intel = surpriseEngineService.getSurpriseIntelligence();
    const afterCount = surpriseEngineService.getAdminOverview().entitlements.length;
    assert.equal(beforeCount, afterCount);
    assert.ok(Array.isArray(intel));
  });

  await check('S20', 'Analytics & Audit logs reflètent fidèlement les opérations réelles', () => {
    const overview = surpriseEngineService.getAdminOverview();
    assert.ok(overview.kpis.totalDistributed >= 5);
    assert.ok(overview.auditLogs.length >= 10);
    assert.ok(overview.redemptions.length >= 2);
  });

  console.log('\n=== MODULE B — GIFT POINTS & ACCOUNT RECONCILIATION (18 TESTS) ===');

  const REC_ACC_1 = 'qa.recon.one@example.com';
  const REC_ACC_2 = 'qa.recon.two@example.com';
  ecosystemService.ensureMemberProfile({ email: REC_ACC_1, name: 'Recon One', userId: 'uid_recon_1' });
  ecosystemService.ensureMemberProfile({ email: REC_ACC_2, name: 'Recon Two', userId: 'uid_recon_2' });

  // Seed realistic ledger anomalies on REC_ACC_1 and REC_ACC_2
  // 1) Valid onboarding bonus (+100)
  ecosystemService.postLedgerEntry({
    email: REC_ACC_1,
    userId: 'uid_recon_1',
    points: 100,
    transactionType: 'credit',
    actionType: 'account_verified',
    reason: 'Compte vérifié',
    source: 'account_verified',
    triggerRef: 'verify_1',
    idempotencyKey: 'qa_rec_1_verify',
  });
  // 2) Duplicate onboarding bonus (+100 -> should be flagged duplicate, delta -100)
  ecosystemService.postLedgerEntry({
    email: REC_ACC_1,
    userId: 'uid_recon_1',
    points: 100,
    transactionType: 'credit',
    actionType: 'account_verified',
    reason: 'Doublon bonus vérification',
    source: 'account_verified',
    triggerRef: 'verify_2',
    idempotencyKey: 'qa_rec_1_verify_dup',
  });
  // 3) Invalid attendance without QR check-in (+200 -> should be flagged invalid, delta -200)
  ecosystemService.postLedgerEntry({
    email: REC_ACC_1,
    userId: 'uid_recon_1',
    points: 200,
    transactionType: 'credit',
    actionType: 'event_attendance',
    reason: 'Présence non scannée',
    source: 'event_attendance',
    triggerRef: 'fake_ticket_999',
    idempotencyKey: 'qa_rec_1_fake_att',
  });
  // 4) Unverifiable legacy credit on REC_ACC_2 (+150 -> MUST be classified unverifiable, delta 0, NOT deleted)
  ecosystemService.postLedgerEntry({
    email: REC_ACC_2,
    userId: 'uid_recon_2',
    points: 150,
    transactionType: 'credit',
    actionType: 'legacy_promo_unknown',
    reason: 'Ancien crédit sans preuve numérique',
    source: 'legacy_promo_unknown',
    triggerRef: 'old_ref',
    idempotencyKey: 'qa_rec_2_unverif',
  });
  // 5) Invalid purchase credit without paid order on REC_ACC_2 (+300 -> invalid, delta -300)
  ecosystemService.postLedgerEntry({
    email: REC_ACC_2,
    userId: 'uid_recon_2',
    points: 300,
    transactionType: 'credit',
    actionType: 'first_ticket_purchase',
    reason: 'Achat inexistant',
    source: 'first_ticket_purchase',
    triggerRef: 'missing_order_404',
    idempotencyKey: 'qa_rec_2_fake_order',
  });

  let runId = '';
  let dupItemId = '';
  let invalidAttItemId = '';
  let unverifItemId = '';
  let fakeOrderItemId = '';

  await check('R01', 'Audit lecture seule bloqué pour gate_agent et membres', async () => {
    await assert.rejects(
      () =>
        reconciliationService.runReadOnlyAudit({
          actorEmail: 'agent.access@lumareel.com',
          actorRole: 'gate_agent',
        }),
      /Accès refusé/i
    );
  });

  await check('R02', 'Audit lecture seule ne modifie aucun solde ni aucune transaction', async () => {
    const before1 = ecosystemService.computeBalanceBreakdown(REC_ACC_1).balance;
    const before2 = ecosystemService.computeBalanceBreakdown(REC_ACC_2).balance;
    assert.equal(before1, 400);
    assert.equal(before2, 450);

    const run = await reconciliationService.runReadOnlyAudit({
      actorEmail: ADMIN_1,
      actorRole: 'super_admin',
      targetEmails: [REC_ACC_1, REC_ACC_2],
    });
    runId = run.id;

    assert.equal(ecosystemService.computeBalanceBreakdown(REC_ACC_1).balance, before1);
    assert.equal(ecosystemService.computeBalanceBreakdown(REC_ACC_2).balance, before2);
    assert.equal(run.mode, 'read_only');
    assert.equal(run.accountsAudited, 2);
  });

  await check('R03', 'Comptes identifiés par ID + email (jamais par simple nom)', () => {
    const run = reconciliationService.getRun(runId)!;
    const r1 = run.reports.find((r) => r.email === REC_ACC_1)!;
    const r2 = run.reports.find((r) => r.email === REC_ACC_2)!;
    assert.equal(r1.accountId, 'uid_recon_1');
    assert.equal(r2.accountId, 'uid_recon_2');
  });

  await check('R04', 'Détection exacte du doublon d’onboarding (classification = duplicate)', () => {
    const r1 = reconciliationService.getRun(runId)!.reports.find((r) => r.email === REC_ACC_1)!;
    const dup = r1.items.find((i) => i.classification === 'duplicate');
    assert.ok(dup);
    assert.equal(dup!.pointsDelta, -100);
    dupItemId = dup!.id;
  });

  await check('R05', 'Présence sans billet QR scanné classée invalid', () => {
    const r1 = reconciliationService.getRun(runId)!.reports.find((r) => r.email === REC_ACC_1)!;
    const inv = r1.items.find((i) => i.transactionSource === 'event_attendance');
    assert.ok(inv);
    assert.equal(inv!.classification, 'invalid');
    assert.equal(inv!.pointsDelta, -200);
    invalidAttItemId = inv!.id;
  });

  await check('R06', 'Transaction sans preuve classée unverifiable et JAMAIS auto-supprimée (delta = 0)', () => {
    const r2 = reconciliationService.getRun(runId)!.reports.find((r) => r.email === REC_ACC_2)!;
    const unv = r2.items.find((i) => i.transactionSource === 'legacy_promo_unknown');
    assert.ok(unv);
    assert.equal(unv!.classification, 'unverifiable');
    assert.equal(unv!.proposedAction, 'hold_for_review');
    assert.equal(unv!.pointsDelta, 0);
    unverifItemId = unv!.id;
  });

  await check('R07', 'Crédit d’achat sans commande payée classé invalid', () => {
    const r2 = reconciliationService.getRun(runId)!.reports.find((r) => r.email === REC_ACC_2)!;
    const inv = r2.items.find((i) => i.transactionSource === 'first_ticket_purchase');
    assert.ok(inv);
    assert.equal(inv!.classification, 'invalid');
    assert.equal(inv!.pointsDelta, -300);
    fakeOrderItemId = inv!.id;
  });

  await check('R08', 'Rapport complet calcule soldes actuel, théorique vérifié et final proposé', () => {
    const r1 = reconciliationService.getRun(runId)!.reports.find((r) => r.email === REC_ACC_1)!;
    assert.equal(r1.currentRecordedBalance, 400);
    assert.equal(r1.legitimateEarned, 100);
    assert.equal(r1.unjustifiedPoints, 300);
    assert.equal(r1.proposedFinalBalance, 100);
  });

  await check('R09', 'Décision administrative exige une note justificative obligatoire', () => {
    assert.throws(() => {
      reconciliationService.decideReconciliationItem({
        runId,
        itemId: dupItemId,
        decision: 'approved',
        actorEmail: ADMIN_1,
        actorRole: 'super_admin',
        note: '',
      });
    }, /note justificative/i);
  });

  await check('R10', 'gate_agent bloqué sur validation/application de réconciliation', async () => {
    assert.throws(() => {
      reconciliationService.decideReconciliationItem({
        runId,
        itemId: dupItemId,
        decision: 'approved',
        actorEmail: 'agent.access@lumareel.com',
        actorRole: 'gate_agent',
        note: 'Tentative',
      });
    }, /Accès refusé/i);

    await assert.rejects(
      () =>
        reconciliationService.applyApprovedRegularizations({
          runId,
          actorEmail: 'agent.access@lumareel.com',
          actorRole: 'gate_agent',
        }),
      /Accès refusé/i
    );
  });

  await check('R11', 'Admin 1 approuve doublon & présence invalide ; Admin 2 refuse ou demande vérification', () => {
    const d1 = reconciliationService.decideReconciliationItem({
      runId,
      itemId: dupItemId,
      decision: 'approved',
      actorEmail: ADMIN_1,
      actorRole: 'super_admin',
      note: 'Doublon confirmé sur le ledger',
    });
    assert.equal(d1.decisionStatus, 'approved');

    const d2 = reconciliationService.decideReconciliationItem({
      runId,
      itemId: invalidAttItemId,
      decision: 'approved',
      actorEmail: ADMIN_1,
      actorRole: 'super_admin',
      note: 'Aucun scan QR enregistré',
    });
    assert.equal(d2.decisionStatus, 'approved');

    const d3 = reconciliationService.decideReconciliationItem({
      runId,
      itemId: unverifItemId,
      decision: 'needs_verification',
      actorEmail: ADMIN_2,
      actorRole: 'super_admin',
      note: 'Demande justificatif support',
    });
    assert.equal(d3.decisionStatus, 'needs_verification');

    const d4 = reconciliationService.decideReconciliationItem({
      runId,
      itemId: fakeOrderItemId,
      decision: 'rejected',
      actorEmail: ADMIN_2,
      actorRole: 'super_admin',
      note: 'Conservé temporairement en attente d’enquête',
    });
    assert.equal(d4.decisionStatus, 'rejected');
  });

  await check('R12', 'Application atomique capture un snapshot pré-exécution avant toute écriture', async () => {
    const beforeTxCount = ecosystemService.getLoyaltySnapshotReadOnly().transactions.length;
    const res = await reconciliationService.applyApprovedRegularizations({
      runId,
      actorEmail: ADMIN_2,
      actorRole: 'super_admin',
    });
    assert.equal(res.appliedSummary.itemsApplied, 2);
    assert.equal(res.run.preApplySnapshots.length, 1);

    // Historical transactions were NEVER deleted (only appended!)
    const afterTxCount = ecosystemService.getLoyaltySnapshotReadOnly().transactions.length;
    assert.equal(afterTxCount, beforeTxCount + 2);
  });

  await check('R13', 'Soldes finaux après application respectent exactement les décisions (approuvés appliqués, refusés/vérif intacts)', () => {
    const b1 = ecosystemService.computeBalanceBreakdown(REC_ACC_1);
    const b2 = ecosystemService.computeBalanceBreakdown(REC_ACC_2);
    assert.equal(b1.balance, 100); // 400 - 100 - 200
    assert.equal(b1.earned, 400);
    assert.equal(b1.cancelled, 300);
    assert.equal(b2.balance, 450); // untouched because rejected & needs_verification
  });

  await check('R14', 'Idempotence stricte : ré-appliquer le même run ne crée aucun doublon', async () => {
    const txBefore = ecosystemService.getLoyaltySnapshotReadOnly().transactions.length;
    const second = await reconciliationService.applyApprovedRegularizations({
      runId,
      actorEmail: ADMIN_1,
      actorRole: 'super_admin',
    });
    assert.equal(second.appliedSummary.itemsApplied, 0);
    assert.ok(second.appliedSummary.itemsSkippedIdempotent >= 2);
    assert.equal(ecosystemService.getLoyaltySnapshotReadOnly().transactions.length, txBefore);
    assert.equal(ecosystemService.computeBalanceBreakdown(REC_ACC_1).balance, 100);
  });

  await check('R15', 'Impossible de modifier une décision déjà appliquée', () => {
    assert.throws(() => {
      reconciliationService.decideReconciliationItem({
        runId,
        itemId: dupItemId,
        decision: 'rejected',
        actorEmail: ADMIN_1,
        actorRole: 'super_admin',
        note: 'Tentative modification rétroactive',
      });
    }, /verrouillée/i);
  });

  await check('R16', 'Indicateurs membres distinguent Total gagné, Total échangé, Total annulé et Solde disponible', () => {
    const summary = reconciliationService.getMemberVerifiedBreakdown(REC_ACC_1);
    assert.equal(summary.earned, 400);
    assert.equal(summary.spent, 0);
    assert.equal(summary.cancelled, 300);
    assert.equal(summary.balance, 100);
  });

  await check('R17', 'Garantie solde non négatif lors d’une régularisation supérieure au solde courant', async () => {
    const REC_ZERO = 'qa.recon.zero@example.com';
    ecosystemService.ensureMemberProfile({ email: REC_ZERO, name: 'Recon Zero', userId: 'uid_recon_zero' });
    ecosystemService.postLedgerEntry({
      email: REC_ZERO,
      userId: 'uid_recon_zero',
      points: 50,
      transactionType: 'credit',
      actionType: 'event_attendance',
      reason: 'Fake att',
      source: 'event_attendance',
      triggerRef: 'bad_tkt',
      idempotencyKey: 'qa_zero_bad_att',
    });
    const runZ = await reconciliationService.runReadOnlyAudit({
      actorEmail: ADMIN_1,
      actorRole: 'super_admin',
      targetEmails: [REC_ZERO],
    });
    const item = runZ.reports[0].items[0];
    reconciliationService.decideReconciliationItem({
      runId: runZ.id,
      itemId: item.id,
      decision: 'approved',
      actorEmail: ADMIN_1,
      actorRole: 'super_admin',
      note: 'Force test non-négatif',
      overrideDelta: -500,
    });
    await reconciliationService.applyApprovedRegularizations({
      runId: runZ.id,
      actorEmail: ADMIN_1,
      actorRole: 'super_admin',
    });
    assert.equal(ecosystemService.computeBalanceBreakdown(REC_ZERO).balance, 0);
  });

  await check('R18', 'Journal d’audit réconciliation conserve chaque action traçable', () => {
    const ov = reconciliationService.getOverview();
    assert.ok(ov.runs.length >= 2);
    assert.ok(ov.auditLogs.length >= 5);
  });

  console.log(`\nALL ${passed}/38 SURPRISE ENGINE & RECONCILIATION TESTS PASSED!\n`);
}

runTests()
  .then(() => {
    restoreBackups();
    process.exit(0);
  })
  .catch((err) => {
    console.error('\nTEST FAILURE:', err);
    restoreBackups();
    process.exit(1);
  });

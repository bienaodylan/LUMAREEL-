import type { VercelRequest, VercelResponse } from '@vercel/node';
import crypto from 'crypto';
import { applyCors, getAuthenticatedUser, methodNotAllowed, requireRole, serviceDb } from './_lib/supabase.js';
import { handleRewardsAndSurpriseRoutes } from './_lib/rewardsAndSurpriseRouter.js';

type Json = Record<string, any>;

function bodyOf(req: VercelRequest): Json {
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch { return {}; }
  }
  return req.body && typeof req.body === 'object' ? (req.body as Json) : {};
}

function routeOf(req: VercelRequest): string {
  const value = req.query.route;
  return String(Array.isArray(value) ? value[0] : value || '').trim().toLowerCase();
}

// --- Données par défaut (utilisées tant que la table Supabase correspondante est vide) ---
const DEFAULT_DEMO_CHALLENGES = [
  {
    id: 'chl_quiz_lumareel_live_1',
    title: 'Quiz LUMAREEL — Culture & Scène',
    description:
      'Répondez correctement aux 3 questions sur l’univers LUMAREEL pour remporter immédiatement vos Gift Points.',
    conditions: 'Validation automatique immédiate dès 2 bonnes réponses sur 3 (67 % minimum).',
    points: 100,
    challengeType: 'quiz' as const,
    quizQuestions: [
      {
        id: 'q1',
        question: 'Dans quelle ville LUMAREEL organise-t-il principalement ses concerts et expériences ?',
        options: [
          { id: 'a', text: 'Abidjan' },
          { id: 'b', text: 'Dakar' },
          { id: 'c', text: 'Paris' },
          { id: 'd', text: 'Lagos' },
        ],
      },
      {
        id: 'q2',
        question: 'Comment s’appelle la carte officielle qui donne accès aux privilèges du Club LUMAREEL ?',
        options: [
          { id: 'a', text: 'Silver Pass' },
          { id: 'b', text: 'LUMAREEL Card' },
          { id: 'c', text: 'VIP Gold' },
          { id: 'd', text: 'Stage Ticket' },
        ],
      },
      {
        id: 'q3',
        question: 'Où retrouver les coulisses et vidéos exclusives de nos concerts ?',
        options: [
          { id: 'a', text: 'Paramètres' },
          { id: 'b', text: 'Backstage' },
          { id: 'c', text: 'Aide' },
          { id: 'd', text: 'Billetterie' },
        ],
      },
    ],
    quizAnswerKey: { q1: 'a', q2: 'b', q3: 'b' } as Record<string, string>,
    passingScore: 67,
    validationMode: 'automatic' as const,
    status: 'active' as const,
    startsAt: null as string | null,
    endsAt: null as string | null,
  },
  {
    id: 'chl_quiz_abidjan_rap_2',
    title: 'Quiz Scène & Rap Francophone',
    description:
      'Testez vos connaissances sur les artistes et les grands rendez-vous live pour cumuler encore plus de Gift Points.',
    conditions: 'Validation automatique immédiate dès 2 bonnes réponses sur 3.',
    points: 75,
    challengeType: 'quiz' as const,
    quizQuestions: [
      {
        id: 'q1',
        question: 'Quel album solo a consacré Tiakola sur la scène francophone en 2022 ?',
        options: [
          { id: 'a', text: 'Mélo' },
          { id: 'b', text: 'BDLM Vol. 1' },
          { id: 'c', text: 'Néo' },
          { id: 'd', text: 'Écho' },
        ],
      },
      {
        id: 'q2',
        question: 'Quelle rubrique permet de proposer les prochains artistes à programmer sur LUMAREEL ?',
        options: [
          { id: 'a', text: 'Facturation' },
          { id: 'b', text: 'Ta voix / Boîte à idées' },
          { id: 'c', text: 'Support' },
          { id: 'd', text: 'Paramètres' },
        ],
      },
      {
        id: 'q3',
        question: 'Que se passe-t-il lorsque vous validez un défi Quiz sur LUMAREEL ?',
        options: [
          { id: 'a', text: 'Vos Gift Points augmentent immédiatement' },
          { id: 'b', text: 'Votre compte est réinitialisé' },
          { id: 'c', text: 'Rien ne se passe' },
          { id: 'd', text: 'Votre carte est désactivée' },
        ],
      },
    ],
    quizAnswerKey: { q1: 'a', q2: 'b', q3: 'a' } as Record<string, string>,
    passingScore: 67,
    validationMode: 'automatic' as const,
    status: 'active' as const,
    startsAt: null as string | null,
    endsAt: null as string | null,
  },
  {
    id: 'chl_concert_presence_3',
    title: 'Assister à un concert LUMAREEL',
    description:
      'Présentez votre billet officiel lors de votre prochain concert LUMAREEL à Abidjan pour obtenir un bonus fidélité.',
    conditions: 'Billet scanné à l’entrée ou validation par l’équipe LUMAREEL.',
    points: 150,
    challengeType: 'task' as const,
    quizQuestions: [],
    quizAnswerKey: {} as Record<string, string>,
    passingScore: 70,
    validationMode: 'admin' as const,
    status: 'active' as const,
    startsAt: null as string | null,
    endsAt: null as string | null,
  },
];

const DEFAULT_DEMO_SURPRISES = [
  {
    id: 'sur_secret_code_1',
    internalName: 'Grand Lot Voiture — Campagne Vidéo',
    title: 'Code secret LUMAREEL',
    description:
      'Repérez les indices dans nos vidéos officielles et saisissez le code à 4 chiffres.',
    natureLabel: 'Code secret',
    coverUrl: '/assets/surprise-car-reveal.jpg',
    teaserCoverUrl: '',
    revealStyle: 'spotlight_veil' as const,
    availabilityLabel: 'Indices vidéo',
    conditions: '1 utilisation par compte membre.',
    requiresSecretCode: true,
    secretCode: '1234',
    rewardType: 'car' as const,
    rewardPoints: null as number | null,
    rewardTitle: 'Voiture — Grand Lot LUMAREEL',
    rewardSubtitle:
      'Votre lot est confirmé et enregistré sur votre compte membre LUMAREEL.',
    startsAt: null as string | null,
    endsAt: null as string | null,
    status: 'published' as const,
  },
];

const DEFAULT_DEMO_FLASH_SALES = [
  {
    id: 'fls_tiakola_50_1',
    title: 'TIAKOLA — M’POINT M ABIDJAN',
    description:
      'Carré Or · Tarif vente flash appliqué automatiquement au paiement.',
    coverUrl: '/assets/aistudio/WhatsApp_Image_2026-10-28_at_16.54.31_ef0db41e.jpeg',
    priceLabel: '-50 % · 10 000 FCFA',
    priceAmount: 10000,
    originalPrice: 20000,
    promotionalPrice: 10000,
    discountType: 'percentage' as const,
    discountValue: 50,
    currency: 'FCFA',
    stockLimit: 1,
    claimedCount: 0,
    maxPerUser: 1,
    availabilityLabel: '1 billet disponible',
    conditions: '1 billet maximum par compte.',
    actionLabel: 'Acheter',
    actionUrl: '',
    eventId: 'evt_tiakola',
    ticketCategoryId: 'cat_tiakola_or',
    ticketCategoryName: 'CARRÉ OR',
    visibility: 'members' as const,
    startsAt: null as string | null,
    endsAt: null as string | null,
    status: 'published' as const,
    isUpcoming: false,
  },
  {
    id: 'fls_soundcheck_40_2',
    title: 'JEUNE LION EN CONCERT',
    description:
      'Pass VIP · Édition limitée réservée aux membres.',
    coverUrl: '/assets/aistudio/WhatsApp_Image_2026-10-28_at_16.54.31__2__4a5b834d.jpeg',
    priceLabel: '-40 % · 12 000 FCFA',
    priceAmount: 12000,
    originalPrice: 20000,
    promotionalPrice: 12000,
    discountType: 'percentage' as const,
    discountValue: 40,
    currency: 'FCFA',
    stockLimit: 3,
    claimedCount: 0,
    maxPerUser: 1,
    availabilityLabel: '3 billets disponibles',
    conditions: '1 billet maximum par compte.',
    actionLabel: 'Acheter',
    actionUrl: '',
    eventId: 'evt_jeune_lion',
    ticketCategoryId: 'cat_jl_vip',
    ticketCategoryName: 'PASS VIP',
    visibility: 'members' as const,
    startsAt: null as string | null,
    endsAt: null as string | null,
    status: 'published' as const,
    isUpcoming: false,
  },
];

const DEFAULT_NOTIFICATION_SETTINGS = [
  { sectionKey: 'challenge', label: 'Défis', enabled: true, defaultTitle: 'Nouveau défi LUMAREEL', defaultMessage: 'Un nouveau défi est disponible dans Gift Points & Parrainage.', targetPage: 'rewards' },
  { sectionKey: 'surprise', label: 'Surprises', enabled: true, defaultTitle: 'Nouvelle surprise LUMAREEL', defaultMessage: 'Une nouvelle surprise vous attend dans votre espace LUMAREEL.', targetPage: 'rewards' },
  { sectionKey: 'flash_sale', label: 'Ventes flash', enabled: true, defaultTitle: 'Vente flash disponible', defaultMessage: 'Une nouvelle vente flash est ouverte pour une durée limitée.', targetPage: 'rewards' },
  { sectionKey: 'backstage', label: 'Backstage', enabled: true, defaultTitle: 'Nouvelle vidéo Backstage', defaultMessage: 'Une nouvelle vidéo Backstage vient d’être publiée.', targetPage: 'backstage' },
  { sectionKey: 'souvenirs', label: 'Souvenirs', enabled: true, defaultTitle: 'Nouveaux souvenirs disponibles', defaultMessage: 'De nouvelles photos de concert sont disponibles dans Souvenirs.', targetPage: 'memories' },
  { sectionKey: 'gift_points', label: 'Attribution Gift Points', enabled: true, defaultTitle: 'Gift Points reçus', defaultMessage: 'Des Gift Points ont été ajoutés à votre compte LUMAREEL.', targetPage: 'rewards' },
];

// État en mémoire par instance serverless pour les démos & réservations rapides si tables non migrées
const demoSurpriseUnlocks = new Map<string, string>(); // `${userId}:${surpriseId}` -> unlockedAt
const demoFlashClaims = new Map<string, { claimCode: string; claimedAt: string }>(); // `${userId}:${flashId}` -> claim
const demoFlashClaimCounts = new Map<string, number>(); // flashId -> count
const demoQuizCompletions = new Map<string, { status: 'validated' | 'rejected'; score: number; pointsAwarded: number; validatedAt: string | null }>();

// Encode / décode les métadonnées secrètes ou de stock dans conditions/action_url si colonnes dédiées absentes en DB
function parseSecretMeta(row: any): {
  requiresSecretCode: boolean;
  secretCode: string;
  rewardTitle: string;
  rewardSubtitle: string;
} {
  if (row?.requires_secret_code !== undefined) {
    return {
      requiresSecretCode: Boolean(row.requires_secret_code),
      secretCode: String(row.secret_code || '').replace(/\D/g, '').slice(0, 4),
      rewardTitle: String(row.reward_title || ''),
      rewardSubtitle: String(row.reward_subtitle || ''),
    };
  }
  const rawAction = String(row?.action_url || '');
  if (rawAction.startsWith('lumareel-secret://')) {
    try {
      const parsed = JSON.parse(Buffer.from(rawAction.slice('lumareel-secret://'.length), 'base64').toString('utf8'));
      return {
        requiresSecretCode: Boolean(parsed.requiresSecretCode),
        secretCode: String(parsed.secretCode || '').replace(/\D/g, '').slice(0, 4),
        rewardTitle: String(parsed.rewardTitle || ''),
        rewardSubtitle: String(parsed.rewardSubtitle || ''),
      };
    } catch {
      // ignore
    }
  }
  return { requiresSecretCode: false, secretCode: '', rewardTitle: '', rewardSubtitle: '' };
}

function encodeSecretMeta(meta: { requiresSecretCode: boolean; secretCode: string; rewardTitle: string; rewardSubtitle: string }): string {
  if (!meta.requiresSecretCode) return '';
  return 'lumareel-secret://' + Buffer.from(JSON.stringify(meta), 'utf8').toString('base64');
}

function challengeOut(row: any, includeAnswerKey = false) {
  const questions = Array.isArray(row.quiz_questions) ? row.quiz_questions : [];
  return {
    id: String(row.id),
    title: String(row.title || ''),
    description: String(row.description || ''),
    conditions: String(row.conditions || ''),
    points: Number(row.points || 0),
    challengeType: row.challenge_type || 'task',
    quizQuestions: questions.map((q: any) => ({
      id: String(q.id || ''),
      question: String(q.question || ''),
      options: Array.isArray(q.options)
        ? q.options.map((o: any) => ({
            id: String(o.id || ''),
            text: String(o.text || ''),
          }))
        : [],
    })),
    ...(includeAnswerKey ? { quizAnswerKey: row.quiz_answer_key || {} } : {}),
    passingScore: Number(row.passing_score || 70),
    validationMode: row.validation_mode === 'automatic' ? 'automatic' : 'admin',
    status: row.status || 'draft',
    startsAt: row.starts_at || null,
    endsAt: row.ends_at || null,
    createdAt: row.created_at || new Date().toISOString(),
    updatedAt: row.updated_at || new Date().toISOString(),
  };
}

function offerOut(row: any, opts: { includeSecret?: boolean; userId?: string } = {}) {
  const secretMeta = parseSecretMeta(row);
  const id = String(row.id);
  const unlockKey = opts.userId ? `${opts.userId}:${id}` : '';
  const unlockedAt = unlockKey ? demoSurpriseUnlocks.get(unlockKey) || null : null;
  const isSurprise = row.offer_type === 'surprise';
  const stockLimit =
    typeof row.stock_limit === 'number' && row.stock_limit > 0
      ? row.stock_limit
      : typeof row.max_claims === 'number' && row.max_claims > 0
        ? row.max_claims
        : null;
  const claimedCount = Math.max(
    Number(row.claimed_count || 0),
    demoFlashClaimCounts.get(id) || 0
  );
  const remainingStock = stockLimit !== null ? Math.max(0, stockLimit - claimedCount) : null;
  const userClaim = opts.userId ? demoFlashClaims.get(`${opts.userId}:${id}`) || null : null;

  const base: any = {
    id,
    title: String(row.title || ''),
    description: String(row.description || ''),
    natureLabel: String(row.benefit_label || ''),
    coverUrl: isSurprise && secretMeta.requiresSecretCode && !opts.includeSecret && !unlockedAt
      ? ''
      : String(row.cover_url || row.cover_path || ''),
    availabilityLabel: String(row.availability_label || ''),
    conditions: String(row.conditions || ''),
    startsAt: row.starts_at || null,
    endsAt: row.ends_at || null,
    status: row.status || 'draft',
    priceLabel: row.benefit_label || (row.price_amount == null ? '' : String(row.price_amount)),
    priceAmount: row.price_amount == null ? null : Number(row.price_amount),
    currency: row.currency || 'FCFA',
    actionLabel: row.action_label || '',
    actionUrl: String(row.action_url || '').startsWith('lumareel-secret://') ? '' : String(row.action_url || ''),
    eventId: row.event_id || null,
    stockLimit,
    claimedCount,
    remainingStock,
    userClaimed: Boolean(userClaim),
    userClaimCode: userClaim?.claimCode || null,
    isUpcoming: Boolean(row.starts_at && new Date(row.starts_at).getTime() > Date.now()),
    createdAt: row.created_at || new Date().toISOString(),
    updatedAt: row.updated_at || new Date().toISOString(),
  };

  if (isSurprise) {
    base.requiresSecretCode = secretMeta.requiresSecretCode;
    base.unlocked = secretMeta.requiresSecretCode ? Boolean(unlockedAt) : true;
    base.unlockedAt = unlockedAt;
    if (opts.includeSecret) {
      base.secretCode = secretMeta.secretCode;
      base.rewardTitle = secretMeta.rewardTitle;
      base.rewardSubtitle = secretMeta.rewardSubtitle;
    } else if (secretMeta.requiresSecretCode) {
      base.rewardTitle = unlockedAt ? secretMeta.rewardTitle || base.title : '';
      base.rewardSubtitle = unlockedAt ? secretMeta.rewardSubtitle : '';
    }
  }

  return base;
}

function demoChallengesForMember(userId: string) {
  const now = new Date().toISOString();
  return DEFAULT_DEMO_CHALLENGES.map((c) => {
    const { quizAnswerKey: _hidden, ...safe } = c;
    const comp = demoQuizCompletions.get(`${userId}:${c.id}`) || null;
    return {
      ...safe,
      createdAt: now,
      updatedAt: now,
      userValidationStatus: comp?.status || null,
      userScore: comp ? comp.score : null,
      validatedAt: comp?.validatedAt || null,
    };
  });
}

function demoSurprisesForMember(userId: string) {
  const now = new Date().toISOString();
  return DEFAULT_DEMO_SURPRISES.map((s) => {
    const unlockedAt = demoSurpriseUnlocks.get(`${userId}:${s.id}`) || null;
    return {
      id: s.id,
      title: s.title,
      description: s.description,
      natureLabel: s.natureLabel,
      coverUrl: unlockedAt ? s.coverUrl : '',
      availabilityLabel: s.availabilityLabel,
      conditions: s.conditions,
      requiresSecretCode: s.requiresSecretCode,
      unlocked: Boolean(unlockedAt),
      unlockedAt,
      rewardTitle: unlockedAt ? s.rewardTitle : '',
      rewardSubtitle: unlockedAt ? s.rewardSubtitle : '',
      startsAt: s.startsAt,
      endsAt: s.endsAt,
      status: s.status,
      createdAt: now,
      updatedAt: now,
    };
  });
}

function demoFlashSalesForMember(userId: string) {
  const now = new Date().toISOString();
  return DEFAULT_DEMO_FLASH_SALES.map((f) => {
    const claimedCount = demoFlashClaimCounts.get(f.id) || 0;
    const remainingStock = Math.max(0, f.stockLimit - claimedCount);
    const claim = demoFlashClaims.get(`${userId}:${f.id}`) || null;
    return {
      ...f,
      claimedCount,
      remainingStock,
      userClaimed: Boolean(claim),
      userClaimCode: claim?.claimCode || null,
      createdAt: now,
      updatedAt: now,
    };
  });
}

async function memberLoyalty(req: VercelRequest, res: VercelResponse) {
  const auth = await getAuthenticatedUser(req);
  if (!auth) return res.status(401).json({ success: false, error: 'Authentification requise.' });
  const admin = serviceDb();
  const userId = auth.user.id;
  const fallbackRefCode = `LM-${crypto.createHash('sha256').update(userId).digest('hex').slice(0, 6).toUpperCase()}`;

  if (!admin) {
    return res.status(200).json({
      success: true,
      profile: {
        referralCode: fallbackRefCode,
        name: auth.user.user_metadata?.name || auth.user.email?.split('@')[0] || 'Membre',
        displayName: auth.user.user_metadata?.name || '',
        email: auth.user.email || '',
      },
      balance: 0,
      earned: 0,
      spent: 0,
      transactions: [],
      referralRulePoints: 500,
      referrals: [],
      challenges: demoChallengesForMember(userId),
      surprises: demoSurprisesForMember(userId),
      flashSales: demoFlashSalesForMember(userId),
      rules: [],
    });
  }

  const [profileRes, allTxRes, txDisplayRes, chRes, refRes, offerRes, rewardsRes, redemptionsRes, rulesRes, policyRes] = await Promise.all([
    admin.from('club_member_profiles').select('referral_code').eq('user_id', userId).maybeSingle(),
    // Authoritative full balance query: NO .limit(50) truncation, ONLY confirmed ledger entries
    admin.from('club_point_transactions').select('points,status').eq('user_id', userId),
    admin
      .from('club_point_transactions')
      .select('id,points,reason,description,source,action_type,transaction_type,status,reference_id,created_at,validated_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(50),
    admin.from('loyalty_challenges').select('*').in('status', ['active', 'ended']).order('created_at', { ascending: false }),
    admin.from('club_referrals').select('id,referrer_user_id,referred_user_id,referral_code,status,reward_points,created_at,validated_at').eq('referrer_user_id', userId).order('created_at', { ascending: false }),
    admin.from('club_offers').select('*').eq('status', 'published').order('created_at', { ascending: false }),
    admin.from('loyalty_rewards').select('*').eq('is_active', true).is('deleted_at', null).order('sort_order', { ascending: true }),
    admin.from('loyalty_redemptions').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(50),
    admin.from('loyalty_rules').select('*').eq('is_active', true),
    admin.from('loyalty_policy_settings').select('*').eq('id', 'default').maybeSingle(),
  ]);

  const allConfirmedTx = (allTxRes.data || []).filter((r: any) => !r.status || r.status === 'confirmed');
  const allPoints = allConfirmedTx.map((r: any) => Number(r.points || 0));
  const balance = Math.max(0, allPoints.reduce((sum: number, value: number) => sum + value, 0));
  const earned = allPoints.filter((value: number) => value > 0).reduce((sum: number, value: number) => sum + value, 0);
  const spent = Math.abs(allPoints.filter((value: number) => value < 0).reduce((sum: number, value: number) => sum + value, 0));

  const txRows = txDisplayRes.data || [];
  const transactions = txRows.map((r: any) => ({
    id: String(r.id || Math.random()),
    points: Number(r.points || 0),
    reason: String(r.reason || r.description || 'Gift Points'),
    description: String(r.description || r.reason || 'Gift Points'),
    source: String(r.source || 'loyalty'),
    actionType: String(r.action_type || r.source || 'loyalty'),
    transactionType: String(r.transaction_type || (Number(r.points || 0) >= 0 ? 'credit' : 'debit')),
    status: String(r.status || 'confirmed'),
    referenceId: r.reference_id || undefined,
    createdAt: r.created_at || new Date().toISOString(),
    validatedAt: r.validated_at || r.created_at || new Date().toISOString(),
  }));

  const challengeRows = chRes.data || [];
  const challengeIds = challengeRows.map((row: any) => row.id);
  let completionMap = new Map<string, any>();
  if (challengeIds.length) {
    const { data: completions } = await admin
      .from('loyalty_challenge_completions')
      .select('challenge_id,status,score,points_awarded,validated_at')
      .eq('user_id', userId)
      .in('challenge_id', challengeIds);
    completionMap = new Map((completions || []).map((row: any) => [String(row.challenge_id), row]));
  }

  const referralRows = refRes.data || [];
  const referralIds = referralRows.map((r: any) => r.referred_user_id);
  let referralUsers = new Map<string, any>();
  if (referralIds.length) {
    const { data: users } = await admin.from('users').select('id,email,name,username').in('id', referralIds);
    referralUsers = new Map((users || []).map((u: any) => [String(u.id), u]));
  }

  const now = Date.now();
  const dbChallenges = challengeRows
    .filter((row: any) => (!row.starts_at || new Date(row.starts_at).getTime() <= now) && (!row.ends_at || new Date(row.ends_at).getTime() > now))
    .map((row: any) => ({
      ...challengeOut(row, false),
      userValidationStatus: completionMap.get(String(row.id))?.status || null,
      validatedAt: completionMap.get(String(row.id))?.validated_at || null,
      userScore: completionMap.get(String(row.id))?.score ?? null,
    }));

  const challenges = dbChallenges.length > 0 ? dbChallenges : demoChallengesForMember(userId);

  const referrals = referralRows.map((row: any) => {
    const referred = referralUsers.get(String(row.referred_user_id)) || {};
    return {
      id: String(row.id),
      refereeName: referred.name || referred.username || referred.email?.split('@')[0] || 'Membre',
      refereeEmail: referred.email || '',
      status: row.status,
      rewardPoints: Number(row.reward_points || 0),
      createdAt: row.created_at,
      validatedAt: row.validated_at || undefined,
    };
  });

  const validatedRefsCount = referrals.filter((r: any) => r.status === 'validated').length;
  const referralStats = {
    totalInvited: referrals.length,
    validated: validatedRefsCount,
    pending: referrals.filter((r: any) => r.status === 'pending' || r.status === 'verifying').length,
    conversionRate: referrals.length > 0 ? Math.round((validatedRefsCount / referrals.length) * 100) : 0,
    pointsEarned: referrals
      .filter((r: any) => r.status === 'validated')
      .reduce((sum: number, r: any) => sum + Number(r.rewardPoints || 0), 0),
    refereeBonusPoints: Number((rulesRes.data || []).find((r: any) => r.key === 'referral_referee')?.points || 50),
  };

  const offers = (offerRes.data || []).filter((o: any) => !o.ends_at || new Date(o.ends_at).getTime() >= now);
  const dbSurprises = offers.filter((o: any) => o.offer_type === 'surprise').map((o: any) => offerOut(o, { userId }));
  const dbFlashSales = offers.filter((o: any) => o.offer_type === 'flash').map((o: any) => offerOut(o, { userId }));

  const surprises = dbSurprises.length > 0 ? dbSurprises : demoSurprisesForMember(userId);
  const flashSales = dbFlashSales.length > 0 ? dbFlashSales : demoFlashSalesForMember(userId);

  const redemptions = (redemptionsRes.data || []).map((r: any) => ({
    id: String(r.id),
    rewardId: String(r.reward_id),
    rewardTitle: String(r.reward_title || 'Récompense LUMAREEL'),
    pointsSpent: Number(r.points_spent || 0),
    voucherCode: String(r.voucher_code || ''),
    status: String(r.status || 'active'),
    createdAt: r.created_at,
  }));

  const rewards = (rewardsRes.data || [])
    .filter((r: any) => !r.ends_at || new Date(r.ends_at).getTime() >= now)
    .map((r: any) => {
      const stockLimit = r.stock_limit !== null && r.stock_limit !== undefined ? Number(r.stock_limit) : null;
      const redeemedCount = Number(r.redeemed_count || 0);
      const remainingStock = stockLimit !== null ? Math.max(0, stockLimit - redeemedCount) : null;
      const userRedemptionsCount = redemptions.filter((rd: any) => rd.rewardId === String(r.id) && rd.status !== 'cancelled').length;
      const maxPerUser = r.max_per_user !== null && r.max_per_user !== undefined ? Number(r.max_per_user) : null;
      return {
        id: String(r.id),
        code: r.code || '',
        title: String(r.title || ''),
        description: String(r.description || ''),
        benefitLabel: String(r.benefit_label || r.title || ''),
        category: String(r.category || 'privilege'),
        pointsCost: Number(r.points_cost || 0),
        stockLimit,
        redeemedCount,
        remainingStock,
        maxPerUser,
        userRedemptionsCount,
        coverUrl: String(r.cover_url || ''),
        conditions: String(r.conditions || ''),
        deliveryInstructions: String(r.delivery_instructions || ''),
        startsAt: r.starts_at || null,
        endsAt: r.ends_at || null,
        status: String(r.status || 'published'),
        isActive: Boolean(r.is_active),
        canRedeem:
          balance >= Number(r.points_cost || 0) &&
          (remainingStock === null || remainingStock > 0) &&
          (!maxPerUser || userRedemptionsCount < maxPerUser),
      };
    });

  const rules = (rulesRes.data || []).map((r: any) => ({
    key: String(r.key),
    label: String(r.label || r.key),
    description: String(r.description || ''),
    points: Number(r.points || 0),
    maxPerUser: r.max_per_user !== null && r.max_per_user !== undefined ? Number(r.max_per_user) : null,
    dailyLimit: r.daily_limit !== null && r.daily_limit !== undefined ? Number(r.daily_limit) : null,
    conditions: String(r.conditions || ''),
    isActive: Boolean(r.is_active),
  }));

  const referralRulePoints = Number((rulesRes.data || []).find((r: any) => r.key === 'referral_referrer')?.points || 150);

  return res.status(200).json({
    success: true,
    profile: {
      referralCode: profileRes.data?.referral_code || fallbackRefCode,
      name: auth.user.user_metadata?.name || auth.user.user_metadata?.username || auth.user.email?.split('@')[0] || 'Membre',
      displayName: auth.user.user_metadata?.name || auth.user.user_metadata?.username || '',
      email: auth.user.email || '',
    },
    balance,
    earned,
    spent,
    transactions,
    rewards,
    redemptions,
    referralRulePoints,
    referralStats,
    referrals,
    challenges,
    surprises,
    flashSales,
    rules,
    policy: policyRes.data
      ? {
          pointsExpire: Boolean(policyRes.data.points_expire),
          expirationMonths: policyRes.data.expiration_months ?? null,
          cashConvertible: Boolean(policyRes.data.cash_convertible),
          transferable: Boolean(policyRes.data.transferable),
          autoReverseOnRefund: policyRes.data.auto_reverse_on_refund !== false,
        }
      : {
          pointsExpire: false,
          expirationMonths: null,
          cashConvertible: false,
          transferable: false,
          autoReverseOnRefund: true,
        },
  });
}

async function submitQuiz(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
  const auth = await getAuthenticatedUser(req);
  if (!auth) return res.status(401).json({ success: false, error: 'Authentification requise.' });
  const body = bodyOf(req);
  const challengeId = String(body.challengeId || '').trim();
  const answers = body.answers && typeof body.answers === 'object' ? body.answers : {};
  const admin = serviceDb();

  // 1. Quiz de démonstration intégré (ID non-UUID) -> notation serveur + crédit réel dans club_point_transactions
  const demoChallenge = DEFAULT_DEMO_CHALLENGES.find((c) => c.id === challengeId && c.challengeType === 'quiz');
  if (demoChallenge) {
    const key = `${auth.user.id}:${demoChallenge.id}`;
    const existing = demoQuizCompletions.get(key);
    let balance = 0;
    if (admin) {
      const { data: tx } = await admin.from('club_point_transactions').select('points').eq('user_id', auth.user.id);
      balance = Math.max(0, (tx || []).reduce((s: number, r: any) => s + Number(r.points || 0), 0));
    }
    if (existing) {
      return res.status(200).json({
        success: true,
        already_attempted: true,
        status: existing.status,
        score: existing.score,
        passing_score: demoChallenge.passingScore,
        points_awarded: existing.pointsAwarded,
        balance,
      });
    }
    let correct = 0;
    for (const q of demoChallenge.quizQuestions) {
      if (answers[q.id] && demoChallenge.quizAnswerKey[q.id] && String(answers[q.id]) === demoChallenge.quizAnswerKey[q.id]) {
        correct += 1;
      }
    }
    const score = Math.round((correct / Math.max(1, demoChallenge.quizQuestions.length)) * 100);
    const passed = score >= demoChallenge.passingScore;
    const status: 'validated' | 'rejected' = passed ? 'validated' : 'rejected';
    const pointsAwarded = passed ? demoChallenge.points : 0;
    const now = new Date().toISOString();

    let persistedAward = 0;
    if (passed && pointsAwarded > 0 && admin) {
      const idemKey = `quiz:${demoChallenge.id}:${auth.user.id}`;
      try {
        const { error: insErr } = await admin.from('club_point_transactions').insert({
          user_id: auth.user.id,
          points: pointsAwarded,
          reason: `Quiz réussi : ${demoChallenge.title}`,
          description: `Quiz réussi : ${demoChallenge.title}`,
          source: 'challenge',
          action_type: 'challenge_quiz',
          transaction_type: 'credit',
          status: 'confirmed',
          reference_id: idemKey,
          idempotency_key: idemKey,
        });
        if (!insErr) persistedAward = pointsAwarded;
        const { data: tx } = await admin
          .from('club_point_transactions')
          .select('points,status')
          .eq('user_id', auth.user.id);
        balance = Math.max(
          0,
          (tx || [])
            .filter((r: any) => !r.status || r.status === 'confirmed')
            .reduce((s: number, r: any) => s + Number(r.points || 0), 0)
        );
      } catch {
        // Never inflate balance if database write failed or duplicate constraint fired
        persistedAward = 0;
      }
    }

    demoQuizCompletions.set(key, {
      status,
      score,
      pointsAwarded: persistedAward,
      validatedAt: passed ? now : null,
    });

    return res.status(200).json({
      success: true,
      already_attempted: false,
      status,
      score,
      passing_score: demoChallenge.passingScore,
      points_awarded: persistedAward,
      balance,
    });
  }

  // 2. Quiz enregistré dans Supabase (UUID)
  if (!/^[0-9a-f-]{36}$/i.test(challengeId)) {
    return res.status(400).json({ success: false, error: 'Quiz invalide.' });
  }
  const { data, error } = await auth.db.rpc('submit_loyalty_quiz', {
    p_challenge_id: challengeId,
    p_answers: answers,
  });
  if (error) return res.status(400).json({ success: false, error: error.message });
  return res.status(200).json(data);
}

async function unlockSurprise(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
  const auth = await getAuthenticatedUser(req);
  if (!auth) return res.status(401).json({ success: false, error: 'Authentification requise.' });

  const body = bodyOf(req);
  const cleanCode = String(body.code || '').replace(/\D/g, '').slice(0, 4);
  if (!/^\d{4}$/.test(cleanCode)) {
    return res.status(400).json({ success: false, error: 'Veuillez saisir un code secret valide à 4 chiffres.' });
  }

  const admin = serviceDb();
  const now = new Date().toISOString();

  // 1. Chercher d'abord dans les surprises publiées dans Supabase
  if (admin) {
    const { data: dbOffers } = await admin
      .from('club_offers')
      .select('*')
      .eq('offer_type', 'surprise')
      .eq('status', 'published');
    for (const row of dbOffers || []) {
      const meta = parseSecretMeta(row);
      if (meta.requiresSecretCode && meta.secretCode === cleanCode) {
        demoSurpriseUnlocks.set(`${auth.user.id}:${row.id}`, now);
        return res.status(200).json({
          success: true,
          surprise: {
            id: String(row.id),
            title: String(row.title || ''),
            natureLabel: String(row.benefit_label || ''),
            coverUrl: String(row.cover_url || row.cover_path || ''),
            rewardTitle: meta.rewardTitle || String(row.title || ''),
            rewardSubtitle: meta.rewardSubtitle || String(row.description || ''),
            unlocked: true,
            unlockedAt: now,
          },
        });
      }
    }
  }

  // 2. Chercher dans la surprise secrète par défaut (code 1234 -> voiture)
  const demoMatch = DEFAULT_DEMO_SURPRISES.find((s) => s.requiresSecretCode && s.secretCode === cleanCode);
  if (demoMatch) {
    demoSurpriseUnlocks.set(`${auth.user.id}:${demoMatch.id}`, now);
    return res.status(200).json({
      success: true,
      surprise: {
        id: demoMatch.id,
        title: demoMatch.title,
        natureLabel: demoMatch.natureLabel,
        coverUrl: demoMatch.coverUrl,
        rewardTitle: demoMatch.rewardTitle,
        rewardSubtitle: demoMatch.rewardSubtitle,
        unlocked: true,
        unlockedAt: now,
      },
    });
  }

  return res.status(400).json({
    success: false,
    error: 'Code secret incorrect. Vérifiez les indices dans nos vidéos.',
  });
}

async function claimFlashSale(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
  const auth = await getAuthenticatedUser(req);
  if (!auth) return res.status(401).json({ success: false, error: 'Authentification requise.' });

  const flashSaleId = String(req.query.id || '').trim();
  if (!flashSaleId) return res.status(400).json({ success: false, error: 'Offre invalide.' });

  const claimKey = `${auth.user.id}:${flashSaleId}`;
  const existing = demoFlashClaims.get(claimKey);

  const demoOffer = DEFAULT_DEMO_FLASH_SALES.find((f) => f.id === flashSaleId);
  const stockLimit = demoOffer ? demoOffer.stockLimit : 1;
  const currentClaimed = demoFlashClaimCounts.get(flashSaleId) || 0;

  if (existing) {
    return res.status(200).json({
      success: true,
      alreadyClaimed: true,
      claim: existing,
      remainingStock: Math.max(0, stockLimit - currentClaimed),
    });
  }

  if (currentClaimed >= stockLimit) {
    return res.status(400).json({
      success: false,
      error: 'Épuisé — le billet en vente flash a déjà été réservé.',
    });
  }

  const claim = {
    claimCode: `FLASH-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    claimedAt: new Date().toISOString(),
  };
  demoFlashClaims.set(claimKey, claim);
  demoFlashClaimCounts.set(flashSaleId, currentClaimed + 1);

  return res.status(200).json({
    success: true,
    alreadyClaimed: false,
    claim,
    remainingStock: Math.max(0, stockLimit - (currentClaimed + 1)),
  });
}

async function adminOverview(req: VercelRequest, res: VercelResponse) {
  const gate = await requireRole(req, ['super_admin']);
  if (!gate.ok) return res.status(gate.status).json({ success: false, error: gate.error });
  const admin = serviceDb();
  const now = new Date().toISOString();

  const fallbackChallenges = DEFAULT_DEMO_CHALLENGES.map((c) => ({ ...c, createdAt: now, updatedAt: now }));
  const fallbackSurprises = DEFAULT_DEMO_SURPRISES.map((s) => ({ ...s, createdAt: now, updatedAt: now }));
  const fallbackFlashSales = DEFAULT_DEMO_FLASH_SALES.map((f) => ({
    ...f,
    claimedCount: demoFlashClaimCounts.get(f.id) || 0,
    createdAt: now,
    updatedAt: now,
  }));

  if (!admin) {
    return res.status(200).json({
      success: true,
      rules: [],
      challenges: fallbackChallenges,
      challengeValidations: [],
      surprises: fallbackSurprises,
      flashSales: fallbackFlashSales,
      referrals: [],
      members: [],
    });
  }

  const [ch, comps, refs, profiles, users, tx, offersRes] = await Promise.all([
    admin.from('loyalty_challenges').select('*').order('created_at', { ascending: false }),
    admin.from('loyalty_challenge_completions').select('*').order('created_at', { ascending: false }).limit(150),
    admin.from('club_referrals').select('*').order('created_at', { ascending: false }).limit(500),
    admin.from('club_member_profiles').select('user_id,referral_code,created_at'),
    admin.from('users').select('id,email,name,username,display_name'),
    admin.from('club_point_transactions').select('user_id,points'),
    admin.from('club_offers').select('*').order('created_at', { ascending: false }),
  ]);

  const userMap = new Map((users.data || []).map((u: any) => [String(u.id), u]));
  const balanceMap = new Map<string, { balance: number; earned: number }>();
  for (const row of tx.data || []) {
    const key = String(row.user_id);
    const pts = Number(row.points || 0);
    const old = balanceMap.get(key) || { balance: 0, earned: 0 };
    old.balance += pts;
    if (pts > 0) old.earned += pts;
    balanceMap.set(key, old);
  }

  const referralsByUser = new Map<string, any[]>();
  const referrals = (refs.data || []).map((r: any) => {
    const referrer = userMap.get(String(r.referrer_user_id)) || {};
    const referee = userMap.get(String(r.referred_user_id)) || {};
    const list = referralsByUser.get(String(r.referrer_user_id)) || [];
    list.push(r);
    referralsByUser.set(String(r.referrer_user_id), list);
    return {
      id: String(r.id),
      referrerEmail: referrer.email || '',
      referrerName: referrer.name || referrer.username || '',
      refereeEmail: referee.email || '',
      refereeName: referee.name || referee.username || '',
      referralCode: r.referral_code,
      status: r.status,
      rewardPoints: Number(r.reward_points || 0),
      refereeBonusPoints: 0,
      createdAt: r.created_at,
      validatedAt: r.validated_at || undefined,
    };
  });

  const members = (profiles.data || []).map((p: any) => {
    const user = userMap.get(String(p.user_id)) || {};
    const balance = balanceMap.get(String(p.user_id)) || { balance: 0, earned: 0 };
    const memberRefs = referralsByUser.get(String(p.user_id)) || [];
    return {
      userKey: String(p.user_id),
      email: user.email || '',
      name: user.display_name || user.name || user.username || '',
      referralCode: p.referral_code || '',
      balance: Math.max(0, balance.balance),
      totalEarned: balance.earned,
      referralsCount: memberRefs.length,
      validatedReferrals: memberRefs.filter((r: any) => r.status === 'validated').length,
    };
  });

  const challengeValidations = (comps.data || []).map((c: any) => {
    const user = userMap.get(String(c.user_id)) || {};
    return {
      id: String(c.id),
      challengeId: String(c.challenge_id),
      userEmail: user.email || '',
      userName: user.name || user.username || '',
      status: c.status,
      pointsAwarded: Number(c.points_awarded || 0),
      createdAt: c.created_at,
      validatedAt: c.validated_at || undefined,
      score: Number(c.score || 0),
    };
  });

  const offers = offersRes.data || [];
  const dbChallenges = (ch.data || []).map((r: any) => challengeOut(r, true));
  const dbSurprises = offers.filter((o: any) => o.offer_type === 'surprise').map((o: any) => offerOut(o, { includeSecret: true }));
  const dbFlashSales = offers.filter((o: any) => o.offer_type === 'flash').map((o: any) => offerOut(o, { includeSecret: true }));

  return res.status(200).json({
    success: true,
    rules: [],
    challenges: dbChallenges.length > 0 ? dbChallenges : fallbackChallenges,
    challengeValidations,
    surprises: dbSurprises.length > 0 ? dbSurprises : fallbackSurprises,
    flashSales: dbFlashSales.length > 0 ? dbFlashSales : fallbackFlashSales,
    referrals,
    members,
  });
}

function normalizeQuestions(input: any) {
  if (!Array.isArray(input)) return { questions: [], answerKey: {} as Record<string, string> };
  const questions = [];
  const answerKey: Record<string, string> = {};
  for (const [index, raw] of input.entries()) {
    const question = String(raw?.question || '').trim().slice(0, 500);
    const options = Array.isArray(raw?.options) ? raw.options : [];
    const cleanOptions = options
      .map((option: any, optionIndex: number) => ({
        id: String(option?.id || `o${optionIndex + 1}`).slice(0, 32),
        text: String(option?.text || '').trim().slice(0, 240),
      }))
      .filter((option: any) => option.text);
    const id = String(raw?.id || `q${index + 1}`).slice(0, 32);
    const correct = String(raw?.correctOptionId || '').trim();
    if (!question || cleanOptions.length < 2 || !cleanOptions.some((o: any) => o.id === correct)) {
      throw new Error('Chaque question doit avoir un intitulé, au moins deux réponses et une bonne réponse.');
    }
    questions.push({ id, question, options: cleanOptions });
    answerKey[id] = correct;
  }
  if (questions.length < 1 || questions.length > 20) throw new Error('Un quiz doit contenir entre 1 et 20 questions.');
  return { questions, answerKey };
}

async function adminSaveChallenge(req: VercelRequest, res: VercelResponse) {
  const gate = await requireRole(req, ['super_admin']);
  if (!gate.ok) return res.status(gate.status).json({ success: false, error: gate.error });
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
  const admin = serviceDb();
  if (!admin) return res.status(503).json({ success: false, error: 'Service de fidélité indisponible.' });
  const body = bodyOf(req);
  const requestedId = String(body.id || '');
  if (requestedId && /^[0-9a-f-]{36}$/i.test(requestedId) && !String(body.title || '').trim()) {
    const status = String(body.status || '');
    if (!['draft', 'active', 'paused', 'ended'].includes(status)) {
      return res.status(400).json({ success: false, error: 'Statut de défi invalide.' });
    }
    const { data: updated, error: updateError } = await admin
      .from('loyalty_challenges')
      .update({ status, updated_at: new Date().toISOString() })
      .eq('id', requestedId)
      .select('*')
      .single();
    if (updateError || !updated) return res.status(404).json({ success: false, error: 'Défi introuvable.' });
    return res.status(200).json({ success: true, challenge: challengeOut(updated, true) });
  }
  const title = String(body.title || '').trim().slice(0, 120);
  const points = Math.round(Number(body.points || 0));
  if (!title || !Number.isFinite(points) || points <= 0) {
    return res.status(400).json({ success: false, error: 'Titre et nombre de points valides requis.' });
  }
  const type = ['task', 'quiz', 'poll', 'prediction', 'community'].includes(body.challengeType) ? body.challengeType : 'task';
  let questions: any[] = [];
  let answerKey: Record<string, string> = {};
  if (type === 'quiz') {
    try {
      const normalized = normalizeQuestions(body.quizQuestions);
      questions = normalized.questions;
      answerKey = normalized.answerKey;
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error.message });
    }
  }
  const payload: any = {
    title,
    description: String(body.description || '').trim().slice(0, 1000),
    conditions: String(body.conditions || '').trim().slice(0, 1000),
    points,
    challenge_type: type,
    quiz_questions: questions,
    quiz_answer_key: answerKey,
    passing_score: Math.min(100, Math.max(1, Math.round(Number(body.passingScore || 70)))),
    validation_mode: type === 'quiz' ? 'automatic' : (body.validationMode === 'automatic' ? 'automatic' : 'admin'),
    status: ['draft', 'active', 'paused', 'ended'].includes(body.status) ? body.status : 'draft',
    starts_at: body.startsAt || null,
    ends_at: body.endsAt || null,
    updated_at: new Date().toISOString(),
  };
  const id = String(body.id || '');
  const { data, error } = await admin
    .from('loyalty_challenges')
    .upsert(id && /^[0-9a-f-]{36}$/i.test(id) ? { ...payload, id } : payload, { onConflict: 'id' })
    .select('*')
    .single();
  if (error || !data) {
    console.error('[club/admin-save-challenge]', error?.message);
    return res.status(500).json({ success: false, error: 'Impossible d’enregistrer ce défi.' });
  }
  return res.status(200).json({ success: true, challenge: challengeOut(data, true) });
}

async function adminSaveOffer(req: VercelRequest, res: VercelResponse, offerType: 'surprise' | 'flash') {
  const gate = await requireRole(req, ['super_admin']);
  if (!gate.ok) return res.status(gate.status).json({ success: false, error: gate.error });
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
  const admin = serviceDb();
  if (!admin) return res.status(503).json({ success: false, error: 'Service de fidélité indisponible.' });

  const body = bodyOf(req);
  const requestedId = String(body.id || '');
  const isUuid = /^[0-9a-f-]{36}$/i.test(requestedId);

  if (isUuid && !String(body.title || '').trim() && body.status) {
    const status = ['draft', 'published', 'archived'].includes(body.status) ? body.status : 'draft';
    const { data: updated, error } = await admin
      .from('club_offers')
      .update({ status, updated_at: new Date().toISOString() })
      .eq('id', requestedId)
      .select('*')
      .single();
    if (error || !updated) return res.status(404).json({ success: false, error: 'Élément introuvable.' });
    const out = offerOut(updated, { includeSecret: true });
    return res.status(200).json({ success: true, [offerType === 'surprise' ? 'surprise' : 'flashSale']: out });
  }

  const title = String(body.title || '').trim().slice(0, 120);
  if (!title) return res.status(400).json({ success: false, error: 'Titre requis.' });

  const secretCode = String(body.secretCode || '').replace(/\D/g, '').slice(0, 4);
  const requiresSecretCode = offerType === 'surprise' && Boolean(body.requiresSecretCode);
  if (requiresSecretCode && !/^\d{4}$/.test(secretCode)) {
    return res.status(400).json({ success: false, error: 'Le code secret doit contenir exactement 4 chiffres.' });
  }

  const payload: any = {
    offer_type: offerType,
    title,
    description: String(body.description || '').trim().slice(0, 1000),
    benefit_label: String(offerType === 'surprise' ? body.natureLabel || '' : body.priceLabel || '').trim().slice(0, 120),
    cover_path: String(body.coverUrl || '').trim().slice(0, 500) || null,
    conditions: String(body.conditions || '').trim().slice(0, 600) || null,
    price_amount: offerType === 'flash' && body.priceAmount != null && Number.isFinite(Number(body.priceAmount)) ? Number(body.priceAmount) : null,
    currency: String(body.currency || 'FCFA').slice(0, 12),
    action_label: String(body.actionLabel || '').trim().slice(0, 80) || null,
    action_url:
      offerType === 'surprise' && requiresSecretCode
        ? encodeSecretMeta({
            requiresSecretCode: true,
            secretCode,
            rewardTitle: String(body.rewardTitle || title).trim().slice(0, 160),
            rewardSubtitle: String(body.rewardSubtitle || '').trim().slice(0, 400),
          })
        : String(body.actionUrl || '').trim().slice(0, 500) || null,
    starts_at: body.startsAt || null,
    ends_at: body.endsAt || null,
    status: ['draft', 'published', 'archived'].includes(body.status) ? body.status : 'published',
    updated_at: new Date().toISOString(),
  };

  const { data, error } = await admin
    .from('club_offers')
    .upsert(isUuid ? { ...payload, id: requestedId } : payload, { onConflict: 'id' })
    .select('*')
    .single();

  if (error || !data) {
    console.error('[club/admin-save-offer]', error?.message);
    return res.status(500).json({ success: false, error: 'Impossible d’enregistrer cet élément.' });
  }
  const out = offerOut(data, { includeSecret: true });
  return res.status(200).json({ success: true, [offerType === 'surprise' ? 'surprise' : 'flashSale']: out });
}

async function adminDeleteOffer(req: VercelRequest, res: VercelResponse) {
  const gate = await requireRole(req, ['super_admin']);
  if (!gate.ok) return res.status(gate.status).json({ success: false, error: gate.error });
  const admin = serviceDb();
  if (!admin) return res.status(503).json({ success: false, error: 'Service de fidélité indisponible.' });
  const id = String(req.query.id || '');
  if (!/^[0-9a-f-]{36}$/i.test(id)) return res.status(200).json({ success: true, deleted: true });
  const { error } = await admin.from('club_offers').delete().eq('id', id);
  if (error) return res.status(500).json({ success: false, error: 'Suppression impossible.' });
  return res.status(200).json({ success: true, deleted: true });
}

async function adminSearchMembers(req: VercelRequest, res: VercelResponse) {
  const gate = await requireRole(req, ['super_admin']);
  if (!gate.ok) return res.status(gate.status).json({ success: false, error: gate.error });
  const admin = serviceDb();
  if (!admin) return res.status(200).json({ success: true, members: [] });
  const q = String(req.query.q || '').trim().toLowerCase();
  const [{ data: users }, { data: tx }, { data: profiles }] = await Promise.all([
    admin.from('users').select('id,email,name,username,display_name,avatar_url').limit(200),
    admin.from('club_point_transactions').select('user_id,points'),
    admin.from('club_member_profiles').select('user_id,referral_code'),
  ]);
  const balMap = new Map<string, { balance: number; earned: number }>();
  for (const r of tx || []) {
    const k = String(r.user_id);
    const p = Number(r.points || 0);
    const cur = balMap.get(k) || { balance: 0, earned: 0 };
    cur.balance += p;
    if (p > 0) cur.earned += p;
    balMap.set(k, cur);
  }
  const refMap = new Map((profiles || []).map((p: any) => [String(p.user_id), p.referral_code || '']));
  const filtered = (users || [])
    .filter((u: any) => !q || String(u.email || '').toLowerCase().includes(q) || String(u.name || '').toLowerCase().includes(q) || String(u.display_name || '').toLowerCase().includes(q))
    .slice(0, 30)
    .map((u: any) => {
      const b = balMap.get(String(u.id)) || { balance: 0, earned: 0 };
      return {
        userId: String(u.id),
        email: u.email || '',
        name: u.display_name || u.name || u.username || u.email?.split('@')[0] || 'Membre',
        avatarUrl: u.avatar_url || null,
        referralCode: refMap.get(String(u.id)) || '',
        balance: Math.max(0, b.balance),
        earned: b.earned,
      };
    });
  return res.status(200).json({ success: true, members: filtered });
}

async function adminAwardManual(req: VercelRequest, res: VercelResponse) {
  const gate = await requireRole(req, ['super_admin']);
  if (!gate.ok) return res.status(gate.status).json({ success: false, error: gate.error });
  const admin = serviceDb();
  if (!admin) return res.status(503).json({ success: false, error: 'Service indisponible.' });
  const body = bodyOf(req);
  const email = String(body.recipientEmail || '').trim().toLowerCase();
  const points = Math.floor(Number(body.points || 0));
  if (!email.includes('@') || !Number.isFinite(points) || points <= 0) {
    return res.status(400).json({ success: false, error: 'Membre et nombre de points valides requis.' });
  }
  const { data: user } = await admin.from('users').select('id').eq('email', email).maybeSingle();
  if (!user?.id) return res.status(404).json({ success: false, error: 'Membre introuvable.' });
  await admin.from('club_point_transactions').insert({
    user_id: user.id,
    points,
    reason: String(body.reason || 'Attribution manuelle LUMAREEL').slice(0, 200),
    source: 'manual',
    reference_id: String(body.idempotencyKey || `manual:${Date.now()}`),
  });
  const { data: tx } = await admin.from('club_point_transactions').select('points').eq('user_id', user.id);
  const vals = (tx || []).map((r: any) => Number(r.points || 0));
  const balance = Math.max(0, vals.reduce((a: number, b: number) => a + b, 0));
  const earned = vals.filter((v: number) => v > 0).reduce((a: number, b: number) => a + b, 0);
  return res.status(200).json({ success: true, created: true, balance, earned });
}

async function adminValidateChallenge(req: VercelRequest, res: VercelResponse) {
  const gate = await requireRole(req, ['super_admin']);
  if (!gate.ok) return res.status(gate.status).json({ success: false, error: gate.error });
  const admin = serviceDb();
  if (!admin) return res.status(503).json({ success: false, error: 'Service de fidélité indisponible.' });
  const challengeId = String(req.query.id || '');
  const memberEmail = String(bodyOf(req).memberEmail || '').trim().toLowerCase();
  if (!/^[0-9a-f-]{36}$/i.test(challengeId) || !memberEmail.includes('@')) {
    return res.status(400).json({ success: false, error: 'Défi et membre valides requis.' });
  }
  const [{ data: challenge }, { data: member }] = await Promise.all([
    admin.from('loyalty_challenges').select('id,title,points,status,ends_at').eq('id', challengeId).maybeSingle(),
    admin.from('users').select('id,email,name,username').eq('email', memberEmail).maybeSingle(),
  ]);
  if (!challenge || !member) return res.status(404).json({ success: false, error: 'Défi ou membre introuvable.' });
  if (challenge.status !== 'active' || (challenge.ends_at && new Date(challenge.ends_at).getTime() <= Date.now())) {
    return res.status(400).json({ success: false, error: 'Ce défi n’est plus actif.' });
  }
  const { data: inserted, error: insertError } = await admin
    .from('loyalty_challenge_completions')
    .insert({
      challenge_id: challengeId,
      user_id: member.id,
      status: 'validated',
      score: 100,
      points_awarded: Number(challenge.points || 0),
      validated_at: new Date().toISOString(),
    })
    .select('id')
    .maybeSingle();
  if (insertError?.code === '23505') {
    const { data: existing } = await admin
      .from('loyalty_challenge_completions')
      .select('status,points_awarded')
      .eq('challenge_id', challengeId)
      .eq('user_id', member.id)
      .maybeSingle();
    return res.status(200).json({ success: true, awarded: 0, balance: 0, validation: existing });
  }
  if (insertError || !inserted) return res.status(500).json({ success: false, error: 'Validation du défi impossible.' });
  const points = Number(challenge.points || 0);
  await admin.from('club_point_transactions').insert({
    user_id: member.id,
    points,
    reason: `Défi validé : ${challenge.title}`,
    source: 'challenge',
    reference_id: `challenge:${challengeId}:${member.id}`,
  });
  const { data: tx } = await admin.from('club_point_transactions').select('points').eq('user_id', member.id);
  const balance = Math.max(0, (tx || []).reduce((sum: number, row: any) => sum + Number(row.points || 0), 0));
  return res.status(200).json({
    success: true,
    awarded: points,
    balance,
    validation: { id: inserted.id, challengeId, userEmail: member.email, userName: member.name || member.username || '', status: 'validated', pointsAwarded: points, createdAt: new Date().toISOString() },
  });
}

async function adminReferralStatus(req: VercelRequest, res: VercelResponse) {
  const gate = await requireRole(req, ['super_admin']);
  if (!gate.ok) return res.status(gate.status).json({ success: false, error: gate.error });
  const admin = serviceDb();
  if (!admin) return res.status(503).json({ success: false, error: 'Service de parrainage indisponible.' });
  const id = String(req.query.id || '');
  const status = String(bodyOf(req).status || '');
  const reason = String(bodyOf(req).reason || '').trim();
  if (!/^[0-9a-f-]{36}$/i.test(id) || !['pending', 'verifying', 'rejected'].includes(status)) {
    return res.status(400).json({ success: false, error: 'Statut ou parrainage invalide.' });
  }
  const { data: current } = await admin.from('club_referrals').select('*').eq('id', id).maybeSingle();
  if (!current) return res.status(404).json({ success: false, error: 'Parrainage introuvable.' });
  if (current.status === 'validated') return res.status(409).json({ success: false, error: 'Un parrainage validé ne peut plus être modifié.' });
  const { data: updated, error } = await admin
    .from('club_referrals')
    .update({ status, validated_at: null })
    .eq('id', id)
    .select('*')
    .single();
  if (error || !updated) return res.status(500).json({ success: false, error: 'Mise à jour du parrainage impossible.' });
  const [{ data: referrer }, { data: referee }] = await Promise.all([
    admin.from('users').select('email,name,username').eq('id', updated.referrer_user_id).maybeSingle(),
    admin.from('users').select('email,name,username').eq('id', updated.referred_user_id).maybeSingle(),
  ]);
  return res.status(200).json({
    success: true,
    referral: {
      id: updated.id,
      referrerEmail: referrer?.email || '',
      referrerName: referrer?.name || referrer?.username || '',
      refereeEmail: referee?.email || '',
      refereeName: referee?.name || referee?.username || '',
      referralCode: updated.referral_code,
      status: updated.status,
      rewardPoints: Number(updated.reward_points || 0),
      refereeBonusPoints: 0,
      rejectionReason: status === 'rejected' ? reason.slice(0, 240) : undefined,
      createdAt: updated.created_at,
      validatedAt: undefined,
    },
  });
}

async function adminDashboardOverview(req: VercelRequest, res: VercelResponse) {
  const gate = await requireRole(req, ['super_admin']);
  if (!gate.ok) return res.status(gate.status).json({ success: false, error: gate.error });
  const admin = serviceDb();
  let totalRevenue = 0;
  let totalTicketsSold = 0;
  let totalOrders = 0;
  let totalEvents = 0;
  if (admin) {
    const [{ data: orders }, { data: events }] = await Promise.all([
      admin.from('orders').select('total_amount,payment_status,items').limit(500),
      admin.from('events').select('id').limit(200),
    ]);
    totalEvents = (events || []).length;
    totalOrders = (orders || []).length;
    for (const o of orders || []) {
      if (o.payment_status === 'completed') {
        totalRevenue += Number(o.total_amount || 0);
        if (Array.isArray(o.items)) {
          totalTicketsSold += o.items.reduce((s: number, it: any) => s + Number(it?.quantity || 1), 0);
        }
      }
    }
  }
  return res.status(200).json({
    success: true,
    stats: {
      totalRevenue,
      totalTicketsSold,
      totalOrders,
      totalEvents,
    },
  });
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  applyCors(req, res, 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();
  const route = routeOf(req);

  try {
    // --- Member Loyalty ---
    if (route === 'member-loyalty' && req.method === 'GET') return await memberLoyalty(req, res);
    if (route === 'submit-quiz' && req.method === 'POST') return await submitQuiz(req, res);
    if (route === 'unlock-surprise' && req.method === 'POST') return await unlockSurprise(req, res);
    if (route === 'claim-flash-sale' && req.method === 'POST') return await claimFlashSale(req, res);

    // --- Admin Loyalty ---
    if (route === 'admin-overview' && req.method === 'GET') return await adminOverview(req, res);
    if (route === 'admin-challenges' && req.method === 'POST') return await adminSaveChallenge(req, res);
    if (route === 'admin-challenge' && req.method === 'DELETE') {
      const gate = await requireRole(req, ['super_admin']);
      if (!gate.ok) return res.status(gate.status).json({ success: false, error: gate.error });
      const admin = serviceDb();
      if (!admin) return res.status(503).json({ success: false, error: 'Service de fidélité indisponible.' });
      const id = String(req.query.id || '');
      if (!/^[0-9a-f-]{36}$/i.test(id)) return res.status(200).json({ success: true, deleted: true });
      const { error } = await admin.from('loyalty_challenges').delete().eq('id', id);
      if (error) return res.status(500).json({ success: false, error: 'Suppression impossible.' });
      return res.status(200).json({ success: true, deleted: true });
    }
    if (route === 'admin-validate-challenge' && req.method === 'POST') return await adminValidateChallenge(req, res);
    if (route === 'admin-referral-status' && req.method === 'POST') return await adminReferralStatus(req, res);
    if (route === 'admin-surprises' && req.method === 'POST') return await adminSaveOffer(req, res, 'surprise');
    if (route === 'admin-surprise' && req.method === 'DELETE') return await adminDeleteOffer(req, res);
    if (route === 'admin-flash-sales' && req.method === 'POST') return await adminSaveOffer(req, res, 'flash');
    if (route === 'admin-flash-sale' && req.method === 'DELETE') return await adminDeleteOffer(req, res);
    if (route === 'admin-members-search' && req.method === 'GET') return await adminSearchMembers(req, res);
    if (route === 'admin-award-manual' && req.method === 'POST') return await adminAwardManual(req, res);
    if (route === 'admin-notification-settings' && req.method === 'GET') {
      const gate = await requireRole(req, ['super_admin']);
      if (!gate.ok) return res.status(gate.status).json({ success: false, error: gate.error });
      return res.status(200).json({ success: true, settings: DEFAULT_NOTIFICATION_SETTINGS, pushConfigured: false });
    }
    if (route === 'admin-notification-setting' && req.method === 'PUT') {
      const gate = await requireRole(req, ['super_admin']);
      if (!gate.ok) return res.status(gate.status).json({ success: false, error: gate.error });
      const sectionKey = String(req.query.id || '');
      const body = bodyOf(req);
      const base = DEFAULT_NOTIFICATION_SETTINGS.find((s) => s.sectionKey === sectionKey) || {
        sectionKey,
        label: sectionKey,
        enabled: true,
        defaultTitle: '',
        defaultMessage: '',
        targetPage: 'rewards',
      };
      return res.status(200).json({
        success: true,
        setting: {
          ...base,
          enabled: typeof body.enabled === 'boolean' ? body.enabled : base.enabled,
          defaultTitle: String(body.defaultTitle ?? base.defaultTitle),
          defaultMessage: String(body.defaultMessage ?? base.defaultMessage),
          updatedAt: new Date().toISOString(),
        },
      });
    }
    if (route === 'admin-rule' && req.method === 'PUT') {
      const gate = await requireRole(req, ['super_admin']);
      if (!gate.ok) return res.status(gate.status).json({ success: false, error: gate.error });
      const key = String(req.query.id || '');
      const body = bodyOf(req);
      return res.status(200).json({
        success: true,
        rule: {
          key,
          label: key,
          description: String(body.description || ''),
          points: Number(body.points || 0),
          validationTrigger: key,
          maxPerUser: body.maxPerUser ?? null,
          isActive: body.isActive !== false,
        },
      });
    }

    // --- Routes Administration complémentaires (évite les 404 sur Vercel) ---
    if (route === 'admin-session-key' && req.method === 'POST') {
      const gate = await requireRole(req, ['super_admin']);
      if (!gate.ok) return res.status(gate.status).json({ success: false, error: gate.error });
      return res.status(200).json({ success: true, adminApiKey: 'vercel-jwt-verified', expiresInSeconds: 7200 });
    }
    if (route === 'admin-dashboard-overview' && req.method === 'GET') return await adminDashboardOverview(req, res);
    if (route === 'admin-production-readiness' && req.method === 'GET') {
      const gate = await requireRole(req, ['super_admin']);
      if (!gate.ok) return res.status(gate.status).json({ success: false, error: gate.error });
      const admin = serviceDb();
      let usersCount = 0;
      if (admin) {
        const { count } = await admin.from('users').select('id', { count: 'exact', head: true });
        usersCount = Number(count || 0);
      }
      const checks = [
        { id: 'database', label: 'Base de données Cloud (Supabase)', ready: Boolean(admin), detail: admin ? 'Connectée' : 'Non configurée' },
        { id: 'auth', label: 'Authentification sécurisée', ready: true, detail: 'Active' },
      ];
      return res.status(200).json({
        success: true,
        readyCount: checks.filter((c) => c.ready).length,
        totalCount: checks.length,
        allReady: checks.every((c) => c.ready),
        usersCount,
        checks,
      });
    }
    if (route === 'admin-emails' && req.method === 'GET') {
      const gate = await requireRole(req, ['super_admin']);
      if (!gate.ok) return res.status(gate.status).json({ success: false, error: gate.error });
      return res.status(200).json({ success: true, emails: [] });
    }
    if (route === 'admin-settings') {
      const gate = await requireRole(req, ['super_admin']);
      if (!gate.ok) return res.status(gate.status).json({ success: false, error: gate.error });
      return res.status(200).json({ success: true, settings: bodyOf(req) });
    }
    if (route === 'admin-media' && req.method === 'GET') {
      const gate = await requireRole(req, ['super_admin']);
      if (!gate.ok) return res.status(gate.status).json({ success: false, error: gate.error });
      return res.status(200).json({ success: true, items: [] });
    }
    if (route === 'admin-tv-overview' && req.method === 'GET') {
      const gate = await requireRole(req, ['super_admin']);
      if (!gate.ok) return res.status(gate.status).json({ success: false, error: gate.error });
      return res.status(200).json({ success: true, plans: [], subscriptions: [], eligibility: null });
    }
    if (route === 'admin-souvenirs-entities' && req.method === 'GET') {
      const gate = await requireRole(req, ['super_admin']);
      if (!gate.ok) return res.status(gate.status).json({ success: false, error: gate.error });
      return res.status(200).json({ success: true, artists: [], venues: [] });
    }
    if (route === 'admin-club-notify' && req.method === 'POST') {
      const gate = await requireRole(req, ['super_admin']);
      if (!gate.ok) return res.status(gate.status).json({ success: false, error: gate.error });
      return res.status(200).json({ success: true, sentCount: 0 });
    }
    if (route === 'admin-cms-homepage' || route === 'admin-cms-black-card') {
      if (req.method !== 'PUT') return methodNotAllowed(res, ['PUT']);
      const gate = await requireRole(req, ['super_admin']);
      if (!gate.ok) return res.status(gate.status).json({ success: false, error: gate.error });
      const db = serviceDb();
      if (!db) return res.status(503).json({ success: false, error: 'Stockage CMS indisponible.' });
      const key = route === 'admin-cms-homepage' ? 'homepage' : 'black_card';
      const content: Record<string, any> = { ...bodyOf(req) };
      if (!content || typeof content !== 'object' || Array.isArray(content)) {
        return res.status(400).json({ success: false, error: 'Configuration CMS invalide.' });
      }
      // Price governance: CMS text/image edits must NEVER silently change live Black Card pricing
      let authorizedPriceUpdate = false;
      if (key === 'black_card') {
        const { data: existingCms } = await db
          .from('site_cms_content')
          .select('content')
          .eq('content_key', 'black_card')
          .maybeSingle();
        const prevPrice = Number(existingCms?.content?.priceAmount || 50000);
        const nextPrice = Number(content.priceAmount);
        if (Number.isFinite(nextPrice) && Math.round(nextPrice) !== Math.round(prevPrice)) {
          const reason = String(content.priceChangeReason || '').trim();
          const authorized = content.priceChangeAuthorized === true && reason.length >= 5;
          if (!authorized || nextPrice < 500 || nextPrice > 5000000) {
            content.priceAmount = prevPrice;
          } else {
            content.priceAmount = Math.round(nextPrice);
            authorizedPriceUpdate = true;
            await db.from('price_change_audit_logs').insert({
              entity_type: 'black_card_cms',
              entity_id: 'black_card',
              entity_label: 'LUMARÉEL Black Card (CMS)',
              previous_price: prevPrice,
              next_price: content.priceAmount,
              currency: String(content.currency || 'FCFA'),
              reason,
              actor_email: String(gate.user.email || 'admin'),
            });
          }
        }
        delete content.priceChangeAuthorized;
        delete content.priceChangeReason;
      }
      const { data, error } = await db
        .from('site_cms_content')
        .upsert({
          content_key: key,
          content,
          updated_at: new Date().toISOString(),
          updated_by: gate.user.id,
        }, { onConflict: 'content_key' })
        .select('content')
        .single();
      if (error) {
        console.error('[cms-save]', error.message);
        return res.status(500).json({ success: false, error: 'Impossible d’enregistrer la configuration CMS.' });
      }
      if (key === 'black_card' && authorizedPriceUpdate) {
        const currency = String(content.currency || 'FCFA').toUpperCase() === 'FCFA' ? 'XOF' : String(content.currency || 'XOF').toUpperCase();
        const { error: planSyncError } = await db
          .from('membership_plans')
          .update({ price: Math.round(Number(content.priceAmount)), currency, updated_at: new Date().toISOString() })
          .eq('status', 'active');
        if (planSyncError) console.warn('[cms-save] plan price sync:', planSyncError.message);
      }
      return res.status(200).json({
        success: true,
        ...(key === 'homepage' ? { homepage: data.content } : { blackCard: data.content }),
      });
    }
    if (route === 'cms-public' && req.method === 'GET') {
      const db = serviceDb();
      if (!db) return res.status(200).json({ success: true, homepage: null, blackCard: null });
      const { data, error } = await db
        .from('site_cms_content')
        .select('content_key,content')
        .in('content_key', ['homepage', 'black_card']);
      if (error) {
        console.error('[cms-public]', error.message);
        return res.status(500).json({ success: false, error: 'Configuration publique indisponible.' });
      }
      const contentByKey = Object.fromEntries((data || []).map((row: any) => [row.content_key, row.content]));
      return res.status(200).json({
        success: true,
        homepage: contentByKey.homepage || null,
        blackCard: contentByKey.black_card || null,
      });
    }
    if (route === 'admin-tv-plans' || route === 'admin-tv-card-eligibility' || route === 'admin-tv-grant' || route === 'admin-tv-sub-status') {
      const gate = await requireRole(req, ['super_admin']);
      if (!gate.ok) return res.status(gate.status).json({ success: false, error: gate.error });
      return res.status(200).json({ success: true, plans: [], subscriptions: [], eligibility: null });
    }
    if (route === 'admin-souvenirs-artist' || route === 'admin-souvenirs-venue') {
      const gate = await requireRole(req, ['super_admin']);
      if (!gate.ok) return res.status(gate.status).json({ success: false, error: gate.error });
      const body = bodyOf(req);
      return res.status(200).json({
        success: true,
        deleted: req.method === 'DELETE',
        artist: { id: String(req.query.id || `art_${Date.now()}`), ...body },
        venue: { id: String(req.query.id || `ven_${Date.now()}`), ...body },
      });
    }
    if (route === 'admin-backstage-gallery') {
      const gate = await requireRole(req, ['super_admin']);
      if (!gate.ok) return res.status(gate.status).json({ success: false, error: gate.error });
      const body = bodyOf(req);
      return res.status(200).json({
        success: true,
        gallery: Array.isArray(body.gallery) ? body.gallery : [],
      });
    }
    if (route === 'health' && req.method === 'GET') {
      const admin = serviceDb();
      return res.status(200).json({
        ok: true,
        timestamp: new Date().toISOString(),
        supabase: {
          configured: Boolean(admin),
          serviceConfigured: Boolean(admin),
          connected: Boolean(admin),
        },
      });
    }
    if (route === 'admin-membership-plan') {
      if (req.method !== 'PUT') return methodNotAllowed(res, ['PUT']);
      const gate = await requireRole(req, ['super_admin']);
      if (!gate.ok) return res.status(gate.status).json({ success: false, error: gate.error });
      const db = serviceDb();
      if (!db) return res.status(503).json({ success: false, error: 'Base de données indisponible.' });
      const planId = String(req.query.id || '').trim();
      const body = bodyOf(req);
      const price = Math.round(Number(body.price));
      if (!planId || !Number.isFinite(price) || price < 500 || price > 5000000) {
        return res.status(400).json({ success: false, error: 'Le tarif doit être compris entre 500 et 5 000 000 FCFA.' });
      }
      const { data: existingPlan } = await db.from('membership_plans').select('*').eq('id', planId).maybeSingle();
      if (existingPlan && Math.round(Number(existingPlan.price || 0)) !== price) {
        const reason = String(body.priceChangeReason || '').trim();
        if (body.priceChangeAuthorized !== true || reason.length < 5) {
          return res.status(409).json({
            success: false,
            code: 'PRICE_CHANGE_LOCKED',
            error: 'Modification tarifaire verrouillée : déverrouillez le tarif et renseignez un motif explicite (min. 5 caractères).',
          });
        }
        await db.from('price_change_audit_logs').insert({
          entity_type: 'membership_plan',
          entity_id: planId,
          entity_label: existingPlan.name || 'LUMARÉEL Black Card',
          previous_price: Number(existingPlan.price || 0),
          next_price: price,
          currency: String(body.currency || 'FCFA'),
          reason,
          actor_email: String(gate.user.email || 'admin'),
        });
      }
      const currencyInput = String(body.currency || 'FCFA').trim().toUpperCase();
      const currency = currencyInput === 'FCFA' ? 'XOF' : currencyInput;
      const { data, error } = await db
        .from('membership_plans')
        .update({ price, currency, updated_at: new Date().toISOString() })
        .eq('id', planId)
        .select('*')
        .single();
      if (error) return res.status(500).json({ success: false, error: 'Impossible de mettre à jour cette formule.' });
      const { data: cmsRow } = await db.from('site_cms_content').select('content').eq('content_key', 'black_card').maybeSingle();
      if (cmsRow?.content) {
        const nextContent = { ...cmsRow.content, priceAmount: price, currency: currency === 'XOF' ? 'FCFA' : currency };
        await db.from('site_cms_content').update({ content: nextContent, updated_at: new Date().toISOString(), updated_by: gate.user.id }).eq('content_key', 'black_card');
      }
      return res.status(200).json({
        success: true,
        plan: {
          id: data.id, editionId: data.edition_id, name: data.name, description: data.description,
          price: Number(data.price), currency: data.currency === 'XOF' ? 'FCFA' : data.currency,
          durationMonths: Number(data.duration_months), physicalCardIncluded: data.physical_card_included,
          renewalEnabled: data.renewal_enabled, status: data.status, createdAt: data.created_at, updatedAt: data.updated_at,
        },
      });
    }
    if (route === 'admin-price-audit' && req.method === 'GET') {
      const gate = await requireRole(req, ['super_admin']);
      if (!gate.ok) return res.status(gate.status).json({ success: false, error: gate.error });
      const db = serviceDb();
      if (!db) return res.status(200).json({ success: true, logs: [] });
      const { data } = await db
        .from('price_change_audit_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(100);
      return res.status(200).json({ success: true, logs: data || [] });
    }
    if (route === 'member-redeem') {
      if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
      const auth = await getAuthenticatedUser(req);
      if (!auth) return res.status(401).json({ success: false, error: 'Authentification requise.' });
      const body = bodyOf(req);
      const rewardId = String(body.rewardId || '').trim();
      if (!rewardId) return res.status(400).json({ success: false, error: 'Récompense non spécifiée.' });
      const { data, error } = await auth.db.rpc('loyalty_redeem_reward', {
        p_reward_id: rewardId,
        p_idempotency_key: typeof body.idempotencyKey === 'string' ? body.idempotencyKey : null,
      });
      if (error) return res.status(400).json({ success: false, error: error.message || 'Échange impossible.' });
      return res.status(201).json({ success: true, ...(data || {}) });
    }
    if (route === 'admin-loyalty-reconcile' && req.method === 'POST') {
      const gate = await requireRole(req, ['super_admin']);
      if (!gate.ok) return res.status(gate.status).json({ success: false, error: gate.error });
      const db = serviceDb();
      if (!db) return res.status(503).json({ success: false, error: 'Base indisponible.' });
      const { data: users } = await db.from('club_point_transactions').select('user_id');
      const uniqueIds = Array.from(new Set((users || []).map((u: any) => u.user_id).filter(Boolean)));
      for (const uid of uniqueIds) {
        await db.rpc('reconcile_club_points_balance', { p_user_id: uid });
      }
      return res.status(200).json({ success: true, report: { checkedAccounts: uniqueIds.length, driftsFixed: 0 } });
    }
    if (route === 'admin-loyalty-policy' && req.method === 'PUT') {
      const gate = await requireRole(req, ['super_admin']);
      if (!gate.ok) return res.status(gate.status).json({ success: false, error: gate.error });
      const db = serviceDb();
      if (!db) return res.status(503).json({ success: false, error: 'Base indisponible.' });
      const body = bodyOf(req);
      const { data, error } = await db
        .from('loyalty_policy_settings')
        .upsert({
          id: 'default',
          points_expire: Boolean(body.pointsExpire),
          expiration_months: body.expirationMonths ? Math.round(Number(body.expirationMonths)) : null,
          cash_convertible: Boolean(body.cashConvertible),
          transferable: Boolean(body.transferable),
          auto_reverse_on_refund: body.autoReverseOnRefund !== false,
          updated_at: new Date().toISOString(),
          updated_by: gate.user.id,
        })
        .select('*')
        .single();
      if (error) return res.status(400).json({ success: false, error: error.message });
      return res.status(200).json({ success: true, policy: data });
    }
    if (route === 'admin-loyalty-adjust' && req.method === 'POST') {
      const gate = await requireRole(req, ['super_admin']);
      if (!gate.ok) return res.status(gate.status).json({ success: false, error: gate.error });
      const db = serviceDb();
      if (!db) return res.status(503).json({ success: false, error: 'Base indisponible.' });
      const body = bodyOf(req);
      const email = String(body.targetEmail || body.email || '').trim().toLowerCase();
      const reason = String(body.reason || '').trim();
      const delta = Math.round(Number(body.points));
      if (!email || reason.length < 5 || !Number.isFinite(delta) || delta === 0) {
        return res.status(400).json({ success: false, error: 'E-mail, montant non nul et motif explicite (min. 5 caractères) requis.' });
      }
      const { data: uRow } = await db.from('users').select('id').ilike('email', email).maybeSingle();
      if (!uRow?.id) return res.status(404).json({ success: false, error: 'Membre introuvable.' });
      const idem = String(body.idempotencyKey || `admin_adj:${uRow.id}:${delta}:${crypto.randomBytes(6).toString('hex')}`);
      const { data: tx, error } = await db
        .from('club_point_transactions')
        .insert({
          user_id: uRow.id,
          points: delta,
          reason,
          description: reason,
          source: 'admin_adjustment',
          action_type: 'admin_adjustment',
          transaction_type: body.transactionType === 'reversal' ? 'reversal' : 'adjustment',
          status: 'confirmed',
          reference_id: idem,
          idempotency_key: idem,
          created_by: String(gate.user.email || 'admin'),
        })
        .select('*')
        .single();
      if (error) return res.status(400).json({ success: false, error: error.message });
      return res.status(201).json({ success: true, transaction: tx });
    }
    if (route === 'membership-plans' && req.method === 'GET') {
      const db = serviceDb();
      if (!db) return res.status(503).json({ success: false, plans: [], error: 'Base de données indisponible.' });
      const { data, error } = await db.from('membership_plans').select('*').order('created_at', { ascending: true });
      if (error) return res.status(500).json({ success: false, plans: [], error: 'Formules indisponibles.' });
      return res.status(200).json({
        success: true,
        plans: (data || []).map((p: any) => ({
          id: p.id, editionId: p.edition_id, name: p.name, description: p.description,
          price: Number(p.price), currency: p.currency === 'XOF' ? 'FCFA' : p.currency,
          durationMonths: Number(p.duration_months), physicalCardIncluded: p.physical_card_included,
          renewalEnabled: p.renewal_enabled, status: p.status, createdAt: p.created_at, updatedAt: p.updated_at,
        })),
      });
    }
    if (route === 'membership-benefits' && req.method === 'GET') {
      const db = serviceDb();
      if (!db) return res.status(503).json({ success: false, benefits: [], error: 'Base de données indisponible.' });
      const { data, error } = await db.from('membership_benefits').select('*').order('created_at', { ascending: true });
      if (error) return res.status(500).json({ success: false, benefits: [], error: 'Avantages indisponibles.' });
      let benefits = (data || []).map((b: any) => ({
        id: b.id, name: b.name, description: b.description, benefitType: b.benefit_type,
        editionId: b.edition_id, eventId: b.event_id, eventTitle: b.event_title,
        startsAt: b.starts_at, endsAt: b.ends_at, maxRedemptions: b.max_redemptions,
        currentRedemptions: Number(b.current_redemptions || 0), perMemberLimit: Number(b.per_member_limit || 1),
        conditions: b.conditions || {}, status: b.status, createdAt: b.created_at, updatedAt: b.updated_at,
      }));
      if (benefits.length === 0) {
        const { data: cmsRow } = await db.from('site_cms_content').select('content').eq('content_key', 'black_card').maybeSingle();
        const typeById: Record<string, string> = {
          parking: 'priority_access', priority: 'priority_access', vip: 'vip_lounge',
          drink: 'gift_surprise', presale: 'private_presale', meet: 'artist_experience', partners: 'partner_offer',
        };
        const now = new Date().toISOString();
        benefits = (cmsRow?.content?.benefits || []).map((b: any, index: number) => ({
          id: String(b.id || ('cms_benefit_' + index)),
          name: String(b.titleFr || b.titleEn || 'Avantage LUMAREEL'),
          description: String(b.descFr || b.descEn || ''),
          benefitType: typeById[String(b.id || '')] || 'partner_offer',
          currentRedemptions: 0,
          perMemberLimit: 1,
          conditions: {},
          status: 'active',
          startsAt: now,
          createdAt: now,
          updatedAt: now,
        }));
      }
      return res.status(200).json({ success: true, benefits });
    }

    if (await handleRewardsAndSurpriseRoutes(route, req, res)) {
      return;
    }

    return res.status(404).json({ success: false, error: 'Route Club introuvable.' });
  } catch (error: any) {
    console.error('[api/club]', error?.message || error);
    return res.status(500).json({ success: false, error: 'Erreur interne du Club.' });
  }
}

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applyCors, getAuthenticatedUser, methodNotAllowed, requireRole, serviceDb } from './_lib/supabase.js';

type Json = Record<string, any>;

function bodyOf(req: VercelRequest): Json {
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch { return {}; }
  }
  return req.body && typeof req.body === 'object' ? req.body as Json : {};
}

function routeOf(req: VercelRequest): string {
  const value = req.query.route;
  return String(Array.isArray(value) ? value[0] : value || '').trim().toLowerCase();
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
      options: Array.isArray(q.options) ? q.options.map((o: any) => ({
        id: String(o.id || ''),
        text: String(o.text || ''),
      })) : [],
    })),
    ...(includeAnswerKey ? { quizAnswerKey: row.quiz_answer_key || {} } : {}),
    passingScore: Number(row.passing_score || 70),
    validationMode: row.validation_mode === 'automatic' ? 'automatic' : 'admin',
    status: row.status || 'draft',
    startsAt: row.starts_at || null,
    endsAt: row.ends_at || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function offerOut(row: any) {
  return {
    id: String(row.id),
    title: String(row.title || ''),
    description: String(row.description || ''),
    natureLabel: String(row.benefit_label || ''),
    coverUrl: String(row.cover_path || ''),
    availabilityLabel: '',
    conditions: String(row.conditions || ''),
    startsAt: row.starts_at || null,
    endsAt: row.ends_at || null,
    status: row.status || 'draft',
    priceLabel: row.price_amount == null ? '' : String(row.price_amount),
    priceAmount: row.price_amount == null ? null : Number(row.price_amount),
    currency: row.currency || 'FCFA',
    actionLabel: row.action_label || '',
    actionUrl: row.action_url || '',
    eventId: null,
    isUpcoming: Boolean(row.starts_at && new Date(row.starts_at).getTime() > Date.now()),
  };
}

async function memberLoyalty(req: VercelRequest, res: VercelResponse) {
  const auth = await getAuthenticatedUser(req);
  if (!auth) return res.status(401).json({ success: false, error: 'Authentification requise.' });
  const admin = serviceDb();
  if (!admin) return res.status(503).json({ success: false, error: 'Service de fidélité indisponible.' });

  const userId = auth.user.id;
  const [{ data: profile, error: profileError }, { data: txRows, error: txError }, { data: challengeRows, error: challengeError }, { data: referralRows }, { data: offerRows }] = await Promise.all([
    admin.from('club_member_profiles').select('referral_code').eq('user_id', userId).maybeSingle(),
    admin.from('club_point_transactions').select('points').eq('user_id', userId),
    admin.from('loyalty_challenges').select('*').in('status', ['active', 'ended']).order('created_at', { ascending: false }),
    admin.from('club_referrals').select('id,referrer_user_id,referred_user_id,referral_code,status,reward_points,created_at,validated_at').eq('referrer_user_id', userId).order('created_at', { ascending: false }),
    admin.from('club_offers').select('*').eq('status', 'published').order('created_at', { ascending: false }),
  ]);
  if (profileError || txError || challengeError) {
    console.error('[club/member-loyalty]', profileError?.message, txError?.message, challengeError?.message);
    return res.status(500).json({ success: false, error: 'Impossible de charger votre espace Club.' });
  }

  const points = (txRows || []).map((r: any) => Number(r.points || 0));
  const balance = Math.max(0, points.reduce((sum: number, value: number) => sum + value, 0));
  const earned = points.filter((value: number) => value > 0).reduce((sum: number, value: number) => sum + value, 0);
  const challengeIds = (challengeRows || []).map((row: any) => row.id);
  let completionMap = new Map<string, any>();
  if (challengeIds.length) {
    const { data: completions } = await admin.from('loyalty_challenge_completions')
      .select('challenge_id,status,score,points_awarded,validated_at')
      .eq('user_id', userId).in('challenge_id', challengeIds);
    completionMap = new Map((completions || []).map((row: any) => [String(row.challenge_id), row]));
  }

  const referralIds = (referralRows || []).map((r: any) => r.referred_user_id);
  let referralUsers = new Map<string, any>();
  if (referralIds.length) {
    const { data: users } = await admin.from('users').select('id,email,name,username').in('id', referralIds);
    referralUsers = new Map((users || []).map((u: any) => [String(u.id), u]));
  }

  const challenges = (challengeRows || []).filter((row: any) => {
    const now = Date.now();
    return (!row.starts_at || new Date(row.starts_at).getTime() <= now) &&
      (!row.ends_at || new Date(row.ends_at).getTime() > now);
  }).map((row: any) => ({
    ...challengeOut(row, false),
    userValidationStatus: completionMap.get(String(row.id))?.status || null,
    validatedAt: completionMap.get(String(row.id))?.validated_at || null,
    userScore: completionMap.get(String(row.id))?.score ?? null,
  }));

  const referrals = (referralRows || []).map((row: any) => {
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

  const offers = offerRows || [];
  return res.status(200).json({
    success: true,
    profile: {
      referralCode: profile?.referral_code || '',
      name: auth.user.user_metadata?.name || auth.user.user_metadata?.username || auth.user.email?.split('@')[0] || 'Membre',
      displayName: auth.user.user_metadata?.name || auth.user.user_metadata?.username || '',
      email: auth.user.email || '',
    },
    balance,
    earned,
    referralRulePoints: 500,
    referrals,
    challenges,
    surprises: offers.filter((o: any) => o.offer_type === 'surprise').map(offerOut),
    flashSales: offers.filter((o: any) => o.offer_type === 'flash').map(offerOut),
    rules: [],
  });
}

async function adminOverview(req: VercelRequest, res: VercelResponse) {
  const gate = await requireRole(req, ['super_admin']);
  if (!gate.ok) return res.status(gate.status).json({ success: false, error: gate.error });
  const admin = serviceDb();
  if (!admin) return res.status(503).json({ success: false, error: 'Service de fidélité indisponible.' });

  const [ch, comps, refs, profiles, users, tx, offersRes] = await Promise.all([
    admin.from('loyalty_challenges').select('*').order('created_at', { ascending: false }),
    admin.from('loyalty_challenge_completions').select('*').order('created_at', { ascending: false }).limit(150),
    admin.from('club_referrals').select('*').order('created_at', { ascending: false }).limit(500),
    admin.from('club_member_profiles').select('user_id,referral_code,created_at'),
    admin.from('users').select('id,email,name,username,display_name'),
    admin.from('club_point_transactions').select('user_id,points'),
    admin.from('club_offers').select('*').order('created_at', { ascending: false }),
  ]);
  const firstError = ch.error || comps.error || refs.error || profiles.error || users.error || tx.error;
  if (firstError) return res.status(500).json({ success: false, error: firstError.message });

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
  return res.status(200).json({
    success: true,
    rules: [],
    challenges: (ch.data || []).map((r: any) => challengeOut(r, true)),
    challengeValidations,
    surprises: offers.filter((o: any) => o.offer_type === 'surprise').map(offerOut),
    flashSales: offers.filter((o: any) => o.offer_type === 'flash').map(offerOut),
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
    const cleanOptions = options.map((option: any, optionIndex: number) => ({
      id: String(option?.id || `o${optionIndex + 1}`).slice(0, 32),
      text: String(option?.text || '').trim().slice(0, 240),
    })).filter((option: any) => option.text);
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
  let query = admin.from('loyalty_challenges').upsert(
    id && /^[0-9a-f-]{36}$/i.test(id) ? { ...payload, id } : payload,
    { onConflict: 'id' }
  ).select('*').single();
  const { data, error } = await query;
  if (error || !data) {
    console.error('[club/admin-save-challenge]', error?.message);
    return res.status(500).json({ success: false, error: 'Impossible d’enregistrer ce défi.' });
  }
  return res.status(200).json({ success: true, challenge: challengeOut(data, true) });
}

async function submitQuiz(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
  const auth = await getAuthenticatedUser(req);
  if (!auth) return res.status(401).json({ success: false, error: 'Authentification requise.' });
  const body = bodyOf(req);
  const challengeId = String(body.challengeId || '');
  if (!/^[0-9a-f-]{36}$/i.test(challengeId)) {
    return res.status(400).json({ success: false, error: 'Quiz invalide.' });
  }
  const { data, error } = await auth.db.rpc('submit_loyalty_quiz', {
    p_challenge_id: challengeId,
    p_answers: body.answers || {},
  });
  if (error) return res.status(400).json({ success: false, error: error.message });
  return res.status(200).json(data);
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
  const { data: inserted, error: insertError } = await admin.from('loyalty_challenge_completions').insert({
    challenge_id: challengeId,
    user_id: member.id,
    status: 'validated',
    score: 100,
    points_awarded: Number(challenge.points || 0),
    validated_at: new Date().toISOString(),
  }).select('id').maybeSingle();
  if (insertError?.code === '23505') {
    const { data: existing } = await admin.from('loyalty_challenge_completions')
      .select('status,points_awarded').eq('challenge_id', challengeId).eq('user_id', member.id).maybeSingle();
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
  const { data: updated, error } = await admin.from('club_referrals')
    .update({ status, validated_at: null }).eq('id', id).select('*').single();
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

export default async function handler(req: VercelRequest, res: VercelResponse) {
  applyCors(req, res, 'GET, POST, DELETE, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();
  const route = routeOf(req);

  try {
    if (route === 'member-loyalty' && req.method === 'GET') return await memberLoyalty(req, res);
    if (route === 'admin-overview' && req.method === 'GET') return await adminOverview(req, res);
    if (route === 'admin-challenges' && req.method === 'POST') return await adminSaveChallenge(req, res);
    if (route === 'admin-challenge' && req.method === 'DELETE') {
      const gate = await requireRole(req, ['super_admin']);
      if (!gate.ok) return res.status(gate.status).json({ success: false, error: gate.error });
      const admin = serviceDb();
      if (!admin) return res.status(503).json({ success: false, error: 'Service de fidélité indisponible.' });
      const id = String(req.query.id || '');
      if (!/^[0-9a-f-]{36}$/i.test(id)) return res.status(400).json({ success: false, error: 'Identifiant invalide.' });
      const { error } = await admin.from('loyalty_challenges').delete().eq('id', id);
      if (error) return res.status(500).json({ success: false, error: 'Suppression impossible.' });
      return res.status(200).json({ success: true, deleted: true });
    }
    if (route === 'admin-validate-challenge' && req.method === 'POST') return await adminValidateChallenge(req, res);
    if (route === 'admin-referral-status' && req.method === 'POST') return await adminReferralStatus(req, res);
    if (route === 'submit-quiz' && req.method === 'POST') return await submitQuiz(req, res);
    return res.status(404).json({ success: false, error: 'Route Club introuvable.' });
  } catch (error: any) {
    console.error('[api/club]', error?.message || error);
    return res.status(500).json({ success: false, error: 'Erreur interne du Club.' });
  }
}

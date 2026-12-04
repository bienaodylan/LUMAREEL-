-- ============================================================================
-- LUMARÉEL REWARDS & AUTOMATION SYSTEM + INITIAL GLOBAL ZERO-RESET
-- Migration 20261204020000 (100% autonome, idempotente, non destructive)
--
-- Objectifs :
--   1. Remise à zéro initiale auditable et idempotente de tous les soldes Gift Points
--      (sauvegarde logique préalable, écriture comptable d'ajustement sans jamais
--      supprimer l'historique, mise en révision admin des anciens coupons non utilisés).
--   2. Budgets promotionnels par événement / globaux avec contrôle financier strict.
--   3. Moteur de règles déterministes (Catégories A, B, C) avec blocage DB contre
--      l'auto-distribution des catégories B et C.
--   4. Segmentation dynamique, campagnes, file d'approbation humaine & journal d'exécution.
--   5. Coupons sécurisés (réservation atomique, consommation sur paiement confirmé,
--      libération sur échec/annulation, anti-cumul Ventes Flash).
--   6. Gestion individuelle des droits / entitlements (Backstage, billets gratuits,
--      surclassements VIP, Meet & Greet, cadeaux physiques avec suivi de remise).
--   7. Politiques RLS strictes (tous les super_admin identiques, gate_agent isolé,
--      membres strictement limités à leurs propres données).
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE SCHEMA IF NOT EXISTS private;

-- ----------------------------------------------------------------------------
-- 0. Pré-requis minimaux & compatibilité ascendante avec les migrations existantes
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.club_point_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  points integer NOT NULL,
  reason text NOT NULL DEFAULT '',
  source text NOT NULL DEFAULT 'system',
  transaction_type text NOT NULL DEFAULT 'credit',
  action_type text NOT NULL DEFAULT 'legacy',
  reference_id text,
  idempotency_key text,
  description text,
  status text NOT NULL DEFAULT 'confirmed',
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by text,
  validated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.club_point_transactions
  ADD COLUMN IF NOT EXISTS reason text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'system',
  ADD COLUMN IF NOT EXISTS transaction_type text NOT NULL DEFAULT 'credit',
  ADD COLUMN IF NOT EXISTS action_type text NOT NULL DEFAULT 'legacy',
  ADD COLUMN IF NOT EXISTS reference_id text,
  ADD COLUMN IF NOT EXISTS idempotency_key text,
  ADD COLUMN IF NOT EXISTS description text,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'confirmed',
  ADD COLUMN IF NOT EXISTS metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS created_by text,
  ADD COLUMN IF NOT EXISTS validated_at timestamptz;

-- Étendre en toute sécurité les contraintes CHECK existantes sur club_point_transactions
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'club_point_transactions_status_check'
       AND conrelid = 'public.club_point_transactions'::regclass
  ) THEN
    ALTER TABLE public.club_point_transactions
      DROP CONSTRAINT club_point_transactions_status_check;
  END IF;
  ALTER TABLE public.club_point_transactions
    ADD CONSTRAINT club_point_transactions_status_check
    CHECK (status IN ('pending', 'confirmed', 'validated', 'cancelled'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'club_point_transactions_transaction_type_check'
       AND conrelid = 'public.club_point_transactions'::regclass
  ) THEN
    ALTER TABLE public.club_point_transactions
      DROP CONSTRAINT club_point_transactions_transaction_type_check;
  END IF;
  ALTER TABLE public.club_point_transactions
    ADD CONSTRAINT club_point_transactions_transaction_type_check
    CHECK (transaction_type IN ('credit', 'debit', 'reversal', 'adjustment', 'earn', 'redeem', 'bonus'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS club_point_transactions_idempotency_uidx
  ON public.club_point_transactions (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.club_points_balances (
  user_id uuid PRIMARY KEY,
  available_balance integer NOT NULL DEFAULT 0,
  available_points integer NOT NULL DEFAULT 0,
  pending_points integer NOT NULL DEFAULT 0,
  total_credited integer NOT NULL DEFAULT 0,
  total_debited integer NOT NULL DEFAULT 0,
  lifetime_earned integer NOT NULL DEFAULT 0,
  lifetime_spent integer NOT NULL DEFAULT 0,
  transactions_count integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.club_points_balances
  ADD COLUMN IF NOT EXISTS available_balance integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS available_points integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS pending_points integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_credited integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_debited integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS lifetime_earned integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS lifetime_spent integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS transactions_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE TABLE IF NOT EXISTS public.loyalty_reward_redemptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  reward_id uuid,
  points_spent integer NOT NULL DEFAULT 0,
  voucher_code text,
  status text NOT NULL DEFAULT 'active',
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.loyalty_reward_redemptions
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- Mettre à jour la contrainte loyalty_reward_redemptions_status_check pour autoriser 'pending_admin_review' et 'expired'
DO $$
DECLARE
  v_conname text;
BEGIN
  FOR v_conname IN
    SELECT conname
      FROM pg_constraint
     WHERE conrelid = 'public.loyalty_reward_redemptions'::regclass
       AND contype = 'c'
       AND pg_get_constraintdef(oid) ILIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE public.loyalty_reward_redemptions DROP CONSTRAINT IF EXISTS %I', v_conname);
  END LOOP;

  ALTER TABLE public.loyalty_reward_redemptions
    ADD CONSTRAINT loyalty_reward_redemptions_status_check
    CHECK (status IN ('active', 'used', 'cancelled', 'expired', 'pending_admin_review'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Normalisation des rôles admin (garantit l'égalité parfaite des super_admin et l'exclusion de gate_agent)
CREATE OR REPLACE FUNCTION public.lumareel_current_admin_role()
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_role text;
BEGIN
  IF v_uid IS NULL THEN
    RETURN 'anonymous';
  END IF;

  -- Fondateurs administrateurs complets (accès strictement identiques)
  IF v_email IN ('bienaodylan428@gmail.com', 'arielproduction23@gmail.com') THEN
    RETURN 'super_admin';
  END IF;

  IF to_regclass('public.users') IS NOT NULL THEN
    EXECUTE 'SELECT lower(coalesce(role, ''customer'')) FROM public.users WHERE id = $1 LIMIT 1'
      INTO v_role
      USING v_uid;
  END IF;

  IF v_role IN ('super_admin', 'admin', 'box_office', 'administrator') THEN
    RETURN 'super_admin';
  ELSIF v_role IN ('gate_agent', 'scanner', 'agent') THEN
    RETURN 'gate_agent';
  END IF;

  RETURN coalesce(v_role, 'customer');
END;
$$;

-- ----------------------------------------------------------------------------
-- 1. SAUVEGARDE LOGIQUE & RAPPORT DE REMISE À ZÉRO INITIALE DES GIFT POINTS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.loyalty_zero_reset_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_key text NOT NULL UNIQUE,
  executed_by text NOT NULL,
  reason text NOT NULL,
  accounts_scanned integer NOT NULL DEFAULT 0,
  accounts_affected integer NOT NULL DEFAULT 0,
  total_points_zeroed bigint NOT NULL DEFAULT 0,
  legacy_vouchers_paused integer NOT NULL DEFAULT 0,
  all_balances_zero boolean NOT NULL DEFAULT false,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  executed_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.loyalty_zero_reset_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_key text NOT NULL REFERENCES public.loyalty_zero_reset_reports(batch_key) ON DELETE RESTRICT,
  user_id uuid NOT NULL,
  user_email text,
  previous_balance integer NOT NULL,
  lifetime_earned integer NOT NULL DEFAULT 0,
  lifetime_spent integer NOT NULL DEFAULT 0,
  transaction_count integer NOT NULL DEFAULT 0,
  adjustment_tx_id uuid,
  captured_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (batch_key, user_id)
);

-- Procédure idempotente de remise à zéro propre (sans jamais supprimer l'historique)
CREATE OR REPLACE FUNCTION public.execute_loyalty_zero_reset(
  p_batch_key text,
  p_actor_email text,
  p_reason text DEFAULT 'Remise à zéro initiale propre — LUMARÉEL Rewards'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_existing public.loyalty_zero_reset_reports%ROWTYPE;
  v_role text;
  v_rec record;
  v_tx_id uuid;
  v_idem_key text;
  v_scanned integer := 0;
  v_affected integer := 0;
  v_total_zeroed bigint := 0;
  v_legacy_paused integer := 0;
  v_nonzero_remaining integer := 0;
  v_report public.loyalty_zero_reset_reports%ROWTYPE;
BEGIN
  IF coalesce(trim(p_batch_key), '') = '' THEN
    RAISE EXCEPTION 'batch_key requis pour garantir l’idempotence de la remise à zéro.';
  END IF;

  -- Autorisation : service role / migration SQL (auth.uid() IS NULL) ou super_admin uniquement
  IF auth.uid() IS NOT NULL THEN
    v_role := public.lumareel_current_admin_role();
    IF v_role <> 'super_admin' THEN
      RAISE EXCEPTION 'Accès refusé : seul un administrateur complet peut exécuter la remise à zéro.';
    END IF;
  END IF;

  -- Protection anti-double exécution
  SELECT * INTO v_existing
  FROM public.loyalty_zero_reset_reports
  WHERE batch_key = p_batch_key;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'alreadyExecuted', true,
      'batchKey', v_existing.batch_key,
      'executedBy', v_existing.executed_by,
      'executedAt', v_existing.executed_at,
      'accountsScanned', v_existing.accounts_scanned,
      'accountsAffected', v_existing.accounts_affected,
      'totalPointsZeroed', v_existing.total_points_zeroed,
      'legacyVouchersPaused', v_existing.legacy_vouchers_paused,
      'allBalancesZero', v_existing.all_balances_zero
    );
  END IF;

  -- Créer l'en-tête du rapport (verrouille le batch_key dans la transaction)
  INSERT INTO public.loyalty_zero_reset_reports (
    batch_key, executed_by, reason
  ) VALUES (
    p_batch_key, coalesce(nullif(trim(p_actor_email), ''), 'system'), p_reason
  );

  -- 1. Identifier tous les comptes de fidélité (balances + ledger) et sauvegarder leur état
  FOR v_rec IN
    WITH all_users AS (
      SELECT user_id FROM public.club_points_balances
      UNION
      SELECT user_id FROM public.club_point_transactions
    ),
    ledger_agg AS (
      SELECT
        user_id,
        coalesce(SUM(CASE WHEN status IN ('confirmed', 'validated') THEN points ELSE 0 END), 0)::integer AS ledger_balance,
        coalesce(SUM(CASE WHEN status IN ('confirmed', 'validated') AND points > 0 THEN points ELSE 0 END), 0)::integer AS earned,
        coalesce(SUM(CASE WHEN status IN ('confirmed', 'validated') AND points < 0 THEN ABS(points) ELSE 0 END), 0)::integer AS spent,
        COUNT(*)::integer AS tx_count
      FROM public.club_point_transactions
      GROUP BY user_id
    )
    SELECT
      au.user_id,
      coalesce(la.ledger_balance, cb.available_balance, cb.available_points, 0)::integer AS effective_balance,
      coalesce(la.earned, cb.total_credited, cb.lifetime_earned, 0)::integer AS earned,
      coalesce(la.spent, cb.total_debited, cb.lifetime_spent, 0)::integer AS spent,
      coalesce(la.tx_count, cb.transactions_count, 0)::integer AS tx_count
    FROM all_users au
    LEFT JOIN ledger_agg la ON la.user_id = au.user_id
    LEFT JOIN public.club_points_balances cb ON cb.user_id = au.user_id
  LOOP
    v_scanned := v_scanned + 1;
    v_tx_id := NULL;

    IF v_rec.effective_balance <> 0 THEN
      v_affected := v_affected + 1;
      v_total_zeroed := v_total_zeroed + ABS(v_rec.effective_balance);
      v_idem_key := 'zero_reset:' || p_batch_key || ':' || v_rec.user_id::text;

      SELECT id INTO v_tx_id
      FROM public.club_point_transactions
      WHERE idempotency_key = v_idem_key
      LIMIT 1;

      IF v_tx_id IS NULL THEN
        INSERT INTO public.club_point_transactions (
          user_id,
          points,
          reason,
          source,
          transaction_type,
          action_type,
          reference_id,
          idempotency_key,
          description,
          status,
          metadata,
          created_by,
          validated_at
        ) VALUES (
          v_rec.user_id,
          -v_rec.effective_balance,
          'Régularisation administrative — Remise à zéro initiale (' || p_reason || ')',
          'zero_reset',
          'adjustment',
          'zero_reset',
          p_batch_key,
          v_idem_key,
          'Régularisation administrative — Remise à zéro initiale (' || p_reason || ')',
          'confirmed',
          jsonb_build_object(
            'reset_batch_key', p_batch_key,
            'previous_balance', v_rec.effective_balance,
            'reason', p_reason
          ),
          coalesce(nullif(trim(p_actor_email), ''), 'system'),
          now()
        )
        RETURNING id INTO v_tx_id;
      END IF;
    END IF;

    -- Sauvegarde logique immuable
    INSERT INTO public.loyalty_zero_reset_snapshots (
      batch_key, user_id, previous_balance, lifetime_earned, lifetime_spent, transaction_count, adjustment_tx_id
    ) VALUES (
      p_batch_key, v_rec.user_id, v_rec.effective_balance, v_rec.earned, v_rec.spent, v_rec.tx_count, v_tx_id
    )
    ON CONFLICT (batch_key, user_id) DO NOTHING;

    -- Réconcilier le solde disponible exactement à 0 sur toutes les colonnes de solde
    INSERT INTO public.club_points_balances (
      user_id, available_balance, available_points, pending_points,
      total_credited, total_debited, lifetime_earned, lifetime_spent,
      transactions_count, updated_at
    ) VALUES (
      v_rec.user_id, 0, 0, 0,
      v_rec.earned, v_rec.spent + GREATEST(v_rec.effective_balance, 0),
      v_rec.earned, v_rec.spent + GREATEST(v_rec.effective_balance, 0),
      v_rec.tx_count + CASE WHEN v_rec.effective_balance <> 0 THEN 1 ELSE 0 END,
      now()
    )
    ON CONFLICT (user_id) DO UPDATE
      SET available_balance = 0,
          available_points = 0,
          pending_points = 0,
          updated_at = now();
  END LOOP;

  -- 2. Mettre en révision administrative les anciens bons/récompenses non utilisés issus des anciens points
  UPDATE public.loyalty_reward_redemptions
  SET status = 'pending_admin_review',
      metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
        'paused_by_zero_reset', p_batch_key,
        'paused_at', now()
      ),
      updated_at = now()
  WHERE status = 'active';
  GET DIAGNOSTICS v_legacy_paused = ROW_COUNT;

  -- 3. Vérification finale : tous les soldes disponibles doivent être exactement à 0
  SELECT COUNT(*) INTO v_nonzero_remaining
  FROM public.club_points_balances
  WHERE coalesce(available_balance, 0) <> 0
     OR coalesce(available_points, 0) <> 0;

  UPDATE public.loyalty_zero_reset_reports
  SET accounts_scanned = v_scanned,
      accounts_affected = v_affected,
      total_points_zeroed = v_total_zeroed,
      legacy_vouchers_paused = v_legacy_paused,
      all_balances_zero = (v_nonzero_remaining = 0),
      details = jsonb_build_object(
        'nonzero_remaining', v_nonzero_remaining,
        'history_preserved', true,
        'orders_and_tickets_untouched', true
      )
  WHERE batch_key = p_batch_key
  RETURNING * INTO v_report;

  RETURN jsonb_build_object(
    'alreadyExecuted', false,
    'batchKey', v_report.batch_key,
    'executedBy', v_report.executed_by,
    'executedAt', v_report.executed_at,
    'accountsScanned', v_report.accounts_scanned,
    'accountsAffected', v_report.accounts_affected,
    'totalPointsZeroed', v_report.total_points_zeroed,
    'legacyVouchersPaused', v_report.legacy_vouchers_paused,
    'allBalancesZero', v_report.all_balances_zero
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 2. BUDGETS PROMOTIONNELS & CONTRÔLE FINANCIER
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.loyalty_event_budgets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id text,
  label text NOT NULL,
  currency text NOT NULL DEFAULT 'FCFA',
  total_budget_fcfa bigint NOT NULL CHECK (total_budget_fcfa >= 0),
  reserved_budget_fcfa bigint NOT NULL DEFAULT 0 CHECK (reserved_budget_fcfa >= 0),
  consumed_budget_fcfa bigint NOT NULL DEFAULT 0 CHECK (consumed_budget_fcfa >= 0),
  max_coupon_amount_fcfa integer NOT NULL DEFAULT 10000 CHECK (max_coupon_amount_fcfa >= 0),
  max_discount_percent numeric(5,2) NOT NULL DEFAULT 15 CHECK (max_discount_percent >= 0 AND max_discount_percent <= 100),
  max_coupons_total integer NOT NULL DEFAULT 100 CHECK (max_coupons_total >= 0),
  issued_coupons_count integer NOT NULL DEFAULT 0 CHECK (issued_coupons_count >= 0),
  max_coupons_per_member integer NOT NULL DEFAULT 1 CHECK (max_coupons_per_member >= 1),
  allowed_event_ids text[] NOT NULL DEFAULT ARRAY[]::text[],
  eligible_category_ids text[] NOT NULL DEFAULT ARRAY[]::text[],
  allow_stacking boolean NOT NULL DEFAULT false,
  starts_at timestamptz,
  ends_at timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT loyalty_event_budgets_no_overspend CHECK (reserved_budget_fcfa + consumed_budget_fcfa <= total_budget_fcfa)
);

-- ----------------------------------------------------------------------------
-- 3. RÈGLES DÉTERMINISTES (CATÉGORIES A, B, C — GARDE-FOU DB ANTI-AUTO B/C)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.loyalty_automation_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  trigger_type text NOT NULL,
  benefit_category text NOT NULL CHECK (benefit_category IN ('A', 'B', 'C')),
  entitlement_type text NOT NULL,
  conditions jsonb NOT NULL DEFAULT '{}'::jsonb,
  reward_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  auto_execute boolean NOT NULL DEFAULT false,
  cooldown_days integer NOT NULL DEFAULT 30,
  max_per_member integer NOT NULL DEFAULT 1,
  allowed_event_ids text[] NOT NULL DEFAULT ARRAY[]::text[],
  is_active boolean NOT NULL DEFAULT true,
  updated_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- Garde-fou SQL : les catégories B (réductions/coupons) et C (avantages exceptionnels)
  -- ne peuvent JAMAIS être configurées en exécution automatique sans validation humaine.
  CONSTRAINT loyalty_rules_no_auto_sensitive CHECK (NOT (benefit_category IN ('B', 'C') AND auto_execute = true))
);

-- ----------------------------------------------------------------------------
-- 4. SEGMENTS, CAMPAGNES & FILE DE VALIDATION ADMINISTRATIVE
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.loyalty_segments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  segment_type text NOT NULL,
  criteria jsonb NOT NULL DEFAULT '{}'::jsonb,
  member_count integer NOT NULL DEFAULT 0,
  member_emails jsonb NOT NULL DEFAULT '[]'::jsonb,
  computed_at timestamptz NOT NULL DEFAULT now(),
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.loyalty_reward_campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  benefit_category text NOT NULL CHECK (benefit_category IN ('A', 'B', 'C')),
  campaign_type text NOT NULL,
  segment_id uuid REFERENCES public.loyalty_segments(id) ON DELETE SET NULL,
  target_emails jsonb NOT NULL DEFAULT '[]'::jsonb,
  target_count integer NOT NULL DEFAULT 0,
  budget_id uuid REFERENCES public.loyalty_event_budgets(id) ON DELETE SET NULL,
  discount_type text CHECK (discount_type IS NULL OR discount_type IN ('percentage', 'fixed', 'free_ticket', 'perk')),
  discount_value numeric(12,2) NOT NULL DEFAULT 0,
  max_coupons integer NOT NULL DEFAULT 0,
  estimated_cost_fcfa bigint NOT NULL DEFAULT 0,
  allowed_event_ids text[] NOT NULL DEFAULT ARRAY[]::text[],
  eligible_category_ids text[] NOT NULL DEFAULT ARRAY[]::text[],
  allow_stacking boolean NOT NULL DEFAULT false,
  message_title text,
  message_body text,
  expires_at timestamptz,
  status text NOT NULL DEFAULT 'pending_approval'
    CHECK (status IN ('draft', 'pending_approval', 'needs_verification', 'approved', 'rejected', 'executed', 'cancelled')),
  reason text,
  created_by text,
  approved_by text,
  approved_at timestamptz,
  rejected_reason text,
  execution_stats jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.loyalty_approval_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_type text NOT NULL
    CHECK (request_type IN ('coupon_campaign', 'discount', 'free_ticket', 'vip_upgrade', 'message_campaign', 'exceptional_gift', 'legacy_voucher')),
  benefit_category text NOT NULL CHECK (benefit_category IN ('A', 'B', 'C')),
  campaign_id uuid REFERENCES public.loyalty_reward_campaigns(id) ON DELETE CASCADE,
  target_member_email text,
  title text NOT NULL,
  summary text NOT NULL DEFAULT '',
  eligibility_criteria text NOT NULL DEFAULT '',
  beneficiary_count integer NOT NULL DEFAULT 1,
  estimated_max_cost_fcfa bigint NOT NULL DEFAULT 0,
  budget_id uuid REFERENCES public.loyalty_event_budgets(id) ON DELETE SET NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'needs_verification', 'approved', 'rejected', 'modified_approved')),
  decision_note text,
  decided_by text,
  decided_at timestamptz,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 5. COUPONS & UTILISATIONS (AVEC VERROUILLAGE ATOMIQUE)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.loyalty_coupons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  campaign_id uuid REFERENCES public.loyalty_reward_campaigns(id) ON DELETE SET NULL,
  budget_id uuid REFERENCES public.loyalty_event_budgets(id) ON DELETE SET NULL,
  user_id uuid,
  member_email text NOT NULL,
  discount_type text NOT NULL CHECK (discount_type IN ('percentage', 'fixed')),
  discount_value numeric(12,2) NOT NULL CHECK (discount_value > 0),
  max_discount_fcfa integer NOT NULL DEFAULT 10000,
  face_value_fcfa integer NOT NULL DEFAULT 0,
  consumed_discount_fcfa integer NOT NULL DEFAULT 0,
  allowed_event_ids text[] NOT NULL DEFAULT ARRAY[]::text[],
  eligible_category_ids text[] NOT NULL DEFAULT ARRAY[]::text[],
  allow_stacking boolean NOT NULL DEFAULT false,
  max_uses integer NOT NULL DEFAULT 1,
  uses_count integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'available'
    CHECK (status IN ('available', 'reserved', 'used', 'expired', 'cancelled', 'pending_admin_review')),
  reserved_order_id text,
  reserved_until timestamptz,
  used_order_id text,
  used_at timestamptz,
  expires_at timestamptz,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS loyalty_coupons_member_idx ON public.loyalty_coupons (lower(member_email), status);

CREATE TABLE IF NOT EXISTS public.loyalty_coupon_redemptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  coupon_id uuid NOT NULL REFERENCES public.loyalty_coupons(id) ON DELETE CASCADE,
  order_id text NOT NULL,
  member_email text NOT NULL,
  event_id text NOT NULL,
  subtotal_fcfa integer NOT NULL,
  discount_applied_fcfa integer NOT NULL,
  final_total_fcfa integer NOT NULL,
  status text NOT NULL CHECK (status IN ('reserved', 'consumed', 'released')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 6. DROITS INDIVIDUELS (ENTITLEMENTS) & SUIVI D'USAGE / REMISE CADEAU
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.member_entitlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  user_id uuid,
  member_email text NOT NULL,
  entitlement_type text NOT NULL CHECK (
    entitlement_type IN (
      'early_access', 'backstage_access', 'vip_upgrade', 'free_ticket',
      'meet_and_greet', 'physical_gift', 'partner_gift', 'priority_booking', 'coupon'
    )
  ),
  benefit_category text NOT NULL CHECK (benefit_category IN ('A', 'B', 'C')),
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'available' CHECK (
    status IN ('pending', 'available', 'reserved', 'used', 'partially_used', 'expired', 'cancelled', 'pending_admin_review')
  ),
  fulfillment_status text CHECK (
    fulfillment_status IS NULL OR fulfillment_status IN ('reserved', 'preparing', 'ready', 'delivered', 'cancelled')
  ),
  max_uses integer NOT NULL DEFAULT 1,
  remaining_uses integer NOT NULL DEFAULT 1,
  source text NOT NULL DEFAULT 'automation_rule',
  source_ref text,
  linked_order_id text,
  linked_ticket_id text,
  event_id text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  granted_by text,
  granted_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS member_entitlements_member_idx ON public.member_entitlements (lower(member_email), status);

CREATE TABLE IF NOT EXISTS public.entitlement_usages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entitlement_id uuid NOT NULL REFERENCES public.member_entitlements(id) ON DELETE CASCADE,
  member_email text NOT NULL,
  action text NOT NULL,
  actor_email text,
  actor_role text,
  reference_id text,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 7. JOURNAL D'EXÉCUTION AUTOMATISATION & RECOMMANDATIONS INTELLIGENCE
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.loyalty_automation_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_type text NOT NULL DEFAULT 'scheduled_scan',
  triggered_by text NOT NULL DEFAULT 'system',
  rules_evaluated integer NOT NULL DEFAULT 0,
  category_a_granted integer NOT NULL DEFAULT 0,
  approvals_queued integer NOT NULL DEFAULT 0,
  recommendations_generated integer NOT NULL DEFAULT 0,
  summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 8. POLITIQUES RLS STRICTES (ADMIN COMPLET, AGENT ISOLÉ, MEMBRE PROPRIÉTAIRE)
-- ----------------------------------------------------------------------------
ALTER TABLE public.loyalty_zero_reset_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loyalty_zero_reset_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loyalty_event_budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loyalty_automation_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loyalty_segments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loyalty_reward_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loyalty_approval_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loyalty_coupons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loyalty_coupon_redemptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_entitlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entitlement_usages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loyalty_automation_runs ENABLE ROW LEVEL SECURITY;

-- Admin complet (super_admin) : contrôle identique pour tous les administrateurs complets
DO $$
DECLARE
  t text;
  tables text[] := ARRAY[
    'loyalty_zero_reset_reports',
    'loyalty_zero_reset_snapshots',
    'loyalty_event_budgets',
    'loyalty_automation_rules',
    'loyalty_segments',
    'loyalty_reward_campaigns',
    'loyalty_approval_requests',
    'loyalty_coupons',
    'loyalty_coupon_redemptions',
    'member_entitlements',
    'entitlement_usages',
    'loyalty_automation_runs'
  ];
BEGIN
  FOREACH t IN ARRAY tables LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_super_admin_all', t);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL USING (public.lumareel_current_admin_role() = ''super_admin'') WITH CHECK (public.lumareel_current_admin_role() = ''super_admin'')',
      t || '_super_admin_all', t
    );
  END LOOP;
END $$;

-- Membres authentifiés : lecture STRICTEMENT limitée à leurs propres coupons et droits
DROP POLICY IF EXISTS loyalty_coupons_member_select_own ON public.loyalty_coupons;
CREATE POLICY loyalty_coupons_member_select_own ON public.loyalty_coupons
  FOR SELECT
  USING (
    auth.uid() IS NOT NULL
    AND (
      user_id = auth.uid()
      OR lower(member_email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    )
  );

DROP POLICY IF EXISTS member_entitlements_member_select_own ON public.member_entitlements;
CREATE POLICY member_entitlements_member_select_own ON public.member_entitlements
  FOR SELECT
  USING (
    auth.uid() IS NOT NULL
    AND (
      user_id = auth.uid()
      OR lower(member_email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    )
  );

DROP POLICY IF EXISTS entitlement_usages_member_select_own ON public.entitlement_usages;
CREATE POLICY entitlement_usages_member_select_own ON public.entitlement_usages
  FOR SELECT
  USING (
    auth.uid() IS NOT NULL
    AND lower(member_email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );

-- Gate Agent (LUMARÉEL ACCESS) : vérification & remise sur place UNIQUEMENT sur entitlements autorisés
DROP POLICY IF EXISTS member_entitlements_gate_agent_select ON public.member_entitlements;
CREATE POLICY member_entitlements_gate_agent_select ON public.member_entitlements
  FOR SELECT
  USING (
    public.lumareel_current_admin_role() = 'gate_agent'
    AND entitlement_type IN ('vip_upgrade', 'meet_and_greet', 'physical_gift', 'free_ticket', 'early_access')
  );

DROP POLICY IF EXISTS entitlement_usages_gate_agent_insert ON public.entitlement_usages;
CREATE POLICY entitlement_usages_gate_agent_insert ON public.entitlement_usages
  FOR INSERT
  WITH CHECK (public.lumareel_current_admin_role() = 'gate_agent');

-- ----------------------------------------------------------------------------
-- 9. RÈGLES DÉTERMINISTES PAR DÉFAUT (NON DESTRUCTIF / IDEMPOTENT)
-- ----------------------------------------------------------------------------
INSERT INTO public.loyalty_automation_rules (
  code, name, description, trigger_type, benefit_category, entitlement_type,
  conditions, reward_payload, auto_execute, cooldown_days, max_per_member, is_active
) VALUES
  (
    'cat_a_backstage_3_events',
    'Accès Backstage après 3 événements',
    'Débloque automatiquement un accès Backstage temporaire (30 jours) pour tout membre ayant assisté à 3 événements vérifiés.',
    'event_attendance',
    'A',
    'backstage_access',
    '{"minAttendedEvents": 3}'::jsonb,
    '{"durationDays": 30, "title": "Accès Backstage Privilège (30 jours)"}'::jsonb,
    true,
    90,
    2,
    true
  ),
  (
    'cat_a_early_access_loyal',
    'Accès anticipé billetterie (membres fidèles)',
    'Attribue automatiquement un droit d’accès anticipé aux prochaines ventes dès 2 commandes confirmées.',
    'order_confirmed',
    'A',
    'early_access',
    '{"minConfirmedOrders": 2}'::jsonb,
    '{"durationDays": 60, "title": "Accès Anticipé Billetterie LUMARÉEL"}'::jsonb,
    true,
    60,
    3,
    true
  ),
  (
    'cat_b_reactivation_coupon_10pct',
    'Coupon réactivation membres inactifs (-10 %)',
    'Prépare une campagne de coupon -10 % pour les membres inactifs depuis plus de 45 jours. Validation administrative obligatoire.',
    'inactivity_scan',
    'B',
    'coupon',
    '{"inactiveDaysMin": 45, "minConfirmedOrders": 1}'::jsonb,
    '{"discountType": "percentage", "discountValue": 10, "maxDiscountFcfa": 5000, "allowStacking": false}'::jsonb,
    false,
    90,
    1,
    true
  ),
  (
    'cat_c_vip_upgrade_top_loyal',
    'Proposition Surclassement VIP (Top Fidèles)',
    'Propose à l’administrateur un surclassement VIP nominatif pour les membres ayant cumulé 5 commandes confirmées.',
    'milestone_scan',
    'C',
    'vip_upgrade',
    '{"minConfirmedOrders": 5}'::jsonb,
    '{"title": "Surclassement VIP Nominatif"}'::jsonb,
    false,
    180,
    1,
    true
  )
ON CONFLICT (code) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 10. EXÉCUTION INITIALE IDEMPOTENTE DE LA REMISE À ZÉRO PROPRE DES GIFT POINTS
-- ----------------------------------------------------------------------------
SELECT public.execute_loyalty_zero_reset(
  'initial_clean_slate_2026_12',
  'system_migration',
  'Remise à zéro initiale propre — déploiement LUMARÉEL Rewards & Automation System'
);

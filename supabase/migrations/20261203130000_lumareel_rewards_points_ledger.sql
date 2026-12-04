-- ============================================================================
-- LUMARÉEL REWARDS & GIFT POINTS — POINTS LEDGER, BARÈME OFFICIEL,
-- CATALOGUE REWARDS, FLASH REWARDS (MODE A & B), PARRAINAGE & SÉCURITÉ RLS
-- Date : 2026-12-03
-- ============================================================================
-- Migration 100% additive, idempotente et non destructive :
-- - Conserve intégralement les soldes et historiques existants.
-- - Met en place le registre immuable POINTS LEDGER avec clé d'idempotence unique.
-- - Maintient un solde matérialisé synchronisé atomiquement et réconciliable.
-- - Corrige les triggers en double / valeurs codées en dur et ajoute les
--   contre-passations (reversal) automatiques en cas de remboursement.
-- - Verrouille strictement les politiques RLS (aucune auto-attribution client).
-- ============================================================================

-- 0. PRÉREQUIS SÉCURISÉS (rend la migration 100% autonome et idempotente)
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM public;
GRANT USAGE ON SCHEMA private TO anon, authenticated;

CREATE TABLE IF NOT EXISTS public.club_point_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  points integer NOT NULL CHECK (points <> 0),
  reason text NOT NULL DEFAULT '',
  source text NOT NULL DEFAULT 'system',
  reference_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 1. POINTS LEDGER : enrichissement non destructif de public.club_point_transactions
ALTER TABLE public.club_point_transactions
  ADD COLUMN IF NOT EXISTS transaction_type text NOT NULL DEFAULT 'credit',
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'confirmed',
  ADD COLUMN IF NOT EXISTS metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS action_type text,
  ADD COLUMN IF NOT EXISTS idempotency_key text,
  ADD COLUMN IF NOT EXISTS description text,
  ADD COLUMN IF NOT EXISTS validated_at timestamptz,
  ADD COLUMN IF NOT EXISTS created_by text NOT NULL DEFAULT 'system',
  ADD COLUMN IF NOT EXISTS reverses_transaction_id uuid REFERENCES public.club_point_transactions(id) ON DELETE RESTRICT;

-- Contrainte sur status (pending, confirmed, cancelled)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'club_point_transactions_status_check'
       AND conrelid = 'public.club_point_transactions'::regclass
  ) THEN
    ALTER TABLE public.club_point_transactions
      ADD CONSTRAINT club_point_transactions_status_check
      CHECK (status IN ('pending', 'confirmed', 'cancelled'));
  END IF;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Étendre transaction_type pour supporter le modèle canonique (credit, debit, reversal, adjustment)
-- tout en conservant la compatibilité ascendante avec les lignes historiques (earn, redeem, bonus).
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

-- Compléter les champs canoniques sur les lignes historiques sans altérer les montants
UPDATE public.club_point_transactions
   SET action_type = COALESCE(action_type, source),
       description = COALESCE(description, reason),
       validated_at = COALESCE(validated_at, created_at)
 WHERE action_type IS NULL OR description IS NULL OR validated_at IS NULL;

-- Index d'idempotence strict global (une opération = une seule récompense possible)
CREATE UNIQUE INDEX IF NOT EXISTS club_point_transactions_idempotency_key_uidx
  ON public.club_point_transactions (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS club_point_transactions_action_created_idx
  ON public.club_point_transactions (action_type, created_at DESC);

CREATE INDEX IF NOT EXISTS club_point_transactions_status_idx
  ON public.club_point_transactions (user_id, status, created_at DESC);

-- 2. SOLDE MATÉRIALISÉ ATOMIQUE & RÉCONCILIABLE (public.club_points_balances)
CREATE TABLE IF NOT EXISTS public.club_points_balances (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  available_balance integer NOT NULL DEFAULT 0 CHECK (available_balance >= 0),
  total_credited integer NOT NULL DEFAULT 0 CHECK (total_credited >= 0),
  total_debited integer NOT NULL DEFAULT 0 CHECK (total_debited >= 0),
  transactions_count integer NOT NULL DEFAULT 0 CHECK (transactions_count >= 0),
  last_transaction_id uuid REFERENCES public.club_point_transactions(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Fonction de réconciliation exacte d'un utilisateur depuis le registre immuable
CREATE OR REPLACE FUNCTION public.reconcile_club_points_balance(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_credited integer := 0;
  v_debited integer := 0;
  v_net integer := 0;
  v_count integer := 0;
  v_last_tx uuid := NULL;
  v_prev_balance integer := 0;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'USER_ID_REQUIRED';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('balance:' || p_user_id::text));

  SELECT COALESCE(available_balance, 0)
    INTO v_prev_balance
    FROM public.club_points_balances
   WHERE user_id = p_user_id;

  SELECT
    COALESCE(SUM(CASE WHEN points > 0 THEN points ELSE 0 END), 0)::integer,
    COALESCE(SUM(CASE WHEN points < 0 THEN ABS(points) ELSE 0 END), 0)::integer,
    COALESCE(SUM(points), 0)::integer,
    COUNT(*)::integer
    INTO v_credited, v_debited, v_net, v_count
    FROM public.club_point_transactions
   WHERE user_id = p_user_id
     AND status = 'confirmed';

  SELECT id
    INTO v_last_tx
    FROM public.club_point_transactions
   WHERE user_id = p_user_id
     AND status = 'confirmed'
   ORDER BY created_at DESC, id DESC
   LIMIT 1;

  INSERT INTO public.club_points_balances (
    user_id, available_balance, total_credited, total_debited, transactions_count, last_transaction_id, updated_at
  )
  VALUES (
    p_user_id, GREATEST(0, v_net), v_credited, v_debited, v_count, v_last_tx, now()
  )
  ON CONFLICT (user_id) DO UPDATE
  SET available_balance = GREATEST(0, EXCLUDED.available_balance),
      total_credited = EXCLUDED.total_credited,
      total_debited = EXCLUDED.total_debited,
      transactions_count = EXCLUDED.transactions_count,
      last_transaction_id = EXCLUDED.last_transaction_id,
      updated_at = now();

  RETURN jsonb_build_object(
    'user_id', p_user_id,
    'previous_balance', COALESCE(v_prev_balance, 0),
    'reconciled_balance', GREATEST(0, v_net),
    'total_credited', v_credited,
    'total_debited', v_debited,
    'transactions_count', v_count,
    'drift_detected', (COALESCE(v_prev_balance, 0) <> GREATEST(0, v_net))
  );
END;
$$;

REVOKE ALL ON FUNCTION public.reconcile_club_points_balance(uuid) FROM PUBLIC, anon, authenticated;

-- Trigger de maintien atomique du solde matérialisé à chaque écriture confirmée
CREATE OR REPLACE FUNCTION private.sync_club_points_balance_trigger()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.status = 'confirmed' THEN
    PERFORM public.reconcile_club_points_balance(NEW.user_id);
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.sync_club_points_balance_trigger() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_sync_club_points_balance ON public.club_point_transactions;
CREATE TRIGGER trg_sync_club_points_balance
  AFTER INSERT OR UPDATE OF status ON public.club_point_transactions
  FOR EACH ROW
  EXECUTE FUNCTION private.sync_club_points_balance_trigger();

-- Immutabilité du registre : aucune suppression ni altération silencieuse des écritures
CREATE OR REPLACE FUNCTION private.enforce_ledger_immutability()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'LEDGER_IMMUTABLE: Les transactions du registre Gift Points ne peuvent pas être supprimées. Créez une régularisation (reversal/adjustment).';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.user_id <> OLD.user_id
       OR NEW.points <> OLD.points
       OR NEW.transaction_type <> OLD.transaction_type
       OR COALESCE(NEW.idempotency_key, '') <> COALESCE(OLD.idempotency_key, '') THEN
      RAISE EXCEPTION 'LEDGER_IMMUTABLE: Les montants et clés d’idempotence du registre ne peuvent pas être modifiés.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.enforce_ledger_immutability() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_enforce_ledger_immutability ON public.club_point_transactions;
CREATE TRIGGER trg_enforce_ledger_immutability
  BEFORE UPDATE OR DELETE ON public.club_point_transactions
  FOR EACH ROW
  EXECUTE FUNCTION private.enforce_ledger_immutability();

-- Backfill non destructif des soldes matérialisés pour tous les membres existants
INSERT INTO public.club_points_balances (user_id, available_balance, total_credited, total_debited, transactions_count, updated_at)
SELECT
  t.user_id,
  GREATEST(0, COALESCE(SUM(t.points), 0))::integer AS available_balance,
  COALESCE(SUM(CASE WHEN t.points > 0 THEN t.points ELSE 0 END), 0)::integer AS total_credited,
  COALESCE(SUM(CASE WHEN t.points < 0 THEN ABS(t.points) ELSE 0 END), 0)::integer AS total_debited,
  COUNT(*)::integer AS transactions_count,
  now()
FROM public.club_point_transactions t
WHERE t.status = 'confirmed'
GROUP BY t.user_id
ON CONFLICT (user_id) DO UPDATE
SET available_balance = EXCLUDED.available_balance,
    total_credited = EXCLUDED.total_credited,
    total_debited = EXCLUDED.total_debited,
    transactions_count = EXCLUDED.transactions_count,
    updated_at = now();

-- 3. POLITIQUE DES POINTS CONFIGURABLE (PHASE 9)
CREATE TABLE IF NOT EXISTS public.loyalty_policy_settings (
  key text PRIMARY KEY DEFAULT 'default',
  points_expire boolean NOT NULL DEFAULT false,
  expiration_days integer,
  cash_convertible boolean NOT NULL DEFAULT false,
  transferable boolean NOT NULL DEFAULT false,
  auto_reverse_on_refund boolean NOT NULL DEFAULT true,
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.loyalty_policy_settings (key, points_expire, cash_convertible, transferable, auto_reverse_on_refund)
VALUES ('default', false, false, false, true)
ON CONFLICT (key) DO NOTHING;

-- 4. BARÈME OFFICIEL CONFIGURABLE DES RÉCOMPENSES (PHASE 3)
CREATE TABLE IF NOT EXISTS public.loyalty_rules (
  key text PRIMARY KEY,
  label text NOT NULL,
  description text NOT NULL DEFAULT '',
  points integer NOT NULL CHECK (points >= 0),
  validation_trigger text NOT NULL DEFAULT 'completed_order',
  max_per_user integer,
  is_active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.loyalty_rules
  ADD COLUMN IF NOT EXISTS daily_limit integer,
  ADD COLUMN IF NOT EXISTS starts_at timestamptz,
  ADD COLUMN IF NOT EXISTS ends_at timestamptz,
  ADD COLUMN IF NOT EXISTS conditions text NOT NULL DEFAULT '';

INSERT INTO public.loyalty_rules (key, label, description, points, validation_trigger, max_per_user, daily_limit, is_active, conditions)
VALUES
  ('account_verified', 'Création et vérification du compte', 'Crédité une seule fois après vérification effective de l’adresse e-mail.', 50, 'email_verified', 1, 1, true, 'Une seule fois par compte vérifié.'),
  ('profile_completed', 'Profil complété à 100 %', 'Crédité une seule fois lorsque toutes les informations du profil membre sont renseignées.', 25, 'profile_100_percent', 1, 1, true, 'Nom, téléphone, ville et bio renseignés.'),
  ('first_ticket_purchase', 'Premier achat de billet confirmé', 'Crédité automatiquement après confirmation serveur du premier paiement billet.', 100, 'first_paid_order', 1, 1, true, 'Paiement confirmé côté serveur uniquement.'),
  ('additional_ticket_purchase', 'Achat supplémentaire de billet', 'Crédité après confirmation serveur de chaque commande billet suivante.', 20, 'completed_order', NULL, 5, true, 'Paiement confirmé ; limité à 5 commandes récompensées par jour.'),
  ('event_attendance', 'Présence confirmée à un événement', 'Crédité lors de la validation réelle du billet QR à l’entrée de l’événement.', 75, 'ticket_checkin', NULL, 3, true, 'Scan d’entrée validé par un agent LUMARÉEL ACCESS.'),
  ('official_poll', 'Participation à un sondage officiel', 'Crédité une seule fois par sondage officiel publié par LUMARÉEL.', 10, 'official_poll_vote', NULL, 3, true, 'Une participation récompensée par sondage.'),
  ('artist_suggestion_approved', 'Suggestion d’un artiste retenue', 'Crédité lorsque l’administration retient une suggestion d’artiste soumise par le membre.', 50, 'suggestion_selected', 10, 2, true, 'Validation administrative requise.'),
  ('referral_referrer', 'Parrainage validé (Parrain)', 'Crédité au parrain dès le premier achat payé et confirmé de son filleul.', 150, 'first_paid_order_or_card', 50, 5, true, 'Auto-parrainage bloqué ; 1 récompense par filleul converti.'),
  ('referral_referee', 'Bienvenue parrainage (Filleul)', 'Crédité au filleul dès confirmation de son premier achat qualifiant.', 50, 'first_paid_order_or_card', 1, 1, true, 'Valable une seule fois au premier achat confirmé.'),
  ('black_card_purchase', 'Achat d’une LUMARÉEL Black Card', 'Crédité automatiquement à l’activation d’une LUMARÉEL Black Card payée.', 300, 'black_card_active', 1, 1, true, 'Activation confirmée après paiement.'),
  ('community_participation', 'Participation communautaire validée', 'Crédité après validation d’une participation communautaire officielle.', 20, 'community_validated', NULL, 3, true, 'Validation serveur ou administrative requise.')
ON CONFLICT (key) DO UPDATE
SET label = EXCLUDED.label,
    description = EXCLUDED.description,
    points = EXCLUDED.points,
    validation_trigger = EXCLUDED.validation_trigger,
    max_per_user = EXCLUDED.max_per_user,
    daily_limit = EXCLUDED.daily_limit,
    conditions = EXCLUDED.conditions,
    updated_at = now();

-- Supprimer l'ancienne contrainte figée reward_points = 500 sur club_referrals
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'club_referrals_reward_points_check'
       AND conrelid = 'public.club_referrals'::regclass
  ) THEN
    ALTER TABLE public.club_referrals DROP CONSTRAINT club_referrals_reward_points_check;
  END IF;
  ALTER TABLE public.club_referrals
    ADD CONSTRAINT club_referrals_reward_points_check CHECK (reward_points >= 0);
EXCEPTION WHEN undefined_table OR duplicate_object THEN NULL;
END $$;

-- 5. FONCTION CENTRALE ATOMIQUE & IDEMPOTENTE D'ÉCRITURE AU REGISTRE (POINTS LEDGER)
CREATE OR REPLACE FUNCTION private.post_points_ledger_entry(
  p_user_id uuid,
  p_transaction_type text,
  p_action_type text,
  p_points integer,
  p_reference_id text,
  p_idempotency_key text,
  p_description text,
  p_created_by text DEFAULT 'system',
  p_metadata jsonb DEFAULT '{}'::jsonb,
  p_reverses_tx_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_existing public.club_point_transactions%rowtype;
  v_balance integer := 0;
  v_signed_points integer;
  v_tx_id uuid;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'USER_ID_REQUIRED';
  END IF;
  IF p_points IS NULL OR p_points = 0 THEN
    RAISE EXCEPTION 'POINTS_NON_ZERO_REQUIRED';
  END IF;
  IF p_idempotency_key IS NULL OR length(trim(p_idempotency_key)) < 3 THEN
    RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED';
  END IF;

  -- Verrou transactionnel par utilisateur (évite toute double attribution ou double dépense concurrente)
  PERFORM pg_advisory_xact_lock(hashtext('ledger:' || p_user_id::text));

  -- Vérification stricte d'idempotence
  SELECT * INTO v_existing
    FROM public.club_point_transactions
   WHERE idempotency_key = trim(p_idempotency_key)
   LIMIT 1;

  IF FOUND THEN
    SELECT COALESCE(available_balance, 0) INTO v_balance
      FROM public.club_points_balances WHERE user_id = p_user_id;
    RETURN jsonb_build_object(
      'created', false,
      'duplicate', true,
      'transaction_id', v_existing.id,
      'balance', COALESCE(v_balance, 0)
    );
  END IF;

  IF p_transaction_type = 'debit' THEN
    v_signed_points := -ABS(p_points);
  ELSIF p_transaction_type = 'credit' THEN
    v_signed_points := ABS(p_points);
  ELSE
    v_signed_points := p_points;
  END IF;

  SELECT COALESCE(SUM(points), 0)::integer INTO v_balance
    FROM public.club_point_transactions
   WHERE user_id = p_user_id AND status = 'confirmed';

  IF v_signed_points < 0 AND (v_balance + v_signed_points) < 0 AND p_transaction_type = 'debit' THEN
    RAISE EXCEPTION 'INSUFFICIENT_POINTS' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.club_point_transactions (
    user_id, points, reason, description, source, action_type, reference_id,
    idempotency_key, transaction_type, status, validated_at, created_by, metadata, reverses_transaction_id
  )
  VALUES (
    p_user_id,
    v_signed_points,
    COALESCE(NULLIF(trim(p_description), ''), p_action_type),
    COALESCE(NULLIF(trim(p_description), ''), p_action_type),
    p_action_type,
    p_action_type,
    p_reference_id,
    trim(p_idempotency_key),
    p_transaction_type,
    'confirmed',
    now(),
    COALESCE(NULLIF(trim(p_created_by), ''), 'system'),
    COALESCE(p_metadata, '{}'::jsonb),
    p_reverses_tx_id
  )
  RETURNING id INTO v_tx_id;

  SELECT COALESCE(available_balance, 0) INTO v_balance
    FROM public.club_points_balances WHERE user_id = p_user_id;

  RETURN jsonb_build_object(
    'created', true,
    'duplicate', false,
    'transaction_id', v_tx_id,
    'points', v_signed_points,
    'balance', COALESCE(v_balance, 0)
  );
END;
$$;

REVOKE ALL ON FUNCTION private.post_points_ledger_entry(uuid, text, text, integer, text, text, text, text, jsonb, uuid) FROM PUBLIC, anon, authenticated;

-- 6. CORRECTION DES TRIGGERS D'ATTRIBUTION AUTOMATIQUE (IDEMPOTENTS + BARÈME DYNAMIQUE + REMBOURSEMENTS)
CREATE OR REPLACE FUNCTION private.award_club_ticket_purchase_points()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  member_id uuid;
  prior_paid_orders integer := 0;
  rule_key text;
  rule_pts integer := 0;
  rule_daily_limit integer;
  today_count integer := 0;
  orig_tx public.club_point_transactions%rowtype;
BEGIN
  SELECT u.id INTO member_id
    FROM auth.users u
   WHERE u.id::text = COALESCE(NEW.customer_id, '')
      OR lower(u.email) = lower(COALESCE(NEW.customer_email, ''))
   LIMIT 1;
  IF member_id IS NULL THEN
    RETURN NEW;
  END IF;

  -- Cas 1 : Remboursement ou annulation -> contre-passation (reversal) traçable
  IF COALESCE(NEW.payment_status, '') IN ('refunded', 'cancelled') THEN
    SELECT * INTO orig_tx
      FROM public.club_point_transactions
     WHERE user_id = member_id
       AND idempotency_key = 'ticket_purchase:' || NEW.id::text
       AND points > 0
       AND status = 'confirmed'
     LIMIT 1;

    IF FOUND THEN
      PERFORM private.post_points_ledger_entry(
        member_id,
        'reversal',
        'ticket_refund_reversal',
        -ABS(orig_tx.points),
        NEW.id::text,
        'ticket_refund_reversal:' || NEW.id::text,
        'Régularisation automatique suite à remboursement commande #' || COALESCE(NEW.reference, NEW.id::text),
        'system:refund_trigger',
        jsonb_build_object('order_id', NEW.id, 'reversed_tx_id', orig_tx.id),
        orig_tx.id
      );
    END IF;
    RETURN NEW;
  END IF;

  -- Cas 2 : Paiement strictement confirmé (jamais avant confirmation effective)
  IF COALESCE(NEW.payment_status, '') <> 'completed' THEN
    RETURN NEW;
  END IF;

  SELECT COUNT(*)::integer INTO prior_paid_orders
    FROM public.orders o
   WHERE o.id <> NEW.id
     AND o.payment_status = 'completed'
     AND (o.customer_id = member_id::text OR lower(COALESCE(o.customer_email, '')) = lower(COALESCE(NEW.customer_email, '')));

  IF prior_paid_orders = 0 THEN
    rule_key := 'first_ticket_purchase';
  ELSE
    rule_key := 'additional_ticket_purchase';
  END IF;

  SELECT points, daily_limit INTO rule_pts, rule_daily_limit
    FROM public.loyalty_rules
   WHERE key = rule_key
     AND is_active = true
     AND (starts_at IS NULL OR starts_at <= now())
     AND (ends_at IS NULL OR ends_at > now());

  IF COALESCE(rule_pts, 0) <= 0 THEN
    RETURN NEW;
  END IF;

  IF rule_daily_limit IS NOT NULL THEN
    SELECT COUNT(*)::integer INTO today_count
      FROM public.club_point_transactions
     WHERE user_id = member_id
       AND action_type = rule_key
       AND created_at >= date_trunc('day', now());
    IF today_count >= rule_daily_limit THEN
      RETURN NEW;
    END IF;
  END IF;

  PERFORM private.post_points_ledger_entry(
    member_id,
    'credit',
    rule_key,
    rule_pts,
    NEW.id::text,
    'ticket_purchase:' || NEW.id::text,
    CASE WHEN rule_key = 'first_ticket_purchase'
      THEN 'Premier achat de billet confirmé'
      ELSE 'Achat de billet confirmé'
    END,
    'system:order_trigger',
    jsonb_build_object('order_id', NEW.id, 'rule_key', rule_key)
  );

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.award_club_attendance_points()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  member_id uuid;
  rule_pts integer := 0;
BEGIN
  IF COALESCE(NEW.status, '') <> 'used' OR NEW.checked_in_at IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND COALESCE(OLD.status, '') = 'used' AND OLD.checked_in_at IS NOT NULL THEN
    RETURN NEW;
  END IF;

  SELECT u.id INTO member_id
    FROM auth.users u
   WHERE lower(u.email) = lower(COALESCE(NEW.holder_email, ''))
      OR EXISTS (
        SELECT 1 FROM public.orders o
         WHERE o.id = NEW.order_id
           AND o.payment_status = 'completed'
           AND (o.customer_id = u.id::text OR lower(o.customer_email) = lower(u.email))
      )
   LIMIT 1;
  IF member_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT points INTO rule_pts
    FROM public.loyalty_rules
   WHERE key = 'event_attendance'
     AND is_active = true
     AND (starts_at IS NULL OR starts_at <= now())
     AND (ends_at IS NULL OR ends_at > now());

  IF COALESCE(rule_pts, 0) > 0 THEN
    PERFORM private.post_points_ledger_entry(
      member_id,
      'credit',
      'event_attendance',
      rule_pts,
      NEW.id::text,
      'event_attendance:' || NEW.id::text,
      'Présence confirmée au contrôle QR',
      'system:checkin_trigger',
      jsonb_build_object('ticket_id', NEW.id, 'event_id', NEW.event_id)
    );
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.award_club_card_subscription_points()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  rule_pts integer := 0;
BEGIN
  IF NEW.card_status <> 'active' THEN
    RETURN NEW;
  END IF;

  SELECT points INTO rule_pts
    FROM public.loyalty_rules
   WHERE key = 'black_card_purchase'
     AND is_active = true
     AND (starts_at IS NULL OR starts_at <= now())
     AND (ends_at IS NULL OR ends_at > now());

  IF COALESCE(rule_pts, 0) > 0 THEN
    PERFORM private.post_points_ledger_entry(
      NEW.user_id,
      'credit',
      'black_card_purchase',
      rule_pts,
      NEW.id::text,
      'black_card_purchase:' || NEW.id::text,
      'Achat et activation LUMARÉEL Black Card',
      'system:card_trigger',
      jsonb_build_object('card_id', NEW.id)
    );
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.award_club_referral_on_paid_order()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  referral_row public.club_referrals%rowtype;
  referrer_pts integer := 150;
  referee_pts integer := 50;
  max_refs integer := 50;
  validated_count integer := 0;
BEGIN
  IF COALESCE(NEW.payment_status, '') <> 'completed' THEN
    RETURN NEW;
  END IF;

  SELECT points, COALESCE(max_per_user, 50) INTO referrer_pts, max_refs
    FROM public.loyalty_rules WHERE key = 'referral_referrer' AND is_active = true;

  SELECT points INTO referee_pts
    FROM public.loyalty_rules WHERE key = 'referral_referee' AND is_active = true;

  UPDATE public.club_referrals r
     SET status = 'validated',
         qualifying_order_id = NEW.id::text,
         validated_at = now(),
         reward_points = COALESCE(referrer_pts, 150)
   WHERE r.status = 'pending'
     AND r.qualifying_order_id IS NULL
     AND r.referrer_user_id <> r.referred_user_id
     AND (
       r.referred_user_id::text = COALESCE(NEW.customer_id, '')
       OR EXISTS (
         SELECT 1 FROM auth.users u
          WHERE u.id = r.referred_user_id
            AND lower(u.email) = lower(COALESCE(NEW.customer_email, ''))
       )
     )
   RETURNING * INTO referral_row;

  IF FOUND THEN
    SELECT COUNT(*)::integer INTO validated_count
      FROM public.club_referrals
     WHERE referrer_user_id = referral_row.referrer_user_id
       AND status = 'validated';

    IF validated_count <= COALESCE(max_refs, 50) AND COALESCE(referrer_pts, 0) > 0 THEN
      PERFORM private.post_points_ledger_entry(
        referral_row.referrer_user_id,
        'credit',
        'referral_referrer',
        referrer_pts,
        referral_row.id::text,
        'referral_referrer:' || referral_row.id::text,
        'Parrainage validé après premier achat confirmé',
        'system:referral_trigger',
        jsonb_build_object('referral_id', referral_row.id, 'order_id', NEW.id)
      );
    END IF;

    IF COALESCE(referee_pts, 0) > 0 THEN
      PERFORM private.post_points_ledger_entry(
        referral_row.referred_user_id,
        'credit',
        'referral_referee',
        referee_pts,
        referral_row.id::text,
        'referral_referee:' || referral_row.id::text,
        'Bonus de bienvenue parrainage validé',
        'system:referral_trigger',
        jsonb_build_object('referral_id', referral_row.id, 'order_id', NEW.id)
      );
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- Trigger pour récompenser automatiquement une suggestion d'artiste retenue
CREATE OR REPLACE FUNCTION private.award_club_suggestion_approved_points()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  rule_pts integer := 0;
BEGIN
  IF NEW.status NOT IN ('selected', 'realized') THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status IN ('selected', 'realized') THEN
    RETURN NEW;
  END IF;

  SELECT points INTO rule_pts
    FROM public.loyalty_rules
   WHERE key = 'artist_suggestion_approved' AND is_active = true;

  IF COALESCE(rule_pts, 0) > 0 THEN
    PERFORM private.post_points_ledger_entry(
      NEW.user_id,
      'credit',
      'artist_suggestion_approved',
      rule_pts,
      NEW.id::text,
      'suggestion_approved:' || NEW.id::text,
      'Suggestion d’artiste retenue : ' || NEW.title,
      'system:suggestion_trigger',
      jsonb_build_object('suggestion_id', NEW.id)
    );
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.award_club_suggestion_approved_points() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF to_regclass('public.club_suggestions') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS club_award_suggestion_approved ON public.club_suggestions;
    CREATE TRIGGER club_award_suggestion_approved
      AFTER INSERT OR UPDATE OF status ON public.club_suggestions
      FOR EACH ROW
      EXECUTE FUNCTION private.award_club_suggestion_approved_points();
  END IF;
END $$;

-- 7. CATALOGUE OFFICIEL REWARDS (PHASE 5)
CREATE TABLE IF NOT EXISTS public.loyalty_rewards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  benefit_label text NOT NULL DEFAULT '',
  points_cost integer NOT NULL CHECK (points_cost > 0),
  stock_limit integer,
  redeemed_count integer NOT NULL DEFAULT 0,
  cover_url text,
  conditions text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.loyalty_reward_redemptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reward_id uuid NOT NULL REFERENCES public.loyalty_rewards(id) ON DELETE RESTRICT,
  points_spent integer NOT NULL CHECK (points_spent > 0),
  voucher_code text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'used', 'cancelled')),
  transaction_id uuid REFERENCES public.club_point_transactions(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS loyalty_redemptions_user_idx
  ON public.loyalty_reward_redemptions (user_id, created_at DESC);

ALTER TABLE public.loyalty_rewards
  ADD COLUMN IF NOT EXISTS code text,
  ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'privilege',
  ADD COLUMN IF NOT EXISTS eligibility_conditions text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS delivery_instructions text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS max_per_user integer,
  ADD COLUMN IF NOT EXISTS starts_at timestamptz,
  ADD COLUMN IF NOT EXISTS ends_at timestamptz,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'published',
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE UNIQUE INDEX IF NOT EXISTS loyalty_rewards_code_uidx
  ON public.loyalty_rewards (code)
  WHERE code IS NOT NULL;

INSERT INTO public.loyalty_rewards (
  code, title, description, benefit_label, category, points_cost, stock_limit,
  conditions, eligibility_conditions, delivery_instructions, max_per_user, is_active, status, sort_order
)
VALUES
  (
    'early_access_sales',
    'Accès anticipé aux ventes',
    'Ouvrez la billetterie avant le grand public avec un code prioritaire dédié sur le prochain concert LUMARÉEL.',
    'Prévente 48h prioritaire',
    'ticketing',
    300,
    200,
    'Valable sur la prochaine ouverture de billetterie officielle.',
    'Compte vérifié requis.',
    'Code personnel délivré immédiatement dans votre espace Rewards.',
    4,
    true,
    'published',
    10
  ),
  (
    'backstage_pass_single',
    'Accès Backstage ponctuel',
    'Accès privilégié aux coulisses et à la zone backstage officielle lors d’un événement LUMARÉEL.',
    'Pass Backstage 1 soirée',
    'backstage',
    500,
    50,
    'Valable sur présentation du code privilège et d’un billet confirmé pour l’événement.',
    'Billet confirmé requis pour le concert choisi.',
    'Validation nominative 48h avant l’événement par l’équipe LUMARÉEL.',
    2,
    true,
    'published',
    20
  ),
  (
    'vip_upgrade',
    'Surclassement VIP',
    'Passez de votre catégorie initiale à l’espace VIP surélevé avec coupe-file officiel.',
    'Upgrade catégorie VIP',
    'vip',
    1000,
    40,
    'Sous réserve de disponibilité VIP sur la date sélectionnée.',
    'Détenteur d’un billet standard confirmé.',
    'Présentation du code privilège au guichet VIP officiel.',
    2,
    true,
    'published',
    30
  ),
  (
    'surprise_box',
    'Coffret surprise',
    'Édition collector LUMARÉEL composée de pièces exclusives et d’attentions signées.',
    'Édition collector limitée',
    'gift',
    1500,
    30,
    'Quantités limitées par saison.',
    'Adresse de livraison ou retrait en point LUMARÉEL.',
    'Remise en main propre sur événement ou livraison programmée.',
    2,
    true,
    'published',
    40
  ),
  (
    'meet_and_greet',
    'Expérience Meet & Greet',
    'Rencontre privée encadrée avec l’artiste et photo souvenir officielle.',
    'Rencontre artiste privée',
    'experience',
    3000,
    15,
    'Dates éligibles communiquées par l’équipe production.',
    'Compte membre vérifié et billet confirmé.',
    'Convocation officielle envoyée 72h avant l’événement.',
    1,
    true,
    'published',
    50
  )
ON CONFLICT (code) WHERE code IS NOT NULL DO NOTHING;

-- Mise à niveau atomique & idempotente de loyalty_redeem_reward
CREATE OR REPLACE FUNCTION public.loyalty_redeem_reward(p_reward_id uuid, p_idempotency_key text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  actor uuid := auth.uid();
  r public.loyalty_rewards%rowtype;
  current_balance integer := 0;
  user_redeem_count integer := 0;
  tx_res jsonb;
  redemption_id uuid;
  v_code text;
  v_idem text;
BEGIN
  IF actor IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '28000';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('ledger:' || actor::text));

  SELECT * INTO r
    FROM public.loyalty_rewards
   WHERE id = p_reward_id
     AND is_active = true
     AND deleted_at IS NULL
     AND COALESCE(status, 'published') = 'published'
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'REWARD_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  IF r.starts_at IS NOT NULL AND r.starts_at > now() THEN
    RAISE EXCEPTION 'REWARD_NOT_STARTED' USING ERRCODE = '22023';
  END IF;
  IF r.ends_at IS NOT NULL AND r.ends_at < now() THEN
    RAISE EXCEPTION 'REWARD_EXPIRED' USING ERRCODE = '22023';
  END IF;
  IF r.stock_limit IS NOT NULL AND r.redeemed_count >= r.stock_limit THEN
    RAISE EXCEPTION 'REWARD_OUT_OF_STOCK' USING ERRCODE = '22023';
  END IF;

  IF r.max_per_user IS NOT NULL THEN
    SELECT COUNT(*)::integer INTO user_redeem_count
      FROM public.loyalty_reward_redemptions
     WHERE user_id = actor AND reward_id = r.id AND status <> 'cancelled';
    IF user_redeem_count >= r.max_per_user THEN
      RAISE EXCEPTION 'REWARD_USER_LIMIT_REACHED' USING ERRCODE = '22023';
    END IF;
  END IF;

  SELECT COALESCE(SUM(points), 0)::integer INTO current_balance
    FROM public.club_point_transactions
   WHERE user_id = actor AND status = 'confirmed';

  IF current_balance < r.points_cost THEN
    RAISE EXCEPTION 'INSUFFICIENT_POINTS' USING ERRCODE = '22023';
  END IF;

  v_code := 'LMR-RWD-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
  v_idem := COALESCE(NULLIF(trim(p_idempotency_key), ''), 'reward_redeem:' || actor::text || ':' || v_code);

  tx_res := private.post_points_ledger_entry(
    actor,
    'debit',
    'reward_redemption',
    r.points_cost,
    v_code,
    v_idem,
    'Échange Rewards : ' || r.title,
    'member:redeem',
    jsonb_build_object('reward_id', r.id, 'voucher_code', v_code)
  );

  IF COALESCE((tx_res ->> 'duplicate')::boolean, false) THEN
    RETURN jsonb_build_object('duplicate', true, 'new_balance', (tx_res ->> 'balance')::integer);
  END IF;

  INSERT INTO public.loyalty_reward_redemptions (
    user_id, reward_id, points_spent, voucher_code, status, transaction_id
  )
  VALUES (actor, r.id, r.points_cost, v_code, 'active', (tx_res ->> 'transaction_id')::uuid)
  RETURNING id INTO redemption_id;

  UPDATE public.loyalty_rewards
     SET redeemed_count = redeemed_count + 1,
         updated_at = now()
   WHERE id = r.id;

  RETURN jsonb_build_object(
    'redemption_id', redemption_id,
    'voucher_code', v_code,
    'points_spent', r.points_cost,
    'new_balance', (tx_res ->> 'balance')::integer
  );
END;
$$;

REVOKE ALL ON FUNCTION public.loyalty_redeem_reward(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.loyalty_redeem_reward(uuid, text) TO authenticated;

-- 8. FLASH REWARDS — MODE A (ÉCHANGE) & MODE B (DÉBLOCAGE) (PHASE 6)
CREATE TABLE IF NOT EXISTS public.club_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  offer_type text NOT NULL DEFAULT 'flash' CHECK (offer_type IN ('flash', 'surprise')),
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  cover_path text,
  benefit_label text,
  price_amount numeric(12, 2),
  currency text NOT NULL DEFAULT 'FCFA',
  conditions text,
  action_label text,
  action_url text,
  starts_at timestamptz,
  ends_at timestamptz,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.club_offers
  ADD COLUMN IF NOT EXISTS flash_mode text NOT NULL DEFAULT 'exchange',
  ADD COLUMN IF NOT EXISTS points_cost integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cash_complement_amount integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS stock_limit integer,
  ADD COLUMN IF NOT EXISTS claimed_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS max_per_user integer NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS public.club_flash_reward_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  offer_id uuid NOT NULL REFERENCES public.club_offers(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  flash_mode text NOT NULL CHECK (flash_mode IN ('exchange', 'unlock')),
  points_spent integer NOT NULL DEFAULT 0 CHECK (points_spent >= 0),
  cash_complement_amount integer NOT NULL DEFAULT 0 CHECK (cash_complement_amount >= 0),
  claim_code text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'active' CHECK (status in ('active', 'used', 'cancelled')),
  transaction_id uuid REFERENCES public.club_point_transactions(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS club_flash_reward_claims_user_idx
  ON public.club_flash_reward_claims (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS club_flash_reward_claims_offer_idx
  ON public.club_flash_reward_claims (offer_id, created_at DESC);

-- 9. SÉCURITÉ RLS STRICTE — AUCUNE MODIFICATION CLIENT DIRECTE DES SOLDES
ALTER TABLE public.club_point_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.club_points_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loyalty_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loyalty_rewards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loyalty_reward_redemptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loyalty_policy_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.club_flash_reward_claims ENABLE ROW LEVEL SECURITY;

-- Révoquer les écritures directes sur club_point_transactions depuis anon/authenticated
REVOKE INSERT, UPDATE, DELETE ON public.club_point_transactions FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.club_points_balances FROM anon, authenticated;
GRANT SELECT ON public.club_point_transactions, public.club_points_balances, public.loyalty_rules, public.loyalty_rewards, public.loyalty_reward_redemptions, public.loyalty_policy_settings, public.club_flash_reward_claims TO authenticated;

DROP POLICY IF EXISTS loyalty_rules_public_read ON public.loyalty_rules;
CREATE POLICY loyalty_rules_public_read
  ON public.loyalty_rules
  FOR SELECT TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS loyalty_rules_admin_all ON public.loyalty_rules;
CREATE POLICY loyalty_rules_admin_all
  ON public.loyalty_rules
  FOR ALL TO authenticated
  USING ((SELECT public.lumareel_current_admin_role()) = 'super_admin')
  WITH CHECK ((SELECT public.lumareel_current_admin_role()) = 'super_admin');

DROP POLICY IF EXISTS loyalty_rewards_public_read ON public.loyalty_rewards;
CREATE POLICY loyalty_rewards_public_read
  ON public.loyalty_rewards
  FOR SELECT TO anon, authenticated
  USING ((is_active = true AND deleted_at IS NULL) OR (SELECT public.lumareel_current_admin_role()) = 'super_admin');

DROP POLICY IF EXISTS loyalty_rewards_admin_all ON public.loyalty_rewards;
CREATE POLICY loyalty_rewards_admin_all
  ON public.loyalty_rewards
  FOR ALL TO authenticated
  USING ((SELECT public.lumareel_current_admin_role()) = 'super_admin')
  WITH CHECK ((SELECT public.lumareel_current_admin_role()) = 'super_admin');

DROP POLICY IF EXISTS loyalty_redemptions_self_read ON public.loyalty_reward_redemptions;
CREATE POLICY loyalty_redemptions_self_read
  ON public.loyalty_reward_redemptions
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS loyalty_redemptions_admin_all ON public.loyalty_reward_redemptions;
CREATE POLICY loyalty_redemptions_admin_all
  ON public.loyalty_reward_redemptions
  FOR ALL TO authenticated
  USING ((SELECT public.lumareel_current_admin_role()) = 'super_admin')
  WITH CHECK ((SELECT public.lumareel_current_admin_role()) = 'super_admin');

DROP POLICY IF EXISTS club_points_balances_self_read ON public.club_points_balances;
CREATE POLICY club_points_balances_self_read
  ON public.club_points_balances
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS club_points_balances_admin_read ON public.club_points_balances;
CREATE POLICY club_points_balances_admin_read
  ON public.club_points_balances
  FOR SELECT TO authenticated
  USING ((SELECT public.lumareel_current_admin_role()) = 'super_admin');

DROP POLICY IF EXISTS loyalty_policy_public_read ON public.loyalty_policy_settings;
CREATE POLICY loyalty_policy_public_read
  ON public.loyalty_policy_settings
  FOR SELECT TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS loyalty_policy_admin_all ON public.loyalty_policy_settings;
CREATE POLICY loyalty_policy_admin_all
  ON public.loyalty_policy_settings
  FOR ALL TO authenticated
  USING ((SELECT public.lumareel_current_admin_role()) = 'super_admin')
  WITH CHECK ((SELECT public.lumareel_current_admin_role()) = 'super_admin');

DROP POLICY IF EXISTS flash_claims_self_read ON public.club_flash_reward_claims;
CREATE POLICY flash_claims_self_read
  ON public.club_flash_reward_claims
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS flash_claims_admin_all ON public.club_flash_reward_claims;
CREATE POLICY flash_claims_admin_all
  ON public.club_flash_reward_claims
  FOR ALL TO authenticated
  USING ((SELECT public.lumareel_current_admin_role()) = 'super_admin')
  WITH CHECK ((SELECT public.lumareel_current_admin_role()) = 'super_admin');

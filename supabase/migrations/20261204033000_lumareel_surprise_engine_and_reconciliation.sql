-- ============================================================================
-- LUMARÉEL SURPRISE ENGINE & GIFT POINTS ACCOUNT RECONCILIATION
-- Migration 20261204033000 (100% autonome, idempotente, non destructive)
--
-- Module A : LUMARÉEL Surprise Engine
--   - surprise_catalog (Digital, Event, Physical, Community, Mystery)
--   - surprise_rules (moteur de règles avec garde-fou SQL anti-auto sur impact élevé)
--   - surprise_campaigns (Automatic, Targeted, Random avec preuve cryptographique, Manual)
--   - surprise_entitlements (cycle complet 12 statuts + suivi remise cadeau physique)
--   - surprise_redemptions (historique atomique d'utilisation & contrôle d'accès)
--   - surprise_audit_logs (journal d'audit immuable)
--
-- Module B : Gift Points & Account Reconciliation
--   - points_reconciliation_runs (sessions d'audit lecture seule & régularisation)
--   - points_reconciliation_items (classification par transaction, décisions admin,
--     régularisation idempotente sans jamais supprimer l'historique)
--
-- Sécurité RLS :
--   - Tous les super_admin disposent exactement des mêmes droits.
--   - Les agents ACCESS (gate_agent) n'ont accès qu'au contrôle opérationnel.
--   - Les membres ne consultent strictement que leurs propres surprises et droits.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 0. Garantir la fonction de rôle administrateur normalisé
-- ----------------------------------------------------------------------------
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
-- MODULE A : LUMARÉEL SURPRISE ENGINE
-- ----------------------------------------------------------------------------

-- 1. Catalogue des surprises
CREATE TABLE IF NOT EXISTS public.surprise_catalog (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  category text NOT NULL CHECK (category IN ('digital', 'event', 'physical', 'community', 'mystery')),
  reward_kind text NOT NULL CHECK (
    reward_kind IN (
      'backstage_access',
      'exclusive_content',
      'special_video',
      'early_ticket_access',
      'digital_invitation',
      'digital_experience',
      'priority_access',
      'special_seat',
      'category_upgrade',
      'free_ticket',
      'vip_access',
      'meet_and_greet',
      'backstage_tour',
      'physical_gift',
      'gift_box',
      'lumareel_goodies',
      'partner_product',
      'event_handover_gift',
      'private_community_activity',
      'community_meetup',
      'member_session'
    )
  ),
  impact_level text NOT NULL DEFAULT 'digital_zero_cost' CHECK (
    impact_level IN (
      'digital_zero_cost',
      'capacity_limited',
      'physical_inventory',
      'event_limited',
      'commercial_revenue'
    )
  ),
  unit_cost_fcfa integer NOT NULL DEFAULT 0 CHECK (unit_cost_fcfa >= 0),
  requires_approval boolean NOT NULL DEFAULT false,
  is_mystery_default boolean NOT NULL DEFAULT false,
  mystery_teaser_title text NOT NULL DEFAULT 'Quelque chose vous attend.',
  mystery_teaser_subtitle text NOT NULL DEFAULT 'Une surprise réservée par LUMARÉEL vous attend dans votre espace.',
  stock_total integer CHECK (stock_total IS NULL OR stock_total >= 0),
  stock_reserved integer NOT NULL DEFAULT 0 CHECK (stock_reserved >= 0),
  stock_used integer NOT NULL DEFAULT 0 CHECK (stock_used >= 0),
  allowed_uses_default integer NOT NULL DEFAULT 1 CHECK (allowed_uses_default >= 1),
  validity_days integer NOT NULL DEFAULT 30 CHECK (validity_days >= 1),
  event_id text,
  conditions text NOT NULL DEFAULT '',
  how_to_use text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT surprise_catalog_stock_bounds CHECK (
    stock_total IS NULL OR (stock_reserved + stock_used <= stock_total)
  ),
  CONSTRAINT surprise_catalog_high_impact_approval CHECK (
    NOT (impact_level IN ('physical_inventory', 'event_limited', 'commercial_revenue') AND requires_approval = false)
  )
);

-- 2. Moteur de règles de surprises
CREATE TABLE IF NOT EXISTS public.surprise_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  trigger_type text NOT NULL CHECK (
    trigger_type IN (
      'events_attended',
      'orders_confirmed',
      'account_seniority',
      'loyalty_level',
      'community_activity',
      'birthday',
      'special_campaign',
      'random_draw'
    )
  ),
  conditions jsonb NOT NULL DEFAULT '{}'::jsonb,
  surprise_catalog_id uuid REFERENCES public.surprise_catalog(id) ON DELETE RESTRICT,
  max_beneficiaries integer CHECK (max_beneficiaries IS NULL OR max_beneficiaries >= 1),
  assigned_count integer NOT NULL DEFAULT 0 CHECK (assigned_count >= 0),
  frequency_days integer NOT NULL DEFAULT 90 CHECK (frequency_days >= 0),
  max_per_member integer NOT NULL DEFAULT 1 CHECK (max_per_member >= 1),
  budget_fcfa bigint NOT NULL DEFAULT 0 CHECK (budget_fcfa >= 0),
  auto_assign boolean NOT NULL DEFAULT false,
  requires_approval boolean NOT NULL DEFAULT true,
  starts_at timestamptz,
  ends_at timestamptz,
  updated_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT surprise_rules_no_unapproved_auto CHECK (
    NOT (requires_approval = true AND auto_assign = true)
  )
);

-- 3. Campagnes de surprises (Automatic, Targeted, Random, Manual)
CREATE TABLE IF NOT EXISTS public.surprise_campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  mechanism text NOT NULL CHECK (mechanism IN ('automatic', 'targeted', 'random', 'manual')),
  surprise_catalog_id uuid REFERENCES public.surprise_catalog(id) ON DELETE RESTRICT,
  rule_id uuid REFERENCES public.surprise_rules(id) ON DELETE SET NULL,
  event_id text,
  target_criteria jsonb NOT NULL DEFAULT '{}'::jsonb,
  eligible_member_emails jsonb NOT NULL DEFAULT '[]'::jsonb,
  selected_member_emails jsonb NOT NULL DEFAULT '[]'::jsonb,
  eligible_count integer NOT NULL DEFAULT 0,
  target_beneficiaries_count integer NOT NULL DEFAULT 0,
  assigned_count integer NOT NULL DEFAULT 0,
  budget_fcfa bigint NOT NULL DEFAULT 0 CHECK (budget_fcfa >= 0),
  estimated_cost_fcfa bigint NOT NULL DEFAULT 0 CHECK (estimated_cost_fcfa >= 0),
  real_cost_fcfa bigint NOT NULL DEFAULT 0 CHECK (real_cost_fcfa >= 0),
  is_mystery boolean NOT NULL DEFAULT false,
  -- Preuves cryptographiques immuables pour les tirages aléatoires
  draw_seed_hash text,
  eligibility_snapshot_hash text,
  draw_executed_at timestamptz,
  draw_locked boolean NOT NULL DEFAULT false,
  legal_verification_required boolean NOT NULL DEFAULT false,
  legal_verified_by text,
  legal_verified_at timestamptz,
  status text NOT NULL DEFAULT 'pending_approval' CHECK (
    status IN ('draft', 'pending_approval', 'needs_verification', 'approved', 'rejected', 'executed', 'cancelled')
  ),
  approval_note text,
  approved_by text,
  approved_at timestamptz,
  reason text NOT NULL DEFAULT '',
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT surprise_campaigns_budget_guard CHECK (
    budget_fcfa = 0 OR real_cost_fcfa <= budget_fcfa
  )
);

-- 4. Droits individuels de surprise (cycle de vie complet 12 statuts)
CREATE TABLE IF NOT EXISTS public.surprise_entitlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  user_id uuid,
  member_email text NOT NULL,
  surprise_catalog_id uuid REFERENCES public.surprise_catalog(id) ON DELETE RESTRICT,
  campaign_id uuid REFERENCES public.surprise_campaigns(id) ON DELETE SET NULL,
  category text NOT NULL CHECK (category IN ('digital', 'event', 'physical', 'community', 'mystery')),
  reward_kind text NOT NULL,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  conditions text NOT NULL DEFAULT '',
  how_to_use text NOT NULL DEFAULT '',
  assignment_source text NOT NULL CHECK (assignment_source IN ('automatic', 'targeted', 'random', 'manual')),
  status text NOT NULL DEFAULT 'assigned' CHECK (
    status IN (
      'detected',
      'eligible',
      'pending_approval',
      'approved',
      'rejected',
      'assigned',
      'revealed',
      'reserved',
      'partially_used',
      'redeemed',
      'expired',
      'cancelled'
    )
  ),
  fulfillment_status text CHECK (
    fulfillment_status IS NULL OR fulfillment_status IN (
      'available', 'reserved', 'preparing', 'ready', 'delivered', 'cancelled'
    )
  ),
  is_mystery boolean NOT NULL DEFAULT false,
  mystery_teaser_title text NOT NULL DEFAULT 'Quelque chose vous attend.',
  mystery_teaser_subtitle text NOT NULL DEFAULT '',
  revealed_at timestamptz,
  allowed_uses integer NOT NULL DEFAULT 1 CHECK (allowed_uses >= 1),
  remaining_uses integer NOT NULL DEFAULT 1 CHECK (remaining_uses >= 0),
  unit_cost_fcfa integer NOT NULL DEFAULT 0 CHECK (unit_cost_fcfa >= 0),
  event_id text,
  linked_order_id text,
  linked_ticket_id text,
  qr_code text,
  reason text NOT NULL DEFAULT '',
  assigned_by text NOT NULL DEFAULT 'system',
  assigned_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT surprise_entitlements_uses_bounds CHECK (remaining_uses <= allowed_uses)
);

CREATE INDEX IF NOT EXISTS surprise_entitlements_member_idx
  ON public.surprise_entitlements (lower(member_email), status, created_at DESC);

CREATE INDEX IF NOT EXISTS surprise_entitlements_campaign_member_idx
  ON public.surprise_entitlements (campaign_id, lower(member_email))
  WHERE campaign_id IS NOT NULL;

-- 5. Historique atomique d'utilisation et remise sur place
CREATE TABLE IF NOT EXISTS public.surprise_redemptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entitlement_id uuid NOT NULL REFERENCES public.surprise_entitlements(id) ON DELETE CASCADE,
  member_email text NOT NULL,
  action text NOT NULL CHECK (
    action IN ('revealed', 'redeemed', 'partial_use', 'ticket_issued', 'backstage_verified', 'gift_status_updated', 'gift_delivered', 'cancelled', 'expired')
  ),
  actor_email text,
  actor_role text,
  reference_id text,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 6. Journal d'audit immuable du Surprise Engine
CREATE TABLE IF NOT EXISTS public.surprise_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type text NOT NULL,
  entity_id text NOT NULL,
  action text NOT NULL,
  actor_email text NOT NULL,
  actor_role text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- MODULE B : GIFT POINTS & ACCOUNT RECONCILIATION
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.points_reconciliation_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_code text NOT NULL UNIQUE,
  mode text NOT NULL DEFAULT 'read_only' CHECK (mode IN ('read_only', 'read_only_audit', 'regularized', 'regularization')),
  status text NOT NULL DEFAULT 'read_only_audit' CHECK (
    status IN ('read_only_audit', 'audit_ready', 'pending_validation', 'pending_approval', 'partially_applied', 'applied', 'cancelled')
  ),
  accounts_audited integer NOT NULL DEFAULT 0,
  anomalies_found integer NOT NULL DEFAULT 0,
  unverifiable_found integer NOT NULL DEFAULT 0,
  total_delta_points integer NOT NULL DEFAULT 0,
  initiated_by text NOT NULL DEFAULT 'system',
  created_by text NOT NULL DEFAULT 'system',
  approved_by text,
  approved_at timestamptz,
  report_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  report_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.points_reconciliation_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES public.points_reconciliation_runs(id) ON DELETE CASCADE,
  user_id uuid,
  member_email text NOT NULL,
  source_transaction_id text,
  classification text NOT NULL CHECK (
    classification IN ('validated', 'invalid', 'duplicate', 'cancelled', 'refunded', 'unverifiable', 'pending_review')
  ),
  proposed_action text NOT NULL CHECK (
    proposed_action IN ('keep', 'reverse_credit', 'recredit_unused_redemption', 'admin_adjustment', 'hold_for_review')
  ),
  points_delta integer NOT NULL DEFAULT 0,
  reason text NOT NULL DEFAULT '',
  evidence jsonb NOT NULL DEFAULT '{}'::jsonb,
  decision text NOT NULL DEFAULT 'pending' CHECK (
    decision IN ('pending', 'approved', 'rejected', 'needs_verification')
  ),
  decision_note text,
  decided_by text,
  decided_at timestamptz,
  applied_tx_id uuid,
  applied_at timestamptz,
  idempotency_key text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS points_reconciliation_items_run_idx
  ON public.points_reconciliation_items (run_id, lower(member_email), decision);

-- ----------------------------------------------------------------------------
-- POLITIQUES RLS STRICTES (SUPER_ADMIN IDENTIQUES, GATE_AGENT ISOLÉ, MEMBRE PROPRIÉTAIRE)
-- ----------------------------------------------------------------------------
ALTER TABLE public.surprise_catalog ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.surprise_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.surprise_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.surprise_entitlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.surprise_redemptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.surprise_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.points_reconciliation_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.points_reconciliation_items ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  t text;
  tables text[] := ARRAY[
    'surprise_catalog',
    'surprise_rules',
    'surprise_campaigns',
    'surprise_entitlements',
    'surprise_redemptions',
    'surprise_audit_logs',
    'points_reconciliation_runs',
    'points_reconciliation_items'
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

-- Membres : lecture uniquement de leurs propres surprises et utilisations
DROP POLICY IF EXISTS surprise_entitlements_member_select_own ON public.surprise_entitlements;
CREATE POLICY surprise_entitlements_member_select_own ON public.surprise_entitlements
  FOR SELECT
  USING (
    auth.uid() IS NOT NULL
    AND (
      user_id = auth.uid()
      OR lower(member_email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    )
  );

DROP POLICY IF EXISTS surprise_redemptions_member_select_own ON public.surprise_redemptions;
CREATE POLICY surprise_redemptions_member_select_own ON public.surprise_redemptions
  FOR SELECT
  USING (
    auth.uid() IS NOT NULL
    AND lower(member_email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );

-- Gate Agent (LUMARÉEL ACCESS) : vérification opérationnelle uniquement
DROP POLICY IF EXISTS surprise_entitlements_gate_agent_select ON public.surprise_entitlements;
CREATE POLICY surprise_entitlements_gate_agent_select ON public.surprise_entitlements
  FOR SELECT
  USING (
    public.lumareel_current_admin_role() = 'gate_agent'
    AND category IN ('event', 'physical', 'community', 'mystery')
  );

DROP POLICY IF EXISTS surprise_redemptions_gate_agent_insert ON public.surprise_redemptions;
CREATE POLICY surprise_redemptions_gate_agent_insert ON public.surprise_redemptions
  FOR INSERT
  WITH CHECK (public.lumareel_current_admin_role() = 'gate_agent');

-- ----------------------------------------------------------------------------
-- CATALOGUE & RÈGLES INITIALES NON DESTRUCTIVES (ON CONFLICT DO NOTHING)
-- ----------------------------------------------------------------------------
INSERT INTO public.surprise_catalog (
  code, title, description, category, reward_kind, impact_level,
  unit_cost_fcfa, requires_approval, is_mystery_default,
  mystery_teaser_title, mystery_teaser_subtitle,
  stock_total, allowed_uses_default, validity_days, conditions, how_to_use, is_active
) VALUES
  (
    'surp_digital_backstage_14d',
    'Accès Backstage Privilège (14 jours)',
    'Accès spontané offert aux coulisses, captations exclusives et archives LUMARÉEL Backstage pendant 14 jours.',
    'digital', 'backstage_access', 'digital_zero_cost',
    0, false, true,
    'Quelque chose vous attend.',
    'LUMARÉEL vous a réservé une attention digitale exclusive.',
    NULL, 1, 14,
    'Valable 14 jours dès la révélation. Nominatif et non cessible.',
    'Ouvrez la section Backstage LUMARÉEL : votre accès est activé automatiquement.',
    true
  ),
  (
    'surp_digital_early_ticketing',
    'Accès Anticipé Billetterie (48h)',
    'Invitation numérique prioritaire ouvrant la billetterie 48h avant l’ouverture publique.',
    'digital', 'early_ticket_access', 'digital_zero_cost',
    0, false, false,
    'Quelque chose vous attend.',
    'Votre fidélité débloque un accès prioritaire exclusif.',
    NULL, 1, 45,
    'Valable sur la prochaine ouverture de billetterie éligible.',
    'Connectez-vous sur la page de l’événement lors de la fenêtre prioritaire.',
    true
  ),
  (
    'surp_event_vip_upgrade',
    'Surclassement VIP Événement',
    'Upgrade nominatif en zone VIP pour un événement LUMARÉEL sélectionné.',
    'event', 'category_upgrade', 'event_limited',
    15000, true, true,
    'Quelque chose vous attend.',
    'Une expérience événementielle d’exception vous a été réservée.',
    20, 1, 60,
    'Soumis à disponibilité VIP. Présentation du QR personnel requise à l’entrée.',
    'Présentez le QR code de votre surprise à l’accueil VIP LUMARÉEL ACCESS.',
    true
  ),
  (
    'surp_event_free_ticket',
    'Invitation Officielle (Billet Offert)',
    'Billet officiel nominatif émis dans votre espace commandes avec QR code contrôlable à l’entrée.',
    'event', 'free_ticket', 'commercial_revenue',
    10000, true, true,
    'Quelque chose vous attend.',
    'LUMARÉEL vous invite personnellement à un prochain événement.',
    15, 1, 60,
    'Émission automatique d’une commande réelle et d’un billet QR nominatif.',
    'Retrouvez votre billet QR dans Mes commandes et présentez-le au portail ACCESS.',
    true
  ),
  (
    'surp_physical_edition_box',
    'Coffret Édition LUMARÉEL',
    'Coffret goodies exclusif remis en main propre lors d’un événement ou au point de retrait.',
    'physical', 'gift_box', 'physical_inventory',
    12000, true, true,
    'Quelque chose vous attend.',
    'Une attention physique LUMARÉEL a été préparée pour vous.',
    30, 1, 90,
    'Remise contre vérification nominative par un agent LUMARÉEL ACCESS.',
    'Présentez votre code de retrait au stand LUMARÉEL le soir de l’événement.',
    true
  ),
  (
    'surp_community_private_session',
    'Invitation Session Privée Communauté',
    'Accès à une rencontre communautaire privée ou session d’écoute réservée aux membres engagés.',
    'community', 'private_community_activity', 'capacity_limited',
    0, false, false,
    'Quelque chose vous attend.',
    'Vous êtes convié à une rencontre privée du Club LUMARÉEL.',
    40, 1, 45,
    'Places limitées. Confirmation de présence requise.',
    'Présentez votre invitation numérique à l’accueil de la session.',
    true
  )
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.surprise_rules (
  code, name, description, is_active, trigger_type, conditions,
  surprise_catalog_id, max_beneficiaries, frequency_days, max_per_member,
  budget_fcfa, auto_assign, requires_approval
)
SELECT
  'rule_auto_5_events_backstage',
  'Surprise Backstage dès 5 événements fréquentés',
  'Offre automatiquement un accès Backstage 14 jours dès qu’un membre atteint 5 présences vérifiées.',
  true,
  'events_attended',
  '{"minEventsAttended": 5}'::jsonb,
  sc.id,
  NULL,
  120,
  2,
  0,
  true,
  false
FROM public.surprise_catalog sc
WHERE sc.code = 'surp_digital_backstage_14d'
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.surprise_rules (
  code, name, description, is_active, trigger_type, conditions,
  surprise_catalog_id, max_beneficiaries, frequency_days, max_per_member,
  budget_fcfa, auto_assign, requires_approval
)
SELECT
  'rule_auto_3_orders_early_access',
  'Accès anticipé dès 3 achats confirmés',
  'Offre automatiquement un accès prioritaire 48h aux membres ayant cumulé 3 commandes payées.',
  true,
  'orders_confirmed',
  '{"minConfirmedOrders": 3}'::jsonb,
  sc.id,
  NULL,
  90,
  3,
  0,
  true,
  false
FROM public.surprise_catalog sc
WHERE sc.code = 'surp_digital_early_ticketing'
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.surprise_rules (
  code, name, description, is_active, trigger_type, conditions,
  surprise_catalog_id, max_beneficiaries, frequency_days, max_per_member,
  budget_fcfa, auto_assign, requires_approval
)
SELECT
  'rule_proposal_top_loyal_vip_upgrade',
  'Proposition Upgrade VIP (Fidélité exceptionnelle)',
  'Détecte les membres ayant 5 achats confirmés et soumet un surclassement VIP à validation admin.',
  true,
  'orders_confirmed',
  '{"minConfirmedOrders": 5}'::jsonb,
  sc.id,
  20,
  180,
  1,
  300000,
  false,
  true
FROM public.surprise_catalog sc
WHERE sc.code = 'surp_event_vip_upgrade'
ON CONFLICT (code) DO NOTHING;

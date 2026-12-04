-- ============================================================================
-- LUMAREEL — UNIFICATION COMPLÈTE DES ACCÈS ADMINISTRATEUR & RÉGLEMENTATION DES PRIX
-- Date : 2026-12-03
-- ============================================================================
-- Objectifs :
-- 1. Garantir que TOUS les administrateurs (fondateurs + comptes promus + anciens
--    rôles 'box_office'/'admin') disposent exactement du même accès complet
--    (`super_admin`) sur toute l'administration et sur toutes les politiques RLS.
-- 2. Maintenir une séparation stricte : les agents (`gate_agent` / LUMAREEL ACCESS)
--    restent strictement limités au contrôle d'accès et n'ont jamais accès à l'admin.
-- 3. Créer la table d'audit `public.price_change_audit_logs` pour tracer toute
--    modification tarifaire autorisée (billetterie & LUMARÉEL Black Card).
-- ============================================================================

-- 1. Mettre à jour la fonction RLS centrale lumareel_current_admin_role()
CREATE OR REPLACE FUNCTION public.lumareel_current_admin_role()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_role text;
BEGIN
  IF v_uid IS NULL AND v_email = '' THEN
    RETURN 'anonymous';
  END IF;

  -- Comptes administrateurs fondateurs (accès complet garanti)
  IF v_email IN ('bienaodylan428@gmail.com', 'arielproduction23@gmail.com') THEN
    RETURN 'super_admin';
  END IF;

  -- Recherche du profil par ID ou par e-mail (évite tout décalage d'ID entre auth.users et public.users)
  SELECT u.role
    INTO v_role
    FROM public.users u
   WHERE (v_uid IS NOT NULL AND u.id = v_uid)
      OR (v_email <> '' AND lower(u.email) = v_email)
   ORDER BY CASE WHEN u.id = v_uid THEN 0 ELSE 1 END
   LIMIT 1;

  -- Unification : tout compte administrateur (super_admin, box_office, admin) reçoit super_admin
  IF lower(coalesce(v_role, '')) IN ('super_admin', 'box_office', 'admin') THEN
    RETURN 'super_admin';
  END IF;

  -- Les agents de contrôle restent strictement isolés
  IF lower(coalesce(v_role, '')) = 'gate_agent' THEN
    RETURN 'gate_agent';
  END IF;

  RETURN 'customer';
END;
$$;

GRANT EXECUTE ON FUNCTION public.lumareel_current_admin_role() TO authenticated, anon;

-- 2. Promouvoir tout ancien compte 'box_office' ou 'admin' en 'super_admin' (accès complet unifié)
UPDATE public.users
   SET role = 'super_admin',
       email_verified = true,
       updated_at = now()
 WHERE lower(coalesce(role, '')) IN ('box_office', 'admin');

-- 3. Synchroniser les administrateurs fondateurs depuis auth.users vers public.users
--    (Ne modifie jamais aucun mot de passe ; confirme uniquement le profil et le rôle super_admin)
INSERT INTO public.users (id, email, name, username, role, email_verified, created_at, updated_at)
SELECT
  au.id,
  lower(au.email),
  coalesce(
    nullif(trim(au.raw_user_meta_data ->> 'name'), ''),
    nullif(trim(au.raw_user_meta_data ->> 'username'), ''),
    split_part(lower(au.email), '@', 1)
  ),
  lower(
    coalesce(
      nullif(trim(au.raw_user_meta_data ->> 'username'), ''),
      split_part(lower(au.email), '@', 1)
    )
  ),
  'super_admin',
  true,
  coalesce(au.created_at, now()),
  now()
FROM auth.users au
WHERE lower(au.email) IN ('bienaodylan428@gmail.com', 'arielproduction23@gmail.com')
ON CONFLICT (id) DO UPDATE
SET
  email = EXCLUDED.email,
  role = 'super_admin',
  email_verified = true,
  updated_at = now();

-- Garantir aussi la cohérence par e-mail si une ligne existait déjà avec un autre statut
UPDATE public.users
   SET role = 'super_admin',
       email_verified = true,
       updated_at = now()
 WHERE lower(email) IN ('bienaodylan428@gmail.com', 'arielproduction23@gmail.com');

-- Garantir explicitement que lumierekacou2@gmail.com n'a PAS d'accès administrateur
UPDATE public.users
   SET role = 'customer',
       updated_at = now()
 WHERE lower(email) = 'lumierekacou2@gmail.com'
   AND role <> 'customer';

-- 4. Table d'audit réglementaire des modifications de prix (billetterie & Black Card)
CREATE TABLE IF NOT EXISTS public.price_change_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type text NOT NULL CHECK (entity_type IN ('event_ticket', 'membership_plan', 'black_card_cms')),
  entity_id text NOT NULL,
  item_label text NOT NULL,
  old_price integer NOT NULL,
  new_price integer NOT NULL,
  currency text NOT NULL DEFAULT 'FCFA',
  delta_percent numeric(10, 2) NOT NULL DEFAULT 0,
  reason text NOT NULL,
  actor_email text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_price_change_audit_logs_created_at
  ON public.price_change_audit_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_price_change_audit_logs_entity
  ON public.price_change_audit_logs (entity_type, entity_id);

ALTER TABLE public.price_change_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "super_admin_read_price_audit" ON public.price_change_audit_logs;
CREATE POLICY "super_admin_read_price_audit"
  ON public.price_change_audit_logs
  FOR SELECT
  TO authenticated
  USING (public.lumareel_current_admin_role() = 'super_admin');

DROP POLICY IF EXISTS "super_admin_insert_price_audit" ON public.price_change_audit_logs;
CREATE POLICY "super_admin_insert_price_audit"
  ON public.price_change_audit_logs
  FOR INSERT
  TO authenticated
  WITH CHECK (public.lumareel_current_admin_role() = 'super_admin');

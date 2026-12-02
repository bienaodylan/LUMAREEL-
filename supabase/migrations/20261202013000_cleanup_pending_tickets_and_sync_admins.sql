-- ============================================================================
-- LUMARÉEL — SYNCHRONISATION ADMINS, TYPES NFC/RFID & NETTOYAGE COMMANDES PENDING
-- Script 100 % idempotent et compatible PostgreSQL 15+ / Supabase SQL Editor.
-- ============================================================================

-- 1. Garantir que les comptes administrateurs conservent tous le rôle super_admin
CREATE OR REPLACE FUNCTION public.lumareel_current_admin_role()
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_user_email TEXT;
  v_role TEXT;
BEGIN
  SELECT LOWER(email) INTO v_user_email
  FROM auth.users
  WHERE id = auth.uid();

  IF v_user_email IN (
    'bienaodylan428@gmail.com',
    'lumierekacou2@gmail.com',
    'arielproduction23@gmail.com'
  ) THEN
    RETURN 'super_admin';
  END IF;

  SELECT role INTO v_role
  FROM public.users
  WHERE id::text = auth.uid()::text OR LOWER(email) = v_user_email
  LIMIT 1;

  RETURN COALESCE(v_role, 'customer');
END;
$function$;

-- Mettre à jour d'abord les profils déjà présents dans public.users (évite tout conflit users_email_key)
UPDATE public.users
SET role = 'super_admin', email_verified = TRUE
WHERE LOWER(email) IN (
  'bienaodylan428@gmail.com',
  'lumierekacou2@gmail.com',
  'arielproduction23@gmail.com'
);

-- Insérer uniquement les administrateurs présents dans auth.users mais absents de public.users
DO $$
DECLARE
  v_has_username BOOLEAN;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'users'
      AND column_name = 'username'
  ) INTO v_has_username;

  IF v_has_username THEN
    INSERT INTO public.users (id, email, name, role, email_verified, username)
    SELECT
      au.id,
      LOWER(au.email),
      COALESCE(NULLIF(au.raw_user_meta_data->>'name', ''), SPLIT_PART(au.email, '@', 1)),
      'super_admin',
      TRUE,
      'admin_' || substr(replace(au.id::text, '-', ''), 1, 10)
    FROM auth.users au
    WHERE LOWER(au.email) IN (
      'bienaodylan428@gmail.com',
      'lumierekacou2@gmail.com',
      'arielproduction23@gmail.com'
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = au.id OR LOWER(u.email) = LOWER(au.email)
    );
  ELSE
    INSERT INTO public.users (id, email, name, role, email_verified)
    SELECT
      au.id,
      LOWER(au.email),
      COALESCE(NULLIF(au.raw_user_meta_data->>'name', ''), SPLIT_PART(au.email, '@', 1)),
      'super_admin',
      TRUE
    FROM auth.users au
    WHERE LOWER(au.email) IN (
      'bienaodylan428@gmail.com',
      'lumierekacou2@gmail.com',
      'arielproduction23@gmail.com'
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = au.id OR LOWER(u.email) = LOWER(au.email)
    );
  END IF;
EXCEPTION
  WHEN OTHERS THEN
    RAISE NOTICE 'Synchronisation profils admins ignorée : %', SQLERRM;
END;
$$;

-- 2. Autoriser tous les types de cartes physiques NFC / RFID / lecteur USB HID (si table présente)
DO $$
BEGIN
  IF to_regclass('public.membership_chip_credentials') IS NOT NULL THEN
    ALTER TABLE public.membership_chip_credentials
      DROP CONSTRAINT IF EXISTS membership_chip_credentials_chip_type_check;

    ALTER TABLE public.membership_chip_credentials
      ADD CONSTRAINT membership_chip_credentials_chip_type_check
      CHECK (
        chip_type IN (
          'MIFARE_DESFIRE_EV2',
          'MIFARE_DESFIRE_EV3',
          'NTAG_215',
          'NTAG_216',
          'MIFARE_CLASSIC',
          'NFC_UID',
          'USB_HID_RFID'
        )
      );
  END IF;
EXCEPTION
  WHEN OTHERS THEN
    RAISE NOTICE 'Contrainte membership_chip_credentials ignorée : %', SQLERRM;
END;
$$;

-- 3. Supprimer les commandes de billets bloquées en attente (payment_status = 'pending')
--    sans jamais toucher aux commandes payées (completed).
DO $$
BEGIN
  IF to_regclass('public.ticket_delivery_log') IS NOT NULL AND to_regclass('public.orders') IS NOT NULL THEN
    DELETE FROM public.ticket_delivery_log
    WHERE order_id IN (
      SELECT id FROM public.orders WHERE payment_status = 'pending'
    );
  END IF;

  IF to_regclass('public.tickets') IS NOT NULL AND to_regclass('public.orders') IS NOT NULL THEN
    DELETE FROM public.tickets
    WHERE order_id IN (
      SELECT id FROM public.orders WHERE payment_status = 'pending'
    );
  END IF;

  IF to_regclass('public.orders') IS NOT NULL THEN
    DELETE FROM public.orders
    WHERE payment_status = 'pending';
  END IF;
END;
$$;

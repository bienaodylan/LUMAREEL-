-- ============================================================================
-- LUMARÉEL — SYNCHRONISATION DES ADMINISTRATEURS OFFICIELS (SUPER_ADMIN)
-- - Retire lumierekacou2@gmail.com des privilèges super_admin (retour en customer)
-- - Accorde des droits super_admin complets et identiques à :
--     * bienaodylan428@gmail.com
--     * arielproduction23@gmail.com
--     * tout compte ayant role = 'super_admin' dans public.users
-- Script 100 % idempotent, prêt à être exécuté dans Supabase SQL Editor.
-- ============================================================================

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

GRANT EXECUTE ON FUNCTION public.lumareel_current_admin_role() TO anon, authenticated, service_role;

-- Mettre à jour le trigger d'inscription pour synchroniser les deux administrateurs officiels
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
BEGIN
  INSERT INTO public.users (id, email, name, role, email_verified, created_at, updated_at)
  VALUES (
    NEW.id,
    LOWER(NEW.email),
    COALESCE(NEW.raw_user_meta_data->>'name', SPLIT_PART(NEW.email, '@', 1)),
    CASE
      WHEN LOWER(NEW.email) IN ('bienaodylan428@gmail.com', 'arielproduction23@gmail.com')
      THEN 'super_admin'
      ELSE 'customer'
    END,
    COALESCE(NEW.email_confirmed_at IS NOT NULL, FALSE),
    NOW(),
    NOW()
  )
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    name = COALESCE(EXCLUDED.name, public.users.name),
    role = CASE
      WHEN LOWER(EXCLUDED.email) IN ('bienaodylan428@gmail.com', 'arielproduction23@gmail.com')
      THEN 'super_admin'
      ELSE public.users.role
    END,
    email_verified = EXCLUDED.email_verified,
    updated_at = NOW();
  RETURN NEW;
END;
$function$;

-- Retirer lumierekacou2@gmail.com des administrateurs
UPDATE public.users
SET role = 'customer', updated_at = NOW()
WHERE LOWER(email) = 'lumierekacou2@gmail.com'
  AND role = 'super_admin';

-- Garantir le rôle super_admin aux deux administrateurs officiels déjà présents dans public.users
UPDATE public.users
SET role = 'super_admin', email_verified = TRUE, updated_at = NOW()
WHERE LOWER(email) IN (
  'bienaodylan428@gmail.com',
  'arielproduction23@gmail.com'
);

-- Insérer dans public.users tout administrateur officiel déjà présent dans auth.users mais absent de public.users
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

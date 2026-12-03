-- ============================================================================
-- LUMARÉEL — CORRECTION IMMÉDIATE DU DÉCLENCHEUR handle_new_user()
-- Cause corrigée :
--   public.users.username est NOT NULL. Le déclencheur précédent omettait la
--   colonne `username` et se déclenchait aussi à chaque connexion (UPDATE sur
--   auth.users.last_sign_in_at), ce qui faisait échouer la connexion et
--   l'inscription. Aucun compte ni mot de passe n'a été supprimé ou modifié.
--
-- Script 100 % idempotent — Copier-coller dans Supabase → SQL Editor → Run.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_existing_username TEXT;
  v_username TEXT;
  v_fallback TEXT := 'membre_' || substr(replace(NEW.id::text, '-', ''), 1, 10);
  v_clean_email TEXT := LOWER(BTRIM(COALESCE(NEW.email, '')));
  v_is_admin BOOLEAN := v_clean_email IN (
    'bienaodylan428@gmail.com',
    'arielproduction23@gmail.com'
  );
BEGIN
  -- Sur une simple connexion (UPDATE de last_sign_in_at, tokens, etc.), ne rien réécrire
  IF TG_OP = 'UPDATE'
     AND LOWER(COALESCE(OLD.email, '')) = v_clean_email
     AND (OLD.email_confirmed_at IS NOT NULL) = (NEW.email_confirmed_at IS NOT NULL)
     AND EXISTS (SELECT 1 FROM public.users u WHERE u.id = NEW.id) THEN
    RETURN NEW;
  END IF;

  -- Conserver le username existant si la ligne existe déjà
  SELECT u.username INTO v_existing_username
  FROM public.users u
  WHERE u.id = NEW.id
  LIMIT 1;

  IF v_existing_username IS NOT NULL AND BTRIM(v_existing_username) <> '' THEN
    v_username := v_existing_username;
  ELSE
    v_username := LOWER(BTRIM(COALESCE(NEW.raw_user_meta_data->>'username', '')));
    IF v_username !~ '^[a-z0-9][a-z0-9_]{2,19}$'
       OR v_username = ANY (ARRAY[
         'admin','administrator','lumareel','support','help','security',
         'official','staff','moderator','root','system','null','undefined'
       ])
       OR EXISTS (
         SELECT 1 FROM public.users u
         WHERE LOWER(u.username) = v_username AND u.id <> NEW.id
       ) THEN
      v_username := v_fallback;
    END IF;
  END IF;

  INSERT INTO public.users (id, email, name, username, role, email_verified, created_at, updated_at)
  VALUES (
    NEW.id,
    v_clean_email,
    COALESCE(NULLIF(BTRIM(NEW.raw_user_meta_data->>'name'), ''), v_username),
    v_username,
    CASE WHEN v_is_admin THEN 'super_admin' ELSE 'customer' END,
    TRUE,
    NOW(),
    NOW()
  )
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    name = COALESCE(NULLIF(public.users.name, ''), EXCLUDED.name),
    username = COALESCE(NULLIF(public.users.username, ''), EXCLUDED.username),
    role = CASE
      WHEN v_is_admin THEN 'super_admin'
      ELSE public.users.role
    END,
    email_verified = TRUE,
    updated_at = NOW();

  RETURN NEW;
END;
$function$;

-- Ne déclencher que sur INSERT (et changement réel d'e-mail), jamais sur last_sign_in_at
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT OR UPDATE OF email, email_confirmed_at ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- Confirmer les e-mails non confirmés sans jamais toucher aux mots de passe
UPDATE auth.users
SET email_confirmed_at = COALESCE(email_confirmed_at, NOW())
WHERE email_confirmed_at IS NULL;

-- Garantir la synchronisation des deux administrateurs officiels dans public.users
UPDATE public.users
SET role = 'super_admin', email_verified = TRUE, updated_at = NOW()
WHERE LOWER(email) IN ('bienaodylan428@gmail.com', 'arielproduction23@gmail.com');

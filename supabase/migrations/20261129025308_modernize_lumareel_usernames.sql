-- LUMAREEL: modern, human-readable usernames with no random fallback handles.
CREATE OR REPLACE FUNCTION public.is_lumareel_username_available(p_username text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_username text := lower(btrim(coalesce(p_username, '')));
BEGIN
  IF v_username !~ '^[a-z0-9][a-z0-9._]{1,22}[a-z0-9_]$'
     OR position('..' in v_username) > 0
     OR v_username = ANY (ARRAY[
       'admin','administrator','lumareel','support','help','security',
       'official','staff','moderator','root','system','null','undefined'
     ]) THEN
    RETURN false;
  END IF;

  RETURN NOT EXISTS (
    SELECT 1 FROM public.users u
    WHERE lower(u.username) = v_username
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_username text := lower(btrim(coalesce(NEW.raw_user_meta_data->>'username', '')));
  v_existing_username text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    SELECT username INTO v_existing_username
    FROM public.users
    WHERE id = NEW.id;
  END IF;

  -- OAuth legacy users without username metadata get a readable name-based handle,
  -- never a UUID/random sequence. Explicit signup usernames are always preserved.
  IF v_username = '' THEN
    v_username := coalesce(
      v_existing_username,
      left(
        trim(both '.' from lower(regexp_replace(
          coalesce(NEW.raw_user_meta_data->>'name', split_part(coalesce(NEW.email, ''), '@', 1)),
          '[^a-zA-Z0-9._]+', '.', 'g'
        ))),
        24
      )
    );
  END IF;

  IF v_username !~ '^[a-z0-9][a-z0-9._]{1,22}[a-z0-9_]$'
     OR position('..' in v_username) > 0
     OR v_username = ANY (ARRAY[
       'admin','administrator','lumareel','support','help','security',
       'official','staff','moderator','root','system','null','undefined'
     ]) THEN
    RAISE EXCEPTION 'Nom d’utilisateur invalide. Choisissez 3 à 24 caractères lisibles.'
      USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.users u
    WHERE lower(u.username) = v_username AND u.id <> NEW.id
  ) THEN
    RAISE EXCEPTION 'Ce nom d’utilisateur est déjà utilisé.'
      USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.users (id, email, name, role, email_verified, username, created_at, updated_at)
  VALUES (
    NEW.id,
    LOWER(NEW.email),
    COALESCE(NULLIF(NEW.raw_user_meta_data->>'name', ''), v_username),
    CASE WHEN LOWER(NEW.email) = 'bienaodylan428@gmail.com' THEN 'super_admin' ELSE 'customer' END,
    TRUE,
    v_username,
    NOW(),
    NOW()
  )
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    name = EXCLUDED.name,
    username = EXCLUDED.username,
    role = CASE WHEN LOWER(EXCLUDED.email) = 'bienaodylan428@gmail.com' THEN 'super_admin' ELSE public.users.role END,
    email_verified = TRUE,
    updated_at = NOW();

  RETURN NEW;
END;
$function$;

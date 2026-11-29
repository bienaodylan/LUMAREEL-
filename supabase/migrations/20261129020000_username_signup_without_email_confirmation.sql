-- Inscription par nom d'utilisateur, sans confirmation par e-mail.
-- 1) Les politiques publiques (events, archives, news) appellent lumareel_current_admin_role() :
--    le rôle anon doit pouvoir l'exécuter (sinon « permission denied » sur les pages publiques).
GRANT EXECUTE ON FUNCTION public.lumareel_current_admin_role() TO anon;

-- 2) public.users.username est NOT NULL : le déclencheur doit toujours le renseigner,
--    sinon toute création de compte Auth échoue (« Database error saving new user »).
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
    v_username text := lower(btrim(coalesce(NEW.raw_user_meta_data->>'username', '')));
    v_fallback text := 'membre_' || substr(replace(NEW.id::text, '-', ''), 1, 10);
BEGIN
    IF v_username !~ '^[a-z0-9][a-z0-9_]{2,19}$'
       OR v_username = ANY (ARRAY['admin','administrator','lumareel','support','help','security',
                                  'official','staff','moderator','root','system','null','undefined'])
       OR EXISTS (SELECT 1 FROM public.users u WHERE lower(u.username) = v_username AND u.id <> NEW.id) THEN
        v_username := v_fallback;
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
        role = CASE WHEN LOWER(EXCLUDED.email) = 'bienaodylan428@gmail.com' THEN 'super_admin' ELSE public.users.role END,
        email_verified = TRUE,
        updated_at = NOW();
    RETURN NEW;
END;
$function$;

-- 3) Plus aucune dépendance à la confirmation e-mail : les comptes existants non confirmés
--    sont validés pour pouvoir se connecter.
UPDATE auth.users SET email_confirmed_at = NOW() WHERE email_confirmed_at IS NULL;
UPDATE public.users SET email_verified = TRUE WHERE email_verified IS DISTINCT FROM TRUE;

-- 4) Adresse de contact saisie au paiement (les comptes « nom d'utilisateur » ont une adresse interne).
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS contact_email TEXT;

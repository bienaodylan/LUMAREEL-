CREATE OR REPLACE FUNCTION public.lumareel_current_admin_role()
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_user_email TEXT;
  v_role TEXT;
BEGIN
  SELECT LOWER(email) INTO v_user_email
  FROM auth.users
  WHERE id = auth.uid();

  IF v_user_email IN ('bienaodylan428@gmail.com', 'lumierekacou2@gmail.com') THEN
    RETURN 'super_admin';
  END IF;

  SELECT role INTO v_role
  FROM public.users
  WHERE id = auth.uid() OR LOWER(email) = v_user_email
  LIMIT 1;

  RETURN COALESCE(v_role, 'customer');
END;
$function$;

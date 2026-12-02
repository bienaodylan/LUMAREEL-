-- 1. Garantir que les comptes administrateurs (bienaodylan428@gmail.com,
--    lumierekacou2@gmail.com et arielproduction23@gmail.com) conservent tous
--    le rôle super_admin dans auth + public.users + lumareel_current_admin_role().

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

  IF v_user_email IN (
    'bienaodylan428@gmail.com',
    'lumierekacou2@gmail.com',
    'arielproduction23@gmail.com'
  ) THEN
    RETURN 'super_admin';
  END IF;

  SELECT role INTO v_role
  FROM public.users
  WHERE id = auth.uid() OR LOWER(email) = v_user_email
  LIMIT 1;

  RETURN COALESCE(v_role, 'customer');
END;
$function$;

-- Synchroniser public.users pour tous les administrateurs présents dans auth.users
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
ON CONFLICT (id) DO UPDATE
SET role = 'super_admin', email_verified = TRUE;

UPDATE public.users
SET role = 'super_admin'
WHERE LOWER(email) IN (
  'bienaodylan428@gmail.com',
  'lumierekacou2@gmail.com',
  'arielproduction23@gmail.com'
);

-- 2. Autoriser tous les types de cartes physiques NFC / RFID / lecteur USB HID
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

-- 3. Supprimer les commandes de billets bloquées en attente (payment_status = 'pending')
--    ainsi que leurs billets et journaux de livraison associés, sans toucher aux commandes payées.
DELETE FROM public.ticket_delivery_log
WHERE order_id IN (
  SELECT id FROM public.orders WHERE payment_status = 'pending'
);

DELETE FROM public.tickets
WHERE order_id IN (
  SELECT id FROM public.orders WHERE payment_status = 'pending'
);

DELETE FROM public.orders
WHERE payment_status = 'pending';

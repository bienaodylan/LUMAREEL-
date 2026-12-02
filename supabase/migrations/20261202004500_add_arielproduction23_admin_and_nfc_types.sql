-- Add arielproduction23@gmail.com to the super_admin allowlist and broaden NFC chip types
-- to support real physical NFC / RFID / USB HID readers alongside MIFARE DESFire.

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

UPDATE public.users
SET role = 'super_admin'
WHERE LOWER(email) IN (
  'bienaodylan428@gmail.com',
  'lumierekacou2@gmail.com',
  'arielproduction23@gmail.com'
);

-- Allow real standard NFC & RFID card types in membership_chip_credentials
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

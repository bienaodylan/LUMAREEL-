-- LUMAREEL: Refonte Mon compte, Ma page, avatars sécurisés, préférences & support membre
-- Non-destructif : réutilise public.users existant sans créer de table profil concurrente.

-- 1. Extension sécurisée de public.users
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS display_name TEXT,
  ADD COLUMN IF NOT EXISTS first_name TEXT,
  ADD COLUMN IF NOT EXISTS last_name TEXT,
  ADD COLUMN IF NOT EXISTS avatar_url TEXT,
  ADD COLUMN IF NOT EXISTS avatar_path TEXT,
  ADD COLUMN IF NOT EXISTS bio TEXT,
  ADD COLUMN IF NOT EXISTS phone TEXT,
  ADD COLUMN IF NOT EXISTS birth_date DATE,
  ADD COLUMN IF NOT EXISTS city TEXT,
  ADD COLUMN IF NOT EXISTS notification_preferences JSONB NOT NULL DEFAULT '{
    "ordersAndTickets": true,
    "newEvents": true,
    "favoriteArtistsAndEvents": true,
    "flashSales": true,
    "promotionsAndOffers": false,
    "lumareelNews": true,
    "clubAndBenefits": true
  }'::jsonb,
  ADD COLUMN IF NOT EXISTS privacy_preferences JSONB NOT NULL DEFAULT '{
    "showDisplayNameInClub": true,
    "personalizedRecommendations": true,
    "allowOrganizerEventUpdates": true
  }'::jsonb,
  ADD COLUMN IF NOT EXISTS deletion_requested_at TIMESTAMPTZ;

-- Rétro-remplissage sûr du nom affiché sans modifier email ni identifiant technique
UPDATE public.users
SET display_name = COALESCE(NULLIF(btrim(display_name), ''), NULLIF(btrim(name), ''), username)
WHERE display_name IS NULL OR btrim(display_name) = '';

-- 2. Politique RLS de mise à jour par le propriétaire authentifié (sans escalade de rôle ni changement d'email direct)
DROP POLICY IF EXISTS "users_self_update_profile" ON public.users;
CREATE POLICY "users_self_update_profile"
ON public.users
FOR UPDATE
TO authenticated
USING (
  id = auth.uid()
  OR lower(email) = lower((SELECT auth.jwt() ->> 'email'))
)
WITH CHECK (
  (id = auth.uid() OR lower(email) = lower((SELECT auth.jwt() ->> 'email')))
  AND lower(email) = lower((SELECT auth.jwt() ->> 'email'))
  AND role = (SELECT u.role FROM public.users u WHERE u.id = public.users.id)
);

-- 3. Table réelle des demandes Support & assistance liées à l'utilisateur authentifié
CREATE TABLE IF NOT EXISTS public.member_support_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  user_email TEXT NOT NULL,
  user_name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (
    category IN (
      'ticket_issue',
      'payment_issue',
      'order',
      'account',
      'lumareel_card',
      'gift_points',
      'other'
    )
  ),
  subject TEXT NOT NULL,
  order_reference TEXT,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('received', 'in_progress', 'resolved', 'closed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_member_support_requests_user_email
  ON public.member_support_requests (lower(user_email), created_at DESC);

ALTER TABLE public.member_support_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "member_support_self_select" ON public.member_support_requests;
CREATE POLICY "member_support_self_select"
ON public.member_support_requests
FOR SELECT
TO authenticated
USING (
  user_id = auth.uid()
  OR lower(user_email) = lower((SELECT auth.jwt() ->> 'email'))
);

DROP POLICY IF EXISTS "member_support_self_insert" ON public.member_support_requests;
CREATE POLICY "member_support_self_insert"
ON public.member_support_requests
FOR INSERT
TO authenticated
WITH CHECK (
  user_id = auth.uid()
  AND lower(user_email) = lower((SELECT auth.jwt() ->> 'email'))
);

-- 4. Bucket Supabase Storage dédié aux photos de profil : avatars/{user_id}/...
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'avatars',
  'avatars',
  TRUE,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = TRUE,
  file_size_limit = 5242880,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp'];

-- Lecture publique des photos de profil pour affichage cohérent dans l'application
DROP POLICY IF EXISTS "avatars_public_read" ON storage.objects;
CREATE POLICY "avatars_public_read"
ON storage.objects
FOR SELECT
TO public
USING (bucket_id = 'avatars');

-- Upload strictement limité au dossier de l'utilisateur authentifié : avatars/{auth.uid()}/...
DROP POLICY IF EXISTS "avatars_owner_insert" ON storage.objects;
CREATE POLICY "avatars_owner_insert"
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'avatars'
  AND auth.uid() IS NOT NULL
  AND (storage.foldername(name))[1] = auth.uid()::text
);

DROP POLICY IF EXISTS "avatars_owner_update" ON storage.objects;
CREATE POLICY "avatars_owner_update"
ON storage.objects
FOR UPDATE
TO authenticated
USING (
  bucket_id = 'avatars'
  AND auth.uid() IS NOT NULL
  AND (storage.foldername(name))[1] = auth.uid()::text
)
WITH CHECK (
  bucket_id = 'avatars'
  AND auth.uid() IS NOT NULL
  AND (storage.foldername(name))[1] = auth.uid()::text
);

DROP POLICY IF EXISTS "avatars_owner_delete" ON storage.objects;
CREATE POLICY "avatars_owner_delete"
ON storage.objects
FOR DELETE
TO authenticated
USING (
  bucket_id = 'avatars'
  AND auth.uid() IS NOT NULL
  AND (storage.foldername(name))[1] = auth.uid()::text
);

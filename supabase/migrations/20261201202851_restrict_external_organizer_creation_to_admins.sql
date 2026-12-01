DROP POLICY IF EXISTS "Public Insert Organizers" ON public.external_organizers;
REVOKE INSERT ON TABLE public.external_organizers FROM PUBLIC, anon;
GRANT INSERT ON TABLE public.external_organizers TO authenticated;

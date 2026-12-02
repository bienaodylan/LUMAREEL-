-- ============================================================================
-- LUMARÉEL ACCESS — SYSTÈME D'IDENTITÉ INDÉPENDANT DES COMPTES AGENTS
-- Migration 100 % idempotente (PostgreSQL 15+ / Supabase SQL Editor).
--
-- Garantie architecturale :
--   Les comptes agents LUMARÉEL ACCESS vivent dans public.access_accounts,
--   public.access_sessions et public.access_tokens — totalement isolés de
--   auth.users et public.users (comptes clients LUMARÉEL).
--   Une même adresse e-mail peut coexister comme client LUMARÉEL ET comme
--   agent LUMARÉEL ACCESS avec deux mots de passe, deux sessions, deux profils
--   et deux cycles de vie totalement indépendants.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. COMPTES AGENTS INDÉPENDANTS (aucune dépendance à auth.users ni public.users)
CREATE TABLE IF NOT EXISTS public.access_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL,
  first_name TEXT NOT NULL DEFAULT '',
  last_name TEXT NOT NULL DEFAULT '',
  full_name TEXT NOT NULL,
  phone TEXT,
  avatar_url TEXT,
  password_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending_verification'
    CHECK (status IN ('pending_verification', 'active', 'suspended', 'disabled')),
  status_reason TEXT,
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  email_verified_at TIMESTAMPTZ,
  pending_email TEXT,
  activated_at TIMESTAMPTZ,
  allow_multi_device BOOLEAN NOT NULL DEFAULT FALSE,
  last_login_at TIMESTAMPTZ,
  suspended_at TIMESTAMPTZ,
  disabled_at TIMESTAMPTZ,
  created_by_invitation_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_access_accounts_email_lower
  ON public.access_accounts (lower(email));
CREATE INDEX IF NOT EXISTS idx_access_accounts_status
  ON public.access_accounts (status);

-- 2. SESSIONS INDÉPENDANTES LUMARÉEL ACCESS (jamais partagées avec les sessions client)
CREATE TABLE IF NOT EXISTS public.access_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.access_accounts(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  device_id TEXT,
  device_label TEXT,
  user_agent TEXT,
  ip_hint TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ,
  revoke_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_access_sessions_account
  ON public.access_sessions (account_id, revoked_at);
CREATE INDEX IF NOT EXISTS idx_access_sessions_expires
  ON public.access_sessions (expires_at);

-- 3. JETONS À USAGE UNIQUE HACHÉS SHA-256 (vérification email, changement email, reset mot de passe)
CREATE TABLE IF NOT EXISTS public.access_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.access_accounts(id) ON DELETE CASCADE,
  token_type TEXT NOT NULL
    CHECK (token_type IN ('email_verify', 'email_change', 'password_reset')),
  token_hash TEXT NOT NULL UNIQUE,
  target_email TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_access_tokens_account_type
  ON public.access_tokens (account_id, token_type, created_at DESC);

-- 4. JOURNAL D'AUDIT INDÉPENDANT ACCESS (invitations, inscriptions, vérifications, appareils, suspensions)
CREATE TABLE IF NOT EXISTS public.access_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_type TEXT NOT NULL CHECK (actor_type IN ('admin', 'agent', 'system')),
  actor_id TEXT,
  actor_email TEXT,
  account_id UUID REFERENCES public.access_accounts(id) ON DELETE SET NULL,
  invitation_id UUID,
  action TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_hint TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_access_audit_logs_created
  ON public.access_audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_access_audit_logs_account
  ON public.access_audit_logs (account_id, created_at DESC);

-- 5. EXTENSION NON DESTRUCTIVE DE public.access_agent_invitations
--    Permet les invitations sans événement obligatoire, Nom/Prénom séparés,
--    message personnalisé et suivi complet des 8 statuts d'invitation.
DO $$
BEGIN
  IF to_regclass('public.access_agent_invitations') IS NOT NULL THEN
    ALTER TABLE public.access_agent_invitations
      ALTER COLUMN event_id DROP NOT NULL;

    ALTER TABLE public.access_agent_invitations
      ADD COLUMN IF NOT EXISTS first_name TEXT,
      ADD COLUMN IF NOT EXISTS last_name TEXT,
      ADD COLUMN IF NOT EXISTS custom_message TEXT,
      ADD COLUMN IF NOT EXISTS sent_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS started_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS activated_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS account_id UUID REFERENCES public.access_accounts(id) ON DELETE SET NULL;

    ALTER TABLE public.access_agent_invitations
      DROP CONSTRAINT IF EXISTS access_agent_invitations_status_check;

    ALTER TABLE public.access_agent_invitations
      ADD CONSTRAINT access_agent_invitations_status_check
      CHECK (
        status IN (
          'created',
          'sent',
          'pending',
          'started',
          'accepted',
          'activated',
          'expired',
          'revoked'
        )
      );
  END IF;
END;
$$;

-- 6. EXTENSION NON DESTRUCTIVE DE public.access_agent_devices
--    Ajoute la vérification de défi cryptographique ECDSA P-256 côté serveur.
DO $$
BEGIN
  IF to_regclass('public.access_agent_devices') IS NOT NULL THEN
    ALTER TABLE public.access_agent_devices
      ADD COLUMN IF NOT EXISTS verified_signature BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS last_challenge_verified_at TIMESTAMPTZ;
  END IF;
END;
$$;

-- 7. ISOLATION RLS STRICTE : AUCUN ACCÈS DIRECT ANON OU CLIENT AUTHENTICATED
--    Seules les routes serveur (service_role) manipulent les identités, mots de passe,
--    sessions et jetons ACCESS. Un client Supabase Auth ne peut jamais lire ni écrire ici.
ALTER TABLE public.access_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.access_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.access_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.access_audit_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
  public.access_accounts,
  public.access_sessions,
  public.access_tokens,
  public.access_audit_logs
FROM PUBLIC, anon, authenticated;

GRANT ALL ON TABLE
  public.access_accounts,
  public.access_sessions,
  public.access_tokens,
  public.access_audit_logs
TO service_role;

NOTIFY pgrst, 'reload schema';

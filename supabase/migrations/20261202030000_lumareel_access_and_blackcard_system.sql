-- ============================================================================
-- LUMARÉEL ACCESS & LUMARÉEL BLACK CARD — CENTRAL INFRASTRUCTURE MIGRATION
-- Single Supabase PostgreSQL database: extends existing events, tickets, users,
-- membership_cards, and transactional_emails without duplicating core tables.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. ACCESS GATES (per real event, linked to real ticket categories)
CREATE TABLE IF NOT EXISTS public.access_gates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id TEXT NOT NULL,
  name TEXT NOT NULL,
  gate_type TEXT NOT NULL DEFAULT 'standard',
  allowed_categories TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  opens_at TIMESTAMPTZ,
  closes_at TIMESTAMPTZ,
  offline_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_access_gates_event ON public.access_gates (event_id);
CREATE INDEX IF NOT EXISTS idx_access_gates_active ON public.access_gates (event_id, is_active);

-- 3. ACCESS AGENT INVITATIONS (single-use, SHA-256 hashed token, expirable, revocable)
CREATE TABLE IF NOT EXISTS public.access_agent_invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash TEXT NOT NULL UNIQUE,
  agent_email TEXT NOT NULL,
  agent_name TEXT NOT NULL,
  agent_phone TEXT,
  event_id TEXT NOT NULL,
  primary_gate_id UUID REFERENCES public.access_gates(id) ON DELETE SET NULL,
  allowed_gate_ids UUID[] NOT NULL DEFAULT '{}'::UUID[],
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'expired', 'revoked')),
  invited_by TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  accepted_at TIMESTAMPTZ,
  accepted_user_id TEXT,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_access_invitations_email ON public.access_agent_invitations (lower(agent_email));
CREATE INDEX IF NOT EXISTS idx_access_invitations_event ON public.access_agent_invitations (event_id, status);

-- 4. ACCESS AGENT ASSIGNMENTS (reusable personal agent account mapped to event & gates)
CREATE TABLE IF NOT EXISTS public.access_agent_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_user_id TEXT NOT NULL,
  agent_email TEXT NOT NULL,
  agent_name TEXT NOT NULL,
  agent_phone TEXT,
  event_id TEXT NOT NULL,
  primary_gate_id UUID REFERENCES public.access_gates(id) ON DELETE SET NULL,
  allowed_gate_ids UUID[] NOT NULL DEFAULT '{}'::UUID[],
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'suspended', 'completed', 'revoked')),
  notes TEXT,
  assigned_by TEXT,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (agent_user_id, event_id)
);

CREATE INDEX IF NOT EXISTS idx_access_assignments_user ON public.access_agent_assignments (agent_user_id, status);
CREATE INDEX IF NOT EXISTS idx_access_assignments_event ON public.access_agent_assignments (event_id, status);

-- 5. ACCESS AGENT DEVICES (1 active device per agent, WebCrypto ECDSA P-256 public key)
CREATE TABLE IF NOT EXISTS public.access_agent_devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_user_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  device_label TEXT,
  public_key_jwk JSONB NOT NULL,
  platform TEXT,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'revoked')),
  bound_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ,
  revoked_by TEXT,
  revoke_reason TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS access_agent_devices_one_active_idx
  ON public.access_agent_devices (agent_user_id)
  WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_access_devices_user ON public.access_agent_devices (agent_user_id, device_id);

-- 6. ACCESS SCAN LOGS (append-only central journal across all gates & devices)
CREATE TABLE IF NOT EXISTS public.access_scan_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key TEXT NOT NULL UNIQUE,
  event_id TEXT,
  gate_id UUID REFERENCES public.access_gates(id) ON DELETE SET NULL,
  gate_name TEXT,
  agent_user_id TEXT,
  agent_name TEXT,
  device_id TEXT,
  ticket_id TEXT,
  ticket_serial TEXT,
  ticket_category TEXT,
  scanned_code_hash TEXT,
  result TEXT NOT NULL
    CHECK (result IN (
      'accepted',
      'already_used',
      'invalid',
      'wrong_event',
      'wrong_gate',
      'payment_pending',
      'cancelled',
      'offline_conflict',
      'unauthorized_agent'
    )),
  reason TEXT,
  scan_mode TEXT NOT NULL DEFAULT 'online'
    CHECK (scan_mode IN ('online', 'offline_synced', 'manual')),
  client_scanned_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_access_scan_logs_event_time ON public.access_scan_logs (event_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_access_scan_logs_gate_time ON public.access_scan_logs (gate_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_access_scan_logs_agent_time ON public.access_scan_logs (agent_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_access_scan_logs_result ON public.access_scan_logs (result);

-- 7. STRICT ROW LEVEL SECURITY (RLS)
ALTER TABLE public.access_gates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.access_agent_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.access_agent_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.access_agent_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.access_scan_logs ENABLE ROW LEVEL SECURITY;

-- Helper check for super_admin role in public.users (never trusts client-editable user_metadata)
CREATE OR REPLACE FUNCTION public.is_lumareel_super_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.users u
    WHERE u.id = auth.uid()::text
      AND u.role = 'super_admin'
  );
$$;

-- access_gates policies
DROP POLICY IF EXISTS access_gates_admin_all ON public.access_gates;
CREATE POLICY access_gates_admin_all ON public.access_gates
  FOR ALL USING (public.is_lumareel_super_admin())
  WITH CHECK (public.is_lumareel_super_admin());

DROP POLICY IF EXISTS access_gates_agent_read ON public.access_gates;
CREATE POLICY access_gates_agent_read ON public.access_gates
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.access_agent_assignments a
      WHERE a.agent_user_id = auth.uid()::text
        AND a.status = 'active'
        AND a.event_id = access_gates.event_id
        AND (
          a.primary_gate_id = access_gates.id
          OR access_gates.id = ANY(a.allowed_gate_ids)
        )
    )
  );

-- access_agent_invitations policies (admin only via client; token lookup goes through service API)
DROP POLICY IF EXISTS access_invitations_admin_all ON public.access_agent_invitations;
CREATE POLICY access_invitations_admin_all ON public.access_agent_invitations
  FOR ALL USING (public.is_lumareel_super_admin())
  WITH CHECK (public.is_lumareel_super_admin());

-- access_agent_assignments policies
DROP POLICY IF EXISTS access_assignments_admin_all ON public.access_agent_assignments;
CREATE POLICY access_assignments_admin_all ON public.access_agent_assignments
  FOR ALL USING (public.is_lumareel_super_admin())
  WITH CHECK (public.is_lumareel_super_admin());

DROP POLICY IF EXISTS access_assignments_agent_read_own ON public.access_agent_assignments;
CREATE POLICY access_assignments_agent_read_own ON public.access_agent_assignments
  FOR SELECT USING (agent_user_id = auth.uid()::text);

-- access_agent_devices policies
DROP POLICY IF EXISTS access_devices_admin_all ON public.access_agent_devices;
CREATE POLICY access_devices_admin_all ON public.access_agent_devices
  FOR ALL USING (public.is_lumareel_super_admin())
  WITH CHECK (public.is_lumareel_super_admin());

DROP POLICY IF EXISTS access_devices_agent_read_own ON public.access_agent_devices;
CREATE POLICY access_devices_agent_read_own ON public.access_agent_devices
  FOR SELECT USING (agent_user_id = auth.uid()::text);

-- access_scan_logs policies (append-only: NO update/delete for agents)
DROP POLICY IF EXISTS access_scan_logs_admin_read ON public.access_scan_logs;
CREATE POLICY access_scan_logs_admin_read ON public.access_scan_logs
  FOR SELECT USING (public.is_lumareel_super_admin());

DROP POLICY IF EXISTS access_scan_logs_agent_read_own ON public.access_scan_logs;
CREATE POLICY access_scan_logs_agent_read_own ON public.access_scan_logs
  FOR SELECT USING (agent_user_id = auth.uid()::text);

-- 8. ATOMIC TICKET VERIFICATION & CHECK-IN RPC (prevents concurrent multi-gate double scan)
CREATE OR REPLACE FUNCTION public.verify_lumareel_access_ticket(
  p_ticket_code TEXT,
  p_event_id TEXT,
  p_gate_id UUID,
  p_gate_name TEXT,
  p_allowed_categories TEXT[],
  p_agent_user_id TEXT,
  p_agent_name TEXT,
  p_device_id TEXT,
  p_idempotency_key TEXT,
  p_scan_mode TEXT DEFAULT 'online',
  p_client_scanned_at TIMESTAMPTZ DEFAULT NOW()
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing_log public.access_scan_logs%ROWTYPE;
  v_ticket public.tickets%ROWTYPE;
  v_order_status TEXT;
  v_code TEXT := btrim(coalesce(p_ticket_code, ''));
  v_code_hash TEXT := encode(digest(btrim(coalesce(p_ticket_code, '')), 'sha256'), 'hex');
  v_now TIMESTAMPTZ := NOW();
  v_checked_label TEXT := coalesce(nullif(btrim(p_agent_name), ''), 'Agent') || ' · ' || coalesce(nullif(btrim(p_gate_name), ''), 'Porte');
  v_allowed BOOLEAN := TRUE;
  v_result TEXT := 'invalid';
  v_reason TEXT := '';
BEGIN
  -- 1. Idempotency check (safe retries & offline sync deduplication)
  SELECT * INTO v_existing_log
  FROM public.access_scan_logs
  WHERE idempotency_key = p_idempotency_key
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'valid', (v_existing_log.result = 'accepted'),
      'status', upper(v_existing_log.result),
      'deduplicated', TRUE,
      'reason', v_existing_log.reason,
      'gate', v_existing_log.gate_name,
      'ticketId', v_existing_log.ticket_id,
      'serialNumber', v_existing_log.ticket_serial,
      'categoryName', v_existing_log.ticket_category
    );
  END IF;

  -- 2. Lock ticket row FOR UPDATE so two concurrent gates cannot both accept the same ticket
  SELECT * INTO v_ticket
  FROM public.tickets
  WHERE token = v_code OR serial_number = v_code OR id = v_code
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    v_result := 'invalid';
    v_reason := 'Billet introuvable dans le registre LUMARÉEL.';
    INSERT INTO public.access_scan_logs (
      idempotency_key, event_id, gate_id, gate_name, agent_user_id, agent_name,
      device_id, scanned_code_hash, result, reason, scan_mode, client_scanned_at
    ) VALUES (
      p_idempotency_key, p_event_id, p_gate_id, p_gate_name, p_agent_user_id, p_agent_name,
      p_device_id, v_code_hash, v_result, v_reason, p_scan_mode, p_client_scanned_at
    );
    RETURN jsonb_build_object('valid', FALSE, 'status', 'INVALID', 'error', v_reason);
  END IF;

  -- 3. Check event match
  IF p_event_id IS NOT NULL AND p_event_id <> '' AND v_ticket.event_id IS NOT NULL AND v_ticket.event_id <> p_event_id THEN
    v_result := 'wrong_event';
    v_reason := 'Ce billet correspond à un autre événement (' || coalesce(v_ticket.event_title, 'Autre concert') || ').';
    INSERT INTO public.access_scan_logs (
      idempotency_key, event_id, gate_id, gate_name, agent_user_id, agent_name,
      device_id, ticket_id, ticket_serial, ticket_category, scanned_code_hash,
      result, reason, scan_mode, client_scanned_at
    ) VALUES (
      p_idempotency_key, p_event_id, p_gate_id, p_gate_name, p_agent_user_id, p_agent_name,
      p_device_id, v_ticket.id, v_ticket.serial_number, v_ticket.category_name, v_code_hash,
      v_result, v_reason, p_scan_mode, p_client_scanned_at
    );
    RETURN jsonb_build_object(
      'valid', FALSE,
      'status', 'WRONG_EVENT',
      'error', v_reason,
      'ticket', jsonb_build_object(
        'id', v_ticket.id,
        'serialNumber', v_ticket.serial_number,
        'categoryName', v_ticket.category_name,
        'eventTitle', v_ticket.event_title,
        'holderName', v_ticket.holder_name
      )
    );
  END IF;

  -- 4. Check gate category restrictions
  IF p_allowed_categories IS NOT NULL AND array_length(p_allowed_categories, 1) > 0 THEN
    SELECT EXISTS (
      SELECT 1 FROM unnest(p_allowed_categories) AS c
      WHERE lower(btrim(c)) = lower(btrim(coalesce(v_ticket.category_name, '')))
         OR lower(btrim(c)) = lower(btrim(coalesce(v_ticket.category_id, '')))
    ) INTO v_allowed;

    IF NOT v_allowed THEN
      v_result := 'wrong_gate';
      v_reason := 'Catégorie « ' || coalesce(v_ticket.category_name, 'Standard') || ' » non autorisée sur ' || coalesce(p_gate_name, 'cette porte') || '.';
      INSERT INTO public.access_scan_logs (
        idempotency_key, event_id, gate_id, gate_name, agent_user_id, agent_name,
        device_id, ticket_id, ticket_serial, ticket_category, scanned_code_hash,
        result, reason, scan_mode, client_scanned_at
      ) VALUES (
        p_idempotency_key, p_event_id, p_gate_id, p_gate_name, p_agent_user_id, p_agent_name,
        p_device_id, v_ticket.id, v_ticket.serial_number, v_ticket.category_name, v_code_hash,
        v_result, v_reason, p_scan_mode, p_client_scanned_at
      );
      RETURN jsonb_build_object(
        'valid', FALSE,
        'status', 'WRONG_GATE',
        'error', v_reason,
        'gate', p_gate_name,
        'ticket', jsonb_build_object(
          'id', v_ticket.id,
          'serialNumber', v_ticket.serial_number,
          'categoryName', v_ticket.category_name,
          'eventTitle', v_ticket.event_title,
          'holderName', v_ticket.holder_name
        )
      );
    END IF;
  END IF;

  -- 5. Verify order payment confirmation
  IF v_ticket.order_id IS NOT NULL THEN
    SELECT payment_status INTO v_order_status FROM public.orders WHERE id = v_ticket.order_id LIMIT 1;
    IF v_order_status IS NOT NULL AND v_order_status <> 'completed' THEN
      v_result := 'payment_pending';
      v_reason := 'Paiement non confirmé pour ce billet.';
      INSERT INTO public.access_scan_logs (
        idempotency_key, event_id, gate_id, gate_name, agent_user_id, agent_name,
        device_id, ticket_id, ticket_serial, ticket_category, scanned_code_hash,
        result, reason, scan_mode, client_scanned_at
      ) VALUES (
        p_idempotency_key, p_event_id, p_gate_id, p_gate_name, p_agent_user_id, p_agent_name,
        p_device_id, v_ticket.id, v_ticket.serial_number, v_ticket.category_name, v_code_hash,
        v_result, v_reason, p_scan_mode, p_client_scanned_at
      );
      RETURN jsonb_build_object('valid', FALSE, 'status', 'PAYMENT_PENDING', 'error', v_reason);
    END IF;
  END IF;

  -- 6. Check if already used (and flag offline_conflict when syncing an offline scan)
  IF v_ticket.status IN ('used', 'checked_in') THEN
    v_result := CASE WHEN p_scan_mode = 'offline_synced' THEN 'offline_conflict' ELSE 'already_used' END;
    v_reason := 'Billet déjà scanné (' || coalesce(v_ticket.checked_in_by, 'autre porte') || ').';
    INSERT INTO public.access_scan_logs (
      idempotency_key, event_id, gate_id, gate_name, agent_user_id, agent_name,
      device_id, ticket_id, ticket_serial, ticket_category, scanned_code_hash,
      result, reason, scan_mode, client_scanned_at
    ) VALUES (
      p_idempotency_key, p_event_id, p_gate_id, p_gate_name, p_agent_user_id, p_agent_name,
      p_device_id, v_ticket.id, v_ticket.serial_number, v_ticket.category_name, v_code_hash,
      v_result, v_reason, p_scan_mode, p_client_scanned_at
    );
    RETURN jsonb_build_object(
      'valid', FALSE,
      'status', CASE WHEN p_scan_mode = 'offline_synced' THEN 'OFFLINE_CONFLICT' ELSE 'ALREADY_USED' END,
      'error', v_reason,
      'scannedAt', v_ticket.checked_in_at,
      'scannedBy', v_ticket.checked_in_by,
      'ticket', jsonb_build_object(
        'id', v_ticket.id,
        'serialNumber', v_ticket.serial_number,
        'categoryName', v_ticket.category_name,
        'eventTitle', v_ticket.event_title,
        'holderName', v_ticket.holder_name
      )
    );
  END IF;

  IF v_ticket.status IN ('cancelled', 'revoked', 'refunded') THEN
    v_result := 'cancelled';
    v_reason := 'Billet annulé ou révoqué.';
    INSERT INTO public.access_scan_logs (
      idempotency_key, event_id, gate_id, gate_name, agent_user_id, agent_name,
      device_id, ticket_id, ticket_serial, ticket_category, scanned_code_hash,
      result, reason, scan_mode, client_scanned_at
    ) VALUES (
      p_idempotency_key, p_event_id, p_gate_id, p_gate_name, p_agent_user_id, p_agent_name,
      p_device_id, v_ticket.id, v_ticket.serial_number, v_ticket.category_name, v_code_hash,
      v_result, v_reason, p_scan_mode, p_client_scanned_at
    );
    RETURN jsonb_build_object('valid', FALSE, 'status', 'CANCELLED', 'error', v_reason);
  END IF;

  IF v_ticket.status <> 'valid' THEN
    v_result := 'invalid';
    v_reason := 'Statut de billet non autorisé (' || coalesce(v_ticket.status, 'inconnu') || ').';
    INSERT INTO public.access_scan_logs (
      idempotency_key, event_id, gate_id, gate_name, agent_user_id, agent_name,
      device_id, ticket_id, ticket_serial, ticket_category, scanned_code_hash,
      result, reason, scan_mode, client_scanned_at
    ) VALUES (
      p_idempotency_key, p_event_id, p_gate_id, p_gate_name, p_agent_user_id, p_agent_name,
      p_device_id, v_ticket.id, v_ticket.serial_number, v_ticket.category_name, v_code_hash,
      v_result, v_reason, p_scan_mode, p_client_scanned_at
    );
    RETURN jsonb_build_object('valid', FALSE, 'status', 'INVALID', 'error', v_reason);
  END IF;

  -- 7. Atomically mark ticket as used & insert append-only scan log
  UPDATE public.tickets
  SET status = 'used',
      checked_in_at = v_now,
      checked_in_by = v_checked_label
  WHERE id = v_ticket.id AND status = 'valid';

  v_result := 'accepted';
  v_reason := 'Accès validé.';
  INSERT INTO public.access_scan_logs (
    idempotency_key, event_id, gate_id, gate_name, agent_user_id, agent_name,
    device_id, ticket_id, ticket_serial, ticket_category, scanned_code_hash,
    result, reason, scan_mode, client_scanned_at
  ) VALUES (
    p_idempotency_key, coalesce(p_event_id, v_ticket.event_id), p_gate_id, p_gate_name,
    p_agent_user_id, p_agent_name, p_device_id, v_ticket.id, v_ticket.serial_number,
    v_ticket.category_name, v_code_hash, v_result, v_reason, p_scan_mode, p_client_scanned_at
  );

  RETURN jsonb_build_object(
    'valid', TRUE,
    'status', 'ACCEPTED',
    'gate', p_gate_name,
    'scannedAt', v_now,
    'ticket', jsonb_build_object(
      'id', v_ticket.id,
      'serialNumber', v_ticket.serial_number,
      'categoryName', v_ticket.category_name,
      'eventTitle', v_ticket.event_title,
      'holderName', v_ticket.holder_name
    )
  );
END;
$$;

-- 9. Enforce strictly ONE active/pending LUMARÉEL Black Card per email address
-- Guarded so legacy duplicate test records cannot block LUMARÉEL ACCESS table creation
DO $$
BEGIN
  CREATE UNIQUE INDEX IF NOT EXISTS membership_cards_one_active_per_email_idx
    ON public.membership_cards (lower(cardholder_email))
    WHERE card_status IN ('active', 'pending');
EXCEPTION
  WHEN unique_violation THEN
    RAISE NOTICE 'Index unique membership_cards_one_active_per_email_idx différé : des doublons de test existent déjà dans public.membership_cards (la règle reste appliquée côté serveur).';
  WHEN undefined_table OR undefined_column THEN
    RAISE NOTICE 'Table/colonne public.membership_cards non trouvée : index unique ignoré.';
END;
$$;

-- 10. Explicit grants for Supabase PostgREST roles & immediate schema cache reload
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON TABLE
  public.access_gates,
  public.access_agent_invitations,
  public.access_agent_assignments,
  public.access_agent_devices,
  public.access_scan_logs
TO service_role;
GRANT SELECT ON TABLE
  public.access_gates,
  public.access_agent_assignments,
  public.access_agent_devices,
  public.access_scan_logs
TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_lumareel_super_admin() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.verify_lumareel_access_ticket(
  TEXT, TEXT, UUID, TEXT, TEXT[], TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ
) TO service_role;

NOTIFY pgrst, 'reload schema';

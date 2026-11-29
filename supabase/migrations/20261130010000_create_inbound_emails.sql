-- Resend inbound email storage for LUMARÉEL CO.
create table if not exists public.inbound_emails (
  id uuid primary key default gen_random_uuid(),
  provider_event_id text not null unique,
  provider_email_id text not null unique,
  sender text not null,
  recipients text[] not null default '{}',
  cc text[] not null default '{}',
  bcc text[] not null default '{}',
  subject text not null default '',
  text_body text,
  html_body text,
  message_id text,
  attachments jsonb not null default '[]'::jsonb,
  raw_metadata jsonb not null default '{}'::jsonb,
  received_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists inbound_emails_received_at_idx
  on public.inbound_emails (received_at desc);

alter table public.inbound_emails enable row level security;
-- No client-facing policies: only the server-side service role may access this table.

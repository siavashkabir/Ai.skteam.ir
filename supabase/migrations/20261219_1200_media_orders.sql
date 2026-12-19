-- Separate paid orders for video and music (not paid from the chat credit balance).
--
-- A member creates an invoice (status pending_owner_approval). The owner checks the card-to-card
-- payment and approves or rejects it. Only an approved invoice creates and runs the media job, for
-- the invoice owner. Without this table the same orders are kept in audit_logs (action media.order).

create table if not exists public.media_orders (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('video.generate', 'music.generate')),
  status text not null default 'pending_owner_approval'
    check (status in ('pending_owner_approval', 'approved', 'rejected', 'completed', 'failed')),
  prompt text not null default '',
  params jsonb not null default '{}'::jsonb,
  price_minor bigint not null check (price_minor >= 0),
  currency text not null default 'IRR',
  job_id uuid null references public.media_jobs(id) on delete set null,
  approved_by uuid null references public.profiles(id) on delete set null,
  approved_at timestamptz null,
  error text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists media_orders_owner_idx
  on public.media_orders (owner_id, created_at desc);
create index if not exists media_orders_status_idx
  on public.media_orders (status, created_at desc);

alter table public.media_orders enable row level security;
revoke all on table public.media_orders from anon, authenticated;

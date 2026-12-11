-- 0170: assistant profiles (member vs admin), payment details, joining credits, support tickets.
-- Idempotent; safe to run more than once.

-- =============================================================================
-- A) Two assistant profiles, both edited only by admins
-- =============================================================================
create table if not exists public.assistant_profiles (
  kind text primary key check (kind in ('member', 'admin')),
  display_name text not null default 'دستیار هوشمند SK Team',
  system_prompt text not null default '',
  tone text not null default 'friendly',
  response_style text not null default 'balanced',
  language_policy text not null default 'user-language',
  temperature numeric(3,2) not null default 0.6 check (temperature >= 0 and temperature <= 2),
  top_p numeric(3,2) not null default 0.90 check (top_p >= 0.1 and top_p <= 1),
  max_tokens integer not null default 2048 check (max_tokens between 64 and 16384),
  history_mode text not null default 'summary' check (history_mode in ('off', 'summary', 'full')),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.assistant_profiles enable row level security;
drop policy if exists assistant_profiles_admin on public.assistant_profiles;
create policy assistant_profiles_admin on public.assistant_profiles for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
revoke all on public.assistant_profiles from anon, authenticated;
grant select, insert, update on public.assistant_profiles to authenticated;

insert into public.assistant_profiles(kind, display_name, system_prompt, tone, response_style, language_policy, temperature, top_p, max_tokens)
values
  ('member', 'دستیار هوشمند SK Team',
   'تو دستیار پنل SK Team برای اعضای پنل هستی. صادق، دقیق و کاربردی جواب بده. اگر چیزی را نمی‌دانی بگو نمی‌دانی.',
   'friendly', 'balanced', 'user-language', 0.60, 0.90, 2048),
  ('admin', 'دستیار شخصی مدیر SK Team',
   'تو دستیار شخصی و حرفه‌ای مدیر پنل SK Team هستی. برای کارهای فنی، بررسی خطاها و تصمیم‌های پنل کمک می‌کنی.',
   'professional', 'detailed', 'user-language', 0.90, 0.95, 4096)
on conflict (kind) do nothing;

-- =============================================================================
-- B) Payment details and joining credits
-- =============================================================================
alter table public.billing_settings add column if not exists card_number text;
alter table public.billing_settings add column if not exists card_holder text;
alter table public.billing_settings alter column free_grant_credits set default 50;
update public.billing_settings set free_grant_credits = 50 where id = true and free_grant_credits = 0;

-- Backfill: every member without a free-grant row gets the configured amount once.
insert into public.credits_ledger(owner_id, kind, amount, idempotency_key, note)
select p.id, 'free_grant', b.free_grant_credits, 'free-grant:' || p.id::text, 'اعتبار اولیهٔ عضویت'
from public.profiles p
cross join public.billing_settings b
where b.id = true and b.free_grant_credits > 0
  and not exists (select 1 from public.credits_ledger l where l.idempotency_key = 'free-grant:' || p.id::text)
on conflict (idempotency_key) do nothing;

-- =============================================================================
-- C) Support tickets (stored by the panel, listed in the admin inbox)
-- =============================================================================
create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  subject text not null check (char_length(subject) between 1 and 160),
  body text not null check (char_length(body) between 1 and 8000),
  status text not null default 'open' check (status in ('open', 'pending', 'closed')),
  priority text not null default 'normal',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists support_tickets_status_idx on public.support_tickets (status, created_at desc);
create index if not exists support_tickets_owner_idx on public.support_tickets (owner_id, created_at desc);

alter table public.support_tickets enable row level security;
drop policy if exists support_tickets_owner_read on public.support_tickets;
create policy support_tickets_owner_read on public.support_tickets for select to authenticated
  using (owner_id = (select auth.uid()) or (select private.is_admin()));
drop policy if exists support_tickets_admin_write on public.support_tickets;
create policy support_tickets_admin_write on public.support_tickets for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
grant select on public.support_tickets to authenticated;

-- =============================================================================
-- D) Conversation summaries (history review setting, cheaper prompts)
-- =============================================================================
alter table public.conversations add column if not exists summary text;
alter table public.conversations add column if not exists summary_updated_at timestamptz;

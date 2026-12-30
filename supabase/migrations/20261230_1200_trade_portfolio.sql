-- Personal trade portfolio for each panel user.
--
-- One row per (owner, asset): amount, average buy price and buy date. Prices are stored in Rial
-- for IRR assets (usd_irt, gold18_irt, ...) and in US Dollar for USD assets (btc_usd, ...).
-- The owner is the only one who can read or change rows; the server's assistant reads with the
-- same owner filter.

create table if not exists public.trade_portfolios (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  asset_id text not null check (asset_id in (
    'usd_irt', 'eur_irt', 'gold18_irt', 'gold24_irt', 'coin_emami_irt',
    'gold_ounce_usd', 'btc_usd', 'eth_usd', 'doge_usd'
  )),
  quantity numeric(28, 8) not null check (quantity > 0),
  avg_buy_price numeric(28, 8) not null check (avg_buy_price > 0),
  buy_date date not null default current_date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, asset_id)
);

create index if not exists trade_portfolios_owner_idx
  on public.trade_portfolios (owner_id, updated_at desc);

alter table public.trade_portfolios enable row level security;

drop policy if exists trade_portfolios_owner_all on public.trade_portfolios;
create policy trade_portfolios_owner_all on public.trade_portfolios
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

revoke all on table public.trade_portfolios from anon;
grant select, insert, update, delete on table public.trade_portfolios to authenticated;
grant all on table public.trade_portfolios to service_role;

comment on table public.trade_portfolios is
  'Personal holdings of one panel member: one row per asset with amount, average buy price, buy date and owner-only RLS.';

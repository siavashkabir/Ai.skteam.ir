-- Coding tables and per-member Turso were created with RLS policies but no table GRANTs for the
-- authenticated role. The panel uses the member session (not service role), so every query failed
-- with 42501 "permission denied for table ...". Grant the four actions and re-assert owner RLS.
grant usage on schema public to authenticated;

grant select, insert, update, delete on table public.coding_runs to authenticated;
grant select, insert, update, delete on table public.coding_agent_runs to authenticated;
grant select, insert, update, delete on table public.coding_approvals to authenticated;
grant select, insert, update, delete on table public.member_turso to authenticated;

revoke all on table public.coding_runs from anon;
revoke all on table public.coding_agent_runs from anon;
revoke all on table public.coding_approvals from anon;
revoke all on table public.member_turso from anon;

alter table public.coding_runs enable row level security;
alter table public.coding_agent_runs enable row level security;
alter table public.coding_approvals enable row level security;
alter table public.member_turso enable row level security;

drop policy if exists coding_runs_own on public.coding_runs;
create policy coding_runs_own on public.coding_runs
  for all to authenticated
  using (auth.uid() = owner_id)
  with check (auth.uid() = owner_id);

drop policy if exists coding_agent_runs_own on public.coding_agent_runs;
create policy coding_agent_runs_own on public.coding_agent_runs
  for all to authenticated
  using (auth.uid() = owner_id)
  with check (auth.uid() = owner_id);

drop policy if exists coding_approvals_own on public.coding_approvals;
create policy coding_approvals_own on public.coding_approvals
  for all to authenticated
  using (auth.uid() = owner_id)
  with check (auth.uid() = owner_id);

drop policy if exists member_turso_own on public.member_turso;
create policy member_turso_own on public.member_turso
  for all to authenticated
  using (auth.uid() = owner_id)
  with check (auth.uid() = owner_id);

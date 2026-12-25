-- Additive, idempotent migration: media volume quota per user + durable tracking of uploaded files.
-- Files live in the existing private bucket `sk-private-files` and are removed after publication
-- or by the cleanup job. No table, column or policy is dropped.

alter table public.instagram_entitlements
  add column if not exists media_quota_mb integer not null default 100 check (media_quota_mb >= 0);

create table if not exists public.instagram_media_uploads (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  action_id uuid references public.instagram_actions(id) on delete set null,
  storage_path text not null,
  mime_type text not null,
  size_bytes bigint not null default 0 check (size_bytes >= 0),
  status text not null default 'stored' check (status in ('stored', 'attached', 'deleted', 'expired')),
  expires_at timestamptz not null default (now() + interval '30 days'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists instagram_media_uploads_path_idx
  on public.instagram_media_uploads (storage_path);
create index if not exists instagram_media_uploads_owner_idx
  on public.instagram_media_uploads (owner_id, status);
create index if not exists instagram_media_uploads_action_idx
  on public.instagram_media_uploads (action_id);

alter table public.instagram_media_uploads enable row level security;
revoke all on table public.instagram_media_uploads from anon;
grant select on table public.instagram_media_uploads to authenticated;

do $$
begin
  if not exists (
    select 1 from pg_policies
     where schemaname = 'public'
       and tablename = 'instagram_media_uploads'
       and policyname = 'instagram_media_uploads_owner_read'
  ) then
    create policy instagram_media_uploads_owner_read on public.instagram_media_uploads
      for select to authenticated using (auth.uid() = owner_id);
  end if;
end $$;

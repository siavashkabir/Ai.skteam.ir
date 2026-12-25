-- Additive migration: per-user switch for assistant auto-publish.
-- Default is off: the assistant only makes drafts and the user confirms publication in the panel.
alter table public.instagram_entitlements
  add column if not exists assistant_auto_publish boolean not null default false;

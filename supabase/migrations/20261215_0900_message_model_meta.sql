-- The answer row can carry the model latency and the provider label next to the JSON metadata.
--
-- The server already writes both into `messages.metadata`. These columns are the tidy, queryable
-- copy: an admin report can read them directly. The panel works without this migration (it reads
-- the metadata), so an old database keeps answering.

alter table public.messages add column if not exists latency_ms integer;
alter table public.messages add column if not exists provider_label text;

comment on column public.messages.latency_ms is 'Answer time for one assistant row, in milliseconds. NULL when unknown.';
comment on column public.messages.provider_label is 'Provider display label for an assistant row. Shown to admin and super_admin only.';

-- The admin chat list reads the newest answer per conversation.
create index if not exists messages_assistant_recent_idx
  on public.messages (conversation_id, created_at desc)
  where actor = 'assistant';

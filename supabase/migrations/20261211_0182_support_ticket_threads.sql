-- SK Team: a ticket is a conversation, not one line with one reply.
-- The old single `reply` column stays for old rows; new answers go into the thread.

begin;

create table if not exists public.support_ticket_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_tickets(id) on delete cascade,
  author_kind text not null check (author_kind in ('member', 'admin')),
  author_id uuid references public.profiles(id) on delete set null,
  body text not null,
  created_at timestamptz not null default now()
);
create index if not exists support_ticket_messages_ticket_idx
  on public.support_ticket_messages (ticket_id, created_at);

alter table public.support_ticket_messages enable row level security;
-- Only the Worker (service role) reads and writes the thread; it checks ownership itself.
revoke all on table public.support_ticket_messages from anon, authenticated;

-- The first line of every existing ticket becomes the first message of its thread.
insert into public.support_ticket_messages (ticket_id, author_kind, author_id, body, created_at)
select t.id, 'member', t.owner_id, t.body, t.created_at
from public.support_tickets t
where not exists (select 1 from public.support_ticket_messages m where m.ticket_id = t.id)
on conflict do nothing;

-- An old single reply is kept in the thread as well.
insert into public.support_ticket_messages (ticket_id, author_kind, body, created_at)
select t.id, 'admin', t.reply, coalesce(t.replied_at, t.created_at)
from public.support_tickets t
where t.reply is not null and length(trim(t.reply)) > 0
  and not exists (
    select 1 from public.support_ticket_messages m
    where m.ticket_id = t.id and m.author_kind = 'admin'
  )
on conflict do nothing;

commit;

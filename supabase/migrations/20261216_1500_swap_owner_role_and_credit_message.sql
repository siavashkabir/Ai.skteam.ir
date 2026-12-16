-- Owner decision (Siavash): the full panel owner is sk.team.it@gmail.com (super_admin).
-- siavashkabir.sk@gmail.com becomes a plain admin: orders/approval, credit charge, inbox and tickets.
-- OWNER_EMAIL in wrangler.toml is changed to the same address, so the role repair matches.

update public.profiles p
set role = 'super_admin'::public.user_role, updated_at = now()
from auth.users u
where u.id = p.id
  and lower(u.email) = 'sk.team.it@gmail.com';

update public.profiles p
set role = 'admin'::public.user_role, updated_at = now()
from auth.users u
where u.id = p.id
  and lower(u.email) = 'siavashkabir.sk@gmail.com';

-- The super_admin gets the owner persona: direct, open and with no topic filter.
-- The admin gets the admin persona: only the admin scope and no audience/age gate.
update public.assistant_profiles
set audience = '', openness = 'free', updated_at = now()
where kind = 'owner';

update public.assistant_profiles
set audience = '', openness = 'open', updated_at = now()
where kind = 'admin';

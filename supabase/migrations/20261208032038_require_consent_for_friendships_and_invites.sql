-- Friendships and group membership need the other person's consent.

-- 1. Friendships. One policy let either person write anything, so a signed-in user calling the API
--    directly could create an accepted friendship with a stranger, send a request in someone else's
--    name, or accept their own request. Now you can only send a pending request as yourself, only the
--    person who received it can accept it, and either person can remove it.
drop policy if exists "Gestisci Amicizie" on public.friendships;

create policy "Invia richiesta di amicizia" on public.friendships
for insert to authenticated
with check (
  status = 'pending'
  and user_id_1 in (select u.id from public.users u where u.auth_id = (select auth.uid()))
  and user_id_2 is not null
  and user_id_2 <> user_id_1
);

create policy "Accetta richiesta di amicizia" on public.friendships
for update to authenticated
using (status = 'pending' and user_id_2 in (select u.id from public.users u where u.auth_id = (select auth.uid())))
with check (status = 'accepted' and user_id_2 in (select u.id from public.users u where u.auth_id = (select auth.uid())));

create policy "Rimuovi amicizia" on public.friendships
for delete to authenticated
using (
  user_id_1 in (select u.id from public.users u where u.auth_id = (select auth.uid()))
  or user_id_2 in (select u.id from public.users u where u.auth_id = (select auth.uid()))
);

-- A policy can't compare a row with its previous values, so limit which columns can change. Without
-- this, the sender could be swapped for someone else while accepting a request.
revoke update on table public.friendships from anon, authenticated;
grant update (status) on table public.friendships to authenticated;

-- 2. Group invites. The group on an invite could be changed, so anyone could point an invite of their
--    own at any group, join it and read its expenses. Only the status can change now.
revoke update on table public.group_invites from anon, authenticated;
grant update (status) on table public.group_invites to authenticated;

-- 3. At most one unread notification per sender, type and group, so that cancelling and resending a
--    request can't be used to flood someone.
create or replace function public.create_notification(
  recipient_id bigint,
  actor_id bigint,
  notif_type text,
  notif_payload jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me bigint := (select u.id from public.users u where u.auth_id = (select auth.uid()));
  v_recipient bigint := create_notification.recipient_id;
  v_group_id bigint;
  v_payload jsonb := '{}'::jsonb;
  v_happened_at timestamptz;
begin
  if v_me is null or create_notification.actor_id is distinct from v_me then
    raise exception 'You can only send notifications as yourself' using errcode = '42501';
  end if;

  if notif_type = 'friend_request' then
    select max(f.created_at) into v_happened_at
    from public.friendships f
    where f.user_id_1 = v_me and f.user_id_2 = v_recipient and f.status = 'pending';

  elsif notif_type = 'friend_request_accepted' then
    select max(f.created_at) into v_happened_at
    from public.friendships f
    where f.user_id_1 = v_recipient and f.user_id_2 = v_me and f.status = 'accepted';

  elsif notif_type in ('group_invite', 'group_invite_accepted') then
    v_group_id := (notif_payload ->> 'group_id')::bigint;

    select max(i.created_at) into v_happened_at
    from public.group_invites i
    where i.group_id = v_group_id
      and case
        when notif_type = 'group_invite'
          then i.inviter_id = v_me and i.invitee_id = v_recipient and i.status = 'pending'
        else i.inviter_id = v_recipient and i.invitee_id = v_me and i.status = 'accepted'
      end;

    select jsonb_build_object('group_id', g.id, 'group_name', g.group_name) into v_payload
    from public.groups g
    where g.id = v_group_id;
  end if;

  if v_happened_at is null then
    raise exception 'There is nothing to notify this user about' using errcode = '42501';
  end if;

  if exists (
    select 1
    from public.notifications n
    where n.user_id = v_recipient
      and n.actor_id = v_me
      and n.type = notif_type
      and (n.created_at >= v_happened_at or not n.read)
      and (v_group_id is null or n.payload -> 'group_id' = to_jsonb(v_group_id))
  ) then
    return;
  end if;

  insert into public.notifications (user_id, actor_id, type, payload)
  values (v_recipient, v_me, notif_type, v_payload);
end;
$$;

-- 4. Match the confirmed login address. People can edit users.email on their own row, so matching that
--    column would let someone be found under another person's address.
create or replace function public.find_user_id_by_email(p_email text)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select u.id
  from public.users u
  join auth.users a on a.id = u.auth_id
  where lower(a.email) = lower(trim(p_email))
    and a.email_confirmed_at is not null
    and (select auth.uid()) is not null
  order by u.id
  limit 1;
$$;

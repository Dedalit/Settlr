-- create_notification trusted its arguments, so any signed-in user could send any notification to
-- anyone, under anyone's name. It now only announces something that has really happened:
--   * the actor must be the caller
--   * there must be a matching friend request or group invite between the two people
--   * the group name comes from the database, not from the caller
--   * each event is announced once, so it can't be used to flood someone
-- The signature is unchanged, so existing callers keep working.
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
      and n.created_at >= v_happened_at
      and (v_group_id is null or n.payload -> 'group_id' = to_jsonb(v_group_id))
  ) then
    return;
  end if;

  insert into public.notifications (user_id, actor_id, type, payload)
  values (v_recipient, v_me, notif_type, v_payload);
end;
$$;

-- Lets friend search find someone by their complete email address without anyone being able to read
-- the email column. Returns only the id.
create or replace function public.find_user_id_by_email(p_email text)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select u.id
  from public.users u
  where lower(u.email) = lower(trim(p_email))
    and (select auth.uid()) is not null
  order by u.id
  limit 1;
$$;

revoke execute on function public.create_notification(bigint, bigint, text, jsonb), public.find_user_id_by_email(text) from public, anon;
grant execute on function public.create_notification(bigint, bigint, text, jsonb), public.find_user_id_by_email(text) to authenticated;

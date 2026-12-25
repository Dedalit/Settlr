-- A large push queue can no longer stop all pushes.
--
-- DRAFT. Not applied anywhere. Apply after push.sql. It can be applied before or after deploying the
-- Worker code of the same change: both versions of the code work with both versions of the function.
--
-- The problem: claim_push_notifications() first settled every notification that won't be sent (read,
-- older than a day, no devices) in one update without a limit. With enough of them (around a million)
-- that takes longer than the 8 second statement timeout, so the update is rolled back, the next claim
-- starts over, and nothing is ever sent again.
--
-- What it does: replaces claim_push_notifications(). Each call settles at most 5,000, so every call
-- makes progress, and the part that picks what to send skips the ones that aren't settled yet, so they
-- are never sent. What is sent, the attempts, the delays, the arguments and the result don't change.

-- 0. Checks. Stop here if push.sql hasn't been applied.
do $$
begin
  if to_regprocedure('public.claim_push_notifications(integer)') is null then
    raise exception 'public.claim_push_notifications(integer) does not exist; apply push.sql first';
  end if;
end;
$$;

-- 1. The new version. `create or replace` keeps the grants: only service_role may call it.
create or replace function public.claim_push_notifications(p_limit integer default 100)
returns table (
  notification_id bigint,
  notification_type text,
  attempt smallint,
  recipient_id bigint,
  actor_id bigint,
  actor_name text,
  group_id bigint,
  group_name text,
  expense_id bigint,
  tokens jsonb
)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  update public.notifications n
  set push_state = case when n.push_state = 'sending' and n.push_attempts >= 3 then 'failed' else 'skipped' end,
      push_claimed_at = null
  where n.id in (
    select q.id
    from public.notifications q
    where (
        q.push_state = 'pending'
        or (q.push_state = 'sending' and q.push_claimed_at < now() - interval '5 minutes')
      )
      and (
        (q.push_state = 'sending' and q.push_attempts >= 3)
        or q.read
        or q.created_at < now() - interval '1 day'
        or not exists (select 1 from public.push_tokens t where t.user_id = q.user_id)
      )
    order by q.id
    limit 5000
    for update skip locked
  );

  return query
  with picked as (
    select q.id
    from public.notifications q
    where (
        (q.push_state = 'pending' and (q.push_claimed_at is null or q.push_claimed_at < now() - interval '2 minutes'))
        or (q.push_state = 'sending' and q.push_claimed_at < now() - interval '5 minutes' and q.push_attempts < 3)
      )
      -- What the update above would settle but hasn't reached yet.
      and not q.read
      and q.created_at >= now() - interval '1 day'
      and exists (select 1 from public.push_tokens t where t.user_id = q.user_id)
    order by q.id
    limit least(greatest(coalesce(p_limit, 100), 1), 500)
    for update skip locked
  ),
  claimed as (
    update public.notifications n
    set push_state = 'sending',
        push_claimed_at = now(),
        push_attempts = n.push_attempts + 1
    from picked p
    where n.id = p.id
    returning n.id, n.user_id, n.actor_id, n.type, n.payload, n.push_attempts
  )
  select
    c.id,
    c.type,
    c.push_attempts,
    c.user_id,
    c.actor_id,
    coalesce(nullif(btrim(a.full_name), ''), nullif(btrim(a.username), ''), 'Someone'),
    g.id,
    g.group_name::text,
    case when c.payload ->> 'expense_id' ~ '^[0-9]{1,18}$' then (c.payload ->> 'expense_id')::bigint end,
    coalesce(
      (
        select jsonb_agg(jsonb_build_object('token', t.token, 'platform', t.platform) order by t.updated_at desc)
        from public.push_tokens t
        where t.user_id = c.user_id
      ),
      '[]'::jsonb
    )
  from claimed c
  left join public.users a on a.id = c.actor_id
  left join public.groups g
    on g.id = case when c.payload ->> 'group_id' ~ '^[0-9]{1,18}$' then (c.payload ->> 'group_id')::bigint end
  order by c.id;
end;
$$;

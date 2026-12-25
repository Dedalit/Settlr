-- Adding an expense with one call to the database.
--
-- DRAFT. Not applied anywhere. APPLY IT BEFORE DEPLOYING the code that calls add_expense()
-- (POST /api/expenses): until this is applied, adding an expense fails with a 500. Apply it after
-- push.sql and expenses_atomic.sql. The code deployed before it keeps working after it's applied: this
-- only adds a function, and create_expense() doesn't change.
--
-- What it does:
--   * POST /api/expenses asked the database one question at a time: 6 requests for an expense in a group,
--     and with a friend up to one more for every group they share. add_expense() does all of it in one.
--   * Everything is one transaction. A refused or failed expense no longer leaves the direct group made
--     for it behind, and an expense can't be saved without its activity entry.
--   * Two first expenses between the same two people at the same moment share one direct group. Each
--     used to make its own.
--
-- It runs as the caller (security invoker): the row level security policies decide about every read and
-- write, as they did for the separate requests.
--
-- Rollback: deploy the previous code, then
--   drop function public.add_expense(uuid, text, bigint, bigint, text, numeric, bigint, jsonb, text, text);

-- 0. Checks. Stop here if expenses_atomic.sql hasn't been applied.
do $$
begin
  if to_regprocedure('public.create_expense(bigint, text, numeric, bigint, jsonb, text, text, uuid, text)') is null then
    raise exception 'Apply expenses_atomic.sql before add_expense.sql';
  end if;
end;
$$;

-- 1. Adds an expense to a group (p_group_id), or to the direct group of the caller and p_friend_id, which
--    is made if there isn't one: the group with just the two of them, the one the caller joined first if
--    there are several.
--
--    The API has checked the request itself (title, amounts, splits adding up). If it found something
--    wrong it leaves out p_splits: a client_id that was already used is still answered first.
--
--    Returns one row. `refused` is null, or why nothing was written:
--      unauthorized            the caller has no profile
--      invalid_request         p_splits was left out
--      not_a_member            the caller isn't in the group, or can't make one with p_friend_id
--      payer_not_member, participant_not_member
--    `created` and `request_hash` are those of create_expense(). As there, error 23505 means that the
--    client_id was used for another expense.
create or replace function public.add_expense(
  p_client_id uuid default null,
  p_request_hash text default null,
  p_group_id bigint default null,
  p_friend_id bigint default null,
  p_description text default null,
  p_amount numeric default null,
  p_paid_by bigint default null,
  p_splits jsonb default null,
  p_category text default null,
  p_img_url text default null
)
returns table (refused text, expense_id bigint, created boolean, request_hash text)
language plpgsql
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_me bigint := (select u.id from public.users u where u.auth_id = (select auth.uid()));
  v_group_id bigint := p_group_id;
  v_new_group boolean := false;
  v_shared bigint[];
  v_members bigint[];
  v_name text;
  v_friend_name text;
  v_expense record;
begin
  if v_me is null then
    raise exception 'unauthorized';
  end if;

  if p_client_id is not null then
    select e.id, e.request_hash into v_expense
    from public.expenses e
    where e.created_by = v_me and e.client_id = p_client_id;

    if found then
      return query select null::text, v_expense.id, false, v_expense.request_hash;
      return;
    end if;
  end if;

  if p_splits is null then
    raise exception 'invalid_request';
  end if;

  if v_group_id is null then
    -- Look again after waiting for the lock: someone else may just have made the group.
    for v_attempt in 1..2 loop
      -- Groups are narrowed down by id first, so the policy on group_members checks few rows.
      select array_agg(m.group_id order by m.id) into v_shared
      from public.group_members m
      where m.user_id = v_me
        and m.group_id = any (array(select f.group_id from public.group_members f where f.user_id = p_friend_id));

      select m.group_id into v_group_id
      from public.group_members m
      where m.group_id = any (v_shared)
      group by m.group_id
      having count(m.user_id) = 2
      order by array_position(v_shared, m.group_id)
      limit 1;

      exit when v_group_id is not null or v_attempt = 2;

      perform pg_advisory_xact_lock(
        hashtextextended(format('direct_group:%s:%s', least(v_me, p_friend_id), greatest(v_me, p_friend_id)), 0)
      );
    end loop;
  end if;

  if v_group_id is null then
    v_new_group := true;

    select coalesce(nullif(u.full_name, ''), nullif(u.username, '')) into v_friend_name
    from public.users u where u.id = p_friend_id;
    select coalesce(nullif(u.full_name, ''), nullif(u.username, '')) into v_name
    from public.users u where u.id = v_me;

    insert into public.groups as g (group_name, type, created_by)
    values (coalesce(v_friend_name, 'Friend') || ' & ' || coalesce(v_name, 'User'), 'other', v_me)
    returning g.id into v_group_id;

    begin
      insert into public.group_members (user_id, group_id)
      values (v_me, v_group_id), (p_friend_id, v_group_id);
    exception when insufficient_privilege then
      -- The policy only lets people add their accepted friends.
      raise exception 'not_a_member';
    end;
  end if;

  -- Empty for a group the caller isn't in. Someone who is in it twice was always refused.
  v_members := array(select m.user_id from public.group_members m where m.group_id = v_group_id);

  if cardinality(array_positions(v_members, v_me)) <> 1 then
    raise exception 'not_a_member';
  end if;

  if array_position(v_members, p_paid_by) is null then
    raise exception 'payer_not_member';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_splits) as s (user_id bigint)
    where array_position(v_members, s.user_id) is null
  ) then
    raise exception 'participant_not_member';
  end if;

  select c.expense_id, c.created, c.request_hash into v_expense
  from public.create_expense(
    p_group_id => v_group_id,
    p_description => p_description,
    p_amount => p_amount,
    p_paid_by => p_paid_by,
    p_splits => p_splits,
    p_category => p_category,
    p_img_url => p_img_url,
    p_client_id => p_client_id,
    p_request_hash => p_request_hash
  ) c;

  if v_expense.created then
    insert into public.activity_log (actor_id, event_type, group_id, payload)
    values (
      v_me,
      'expense_added',
      v_group_id,
      jsonb_build_object('description', p_description, 'amount', p_amount, 'expense_id', v_expense.expense_id)
    );
    -- Second, although it happened first: both have the same created_at, and the feed then shows the
    -- lowest id on top.
    if v_new_group then
      insert into public.activity_log (actor_id, event_type, group_id, payload)
      values (v_me, 'group_created', v_group_id, '{}');
    end if;
  elsif v_new_group then
    -- Another expense with this client_id was saved in the meantime; don't keep the group.
    raise exception 'This client_id has already been used' using errcode = '23505';
  end if;

  return query select null::text, v_expense.expense_id, v_expense.created, v_expense.request_hash;
exception
  -- The refusals above. Everything written before one is undone.
  when raise_exception then
    return query select sqlerrm, null::bigint, false, null::text;
end;
$$;

revoke execute on function public.add_expense(uuid, text, bigint, bigint, text, numeric, bigint, jsonb, text, text) from public, anon;
grant execute on function public.add_expense(uuid, text, bigint, bigint, text, numeric, bigint, jsonb, text, text) to authenticated;

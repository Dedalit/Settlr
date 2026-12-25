-- Settling up without calculating every balance again for every group.
--
-- DRAFT. Not applied anywhere. Apply after settle_friend.sql. No code has to be deployed with it: the
-- functions keep their signatures, results and errors, so it can be applied (or undone) on its own.
--
-- record_settlement() called get_friend_balances() once per group the caller is in and once for the
-- total, and the insert policy called it again for every settlement written: 145 calls for a payment
-- over 60 groups. Each call also goes through the row level security policies of the expenses, payers
-- and splits it reads.
--
-- Now one function reads the balances with one person in all groups at once, and only the splits of
-- expenses one of the two paid. record_settlement() calls it once, and the insert policy once per settlement.
--
-- What doesn't change:
--   * The insert policy still checks every settlement against the balance at that moment, including the
--     ones inserted directly through the database API. record_settlement() still runs as the caller, so
--     it can't write anything the policy refuses.
--   * The lock, client_id, the division of a payment and its order, rounding and errors.
--   * get_friend_balances(), which the balances on screen come from.
-- One difference, only for a direct insert of 0 or less: with someone the caller shares expenses with
-- but has no debts or payments with, the policy refuses it (42501) before the check on the amount does
-- (23514).

-- 0. Checks. Stop here if settle_friend.sql hasn't been applied.
do $$
begin
  if to_regprocedure('public.record_settlement(bigint, numeric, bigint, text, uuid, text)') is null then
    raise exception 'Apply settle_friend.sql before settle_up_one_pass.sql';
  end if;
end;
$$;

-- 1. A schema the REST API doesn't expose, for functions that only other functions and policies call.
create schema if not exists private;
grant usage on schema private to authenticated;

-- 2. The caller's balance with one person in each of the caller's groups, or in one of them, and the
--    balance of their settlements without a group (group_id null; not when a group is given). Positive
--    means the other person owes the caller. The amounts aren't rounded: the overall balance is the
--    rounded sum, which isn't always the sum of the rounded parts. Groups without debts or payments
--    between the two are left out.
--
--    The rules are the ones of get_friend_balances(): only groups the caller is in now, the payer of an
--    expense is its first paid_by row, and only settlements between the two.
--
--    Security definer, so that the policies don't run on every row it reads. It applies them itself:
--    the caller always comes from auth.uid(), and expenses, payers and settlements only count in the
--    caller's own groups. So it returns nothing get_friend_balances() wouldn't tell the caller.
--    `authenticated` needs execute because record_settlement() and can_record_settlement() run as the
--    caller; it can't be called through the REST API, because of its schema.
--
--    Stable, so it reads with the snapshot of the statement that calls it. In the insert policy that is
--    the insert, which sees the settlements the same payment has already written.
create or replace function private.my_balances_with(p_other_id bigint, p_group_id bigint default null)
returns table (group_id bigint, balance numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_me bigint := (select u.id from public.users u where u.auth_id = (select auth.uid()));
begin
  if v_me is null or p_other_id is null or p_other_id = v_me then
    return;
  end if;

  return query
    with my_groups as materialized (
      select distinct gm.group_id
      from public.group_members gm
      where gm.user_id = v_me
        and (p_group_id is null or gm.group_id = p_group_id)
    ),
    paid as (
      select
        e.id,
        e.group_id,
        (
          select p.user_id
          from public.paid_by p
          where p.expense_id = e.id
            -- a payer in a group the caller isn't in is hidden from them
            and (p.group_id = e.group_id or public.is_group_member(p.group_id))
          order by p.id
          limit 1
        ) as payer_id
      from public.expenses e
      where e.group_id in (select g.group_id from my_groups g)
    ),
    entries as (
      -- the other person's share of what I paid, and my share of what they paid
      select
        e.group_id,
        case when e.payer_id = v_me then coalesce(s.amount_owed, 0) else -coalesce(s.amount_owed, 0) end as amount
      from paid e
      join public.expense_split s
        on s.expense_id = e.id
        and s.user_id = case when e.payer_id = v_me then p_other_id else v_me end
      where e.payer_id in (v_me, p_other_id)
      union all
      select st.group_id, case when st.payer_id = v_me then st.amount else -st.amount end
      from public.settlements st
      where ((st.payer_id = v_me and st.payee_id = p_other_id) or (st.payer_id = p_other_id and st.payee_id = v_me))
        and (
          (st.group_id is null and p_group_id is null)
          or st.group_id in (select g.group_id from my_groups g)
        )
    )
    select en.group_id, sum(en.amount)
    from entries en
    group by en.group_id;
end;
$$;

revoke execute on function private.my_balances_with(bigint, bigint) from public, anon;
grant execute on function private.my_balances_with(bigint, bigint) to authenticated;

-- 3. The insert policy on settlements. The same rule as before; only where the balance comes from is
--    different. The policy itself calls this function and isn't changed.
create or replace function public.can_record_settlement(
  p_group_id bigint,
  p_payer_id bigint,
  p_payee_id bigint,
  p_amount numeric
)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select exists (
    select 1
    from public.users me
    cross join lateral (
      select round(sum(b.balance), 2) as balance
      from private.my_balances_with(
        case when p_payer_id = me.id then p_payee_id else p_payer_id end,
        p_group_id
      ) b
    ) f
    where me.auth_id = (select auth.uid())
      and me.id in (p_payer_id, p_payee_id)
      and p_payer_id <> p_payee_id
      and (p_group_id is null or public.is_group_member(p_group_id))
      -- a positive balance means the other person owes the caller
      and case when p_payee_id = me.id then f.balance else -f.balance end >= p_amount
  );
$$;

revoke execute on function public.can_record_settlement(bigint, bigint, bigint, numeric) from public, anon;
grant execute on function public.can_record_settlement(bigint, bigint, bigint, numeric) to authenticated;

-- 4. Records a payment. The same function as in settle_friend.sql, where its rules are described; only
--    the start of the query in the loop is different (`balances` to `parts`).
create or replace function public.record_settlement(
  p_other_id bigint,
  p_amount numeric,
  p_group_id bigint default null,
  p_note text default null,
  p_client_id uuid default null,
  p_request_hash text default null
)
returns table (
  settlement_id bigint,
  group_id bigint,
  payer_id bigint,
  payee_id bigint,
  amount numeric,
  created boolean,
  request_hash text
)
language plpgsql
volatile
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_me bigint := (select u.id from public.users u where u.auth_id = (select auth.uid()));
  v_amount numeric := round(p_amount, 2);
  v_client_id uuid := p_client_id;
  v_request_hash text := p_request_hash;
  v_part record;
begin
  if v_me is null then
    raise exception 'You need to be signed in' using errcode = '42501';
  end if;

  if p_other_id is null or p_other_id = v_me then
    raise exception 'Choose another person to settle up with' using errcode = '22023';
  end if;

  -- One payment at a time between two people, whoever records it. Every statement below sees what
  -- earlier payments committed, because the lock is taken in a statement of its own.
  perform pg_advisory_xact_lock(
    hashtextextended(format('settlement:%s:%s', least(v_me, p_other_id), greatest(v_me, p_other_id)), 0)
  );

  if p_client_id is not null then
    return query
      select s.id, s.group_id, s.payer_id, s.payee_id, s.amount, false, f.request_hash
      from public.settlements f
      join public.settlements s
        on s.created_by = f.created_by
        and s.created_at = f.created_at
        and s.payer_id in (f.payer_id, f.payee_id)
        and s.payee_id in (f.payer_id, f.payee_id)
      where f.created_by = v_me and f.client_id = p_client_id
      order by s.id;
    if found then
      return;
    end if;
  end if;

  if v_amount is null or v_amount <= 0 then
    raise exception 'A positive amount is required' using errcode = '22023';
  end if;

  if p_group_id is not null and not public.is_group_member(p_group_id) then
    raise exception 'You are not a member of this group' using errcode = '42501';
  end if;

  for v_part in
    -- One statement, so that all balances are from the same moment.
    with balances as materialized (
      select b.group_id, b.balance from private.my_balances_with(p_other_id, p_group_id) b
    ),
    total as materialized (
      select round(sum(b.balance), 2) as balance from balances b
    ),
    groups as materialized (
      select b.group_id, round(b.balance, 2) as balance from balances b where b.group_id is not null
    ),
    parts as (
      select g.group_id, g.balance from groups g
      union all
      -- the remainder; always 0 when settling one group
      select null, t.balance - coalesce((select sum(g.balance) from groups g), 0) from total t
    ),
    owed as (
      select
        p.group_id,
        p.balance,
        p.balance * sign(t.balance) as due, -- positive: owed in the direction of the payment
        abs(t.balance) as total
      from parts p
      cross join total t
      where t.balance <> 0 and p.balance <> 0
    ),
    shares as (
      select
        o.group_id,
        o.balance,
        o.due,
        case
          when v_amount >= o.total then abs(o.due)
          when o.due > 0 then least(
            o.due,
            v_amount - coalesce(sum(o.due) filter (where o.due > 0) over (
              order by o.due desc, o.group_id nulls last
              rows between unbounded preceding and 1 preceding
            ), 0)
          )
          else 0
        end as amount
      from owed o
    )
    select s.group_id, s.balance, s.amount
    from shares s
    where s.amount > 0
    order by s.group_id is null, s.due desc, s.group_id
  loop
    insert into public.settlements as s (group_id, payer_id, payee_id, amount, note, client_id, request_hash)
    values (
      v_part.group_id,
      -- a positive balance means the other person owes the caller
      case when v_part.balance > 0 then p_other_id else v_me end,
      case when v_part.balance > 0 then v_me else p_other_id end,
      v_part.amount,
      nullif(p_note, ''),
      v_client_id,
      v_request_hash
    )
    returning s.id, s.group_id, s.payer_id, s.payee_id, s.amount, true, p_request_hash
    into settlement_id, group_id, payer_id, payee_id, amount, created, request_hash;

    v_client_id := null;
    v_request_hash := null;
    return next;
  end loop;
end;
$$;

revoke execute on function public.record_settlement(bigint, numeric, bigint, text, uuid, text) from public, anon;
grant execute on function public.record_settlement(bigint, numeric, bigint, text, uuid, text) to authenticated;

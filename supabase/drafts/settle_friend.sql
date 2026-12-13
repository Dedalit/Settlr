-- Settling up with someone without choosing a group, and balances after leaving a group.
--
-- DRAFT. Not applied anywhere. Apply after expenses_atomic.sql (it uses settlements.client_id,
-- request_hash and created_by) and before deploying the code that calls record_settlement() (POST /api/settlements):
-- until this is applied, recording a payment fails with a 500. The code deployed before it keeps
-- working after it's applied.
--
-- Two problems it fixes:
--   * A payment without a group was stored as one settlement without a group. The overall balance
--     became 0, but every shared group still showed the debt, so it could be paid again there.
--     record_settlement() writes the payment to the groups the debt is in.
--   * Overall balances counted the expenses of the groups you're in, but the settlements of all
--     groups. After settling a group and leaving it, its settlements still counted and its expenses
--     didn't. A settlement now counts only if it has no group or you're in its group.
--
-- With that, your overall balance with someone is always the sum of your balances with them in each
-- of your groups, plus a remainder from settlements without a group.
--
-- can_record_settlement(), the insert policy on settlements, isn't changed. It calls
-- get_friend_balances(), so it follows the new rule too.

-- 0. Checks. Stop here if expenses_atomic.sql hasn't been applied.
do $$
begin
  if (
    select count(*)
    from information_schema.columns c
    where c.table_schema = 'public' and c.table_name = 'settlements' and c.column_name in ('client_id', 'request_hash', 'created_by')
  ) <> 3 then
    raise exception 'Apply expenses_atomic.sql before settle_friend.sql';
  end if;
end;
$$;

-- 1. The caller's balance with everyone they share expenses or settlements with.
--    Positive means the other person owes the caller. Optionally limited to one person or one group.
--    The only change is in the last part of `entries`: settlements of groups the caller isn't in have
--    no effect on the balance. They are still part of `settls` and `last_active`, which describe the
--    history and not what is owed.
create or replace function public.get_friend_balances(p_friend_id bigint default null, p_group_id bigint default null)
returns table (user_id bigint, balance numeric, settls bigint, last_active timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  with me as (
    select u.id from public.users u where u.auth_id = (select auth.uid())
  ),
  my_groups as materialized (
    select gm.group_id from public.group_members gm where gm.user_id = (select me.id from me)
  ),
  my_expenses as materialized (
    select
      e.id,
      e.created_at,
      (select p.user_id from public.paid_by p where p.expense_id = e.id order by p.id limit 1) as payer_id
    from public.expenses e
    where e.group_id in (select g.group_id from my_groups g)
      and (p_group_id is null or e.group_id = p_group_id)
  ),
  splits as materialized (
    select e.payer_id, e.created_at, s.user_id, coalesce(s.amount_owed, 0) as amount
    from my_expenses e
    join public.expense_split s on s.expense_id = e.id
  ),
  entries as (
    -- their share of what I paid
    select s.user_id as other_id, s.amount, 0 as settlement, s.created_at
    from splits s
    where s.payer_id = (select me.id from me)
    union all
    -- my share of what they paid
    select s.payer_id, -s.amount, 0, s.created_at
    from splits s
    where s.user_id = (select me.id from me)
    union all
    -- expenses they are part of count as activity, whoever owes whom
    select s.user_id, 0, 0, s.created_at from splits s
    union all
    select p.user_id, 0, 0, e.created_at
    from my_expenses e
    join public.paid_by p on p.expense_id = e.id
    union all
    -- settlements: without a group, or in a group I'm in
    select
      case when st.payer_id = me.id then st.payee_id else st.payer_id end,
      case
        when st.group_id is not null and not exists (select 1 from my_groups g where g.group_id = st.group_id) then 0
        when st.payer_id = me.id then st.amount
        else -st.amount
      end,
      1,
      st.created_at
    from public.settlements st
    join me on me.id in (st.payer_id, st.payee_id)
    where p_group_id is null or st.group_id = p_group_id
  )
  select en.other_id, round(sum(en.amount), 2), sum(en.settlement), max(en.created_at)
  from entries en
  where en.other_id <> (select me.id from me)
    and (p_friend_id is null or en.other_id = p_friend_id)
  group by en.other_id;
$$;

-- 2. The caller's overall totals: owed to them (claims), owed by them (debts), and settlements in each
--    direction. The API shows "owed to you" as claims - received and "you owe" as debts - sent, at
--    least 0 each.
--
--    Settlements of groups the caller isn't in don't count, as above. And the amounts are added up per
--    person first, because a settlement without a group can go beyond what was owed in its direction:
--    someone who paid twice (no debt left, but 30 too much received) is owed 30. Added up over
--    everyone, that 30 would have hidden 30 that somebody else owes. For such a person, `received` and
--    `sent` are adjusted so that the two figures come out as the net balance with them. For everybody
--    else they are the plain sums, as before.
create or replace function public.get_balance_totals()
returns table (claims numeric, debts numeric, received numeric, sent numeric, pending_settls bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  with me as (
    select u.id from public.users u where u.auth_id = (select auth.uid())
  ),
  my_groups as materialized (
    select gm.group_id from public.group_members gm where gm.user_id = (select me.id from me)
  ),
  my_expenses as materialized (
    select
      e.id,
      (select p.user_id from public.paid_by p where p.expense_id = e.id order by p.id limit 1) as payer_id
    from public.expenses e
    where e.group_id in (select g.group_id from my_groups g)
  ),
  splits as materialized (
    select e.payer_id, s.user_id, coalesce(s.amount_owed, 0) as amount
    from my_expenses e
    join public.expense_split s on s.expense_id = e.id
    where (select me.id from me) in (e.payer_id, s.user_id)
      and e.payer_id <> s.user_id
  ),
  entries as (
    select s.user_id as other_id, s.amount as claims, 0 as debts, 0 as received, 0 as sent
    from splits s
    where s.payer_id = (select me.id from me)
    union all
    select s.payer_id, 0, s.amount, 0, 0
    from splits s
    where s.user_id = (select me.id from me)
    union all
    select st.payer_id, 0, 0, st.amount, 0
    from public.settlements st
    where st.payee_id = (select me.id from me)
      and st.payer_id <> st.payee_id
      and (st.group_id is null or st.group_id in (select g.group_id from my_groups g))
    union all
    select st.payee_id, 0, 0, 0, st.amount
    from public.settlements st
    where st.payer_id = (select me.id from me)
      and st.payer_id <> st.payee_id
      and (st.group_id is null or st.group_id in (select g.group_id from my_groups g))
  ),
  people as (
    select
      sum(en.claims) as claims,
      sum(en.debts) as debts,
      sum(en.received) as received,
      sum(en.sent) as sent,
      (sum(en.claims) - sum(en.received)) - (sum(en.debts) - sum(en.sent)) as balance
    from entries en
    group by en.other_id
  )
  select
    round(coalesce(sum(p.claims), 0), 2),
    round(coalesce(sum(p.debts), 0), 2),
    round(coalesce(sum(
      case when p.received > p.claims or p.sent > p.debts then p.claims - greatest(p.balance, 0) else p.received end
    ), 0), 2),
    round(coalesce(sum(
      case when p.received > p.claims or p.sent > p.debts then p.debts - greatest(-p.balance, 0) else p.sent end
    ), 0), 2),
    (select count(*) from splits s where s.payer_id = (select me.id from me))
  from people p;
$$;

-- 3. Records a payment between the caller and another person: in one group, or (p_group_id null)
--    towards everything between them. Who pays follows from the balance, and the amount is capped at
--    it. Returns the settlements it wrote, in order, or no rows when nothing is owed.
--
--    Without a group, the balance is split into one part per group the caller is in, plus the
--    remainder from settlements without a group:
--      * Paying everything settles every part: one settlement per part that isn't 0, in that part's own
--        direction. If Bob owes Alice 50 in one group and Alice owes him 20 in another, Bob's payment
--        of 30 is recorded as 50 from Bob and 20 from Alice. Signed, they add up to what was paid.
--      * Paying less goes to the parts owed in the direction of the payment, largest first (then the
--        lowest group id, the remainder last), until the amount is used up.
--
--    It runs as the caller, so the insert policy checks every settlement against the balance at that
--    moment. It compares one without a group with the overall balance, which is the remainder only
--    after the groups' settlements are in: hence one insert per settlement, the remainder last.
--
--    With a p_client_id the caller has used before, nothing is written and that payment's settlements
--    are returned with created = false and the request_hash stored with it, for the caller to compare
--    with its own. Only the first settlement carries the client_id (it's unique) and the request_hash.
--    The settlements of one payment are the ones with the same created_by, created_at and two people:
--    created_at is the time of the transaction, and callers can't set it or created_by themselves.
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
    with groups as materialized (
      select g.group_id, f.balance
      from (
        select distinct gm.group_id
        from public.group_members gm
        where gm.user_id = v_me
          and (gm.group_id = p_group_id or (p_group_id is null and gm.group_id is not null))
      ) g
      cross join lateral public.get_friend_balances(p_other_id, g.group_id) f
    ),
    total as materialized (
      select f.balance from public.get_friend_balances(p_other_id, p_group_id) f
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

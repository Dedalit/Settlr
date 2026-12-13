-- Balances and totals, computed in Postgres.
--
-- The API used to download every expense and settlement and add them up in the Worker. PostgREST
-- returns at most 1,000 rows per query, so larger histories would have produced wrong balances
-- without an error, and the groups list needed two more queries for every group.
--
-- Every function is SECURITY INVOKER, so the existing row level security policies still decide what
-- the caller can see, and works out the caller from auth.uid() rather than taking a user id.
-- An expense has one payer; if there were ever more, the first paid_by row counts, as it did before.

create index if not exists users_auth_id_idx on public.users (auth_id);
create index if not exists group_members_user_id_idx on public.group_members (user_id);
create index if not exists group_members_group_id_idx on public.group_members (group_id);
create index if not exists expenses_group_id_created_at_idx on public.expenses (group_id, created_at desc);
create index if not exists paid_by_expense_id_idx on public.paid_by (expense_id);
create index if not exists expense_split_expense_id_idx on public.expense_split (expense_id);
create index if not exists settlements_payer_id_idx on public.settlements (payer_id);
create index if not exists settlements_payee_id_idx on public.settlements (payee_id);

-- The caller's balance with everyone they share expenses or settlements with.
-- Positive means the other person owes the caller. Optionally limited to one person or one group.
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
  my_expenses as materialized (
    select
      e.id,
      e.created_at,
      (select p.user_id from public.paid_by p where p.expense_id = e.id order by p.id limit 1) as payer_id
    from public.expenses e
    where e.group_id in (select gm.group_id from public.group_members gm where gm.user_id = (select me.id from me))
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
    select
      case when st.payer_id = me.id then st.payee_id else st.payer_id end,
      case when st.payer_id = me.id then st.amount else -st.amount end,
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

-- Every participant's balance in one group, and their balance with the caller inside that group.
create or replace function public.get_group_balances(p_group_id bigint)
returns table (user_id bigint, balance numeric, balance_with_you numeric)
language sql
stable
security invoker
set search_path = ''
as $$
  with entries as (
    select p.user_id, p.tot_paid as amount
    from public.expenses e
    join public.paid_by p on p.expense_id = e.id
    where e.group_id = p_group_id
    union all
    select s.user_id, -coalesce(s.amount_owed, 0)
    from public.expenses e
    join public.expense_split s on s.expense_id = e.id
    where e.group_id = p_group_id
    union all
    select st.payer_id, st.amount from public.settlements st where st.group_id = p_group_id
    union all
    select st.payee_id, -st.amount from public.settlements st where st.group_id = p_group_id
  ),
  totals as (
    select en.user_id, round(sum(en.amount), 2) as balance from entries en group by en.user_id
  )
  select t.user_id, t.balance, coalesce(f.balance, 0)
  from totals t
  left join public.get_friend_balances(null, p_group_id) f on f.user_id = t.user_id;
$$;

-- The caller's groups with their totals, in the order they joined. Optionally just one group.
create or replace function public.get_group_summaries(p_group_id bigint default null)
returns table (
  id bigint,
  name text,
  image_url text,
  type text,
  members bigint,
  balance numeric,
  total_settls bigint,
  total_spent numeric,
  last_active timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$
  with me as (
    select u.id from public.users u where u.auth_id = (select auth.uid())
  ),
  mine as materialized (
    select gm.group_id, min(gm.id) as joined_order
    from public.group_members gm
    where gm.user_id = (select me.id from me)
      and (p_group_id is null or gm.group_id = p_group_id)
    group by gm.group_id
  ),
  my_expenses as materialized (
    select e.id, e.group_id, e.value_amout, e.created_at
    from public.expenses e
    where e.group_id in (select m.group_id from mine m)
  ),
  member_totals as (
    select gm.group_id, count(*) as members
    from public.group_members gm
    where gm.group_id in (select m.group_id from mine m)
    group by gm.group_id
  ),
  expense_totals as (
    select e.group_id, sum(e.value_amout) as spent, max(e.created_at) as last_at
    from my_expenses e
    group by e.group_id
  ),
  paid as (
    select e.group_id, sum(p.tot_paid) as amount
    from my_expenses e
    join public.paid_by p on p.expense_id = e.id
    where p.user_id = (select me.id from me)
    group by e.group_id
  ),
  owed as (
    select e.group_id, sum(s.amount_owed) as amount
    from my_expenses e
    join public.expense_split s on s.expense_id = e.id
    where s.user_id = (select me.id from me)
    group by e.group_id
  ),
  settled as (
    select
      st.group_id,
      count(*) as settls,
      max(st.created_at) as last_at,
      coalesce(sum(st.amount) filter (where st.payer_id = (select me.id from me)), 0)
        - coalesce(sum(st.amount) filter (where st.payee_id = (select me.id from me)), 0) as amount
    from public.settlements st
    where st.group_id in (select m.group_id from mine m)
    group by st.group_id
  )
  select
    g.id,
    g.group_name::text,
    g.image_url,
    g.type,
    coalesce(mt.members, 0),
    round(coalesce(paid.amount, 0) - coalesce(owed.amount, 0) + coalesce(settled.amount, 0), 2),
    coalesce(settled.settls, 0),
    round(coalesce(et.spent, 0), 2),
    greatest(et.last_at, settled.last_at)
  from mine m
  join public.groups g on g.id = m.group_id
  left join member_totals mt on mt.group_id = m.group_id
  left join expense_totals et on et.group_id = m.group_id
  left join paid on paid.group_id = m.group_id
  left join owed on owed.group_id = m.group_id
  left join settled on settled.group_id = m.group_id
  order by m.joined_order;
$$;

-- The caller's overall totals: owed to them, owed by them, and settlements in each direction.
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
  my_expenses as materialized (
    select
      e.id,
      (select p.user_id from public.paid_by p where p.expense_id = e.id order by p.id limit 1) as payer_id
    from public.expenses e
    where e.group_id in (select gm.group_id from public.group_members gm where gm.user_id = (select me.id from me))
  ),
  shares as (
    select
      sum(s.amount_owed) filter (where e.payer_id = (select me.id from me) and s.user_id <> (select me.id from me)) as claims,
      sum(s.amount_owed) filter (where e.payer_id <> (select me.id from me) and s.user_id = (select me.id from me)) as debts,
      count(*) filter (where e.payer_id = (select me.id from me) and s.user_id <> (select me.id from me)) as pending_settls
    from my_expenses e
    join public.expense_split s on s.expense_id = e.id
  ),
  settled as (
    select
      sum(st.amount) filter (where st.payee_id = me.id) as received,
      sum(st.amount) filter (where st.payee_id <> me.id) as sent
    from public.settlements st
    join me on me.id in (st.payer_id, st.payee_id)
  )
  select
    round(coalesce(shares.claims, 0), 2),
    round(coalesce(shares.debts, 0), 2),
    round(coalesce(settled.received, 0), 2),
    round(coalesce(settled.sent, 0), 2),
    shares.pending_settls
  from shares, settled;
$$;

-- Chart data for the dashboard. Weeks start on Monday and all boundaries are in UTC.
--   weekly:     the caller's share for each day of this week, Monday first
--   categories: [{ name, value }] for this month, across all of the caller's groups
--   monthly:    [{ month, total, settled }] for the last six months, oldest first
create or replace function public.get_spending_summary()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with me as (
    select u.id from public.users u where u.auth_id = (select auth.uid())
  ),
  bounds as (
    select
      date_trunc('week', now() at time zone 'utc') as week_start,
      date_trunc('month', now() at time zone 'utc') as month_start
  ),
  recent as materialized (
    select e.id, e.value_amout, e.category, e.created_at at time zone 'utc' as at
    from public.expenses e
    where e.group_id in (select gm.group_id from public.group_members gm where gm.user_id = (select me.id from me))
      and e.created_at >= (select least(b.week_start, b.month_start - interval '5 months') at time zone 'utc' from bounds b)
  ),
  this_week as (
    select
      r.at::date as day,
      coalesce(
        (select sum(coalesce(s.amount_owed, 0)) from public.expense_split s
          where s.expense_id = r.id and s.user_id = (select me.id from me)),
        case
          when (select p.user_id from public.paid_by p where p.expense_id = r.id order by p.id limit 1) = (select me.id from me)
          then r.value_amout
        end,
        0
      ) as amount
    from recent r, bounds b
    where r.at >= b.week_start and r.at < b.week_start + interval '7 days'
  ),
  weekly as (
    select jsonb_agg(round(coalesce(t.amount, 0), 2) order by d.n) as data
    from bounds b
    cross join generate_series(0, 6) as d(n)
    left join (select w.day, sum(w.amount) as amount from this_week w group by w.day) t
      on t.day = b.week_start::date + d.n
  ),
  categories as (
    select coalesce(jsonb_agg(jsonb_build_object('name', c.name, 'value', c.value) order by c.first_id), '[]'::jsonb) as data
    from (
      select coalesce(nullif(r.category, ''), 'Other') as name, round(sum(r.value_amout), 2) as value, min(r.id) as first_id
      from recent r, bounds b
      where r.at >= b.month_start
      group by 1
    ) c
  ),
  months as (
    select b.month_start - make_interval(months => 5 - d.n) as start_at
    from bounds b, generate_series(0, 5) as d(n)
  ),
  monthly as (
    select jsonb_agg(
      jsonb_build_object(
        'month', extract(month from m.start_at)::int,
        'total', round(coalesce((
          select sum(r.value_amout) from recent r
          where r.at >= m.start_at and r.at < m.start_at + interval '1 month'
        ), 0), 2),
        'settled', round(coalesce((
          select sum(st.amount) from public.settlements st
          where st.payee_id = (select me.id from me)
            and st.created_at >= m.start_at at time zone 'utc'
            and st.created_at < (m.start_at + interval '1 month') at time zone 'utc'
        ), 0), 2)
      ) order by m.start_at
    ) as data
    from months m
  )
  select jsonb_build_object('weekly', weekly.data, 'categories', categories.data, 'monthly', monthly.data)
  from weekly, categories, monthly;
$$;

-- Only signed-in users can call these.
revoke execute on function
  public.get_friend_balances(bigint, bigint),
  public.get_group_balances(bigint),
  public.get_group_summaries(bigint),
  public.get_balance_totals(),
  public.get_spending_summary()
from public, anon;

grant execute on function
  public.get_friend_balances(bigint, bigint),
  public.get_group_balances(bigint),
  public.get_group_summaries(bigint),
  public.get_balance_totals(),
  public.get_spending_summary()
to authenticated;

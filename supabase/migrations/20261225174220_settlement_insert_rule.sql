-- The check on new settlements covers each part of a balance and takes turns per pair of people.
--
-- The rule for every new settlement, also when several are written together:
--   * It is between the caller and one other person, the one who owes pays, and the amount is positive,
--     in whole cents, and not more than what is owed at that moment (can_record_settlement()).
--   * In a group, what is owed is the balance in that group. Without a group, it is the remainder: what
--     settlements without a group left open, not what is still owed inside groups.
--   * Settlements between the same two people are checked one after another. Each check counts the
--     ones before it, in the same statement or by someone else.
-- record_settlement() already divides payments this way, so its results don't change.

-- 0. Checks. Stop here if settle_friend.sql hasn't been applied, or if another policy also allows
--    inserting settlements: policies are alternatives, so the rule would only hold for one of them.
do $$
begin
  if to_regprocedure('public.record_settlement(bigint, numeric, bigint, text, uuid, text)') is null then
    raise exception 'Apply settle_friend.sql before settlement_insert_rule.sql';
  end if;

  if (
    select array_agg(p.policyname::text)
    from pg_catalog.pg_policies p
    where p.schemaname = 'public' and p.tablename = 'settlements' and p.cmd in ('INSERT', 'ALL')
  ) is distinct from array['Registra settlement'] then
    raise exception 'public.settlements doesn''t have exactly one insert policy, "Registra settlement"; update this file before applying it';
  end if;
end;
$$;

-- 1. A schema the REST API doesn't expose, for functions that only other functions and policies call.
create schema if not exists private;
grant usage on schema private to authenticated;

-- 2. The rule. Volatile on purpose: every statement in it then reads the newest data, which includes
--    settlements written earlier by the statement being checked, and what others committed before the
--    lock was free. Runs as the caller, who can always see their own settlements and balances.
create or replace function private.check_new_settlement(
  p_group_id bigint,
  p_payer_id bigint,
  p_payee_id bigint,
  p_amount numeric
)
returns boolean
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_me bigint := (select u.id from public.users u where u.auth_id = (select auth.uid()));
  v_other bigint := case when p_payer_id = v_me then p_payee_id else p_payer_id end;
  -- A positive balance means the other person owes the caller. Times v_sign, it is what the payer owes.
  v_sign integer := case when p_payee_id = v_me then 1 else -1 end;
  v_remainder numeric; -- what the payer owes outside groups
begin
  if v_me is null
    or p_payer_id is null or p_payee_id is null or p_amount is null
    or v_me not in (p_payer_id, p_payee_id)
    or p_payer_id = p_payee_id
    or p_amount <= 0
    or p_amount <> round(p_amount, 2)
  then
    return false;
  end if;

  -- The same lock as record_settlement(), which already holds it here. In a statement of its own, so
  -- that the ones below see what was committed while waiting.
  perform pg_advisory_xact_lock(
    hashtextextended(format('settlement:%s:%s', least(p_payer_id, p_payee_id), greatest(p_payer_id, p_payee_id)), 0)
  );

  if not coalesce(public.can_record_settlement(p_group_id, p_payer_id, p_payee_id, p_amount), false) then
    return false;
  end if;

  if p_group_id is not null then
    return true;
  end if;

  select coalesce(sum(case when s.payer_id = v_me then s.amount else -s.amount end), 0) * v_sign
  into v_remainder
  from public.settlements s
  where s.group_id is null
    and ((s.payer_id = v_me and s.payee_id = v_other) or (s.payer_id = v_other and s.payee_id = v_me));

  if v_remainder >= p_amount then
    return true;
  end if;

  -- Shares with fractions of a cent: the overall balance can be some cents away from the sum of the
  -- rounded group balances. record_settlement() counts those cents as part of the remainder. A group it
  -- has just settled can also show a cent that isn't owed (half a cent left, rounded up), so a single
  -- cent open in a group isn't taken off.
  select
    coalesce((select f.balance from public.get_friend_balances(v_other) f), 0) * v_sign
    - coalesce(sum(f.balance * v_sign) filter (where f.balance * v_sign <> 0.01), 0)
  into v_remainder
  from (select distinct gm.group_id from public.group_members gm where gm.user_id = v_me and gm.group_id is not null) g
  cross join lateral public.get_friend_balances(v_other, g.group_id) f;

  return v_remainder >= p_amount;
end;
$$;

revoke execute on function private.check_new_settlement(bigint, bigint, bigint, numeric) from public, anon;
grant execute on function private.check_new_settlement(bigint, bigint, bigint, numeric) to authenticated;

-- 3. The policy. Changing it waits for running queries on the table, and new ones wait behind it: give up
--    soon instead (nothing is changed; run the file again).
do $$
begin
  perform set_config('lock_timeout', '500ms', true);
  alter policy "Registra settlement" on public.settlements
    with check (private.check_new_settlement(group_id, payer_id, payee_id, amount));
end;
$$;

-- The amounts of an expense are real amounts, and its shares and payer add up to its total.
--
-- The rule, however an expense is written:
--   * The total is more than 0, a share and what the payer paid are 0 or more. All are finite numbers.
--     A share of 0 stays allowed: apps send it for someone who takes part but owes nothing.
--   * The shares add up to the total within one cent, as POST /api/expenses checks. So does what was paid.
--
-- Saved expenses aren't checked now, only when they are changed. To check them too, once a count shows
-- that none break the rule:
--   alter table public.expenses validate constraint expenses_value_valid;
--   alter table public.paid_by validate constraint paid_by_tot_paid_valid;
--   alter table public.expense_split validate constraint expense_split_amount_owed_valid;

-- 1. The sums. Checked when the transaction ends, because an expense, its payer and its shares are written
--    one after another. An expense without a payer or without shares isn't refused.
--    Security definer: it only compares the rows of one expense, and the policies would make it slow.
create or replace function public.check_expense_adds_up()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- A changed row can have moved from one expense to another: both are checked.
  v_expense_ids bigint[];
  v_expense record;
begin
  if tg_table_name = 'expenses' then
    v_expense_ids := array[new.id];
  elsif tg_op = 'INSERT' then
    v_expense_ids := array[new.expense_id];
  elsif tg_op = 'DELETE' then
    v_expense_ids := array[old.expense_id];
  else
    v_expense_ids := array[old.expense_id, new.expense_id];
  end if;

  -- One at a time per expense. In a statement of its own, so that the next one sees what was committed
  -- while waiting. An expense that has been deleted isn't found and isn't checked.
  perform 1 from public.expenses e where e.id = any (v_expense_ids) order by e.id for no key update;

  for v_expense in
    select
      round(e.value_amout, 2) as total,
      (select round(sum(coalesce(s.amount_owed, 0)), 2) from public.expense_split s where s.expense_id = e.id) as shares,
      (select round(sum(p.tot_paid), 2) from public.paid_by p where p.expense_id = e.id) as paid
    from public.expenses e
    where e.id = any (v_expense_ids)
  loop
    if abs(v_expense.shares - v_expense.total) > 0.01 then
      raise exception 'Split amounts must add up to the total' using errcode = '23514';
    end if;
    if abs(v_expense.paid - v_expense.total) > 0.01 then
      raise exception 'The amount paid must be the total' using errcode = '23514';
    end if;
  end loop;

  return null;
end;
$$;

revoke execute on function public.check_expense_adds_up() from public, anon, authenticated;

-- 2. The constraints and triggers. Changing a table waits for running queries on it, and new ones wait
--    behind it: give up soon instead (nothing is changed; run the file again).
do $$
begin
  perform set_config('lock_timeout', '500ms', true);

  -- NaN is more than every number in Postgres, so "< 'Infinity'" keeps it out too.
  alter table public.expenses
    drop constraint if exists expenses_value_valid,
    add constraint expenses_value_valid check (value_amout > 0 and value_amout < 'Infinity') not valid;
  alter table public.paid_by
    drop constraint if exists paid_by_tot_paid_valid,
    add constraint paid_by_tot_paid_valid check (tot_paid >= 0 and tot_paid < 'Infinity') not valid;
  alter table public.expense_split
    drop constraint if exists expense_split_amount_owed_valid,
    add constraint expense_split_amount_owed_valid check (amount_owed >= 0 and amount_owed < 'Infinity') not valid;

  drop trigger if exists expenses_add_up on public.expenses;
  create constraint trigger expenses_add_up
    after update of value_amout on public.expenses
    deferrable initially deferred
    for each row execute function public.check_expense_adds_up();

  drop trigger if exists paid_by_adds_up on public.paid_by;
  create constraint trigger paid_by_adds_up
    after insert or update of expense_id, tot_paid on public.paid_by
    deferrable initially deferred
    for each row execute function public.check_expense_adds_up();

  drop trigger if exists expense_split_adds_up on public.expense_split;
  create constraint trigger expense_split_adds_up
    after insert or delete or update of expense_id, amount_owed on public.expense_split
    deferrable initially deferred
    for each row execute function public.check_expense_adds_up();
end;
$$;

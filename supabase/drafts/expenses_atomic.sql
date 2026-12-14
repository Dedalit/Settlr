-- Expenses saved in one transaction, and retry-safe creation of expenses and settlements.
--
-- DRAFT. Not applied anywhere. Apply after push.sql and before deploying the code that calls
-- create_expense() (POST /api/expenses): until this is applied, adding an expense fails with a 500.
-- POST /api/settlements needs it too, through settle_friend.sql.
--
-- What it does:
--   * POST /api/expenses wrote the expense, its payer and its splits with three separate requests, so
--     a failure in between left an expense without a payer or splits. create_expense() does all three
--     in one transaction. It runs as the caller (security invoker), so the row level security policies
--     and the expense_split notification trigger from push.sql apply exactly as before.
--   * The app gives each "add expense" / "settle up" action a UUID (`clientId` in the request, stored
--     as client_id) and sends the same one when it retries after a timeout or a lost connection. A
--     second request with the same client_id from the same person returns the first row instead of
--     creating another one.
--   * request_hash is a SHA-256 of the request that wrote the row (src/lib/request-hash.ts). The API
--     compares it when a client_id comes back: someone who changed the form after a timeout must hear
--     that the first version was saved, not get its answer as if the changes were saved.

-- 0. Checks. Stop here if the hosted schema isn't what this file expects.
do $$
begin
  if not exists (
    select 1
    from information_schema.columns c
    where c.table_schema = 'public' and c.table_name = 'expenses' and c.column_name = 'created_by'
  ) then
    raise exception 'public.expenses.created_by is missing; update expenses_atomic.sql before applying it';
  end if;
end;
$$;

-- 1. Expenses: client_id, unique per author. NULL (the web, older apps) never conflicts.
alter table public.expenses
  add column if not exists client_id uuid,
  add column if not exists request_hash text;

create unique index if not exists expenses_created_by_client_id_idx
  on public.expenses (created_by, client_id)
  where client_id is not null;

-- No-ops if authenticated already has the table-wide privileges; needed if the hosted table only has
-- column grants. client_id is only ever the caller's own random value, and request_hash is made from
-- values that are in the row and its splits, so reading them reveals nothing.
grant select (client_id, request_hash), insert (client_id, request_hash) on table public.expenses to authenticated;

-- 2. Settlements: client_id, unique per person who recorded it. Settlements had no author column, so
--    created_by is added and always filled in by the database from the signed-in user (it isn't in the
--    insert grant, so a request can't set it). Existing settlements keep created_by NULL.
alter table public.settlements
  add column if not exists client_id uuid,
  add column if not exists request_hash text,
  add column if not exists created_by bigint references public.users (id) on delete set null;

create unique index if not exists settlements_created_by_client_id_idx
  on public.settlements (created_by, client_id)
  where client_id is not null;

create or replace function public.set_settlement_created_by()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.created_by := (select u.id from public.users u where u.auth_id = (select auth.uid()));
  return new;
end;
$$;

revoke execute on function public.set_settlement_created_by() from public, anon, authenticated;

create or replace trigger settlements_set_created_by
before insert on public.settlements
for each row execute function public.set_settlement_created_by();

-- Same columns as in 20261208033627_protect_groups_from_outsiders.sql, plus client_id and
-- request_hash. Settlements still can't be updated or deleted.
grant insert (group_id, payer_id, payee_id, amount, note, client_id, request_hash)
  on table public.settlements to authenticated;
grant select (client_id, created_by, request_hash) on table public.settlements to authenticated;

-- 3. Creates an expense with its payer and its splits, all or nothing.
--
--    p_splits is a JSON array of {"user_id": <users.id>, "amount": <euros>}. The API checks the input
--    (positive amount, splits adding up to it, payer and participants in the group) before calling;
--    the database policies decide whether the caller may write each row, as they did for the separate
--    inserts. The author is always the caller.
--
--    With a p_client_id the caller has used before, nothing is written and that expense is returned with
--    created = false. That includes two identical requests at the same moment: the second waits on the
--    unique index for the first to commit and then returns its expense. request_hash is the one stored
--    with the returned expense: the caller compares it with its own.
create or replace function public.create_expense(
  p_group_id bigint,
  p_description text,
  p_amount numeric,
  p_paid_by bigint,
  p_splits jsonb,
  p_category text default null,
  p_img_url text default null,
  p_client_id uuid default null,
  p_request_hash text default null
)
returns table (expense_id bigint, created boolean, request_hash text)
language plpgsql
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_me bigint := (select u.id from public.users u where u.auth_id = (select auth.uid()));
  v_id bigint;
  v_hash text;
begin
  if v_me is null then
    raise exception 'You need to be signed in' using errcode = '42501';
  end if;

  if p_splits is null or jsonb_typeof(p_splits) <> 'array' then
    raise exception 'p_splits must be a JSON array' using errcode = '22023';
  end if;

  if p_client_id is not null then
    select e.id, e.request_hash into v_id, v_hash
    from public.expenses e
    where e.created_by = v_me and e.client_id = p_client_id;

    if v_id is not null then
      return query select v_id, false, v_hash;
      return;
    end if;
  end if;

  insert into public.expenses as e (group_id, created_by, description, value_amout, category, img_url, client_id, request_hash)
  values (p_group_id, v_me, p_description, p_amount, p_category, p_img_url, p_client_id, p_request_hash)
  on conflict (created_by, client_id) where client_id is not null do nothing
  returning e.id into v_id;

  if v_id is null then
    -- Another request with the same client_id got there first.
    select e.id, e.request_hash into v_id, v_hash
    from public.expenses e
    where e.created_by = v_me and e.client_id = p_client_id;

    if v_id is null then
      -- It exists but the caller can no longer see it (for example after leaving the group).
      raise exception 'This client_id has already been used' using errcode = '23505';
    end if;

    return query select v_id, false, v_hash;
    return;
  end if;

  insert into public.paid_by (expense_id, user_id, group_id, tot_paid)
  values (v_id, p_paid_by, p_group_id, p_amount);

  -- One statement, so the expense_split trigger (push.sql) sends one notification per participant.
  insert into public.expense_split (expense_id, user_id, amount_owed)
  select v_id, s.user_id, s.amount
  from jsonb_to_recordset(p_splits) as s (user_id bigint, amount numeric);

  return query select v_id, true, p_request_hash;
end;
$$;

revoke execute on function public.create_expense(bigint, text, numeric, bigint, jsonb, text, text, uuid, text) from public, anon;
grant execute on function public.create_expense(bigint, text, numeric, bigint, jsonb, text, text, uuid, text) to authenticated;

-- Daily limit on receipt scans (POST /api/receipts/scan): 30 per person per UTC day.
-- Every scan costs money at Anthropic, so the Worker claims one here before it calls the model.
-- Apply this before deploying the endpoint: until claim_receipt_scan() exists, every scan returns 503.
--
-- One row per person per day. Only claim_receipt_scan() writes to the table: signed-in users have no
-- grants on it, so they can't read, reset or delete their count through the API. A scan counts even
-- when the model call then fails, so a failure can't be used to get free calls.

create table if not exists public.receipt_scan_usage (
  auth_user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  scans integer not null check (scans between 0 and 30),
  primary key (auth_user_id, day)
);

alter table public.receipt_scan_usage enable row level security;
-- No policies and no grants: only the security-definer function below (and service_role) can use it.
revoke all on table public.receipt_scan_usage from public, anon, authenticated;

-- Records one scan for the signed-in person and returns true, or returns false (recording nothing)
-- when they have already used today's 30.
create or replace function public.claim_receipt_scan()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_day date := (now() at time zone 'utc')::date;
  v_claimed boolean;
begin
  if v_user is null then
    raise exception 'Sign in to scan receipts' using errcode = '42501';
  end if;

  -- One statement, so two scans at the same moment can't both take the last slot: the second waits
  -- for the first one's row lock and then sees the new count.
  insert into public.receipt_scan_usage as u (auth_user_id, day, scans)
  values (v_user, v_day, 1)
  on conflict (auth_user_id, day) do update
    set scans = u.scans + 1
    where u.scans < 30
  returning true into v_claimed;

  -- Older days are no longer needed; a week is kept to look into abuse.
  delete from public.receipt_scan_usage
  where auth_user_id = v_user and day < v_day - 7;

  return coalesce(v_claimed, false);
end;
$$;

revoke execute on function public.claim_receipt_scan() from public, anon;
grant execute on function public.claim_receipt_scan() to authenticated;

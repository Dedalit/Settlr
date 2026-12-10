-- Push notifications for the mobile app.
--
-- DRAFT. Not applied anywhere. Order of release:
--   1. Deploy the web code that handles `expense_added` notifications in the activity feed. The push
--      sender in the same deploy does nothing until this file is applied and its secrets are set.
--   2. Apply this file as a migration.
--   3. Set the Worker secrets SUPABASE_SECRET_KEY and EXPO_ACCESS_TOKEN.
--
-- What it does:
--   * push_tokens: the Expo push tokens of each person's devices, registered through functions.
--   * notifications get a push state, so each one is sent once even when two Workers run at the same
--     time, and failed sends are retried a few times by the cron sweeper.
--   * Signed-in users can only change `read` on their notifications.
--   * A new expense creates an `expense_added` notification for every other participant.
--   * Two functions for the Worker, callable with the secret key only, claim notifications to send
--     and record the results.

-- 0. Checks. Stop here if the hosted schema isn't what this file expects.
do $$
begin
  if not exists (
    select 1
    from information_schema.columns c
    where c.table_schema = 'public' and c.table_name = 'notifications' and c.column_name = 'id' and c.data_type = 'bigint'
  ) then
    raise exception 'public.notifications.id is not a bigint; update push.sql before applying it';
  end if;

  -- Step 3 limits updates to the `read` column. The web marks notifications as read with a plain
  -- update, so there has to be a policy that lets signed-in users update their own rows.
  if not exists (
    select 1
    from pg_policies p
    where p.schemaname = 'public'
      and p.tablename = 'notifications'
      and p.cmd in ('UPDATE', 'ALL')
      and p.roles && array['authenticated', 'public']::name[]
  ) then
    raise exception 'public.notifications has no update policy for signed-in users, so marking as read would stop working';
  end if;
end;
$$;

-- 1. Devices. A token belongs to one person at a time. People can see and remove their own tokens;
--    adding or moving one goes through register_push_token().
create table if not exists public.push_tokens (
  id bigint generated always as identity primary key,
  user_id bigint not null references public.users (id) on delete cascade,
  -- ExponentPushToken[...] or ExpoPushToken[...]: printable characters, no brackets or spaces.
  token text not null unique
    constraint push_tokens_token_format check (token ~ '^Expo(nent)?PushToken\[[\x21-\x5a\x5e-\x7e]{1,200}\]$'),
  platform text not null
    constraint push_tokens_platform check (platform in ('ios', 'android')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists push_tokens_user_id_idx on public.push_tokens (user_id, updated_at desc);

alter table public.push_tokens enable row level security;

revoke all on table public.push_tokens from anon, authenticated;
grant select, delete on table public.push_tokens to authenticated;

drop policy if exists "Vedi i propri token push" on public.push_tokens;
create policy "Vedi i propri token push" on public.push_tokens
for select to authenticated
using (user_id in (select u.id from public.users u where u.auth_id = (select auth.uid())));

drop policy if exists "Rimuovi i propri token push" on public.push_tokens;
create policy "Rimuovi i propri token push" on public.push_tokens
for delete to authenticated
using (user_id in (select u.id from public.users u where u.auth_id = (select auth.uid())));

-- 2. Registering a device. If the token was registered by someone else, the phone has switched
--    accounts: it moves to the caller, so the previous account's notifications stop arriving there.
--    Each person keeps their 10 most recently registered devices.
create or replace function public.register_push_token(p_token text, p_platform text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me bigint := (select u.id from public.users u where u.auth_id = (select auth.uid()));
begin
  if v_me is null then
    raise exception 'You need to be signed in' using errcode = '42501';
  end if;

  if p_platform is null or p_platform not in ('ios', 'android') then
    raise exception 'Unknown platform' using errcode = '22023';
  end if;

  -- The format is checked by push_tokens_token_format.
  insert into public.push_tokens (user_id, token, platform)
  values (v_me, p_token, p_platform)
  on conflict (token) do update
  set user_id = excluded.user_id,
      platform = excluded.platform,
      updated_at = now();

  delete from public.push_tokens t
  where t.user_id = v_me
    and t.id not in (
      select k.id
      from public.push_tokens k
      where k.user_id = v_me
      order by k.updated_at desc, k.id desc
      limit 10
    );
end;
$$;

-- Removes one of the caller's devices, for example when the app signs out. Someone else's token is
-- left alone.
create or replace function public.unregister_push_token(p_token text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.push_tokens t
  where t.token = p_token
    and t.user_id = (select u.id from public.users u where u.auth_id = (select auth.uid()));
$$;

revoke execute on function public.register_push_token(text, text), public.unregister_push_token(text) from public, anon;
grant execute on function public.register_push_token(text, text), public.unregister_push_token(text) to authenticated;

-- 3. Push state of each notification:
--    pending  waiting to be sent (also after a failed attempt, until the next try)
--    sending  claimed by a Worker; taken over by the sweeper if it's still here after 5 minutes
--    sent     Expo accepted it for at least one device
--    failed   3 attempts failed
--    skipped  nothing to send: no devices, already read, older than a day, or an unknown type
--
--    Existing notifications are marked skipped so nobody gets a burst of old ones; new ones start
--    as pending.
alter table public.notifications
  add column if not exists push_state text not null default 'skipped'
    constraint notifications_push_state check (push_state in ('pending', 'sending', 'sent', 'failed', 'skipped')),
  add column if not exists push_attempts smallint not null default 0,
  add column if not exists push_claimed_at timestamptz;

alter table public.notifications alter column push_state set default 'pending';

create index if not exists notifications_push_queue_idx
  on public.notifications (id)
  where push_state in ('pending', 'sending');

-- Signed-in users could update any column of their notifications, including the push state and who
-- sent it. Now only `read` can change. Notifications are only created by create_notification() and
-- the expense trigger below (both security definer), so nobody needs to insert them directly:
-- a direct insert would also skip create_notification()'s checks and send a push.
revoke insert, update on table public.notifications from anon, authenticated;
grant update (read) on table public.notifications to authenticated;

-- 4. Expense notifications. When an expense's participants are saved, everyone in it except the
--    person who added it gets an `expense_added` notification, once per expense. The group and the
--    expense come from the database. Only current members of the group who still have a login are
--    notified, and only when the author is a member too.
--    This doesn't use create_notification(): its one-unread-per-sender rule would hide a second
--    expense from the same person.
create unique index if not exists notifications_expense_added_once_idx
  on public.notifications (user_id, (payload ->> 'expense_id'))
  where type = 'expense_added';

create or replace function public.notify_expense_participants()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- The person saving the expense. Without a signed-in caller, the expense's author.
  v_caller bigint := (select u.id from public.users u where u.auth_id = (select auth.uid()));
begin
  insert into public.notifications (user_id, actor_id, type, payload)
  select distinct
    s.user_id,
    e.actor_id,
    'expense_added',
    jsonb_build_object('group_id', g.id, 'group_name', g.group_name, 'expense_id', e.id)
  from new_splits s
  join lateral (
    select x.id, x.group_id, coalesce(v_caller, x.created_by) as actor_id
    from public.expenses x
    where x.id = s.expense_id
  ) e on true
  join public.groups g on g.id = e.group_id
  -- Deleted accounts keep their profile without a login (see account_deletion.sql): nobody to notify.
  join public.users r on r.id = s.user_id and r.auth_id is not null
  where s.user_id is not null
    and e.actor_id is not null
    and s.user_id <> e.actor_id
    and exists (select 1 from public.group_members m where m.group_id = e.group_id and m.user_id = s.user_id)
    and exists (select 1 from public.group_members m where m.group_id = e.group_id and m.user_id = e.actor_id)
  on conflict (user_id, (payload ->> 'expense_id')) where type = 'expense_added' do nothing;

  return null;
end;
$$;

revoke execute on function public.notify_expense_participants() from public, anon, authenticated;

create or replace trigger expense_split_notify_participants
after insert on public.expense_split
referencing new table as new_splits
for each statement execute function public.notify_expense_participants();

-- 5. Sending, for the Worker only (secret key = service_role).
--
--    claim_push_notifications() first settles notifications that won't be sent, then moves up to
--    p_limit of the rest to `sending` and returns what the message needs. FOR UPDATE SKIP LOCKED
--    means two Workers running at once never get the same notification. A notification is taken
--    again if it has been `sending` for over 5 minutes (the Worker stopped), or 2 minutes after a
--    failed attempt. Each claim counts as an attempt.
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
    for update skip locked
  );

  return query
  with picked as (
    select q.id
    from public.notifications q
    where (q.push_state = 'pending' and (q.push_claimed_at is null or q.push_claimed_at < now() - interval '2 minutes'))
       or (q.push_state = 'sending' and q.push_claimed_at < now() - interval '5 minutes')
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

-- Records what happened to claimed notifications. Only rows still in `sending` change, so a late
-- result can't overwrite one the sweeper has already settled.
--   p_sent         Expo accepted the message for at least one device
--   p_failed       try again in 2 minutes; after the 3rd attempt it becomes `failed`
--   p_skipped      nothing to send after all (no devices left, unknown type)
--   p_dead_tokens  Expo says the device is no longer registered: the token is deleted
create or replace function public.finish_push_notifications(
  p_sent bigint[] default '{}',
  p_failed bigint[] default '{}',
  p_skipped bigint[] default '{}',
  p_dead_tokens text[] default '{}'
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.notifications n
  set push_state = 'sent', push_claimed_at = null
  where n.id = any (coalesce(p_sent, '{}'))
    and n.push_state = 'sending';

  update public.notifications n
  set push_state = 'skipped', push_claimed_at = null
  where n.id = any (coalesce(p_skipped, '{}'))
    and n.push_state = 'sending';

  update public.notifications n
  set push_state = case when n.push_attempts >= 3 then 'failed' else 'pending' end,
      -- for a retry this is the time of the failed attempt, which the claim waits 2 minutes after
      push_claimed_at = case when n.push_attempts >= 3 then null else now() end
  where n.id = any (coalesce(p_failed, '{}'))
    and n.push_state = 'sending';

  delete from public.push_tokens t
  where t.token = any (coalesce(p_dead_tokens, '{}'));
end;
$$;

revoke execute on function
  public.claim_push_notifications(integer),
  public.finish_push_notifications(bigint[], bigint[], bigint[], text[])
from public, anon, authenticated;

grant execute on function
  public.claim_push_notifications(integer),
  public.finish_push_notifications(bigint[], bigint[], bigint[], text[])
to service_role;

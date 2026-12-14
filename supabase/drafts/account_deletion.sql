-- People can delete their account (required by the App Store and Google Play).
--
-- Expenses, splits, payments and settlements belong to everyone in them, not only to the person
-- leaving: deleting their rows would change other people's balances and history. So the profile row
-- stays, without the person's details, under the name "Deleted user", and only the login is removed.
-- Nothing personal is left: their name, username and picture, the contact links with other people
-- (friendships, invites, notifications), their devices, and their name wherever it was copied into
-- other rows (activity entries, direct group names).
--
-- Requires the push_tokens table, so it is applied after the push notifications migration.

-- 1. A profile can outlive its login. Deleting a login used to delete the profile too (ON DELETE
--    CASCADE), which fails as soon as the person has any expense, group or friend, because those rows
--    reference the profile. The profile now loses its link to the login instead.
alter table public.users alter column auth_id drop not null;

-- The constraint's name isn't in the migrations (the table predates them), so look it up.
do $$
declare
  v_constraint text;
begin
  for v_constraint in
    select c.conname
    from pg_catalog.pg_constraint c
    join pg_catalog.pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
    where c.conrelid = 'public.users'::regclass
      and c.contype = 'f'
      and c.confrelid = 'auth.users'::regclass
      and a.attname = 'auth_id'
  loop
    execute format('alter table public.users drop constraint %I', v_constraint);
  end loop;
end;
$$;

alter table public.users
  add constraint users_auth_id_fkey foreign key (auth_id) references auth.users (id) on delete set null;

-- 2. Direct groups are named "<A> & <B>" after the two people (see src/pages/api/expenses.ts). This
--    puts p_replacement in place of p_name when it is one side of such a name, and returns anything
--    else unchanged. Exact sides only, so a name that merely contains p_name isn't touched.
create or replace function public.replace_name_in_pair(p_pair text, p_name text, p_replacement text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_pair is null or p_name is null or p_name = '' then p_pair
    when left(p_pair, length(p_name) + 3) = p_name || ' & '
      then p_replacement || substr(p_pair, length(p_name) + 1)
    when right(p_pair, length(p_name) + 3) = ' & ' || p_name
      then left(p_pair, length(p_pair) - length(p_name)) || p_replacement
    else p_pair
  end;
$$;

-- Only delete_my_account() needs it.
revoke execute on function public.replace_name_in_pair(text, text, text) from public, anon, authenticated;

-- 3. Deletes the caller's account, all in one transaction: if any step fails, nothing changes.
--
--    It needs a recent sign-in, so that a session left open on a shared or stolen device can't be
--    used to delete the account. The API checks this too, but anyone with an account can call the
--    function directly. The "amr" claim of the access token lists how and when the person signed in;
--    refreshing the token keeps those times, so only a real sign-in counts.
--
--    It runs with the owner's rights because it has to change rows the caller can't (other people's
--    activity entries, their notifications) and delete the login, which only Supabase Auth owns.
--    Everything it touches is found from auth.uid(), never from an argument.
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_amr jsonb := (select auth.jwt()) -> 'amr';
  v_signed_in_at numeric;
  v_me bigint;
  v_name text;
  v_groups bigint[];
  v_deleted constant text := 'Deleted user';
begin
  if v_uid is null then
    raise exception 'You need to be signed in to delete your account' using errcode = '42501';
  end if;

  -- Timestamps are seconds since the epoch. The hint lets the API tell this apart from other
  -- permission errors, which use the same code.
  select max((e ->> 'timestamp')::numeric) into v_signed_in_at
  from jsonb_array_elements(case when jsonb_typeof(v_amr) = 'array' then v_amr else '[]'::jsonb end) as e
  where jsonb_typeof(e -> 'timestamp') = 'number';

  if v_signed_in_at is null or v_signed_in_at < extract(epoch from now()) - 600 then
    raise exception 'Sign in again to delete your account. For your security, this needs a sign-in from the last 10 minutes.'
      using errcode = '42501', hint = 'reauthentication_required';
  end if;

  -- Locked so that a second request can't run the same steps at the same time. The name is kept to
  -- find copies of it below. Direct group names use the full name, or the username when there is no
  -- full name (displayName() in src/lib/database.ts); only that one is replaced, otherwise a group
  -- named "Alice & bob" could lose the other person's name too.
  select u.id, coalesce(nullif(u.full_name, ''), nullif(u.username, ''))
  into v_me, v_name
  from public.users u
  where u.auth_id = v_uid
  for update;

  -- Without a profile there is only the login to delete.
  if v_me is not null then
    -- Contacts with other people. Pending and accepted friend requests both go: the person can't
    -- answer or be found any more. Invites they sent or received go too; accepting one doesn't keep
    -- anyone in a group, membership does.
    delete from public.friendships f where v_me in (f.user_id_1, f.user_id_2);
    delete from public.group_invites i where v_me in (i.inviter_id, i.invitee_id);
    delete from public.notifications n where v_me in (n.user_id, n.actor_id);
    delete from public.push_tokens t where t.user_id = v_me;

    -- Settlement entries keep the names of both people in their payload (src/pages/api/settlements.ts).
    -- Ids are compared as text so that an entry someone wrote with a malformed id can't make the cast,
    -- and with it the whole deletion, fail.
    update public.activity_log a
    set payload = a.payload
      || case when a.payload ->> 'payer_id' = v_me::text then jsonb_build_object('payer_name', v_deleted) else '{}'::jsonb end
      || case when a.payload ->> 'payee_id' = v_me::text then jsonb_build_object('payee_name', v_deleted) else '{}'::jsonb end
    where a.event_type = 'settlement'
      and jsonb_typeof(a.payload) = 'object'
      and v_me::text in (a.payload ->> 'payer_id', a.payload ->> 'payee_id');

    -- Their departures from groups keep their name (public.log_group_departure).
    update public.activity_log a
    set payload = a.payload || jsonb_build_object('name', v_deleted)
    where a.event_type = 'member_removed'
      and a.actor_id = v_me
      and jsonb_typeof(a.payload) = 'object'
      and a.payload ? 'name';

    -- Groups they are in, or have been in (a departure or anything else they did is logged there).
    v_groups := array(
      select gm.group_id from public.group_members gm where gm.user_id = v_me
      union
      select a.group_id from public.activity_log a where a.actor_id = v_me and a.group_id is not null
    );

    -- The current name of their direct groups: groups of at most two people they are still in (two,
    -- or one if the other person left). Bigger groups keep the name their members chose.
    update public.groups g
    set group_name = public.replace_name_in_pair(g.group_name, v_name, v_deleted)
    where g.id in (select gm.group_id from public.group_members gm where gm.user_id = v_me)
      and (select count(*) from public.group_members gm where gm.group_id = g.id) <= 2
      and public.replace_name_in_pair(g.group_name, v_name, v_deleted) is distinct from g.group_name;

    -- Earlier names of their groups, in rename entries. A direct group can be renamed and later get
    -- more members, so this isn't limited to groups of two.
    update public.activity_log a
    set payload = a.payload || jsonb_strip_nulls(jsonb_build_object(
      'old', public.replace_name_in_pair(a.payload ->> 'old', v_name, v_deleted),
      'new', public.replace_name_in_pair(a.payload ->> 'new', v_name, v_deleted)
    ))
    where a.event_type = 'group_renamed'
      and a.group_id = any (v_groups)
      and jsonb_typeof(a.payload) = 'object'
      and (
        public.replace_name_in_pair(a.payload ->> 'old', v_name, v_deleted) is distinct from a.payload ->> 'old'
        or public.replace_name_in_pair(a.payload ->> 'new', v_name, v_deleted) is distinct from a.payload ->> 'new'
      );

    -- The profile itself. Group memberships, expenses, splits, payments and settlements stay, so the
    -- other people's balances and history are unchanged and they can still record a settlement with
    -- "Deleted user" to clear what is left. Without a login nobody can act as this profile again.
    update public.users u
    set full_name = v_deleted,
        username = null,
        avatar_url = null,
        email = null,
        phone = null,
        auth_id = null
    where u.id = v_me;
  end if;

  -- The login, with its sessions and refresh tokens (Supabase Auth removes those with it). Access
  -- tokens already issued stay valid until they expire, but they no longer match any profile.
  delete from auth.users where id = v_uid;
end;
$$;

revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

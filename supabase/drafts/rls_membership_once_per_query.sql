-- Check group membership once per query instead of once per row.
--
-- Not applied yet. Changes no data, grants or application code, and nothing in the code depends on it.
--
-- The read policies called is_group_member(group_id) for every row they looked at. Postgres can't use an
-- index for that, so a query read the whole table, whoever asked: with 200,000 expenses on the platform,
-- every read of expenses, expense_split or activity_log took about a second, also for someone with ten
-- expenses. The time grew with everybody's data instead of the caller's.
--
-- my_group_ids() returns all of the caller's groups at once. In a policy it is written as
--   group_id = any ((select public.my_group_ids())::bigint[])
-- The (select ...) makes Postgres run it once per query, and "= any (array)" can use the index on
-- group_id. ("group_id in (select ...)" also runs once, but can't use the index.)
--
-- Who can see and change what stays the same. The checks on new rows (WITH CHECK) keep calling
-- is_group_member(): that is one call per row written, and it sees the memberships of that very moment.
-- Only someone leaving a group can notice a difference, in timing: the groups are looked up once, so a
-- request already running when they leave, or the one they leave with, still treats them as a member.
--
-- Before applying: is_group_member() on the hosted project must have the same body as in
-- tools/local-backend/sql/schema.sql. This file compares the policies, not that function.

-- 1. The caller's groups, empty for someone without a profile. Runs with the owner's rights, like
--    is_group_member(): the policy on group_members uses it, and would otherwise call itself forever.
--    Volatile, also like is_group_member(): a stable function doesn't see what the current statement
--    has already changed, so someone leaving a group could still read it in the same request. Inside
--    (select ...) it runs once per query either way.
create or replace function public.my_group_ids()
returns bigint[]
language sql
volatile
security definer
set search_path = ''
as $$
  select coalesce(array_agg(distinct gm.group_id), '{}')
  from public.group_members gm
  join public.users u on u.id = gm.user_id
  where u.auth_id = (select auth.uid())
    and gm.group_id is not null;
$$;

revoke execute on function public.my_group_ids() from public, anon;
grant execute on function public.my_group_ids() to authenticated;

-- 2. The policies. Several of them were made in the dashboard and only the hosted project knows their
--    names, so each one is found by its table and command and must have exactly the expected contents.
--    Anything else stops here and changes nothing. A policy that already has the new contents is left
--    alone, so the file can run twice. Names, roles and commands don't change.
do $$
declare
  v_search_path text := current_setting('search_path');
  -- The caller's profile id, in an array: run once per query, and usable with an index.
  c_me constant text := 'ARRAY( SELECT u.id FROM public.users u WHERE (u.auth_id = ( SELECT auth.uid() AS uid)))';
  c_my_groups constant text := '( SELECT public.my_group_ids() AS my_group_ids)::bigint[]';
  v_change record;
  v_policy record;
  v_count integer;
begin
  -- Changing a policy waits for running queries on the table, and new ones wait behind it. Give up soon
  -- (nothing is changed; run the file again) and before Postgres's deadlock check, which runs after 1s
  -- and could stop one of the app's queries instead.
  perform set_config('lock_timeout', '500ms', true);
  -- Expressions are compared as text; without a search_path Postgres writes every name in full.
  perform set_config('search_path', '', true);

  for v_change in
    select c.*
    from (values
      ('activity_log', 'SELECT',
        '((actor_id IN ( SELECT u.id FROM public.users u WHERE (u.auth_id = auth.uid()))) OR ((group_id IS NOT NULL) AND public.is_group_member(group_id)))',
        null,
        format('((actor_id = ANY (%s)) OR (group_id = ANY (%s)))', c_me, c_my_groups),
        null),

      ('expenses', 'ALL',
        'public.is_group_member(group_id)',
        'public.is_group_member(group_id)',
        format('(group_id = ANY (%s))', c_my_groups),
        'public.is_group_member(group_id)'),

      -- The old one listed every expense the caller can see before looking at a split. This looks up the
      -- one expense of a split; Postgres still makes a list when a query reads many splits.
      ('expense_split', 'ALL',
        '(expense_id IN ( SELECT e.id FROM public.expenses e WHERE public.is_group_member(e.group_id)))',
        '(expense_id IN ( SELECT e.id FROM public.expenses e WHERE public.is_group_member(e.group_id)))',
        format('(EXISTS ( SELECT 1 FROM public.expenses e WHERE ((e.id = expense_split.expense_id) AND (e.group_id = ANY (%s)))))', c_my_groups),
        '(EXISTS ( SELECT 1 FROM public.expenses e WHERE ((e.id = expense_split.expense_id) AND public.is_group_member(e.group_id))))'),

      ('group_invites', 'SELECT',
        '((invitee_id IN ( SELECT users.id FROM public.users WHERE (users.auth_id = auth.uid()))) OR (inviter_id IN ( SELECT users.id FROM public.users WHERE (users.auth_id = auth.uid()))) OR public.is_group_member(group_id))',
        null,
        format('((invitee_id = ANY (%1$s)) OR (inviter_id = ANY (%1$s)) OR (group_id = ANY (%2$s)))', c_me, c_my_groups),
        null),

      ('group_members', 'SELECT',
        'public.is_group_member(group_id)',
        null,
        format('(group_id = ANY (%s))', c_my_groups),
        null),

      ('groups', 'SELECT',
        '((created_by IN ( SELECT u.id FROM public.users u WHERE (u.auth_id = auth.uid()))) OR public.is_group_member(id) OR (id IN ( SELECT gi.group_id FROM public.group_invites gi WHERE ((gi.invitee_id IN ( SELECT u.id FROM public.users u WHERE (u.auth_id = auth.uid()))) AND (gi.status = ANY (ARRAY[''pending''::text, ''accepted''::text]))))))',
        null,
        format('((created_by = ANY (%1$s)) OR (id = ANY (%2$s)) OR (id = ANY (ARRAY( SELECT gi.group_id FROM public.group_invites gi WHERE ((gi.invitee_id = ANY (%1$s)) AND (gi.status = ANY (ARRAY[''pending''::text, ''accepted''::text])))))))', c_me, c_my_groups),
        null),

      ('paid_by', 'ALL',
        'public.is_group_member(group_id)',
        '(public.is_group_member(group_id) AND (EXISTS ( SELECT 1 FROM public.expenses e WHERE ((e.id = paid_by.expense_id) AND (e.group_id = paid_by.group_id)))))',
        format('(group_id = ANY (%s))', c_my_groups),
        '(public.is_group_member(group_id) AND (EXISTS ( SELECT 1 FROM public.expenses e WHERE ((e.id = paid_by.expense_id) AND (e.group_id = paid_by.group_id)))))'),

      ('settlements', 'SELECT',
        '((payer_id IN ( SELECT u.id FROM public.users u WHERE (u.auth_id = auth.uid()))) OR (payee_id IN ( SELECT u.id FROM public.users u WHERE (u.auth_id = auth.uid()))) OR ((group_id IS NOT NULL) AND public.is_group_member(group_id)))',
        null,
        format('((payer_id = ANY (%1$s)) OR (payee_id = ANY (%1$s)) OR (group_id = ANY (%2$s)))', c_me, c_my_groups),
        null)
    ) as c (table_name, command, old_using, old_check, new_using, new_check)
  loop
    -- Every policy that decides what can be read: exactly one per table.
    select count(*) into v_count
    from pg_catalog.pg_policies p
    where p.schemaname = 'public' and p.tablename = v_change.table_name and p.cmd in ('SELECT', 'ALL');

    if v_count <> 1 then
      raise exception 'public.% has % policies for reading instead of 1; update this file before applying it',
        v_change.table_name, v_count;
    end if;

    select
      p.policyname as name,
      p.cmd as command,
      regexp_replace(p.qual, '\s+', ' ', 'g') as using_text,
      regexp_replace(p.with_check, '\s+', ' ', 'g') as check_text
    into v_policy
    from pg_catalog.pg_policies p
    where p.schemaname = 'public' and p.tablename = v_change.table_name and p.cmd in ('SELECT', 'ALL');

    if v_policy.command = v_change.command
      and v_policy.using_text = v_change.new_using
      and v_policy.check_text is not distinct from v_change.new_check
    then
      continue;
    end if;

    if v_policy.command <> v_change.command
      or v_policy.using_text is distinct from v_change.old_using
      or v_policy.check_text is distinct from v_change.old_check
    then
      raise exception 'Policy "%" on public.% isn''t what this file expects; update the file before applying it',
        v_policy.name, v_change.table_name
        using detail = format('for %s using %s with check %s', v_policy.command, v_policy.using_text, v_policy.check_text);
    end if;

    execute format('alter policy %I on public.%I using (%s)', v_policy.name, v_change.table_name, v_change.new_using)
      || case when v_change.new_check is null then '' else format(' with check (%s)', v_change.new_check) end;
  end loop;

  perform set_config('search_path', v_search_path, true);
end;
$$;

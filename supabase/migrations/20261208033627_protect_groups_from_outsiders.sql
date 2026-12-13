-- People outside a group can't change its balances or its activity feed.

-- 1. Settlements. Anyone could record, edit or delete a settlement naming themselves and any other
--    person, in any group and for any amount. The database now applies the app's own rule: you need a
--    balance with that person (inside that group, if one is given), the one who owes is the one paying,
--    and the amount can't be more than what is owed. Recorded settlements can't be edited or deleted.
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
    cross join lateral public.get_friend_balances(
      case when p_payer_id = me.id then p_payee_id else p_payer_id end,
      p_group_id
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

drop policy if exists "Gestisci propri settlement" on public.settlements;

create policy "Registra settlement" on public.settlements
for insert to authenticated
with check (public.can_record_settlement(group_id, payer_id, payee_id, amount));

revoke insert, update, delete on table public.settlements from anon, authenticated;
grant insert (group_id, payer_id, payee_id, amount, note) on table public.settlements to authenticated;

-- 2. Payments. A paid_by row only had to name a group the caller is in, so it could be attached to an
--    expense of another group and distort that group's balances. Both must now be the same group.
alter policy "Gestisci chi ha pagato" on public.paid_by
with check (
  public.is_group_member(group_id)
  and exists (
    select 1
    from public.expenses e
    where e.id = paid_by.expense_id
      and e.group_id = paid_by.group_id
  )
);

-- 3. Activity. Entries could be added to the feed of any group. Only members can do that now.
alter policy "Registra eventi propri" on public.activity_log
with check (
  actor_id in (select u.id from public.users u where u.auth_id = (select auth.uid()))
  and (group_id is null or public.is_group_member(group_id))
);

revoke insert on table public.activity_log from anon, authenticated;
grant insert (actor_id, event_type, group_id, payload) on table public.activity_log to authenticated;

-- Someone who has just left is no longer a member, so the database records the departure itself.
-- Only when people leave on their own; removing rows as an administrator adds nothing.
create or replace function public.log_group_departure()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.activity_log (actor_id, group_id, event_type, payload)
  select
    u.id,
    old.group_id,
    'member_removed',
    jsonb_build_object('name', coalesce(nullif(u.full_name, ''), nullif(u.username, ''), 'User'))
  from public.users u
  where u.id = old.user_id
    and u.auth_id = (select auth.uid());
  return null;
end;
$$;

revoke execute on function public.log_group_departure() from public, anon, authenticated;

create or replace trigger group_members_log_departure
after delete on public.group_members
for each row execute function public.log_group_departure();

-- 4. Membership. The creator of a group could add anyone to it, then add expenses that person would
--    owe. Creators can now add themselves and their accepted friends; everyone else joins by accepting
--    an invite.
alter policy "Aggiungi membri al gruppo" on public.group_members
with check (
  (
    group_id in (
      select g.id
      from public.groups g
      where g.created_by in (select u.id from public.users u where u.auth_id = (select auth.uid()))
    )
    and (
      user_id in (select u.id from public.users u where u.auth_id = (select auth.uid()))
      or exists (
        select 1
        from public.friendships f
        join public.users me on me.auth_id = (select auth.uid())
        where f.status = 'accepted'
          and (
            (f.user_id_1 = me.id and f.user_id_2 = group_members.user_id)
            or (f.user_id_2 = me.id and f.user_id_1 = group_members.user_id)
          )
      )
    )
  )
  or (
    user_id in (select u.id from public.users u where u.auth_id = (select auth.uid()))
    and group_id in (
      select gi.group_id
      from public.group_invites gi
      where gi.invitee_id in (select u.id from public.users u where u.auth_id = (select auth.uid()))
        and gi.status in ('pending', 'accepted')
    )
  )
);

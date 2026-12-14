-- Remove the signed-in role's access to users.email and users.phone.
--
-- Both columns are empty since the stop_copying_contact_details migration. This makes sure they can't
-- be read even if something fills them again. Names, usernames and avatars stay readable.
--
-- Applied on 2026-12-13, after the deploy of PR #20: the version before it read users.email in most
-- queries and would have lost names and friend lists.
revoke select on table public.users from authenticated;
grant select (id, created_at, full_name, username, avatar_url, auth_id) on table public.users to authenticated;

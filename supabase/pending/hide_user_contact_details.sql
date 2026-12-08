-- Remove the signed-in role's access to users.email and users.phone.
--
-- Both columns are empty since the stop_copying_contact_details migration. This makes sure they can't
-- be read even if something fills them again. Names, usernames and avatars stay readable.
--
-- Apply this only AFTER the code that stopped selecting these columns is live. The previous version
-- of the app reads users.email in most queries and would lose names and friend lists.
revoke select on table public.users from authenticated;
grant select (id, created_at, full_name, username, avatar_url, auth_id) on table public.users to authenticated;

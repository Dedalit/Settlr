-- Hide email addresses and phone numbers from signed-in users.
--
-- The "Permetti lettura" policy lets every signed-in user read every row of public.users, so anyone
-- with an account could list everybody's contact details. Names, usernames and avatars stay readable.
-- The app takes the signed-in user's own email and phone from their verified session, and friend
-- search uses find_user_id_by_email().
--
-- Apply this only AFTER the code that stopped selecting these columns is live. The previous version
-- of the app reads users.email in most queries and would lose names and friend lists.
revoke select on table public.users from authenticated;
grant select (id, created_at, full_name, username, avatar_url, auth_id) on table public.users to authenticated;

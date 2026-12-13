-- The "Permetti lettura" policy lets every role read every row, and anon held table grants,
-- so signed-out visitors could read names, emails and phone numbers with the publishable key.
-- The app only reads this table after sign-in; sign-up goes through handle_new_user (security definer).
revoke all on table public.users from anon;

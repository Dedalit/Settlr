-- Local only, applied after the migrations and drafts by `pnpm db:reset`.
--
-- On the hosted project, a trigger on auth.users creates the public.users profile of every new
-- sign-up. schema.sql doesn't reconstruct it, because public.handle_new_user() is (re)defined by
-- supabase/migrations/20261208121754_stop_copying_contact_details.sql.
-- The seeds turn it off while they insert their own profiles with fixed ids.
create or replace trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Stop keeping copies of email addresses and phone numbers in public.users.
--
-- Every signed-in user can read every row of that table. The originals are in auth.users, which the API
-- doesn't expose: the email as the login address, the phone number in the sign-up metadata. The app
-- already falls back to the login address, and friend search uses find_user_id_by_email().

-- New sign-ups no longer copy them.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.users (auth_id, full_name, username, avatar_url)
  values (
    new.id,
    coalesce(
      nullif(new.raw_user_meta_data ->> 'full_name', ''),
      nullif(coalesce(new.raw_user_meta_data ->> 'first_name', '') || ' ' || coalesce(new.raw_user_meta_data ->> 'last_name', ''), ' ')
    ),
    new.raw_user_meta_data ->> 'username',
    new.raw_user_meta_data ->> 'avatar_url'
  );
  return new;
end;
$$;

-- Clear existing copies, but only where the original holds the same value.
update public.users u
set email = null
from auth.users a
where a.id = u.auth_id
  and u.email = a.email;

update public.users u
set phone = null
from auth.users a
where a.id = u.auth_id
  and (u.phone = '' or u.phone = a.raw_user_meta_data ->> 'phone');

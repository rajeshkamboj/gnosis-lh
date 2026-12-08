begin;

-- The composite membership foreign key already validates both IDs. Separate links
-- make PostgREST infer additional institute-membership paths through notifications.
alter table public.notifications
  drop constraint notifications_institute_id_fkey,
  drop constraint notifications_profile_id_fkey;

notify pgrst, 'reload schema';

commit;

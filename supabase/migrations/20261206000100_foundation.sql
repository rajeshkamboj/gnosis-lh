begin;

create table public.institutes (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 160),
  currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  timezone text not null default 'Asia/Kolkata',
  created_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users (id) on delete restrict,
  display_name text not null check (length(btrim(display_name)) between 1 and 120),
  created_at timestamptz not null default now()
);

create table public.institute_members (
  institute_id uuid not null references public.institutes (id) on delete restrict,
  profile_id uuid not null references public.profiles (id) on delete restrict,
  role text not null check (role = 'administrator'),
  status text not null default 'active' check (status in ('active', 'revoked')),
  created_at timestamptz not null default now(),
  primary key (institute_id, profile_id)
);

create index institute_members_active_by_profile
  on public.institute_members (profile_id, institute_id)
  where status = 'active' and role = 'administrator';

create table public.app_settings (
  institute_id uuid primary key references public.institutes (id) on delete restrict,
  locale text not null default 'en-IN',
  created_at timestamptz not null default now()
);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes (id) on delete restrict,
  actor_id uuid references public.profiles (id) on delete restrict,
  action text not null check (length(btrim(action)) between 1 and 80),
  created_at timestamptz not null default now()
);

create index audit_logs_by_institute_date on public.audit_logs (institute_id, created_at desc);

alter table public.institutes enable row level security;
alter table public.profiles enable row level security;
alter table public.institute_members enable row level security;
alter table public.app_settings enable row level security;
alter table public.audit_logs enable row level security;

revoke all on public.institutes, public.profiles, public.institute_members, public.app_settings, public.audit_logs
  from public, anon, authenticated;
grant select, insert, update on public.institutes, public.profiles, public.institute_members, public.app_settings to service_role;
grant select, insert on public.audit_logs to service_role;
grant select on public.institutes, public.profiles, public.institute_members, public.app_settings, public.audit_logs
  to authenticated;

create policy profile_self_read on public.profiles
  for select to authenticated using (
    id = (select auth.uid()) and (select auth.jwt() ->> 'aal') = 'aal2'
  );

create policy membership_self_read on public.institute_members
  for select to authenticated using (
    profile_id = (select auth.uid()) and role = 'administrator' and status = 'active'
    and (select auth.jwt() ->> 'aal') = 'aal2'
  );

create policy institute_member_read on public.institutes
  for select to authenticated using (
    exists (select 1 from public.institute_members m where m.institute_id = institutes.id
      and m.profile_id = (select auth.uid()) and m.role = 'administrator' and m.status = 'active')
    and (select auth.jwt() ->> 'aal') = 'aal2'
  );

create policy settings_member_read on public.app_settings
  for select to authenticated using (
    exists (select 1 from public.institute_members m where m.institute_id = app_settings.institute_id
      and m.profile_id = (select auth.uid()) and m.role = 'administrator' and m.status = 'active')
    and (select auth.jwt() ->> 'aal') = 'aal2'
  );

create policy audit_member_read on public.audit_logs
  for select to authenticated using (
    exists (select 1 from public.institute_members m where m.institute_id = audit_logs.institute_id
      and m.profile_id = (select auth.uid()) and m.role = 'administrator' and m.status = 'active')
    and (select auth.jwt() ->> 'aal') = 'aal2'
  );

-- Future routines start closed to public callers and must grant EXECUTE deliberately.
alter default privileges revoke execute on functions from public;
alter default privileges in schema public revoke execute on functions from anon, authenticated;

commit;

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(11);

insert into auth.users (id, email) values
  ('10000000-0000-4000-8000-000000000001', 'synthetic-a@example.test'),
  ('10000000-0000-4000-8000-000000000002', 'synthetic-b@example.test');
insert into public.profiles (id, display_name) values
  ('10000000-0000-4000-8000-000000000001', 'Synthetic A'),
  ('10000000-0000-4000-8000-000000000002', 'Synthetic B');
insert into public.institutes (id, name) values
  ('20000000-0000-4000-8000-000000000001', 'Institute A'),
  ('20000000-0000-4000-8000-000000000002', 'Institute B');
insert into public.institute_members (institute_id, profile_id, role) values
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'administrator'),
  ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 'administrator');
insert into public.app_settings (institute_id) select id from public.institutes;
insert into public.audit_logs (institute_id, action) select id, 'synthetic' from public.institutes;

set local role anon;
select throws_ok('select * from public.institutes', '42501', null, 'anonymous cannot read institutes');
reset role;

set local role authenticated;
set local "request.jwt.claims" = '{"sub":"10000000-0000-4000-8000-000000000001","aal":"aal1"}';
select is((select count(*) from public.institutes), 0::bigint, 'AAL1 cannot read a tenant');
select is((select count(*) from public.profiles), 0::bigint, 'AAL1 cannot read a profile');

set local "request.jwt.claims" = '{"sub":"10000000-0000-4000-8000-000000000001","aal":"aal2"}';
select results_eq('select name from public.institutes', $$values ('Institute A'::text)$$, 'A sees only A');
select is((select count(*) from public.institute_members), 1::bigint, 'A sees only its active membership');
select is((select count(*) from public.app_settings), 1::bigint, 'settings are tenant scoped');
select is((select count(*) from public.audit_logs), 1::bigint, 'audit events are tenant scoped');
select throws_ok($$update public.institutes set name='Changed'$$, '42501', null, 'no direct tenant writes');
select throws_ok('delete from public.audit_logs', '42501', null, 'no direct audit deletions');

set local "request.jwt.claims" = '{"sub":"10000000-0000-4000-8000-000000000002","aal":"aal2"}';
select results_eq('select name from public.institutes', $$values ('Institute B'::text)$$, 'B sees only B');
reset role;
update public.institute_members set status = 'revoked' where profile_id = '10000000-0000-4000-8000-000000000002';
set local role authenticated;
select is((select count(*) from public.institutes), 0::bigint, 'revocation takes effect on existing AAL2 claims');
select * from finish();
rollback;

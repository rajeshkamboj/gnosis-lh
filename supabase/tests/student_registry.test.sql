begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(17);

insert into auth.users(id,email) values ('10000000-0000-4000-8000-000000000011','registry-a@example.test');
insert into public.profiles(id,display_name) values ('10000000-0000-4000-8000-000000000011','Registry test');
insert into public.institutes(id,name) values
  ('20000000-0000-4000-8000-000000000011','Registry A'),('20000000-0000-4000-8000-000000000012','Registry B');
insert into public.institute_members(institute_id,profile_id,role) values
  ('20000000-0000-4000-8000-000000000011','10000000-0000-4000-8000-000000000011','administrator');

insert into public.batches(institute_id,name,subject,grade,start_date)
  values('20000000-0000-4000-8000-000000000012','Tenant B only','Synthetic',6,'2026-01-01');

set local role authenticated;
set local "request.jwt.claims" = '{"sub":"10000000-0000-4000-8000-000000000011","aal":"aal1"}';
select throws_ok($$select registry_command('20000000-0000-4000-8000-000000000011','batch_create','{}')$$,
  '42501',null,'MFA is required for a write');
set local "request.jwt.claims" = '{"sub":"10000000-0000-4000-8000-000000000011","aal":"aal2"}';
select throws_ok($$select registry_command('20000000-0000-4000-8000-000000000012','batch_create','{}')$$,
  '42501',null,'tenant B command is denied');
select is((select count(*) from public.batches where name='Tenant B only'),0::bigint,'cross-tenant batches are hidden');
select lives_ok($$select registry_command('20000000-0000-4000-8000-000000000011','student_create',
  '{"public_code":"DEMO-1","name":"Synthetic Learner","father_name":"Synthetic Guardian","birth_date":"2014-01-01","school":"Demo School","grade":6,"whatsapp":"+919000000000","admission_date":"2026-01-01"}')$$,
  'student with required fields is saved');
select throws_ok($$update public.students set grade=7$$, '42501',null,'direct writes are denied');
select lives_ok($$select registry_import('20000000-0000-4000-8000-000000000011',
  '[{"record":{"public_code":"DEMO-2","name":"Synthetic Sibling","father_name":"Synthetic Guardian","birth_date":"2016-01-01","school":"Demo School","grade":4,"whatsapp":"+919000000000","admission_date":"2026-01-01"}}]')$$,
  'siblings may share a phone');
select throws_ok($$select registry_import('20000000-0000-4000-8000-000000000011',
  '[{"record":{"public_code":"DEMO-2","name":"Synthetic Sibling","father_name":"Synthetic Guardian","birth_date":"2016-01-01","school":"Demo School","grade":4,"whatsapp":"+919000000000","admission_date":"2026-01-01"}}]')$$,
  '23505',null,'duplicate import cannot create a second identity');
select lives_ok($$select registry_command('20000000-0000-4000-8000-000000000011','batch_create',
  '{"name":"Synthetic Batch A","subject":"Maths","grade":6,"start_on":"2026-01-01","monthly_paise":100000}')$$,
  'batch and fee plan created together');
select lives_ok($$select registry_command('20000000-0000-4000-8000-000000000011','enrol',
  jsonb_build_object('student_id',s.id,'batch_id',f.batch_id,'fee_plan_id',f.id,'start_on','2026-01-01'))
  from public.students s cross join public.fee_plans f where s.public_code='DEMO-1'$$,
  'initial enrolment succeeds');
select throws_ok($$select registry_command('20000000-0000-4000-8000-000000000011','enrol',
  jsonb_build_object('student_id',s.id,'batch_id',f.batch_id,'fee_plan_id',f.id,'start_on','2026-01-10'))
  from public.students s cross join public.fee_plans f where s.public_code='DEMO-1'$$,
  '23P01',null,'overlapping dates are rejected by the database');
select throws_ok($$select registry_command('20000000-0000-4000-8000-000000000011','transfer',
  jsonb_build_object('id',e.id,'revision',e.revision,'batch_id',e.batch_id,'fee_plan_id',f.id,
  'reason','Synthetic invalid transfer','end_on','2026-02-12','start_on','2026-02-13'))
  from public.enrolments e join public.fee_plans f on f.batch_id=e.batch_id$$,
  'P0001','Review the transfer dates and explicitly confirm any same-day transfer','invalid transfer rolls back its close');
select is((select count(*) from public.enrolments where closed_on is null),1::bigint,'failed transfer preserved original');
do $$
declare enrolment public.enrolments;
begin
  select * into strict enrolment from public.enrolments;
  perform registry_command(enrolment.institute_id,'close',jsonb_build_object(
    'id',enrolment.id,'revision',enrolment.revision,'end_on','2026-02-12','reason','Synthetic release'));
  perform registry_command(enrolment.institute_id,'enrol',jsonb_build_object('student_id',enrolment.student_id,
    'batch_id',enrolment.batch_id,'fee_plan_id',(select id from public.fee_plans limit 1),'start_on','2026-03-20'));
end;
$$;
select results_eq(
  $$select v.service_day,(select count(*) from public.enrolments e where e.eligible_dates @> v.service_day)
    from (values ('2026-02-12'::date),('2026-02-13'::date),('2026-03-20'::date)) as v(service_day) order by 1$$,
  $$values ('2026-02-12'::date,1::bigint),('2026-02-13'::date,0::bigint),('2026-03-20'::date,1::bigint)$$,
  'inclusive closing date, inactive gap and separate rejoin are preserved');
select lives_ok($$select registry_command(e.institute_id,'date_correction',
  jsonb_build_object('id',e.id,'revision',e.revision,'start_on','2026-01-02','end_on','2026-02-11','reason','Synthetic historical correction'))
  from public.enrolments e where e.closed_on='2026-02-12'$$,
  'closed enrolment dates can be corrected before linked modules are installed');
select throws_ok($$select registry_command(b.institute_id,'batch_close',jsonb_build_object(
  'id',b.id,'revision',b.revision,'end_on',current_date+7,'reason','Synthetic closure','affected','stale'))
  from public.batches b$$, 'P0001','Closure preview changed. Review the current enrolments again',
  'batch close rejects a stale impact preview');
select lives_ok($$select registry_command(b.institute_id,'batch_close',jsonb_build_object(
  'id',b.id,'revision',b.revision,'end_on',current_date+7,'reason','Synthetic closure','affected',
  (select string_agg(e.id::text||':'||e.revision::text,',' order by e.id)
    from public.enrolments e where e.batch_id=b.id and e.closed_on is null)))
  from public.batches b$$, 'batch closure saves the reviewed changes atomically');
select is((select count(*) from public.enrolments where closed_on=current_date+7),
  1::bigint,'batch closure applies the inclusive last active date to the open enrolment');
select * from finish();
rollback;

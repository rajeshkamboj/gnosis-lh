begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(6);
insert into auth.users(id,email) values ('40000000-0000-4000-8000-000000000010','attendance@example.test');
insert into public.profiles(id,display_name) values ('40000000-0000-4000-8000-000000000010','Attendance fixture');
insert into public.institutes(id,name) values
 ('40000000-0000-4000-8000-000000000001','Attendance Institute'),('40000000-0000-4000-8000-000000000002','Other Institute');
insert into public.institute_members(institute_id,profile_id,role)
  values('40000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000010','administrator');

create temporary table attendance_fixture(key text primary key,value uuid);
grant select on attendance_fixture to authenticated;
set local "request.jwt.claims"='{"sub":"40000000-0000-4000-8000-000000000010","aal":"aal2"}';

do $$
declare tenant constant uuid:='40000000-0000-4000-8000-000000000001';
declare b uuid;
declare secondary uuid;
declare fee uuid;
declare student uuid;
declare original uuid;
declare rejoined uuid;
begin
  student:=public.registry_command(tenant,'student_create',
    '{"public_code":"ATT-1","name":"Attendance Demo","father_name":"Synthetic","birth_date":"2014-01-01","school":"Synthetic","grade":6,"whatsapp":"+919000000000","admission_date":"2026-01-01"}');
  b:=public.registry_command(tenant,'batch_create','{"name":"Synthetic Maths","subject":"Maths","grade":6,"start_on":"2026-01-01","monthly_paise":100000}');
  secondary:=public.registry_command(tenant,'batch_create','{"name":"Synthetic Science","subject":"Science","grade":6,"start_on":"2026-01-01","monthly_paise":100000}');
  select id into strict fee from public.fee_plans where institute_id=tenant and batch_id=b;
  original:=public.registry_command(tenant,'enrol',jsonb_build_object('student_id',student,'batch_id',b,'fee_plan_id',fee,'start_on','2026-01-01'));
  perform public.registry_command(tenant,'close',jsonb_build_object('id',original,'revision',1,'end_on','2026-01-05','reason','Synthetic release'));
  rejoined:=public.registry_command(tenant,'enrol',jsonb_build_object('student_id',student,'batch_id',b,'fee_plan_id',fee,'start_on','2026-01-08'));
  insert into public.batch_sessions(institute_id,batch_id,weekday,start_time,end_time,effective_from)
    values(tenant,b,1,'16:30','17:30','2026-01-01'),(tenant,b,4,'16:30','17:30','2026-01-01'),
      (tenant,secondary,1,'17:30','18:30','2026-01-01');
  insert into attendance_fixture values ('batch',b),('other',secondary),('student',student),('original',original),('rejoined',rejoined);
end;
$$;

set local role authenticated;
select throws_ok($$select public.attendance_month('40000000-0000-4000-8000-000000000002','2026-01-01',null)$$,
  '42501','Verified administrator required','another tenant calendar is denied');
select throws_ok($$delete from public.attendance_marks$$,'42501',null,'direct mark writes are denied');

do $$
declare tenant constant uuid:='40000000-0000-4000-8000-000000000001';
declare day constant date:='2026-01-05';
declare b uuid:=(select value from attendance_fixture where key='batch');
declare other uuid:=(select value from attendance_fixture where key='other');
declare student uuid:=(select value from attendance_fixture where key='student');
declare e uuid:=(select value from attendance_fixture where key='original');
declare rejoin uuid:=(select value from attendance_fixture where key='rejoined');
declare mutation uuid:=gen_random_uuid();
declare ctx jsonb;
declare request jsonb;
declare holiday jsonb;
declare h uuid;
declare wide uuid;
declare outcome jsonb;
begin
  assert jsonb_array_length(public.attendance_context(tenant,b,'2026-01-01')->'roster')=1,'join day is included';
  assert jsonb_array_length(public.attendance_context(tenant,b,'2026-01-06')->'roster')=0,'the rejoin gap is excluded';
  assert public.attendance_context(tenant,b,'2026-01-08')#>>'{roster,0,enrolment_id}'=rejoin::text,'use the new enrolment';
  ctx:=public.attendance_context(tenant,b,day);
  assert jsonb_array_length(ctx->'roster')=1,'the last class date is included';
  holiday:=public.attendance_holiday_context(tenant,b,day);
  request:=jsonb_build_object('day',day,'batch_id',b,'revision',0,'roster_key',ctx->>'roster_key',
    'marks',jsonb_build_array(jsonb_build_object('student_id',student,'enrolment_id',e,'status','absent')));
  outcome:=public.attendance_command(tenant,mutation,'save',request);
  assert outcome=public.attendance_command(tenant,mutation,'save',request),'retry must replay';
  assert outcome->>'marked'='1' and outcome->>'revision'='1','save returns counts and revision';
  begin
    perform public.attendance_command(tenant,gen_random_uuid(),'save',request);
    raise exception 'Stale save unexpectedly passed';
  exception when serialization_failure then null; end;
  begin
    perform public.attendance_command(tenant,gen_random_uuid(),'publish_holiday',jsonb_build_object('day',day,'batch_id',b,
      'title','Stale holiday','reason','Synthetic','fingerprint',holiday->>'fingerprint','confirm',true));
    raise exception 'Stale holiday unexpectedly passed';
  exception when serialization_failure then null; end;
  begin
    perform public.registry_command(tenant,'date_correction',jsonb_build_object('id',e,'revision',2,'start_on','2026-01-01',
      'end_on','2026-01-04','reason','Would orphan a mark'));
    raise exception 'A marked enrolment date was orphaned';
  exception when raise_exception then
    if sqlerrm<>'This enrolment change would invalidate saved attendance. Clear the affected marks first' then raise; end if;
  end;
  assert public.attendance_dashboard(tenant,day) @> '{"eligible":1,"marked":1,"absent":1}','dashboard matches the active mark';
  assert exists(select 1 from jsonb_array_elements(public.attendance_report(tenant,'2026-01-01',b,student)) item
    where item->>'day'=day::text and item->>'status'='absent'),'history contains the absence';
  holiday:=public.attendance_holiday_context(tenant,b,day);
  begin
    perform public.attendance_command(tenant,gen_random_uuid(),'publish_holiday',jsonb_build_object('day',day,'batch_id',b,
      'title','Batch break','reason','Synthetic','fingerprint',holiday->>'fingerprint'));
    raise exception 'Cancellation without consent went through';
  exception when raise_exception then
    if sqlerrm<>'Confirm cancellation of the affected registers' then raise; end if;
  end;
  h:=(public.attendance_command(tenant,gen_random_uuid(),'publish_holiday',jsonb_build_object('day',day,'batch_id',b,
    'title','Batch break','reason','Synthetic','fingerprint',holiday->>'fingerprint','confirm',true))->>'id')::uuid;
  assert (public.attendance_context(tenant,other,day)->>'holiday') is null,'scoped holiday must spare other batches';
  holiday:=public.attendance_holiday_context(tenant,null,day);
  wide:=(public.attendance_command(tenant,gen_random_uuid(),'publish_holiday',jsonb_build_object('day',day,'batch_id',null,
    'title','Institute break','reason','Synthetic','fingerprint',holiday->>'fingerprint'))->>'id')::uuid;
  assert public.attendance_context(tenant,b,day)->>'holiday'='Institute break','institute holiday wins';
  assert public.attendance_dashboard(tenant,day) @> '{"eligible":0,"marked":0,"absent":0}','holiday suppresses the absence';
  assert not exists(select 1 from jsonb_array_elements(public.attendance_report(tenant,'2026-01-01',b,student)) item
    where item->>'day'=day::text),'holiday does not count in reports';
  assert exists(select 1 from jsonb_array_elements(public.attendance_month(tenant,'2026-01-01',b)->'holidays') item
    where item->>'title'='Institute break'),'calendar contains the holiday';
  begin
    perform public.attendance_command(tenant,gen_random_uuid(),'save',request);
    raise exception 'A holiday accepted a mark';
  exception when raise_exception then
    if sqlerrm<>'A holiday prevents saving attendance' then raise; end if;
  end;
  perform public.attendance_command(tenant,gen_random_uuid(),'withdraw_holiday',jsonb_build_object('day',day,'holiday_id',wide,'reason','Synthetic'));
  assert public.attendance_context(tenant,b,day)->>'holiday'='Batch break','withdrawal leaves any other scoped holiday';
  perform public.attendance_command(tenant,gen_random_uuid(),'withdraw_holiday',jsonb_build_object('day',day,'holiday_id',h,'reason','Synthetic'));
  ctx:=public.attendance_context(tenant,b,day);
  assert (ctx->>'cancelled')::boolean,'withdrawal retains the cancelled register';
  perform public.attendance_command(tenant,gen_random_uuid(),'reopen',jsonb_build_object('day',day,'batch_id',b,'reason','Class resumed','revision',ctx->>'revision'));
  assert public.attendance_dashboard(tenant,day) @> '{"eligible":1,"marked":0,"absent":0}','reopened register starts unmarked';
end;
$$;
select pass('dated eligibility, revisions, replay, holiday conflict, scoped cancellation and reopening');
select is((select count(*) from public.attendance_registers),1::bigint,'one register per batch and date');
select is((select count(*) from public.audit_logs where action='attendance.cancel_for_holiday'),1::bigint,'cancellation is audited');
set local "request.jwt.claims"='{"sub":"40000000-0000-4000-8000-000000000010","aal":"aal1"}';
select is((select count(*) from public.attendance_registers),0::bigint,'AAL1 cannot read registers');
select * from finish();
rollback;

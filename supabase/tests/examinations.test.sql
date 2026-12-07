begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(5);

insert into auth.users(id,email) values ('50000000-0000-4000-8000-000000000010','exam@example.test');
insert into public.profiles(id,display_name) values ('50000000-0000-4000-8000-000000000010','Exam fixture');
insert into public.institutes(id,name) values
  ('50000000-0000-4000-8000-000000000001','Synthetic institute'),
  ('50000000-0000-4000-8000-000000000002','Other institute');
insert into public.institute_members(institute_id,profile_id,role)
  values ('50000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000010','administrator');
create temporary table exam_fixture(key text primary key,id uuid);
grant select on exam_fixture to authenticated;
set local "request.jwt.claims"='{"sub":"50000000-0000-4000-8000-000000000010","aal":"aal2"}';

do $$
declare
  tenant constant uuid:='50000000-0000-4000-8000-000000000001';
  batch uuid;
  plan uuid;
  student uuid;
begin
  batch:=public.registry_command(tenant,'batch_create',
    '{"name":"Synthetic Maths","subject":"Maths","grade":6,"start_on":"2026-01-01","monthly_paise":100000}');
  select id into strict plan from public.fee_plans where institute_id=tenant and batch_id=batch;
  insert into exam_fixture values ('batch',batch);
  for i in 1..5 loop
    student:=public.registry_command(tenant,'student_create',
      jsonb_build_object('public_code','EX-'||i,'name','Synthetic '||i,'father_name','Synthetic guardian',
        'birth_date','2014-01-01','school','Synthetic','grade',6,'whatsapp','+919000000000','admission_date','2026-01-01'));
    perform public.registry_command(tenant,'enrol',
      jsonb_build_object('student_id',student,'batch_id',batch,'fee_plan_id',plan,'start_on',case when i=5 then '2026-01-10' else '2026-01-01' end));
    insert into exam_fixture values ('student'||i,student);
  end loop;
end;
$$;

set local role authenticated;
select throws_ok($$insert into public.exams(id) values(gen_random_uuid())$$,'42501',null,'Direct exam writes are denied');
select throws_ok($$select public.exam_command('50000000-0000-4000-8000-000000000002',gen_random_uuid(),'create','{}')$$,
  '42501','Verified administrator required','Cross-tenant exam commands are denied');
select is((select count(*) from public.exam_progress('50000000-0000-4000-8000-000000000002',gen_random_uuid(),'2026-01-01','2026-02-01')),
  0::bigint,'Cross-tenant progress reads return no rows');
set local "request.jwt.claims"='{"sub":"50000000-0000-4000-8000-000000000010","aal":"aal1"}';
select throws_ok($$select public.exam_command('50000000-0000-4000-8000-000000000001',gen_random_uuid(),'create','{}')$$,
  '42501','Verified administrator required','MFA is required for exam commands');
set local "request.jwt.claims"='{"sub":"50000000-0000-4000-8000-000000000010","aal":"aal2"}';

do $$
declare
  tenant constant uuid:='50000000-0000-4000-8000-000000000001';
  batch uuid:=(select id from exam_fixture where key='batch');
  s1 uuid:=(select id from exam_fixture where key='student1');
  s2 uuid:=(select id from exam_fixture where key='student2');
  s3 uuid:=(select id from exam_fixture where key='student3');
  s4 uuid:=(select id from exam_fixture where key='student4');
  s5 uuid:=(select id from exam_fixture where key='student5');
  command_key uuid:=gen_random_uuid();
  body jsonb:=jsonb_build_object('batch_id',batch,'exam_on','2026-01-05','title','Unit test',
    'subject','Maths','mode','selected','max_marks',4000,'pass_marks',1600);
  exam uuid;
  outcome jsonb;
  roster jsonb;
  scores jsonb;
  revision integer;
begin
  outcome:=public.exam_command(tenant,command_key,'create',body);
  assert outcome=public.exam_command(tenant,command_key,'create',body),'creation retries replay exactly';
  exam:=(outcome->>'id')::uuid;
  roster:=public.exam_roster(tenant,exam);
  assert jsonb_array_length(roster->'eligible')=4,'Only dated enrolments are eligible';
  begin
    perform public.exam_command(tenant,gen_random_uuid(),'freeze',jsonb_build_object('exam_id',exam,'revision',1,
      'fingerprint',roster->>'fingerprint','students',jsonb_build_array(s1,s5)));
    raise exception 'Ineligible student passed';
  exception when raise_exception then
    if sqlerrm<>'Only students enrolled on the exam date can participate' then raise; end if;
  end;
  perform public.exam_command(tenant,gen_random_uuid(),'freeze',jsonb_build_object('exam_id',exam,'revision',1,
    'fingerprint',roster->>'fingerprint','students',jsonb_build_array(s1,s2,s3,s4)));
  assert not exists(select from public.exam_results where exam_id=exam),'No placeholder results';
  begin
    perform public.registry_command(tenant,'close',jsonb_build_object('id',
      (select enrolment_id from public.exam_participants where exam_id=exam and student_id=s1),
      'revision',1,'end_on','2026-01-04','reason','Synthetic early closure'));
    raise exception 'Closure invalidated a frozen participant';
  exception when raise_exception then
    if sqlerrm<>'This enrolment change would invalidate a frozen exam participant' then raise; end if;
  end;
  begin
    perform public.exam_command(tenant,gen_random_uuid(),'publish',jsonb_build_object('exam_id',exam,'revision',2));
    raise exception 'Incomplete publication passed';
  exception when raise_exception then
    if sqlerrm<>'Record a result status for every participant before publishing' then raise; end if;
  end;
  revision:=2;
  for scores in select * from jsonb_array_elements(jsonb_build_array(
    jsonb_build_object('student_id',s1,'marks',3200,'status','evaluated'),
    jsonb_build_object('student_id',s2,'marks',3200,'status','evaluated'),
    jsonb_build_object('student_id',s3,'marks',2000,'status','evaluated'),
    jsonb_build_object('student_id',s4,'marks',null,'status','absent'))) as a
  loop
    perform public.exam_command(tenant,gen_random_uuid(),'mark',scores||jsonb_build_object('exam_id',exam,'revision',revision));
    revision:=revision+1;
  end loop;
  assert not exists(select from public.exam_progress(tenant,s1,'2026-01-01','2026-02-01')),'Draft results stay out of progress';
  perform public.exam_command(tenant,gen_random_uuid(),'publish',jsonb_build_object('exam_id',exam,'revision',revision));
  select snapshot into scores from public.exam_publication_versions where exam_id=exam and version=1;
  assert scores#>>'{cohort,average}'='2800.00','Average excludes absence';
  assert scores#>>'{results,0,rank}'='1' and scores#>>'{results,1,rank}'='1' and scores#>>'{results,2,rank}'='3','Competition ranks preserve ties';
  assert scores#>>'{results,0,grade}'='B','Exact grade threshold';
  assert scores#>>'{results,3,rank}' is null,'Absent participant has no rank';
  perform public.exam_command(tenant,gen_random_uuid(),'correct',jsonb_build_object('exam_id',exam,'revision',revision+1,
    'student_id',s3,'status','evaluated','marks',0,'reason','Corrected recorded score'));
  assert (select version=2 and result->>'marks'='0' and not(result?'rank')
    from public.exam_progress(tenant,s3,'2026-01-01','2026-02-01')),'Progress preserves evaluated zero and omits rank';
  assert exists(select from public.exam_publication_versions where exam_id=exam and version=1 and snapshot=scores),'Corrections preserve the old snapshot';
  assert (select result->>'marks'='2000' and not(result?'rank') from public.exam_progress_revision(tenant,s3,exam,1)),
    'A prior guardian export uses the old marks and hides rank';
  assert not exists(select from public.exam_progress_revision(tenant,s5,exam,1)),'Excluded students cannot generate a prior report';
  assert not exists(select from public.exam_progress(tenant,s5,'2026-01-01','2026-02-01')),'Excluded students have no result';
end;
$$;
select pass('Exam lifecycle and revision assertions completed');
select * from finish();
rollback;


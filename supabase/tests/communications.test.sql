begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(4);
insert into auth.users(id,email) values ('60000000-0000-4000-8000-000000000010','phase6@example.test');
insert into public.profiles(id,display_name) values ('60000000-0000-4000-8000-000000000010','Communication fixture');
insert into public.institutes(id,name) values ('60000000-0000-4000-8000-000000000001','Synthetic institute'),
  ('60000000-0000-4000-8000-000000000002','Other institute');
insert into public.institute_members(institute_id,profile_id,role)
  values ('60000000-0000-4000-8000-000000000001','60000000-0000-4000-8000-000000000010','administrator');
insert into public.billing_policies(institute_id,effective_on,approved_at,approval_reference,cycle_mode,auto_apply_credit)
  values('60000000-0000-4000-8000-000000000001','2026-01-01',now(),'SYNTHETIC-ONLY','calendar',false);
select set_config('request.jwt.claims',jsonb_build_object(
  'sub','60000000-0000-4000-8000-000000000010','aal','aal2',
  'amr',jsonb_build_array(jsonb_build_object('method','totp','timestamp',extract(epoch from now())::bigint))
)::text,true);
create temporary table comm_fixture(k text primary key,id uuid);
grant select on comm_fixture to authenticated;

do $$
declare t constant uuid:='60000000-0000-4000-8000-000000000001';
declare s uuid;
declare b uuid;
declare f uuid;
declare e uuid;
begin
  b:=public.registry_command(t,'batch_create','{"name":"Synthetic maths","subject":"Maths","grade":6,"start_on":"2026-01-01","monthly_paise":100000}');
  select id into f from public.fee_plans where institute_id=t and batch_id=b;
  for i in 1..3 loop
    s:=public.registry_command(t,'student_create',jsonb_build_object('public_code','COMM-'||i,'name','Synthetic '||i,'father_name','Fixture guardian',
      'birth_date','2014-01-01','school','Synthetic','grade',6,'whatsapp','+919000000000','admission_date','2026-01-01'));
    insert into comm_fixture values ('s'||i,s);
    e:=public.registry_command(t,'enrol',jsonb_build_object('student_id',s,'batch_id',b,'fee_plan_id',f,'start_on','2026-01-01'));
    if i=1 then insert into comm_fixture values ('enrol',e); end if;
  end loop;
end;
$$;

set local role authenticated;
select throws_ok($$insert into public.announcements(id) values(gen_random_uuid())$$,'42501',null,'Direct announcement writes denied');
select throws_ok($$select public.communication_command('60000000-0000-4000-8000-000000000002','payee','{}')$$,
  '42501','Verified administrator required','Cross-tenant communication changes denied');
select is((select count(*) from public.communication_inbox('60000000-0000-4000-8000-000000000002')),0::bigint,'Cross-tenant notifications hidden');

do $$
declare t constant uuid:='60000000-0000-4000-8000-000000000001';
declare s1 uuid:=(select id from comm_fixture where k='s1');
declare s2 uuid:=(select id from comm_fixture where k='s2');
declare s3 uuid:=(select id from comm_fixture where k='s3');
declare enrol uuid:=(select id from comm_fixture where k='enrol');
declare q jsonb;
declare r jsonb;
declare target jsonb;
declare request jsonb;
declare msg jsonb;
declare first_msg uuid;
declare rid uuid;
declare ev text;
begin
  r:=public.communication_preview(t,'general','selected',array[s1,s2,s3],null,null);
  assert jsonb_array_length(r->'recipients')=0 and jsonb_array_length(r->'skipped')=3,'Unknown consent blocks recipients';
  perform public.communication_command(t,'consent',jsonb_build_object('student_id',s1,'phone','+919000000000','status','allowed','confirm',true));
  perform public.communication_command(t,'consent',jsonb_build_object('student_id',s2,'phone','+919000000000','status','allowed','confirm',true));
  perform public.communication_command(t,'consent',jsonb_build_object('student_id',s3,'phone','+919000000000','status','opted_out','confirm',true));
  r:=public.communication_preview(t,'general','selected',array[s1,s2,s3],null,null);
  assert jsonb_array_length(r->'recipients')=1 and jsonb_array_length(r#>'{recipients,0,members}')=2,'General notices group opted-in siblings only';
  assert r#>>'{skipped,0,reason}'='Opted out','Opt-outs are reported';
  target:=r#>'{recipients,0}';
  request:=jsonb_build_object('key',gen_random_uuid(),'kind','general','title','Synthetic notice','body','Synthetic message',
    'audience',jsonb_build_object('scope','selected','students',array[s1,s2,s3]),'student_id',target->>'student_id','fingerprint',target->>'fingerprint');
  msg:=public.communication_command(t,'prepare',request);
  first_msg:=(msg->>'id')::uuid;
  assert msg=public.communication_command(t,'prepare',request),'Exact retries reuse the existing preparation';
  perform public.communication_command(t,'handoff',jsonb_build_object('id',first_msg));
  perform public.communication_command(t,'sent',jsonb_build_object('id',first_msg));
  ev:='handoff:'||first_msg;
  perform public.communication_command(t,'read',jsonb_build_object('event',ev));
  assert (select read_at is not null from public.communication_inbox(t) where event_key=ev),'Manual handoff appears and stays read';
  assert not exists(select from public.communication_inbox(t) where title='fake'),'No provider event generated';

  q:=public.finance_quote(t,enrol,'2026-02-05');
  perform public.finance_command(t,gen_random_uuid(),'issue',jsonb_build_object('student_id',s1,'target_id',enrol,
    'bill_day','2026-02-05','fingerprint',q->>'fingerprint'));
  r:=public.communication_preview(t,'fee','dues',array[]::uuid[],null,null);
  assert r#>>'{recipients,0,members,0,detail,total}'='100000','Source of truth is live invoice dues';
  assert r#>'{recipients,0,payment}'='null'::jsonb,'Payment QR stays off until attested';
  perform public.communication_command(t,'payee','{"upi":"fixture@bank","name":"Synthetic institute","confirm":true}');
  r:=public.communication_preview(t,'fee','dues',array[]::uuid[],null,null);
  assert r#>>'{recipients,0,payment,upi}'='fixture@bank','Only explicitly recorded payee is included';
  target:=r#>'{recipients,0}';
  request:=jsonb_build_object('key',gen_random_uuid(),'kind','fee','title','Fee reminder','body','',
    'audience',jsonb_build_object('scope','dues','students',array[]::uuid[]),'student_id',s1,'fingerprint',target->>'fingerprint');
  msg:=public.communication_command(t,'prepare',request);
  rid:=(public.finance_command(t,gen_random_uuid(),'payment',jsonb_build_object('student_id',s1,'amount_paise',40000,'method','cash'))->>'id')::uuid;
  begin
    perform public.communication_command(t,'refresh',jsonb_build_object('id',msg->>'id'));
    raise exception 'Stale card was accepted';
  exception when raise_exception then
    if sqlerrm<>'Recipient, consent or source data changed. Review a fresh preview' then raise; end if;
  end;
  r:=public.communication_preview(t,'fee','dues',array[]::uuid[],null,null);
  assert r#>>'{recipients,0,members,0,detail,total}'='60000','Refreshed review has the new dues';
  r:=public.communication_preview(t,'receipt','student',array[s2],null,rid);
  assert jsonb_array_length(r->'recipients')=0,'A receipt scoped to the wrong student cannot be exported';
  r:=public.communication_preview(t,'receipt','student',array[s1],null,rid);
  assert r#>>'{recipients,0,members,0,detail,paise}'='40000','Matching receipt reports confirmed cash only';

  perform public.communication_command(t,'consent',jsonb_build_object('student_id',s1,'phone','+919000000000','status','opted_out','confirm',true));
  begin
    perform public.communication_command(t,'refresh',jsonb_build_object('id',first_msg));
    raise exception 'Revoked consent was accepted';
  exception when raise_exception then
    if sqlerrm<>'Recipient, consent or source data changed. Review a fresh preview' then raise; end if;
  end;
end;
$$;
select pass('consent, group, private receipt, stale balance and notification lifecycle');
select * from finish();
rollback;


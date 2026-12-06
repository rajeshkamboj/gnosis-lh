begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public,extensions;
select plan(7);

insert into auth.users(id,email) values ('30000000-0000-4000-8000-000000000001','finance-test@example.test');
insert into public.profiles(id,display_name) values ('30000000-0000-4000-8000-000000000001','Finance fixture');
insert into public.institutes(id,name) values
  ('30000000-0000-4000-8000-000000000011','Finance fixture'),
  ('30000000-0000-4000-8000-000000000012','Anniversary fixture'),
  ('30000000-0000-4000-8000-000000000013','Custom fixture');
insert into public.institute_members(institute_id,profile_id,role)
  select id,'30000000-0000-4000-8000-000000000001','administrator'
  from public.institutes where id between '30000000-0000-4000-8000-000000000011' and '30000000-0000-4000-8000-000000000013';

create temporary table finance_fixture (
  tenant uuid, student uuid, enrolment uuid, batch uuid
);
grant select on finance_fixture to authenticated;
select set_config('request.jwt.claims',jsonb_build_object(
  'sub','30000000-0000-4000-8000-000000000001','aal','aal2',
  'amr',jsonb_build_array(jsonb_build_object('method','totp','timestamp',extract(epoch from now())::bigint))
)::text,true);

do $$
declare t uuid;
declare student uuid;
declare batch uuid;
declare enrol uuid;
declare plan uuid;
begin
  for t in select id from public.institutes where id between '30000000-0000-4000-8000-000000000011'
      and '30000000-0000-4000-8000-000000000013' loop
    student:=public.registry_command(t,'student_create',
      '{"public_code":"DEM-11","name":"Synthetic learner","father_name":"Synthetic guardian","birth_date":"2014-01-01","school":"Synthetic school","grade":6,"whatsapp":"+919000000000","admission_date":"2026-01-01"}');
    batch:=public.registry_command(t,'batch_create',
      '{"name":"Synthetic Maths","subject":"Maths","grade":6,"start_on":"2026-01-01","monthly_paise":100000}');
    select id into plan from public.fee_plans where institute_id=t and batch_id=batch;
    enrol:=public.registry_command(t,'enrol',jsonb_build_object('student_id',student,'batch_id',batch,
      'fee_plan_id',plan,'start_on',case when right(t::text,2)='12' then '2026-01-31'
        when right(t::text,2)='13' then '2026-04-26' else '2026-01-01' end));
    insert into finance_fixture values(t,student,enrol,batch);
  end loop;
end;
$$;

set local role authenticated;
select throws_ok($$select public.finance_command(tenant,gen_random_uuid(),'payment',
  jsonb_build_object('student_id',student,'amount_paise',40000,'method','cash'))
  from finance_fixture where right(tenant::text,2)='11'$$,
  '42501','Finance posting is awaiting an approved billing policy','unapproved finance cannot post');
reset role;

insert into public.billing_policies(institute_id,effective_on,approved_at,approval_reference,cycle_mode,
  custom_cycles,allow_corrections,auto_apply_credit)
select tenant,'2026-01-01',now(),'SYNTHETIC-TEST-ONLY',
  case right(tenant::text,2) when '12' then 'anniversary' when '13' then 'custom' else 'calendar' end,
  case when right(tenant::text,2)='13' then '[{"from":"2026-04-15","until":"2026-05-15","rate_paise":100000},
    {"from":"2026-05-15","until":"2026-06-15","rate_paise":100000}]'::jsonb else '[]'::jsonb end,
  true,false from finance_fixture;

set local role authenticated;
select throws_ok($$insert into public.ledger_accounts(institute_id,currency,code)
  select tenant,'INR','AR' from finance_fixture$$,'42501',null,'direct journal account writes are denied');

do $$
declare f finance_fixture;
declare a finance_fixture;
declare c finance_fixture;
declare quote jsonb;
declare request jsonb;
declare invoice_one uuid;
declare invoice_two uuid;
declare payment_one uuid;
declare payment_two uuid;
declare key uuid:=gen_random_uuid();
declare receipt jsonb;
declare payment_request jsonb;
declare current_local date:=(now() at time zone 'Asia/Kolkata')::date;
begin
  select * into f from finance_fixture where right(tenant::text,2)='11';
  select * into a from finance_fixture where right(tenant::text,2)='12';
  select * into c from finance_fixture where right(tenant::text,2)='13';
  quote:=public.finance_quote(a.tenant,a.enrolment,'2026-02-28');
  assert quote->>'from'='2026-02-28' and quote->>'until'='2026-03-31', 'Anniversary anchor must clamp from original joining day';
  quote:=public.finance_quote(c.tenant,c.enrolment,'2026-05-01');
  assert quote->>'amount_paise'='63333', 'Custom billing has 19 of 30 days';
  quote:=public.finance_quote(f.tenant,f.enrolment,'2026-02-05');
  assert quote->>'amount_paise'='100000' and quote->>'nominal_days'='28', 'Calendar month uses the actual February denominator';
  request:=jsonb_build_object('student_id',f.student,'target_id',f.enrolment,'bill_day','2026-02-05',
    'fingerprint',quote->>'fingerprint');
  invoice_one:=(public.finance_command(f.tenant,gen_random_uuid(),'issue',request)->>'id')::uuid;
  begin
    perform public.finance_command(f.tenant,gen_random_uuid(),'issue',request);
    raise exception 'Duplicate invoice unexpectedly succeeded';
  exception when exclusion_violation or unique_violation then null;
  end;
  payment_request:=jsonb_build_object('student_id',f.student,'amount_paise',40000,'method','cash');
  receipt:=public.finance_command(f.tenant,key,'payment',payment_request);
  assert receipt=public.finance_command(f.tenant,key,'payment',payment_request), 'Identical command must replay the receipt';
  payment_one:=(receipt->>'id')::uuid;
  begin
    perform public.finance_command(f.tenant,key,'payment',payment_request||'{"amount_paise":50000}');
    raise exception 'Changed idempotency request unexpectedly succeeded';
  exception when unique_violation then null;
  end;
  assert (select due_paise=60000 from public.finance_invoice_balances where id=invoice_one), 'Partial payment must leave 60000 due';
  payment_two:=(public.finance_command(f.tenant,gen_random_uuid(),'payment',jsonb_build_object(
    'student_id',f.student,'amount_paise',75000,'method','upi','external_ref','FIXTURE-REFERENCE'))->>'id')::uuid;
  assert (select advance_paise=15000 from public.finance_payment_balances where id=payment_two), 'Excess payment must become advance';
  assert (select due_paise=0 from public.finance_invoice_balances where id=invoice_one), 'Fully allocated invoice must settle';
  begin
    perform public.finance_command(f.tenant,gen_random_uuid(),'payment',jsonb_build_object(
      'student_id',f.student,'amount_paise',10000,'method','upi','external_ref',' fixture-reference '));
    raise exception 'Duplicate bank reference unexpectedly succeeded';
  exception when unique_violation then null;
  end;
  perform public.finance_command(f.tenant,gen_random_uuid(),'refund',jsonb_build_object('student_id',f.student,
    'target_id',payment_two,'kind','refund','amount_paise',10000,'method','upi','external_ref','REFUND-REFERENCE','reason','Synthetic refund'));
  assert (select advance_paise=5000 from public.finance_payment_balances where id=payment_two), 'Refund should reduce advance without reopening the invoice';
  perform public.finance_command(f.tenant,gen_random_uuid(),'recognize',jsonb_build_object('student_id',f.student,
    'target_id',invoice_one,'through_on','2026-02-28'));
  perform public.finance_command(f.tenant,gen_random_uuid(),'adjust',jsonb_build_object('student_id',f.student,
    'target_id',invoice_one,'kind','discount','discount_basis_points',1000,'ack_reopen',true,'reason','Synthetic discount'));
  assert (select net_paise=90000 and due_paise=0 from public.finance_invoice_balances where id=invoice_one), 'Discount must release excess allocation';
  perform public.finance_command(f.tenant,gen_random_uuid(),'refund',jsonb_build_object('student_id',f.student,
    'target_id',payment_one,'kind','reversal','method','cash','ack_reopen',true,'reason','Erroneous synthetic receipt'));
  assert (select due_paise=40000 from public.finance_invoice_balances where id=invoice_one), 'Receipt reversal must reopen the applied dues';

  quote:=public.finance_quote(f.tenant,f.enrolment,'2026-03-02');
  invoice_two:=(public.finance_command(f.tenant,gen_random_uuid(),'issue',jsonb_build_object('student_id',f.student,
    'target_id',f.enrolment,'bill_day','2026-03-02','fingerprint',quote->>'fingerprint'))->>'id')::uuid;
  perform public.finance_command(f.tenant,gen_random_uuid(),'apply',jsonb_build_object('student_id',f.student,'target_id',payment_two));
  assert (select due_paise=25000 from public.finance_invoice_balances where id=invoice_one), 'Existing advance must apply oldest first';
  assert (select due_paise=100000 from public.finance_invoice_balances where id=invoice_two), 'Second invoice must remain untouched while the oldest is due';
  assert (select sum(amount_paise)-sum(corrected_paise)=65000 from public.finance_payment_balances where institute_id=f.tenant),
    'Confirmed net cash must reconcile independently of allocations';
  assert current_local>='2026-03-31', 'Fixture needs a date after the sample cycles';
end;
$$;
select pass('two-cycle finance posting, idempotency, partial/advance, refund, reversal, proration and bank reference checks');

set constraints finance_balanced_journal immediate;
select is((select count(*) from (
  select j.id from public.journal_entries j join public.journal_lines l on j.id=l.journal_id
    group by j.id having sum(l.debit_paise)<>sum(l.credit_paise)
) out_of_balance),0::bigint,'every committed journal entry balances');
select is((select sum(due_paise)::bigint from public.finance_invoice_balances),125000::bigint,
  'two invoice balances reconcile to the paise');

do $$
declare fixture finance_fixture;
declare placement public.enrolments;
begin
  select * into fixture from finance_fixture where right(tenant::text,2)='11';
  select * into placement from public.enrolments where id=fixture.enrolment;
  perform public.registry_command(fixture.tenant,'close',jsonb_build_object('id',placement.id,
    'revision',placement.revision,'end_on','2026-03-12','reason','Synthetic mid-cycle release'));
  assert (select closed_on='2026-03-12' from public.enrolments where id=placement.id), 'Release must be retained';
  assert (select due_paise=38710 from public.finance_invoice_balances where enrolment_id=placement.id
    order by invoice_number desc limit 1), 'Release must post a 61290 paise closure credit atomically';
end;
$$;
select pass('release shortens the billed cycle and posts a linked credit in the same transaction');

set local "request.jwt.claims" = '{"sub":"30000000-0000-4000-8000-000000000002","aal":"aal2"}';
select is((select count(*) from public.finance_payment_balances),0::bigint,'other identities cannot read receipts');
select * from finish();
rollback;

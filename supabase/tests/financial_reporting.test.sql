begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(5);
insert into auth.users(id,email) values ('70000000-0000-4000-8000-000000000010','report@example.test');
insert into public.profiles(id,display_name) values ('70000000-0000-4000-8000-000000000010','Reporting fixture');
insert into public.institutes(id,name) values ('70000000-0000-4000-8000-000000000001','Reporting fixture'),('70000000-0000-4000-8000-000000000002','Other institute');
insert into public.institute_members(institute_id,profile_id,role) values ('70000000-0000-4000-8000-000000000001','70000000-0000-4000-8000-000000000010','administrator');
insert into public.billing_policies(institute_id,effective_on,approved_at,approval_reference,cycle_mode,auto_apply_credit,allow_corrections)
 values('70000000-0000-4000-8000-000000000001','2026-01-01',now(),'FIXTURE','calendar',false,true);
select set_config('request.jwt.claims',jsonb_build_object('sub','70000000-0000-4000-8000-000000000010','aal','aal2',
'amr',jsonb_build_array(jsonb_build_object('method','totp','timestamp',extract(epoch from now())::bigint)))::text,true);
create temporary table report_fixture(k text primary key,id uuid);
grant select on report_fixture to authenticated;
do $$
declare t constant uuid:='70000000-0000-4000-8000-000000000001';
declare who constant uuid:='70000000-0000-4000-8000-000000000010';
declare day date:=(statement_timestamp() at time zone 'Asia/Kolkata')::date;
declare s uuid; b uuid; f uuid; e uuid; c uuid; bill uuid; term uuid;
begin
 b:=public.registry_command(t,'batch_create','{"name":"Fixture maths","subject":"Maths","grade":6,"start_on":"2026-01-01","monthly_paise":100000}');
 insert into report_fixture values('batch',b);
 select id into f from public.fee_plans where institute_id=t and batch_id=b;
 for i in 1..2 loop
  s:=public.registry_command(t,'student_create',jsonb_build_object('public_code','REPORT-'||i,'name','Fixture '||i,
   'father_name','Synthetic','birth_date','2014-01-01','school','Synthetic','grade',6,'whatsapp','+919000000000','admission_date','2026-01-01'));
  insert into report_fixture values('student'||i,s);
  if i=1 then
   e:=public.registry_command(t,'enrol',jsonb_build_object('student_id',s,'batch_id',b,'fee_plan_id',f,'start_on','2026-01-01'));
   select id into term from public.enrolment_terms where institute_id=t and enrolment_id=e;
   insert into public.billing_cycles(institute_id,enrolment_id,student_id,policy_id,service_days)
    select t,e,s,id,daterange(day-10,day) from public.billing_policies where institute_id=t returning id into c;
   insert into public.fee_invoices(institute_id,student_id,enrolment_id,cycle_id,invoice_number,currency,issue_on,due_on,amount_paise,payer_name,public_code)
    values(t,s,e,c,'FIXTURE-OPEN','INR',day-10,day-3,100000,'Fixture 1','REPORT-1') returning id into bill;
   insert into public.invoice_items(institute_id,invoice_id,enrolment_id,enrolment_term_id,service_from,service_through,
    rate_paise,billed_days,nominal_days,amount_paise) values(t,bill,e,term,day-10,day-1,100000,10,10,100000);
   perform finance_private.post(t,s,'invoice',bill,day-10,who,'AR','DEFERRED',100000);
   insert into report_fixture values('invoice',bill);
  end if;
 end loop;
end;
$$;
set local role authenticated;
select throws_ok($$insert into public.operating_expenses(id) values(gen_random_uuid())$$,'42501',null,'Direct expense writes denied');
select throws_ok($$select public.financial_report('70000000-0000-4000-8000-000000000002','cash',current_date-1,current_date)$$,
 '42501','Verified administrator required','Cross-tenant reports denied');
select throws_ok($$select public.operating_expense_command('70000000-0000-4000-8000-000000000002',gen_random_uuid(),'record','{}')$$,
 '42501','Verified administrator required','Cross-tenant expense writes denied');
select is((select count(*) from public.financial_report_movements where institute_id='70000000-0000-4000-8000-000000000002'),0::bigint,'Report view is tenant scoped');
do $$
declare t constant uuid:='70000000-0000-4000-8000-000000000001';
declare day date:=(statement_timestamp() at time zone 'Asia/Kolkata')::date;
declare s1 uuid:=(select id from report_fixture where k='student1');
declare s2 uuid:=(select id from report_fixture where k='student2');
declare b uuid:=(select id from report_fixture where k='batch');
declare bill uuid:=(select id from report_fixture where k='invoice');
declare receipt uuid; expense uuid; request jsonb; r jsonb; key uuid:=gen_random_uuid();
begin
 perform public.finance_command(t,gen_random_uuid(),'payment',jsonb_build_object('student_id',s1,'on_day',day-1,'method','cash','amount_paise',40000));
 perform public.finance_command(t,gen_random_uuid(),'payment',jsonb_build_object('student_id',s2,'on_day',day-1,'method','cash','amount_paise',20000));
 receipt:=(public.finance_command(t,gen_random_uuid(),'payment',jsonb_build_object('student_id',s1,'method','upi','external_ref','REPORT-TODAY','amount_paise',30000))->>'id')::uuid;
 perform public.finance_command(t,gen_random_uuid(),'refund',jsonb_build_object('student_id',s1,'target_id',receipt,'method','upi','external_ref','REPORT-REFUND',
  'kind','refund','amount_paise',10000,'ack_reopen',true,'reason','Synthetic refund'));
 perform public.finance_command(t,gen_random_uuid(),'adjust',jsonb_build_object('student_id',s1,'target_id',bill,'kind','discount','amount_paise',5000,'reason','Synthetic discount'));
 perform public.finance_command(t,gen_random_uuid(),'recognize',jsonb_build_object('student_id',s1,'target_id',bill,'through_on',day-1));
 r:=public.financial_report(t,'cash',day,day,s1,null,'upi',null,0,1,'day');
 assert (r->>'count')::int=2 and (r#>>'{summary,net}')::bigint=20000 and (r#>>'{summary,negative}')::bigint=10000
   and jsonb_array_length(r->'rows')=1 and r#>>'{summary,periods,0,label}'=day::text,'Cash, payment method and pagination';
 assert (public.financial_report(t,'allocations',day-1,day-1,s1,b,'cash')#>>'{summary,net}')::bigint=40000,'Batch allocations follow posting dates';
 assert (public.financial_report(t,'dues',day-1,day-1,s1,b)#>>'{summary,net}')::bigint=60000,'Later movements excluded from historical dues';
 assert (public.financial_report(t,'dues',day,day,s1,b)#>>'{summary,net}')::bigint=35000,'Current dues include refund and discount';
 assert (public.financial_report(t,'earned',day-1,day-1,s1,b)#>>'{summary,net}')::bigint=95000,'Earned tuition follows service cutoff';
 assert (public.financial_report(t,'advances',day,day,s2)#>>'{summary,net}')::bigint=20000,'Advance follows unapplied credit';
 request:=jsonb_build_object('category','Supplies','description','Synthetic stationery','amount_paise',5000,'incurred_on',day-1);
 expense:=public.operating_expense_command(t,key,'record',request);
 assert expense=public.operating_expense_command(t,key,'record',request),'Retry reuses the recorded expense';
 perform public.operating_expense_command(t,gen_random_uuid(),'pay',jsonb_build_object('id',expense,'paid_on',day,'method','bank'));
 assert (public.financial_report(t,'expenses',day-1,day-1,null,null,null,'supplies')#>>'{summary,net}')::bigint=5000,'Incurred expenses use incurred date and category';
 assert (public.financial_report(t,'expense_cash',day,day,null,null,'bank')#>>'{summary,net}')::bigint=5000,'Cash expenses use payment date';
 r:=public.financial_report(t,'reconciliation',day,day);
 assert (r#>>'{rows,8,amount_paise}')::bigint=60000 and (r#>>'{rows,14,amount_paise}')::bigint=20000,'Opening receivables and advances';
 assert not exists(select from jsonb_array_elements(r->'rows') x where x->>'label' like '%difference' and (x->>'amount_paise')::bigint<>0),
  'Cash, tuition, receivables and advances reconcile';
 perform public.operating_expense_command(t,gen_random_uuid(),'reverse',jsonb_build_object('id',expense,'reason','Synthetic full correction','confirmed',true));
 assert (public.financial_report(t,'expenses',day-1,day-1)#>>'{summary,net}')::bigint=5000,'Earlier expense survives reversal';
 assert (public.financial_report(t,'expense_cash',day,day)#>>'{summary,net}')::bigint=0,'Paid reversal offsets cash movement';
end;
$$;
select pass('financial reporting and expense lifecycle');
select * from finish();
rollback;

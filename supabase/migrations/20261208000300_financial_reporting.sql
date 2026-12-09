begin;
create schema reports_private;
revoke all on schema reports_private from public,anon,authenticated;
grant usage on schema reports_private to authenticated;
create table public.operating_expenses (
 id uuid primary key default gen_random_uuid(),
 institute_id uuid not null references public.institutes(id),
 actor_id uuid not null references public.profiles(id),
 category text not null check(length(btrim(category)) between 1 and 80),
 description text not null check(length(btrim(description)) between 1 and 180),
 evidence_ref text check(length(evidence_ref)<=180),
 amount_paise bigint not null check(amount_paise between 1 and 100000000),
 incurred_on date not null,
 paid_on date,
 method text check(method in ('cash','upi','bank')),
 reversed_on date,
 reason text check(length(btrim(reason)) between 1 and 500),
 check ((paid_on is null and method is null) or (paid_on is not null and method is not null and paid_on>=incurred_on)),
 check ((reversed_on is null and reason is null) or (reversed_on is not null and reversed_on>=coalesce(paid_on,incurred_on) and reason is not null))
);
create index report_expenses_date on public.operating_expenses(institute_id,incurred_on desc,id);
create index report_expenses_payment_date on public.operating_expenses(institute_id,paid_on) where paid_on is not null;
create index report_payments_cash_date on public.payments(institute_id,cash_on,method);
create index report_refunds_cash_date on public.refunds(institute_id,cash_on,method);
create index report_journal_effective_date on public.journal_entries(institute_id,effective_on,kind,source_id);
create index report_invoice_dates on public.fee_invoices(institute_id,issue_on,due_on);
create index report_adjustments_effective on public.fee_adjustments(institute_id,invoice_id,effective_on);

alter table public.operating_expenses enable row level security;
revoke all on public.operating_expenses from public,anon,authenticated;
grant select on public.operating_expenses to authenticated;
create policy report_expenses_admin on public.operating_expenses for select to authenticated using (
 (select auth.jwt()->>'aal')='aal2' and institute_id in (select institute_id from public.institute_members
 where profile_id=(select auth.uid()) and status='active' and role='administrator')
);

create table reports_private.expense_requests (
 institute_id uuid not null references public.institutes(id),
 actor_id uuid not null references public.profiles(id),
 request_key uuid not null,
 operation text not null,
 payload jsonb not null,
 expense_id uuid not null references public.operating_expenses(id),
 primary key(institute_id,actor_id,request_key)
);
revoke all on reports_private.expense_requests from public,anon,authenticated;
create function reports_private.expense_command(p_tenant uuid,p_key uuid,p_op text,p jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 who uuid:=auth.uid();
 today date;
 locked date;
 occurred date;
 paid date:=(p->>'paid_on')::date;
 tender text:=p->>'method';
 entry public.operating_expenses;
 prior reports_private.expense_requests;
begin
 if who is null or (auth.jwt()->>'aal') is distinct from 'aal2' then raise exception 'Verified administrator required' using errcode='42501'; end if;
 perform 1 from public.institute_members where institute_id=p_tenant and profile_id=who and status='active' and role='administrator' for share;
 if not found then raise exception 'Verified administrator required' using errcode='42501'; end if;
 if p_key is null or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>4000 then raise exception 'Invalid expense request'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_tenant::text,7431));
 select * into prior from reports_private.expense_requests where institute_id=p_tenant and actor_id=who and request_key=p_key;
 if found then
   if prior.operation is distinct from p_op or prior.payload is distinct from p then raise exception 'Reload before changing a previously submitted request'; end if;
   return prior.expense_id;
 end if;
 select (statement_timestamp() at time zone timezone)::date into strict today from public.institutes where id=p_tenant;
 select bp.locked_through into locked from public.billing_policies bp where bp.institute_id=p_tenant
   and bp.approved_at<=statement_timestamp() and bp.effective_on<=today order by bp.effective_on desc limit 1;
 if p_op='record' then
   occurred:=(p->>'incurred_on')::date;
   if occurred is null or occurred not between '1900-01-01' and today or
       (paid is null and tender is not null) or (paid is not null and (paid not between occurred and today or coalesce(tender,'') not in ('cash','upi','bank'))) then
     raise exception 'Choose valid incurred and payment dates and a matching tender';
   end if;
   if occurred<=locked or paid<=locked then raise exception 'That financial period is locked'; end if;
   insert into public.operating_expenses(institute_id,actor_id,category,description,evidence_ref,amount_paise,incurred_on,paid_on,method)
   values(p_tenant,who,btrim(p->>'category'),btrim(p->>'description'),nullif(btrim(p->>'evidence_ref'),''),(p->>'amount_paise')::bigint,occurred,paid,tender)
   returning * into entry;
 elsif p_op in ('pay','reverse') then
   select * into entry from public.operating_expenses where institute_id=p_tenant and id=(p->>'id')::uuid for update;
   if not found or entry.reversed_on is not null then raise exception 'Expense unavailable or already reversed'; end if;
   if p_op='pay' then
     if entry.paid_on is not null then raise exception 'This expense already has a payment'; end if;
     if paid is null or paid not between entry.incurred_on and today or coalesce(tender,'') not in ('cash','upi','bank') then
       raise exception 'Choose valid incurred and payment dates and a matching tender';
     end if;
     if paid<=locked then raise exception 'That financial period is locked'; end if;
     update public.operating_expenses set paid_on=paid,method=tender where institute_id=p_tenant and id=entry.id;
   else
     if p->'confirmed' is distinct from 'true'::jsonb or coalesce(length(btrim(p->>'reason')),0) not between 1 and 500 then
       raise exception 'Confirm the reversal and provide a reason';
     end if;
     if today<=locked then raise exception 'That financial period is locked'; end if;
     if not finance_private.recent_mfa() then raise exception 'Expense reversal requires recent authenticator verification' using errcode='42501'; end if;
     update public.operating_expenses set reversed_on=today,reason=btrim(p->>'reason') where institute_id=p_tenant and id=entry.id;
   end if;
 else raise exception 'Unknown expense action';
 end if;
 insert into reports_private.expense_requests values(p_tenant,who,p_key,p_op,p,entry.id);
 insert into public.audit_logs(institute_id,actor_id,action,entity_id,reason) values(p_tenant,who,'expenses.'||p_op,entry.id,
   case when p_op='reverse' then btrim(p->>'reason') end);
 return entry.id;
end;
$$;
create function public.operating_expense_command(p_tenant uuid,p_key uuid,p_op text,p jsonb)
returns uuid language sql security invoker set search_path='' as $$
 select reports_private.expense_command(p_tenant,p_key,p_op,p)
$$;

create view public.financial_report_movements with (security_invoker=true) as
 select p.institute_id,'cash'::text as basis,p.id::text as id,p.cash_on as day,p.cash_on as posted_on,
 p.student_id,null::uuid as batch_id,p.method,p.receipt_number as reference,'Receipt'::text as label,p.amount_paise
 from public.payments p
 union all
 select r.institute_id,'cash',r.id::text,r.cash_on,r.cash_on,r.student_id,null,r.method,r.correction_number,
 case when r.kind='refund' then 'Refund' else 'Receipt reversal' end,-r.amount_paise from public.refunds r
 union all
 select a.institute_id,'allocations',a.id::text,j.effective_on,j.effective_on,a.student_id,e.batch_id,p.method,
 p.receipt_number||' / '||i.invoice_number,case when a.reverses_id is null then 'Allocation' else 'Allocation reversal' end,a.amount_paise
 from public.payment_allocations a
 join public.payments p on p.institute_id=a.institute_id and p.id=a.payment_id
 join public.fee_invoices i on i.institute_id=a.institute_id and i.id=a.invoice_id
 join public.enrolments e on e.institute_id=i.institute_id and e.id=i.enrolment_id
 join public.journal_entries j on j.institute_id=a.institute_id and j.source_id=a.id and j.kind in ('allocation','allocation_undo')
 union all
 select i.institute_id,'billing',i.id::text,i.issue_on,i.issue_on,i.student_id,e.batch_id,null,i.invoice_number,'Invoice',i.amount_paise
 from public.fee_invoices i join public.enrolments e on e.institute_id=i.institute_id and e.id=i.enrolment_id
 union all
 select a.institute_id,'billing',a.id::text,a.effective_on,a.effective_on,a.student_id,e.batch_id,null,a.adjustment_number,initcap(a.kind),a.amount_paise
 from public.fee_adjustments a join public.fee_invoices i on i.institute_id=a.institute_id and i.id=a.invoice_id
 join public.enrolments e on e.institute_id=i.institute_id and e.id=i.enrolment_id
 union all
 select r.institute_id,'earned',r.id::text,r.through_on,j.effective_on,r.student_id,e.batch_id,null,i.invoice_number,'Recognized through service date',r.amount_paise
 from public.tuition_recognitions r join public.fee_invoices i on i.institute_id=r.institute_id and i.id=r.invoice_id
 join public.enrolments e on e.institute_id=i.institute_id and e.id=i.enrolment_id
 join public.journal_entries j on j.institute_id=r.institute_id and j.source_id=r.id and j.kind='recognition'
 union all
 select a.institute_id,'earned',j.id::text,j.effective_on,j.effective_on,a.student_id,e.batch_id,null,a.adjustment_number,'Earned tuition correction',l.credit_paise-l.debit_paise
 from public.fee_adjustments a join public.fee_invoices i on i.institute_id=a.institute_id and i.id=a.invoice_id
 join public.enrolments e on e.institute_id=i.institute_id and e.id=i.enrolment_id
 join public.journal_entries j on j.institute_id=a.institute_id and j.source_id=a.id and j.kind='credit_earned'
 join public.journal_lines l on l.institute_id=j.institute_id and l.journal_id=j.id and l.account='CONTRA'
 union all
 select x.institute_id,v.basis,x.id::text||v.suffix,v.day,v.day,null,null,v.method,x.description,x.category,v.amount
 from public.operating_expenses x cross join lateral (values
  ('expenses','-record',x.incurred_on,null::text,x.amount_paise),
  ('expense_cash','-paid',x.paid_on,x.method,x.amount_paise),
  ('expenses','-reverse',x.reversed_on,null,-x.amount_paise),
  ('expense_cash','-paid-reverse',case when x.paid_on is not null then x.reversed_on end,x.method,-x.amount_paise)
 ) v(basis,suffix,day,method,amount) where v.day is not null;
revoke all on public.financial_report_movements from public,anon,authenticated;
grant select on public.financial_report_movements to authenticated;

create function reports_private.invoice_balances(p_tenant uuid,p_to date,p_student uuid,p_batch uuid)
returns table(id uuid,student_id uuid,batch_id uuid,issue_on date,due_on date,reference text,amount_paise bigint)
language sql stable security invoker set search_path='' as $$
 select i.id,i.student_id,e.batch_id,i.issue_on,i.due_on,i.invoice_number,
 i.amount_paise+coalesce((select sum(a.amount_paise) from public.fee_adjustments a
 where a.institute_id=i.institute_id and a.invoice_id=i.id and a.effective_on<=p_to),0)::bigint
 -coalesce((select sum(a.amount_paise) from public.payment_allocations a
 join public.journal_entries j on j.institute_id=a.institute_id and j.source_id=a.id and j.kind in ('allocation','allocation_undo') and j.effective_on<=p_to
 where a.institute_id=i.institute_id and a.invoice_id=i.id),0)::bigint
 from public.fee_invoices i join public.enrolments e on e.institute_id=i.institute_id and e.id=i.enrolment_id
 where i.institute_id=p_tenant and i.issue_on<=p_to and (p_student is null or i.student_id=p_student) and (p_batch is null or e.batch_id=p_batch)
$$;

create function public.financial_report(p_tenant uuid,p_basis text,p_from date,p_to date,p_student uuid default null,
 p_batch uuid default null,p_method text default null,p_category text default null,p_offset integer default 0,p_limit integer default 50,p_grain text default 'month')
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
 today date; zone text; output jsonb;
begin
 if (auth.jwt()->>'aal') is distinct from 'aal2' or not exists(select 1 from public.institute_members m where m.institute_id=p_tenant
   and m.profile_id=(select auth.uid()) and m.status='active' and m.role='administrator') then
   raise exception 'Verified administrator required' using errcode='42501';
 end if;
 select timezone,(statement_timestamp() at time zone timezone)::date into strict zone,today from public.institutes where id=p_tenant;
 if p_basis is null or p_basis not in ('cash','allocations','billing','earned','dues','advances','expenses','expense_cash','reconciliation')
 or p_from is null or p_to is null or p_from>p_to or p_from<'1900-01-01' or p_to>today
 or p_offset is null or p_offset not between 0 and 10000000 or p_limit is null or p_limit not between 1 and 5000
 or coalesce(p_grain,'') not in ('day','month','year')
 or (p_method is not null and (p_method not in ('cash','upi','bank') or p_basis not in ('cash','allocations','expense_cash')))
 or (p_student is not null and p_basis in ('expenses','expense_cash','reconciliation'))
 or (p_batch is not null and p_basis not in ('allocations','billing','earned','dues'))
 or (p_category is not null and (length(p_category)>80 or p_basis not in ('expenses','expense_cash'))) then
   raise exception 'Choose a valid date or reporting filter' using errcode='22023';
 end if;
 if p_basis='reconciliation' then
  with controls as (
   select coalesce(sum(l.debit_paise-l.credit_paise) filter(where l.account in ('CASH','UPI','BANK') and j.effective_on>=p_from),0)::bigint tender,
   coalesce(sum(l.credit_paise-l.debit_paise) filter(where l.account in ('TUITION','CONTRA') and j.effective_on>=p_from),0)::bigint tuition,
   coalesce(sum(l.debit_paise-l.credit_paise) filter(where l.account='AR' and j.effective_on<p_from),0)::bigint open_ar,
   coalesce(sum(l.debit_paise-l.credit_paise) filter(where l.account='AR'),0)::bigint close_ar,
   coalesce(sum(l.credit_paise-l.debit_paise) filter(where l.account='CREDIT' and j.effective_on<p_from),0)::bigint open_credit,
   coalesce(sum(l.credit_paise-l.debit_paise) filter(where l.account='CREDIT'),0)::bigint close_credit
   from public.journal_entries j join public.journal_lines l on l.institute_id=j.institute_id and l.journal_id=j.id
   where j.institute_id=p_tenant and j.effective_on<=p_to
  ), movement as (
   select
   coalesce(sum(v.amount_paise) filter(where basis='cash' and day>=p_from),0)::bigint net_cash,
   coalesce(sum(v.amount_paise) filter(where basis='allocations' and day>=p_from),0)::bigint allocated,
   coalesce(sum(v.amount_paise) filter(where basis='billing' and day>=p_from),0)::bigint billed,
   coalesce(sum(v.amount_paise) filter(where basis='earned' and day between p_from and p_to),0)::bigint earned,
   coalesce(sum(v.amount_paise) filter(where basis='earned' and posted_on between p_from and p_to),0)::bigint earned_posted,
   coalesce(sum(v.amount_paise) filter(where basis='expenses' and day>=p_from),0)::bigint incurred,
   coalesce(sum(v.amount_paise) filter(where basis='expense_cash' and day>=p_from),0)::bigint paid
   from public.financial_report_movements v where v.institute_id=p_tenant and (v.posted_on<=p_to or v.basis='earned')
  ), lines as (
   select ord::text as id,p_to as day,p_to as posted_on,'' as student,'' as batch,'' as method,reference,label,amount_paise,ord
   from controls cross join movement cross join lateral (values
    (1,'Cash','Net fee cash',net_cash),(2,'Cash','Cash expense movement',paid),(3,'Cash','Net cash operating movement',net_cash-paid),
    (4,'Cash','Cash to tender journal difference',net_cash-tender),(5,'Accrual','Earned tuition by service date',earned),
    (6,'Accrual','Incurred expense movement',incurred),(7,'Accrual','Accrual operating result',earned-incurred),
    (8,'Accrual','Posted earned to journal difference',earned_posted-tuition),
    (9,'Receivables','Opening receivables',open_ar),(10,'Receivables','Net billed movement',billed),
    (11,'Receivables','Net allocations',allocated),(12,'Receivables','Closing receivables',close_ar),
    (13,'Receivables','Receivables roll-forward difference',open_ar+billed-allocated-close_ar),
    (14,'Receivables','Invoice subledger difference',(select coalesce(sum(d.amount_paise),0)::bigint from reports_private.invoice_balances(p_tenant,p_to,null,null) d)-close_ar),
    (15,'Advances','Opening unapplied credit',open_credit),(16,'Advances','Closing unapplied credit',close_credit),
    (17,'Advances','Advance roll-forward difference',open_credit+net_cash-allocated-close_credit)
   ) l(ord,reference,label,amount_paise)
  )
  select jsonb_build_object('rows',jsonb_agg(to_jsonb(r)-'ord' order by r.ord),'count',count(*),
   'summary',null,'timezone',zone,'generated_at',statement_timestamp()) into output from lines r;
  return output;
 end if;
 with facts as materialized (
   select v.id,v.day,v.posted_on,v.student_id,v.batch_id,v.method,v.reference,v.label,v.amount_paise
   from public.financial_report_movements v where v.institute_id=p_tenant and v.basis=p_basis and v.day between p_from and p_to
   and (p_student is null or v.student_id=p_student) and (p_batch is null or v.batch_id=p_batch)
   and (p_method is null or v.method=p_method) and (p_category is null or lower(v.label)=lower(p_category))
   union all
   select d.id::text,d.due_on,d.issue_on,d.student_id,d.batch_id,null,d.reference,
   case when d.due_on>=p_to then 'Current' when p_to-d.due_on<=30 then '1–30 days' when p_to-d.due_on<=60 then '31–60 days'
   when p_to-d.due_on<=90 then '61–90 days' else '91+ days' end,d.amount_paise
   from reports_private.invoice_balances(p_tenant,p_to,p_student,p_batch) d where p_basis='dues' and d.amount_paise>0
   union all
   select v.student_id::text,p_to,p_to,v.student_id,null,null,'Unapplied credit','Advance',
   sum(case v.basis when 'cash' then v.amount_paise else -v.amount_paise end)::bigint
   from public.financial_report_movements v where p_basis='advances' and v.institute_id=p_tenant and v.basis in ('cash','allocations')
   and v.day<=p_to and (p_student is null or v.student_id=p_student)
   group by v.student_id having sum(case v.basis when 'cash' then v.amount_paise else -v.amount_paise end)>0
 ), totals as (
   select count(*) cnt,coalesce(sum(amount_paise),0)::bigint net,
   coalesce(sum(amount_paise) filter(where amount_paise>0),0)::bigint positive,
   coalesce(-sum(amount_paise) filter(where amount_paise<0),0)::bigint negative from facts
 ), groups as (
   select case when p_basis='cash' then method else label end label,sum(amount_paise)::bigint amount_paise from facts group by 1
 ), periods as (
   select to_char(day,case p_grain when 'day' then 'YYYY-MM-DD' when 'year' then 'YYYY' else 'YYYY-MM' end) label,
   sum(amount_paise)::bigint amount_paise from facts where p_basis='cash' group by 1
 ), details as (
   select f.id,f.day,f.posted_on,coalesce(s.name,'') student,coalesce(b.name,'') batch,coalesce(f.method,'') method,
   f.reference,f.label,f.amount_paise
   from (select * from facts order by day desc,id offset p_offset limit p_limit) f
   left join public.students s on s.institute_id=p_tenant and s.id=f.student_id
   left join public.batches b on b.institute_id=p_tenant and b.id=f.batch_id
 )
 select jsonb_build_object('count',t.cnt,'timezone',zone,'generated_at',statement_timestamp(),
 'rows',coalesce((select jsonb_agg(to_jsonb(d) order by d.day desc,d.id) from details d),'[]'::jsonb),
 'summary',jsonb_build_object('net',t.net,'positive',t.positive,'negative',t.negative,
 'groups',coalesce((select jsonb_agg(to_jsonb(g) order by g.label) from groups g),'[]'::jsonb),
 'periods',coalesce((select jsonb_agg(to_jsonb(p) order by p.label desc) from periods p),'[]'::jsonb)))
 into output from totals t;
 return output;
end;
$$;

revoke all on all functions in schema reports_private from public,anon,authenticated;
revoke all on function public.operating_expense_command(uuid,uuid,text,jsonb),
 public.financial_report(uuid,text,date,date,uuid,uuid,text,text,integer,integer,text) from public,anon,authenticated;
grant execute on function reports_private.expense_command(uuid,uuid,text,jsonb),reports_private.invoice_balances(uuid,date,uuid,uuid),
 public.operating_expense_command(uuid,uuid,text,jsonb),public.financial_report(uuid,text,date,date,uuid,uuid,text,text,integer,integer,text) to authenticated;
notify pgrst, 'reload schema';
commit;

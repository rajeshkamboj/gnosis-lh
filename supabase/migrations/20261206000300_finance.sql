begin;

set local search_path = public, extensions;
create schema finance_private;
revoke all on schema finance_private from public, anon, authenticated;
grant usage on schema finance_private to authenticated;

-- A controlled release migration inserts an owner-approved policy version. No policy is seeded.
create table public.billing_policies (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes(id),
  effective_on date not null,
  approved_at timestamptz not null,
  approval_reference text not null check (length(btrim(approval_reference)) between 1 and 300),
  locked_through date,
  cycle_mode text not null check (cycle_mode in ('calendar','anniversary','custom')),
  custom_cycles jsonb not null default '[]',
  include_join boolean not null default true,
  include_close boolean not null default true,
  rounding text not null default 'half_up' check (rounding in ('half_up','half_even')),
  due_days smallint not null default 7 check (due_days between 0 and 365),
  auto_apply_credit boolean not null default false,
  allow_allocation_override boolean not null default false,
  allow_corrections boolean not null default false,
  allow_alternate_refund_tender boolean not null default false,
  unique(institute_id,id),
  unique(institute_id,effective_on),
  check (jsonb_typeof(custom_cycles)='array'),
  check ((cycle_mode='custom')=(jsonb_array_length(custom_cycles)>0))
);

alter table public.enrolments add unique(institute_id,id,student_id);
alter table public.enrolment_terms add unique(institute_id,enrolment_id,id);

create table public.billing_cycles (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  enrolment_id uuid not null,
  student_id uuid not null,
  policy_id uuid not null,
  service_days daterange not null,
  unique(institute_id,id,student_id,enrolment_id),
  unique(institute_id,id),
  foreign key(institute_id,enrolment_id,student_id) references public.enrolments(institute_id,id,student_id),
  foreign key(institute_id,policy_id) references public.billing_policies(institute_id,id),
  check (not isempty(service_days) and not lower_inf(service_days) and not upper_inf(service_days)),
  exclude using gist(institute_id with =,enrolment_id with =,service_days with &&)
);

create table public.finance_number_sequences (
  institute_id uuid not null references public.institutes(id),
  series text not null,
  value bigint not null check(value>0),
  primary key(institute_id,series)
);

create table public.fee_invoices (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  student_id uuid not null,
  enrolment_id uuid not null,
  cycle_id uuid not null,
  invoice_number text not null,
  currency text not null check(currency='INR'),
  issue_on date not null,
  due_on date not null check(due_on>=issue_on),
  amount_paise bigint not null check(amount_paise between 1 and 100000000),
  payer_name text not null,
  public_code text not null,
  created_at timestamptz not null default now(),
  foreign key(institute_id,cycle_id,student_id,enrolment_id)
    references public.billing_cycles(institute_id,id,student_id,enrolment_id),
  unique(institute_id,id,student_id),
  unique(institute_id,id,enrolment_id),
  unique(institute_id,cycle_id),
  unique(institute_id,invoice_number)
);

create table public.invoice_items (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  invoice_id uuid not null,
  enrolment_id uuid not null,
  enrolment_term_id uuid not null,
  service_from date not null,
  service_through date not null check(service_through>=service_from),
  rate_paise integer not null check(rate_paise>=0),
  billed_days integer not null check(billed_days>0 and billed_days=service_through-service_from+1),
  nominal_days integer not null check(nominal_days>=billed_days),
  amount_paise bigint not null check(amount_paise>=0),
  foreign key(institute_id,invoice_id,enrolment_id) references public.fee_invoices(institute_id,id,enrolment_id),
  foreign key(institute_id,enrolment_id,enrolment_term_id) references public.enrolment_terms(institute_id,enrolment_id,id)
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  student_id uuid not null,
  receipt_number text not null,
  currency text not null check(currency='INR'),
  cash_on date not null,
  amount_paise bigint not null check(amount_paise between 1 and 100000000),
  method text not null check(method in ('cash','upi','bank')),
  external_ref text,
  payer_name text not null,
  public_code text not null,
  created_at timestamptz not null default now(),
  foreign key(institute_id,student_id) references public.students(institute_id,id),
  unique(institute_id,id,student_id),
  unique(institute_id,receipt_number),
  check ((method='cash' and external_ref is null) or
    (method<>'cash' and external_ref ~ '^[A-Z0-9][A-Z0-9._/-]{2,79}$' and external_ref is not null))
);
create unique index payments_tender_refs on public.payments(institute_id,method,external_ref) where external_ref is not null;

create table public.payment_allocations (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  student_id uuid not null,
  payment_id uuid not null,
  invoice_id uuid not null,
  amount_paise bigint not null check(amount_paise<>0),
  reverses_id uuid,
  created_at timestamptz not null default now(),
  foreign key(institute_id,payment_id,student_id) references public.payments(institute_id,id,student_id),
  foreign key(institute_id,invoice_id,student_id) references public.fee_invoices(institute_id,id,student_id),
  unique(institute_id,id,payment_id,invoice_id),
  foreign key(institute_id,reverses_id,payment_id,invoice_id)
    references public.payment_allocations(institute_id,id,payment_id,invoice_id),
  check ((amount_paise<0)=(reverses_id is not null))
);

create table public.refunds (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  student_id uuid not null,
  payment_id uuid not null,
  kind text not null check(kind in ('refund','reversal')),
  correction_number text not null,
  cash_on date not null,
  amount_paise bigint not null check(amount_paise between 1 and 100000000),
  method text not null check(method in ('cash','upi','bank')),
  external_ref text,
  reason text not null check(length(btrim(reason)) between 1 and 500),
  actor_id uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  foreign key(institute_id,payment_id,student_id) references public.payments(institute_id,id,student_id),
  unique(institute_id,correction_number),
  check ((method='cash' and external_ref is null) or
    (method<>'cash' and external_ref ~ '^[A-Z0-9][A-Z0-9._/-]{2,79}$' and external_ref is not null))
);
create unique index refunds_tender_refs on public.refunds(institute_id,method,external_ref) where external_ref is not null;
create unique index receipt_one_reversal on public.refunds(institute_id,payment_id) where kind='reversal';

create table public.fee_adjustments (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  student_id uuid not null,
  invoice_id uuid not null,
  adjustment_number text not null,
  kind text not null check(kind in ('discount','credit','debit','closure')),
  discount_basis_points smallint check(discount_basis_points between 1 and 10000),
  amount_paise bigint not null check(amount_paise between -100000000 and 100000000 and amount_paise<>0),
  effective_on date not null,
  reason text not null check(length(btrim(reason)) between 1 and 500),
  actor_id uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  foreign key(institute_id,invoice_id,student_id) references public.fee_invoices(institute_id,id,student_id),
  unique(institute_id,adjustment_number),
  check ((kind='debit')=(amount_paise>0)),
  check (discount_basis_points is null or kind='discount')
);

create table public.ledger_accounts (
  institute_id uuid not null references public.institutes(id),
  code text not null check(code in ('AR','DEFERRED','CREDIT','CASH','UPI','BANK','TUITION','CONTRA')),
  currency text not null check(currency='INR'),
  primary key(institute_id,currency,code)
);

create table public.journal_entries (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  student_id uuid not null,
  currency text not null check(currency='INR'),
  kind text not null,
  source_id uuid not null,
  effective_on date not null,
  actor_id uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  foreign key(institute_id,student_id) references public.students(institute_id,id),
  unique(institute_id,id,currency),
  unique(institute_id,kind,source_id)
);

create table public.journal_lines (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  journal_id uuid not null,
  currency text not null,
  account text not null,
  debit_paise bigint not null default 0,
  credit_paise bigint not null default 0,
  foreign key(institute_id,journal_id,currency) references public.journal_entries(institute_id,id,currency),
  foreign key(institute_id,currency,account) references public.ledger_accounts(institute_id,currency,code),
  check ((debit_paise>0 and credit_paise=0) or (credit_paise>0 and debit_paise=0))
);

create table public.tuition_recognitions (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  student_id uuid not null,
  invoice_id uuid not null,
  through_on date not null,
  amount_paise bigint not null check(amount_paise>0),
  foreign key(institute_id,invoice_id,student_id) references public.fee_invoices(institute_id,id,student_id),
  unique(institute_id,invoice_id,through_on)
);

create table finance_private.command_requests (
  institute_id uuid not null references public.institutes(id),
  request_key uuid not null,
  operation text not null,
  payload jsonb not null,
  result jsonb not null,
  actor_id uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  primary key(institute_id,request_key)
);

create index invoices_by_student on public.fee_invoices(institute_id,student_id,issue_on,invoice_number);
create index invoice_items_by_invoice on public.invoice_items(institute_id,invoice_id);
create index payments_by_student on public.payments(institute_id,student_id,cash_on desc);
create index allocations_by_invoice on public.payment_allocations(institute_id,invoice_id);
create index allocations_by_payment on public.payment_allocations(institute_id,payment_id);
create index allocation_reversals on public.payment_allocations(institute_id,reverses_id);
create index refunds_by_payment on public.refunds(institute_id,payment_id);
create index adjustments_by_invoice on public.fee_adjustments(institute_id,invoice_id);
create index journal_by_student on public.journal_entries(institute_id,student_id,effective_on);
create index journal_lines_by_entry on public.journal_lines(institute_id,journal_id);

do $$
declare tbl text;
begin
  foreach tbl in array array['billing_policies','billing_cycles','finance_number_sequences','fee_invoices','invoice_items','payments',
    'payment_allocations','refunds','fee_adjustments','ledger_accounts','journal_entries','journal_lines','tuition_recognitions'] loop
    execute format('alter table public.%I enable row level security',tbl);
    execute format('revoke all on public.%I from public,anon,authenticated',tbl);
    if tbl<>'finance_number_sequences' then
      execute format('grant select on public.%I to authenticated',tbl);
      execute format('create policy finance_tenant_read on public.%I for select to authenticated using (
        (select auth.jwt()->>''aal'')=''aal2'' and institute_id in (
          select institute_id from public.institute_members where profile_id=(select auth.uid())
            and status=''active'' and role=''administrator''))',tbl);
    end if;
  end loop;
end;
$$;

create function finance_private.member(p_tenant uuid)
returns uuid language plpgsql security invoker set search_path='' as $$
declare who uuid := auth.uid();
begin
  if who is null or (auth.jwt()->>'aal') is distinct from 'aal2' then
    raise exception 'Verified administrator required' using errcode='42501';
  end if;
  perform 1 from public.institute_members where institute_id=p_tenant and profile_id=who
    and status='active' and role='administrator' for share;
  if not found then raise exception 'Verified administrator required' using errcode='42501'; end if;
  return who;
end;
$$;

create function finance_private.number(p_tenant uuid,p_series text)
returns text language plpgsql set search_path='' as $$
declare n bigint;
begin
  insert into public.finance_number_sequences(institute_id,series,value)
    values(p_tenant,p_series,1) on conflict(institute_id,series)
    do update set value=finance_number_sequences.value+1 returning value into n;
  return p_series||'-'||lpad(n::text,greatest(9,length(n::text)),'0');
end;
$$;

-- A deferred constraint sees all lines even when the entry and its lines are separate inserts.
create function finance_private.check_journal()
returns trigger language plpgsql set search_path='' as $$
begin
  if not exists (select 1 from public.journal_lines l where l.institute_id=new.institute_id and l.journal_id=new.id
    group by l.journal_id having count(*)>=2 and sum(l.debit_paise)=sum(l.credit_paise)) then
    raise exception 'Journal entry is unbalanced' using errcode='23514';
  end if;
  return null;
end;
$$;

create constraint trigger finance_balanced_journal after insert on public.journal_entries
  deferrable initially deferred for each row execute function finance_private.check_journal();

create function finance_private.post(p_tenant uuid,p_student uuid,p_kind text,p_source uuid,p_when date,
  p_actor uuid,p_debit text,p_credit text,p_amount bigint)
returns void language plpgsql set search_path='' as $$
begin
  insert into public.ledger_accounts(institute_id,currency,code)
    select p_tenant,'INR',code from unnest(array[p_debit,p_credit]) code on conflict do nothing;
  with entry as (
    insert into public.journal_entries(institute_id,student_id,currency,kind,source_id,effective_on,actor_id)
      values(p_tenant,p_student,'INR',p_kind,p_source,p_when,p_actor) returning id
  )
  insert into public.journal_lines(institute_id,journal_id,currency,account,debit_paise,credit_paise)
    select p_tenant,entry.id,'INR',line.account,line.dr,line.cr
    from entry cross join (values (p_debit,p_amount,0),(p_credit,0,p_amount)) line(account,dr,cr);
end;
$$;

create function finance_private.invoice_due(p_tenant uuid,p_invoice uuid)
returns bigint language sql stable set search_path='' as $$
  select i.amount_paise + coalesce((select sum(a.amount_paise) from public.fee_adjustments a
    where a.institute_id=p_tenant and a.invoice_id=p_invoice),0)
    - coalesce((select sum(a.amount_paise) from public.payment_allocations a
    where a.institute_id=p_tenant and a.invoice_id=p_invoice),0)
    from public.fee_invoices i where i.institute_id=p_tenant and i.id=p_invoice;
$$;

create function finance_private.payment_credit(p_tenant uuid,p_payment uuid)
returns bigint language sql stable set search_path='' as $$
  select p.amount_paise - coalesce((select sum(a.amount_paise) from public.payment_allocations a
    where a.institute_id=p_tenant and a.payment_id=p_payment),0)
    - coalesce((select sum(r.amount_paise) from public.refunds r
    where r.institute_id=p_tenant and r.payment_id=p_payment),0)
    from public.payments p where p.institute_id=p_tenant and p.id=p_payment;
$$;

create function finance_private.round_amount(n bigint,d bigint,p_round text)
returns bigint language sql immutable strict set search_path='' as $$
  select n/d + case when mod(n,d)*2>d or
    (mod(n,d)*2=d and (p_round='half_up' or mod(n/d,2)=1)) then 1 else 0 end;
$$;

create function finance_private.quote(p_tenant uuid,p_enrolment uuid,p_day date)
returns jsonb language plpgsql stable set search_path='' as $$
declare
  e public.enrolments;
  policy public.billing_policies;
  cycle_from date;
  cycle_to date;
  from_day date;
  to_day date;
  n integer;
  divisor integer;
  chosen jsonb;
  previous_end date;
  custom_rate integer;
  part jsonb;
  lines jsonb;
  total bigint;
begin
  select * into strict e from public.enrolments where institute_id=p_tenant and id=p_enrolment;
  if p_day is null or p_day not between date '1900-01-01' and date '2200-12-31' then
    raise exception 'Choose a valid billing date';
  end if;
  if e.cancelled or p_day<e.joined_on and date_trunc('month',p_day) < date_trunc('month',e.joined_on) then
    return jsonb_build_object('amount_paise',0,'items','[]'::jsonb,'enrolment_id',e.id);
  end if;
  select * into policy from public.billing_policies where institute_id=p_tenant and effective_on<=p_day
    and approved_at<=statement_timestamp() order by effective_on desc limit 1;
  if policy.id is null then
    policy.cycle_mode := 'calendar'; policy.include_join := true; policy.include_close := true;
    policy.rounding := 'half_up'; policy.due_days := 7;
  end if;
  if policy.cycle_mode='anniversary' then
    n := (extract(year from p_day)::int-extract(year from e.joined_on)::int)*12
      + extract(month from p_day)::int-extract(month from e.joined_on)::int;
    if n<0 or p_day<e.joined_on then
      return jsonb_build_object('amount_paise',0,'items','[]'::jsonb,'enrolment_id',e.id);
    end if;
    if (e.joined_on+make_interval(months=>n))::date>p_day then n:=n-1; end if;
    cycle_from := (e.joined_on+make_interval(months=>n))::date;
    cycle_to := (e.joined_on+make_interval(months=>n+1))::date;
  elsif policy.cycle_mode='custom' then
    for part in select value from jsonb_array_elements(policy.custom_cycles) order by value->>'from' loop
      from_day := (part->>'from')::date; to_day := (part->>'until')::date;
      custom_rate := (part->>'rate_paise')::int;
      if from_day is null or to_day is null or to_day<=from_day or to_day-from_day>366
        or (previous_end is not null and previous_end<>from_day)
        or custom_rate is null or custom_rate not between 0 and 100000000 then
        raise exception 'Custom cycles must be contiguous, bounded and priced';
      end if;
      previous_end:=to_day;
      if p_day>=from_day and p_day<to_day then chosen:=part; end if;
    end loop;
    if chosen is null then raise exception 'No approved custom cycle covers that date'; end if;
    cycle_from:=(chosen->>'from')::date; cycle_to:=(chosen->>'until')::date;
    custom_rate:=(chosen->>'rate_paise')::int;
  else
    cycle_from:=date_trunc('month',p_day)::date;
    cycle_to:=(cycle_from+interval '1 month')::date;
  end if;
  if policy.id is not null and policy.effective_on>cycle_from and exists(
    select 1 from public.billing_policies earlier where earlier.institute_id=p_tenant and
      earlier.effective_on<policy.effective_on and earlier.approved_at<=statement_timestamp()
  ) then
    raise exception 'The approved policy changes inside this cycle';
  end if;
  divisor:=cycle_to-cycle_from;
  from_day:=greatest(cycle_from,e.joined_on+case when policy.include_join then 0 else 1 end);
  to_day:=least(cycle_to,coalesce(e.closed_on+case when policy.include_close then 1 else 0 end,cycle_to));
  with segments as (
    select t.id as term_id,greatest(t.effective_from,from_day) as service_from,
      least(coalesce(t.effective_through+1,to_day),to_day) as service_until,
      coalesce(custom_rate,t.monthly_paise) as rate_paise
    from public.enrolment_terms t where t.institute_id=p_tenant and t.enrolment_id=e.id
  ), source as (
    select *,service_until-service_from as days,
      rate_paise::bigint*(service_until-service_from) as numerator
      from segments where service_until>service_from
  ), ranked as (
    select *,sum(numerator) over()::bigint as sum_n,sum(numerator/divisor) over()::bigint as sum_floor,
      row_number() over(order by mod(numerator,divisor) desc,service_from,term_id) as rank
    from source
  ), parts as (
    select *,numerator/divisor + case when rank<=finance_private.round_amount(sum_n,divisor,policy.rounding)-sum_floor
      then 1 else 0 end as amount_paise
    from ranked
  )
  select coalesce(sum(amount_paise),0),coalesce(jsonb_agg(jsonb_build_object('term_id',term_id,'from',service_from,
    'through',service_until-1,'days',days,'rate_paise',rate_paise,'amount_paise',amount_paise)
    order by service_from,term_id),'[]'::jsonb) into total,lines from parts;
  if to_day>from_day and (select coalesce(sum((item->>'days')::int),0) from jsonb_array_elements(lines) item)<>to_day-from_day then
    raise exception 'Agreed terms do not cover the billable period';
  end if;
  return jsonb_build_object('policy_id',policy.id,'cycle_mode',policy.cycle_mode,'enrolment_id',e.id,
    'from',cycle_from,'until',cycle_to,'nominal_days',divisor,'due_days',policy.due_days,
    'rounding',policy.rounding,'include_join',policy.include_join,'include_close',policy.include_close,
    'amount_paise',total,'items',lines,'revision',e.revision);
end;
$$;

create function finance_private.allocate(p_tenant uuid,p_payment uuid,p_invoice uuid,p_amount bigint,
  p_on date,p_actor uuid,p_reverse uuid default null)
returns uuid language plpgsql set search_path='' as $$
declare student uuid;
declare event uuid;
begin
  select student_id into strict student from public.payments where institute_id=p_tenant and id=p_payment;
  if p_amount=0 then raise exception 'Allocation cannot be zero'; end if;
  insert into public.payment_allocations(institute_id,student_id,payment_id,invoice_id,amount_paise,reverses_id)
    values(p_tenant,student,p_payment,p_invoice,p_amount,p_reverse) returning id into event;
  if p_amount>0 then
    perform finance_private.post(p_tenant,student,'allocation',event,p_on,p_actor,'CREDIT','AR',p_amount);
  else
    perform finance_private.post(p_tenant,student,'allocation_undo',event,p_on,p_actor,'AR','CREDIT',-p_amount);
  end if;
  return event;
end;
$$;

create function finance_private.unapply(p_tenant uuid,p_payment uuid,p_invoice uuid,p_amount bigint,p_on date,p_actor uuid)
returns void language plpgsql set search_path='' as $$
declare original record;
declare next_amount bigint;
declare rest bigint:=p_amount;
begin
  for original in select a.*,a.amount_paise+coalesce((select sum(r.amount_paise) from public.payment_allocations r
      where r.institute_id=p_tenant and r.reverses_id=a.id),0) as remaining
    from public.payment_allocations a
      join public.payments pay on pay.institute_id=a.institute_id and pay.id=a.payment_id
      join public.fee_invoices inv on inv.institute_id=a.institute_id and inv.id=a.invoice_id
    where a.institute_id=p_tenant and a.amount_paise>0
      and (p_payment is null or a.payment_id=p_payment) and (p_invoice is null or a.invoice_id=p_invoice)
    order by pay.receipt_number desc,inv.issue_on desc,inv.invoice_number desc,a.created_at desc,a.id desc loop
    next_amount:=least(rest,original.remaining);
    if next_amount>0 then
      perform finance_private.allocate(p_tenant,original.payment_id,original.invoice_id,-next_amount,p_on,p_actor,original.id);
      rest:=rest-next_amount;
    end if;
    exit when rest=0;
  end loop;
  if rest<>0 then raise exception 'Insufficient allocations to undo'; end if;
end;
$$;

create function finance_private.allocate_oldest(p_tenant uuid,p_student uuid,p_payment uuid,p_on date,p_actor uuid)
returns void language plpgsql set search_path='' as $$
declare item record;
declare amount bigint;
declare available bigint := finance_private.payment_credit(p_tenant,p_payment);
begin
  for item in select id from public.fee_invoices where institute_id=p_tenant and student_id=p_student
      and issue_on<=p_on order by issue_on,invoice_number,id loop
    exit when available<=0;
    amount:=least(available,finance_private.invoice_due(p_tenant,item.id));
    if amount>0 then
      perform finance_private.allocate(p_tenant,p_payment,item.id,amount,p_on,p_actor);
      available:=available-amount;
    end if;
  end loop;
end;
$$;

create function finance_private.recent_mfa()
returns boolean language sql stable set search_path='' as $$
  select exists(select 1 from jsonb_array_elements(coalesce(auth.jwt()->'amr','[]'::jsonb)) item
    where item->>'method' in ('totp','mfa/totp') and item->>'timestamp' ~ '^[0-9]{1,12}$'
    and (item->>'timestamp')::bigint between extract(epoch from statement_timestamp())::bigint-600
      and extract(epoch from statement_timestamp())::bigint+30);
$$;

create function finance_private.authorized_quote(p_tenant uuid,p_enrolment uuid,p_day date)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
  perform finance_private.member(p_tenant);
  result:=finance_private.quote(p_tenant,p_enrolment,p_day);
  return result||jsonb_build_object('fingerprint',md5(result::text));
end;
$$;

create function public.finance_quote(p_tenant uuid,p_enrolment uuid,p_day date)
returns jsonb language sql security invoker set search_path='' as $$
  select finance_private.authorized_quote(p_tenant,p_enrolment,p_day);
$$;

create function finance_private.command(p_tenant uuid,p_key uuid,p_operation text,p jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  who uuid := finance_private.member(p_tenant);
  today date;
  on_day date;
  replay finance_private.command_requests;
  policy public.billing_policies;
  person public.students;
  bill public.fee_invoices;
  receipt public.payments;
  preview jsonb;
  item jsonb;
  outcome jsonb;
  event uuid;
  cycle uuid;
  num text;
  p_student uuid := (p->>'student_id')::uuid;
  target uuid := (p->>'target_id')::uuid;
  amount bigint := (p->>'amount_paise')::bigint;
  reason text := nullif(btrim(p->>'reason'),'');
  kind text := p->>'kind';
  tender text := p->>'method';
  external text := nullif(upper(regexp_replace(btrim(p->>'external_ref'),'[[:space:]]','','g')),'');
  gap bigint;
  due bigint;
  adjusted bigint;
  recognized bigint;
  net bigint;
  earned bigint;
  exact_earned numeric;
  last_service date;
  closes_inclusive boolean;
  cut date;
  credit record;
  bps bigint;
  bill_round text;
begin
  if p_key is null or p is null or jsonb_typeof(p)<>'object' or p_student is null then
    raise exception 'Finance command details are missing';
  end if;
  select (statement_timestamp() at time zone timezone)::date into strict today from public.institutes where id=p_tenant and currency='INR';
  -- The same registry guard serializes invoice creation with enrolment and terms edits.
  perform pg_advisory_xact_lock(hashtextextended(p_tenant::text,4846));
  perform pg_advisory_xact_lock(hashtextextended(p_tenant::text||':'||p_student::text,6114));
  select * into replay from finance_private.command_requests where institute_id=p_tenant and request_key=p_key;
  if found then
    if replay.operation<>p_operation or replay.payload<>p or replay.actor_id<>who then
      raise exception 'This operation key was already used with different details' using errcode='23505';
    end if;
    return replay.result;
  end if;
  select * into strict person from public.students where institute_id=p_tenant and id=p_student;
  select * into policy from public.billing_policies where institute_id=p_tenant and effective_on<=today
    and approved_at<=statement_timestamp() order by effective_on desc limit 1;
  if policy.id is null then raise exception 'Finance posting is awaiting an approved billing policy' using errcode='42501'; end if;
  on_day:=coalesce((p->>'on_day')::date,today);
  if on_day>today or on_day<person.admission_date then raise exception 'Choose a valid posting date'; end if;
  if policy.locked_through is not null and on_day<=policy.locked_through then raise exception 'That financial period is locked'; end if;

  if p_operation in ('refund','adjust') and
      (not policy.allow_corrections or not finance_private.recent_mfa() or reason is null or length(reason)>500) then
    raise exception 'Corrections require approval, recent authenticator verification and a reason' using errcode='42501';
  end if;

  case p_operation
    when 'issue' then
      if on_day<>today then raise exception 'Invoices are issued on the current institute date'; end if;
      if not exists(select 1 from public.enrolments where institute_id=p_tenant and id=target
        and student_id=p_student and joined_on<=today and not cancelled) then raise exception 'That enrolment cannot be billed'; end if;
      preview:=finance_private.quote(p_tenant,target,(p->>'bill_day')::date);
      if p->>'fingerprint' is distinct from md5(preview::text) then raise exception 'The quote changed. Review it again'; end if;
      amount:=(preview->>'amount_paise')::bigint;
      if amount is null or amount<=0 or preview->>'policy_id' is null or (preview->>'from')::date>today then
        raise exception 'The cycle is not eligible for posting';
      end if;
      insert into public.billing_cycles(institute_id,enrolment_id,student_id,policy_id,service_days)
        values(p_tenant,target,p_student,(preview->>'policy_id')::uuid,daterange((preview->>'from')::date,(preview->>'until')::date))
        returning id into cycle;
      num:=finance_private.number(p_tenant,'INV');
      insert into public.fee_invoices(institute_id,student_id,enrolment_id,cycle_id,invoice_number,currency,issue_on,due_on,amount_paise,payer_name,public_code)
        values(p_tenant,p_student,target,cycle,num,'INR',today,today+(preview->>'due_days')::int,amount,person.name,person.public_code)
        returning id into event;
      for item in select * from jsonb_array_elements(preview->'items') loop
        insert into public.invoice_items(institute_id,invoice_id,enrolment_id,enrolment_term_id,service_from,service_through,rate_paise,billed_days,nominal_days,amount_paise)
          values(p_tenant,event,target,(item->>'term_id')::uuid,(item->>'from')::date,(item->>'through')::date,
            (item->>'rate_paise')::int,(item->>'days')::int,(preview->>'nominal_days')::int,(item->>'amount_paise')::bigint);
      end loop;
      perform finance_private.post(p_tenant,p_student,'invoice',event,today,who,'AR','DEFERRED',amount);
      if policy.auto_apply_credit then
        for credit in select id from public.payments where institute_id=p_tenant and student_id=p_student and cash_on<=today
          order by cash_on,receipt_number,id loop
          perform finance_private.allocate_oldest(p_tenant,p_student,credit.id,today,who);
        end loop;
      end if;
    when 'payment' then
      if amount is null or amount not between 1 and 100000000 then raise exception 'Enter a positive payment amount'; end if;
      if tender='cash' and (p->>'ack_duplicate') is distinct from 'true' and exists(
        select 1 from public.payments where institute_id=p_tenant and student_id=p_student and method='cash'
          and amount_paise=amount and cash_on=on_day and created_at>statement_timestamp()-interval '5 minutes'
      ) then raise exception 'Review the recent matching cash receipt before confirming'; end if;
      num:=finance_private.number(p_tenant,'RC');
      insert into public.payments(institute_id,student_id,receipt_number,currency,cash_on,amount_paise,method,external_ref,payer_name,public_code)
        values(p_tenant,p_student,num,'INR',on_day,amount,tender,external,person.name,person.public_code) returning id into event;
      perform finance_private.post(p_tenant,p_student,'payment',event,on_day,who,upper(tender),'CREDIT',amount);
      if target is null then
        perform finance_private.allocate_oldest(p_tenant,p_student,event,on_day,who);
      else
        if not policy.allow_allocation_override or reason is null or length(reason)>500 then raise exception 'Allocation override requires approval and reason'; end if;
        select * into strict bill from public.fee_invoices where institute_id=p_tenant and id=target and student_id=p_student and issue_on<=on_day;
        due:=least(amount,finance_private.invoice_due(p_tenant,bill.id));
        if due<=0 then raise exception 'Selected invoice has no outstanding amount'; end if;
        perform finance_private.allocate(p_tenant,event,bill.id,due,on_day,who);
      end if;
    when 'apply' then
      perform 1 from public.payments where institute_id=p_tenant and student_id=p_student and id=target and cash_on<=on_day;
      if not found then raise exception 'Select a valid receipt'; end if;
      perform finance_private.allocate_oldest(p_tenant,p_student,target,on_day,who);
      event:=target;
    when 'refund' then
      select * into strict receipt from public.payments where institute_id=p_tenant and id=target and student_id=p_student;
      if kind is null or kind not in ('refund','reversal') or on_day<receipt.cash_on then raise exception 'Select a valid payment correction'; end if;
      if tender is null or (tender<>receipt.method and (kind='reversal' or not policy.allow_alternate_refund_tender)) then
        raise exception 'Use the original tender for this correction';
      end if;
      gap:=coalesce((select sum(r.amount_paise) from public.refunds r where r.institute_id=p_tenant and r.payment_id=target),0);
      if kind='reversal' then
        if gap<>0 then raise exception 'A receipt with a refund cannot be reversed in full'; end if;
        amount:=receipt.amount_paise;
      end if;
      if amount is null or amount<=0 or amount>receipt.amount_paise-gap then raise exception 'Amount exceeds remaining receipt value'; end if;
      gap:=amount-finance_private.payment_credit(p_tenant,target);
      if gap>0 then
        if p->>'ack_reopen' is distinct from 'true' then raise exception 'Confirm that this correction reopens invoice dues'; end if;
        perform finance_private.unapply(p_tenant,target,null,gap,on_day,who);
      end if;
      num:=finance_private.number(p_tenant,case when kind='refund' then 'RF' else 'RV' end);
      insert into public.refunds(institute_id,student_id,payment_id,kind,correction_number,cash_on,amount_paise,method,external_ref,reason,actor_id)
        values(p_tenant,p_student,target,kind,num,on_day,amount,tender,external,reason,who) returning id into event;
      perform finance_private.post(p_tenant,p_student,kind,event,on_day,who,'CREDIT',upper(tender),amount);
    when 'adjust' then
      select * into strict bill from public.fee_invoices where institute_id=p_tenant and id=target and student_id=p_student;
      if kind is null or kind not in ('discount','credit','debit') or on_day<bill.issue_on then raise exception 'Select a valid invoice adjustment'; end if;
      select bp.rounding into strict bill_round from public.billing_cycles c join public.billing_policies bp
        on bp.institute_id=c.institute_id and bp.id=c.policy_id where c.institute_id=p_tenant and c.id=bill.cycle_id;
      bps:=(p->>'discount_basis_points')::bigint;
      if bps is not null then
        if kind<>'discount' or bps not between 1 and 10000 then raise exception 'Enter a valid percentage discount'; end if;
        amount:=finance_private.round_amount(bill.amount_paise*bps,10000,bill_round);
      end if;
      if amount is null or amount<=0 then raise exception 'Enter a positive adjustment amount'; end if;
      adjusted:=case when kind='debit' then amount else -amount end;
      select bill.amount_paise+coalesce(sum(a.amount_paise),0) into net from public.fee_adjustments a
        where a.institute_id=p_tenant and a.invoice_id=target;
      if net+adjusted not between 0 and 100000000 then raise exception 'Adjustment exceeds eligible invoice value'; end if;
      due:=finance_private.invoice_due(p_tenant,target);
      if due+adjusted<0 then
        if p->>'ack_reopen' is distinct from 'true' then raise exception 'Confirm that over-applied funds return to advance credit'; end if;
        perform finance_private.unapply(p_tenant,null,target,-(due+adjusted),on_day,who);
      end if;
      num:=finance_private.number(p_tenant,'ADJ');
      insert into public.fee_adjustments(institute_id,student_id,invoice_id,adjustment_number,kind,amount_paise,effective_on,reason,actor_id,discount_basis_points)
        values(p_tenant,p_student,target,num,kind,adjusted,on_day,reason,who,bps) returning id into event;
      if adjusted>0 then
        perform finance_private.post(p_tenant,p_student,'debit_adjustment',event,on_day,who,'AR','DEFERRED',amount);
      else
        select coalesce(sum(amount_paise),0) into recognized from public.tuition_recognitions
          where institute_id=p_tenant and invoice_id=target;
        recognized:=recognized-coalesce((select sum(jl.debit_paise) from public.fee_adjustments a
          join public.journal_entries j on j.institute_id=a.institute_id and j.source_id=a.id and j.kind='credit_earned'
          join public.journal_lines jl on jl.institute_id=j.institute_id and jl.journal_id=j.id and jl.account='CONTRA'
          where a.institute_id=p_tenant and a.invoice_id=target),0);
        gap:=least(amount,greatest(0,net-recognized));
        if gap>0 then perform finance_private.post(p_tenant,p_student,'credit_deferred',event,on_day,who,'DEFERRED','AR',gap); end if;
        if amount>gap then perform finance_private.post(p_tenant,p_student,'credit_earned',event,on_day,who,'CONTRA','AR',amount-gap); end if;
      end if;
    when 'recognize' then
      select * into strict bill from public.fee_invoices where institute_id=p_tenant and id=target and student_id=p_student;
      select bp.rounding,bp.include_close,e.closed_on into strict bill_round,closes_inclusive,last_service
        from public.billing_cycles c join public.billing_policies bp on bp.institute_id=c.institute_id and bp.id=c.policy_id
        join public.enrolments e on e.institute_id=c.institute_id and e.id=c.enrolment_id
        where c.institute_id=p_tenant and c.id=bill.cycle_id;
      if last_service is not null and not closes_inclusive then last_service:=last_service-1; end if;
      cut:=(p->>'through_on')::date;
      if cut is null or cut>today then raise exception 'Choose a valid service cutoff'; end if;
      select bill.amount_paise+coalesce(sum(a.amount_paise),0) into net from public.fee_adjustments a
        where a.institute_id=p_tenant and a.invoice_id=target;
      select coalesce(sum(amount_paise),0) into recognized from public.tuition_recognitions where institute_id=p_tenant and invoice_id=target;
      recognized:=recognized-coalesce((select sum(jl.debit_paise) from public.fee_adjustments a
        join public.journal_entries j on j.institute_id=a.institute_id and j.source_id=a.id and j.kind='credit_earned'
        join public.journal_lines jl on jl.institute_id=j.institute_id and jl.journal_id=j.id and jl.account='CONTRA'
        where a.institute_id=p_tenant and a.invoice_id=target),0);
      with service as (
        select i.rate_paise::numeric as rate,i.service_from,
          least(i.service_through,coalesce(last_service,i.service_through)) as service_end
        from public.invoice_items i where i.institute_id=p_tenant and i.invoice_id=target
      )
      select coalesce(net*sum(rate*greatest(0,least(cut,service_end)-service_from+1))/
        nullif(sum(rate*greatest(0,service_end-service_from+1)),0),0) into exact_earned from service;
      earned:=case when bill_round='half_even' and exact_earned-floor(exact_earned)=0.5
        then floor(exact_earned)::bigint+mod(floor(exact_earned)::bigint,2)
        else round(exact_earned)::bigint end;
      amount:=least(earned,net)-recognized;
      if amount<=0 then raise exception 'No new tuition has been earned through that date'; end if;
      insert into public.tuition_recognitions(institute_id,student_id,invoice_id,through_on,amount_paise)
        values(p_tenant,p_student,target,cut,amount) returning id into event;
      perform finance_private.post(p_tenant,p_student,'recognition',event,on_day,who,'DEFERRED','TUITION',amount);
    else raise exception 'Unknown finance command';
  end case;
  outcome:=jsonb_build_object('id',event,'number',num,'student_id',p_student,'amount_paise',amount);
  insert into finance_private.command_requests(institute_id,request_key,operation,payload,result,actor_id)
    values(p_tenant,p_key,p_operation,p,outcome,who);
  insert into public.audit_logs(institute_id,actor_id,action,entity_id,reason)
    values(p_tenant,who,'finance.'||p_operation,event,reason);
  return outcome;
end;
$$;

create function public.finance_command(p_tenant uuid,p_key uuid,p_operation text,p jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select finance_private.command(p_tenant,p_key,p_operation,p);
$$;

-- Billed date/term changes require a paired correction. Guard every Phase 2 write path.
create function finance_private.guard_billed_enrolment()
returns trigger language plpgsql set search_path='' as $$
declare
  bill record;
  policy public.billing_policies;
  adjusted_id uuid;
  who uuid;
  today date;
  last_billable date;
  remaining_gross bigint;
  current_net bigint;
  manual_debits bigint;
  manual_credits bigint;
  posted_recognition bigint;
  cut_amount bigint;
  excess bigint;
  deferred_credit bigint;
begin
  if tg_table_name='enrolments' then
    if row(old.joined_on,old.closed_on,old.cancelled) is not distinct from row(new.joined_on,new.closed_on,new.cancelled) then return new; end if;
    for bill in select i.*,p.include_close,p.rounding,min(li.service_from) as service_from,max(li.service_through) as service_through
      from public.fee_invoices i
      join public.billing_cycles c on c.institute_id=i.institute_id and c.id=i.cycle_id
      join public.billing_policies p on p.institute_id=c.institute_id and p.id=c.policy_id
      join public.invoice_items li on li.institute_id=i.institute_id and li.invoice_id=i.id
      where i.institute_id=old.institute_id and i.enrolment_id=old.id
        and (new.cancelled or new.joined_on<>old.joined_on or
          least(coalesce(new.closed_on,'infinity'),coalesce(old.closed_on,'infinity'))<upper(c.service_days))
      group by i.id,p.include_close,p.rounding
      order by i.issue_on,i.invoice_number loop
      if not new.cancelled and new.joined_on=old.joined_on and new.closed_on is not null and
          (old.closed_on is null or new.closed_on<=old.closed_on) then
        last_billable:=new.closed_on-case when bill.include_close then 0 else 1 end;
        if last_billable>=bill.service_through then continue; end if;
      elsif new.cancelled then
        last_billable:=bill.service_from-1;
      else
        raise exception 'This enrolment has posted fees in the affected dates. A linked finance correction is required';
      end if;
      select (statement_timestamp() at time zone timezone)::date into strict today from public.institutes where id=old.institute_id;
      select * into policy from public.billing_policies where institute_id=old.institute_id and effective_on<=today
        and approved_at<=statement_timestamp() order by effective_on desc limit 1;
      if policy.id is null or not policy.allow_corrections or not finance_private.recent_mfa()
        or (policy.locked_through is not null and policy.locked_through>=today) then
        raise exception 'Corrections require approval, recent authenticator verification and a reason' using errcode='42501';
      end if;
      who:=finance_private.member(old.institute_id);
      select finance_private.round_amount(sum(rate_paise::bigint*greatest(0,least(last_billable,service_through)-service_from+1))::bigint,
        max(nominal_days),bill.rounding) into remaining_gross from public.invoice_items
        where institute_id=old.institute_id and invoice_id=bill.id;
      select bill.amount_paise+coalesce(sum(a.amount_paise),0),
        coalesce(sum(a.amount_paise) filter(where a.kind='debit'),0),
        coalesce(sum(case when a.discount_basis_points is not null then
          finance_private.round_amount(remaining_gross*a.discount_basis_points,10000,bill.rounding)
          else -a.amount_paise end) filter(where a.kind in ('credit','discount')),0)
        into current_net,manual_debits,manual_credits
        from public.fee_adjustments a where a.institute_id=old.institute_id and a.invoice_id=bill.id;
      cut_amount:=current_net-(greatest(0,remaining_gross-manual_credits)+manual_debits);
      if cut_amount<0 then raise exception 'This enrolment has posted fees in the affected dates. A linked finance correction is required'; end if;
      if cut_amount=0 then continue; end if;
      excess:=cut_amount-finance_private.invoice_due(old.institute_id,bill.id);
      if excess>0 then perform finance_private.unapply(old.institute_id,null,bill.id,excess,today,who); end if;
      insert into public.fee_adjustments(institute_id,student_id,invoice_id,adjustment_number,kind,amount_paise,effective_on,reason,actor_id)
        values(old.institute_id,bill.student_id,bill.id,finance_private.number(old.institute_id,'ADJ'),
          'closure',-cut_amount,today,new.close_reason,who) returning id into adjusted_id;
      select coalesce(sum(r.amount_paise),0) into posted_recognition from public.tuition_recognitions r
        where r.institute_id=old.institute_id and r.invoice_id=bill.id;
      posted_recognition:=posted_recognition-coalesce((select sum(l.debit_paise) from public.fee_adjustments a
        join public.journal_entries j on j.institute_id=a.institute_id and j.source_id=a.id and j.kind='credit_earned'
        join public.journal_lines l on l.institute_id=j.institute_id and l.journal_id=j.id and l.account='CONTRA'
        where a.institute_id=old.institute_id and a.invoice_id=bill.id),0);
      deferred_credit:=least(cut_amount,greatest(0,current_net-posted_recognition));
      if deferred_credit>0 then perform finance_private.post(old.institute_id,bill.student_id,'credit_deferred',
        adjusted_id,today,who,'DEFERRED','AR',deferred_credit); end if;
      if cut_amount>deferred_credit then perform finance_private.post(old.institute_id,bill.student_id,'credit_earned',
        adjusted_id,today,who,'CONTRA','AR',cut_amount-deferred_credit); end if;
      insert into public.audit_logs(institute_id,actor_id,action,entity_id,reason,change_summary)
        values(old.institute_id,who,'finance.enrolment_closure',adjusted_id,new.close_reason,
          jsonb_build_object('invoice_id',bill.id,'gross_entitlement_paise',remaining_gross,'credit_paise',cut_amount));
    end loop;
  elsif exists(select 1 from public.invoice_items li where li.institute_id=old.institute_id and li.enrolment_term_id=old.id
      and (new.effective_from>li.service_from or coalesce(new.effective_through,'infinity')<li.service_through
        or new.monthly_paise<>old.monthly_paise)) then
    raise exception 'This rate has posted fees in the affected dates. A linked finance correction is required';
  end if;
  return new;
end;
$$;
create trigger finance_protect_enrolment before update on public.enrolments for each row execute function finance_private.guard_billed_enrolment();
create trigger finance_protect_terms before update on public.enrolment_terms for each row execute function finance_private.guard_billed_enrolment();

revoke all on all functions in schema finance_private from public,anon,authenticated;
revoke all on function public.finance_quote(uuid,uuid,date),public.finance_command(uuid,uuid,text,jsonb)
  from public,anon,authenticated;
grant execute on function finance_private.authorized_quote(uuid,uuid,date),finance_private.command(uuid,uuid,text,jsonb),
  public.finance_quote(uuid,uuid,date),public.finance_command(uuid,uuid,text,jsonb) to authenticated;


-- Preserve the Phase 2 commands for unbilled records. The per-record guards above
-- take over fee impact checks, while future academic modules retain their guards.
create or replace function registry_private.command(p_institute uuid,p_action text,p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  today date;
  target uuid := (p->>'id')::uuid;
  student public.students;
  batch public.batches;
  old_enrolment public.enrolments;
  plan public.fee_plans;
  start_on date := (p->>'start_on')::date;
  end_on date := (p->>'end_on')::date;
  affected text;
  reason text := nullif(btrim(p->>'reason'),'');
  rate integer := (p->>'monthly_paise')::integer;
  expected integer := (p->>'revision')::integer;
  day smallint;
  new_status text;
  previous_term public.enrolment_terms;
begin
  if actor is null or (auth.jwt()->>'aal') is distinct from 'aal2' then
    raise exception 'Administrator verification required' using errcode = '42501';
  end if;
  perform 1 from public.institute_members
    where institute_id=p_institute and profile_id=actor and status='active' and role='administrator'
    for share;
  if not found then raise exception 'Administrator membership required' using errcode = '42501'; end if;
  select (statement_timestamp() at time zone timezone)::date into strict today
    from public.institutes where id=p_institute;
  -- Consistent lock order across placement, archive, close and schedule mutations.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_institute::text,4846));

  case p_action
  when 'student_create' then
    insert into public.students(institute_id,public_code,name,father_name,birth_date,school,grade,
      whatsapp,alternate_phone,address,notes,admission_date)
    values(p_institute,p->>'public_code',p->>'name',p->>'father_name',(p->>'birth_date')::date,
      p->>'school',(p->>'grade')::smallint,p->>'whatsapp',p->>'alternate_phone',p->>'address',
      p->>'notes',(p->>'admission_date')::date) returning id into target;
    insert into public.student_status_events(institute_id,student_id,actor_id,new_status,reason,effective_date)
      values(p_institute,target,actor,'active','Student created',today);
  when 'student_edit' then
    update public.students set name=p->>'name',father_name=p->>'father_name',
      birth_date=(p->>'birth_date')::date,school=p->>'school',grade=(p->>'grade')::smallint,
      whatsapp=p->>'whatsapp',
      alternate_phone=case when p ? 'alternate_phone' then p->>'alternate_phone' else alternate_phone end,
      address=case when p ? 'address' then p->>'address' else address end,
      notes=case when p ? 'notes' then p->>'notes' else notes end,
      admission_date=(p->>'admission_date')::date,revision=revision+1
      where institute_id=p_institute and id=target and revision=expected
      and not exists (select 1 from public.enrolments e where e.institute_id=p_institute
        and e.student_id=target and e.joined_on < (p->>'admission_date')::date);
    if not found then raise exception 'Student changed or admission would follow an enrolment'; end if;
  when 'student_status' then
    select * into strict student from public.students where institute_id=p_institute and id=target and revision=expected;
    new_status := p->>'status';
    if reason is null or new_status is null or new_status not in ('active','inactive','released') then
      raise exception 'Status and reason required';
    end if;
    if new_status='released' and exists (
      select 1 from public.enrolments e where e.institute_id=p_institute and e.student_id=target
      and not e.cancelled and (e.closed_on is null or e.closed_on >= today)
    ) then raise exception 'Close all active and scheduled enrolments before releasing the student'; end if;
    update public.students set status=new_status,revision=revision+1 where id=target;
    insert into public.student_status_events(institute_id,student_id,actor_id,old_status,new_status,reason,effective_date)
      values(p_institute,target,actor,student.status,new_status,reason,today);
  when 'student_release' then
    select * into strict student from public.students where institute_id=p_institute and id=target and revision=expected;
    select coalesce(string_agg(e.id::text||':'||e.revision::text,',' order by e.id),'') into affected
      from public.enrolments e where e.institute_id=p_institute and e.student_id=target and not e.cancelled
        and (e.closed_on is null or e.closed_on>today);
    if end_on is null or end_on<>today or reason is null or affected is distinct from p->>'affected' then
      raise exception 'Release preview changed. Review the current enrolments again';
    end if;
    for old_enrolment in select * from public.enrolments e
      where e.institute_id=p_institute and e.student_id=target and not e.cancelled
      and (e.closed_on is null or e.closed_on>today) order by e.id
    loop
      update public.enrolments set cancelled=old_enrolment.joined_on>today,
        closed_on=case when old_enrolment.joined_on<=today then today end,close_reason=reason,
        revision=revision+1 where id=old_enrolment.id;
      insert into public.audit_logs(institute_id,actor_id,action,entity_id,reason)
        values(p_institute,actor,'registry.student_release.enrolment',old_enrolment.id,reason);
    end loop;
    update public.students set status='released',revision=revision+1 where id=target;
    insert into public.student_status_events(institute_id,student_id,actor_id,old_status,new_status,reason,effective_date)
      values(p_institute,target,actor,student.status,'released',reason,today);
  when 'student_archive' then
    if reason is null then raise exception 'Archive reason required'; end if;
    update public.students set archived_at=case when archived_at is null then now() else null end,revision=revision+1
      where institute_id=p_institute and id=target and revision=expected;
    if not found then raise exception 'Student changed'; end if;
  when 'batch_create' then
    insert into public.batches(institute_id,name,subject,grade,start_date,description)
      values(p_institute,p->>'name',p->>'subject',(p->>'grade')::smallint,start_on,p->>'description')
      returning id into target;
    insert into public.fee_plans(institute_id,batch_id,effective_from,monthly_paise)
      values(p_institute,target,start_on,rate);
  when 'batch_edit' then
    update public.batches set name=p->>'name',subject=p->>'subject',grade=(p->>'grade')::smallint,
      description=p->>'description',revision=revision+1
      where institute_id=p_institute and id=target and revision=expected;
    if not found then raise exception 'Batch changed'; end if;
  when 'batch_archive' then
    if reason is null then raise exception 'Archive reason required'; end if;
    update public.batches set archived_at=case when archived_at is null then now() else null end,revision=revision+1
      where institute_id=p_institute and id=target and revision=expected;
    if not found then raise exception 'Batch changed'; end if;
  when 'batch_close' then
    select * into strict batch from public.batches where institute_id=p_institute and id=target
      and revision=expected and closing_date is null;
    if end_on is null or reason is null or end_on < greatest(today,batch.start_date) then
      raise exception 'Choose a valid last active date and reason';
    end if;
    select coalesce(string_agg(e.id::text||':'||e.revision::text,',' order by e.id),'') into affected
      from public.enrolments e where e.institute_id=p_institute and e.batch_id=target and not e.cancelled
        and (e.closed_on is null or e.closed_on>end_on);
    if affected is distinct from p->>'affected' then
      raise exception 'Closure preview changed. Review the current enrolments again';
    end if;
    -- Later modules replace this standalone closure with a linked impact review.
    if affected<>'' and (to_regclass('public.attendance') is not null or to_regclass('public.exam_participants') is not null) then
      raise exception 'Use the historical correction procedure for linked modules';
    end if;
    for old_enrolment in select * from public.enrolments e
      where e.institute_id=p_institute and e.batch_id=target and not e.cancelled
      and (e.closed_on is null or e.closed_on>end_on) order by e.id
    loop
      update public.enrolments set cancelled=old_enrolment.joined_on>end_on,
        closed_on=case when old_enrolment.joined_on<=end_on then end_on end,close_reason=reason,
        revision=revision+1 where id=old_enrolment.id;
      insert into public.audit_logs(institute_id,actor_id,action,entity_id,reason,change_summary)
        values(p_institute,actor,'registry.batch_close.enrolment',old_enrolment.id,reason,
          jsonb_build_object('previous_closed_on',old_enrolment.closed_on,'batch_closing_on',end_on));
    end loop;
    update public.batches set closing_date=end_on,revision=revision+1 where id=target;
  when 'fee_plan' then
    select * into strict batch from public.batches where institute_id=p_institute and id=target;
    if start_on is null or start_on <= today or start_on < batch.start_date
      or (batch.closing_date is not null and start_on > batch.closing_date) then
      raise exception 'Choose a future effective date within the batch lifetime';
    end if;
    insert into public.fee_plans(institute_id,batch_id,effective_from,monthly_paise)
      values(p_institute,target,start_on,rate);
  when 'term_adopt' then
    select * into strict old_enrolment from public.enrolments e where e.institute_id=p_institute
      and e.id=target and e.revision=expected and not e.cancelled;
    select * into strict plan from public.fee_plans f where f.institute_id=p_institute
      and f.id=(p->>'fee_plan_id')::uuid and f.batch_id=old_enrolment.batch_id;
    if plan.effective_from<=today or plan.effective_from<=old_enrolment.joined_on
      or (old_enrolment.closed_on is not null and plan.effective_from>old_enrolment.closed_on) then
      raise exception 'Choose a prospective plan within the enrolment dates';
    end if;
    select * into strict previous_term from public.enrolment_terms t where t.institute_id=p_institute
      and t.enrolment_id=target and t.effective_from<plan.effective_from
      and (t.effective_through is null or t.effective_through>=plan.effective_from)
      order by t.effective_from desc limit 1;
    update public.enrolment_terms set effective_through=plan.effective_from-1 where id=previous_term.id;
    insert into public.enrolment_terms(institute_id,enrolment_id,batch_id,fee_plan_id,effective_from,effective_through,monthly_paise)
      values(p_institute,target,plan.batch_id,plan.id,plan.effective_from,previous_term.effective_through,plan.monthly_paise);
    update public.enrolments set revision=revision+1 where id=old_enrolment.id;
  when 'schedule' then
    select * into strict batch from public.batches where institute_id=p_institute and id=target;
    day := (p->>'weekday')::smallint;
    if start_on is null or start_on < greatest(today,batch.start_date)
      or (batch.closing_date is not null and start_on > batch.closing_date) then
      raise exception 'Choose an effective date within the batch lifetime';
    end if;
    update public.batch_sessions set effective_through=start_on-1
      where institute_id=p_institute and batch_id=target and weekday=day
      and effective_from < start_on and (effective_through is null or effective_through >= start_on);
    insert into public.batch_sessions(institute_id,batch_id,weekday,start_time,end_time,effective_from,effective_through)
      values(p_institute,target,day,(p->>'starts_at')::time,(p->>'ends_at')::time,start_on,
        (select min(s.effective_from)-1 from public.batch_sessions s
          where s.institute_id=p_institute and s.batch_id=target and s.weekday=day
          and s.effective_from > start_on));
  when 'date_correction' then
    -- Later downstream migrations must replace this standalone correction with their linked checks.
    if to_regclass('public.attendance') is not null or to_regclass('public.exam_participants') is not null then
      raise exception 'Use the historical correction procedure for linked modules';
    end if;
    select * into strict old_enrolment from public.enrolments e where e.institute_id=p_institute
      and e.id=target and e.revision=expected and not e.cancelled;
    if old_enrolment.closed_on is null or old_enrolment.closed_on>=today then
      raise exception 'Only a closed enrolment can be corrected';
    end if;
    select * into strict batch from public.batches where institute_id=p_institute and id=old_enrolment.batch_id;
    select * into strict student from public.students where institute_id=p_institute and id=old_enrolment.student_id;
    select * into strict previous_term from public.enrolment_terms t where t.institute_id=p_institute
      and t.enrolment_id=target order by t.effective_from limit 1;
    select * into strict plan from public.fee_plans f where f.institute_id=p_institute and f.id=previous_term.fee_plan_id;
    if start_on is null or end_on is null or reason is null or end_on>=today or end_on<start_on
      or start_on<greatest(student.admission_date,batch.start_date,plan.effective_from)
      or (batch.closing_date is not null and end_on>batch.closing_date)
      or (previous_term.effective_through is not null and start_on>previous_term.effective_through) then
      raise exception 'Corrected dates must stay within the batch lifetime, admission and agreed terms';
    end if;
    update public.enrolments set joined_on=start_on,closed_on=end_on,revision=revision+1 where id=target;
    update public.enrolment_terms set effective_from=start_on where id=previous_term.id;
    insert into public.audit_logs(institute_id,actor_id,action,entity_id,reason,change_summary)
      values(p_institute,actor,'registry.date_correction',target,reason,jsonb_build_object(
        'previous_joined_on',old_enrolment.joined_on,'previous_closed_on',old_enrolment.closed_on,
        'joined_on',start_on,'closed_on',end_on));
    return target;
  when 'enrol','transfer','close','cancel' then
    if p_action <> 'enrol' then
      select * into strict old_enrolment from public.enrolments where institute_id=p_institute
        and id=target and revision=expected and (closed_on is null or closed_on>=today) and not cancelled;
      if reason is null then raise exception 'A dated change needs a reason'; end if;
      if p_action='cancel' then
        if old_enrolment.joined_on <= today then raise exception 'Only future placements can be cancelled'; end if;
        update public.enrolments set cancelled=true,close_reason=reason,revision=revision+1 where id=target;
      else
        if end_on is null or end_on < old_enrolment.joined_on then raise exception 'Invalid last active day'; end if;
        if exists(select 1 from public.batches b where b.institute_id=p_institute
          and b.id=old_enrolment.batch_id and end_on>b.closing_date) then
          raise exception 'Last active day falls after batch closure';
        end if;
        update public.enrolments set closed_on=end_on,close_reason=reason,revision=revision+1 where id=target;
        if p_action='transfer' then
          insert into public.audit_logs(institute_id,actor_id,action,entity_id,reason,change_summary)
            values(p_institute,actor,'registry.transfer.source',target,reason,
              jsonb_build_object('previous_closed_on',old_enrolment.closed_on,'closed_on',end_on));
        end if;
      end if;
    end if;
    if p_action in ('enrol','transfer') then
      select * into strict student from public.students where institute_id=p_institute
        and id=case when p_action='transfer' then old_enrolment.student_id else (p->>'student_id')::uuid end;
      select * into strict batch from public.batches where institute_id=p_institute and id=(p->>'batch_id')::uuid;
      if student.status<>'active' or student.archived_at is not null or batch.archived_at is not null
        or start_on is null or start_on < greatest(student.admission_date,batch.start_date)
        or (batch.closing_date is not null and start_on > batch.closing_date) then
        raise exception 'Student or batch is unavailable on the joining date';
      end if;
      if p_action='transfer' and (batch.id=old_enrolment.batch_id or start_on<end_on
        or (start_on=end_on and p->>'same_day_confirmed' is distinct from 'true')) then
        raise exception 'Review the transfer dates and explicitly confirm any same-day transfer';
      end if;
      select * into strict plan from public.fee_plans where institute_id=p_institute
        and batch_id=batch.id and effective_from<=start_on order by effective_from desc limit 1;
      if (p->>'fee_plan_id')::uuid is distinct from plan.id then
        raise exception 'Fee plan changed. Review the agreed terms again';
      end if;
      if rate is not null and rate<>plan.monthly_paise and nullif(btrim(p->>'override_reason'),'') is null then
        raise exception 'Explain the fee override';
      end if;
      insert into public.enrolments(institute_id,student_id,batch_id,joined_on,closed_on,close_reason)
        values(p_institute,student.id,batch.id,start_on,batch.closing_date,
          case when batch.closing_date is not null then 'Scheduled batch closure' end)
        returning id into target;
      insert into public.enrolment_terms(institute_id,enrolment_id,batch_id,fee_plan_id,effective_from,monthly_paise,override_reason)
        values(p_institute,target,batch.id,plan.id,start_on,coalesce(rate,plan.monthly_paise),nullif(btrim(p->>'override_reason'),''));
    end if;
  else raise exception 'Unknown registry command';
  end case;
  insert into public.audit_logs(institute_id,actor_id,action,entity_id,reason)
    values(p_institute,actor,'registry.'||p_action,target,reason);
  return target;
end;
$$;

create view public.finance_invoice_balances with (security_invoker=true) as
select i.*,
  i.amount_paise+coalesce((select sum(a.amount_paise) from public.fee_adjustments a
    where a.institute_id=i.institute_id and a.invoice_id=i.id),0) as net_paise,
  coalesce((select sum(a.amount_paise) from public.payment_allocations a
    where a.institute_id=i.institute_id and a.invoice_id=i.id),0) as allocated_paise,
  i.amount_paise+coalesce((select sum(a.amount_paise) from public.fee_adjustments a
    where a.institute_id=i.institute_id and a.invoice_id=i.id),0)
    - coalesce((select sum(a.amount_paise) from public.payment_allocations a
    where a.institute_id=i.institute_id and a.invoice_id=i.id),0) as due_paise
from public.fee_invoices i;

create view public.finance_payment_balances with (security_invoker=true) as
select p.*,p.amount_paise-coalesce((select sum(a.amount_paise) from public.payment_allocations a
    where a.institute_id=p.institute_id and a.payment_id=p.id),0)
    -coalesce((select sum(r.amount_paise) from public.refunds r
    where r.institute_id=p.institute_id and r.payment_id=p.id),0) as advance_paise,
  coalesce((select sum(r.amount_paise) from public.refunds r
    where r.institute_id=p.institute_id and r.payment_id=p.id),0) as corrected_paise
from public.payments p;

revoke all on public.finance_invoice_balances,public.finance_payment_balances from public,anon,authenticated;
grant select on public.finance_invoice_balances,public.finance_payment_balances to authenticated;


create function public.finance_totals(p_tenant uuid,p_student uuid)
returns jsonb language sql security invoker stable set search_path='' as $$
  select jsonb_build_object(
    'due_paise',coalesce((select sum(i.due_paise) from public.finance_invoice_balances i
      where i.institute_id=p_tenant and i.student_id=p_student),0),
    'advance_paise',coalesce((select sum(p.advance_paise) from public.finance_payment_balances p
      where p.institute_id=p_tenant and p.student_id=p_student),0),
    'net_cash_paise',coalesce((select sum(p.amount_paise-p.corrected_paise) from public.finance_payment_balances p
      where p.institute_id=p_tenant and p.student_id=p_student),0));
$$;
revoke all on function public.finance_totals(uuid,uuid) from public,anon,authenticated;
grant execute on function public.finance_totals(uuid,uuid) to authenticated;


create function public.finance_dashboard(p_tenant uuid,p_month_start date,p_today date)
returns jsonb language sql security invoker stable set search_path='' as $$
  select jsonb_build_object(
    'collected_paise',coalesce((select sum(amount_paise) from public.payments p
      where p.institute_id=p_tenant and p.cash_on between p_month_start and p_today),0),
    'due_paise',coalesce((select sum(i.due_paise) from public.finance_invoice_balances i where i.institute_id=p_tenant),0));
$$;
revoke all on function public.finance_dashboard(uuid,date,date) from public,anon,authenticated;
grant execute on function public.finance_dashboard(uuid,date,date) to authenticated;

commit;

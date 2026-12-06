begin;

create extension if not exists btree_gist with schema extensions;
set local search_path = public, extensions;

alter table public.audit_logs add column entity_id uuid;
alter table public.audit_logs add column change_summary jsonb;
alter table public.audit_logs add column reason text check (length(reason) <= 500);

create table public.students (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes(id),
  public_code text not null check (public_code ~ '^[A-Z0-9][A-Z0-9-]{0,31}$'),
  name text not null check (length(btrim(name)) between 1 and 120),
  father_name text not null check (length(btrim(father_name)) between 1 and 120),
  birth_date date not null,
  school text not null check (length(btrim(school)) between 1 and 160),
  grade smallint not null check (grade between 1 and 12),
  whatsapp text not null check (whatsapp ~ '^\+[1-9][0-9]{7,14}$'),
  alternate_phone text check (alternate_phone ~ '^\+[1-9][0-9]{7,14}$'),
  address text check (length(address) <= 500),
  notes text check (length(notes) <= 1000),
  admission_date date not null check (admission_date > birth_date),
  status text not null default 'active' check (status in ('active','inactive','released')),
  archived_at timestamptz,
  revision integer not null default 1,
  unique (institute_id,id),
  unique (institute_id,public_code)
);

create table public.student_status_events (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  student_id uuid not null,
  actor_id uuid not null references public.profiles(id),
  old_status text,
  new_status text not null,
  reason text not null,
  effective_date date not null,
  created_at timestamptz not null default now(),
  foreign key (institute_id,student_id) references public.students(institute_id,id)
);

create table public.batches (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes(id),
  name text not null check (length(btrim(name)) between 1 and 120),
  subject text not null check (length(btrim(subject)) between 1 and 100),
  grade smallint not null check (grade between 1 and 12),
  start_date date not null,
  closing_date date check (closing_date >= start_date),
  description text check (length(description) <= 1000),
  archived_at timestamptz,
  revision integer not null default 1,
  unique (institute_id,id)
);

create table public.batch_sessions (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  batch_id uuid not null,
  weekday smallint not null check (weekday between 1 and 7),
  start_time time not null,
  end_time time not null check (end_time > start_time),
  effective_from date not null,
  effective_through date check (effective_through >= effective_from),
  foreign key (institute_id,batch_id) references public.batches(institute_id,id),
  exclude using gist (institute_id with =, batch_id with =, weekday with =,
    daterange(effective_from,effective_through,'[]') with &&)
);

create table public.fee_plans (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  batch_id uuid not null,
  effective_from date not null,
  monthly_paise integer not null check (monthly_paise between 0 and 100000000),
  foreign key (institute_id,batch_id) references public.batches(institute_id,id),
  unique (institute_id,batch_id,id),
  unique (institute_id,batch_id,effective_from)
);

create table public.enrolments (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  student_id uuid not null,
  batch_id uuid not null,
  joined_on date not null,
  closed_on date check (closed_on >= joined_on),
  cancelled boolean not null default false,
  close_reason text,
  revision integer not null default 1,
  eligible_dates daterange generated always as (
    case when cancelled then 'empty'::daterange else daterange(joined_on,closed_on,'[]') end
  ) stored,
  check (not cancelled or closed_on is null),
  check ((closed_on is not null or cancelled) = coalesce(length(btrim(close_reason)) between 1 and 500,false)),
  foreign key (institute_id,student_id) references public.students(institute_id,id),
  foreign key (institute_id,batch_id) references public.batches(institute_id,id),
  unique (institute_id,id,batch_id),
  exclude using gist (institute_id with =, student_id with =, batch_id with =, eligible_dates with &&)
);

create table public.enrolment_terms (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  enrolment_id uuid not null,
  batch_id uuid not null,
  fee_plan_id uuid not null,
  effective_from date not null,
  effective_through date check (effective_through >= effective_from),
  monthly_paise integer not null check (monthly_paise between 0 and 100000000),
  override_reason text check (length(btrim(override_reason)) between 1 and 500),
  foreign key (institute_id,enrolment_id,batch_id) references public.enrolments(institute_id,id,batch_id),
  foreign key (institute_id,batch_id,fee_plan_id) references public.fee_plans(institute_id,batch_id,id),
  exclude using gist (institute_id with =, enrolment_id with =,
    daterange(effective_from,effective_through,'[]') with &&)
);

create index students_registry on public.students(institute_id,status,name,id);
create index batches_registry on public.batches(institute_id,name,id);
create index enrolments_roster on public.enrolments(institute_id,batch_id,joined_on);
create index enrolments_history on public.enrolments(institute_id,student_id,joined_on desc);
create index enrolment_terms_plan on public.enrolment_terms(institute_id,batch_id,fee_plan_id);
create index student_status_history on public.student_status_events(institute_id,student_id,created_at desc);

-- Direct writes are denied. The owner-checked command is the only write entry point.
do $$
declare relation text;
begin
  foreach relation in array array['students','student_status_events','batches','batch_sessions',
    'fee_plans','enrolments','enrolment_terms'] loop
    execute format('alter table public.%I enable row level security',relation);
    execute format('revoke all on public.%I from public, anon, authenticated',relation);
    execute format('grant select on public.%I to authenticated',relation);
    execute format('create policy tenant_read on public.%1$I for select to authenticated using (
      institute_id in (select institute_id from public.institute_members
      where profile_id = (select auth.uid()) and role = ''administrator'' and status = ''active'')
      and (select auth.jwt() ->> ''aal'') = ''aal2'')',relation);
  end loop;
end;
$$;

-- PostgREST exposes the invoker wrapper only. The implementation checks membership before touching data.
create schema if not exists registry_private;
revoke all on schema registry_private from public, anon, authenticated;
grant usage on schema registry_private to authenticated;

create function registry_private.command(p_institute uuid,p_action text,p jsonb)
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
    if affected<>'' and (to_regclass('public.attendance') is not null or to_regclass('public.exam_participants') is not null
      or to_regclass('public.fee_invoices') is not null) then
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
    if to_regclass('public.attendance') is not null or to_regclass('public.exam_participants') is not null
      or to_regclass('public.fee_invoices') is not null then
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

revoke all on function registry_private.command(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function registry_private.command(uuid,text,jsonb) to authenticated;

create function public.registry_command(p_institute uuid,p_action text,p jsonb)
returns uuid language sql security invoker set search_path = '' as $$
  select registry_private.command(p_institute,p_action,p);
$$;
revoke all on function public.registry_command(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.registry_command(uuid,text,jsonb) to authenticated;

-- CSV writes use the same validation and locks in one database transaction.
create function public.registry_import(p_institute uuid,p_rows jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  entry jsonb;
  identity jsonb;
  payload jsonb;
  created integer := 0;
  updated integer := 0;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array'
    or jsonb_array_length(p_rows) not between 1 and 100 then
    raise exception 'Import must include between 1 and 100 students';
  end if;
  if exists(select 1 from jsonb_array_elements(p_rows) as e
    group by e->'record'->>'public_code' having count(*)>1) then
    raise exception 'Duplicate student code in import';
  end if;
  for entry in select * from jsonb_array_elements(p_rows) loop
    payload := entry->'record';
    identity := entry->'existing';
    if identity is null or identity='null'::jsonb then
      perform registry_private.command(p_institute,'student_create',payload);
      created := created+1;
    else
      if not exists(select 1 from public.students s where s.institute_id=p_institute
        and s.id=(identity->>'id')::uuid and s.public_code=payload->>'public_code') then
        raise exception 'The selected identity changed';
      end if;
      perform registry_private.command(p_institute,'student_edit',payload ||
        jsonb_build_object('id',identity->>'id','revision',identity->>'revision'));
      updated := updated+1;
    end if;
  end loop;
  return jsonb_build_object('created',created,'updated',updated);
end;
$$;

revoke all on function public.registry_import(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.registry_import(uuid,jsonb) to authenticated;

commit;

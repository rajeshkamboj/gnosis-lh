begin;

create schema attendance_private;
revoke all on schema attendance_private from public,anon,authenticated;
grant usage on schema attendance_private to authenticated;
alter table public.enrolments add unique(institute_id,id,student_id,batch_id);

create table public.attendance_date_guards (
  institute_id uuid not null references public.institutes(id),
  class_on date not null,
  primary key(institute_id,class_on)
);
create table public.attendance_registers (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  batch_id uuid not null,
  class_on date not null,
  revision integer not null default 1 check(revision>0),
  saved_by uuid not null references public.profiles(id),
  saved_at timestamptz not null default now(),
  cancelled_at timestamptz,
  cancellation_reason text,
  foreign key(institute_id,batch_id) references public.batches(institute_id,id),
  unique(institute_id,batch_id,class_on),
  unique(institute_id,id,batch_id,class_on),
  check((cancelled_at is null)=(cancellation_reason is null))
);
create table public.attendance_marks (
  institute_id uuid not null,
  register_id uuid not null,
  batch_id uuid not null,
  class_on date not null,
  student_id uuid not null,
  enrolment_id uuid not null,
  status text check(status in ('present','absent','leave')),
  updated_by uuid not null references public.profiles(id),
  updated_at timestamptz not null default now(),
  reason text check(length(reason)<=500),
  primary key(institute_id,register_id,student_id),
  foreign key(institute_id,register_id,batch_id,class_on)
    references public.attendance_registers(institute_id,id,batch_id,class_on),
  foreign key(institute_id,enrolment_id,student_id,batch_id)
    references public.enrolments(institute_id,id,student_id,batch_id)
);
create table public.holidays (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes(id),
  batch_id uuid,
  holiday_on date not null,
  title text not null check(length(btrim(title)) between 1 and 120),
  reason text not null check(length(btrim(reason)) between 1 and 500),
  published_by uuid not null references public.profiles(id),
  published_at timestamptz not null default now(),
  withdrawn_at timestamptz,
  withdrawn_by uuid references public.profiles(id),
  withdrawal_reason text check(length(btrim(withdrawal_reason)) between 1 and 500),
  foreign key(institute_id,batch_id) references public.batches(institute_id,id),
  check ((withdrawn_at is null and withdrawn_by is null and withdrawal_reason is null) or
    (withdrawn_at is not null and withdrawn_by is not null and withdrawal_reason is not null))
);
create unique index holidays_institute_active on public.holidays(institute_id,holiday_on)
  where batch_id is null and withdrawn_at is null;
create unique index holidays_batch_active on public.holidays(institute_id,batch_id,holiday_on)
  where batch_id is not null and withdrawn_at is null;
create index holidays_by_date on public.holidays(institute_id,holiday_on);
create index attendance_registers_by_date on public.attendance_registers(institute_id,class_on,batch_id);
create index attendance_marks_enrolment on public.attendance_marks(institute_id,enrolment_id,class_on);
create index attendance_marks_student on public.attendance_marks(institute_id,student_id,class_on);
create table attendance_private.commands (
  institute_id uuid not null references public.institutes(id),
  actor_id uuid not null references public.profiles(id),
  request_key uuid not null,
  operation text not null,
  payload jsonb not null,
  result jsonb not null,
  created_at timestamptz not null default now(),
  primary key(institute_id,actor_id,request_key)
);
do $$
declare tbl text;
begin
  foreach tbl in array array['attendance_registers','attendance_marks','holidays','attendance_date_guards'] loop
    execute format('alter table public.%I enable row level security',tbl);
    execute format('revoke all on public.%I from public,anon,authenticated',tbl);
    if tbl<>'attendance_date_guards' then
      execute format('grant select on public.%I to authenticated',tbl);
      execute format('create policy attendance_tenant_read on public.%I for select to authenticated using (
        (select auth.jwt()->>''aal'')=''aal2'' and institute_id in (
          select institute_id from public.institute_members where profile_id=(select auth.uid())
            and status=''active'' and role=''administrator''))',tbl);
    end if;
  end loop;
end;
$$;
create function attendance_private.member(p_tenant uuid,p_lock boolean)
returns uuid language plpgsql security invoker set search_path='' as $$
declare who uuid:=auth.uid();
begin
  if who is null or (auth.jwt()->>'aal') is distinct from 'aal2' then
    raise exception 'Verified administrator required' using errcode='42501';
  end if;
  if p_lock then
    perform 1 from public.institute_members where institute_id=p_tenant and profile_id=who
      and status='active' and role='administrator' for share;
  else
    perform 1 from public.institute_members where institute_id=p_tenant and profile_id=who
      and status='active' and role='administrator';
  end if;
  if not found then raise exception 'Verified administrator required' using errcode='42501'; end if;
  return who;
end;
$$;
create function public.attendance_context(p_tenant uuid,p_batch uuid,p_day date)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare b public.batches;
declare r public.attendance_registers;
declare h public.holidays;
declare s public.batch_sessions;
declare today date;
declare roster jsonb;
declare roster_key text;
begin
  perform attendance_private.member(p_tenant,false);
  if p_day is null or p_day not between date '1900-01-01' and date '2200-12-31' then raise exception 'Choose a valid date'; end if;
  select (statement_timestamp() at time zone timezone)::date into strict today from public.institutes where id=p_tenant;
  select * into strict b from public.batches where institute_id=p_tenant and id=p_batch;
  select * into r from public.attendance_registers where institute_id=p_tenant and batch_id=p_batch and class_on=p_day;
  select * into h from public.holidays where institute_id=p_tenant and holiday_on=p_day and withdrawn_at is null
    and (batch_id is null or batch_id=p_batch) order by batch_id nulls first limit 1;
  select * into s from public.batch_sessions where institute_id=p_tenant and batch_id=p_batch
    and weekday=extract(isodow from p_day) and p_day between effective_from and coalesce(effective_through,'infinity');
  select coalesce(jsonb_agg(jsonb_build_object('student_id',e.student_id,'enrolment_id',e.id,
        'name',st.name,'public_code',st.public_code,'status',case when h.id is null and r.cancelled_at is null then m.status end)
        order by st.name,st.id),'[]'),md5(coalesce(string_agg(e.id::text,',' order by e.id),''))
    into roster,roster_key from public.enrolments e
    join public.students st on st.institute_id=e.institute_id and st.id=e.student_id
    left join public.attendance_marks m on m.institute_id=e.institute_id and m.register_id=r.id
      and m.student_id=e.student_id and m.enrolment_id=e.id
    where e.institute_id=p_tenant and e.batch_id=p_batch and e.eligible_dates @> p_day;
  return jsonb_build_object('batch_id',b.id,'batch_name',b.name,'revision',coalesce(r.revision,0),
    'cancelled',r.cancelled_at is not null,'holiday',h.title,'roster_key',roster_key,'roster',roster,
    'scheduled',s.id is not null and p_day between b.start_date and coalesce(b.closing_date,'infinity'),
    'future',p_day>today,'starts',s.start_time,'ends',s.end_time,'saved_at',r.saved_at);
end;
$$;
create function public.attendance_holiday_context(p_tenant uuid,p_batch uuid,p_day date)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare listed jsonb;
declare h public.holidays;
declare batch_name text;
begin
  perform attendance_private.member(p_tenant,false);
  if p_day is null or p_day not between date '1900-01-01' and date '2200-12-31' then raise exception 'Choose a valid date'; end if;
  if p_batch is not null then select name into strict batch_name from public.batches where institute_id=p_tenant and id=p_batch; end if;
  select * into h from public.holidays where institute_id=p_tenant and holiday_on=p_day
    and batch_id is not distinct from p_batch and withdrawn_at is null;
  select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'batch',b.name,'revision',r.revision,
      'marked',(select count(*) from public.attendance_marks m where m.institute_id=r.institute_id
        and m.register_id=r.id and m.status is not null)) order by r.id),'[]')
    into listed from public.attendance_registers r
    join public.batches b on b.institute_id=r.institute_id and b.id=r.batch_id
    where r.institute_id=p_tenant and r.class_on=p_day and r.cancelled_at is null and (p_batch is null or r.batch_id=p_batch);
  return jsonb_build_object('registers',listed,'fingerprint',md5(listed::text),'holiday_id',h.id,'title',h.title,'batch_name',batch_name);
end;
$$;
create function attendance_private.command(p_tenant uuid,p_key uuid,p_operation text,p jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare who uuid:=attendance_private.member(p_tenant,true);
declare batch uuid:=(p->>'batch_id')::uuid;
declare day date:=(p->>'day')::date;
declare replay attendance_private.commands;
declare ctx jsonb;
declare outcome jsonb;
declare reg public.attendance_registers;
declare h public.holidays;
declare item jsonb;
declare roster_entry jsonb;
declare previous text;
declare value text;
declare changes jsonb:='[]';
declare why text:=nullif(btrim(p->>'reason'),'');
declare marked_count bigint;
begin
  if p_key is null or day is null or day not between date '1900-01-01' and date '2200-12-31'
    or length(why)>500 then raise exception 'Invalid attendance request'; end if;
  -- This lock is shared with the registry and comes before the per-date guard.
  perform pg_advisory_xact_lock(hashtextextended(p_tenant::text,4846));
  insert into public.attendance_date_guards values(p_tenant,day) on conflict do nothing;
  perform 1 from public.attendance_date_guards where institute_id=p_tenant and class_on=day for update;
  select * into replay from attendance_private.commands where institute_id=p_tenant and actor_id=who and request_key=p_key;
  if found then
    if replay.operation<>p_operation or replay.payload<>p then
      raise exception 'This attendance request key was already used with different details' using errcode='23505';
    end if;
    return replay.result;
  end if;
  case p_operation
  when 'save' then
    ctx:=public.attendance_context(p_tenant,batch,day);
    if ctx->>'holiday' is not null then raise exception 'A holiday prevents saving attendance'; end if;
    if (ctx->>'cancelled')::boolean then raise exception 'Restore the cancelled register before marking attendance'; end if;
    if not (ctx->>'scheduled')::boolean or (ctx->>'future')::boolean then raise exception 'Attendance can be saved for scheduled classes through today'; end if;
    if (p->>'revision')::int is distinct from (ctx->>'revision')::int or p->>'roster_key' is distinct from ctx->>'roster_key' then
      raise exception 'The register or eligible roster changed. Review the latest version' using errcode='40001';
    end if;
    if (ctx->>'revision')::int>0 and why is null then raise exception 'Enter a reason for editing this register'; end if;
    if p->'marks' is null or jsonb_typeof(p->'marks')<>'array' or jsonb_array_length(p->'marks') not between 1 and 1000 then
      raise exception 'Choose at least one mark';
    end if;
    if exists(select 1 from jsonb_array_elements(p->'marks') mark group by (mark->>'student_id')::uuid having count(*)>1) then raise exception 'Each student may be marked once'; end if;
    insert into public.attendance_registers(institute_id,batch_id,class_on,saved_by) values(p_tenant,batch,day,who)
      on conflict(institute_id,batch_id,class_on) do update set revision=attendance_registers.revision+1,saved_by=who,saved_at=now()
      returning * into reg;
    for item in select * from jsonb_array_elements(p->'marks') loop
      select entry into roster_entry from jsonb_array_elements(ctx->'roster') entry
        where entry->>'student_id'=item->>'student_id' and entry->>'enrolment_id'=item->>'enrolment_id';
      if roster_entry is null then raise exception 'A student is no longer eligible for this register'; end if;
      value:=item->>'status';
      if not (item ? 'status') or (value is not null and value not in ('present','absent','leave')) then raise exception 'Choose a valid attendance mark'; end if;
      previous:=roster_entry->>'status';
      if previous is not distinct from value then continue; end if;
      insert into public.attendance_marks(institute_id,register_id,batch_id,class_on,student_id,enrolment_id,status,updated_by,reason)
        values(p_tenant,reg.id,batch,day,(item->>'student_id')::uuid,(item->>'enrolment_id')::uuid,value,who,why)
        on conflict(institute_id,register_id,student_id) do update
        set status=excluded.status,enrolment_id=excluded.enrolment_id,updated_by=who,updated_at=now(),reason=excluded.reason;
      changes:=changes||jsonb_build_array(jsonb_build_object('student_id',item->>'student_id','enrolment_id',item->>'enrolment_id','from',previous,'to',value));
    end loop;
    if changes='[]' then raise exception 'There are no attendance changes to save'; end if;
    select count(*) into marked_count from public.attendance_marks where institute_id=p_tenant and register_id=reg.id and status is not null;
    outcome:=jsonb_build_object('id',reg.id,'revision',reg.revision,'marked',marked_count,'eligible',jsonb_array_length(ctx->'roster'));
    insert into public.audit_logs(institute_id,actor_id,action,entity_id,reason,change_summary)
      values(p_tenant,who,'attendance.save',reg.id,why,jsonb_build_object('day',day,'revision',reg.revision,'marks',changes));
  when 'publish_holiday' then
    if why is null or coalesce(length(btrim(p->>'title')),0) not between 1 and 120 then raise exception 'Enter a holiday name and reason'; end if;
    ctx:=public.attendance_holiday_context(p_tenant,batch,day);
    if ctx->>'holiday_id' is not null then raise exception 'A holiday already exists for this date and scope'; end if;
    if p->>'fingerprint' is distinct from ctx->>'fingerprint' then raise exception 'Registers changed. Preview the holiday again' using errcode='40001'; end if;
    if jsonb_array_length(ctx->'registers')>0 and p->>'confirm' is distinct from 'true' then raise exception 'Confirm cancellation of the affected registers'; end if;
    insert into public.holidays(institute_id,batch_id,holiday_on,title,reason,published_by)
      values(p_tenant,batch,day,btrim(p->>'title'),why,who) returning * into h;
    for reg in update public.attendance_registers set cancelled_at=now(),cancellation_reason=why,revision=revision+1,saved_by=who,saved_at=now()
      where institute_id=p_tenant and class_on=day and cancelled_at is null and (batch is null or batch_id=batch) returning * loop
      insert into public.audit_logs(institute_id,actor_id,action,entity_id,reason,change_summary)
        values(p_tenant,who,'attendance.cancel_for_holiday',reg.id,why,jsonb_build_object('holiday_id',h.id,'revision',reg.revision));
    end loop;
    outcome:=jsonb_build_object('id',h.id,'cancelled',jsonb_array_length(ctx->'registers'));
    insert into public.audit_logs(institute_id,actor_id,action,entity_id,reason,change_summary)
      values(p_tenant,who,'attendance.publish_holiday',h.id,why,jsonb_build_object('day',day,'batch_id',batch));
  when 'withdraw_holiday' then
    if why is null then raise exception 'Enter a reason for withdrawing this holiday'; end if;
    update public.holidays set withdrawn_at=now(),withdrawn_by=who,withdrawal_reason=why
      where institute_id=p_tenant and id=(p->>'holiday_id')::uuid and holiday_on=day and withdrawn_at is null returning * into h;
    if not found then raise exception 'This holiday was already changed'; end if;
    outcome:=jsonb_build_object('id',h.id);
    insert into public.audit_logs(institute_id,actor_id,action,entity_id,reason)
      values(p_tenant,who,'attendance.withdraw_holiday',h.id,why);
  when 'reopen' then
    if why is null then raise exception 'Enter a reason for reopening this register'; end if;
    ctx:=public.attendance_context(p_tenant,batch,day);
    if ctx->>'holiday' is not null then raise exception 'Withdraw the holiday before reopening the register'; end if;
    if not (ctx->>'scheduled')::boolean or (ctx->>'future')::boolean then raise exception 'This class cannot be reopened'; end if;
    update public.attendance_registers set cancelled_at=null,cancellation_reason=null,revision=revision+1,saved_by=who,saved_at=now()
      where institute_id=p_tenant and batch_id=batch and class_on=day and cancelled_at is not null and revision=(p->>'revision')::int returning * into reg;
    if not found then raise exception 'The register changed. Review the latest version' using errcode='40001'; end if;
    select coalesce(jsonb_agg(jsonb_build_object('student_id',m.student_id,'enrolment_id',m.enrolment_id,'from',m.status)),'[]')
      into changes from public.attendance_marks m where m.institute_id=p_tenant and m.register_id=reg.id and m.status is not null;
    update public.attendance_marks set status=null,updated_by=who,updated_at=now(),reason=why
      where institute_id=p_tenant and register_id=reg.id and status is not null;
    outcome:=jsonb_build_object('id',reg.id,'revision',reg.revision);
    insert into public.audit_logs(institute_id,actor_id,action,entity_id,reason,change_summary)
      values(p_tenant,who,'attendance.reopen',reg.id,why,jsonb_build_object('previous_marks',changes,'revision',reg.revision));
  else raise exception 'Unknown attendance operation';
  end case;
  insert into attendance_private.commands(institute_id,actor_id,request_key,operation,payload,result) values(p_tenant,who,p_key,p_operation,p,outcome);
  return outcome;
end;
$$;
create function public.attendance_command(p_tenant uuid,p_key uuid,p_operation text,p jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select attendance_private.command(p_tenant,p_key,p_operation,p);
$$;
create function attendance_private.preserve_marks()
returns trigger language plpgsql set search_path='' as $$
begin
  if exists(select 1 from public.attendance_marks m
    join public.attendance_registers r on r.institute_id=m.institute_id and r.id=m.register_id
    where m.institute_id=old.institute_id and m.enrolment_id=old.id and m.status is not null and r.cancelled_at is null
      and (new.cancelled or not (daterange(new.joined_on,new.closed_on,'[]') @> m.class_on))) then
    raise exception 'This enrolment change would invalidate saved attendance. Clear the affected marks first';
  end if;
  return new;
end;
$$;
create trigger attendance_preserve_enrolment before update of joined_on,closed_on,cancelled on public.enrolments
  for each row execute function attendance_private.preserve_marks();

create function attendance_private.timetable(p_tenant uuid,p_first date,p_last date,p_batch uuid)
returns table(class_on date,batch_id uuid,batch_name text,starts time,ends time,register_id uuid,
  revision integer,cancelled boolean,holiday text)
language sql stable security invoker set search_path='' as $$
  with scheduled as (
    select day.d::date as class_on,b.id as batch_id,s.start_time,s.end_time
    from generate_series(p_first::timestamp,p_last::timestamp,interval '1 day') day(d)
    join public.batch_sessions s on s.institute_id=p_tenant and s.weekday=extract(isodow from day.d)
      and day.d::date between s.effective_from and coalesce(s.effective_through,'infinity')
    join public.batches b on b.institute_id=s.institute_id and b.id=s.batch_id
      and day.d::date between b.start_date and coalesce(b.closing_date,'infinity')
    join public.institutes i on i.id=b.institute_id
    where (p_batch is null or b.id=p_batch)
      and (b.archived_at is null or day.d::date<=(b.archived_at at time zone i.timezone)::date)
  ), days as (
    select s.class_on,s.batch_id from scheduled s
    union
    select r.class_on,r.batch_id from public.attendance_registers r where r.institute_id=p_tenant
      and r.class_on between p_first and p_last and (p_batch is null or r.batch_id=p_batch)
  )
  select d.class_on,d.batch_id,b.name,s.start_time,s.end_time,r.id,r.revision,r.cancelled_at is not null,
    (select h.title from public.holidays h where h.institute_id=p_tenant and h.holiday_on=d.class_on
      and h.withdrawn_at is null and (h.batch_id is null or h.batch_id=d.batch_id)
      order by h.batch_id nulls first limit 1)
  from days d join public.batches b on b.institute_id=p_tenant and b.id=d.batch_id
  left join scheduled s on s.class_on=d.class_on and s.batch_id=d.batch_id
  left join public.attendance_registers r on r.institute_id=p_tenant and r.batch_id=d.batch_id and r.class_on=d.class_on;
$$;
create function public.attendance_month(p_tenant uuid,p_month date,p_batch uuid)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare first_day date;
declare last_day date;
declare classes jsonb;
declare closed jsonb;
begin
  perform attendance_private.member(p_tenant,false);
  if p_month is null or p_month not between date '1900-01-01' and date '2200-12-31' then raise exception 'Choose a valid month'; end if;
  first_day:=date_trunc('month',p_month)::date;
  last_day:=(first_day+interval '1 month - 1 day')::date;
  select coalesce(jsonb_agg(to_jsonb(t) order by t.class_on,t.starts,t.batch_name,t.batch_id),'[]')
    into classes from attendance_private.timetable(p_tenant,first_day,last_day,p_batch) t;
  select coalesce(jsonb_agg(jsonb_build_object('id',h.id,'day',h.holiday_on,'title',h.title,'batch_id',h.batch_id,
      'batch_name',b.name) order by h.holiday_on,h.batch_id nulls first,h.id),'[]')
    into closed from public.holidays h left join public.batches b on b.institute_id=h.institute_id and b.id=h.batch_id
    where h.institute_id=p_tenant and h.withdrawn_at is null and h.holiday_on between first_day and last_day
      and (p_batch is null or h.batch_id is null or h.batch_id=p_batch);
  return jsonb_build_object('classes',classes,'holidays',closed);
end;
$$;
create function public.attendance_report(p_tenant uuid,p_month date,p_batch uuid,p_student uuid)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare first_day date;
declare last_day date;
declare today date;
declare result jsonb;
begin
  perform attendance_private.member(p_tenant,false);
  if p_month is null or p_month not between date '1900-01-01' and date '2200-12-31'
    or (p_batch is null and p_student is null) then raise exception 'Choose a month and a batch or student'; end if;
  select (statement_timestamp() at time zone timezone)::date into strict today from public.institutes where id=p_tenant;
  first_day:=date_trunc('month',p_month)::date;
  last_day:=least((first_day+interval '1 month - 1 day')::date,today);
  select coalesce(jsonb_agg(jsonb_build_object('day',t.class_on,'batch',t.batch_name,'batch_id',t.batch_id,
    'student_id',s.id,'name',s.name,'public_code',s.public_code,'status',m.status)
    order by s.name,s.id,t.class_on,t.batch_name,t.batch_id),'[]') into result
    from attendance_private.timetable(p_tenant,first_day,last_day,p_batch) t
    join public.enrolments e on e.institute_id=p_tenant and e.batch_id=t.batch_id and e.eligible_dates @> t.class_on
      and (p_student is null or e.student_id=p_student)
    join public.students s on s.institute_id=e.institute_id and s.id=e.student_id
    left join public.attendance_marks m on m.institute_id=p_tenant and m.register_id=t.register_id
      and m.student_id=s.id and m.enrolment_id=e.id
    where t.holiday is null and not t.cancelled;
  return result;
end;
$$;
create function public.attendance_dashboard(p_tenant uuid,p_day date)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare result jsonb;
begin
  perform attendance_private.member(p_tenant,false);
  select jsonb_build_object('eligible',count(*),'marked',count(m.status),'absent',count(*) filter(where m.status='absent'))
    into result from attendance_private.timetable(p_tenant,p_day,p_day,null) t
    join public.enrolments e on e.institute_id=p_tenant and e.batch_id=t.batch_id and e.eligible_dates @> p_day
    left join public.attendance_marks m on m.institute_id=p_tenant and m.register_id=t.register_id
      and m.student_id=e.student_id and m.enrolment_id=e.id
    where t.holiday is null and not t.cancelled;
  return result;
end;
$$;
revoke all on all functions in schema attendance_private from public,anon,authenticated;
revoke all on function public.attendance_command(uuid,uuid,text,jsonb),public.attendance_context(uuid,uuid,date),
  public.attendance_holiday_context(uuid,uuid,date),public.attendance_month(uuid,date,uuid),
  public.attendance_report(uuid,date,uuid,uuid),public.attendance_dashboard(uuid,date) from public,anon,authenticated;
grant execute on function public.attendance_command(uuid,uuid,text,jsonb),public.attendance_context(uuid,uuid,date),
  public.attendance_holiday_context(uuid,uuid,date),public.attendance_month(uuid,date,uuid),
  public.attendance_report(uuid,date,uuid,uuid),public.attendance_dashboard(uuid,date) to authenticated;
grant execute on function attendance_private.member(uuid,boolean),attendance_private.command(uuid,uuid,text,jsonb),
  attendance_private.timetable(uuid,date,date,uuid) to authenticated;

commit;

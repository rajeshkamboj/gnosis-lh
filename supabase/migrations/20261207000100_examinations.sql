begin;

create schema exams_private;
revoke all on schema exams_private from public, anon, authenticated;
grant usage on schema exams_private to authenticated;

create table public.exams (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  batch_id uuid not null,
  title text not null check (length(btrim(title)) between 1 and 120),
  subject text not null check (length(btrim(subject)) between 1 and 80),
  exam_on date not null check (exam_on between '1900-01-01' and '2200-12-31'),
  description text not null default '' check (length(description)<=1000),
  mode text not null check (mode in ('full','selected')),
  max_marks integer not null check (max_marks between 1 and 1000000),
  pass_marks integer not null check (pass_marks between 0 and max_marks),
  grading_version integer not null default 1 check (grading_version=1),
  state text not null default 'draft' check (state in ('draft','frozen','marking','published')),
  revision integer not null default 1,
  publication integer not null default 0,
  unique (institute_id,id),
  unique (institute_id,id,batch_id),
  foreign key (institute_id,batch_id) references public.batches(institute_id,id)
);
create index exams_by_date on public.exams(institute_id,exam_on desc,id);
create table public.exam_participants (
  institute_id uuid not null,
  exam_id uuid not null,
  batch_id uuid not null,
  student_id uuid not null,
  enrolment_id uuid not null,
  student_name text not null,
  public_code text not null,
  primary key (institute_id,exam_id,student_id),
  foreign key (institute_id,exam_id,batch_id) references public.exams(institute_id,id,batch_id),
  foreign key (institute_id,enrolment_id,student_id,batch_id)
    references public.enrolments(institute_id,id,student_id,batch_id)
);
create index exam_participants_by_student on public.exam_participants(institute_id,student_id,exam_id);
create table public.exam_results (
  institute_id uuid not null,
  exam_id uuid not null,
  student_id uuid not null,
  status text not null check (status in ('evaluated','absent','exempted','not_evaluated')),
  marks integer,
  remarks text not null default '' check (length(remarks)<=500),
  primary key (institute_id,exam_id,student_id),
  foreign key (institute_id,exam_id,student_id)
    references public.exam_participants(institute_id,exam_id,student_id),
  check ((status='evaluated' and marks is not null and marks>=0) or (status<>'evaluated' and marks is null))
);
create table public.exam_publication_versions (
  institute_id uuid not null,
  exam_id uuid not null,
  version integer not null check (version>0),
  actor_id uuid not null references public.profiles(id),
  published_at timestamptz not null default now(),
  reason text check (length(btrim(reason)) between 1 and 500),
  snapshot jsonb not null,
  primary key (institute_id,exam_id,version),
  foreign key (institute_id,exam_id) references public.exams(institute_id,id)
);
create table exams_private.commands (
  institute_id uuid not null references public.institutes(id),
  actor_id uuid not null references public.profiles(id),
  request_key uuid not null,
  operation text not null,
  payload jsonb not null,
  result jsonb not null,
  primary key (institute_id,actor_id,request_key)
);

do $$
declare relation text;
begin
  foreach relation in array array['exams','exam_participants','exam_results','exam_publication_versions'] loop
    execute format('alter table public.%I enable row level security',relation);
    execute format('revoke all on table public.%I from public,anon,authenticated',relation);
    execute format('grant select on table public.%I to authenticated',relation);
    execute format('create policy exam_admin_read on public.%I for select to authenticated using (
      (select auth.jwt()->>''aal'')=''aal2'' and institute_id in (
        select institute_id from public.institute_members where profile_id=(select auth.uid())
        and status=''active'' and role=''administrator''))',relation);
  end loop;
end;
$$;

create function exams_private.roster(p_tenant uuid,p_batch uuid,p_day date)
returns table(student_id uuid,enrolment_id uuid,name text,public_code text)
language sql stable security invoker set search_path='' as $$
  select s.id,e.id,s.name,s.public_code
  from public.enrolments e join public.students s on s.institute_id=e.institute_id and s.id=e.student_id
  where e.institute_id=p_tenant and e.batch_id=p_batch and e.eligible_dates @> p_day
$$;

create function public.exam_roster(p_tenant uuid,p_exam uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'fingerprint',md5(coalesce(string_agg(r.enrolment_id::text,',' order by r.enrolment_id),'')),
    'eligible',coalesce(jsonb_agg(to_jsonb(r) order by r.name,r.student_id) filter(where r.student_id is not null),'[]'::jsonb))
  from public.exams e left join lateral exams_private.roster(e.institute_id,e.batch_id,e.exam_on) r on true
  where e.institute_id=p_tenant and e.id=p_exam
  group by e.id
$$;

create function exams_private.snapshot(p_exam public.exams)
returns jsonb language sql stable security invoker set search_path='' as $$
  with ranked as (
    select r.status,r.marks,r.remarks,p.student_id,p.enrolment_id,p.student_name,p.public_code,
      case when r.status='evaluated' then rank() over (order by r.marks desc nulls last) end as rank
    from public.exam_participants p join public.exam_results r using (institute_id,exam_id,student_id)
    where p.institute_id=p_exam.institute_id and p.exam_id=p_exam.id
  ), scored as (
    select *,case when status='evaluated' then round(marks::numeric*100/p_exam.max_marks,2) end as percentage,
      case when status='evaluated' then case
        when marks*100>=p_exam.max_marks*90 then 'A'
        when marks*100>=p_exam.max_marks*75 then 'B'
        when marks*100>=p_exam.max_marks*60 then 'C'
        when marks*100>=p_exam.max_marks*40 then 'D' else 'E' end end as grade,
      case when status='evaluated' then marks>=p_exam.pass_marks end as passed
    from ranked
  )
  select jsonb_build_object(
    'exam',jsonb_build_object('title',p_exam.title,'subject',p_exam.subject,'exam_on',p_exam.exam_on,
      'batch_id',p_exam.batch_id,'max_marks',p_exam.max_marks,'pass_marks',p_exam.pass_marks,
      'mode',p_exam.mode,'grading_version',p_exam.grading_version),
    'results',coalesce(jsonb_agg(to_jsonb(scored) order by student_name,student_id),'[]'::jsonb),
    'cohort',jsonb_build_object('evaluated',count(*) filter(where status='evaluated'),
      'absent',count(*) filter(where status='absent'),'exempted',count(*) filter(where status='exempted'),
      'not_evaluated',count(*) filter(where status='not_evaluated'),
      'average',round(avg(marks),2),'highest',max(marks),'lowest',min(marks)))
  from scored
$$;

create function exams_private.command(p_tenant uuid,p_key uuid,p_op text,p jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  who uuid:=auth.uid();
  ex public.exams;
  replay exams_private.commands;
  chosen uuid[];
  batch uuid;
  exam_day date;
  maximum integer;
  passing integer;
  note text:=nullif(btrim(p->>'reason'),'');
  status_value text;
  score integer;
  result jsonb;
begin
  if who is null or (auth.jwt()->>'aal') is distinct from 'aal2' then
    raise exception 'Verified administrator required' using errcode='42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_tenant::text,4846));
  perform 1 from public.institute_members where institute_id=p_tenant and profile_id=who
    and status='active' and role='administrator' for share;
  if not found then raise exception 'Verified administrator required' using errcode='42501'; end if;
  if p_key is null or p is null or jsonb_typeof(p)<>'object' or octet_length(p::text)>300000 then
    raise exception 'Invalid exam request';
  end if;
  select * into replay from exams_private.commands
    where institute_id=p_tenant and actor_id=who and request_key=p_key;
  if found then
    if replay.operation is distinct from p_op or replay.payload is distinct from p then
      raise exception 'Submit the revised form again';
    end if;
    return replay.result;
  end if;
  if p_op is distinct from 'create' then
    select * into ex from public.exams where institute_id=p_tenant and id=(p->>'exam_id')::uuid for update;
    if not found then raise exception 'Exam unavailable'; end if;
    if ex.revision is distinct from (p->>'revision')::integer then
      raise exception 'The exam changed. Reload and review the latest version' using errcode='40001';
    end if;
  end if;

  if p_op in ('create','setup') then
    if p_op='setup' and ex.state<>'draft' then raise exception 'Return the exam to draft before editing setup'; end if;
    batch:=(p->>'batch_id')::uuid;
    exam_day:=(p->>'exam_on')::date;
    maximum:=(p->>'max_marks')::integer;
    passing:=(p->>'pass_marks')::integer;
    if not exists(select 1 from public.batches b where b.institute_id=p_tenant and b.id=batch
      and exam_day between b.start_date and coalesce(b.closing_date,'infinity')) then
      raise exception 'Choose a batch running on the exam date';
    end if;
    if p_op='create' then
      insert into public.exams(institute_id,batch_id,title,subject,exam_on,description,mode,max_marks,pass_marks)
      values(p_tenant,batch,btrim(p->>'title'),btrim(p->>'subject'),exam_day,coalesce(p->>'description',''),p->>'mode',maximum,passing)
      returning * into ex;
    else
      update public.exams set batch_id=batch,title=btrim(p->>'title'),subject=btrim(p->>'subject'),
        exam_on=exam_day,description=coalesce(p->>'description',''),mode=p->>'mode',max_marks=maximum,pass_marks=passing
        where institute_id=p_tenant and id=ex.id returning * into ex;
    end if;
  elsif p_op='freeze' then
    if ex.state<>'draft' then raise exception 'Only draft rosters can be frozen'; end if;
    if not exists(select 1 from public.batches b where b.institute_id=p_tenant and b.id=ex.batch_id
      and ex.exam_on between b.start_date and coalesce(b.closing_date,'infinity')) then
      raise exception 'Choose a batch running on the exam date';
    end if;
    if (public.exam_roster(p_tenant,ex.id)->>'fingerprint') is distinct from p->>'fingerprint' then
      raise exception 'The eligible roster changed. Reload and review the selection' using errcode='40001';
    end if;
    if jsonb_typeof(p->'students') is distinct from 'array' then raise exception 'Select eligible students'; end if;
    chosen:=array(select value::uuid from jsonb_array_elements_text(p->'students'));
    if cardinality(chosen) not between 1 and 1000 or cardinality(chosen)<>(select count(distinct id) from unnest(chosen) id) then
      raise exception 'Select between 1 and 1000 distinct eligible students';
    end if;
    insert into public.exam_participants(institute_id,exam_id,batch_id,student_id,enrolment_id,student_name,public_code)
    select p_tenant,ex.id,ex.batch_id,r.student_id,r.enrolment_id,r.name,r.public_code
    from exams_private.roster(p_tenant,ex.batch_id,ex.exam_on) r where r.student_id=any(chosen);
    if cardinality(chosen)<>(select count(*) from public.exam_participants where institute_id=p_tenant and exam_id=ex.id) then
      raise exception 'Only students enrolled on the exam date can participate';
    end if;
    ex.state:='frozen';
  elsif p_op='reset' then
    if ex.state not in ('frozen','marking') or note is null or length(note)>500 or p->'confirm' is distinct from 'true'::jsonb then
      raise exception 'Confirm the draft reset and provide a reason';
    end if;
    delete from public.exam_results where institute_id=p_tenant and exam_id=ex.id;
    delete from public.exam_participants where institute_id=p_tenant and exam_id=ex.id;
    ex.state:='draft';
  elsif p_op in ('mark','correct') then
    if (p_op='mark' and ex.state not in ('frozen','marking')) or
       (p_op='correct' and (ex.state<>'published' or note is null or length(note)>500)) then
      raise exception 'Check exam state and supply a correction reason for published results';
    end if;
    status_value:=p->>'status';
    score:=(p->>'marks')::integer;
    if status_value is null or status_value not in ('evaluated','absent','exempted','not_evaluated') or
      (status_value='evaluated' and (score is null or score not between 0 and ex.max_marks)) or
      (status_value<>'evaluated' and score is not null) then raise exception 'Enter valid marks for the selected status'; end if;
    if not exists(select 1 from public.exam_participants where institute_id=p_tenant and exam_id=ex.id and student_id=(p->>'student_id')::uuid) then
      raise exception 'Results can only be entered for frozen participants';
    end if;
    insert into public.exam_results(institute_id,exam_id,student_id,status,marks,remarks)
    values(p_tenant,ex.id,(p->>'student_id')::uuid,status_value,score,coalesce(p->>'remarks',''))
    on conflict (institute_id,exam_id,student_id) do update
      set status=excluded.status,marks=excluded.marks,remarks=excluded.remarks;
    if p_op='mark' then ex.state:='marking'; end if;
  elsif p_op='publish' then
    if ex.state not in ('frozen','marking') or not exists (select 1 from public.exam_results where institute_id=p_tenant and exam_id=ex.id)
      or exists(select 1 from public.exam_participants a
        left join public.exam_results b using (institute_id,exam_id,student_id)
        where a.institute_id=p_tenant and a.exam_id=ex.id and b.student_id is null) then
      raise exception 'Record a result status for every participant before publishing';
    end if;
    if ex.exam_on>(select (statement_timestamp() at time zone timezone)::date from public.institutes where id=p_tenant) then
      raise exception 'Publish on or after the exam date';
    end if;
    ex.state:='published';
  else
    raise exception 'Unknown exam action';
  end if;

  if p_op in ('publish','correct') then
    ex.publication:=ex.publication+1;
    insert into public.exam_publication_versions(institute_id,exam_id,version,actor_id,reason,snapshot)
    values(p_tenant,ex.id,ex.publication,who,case when p_op='correct' then note end,exams_private.snapshot(ex));
  end if;
  if p_op<>'create' then
    update public.exams set state=ex.state,publication=ex.publication,revision=revision+1
      where institute_id=p_tenant and id=ex.id returning * into ex;
  end if;
  insert into public.audit_logs(institute_id,actor_id,action,entity_id,reason,change_summary)
    values(p_tenant,who,'exam.'||p_op,ex.id,note,jsonb_build_object('revision',ex.revision,'publication',ex.publication,'student_id',p->>'student_id'));
  result:=jsonb_build_object('id',ex.id,'revision',ex.revision,'publication',ex.publication);
  insert into exams_private.commands values(p_tenant,who,p_key,p_op,p,result);
  return result;
end;
$$;

create function public.exam_command(p_tenant uuid,p_key uuid,p_op text,p jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select exams_private.command(p_tenant,p_key,p_op,p)
$$;

create function public.exam_progress(p_tenant uuid,p_student uuid,p_from date,p_to date)
returns table(exam_id uuid, version integer, exam jsonb, result jsonb)
language sql stable security invoker set search_path='' as $$
  select e.id,v.version,v.snapshot->'exam',r.value - 'student_id' - 'enrolment_id' - 'rank' - 'student_name' - 'public_code'
  from public.exam_participants p
  join public.exams e on e.institute_id=p.institute_id and e.id=p.exam_id
  join public.exam_publication_versions v on v.institute_id=e.institute_id and v.exam_id=e.id and v.version=e.publication
  cross join lateral jsonb_array_elements(v.snapshot->'results') r
  where p.institute_id=p_tenant and p.student_id=p_student and e.state='published'
    and e.exam_on between p_from and p_to and (r.value->>'student_id')::uuid=p_student
  order by e.exam_on desc,e.id
$$;

create function public.exam_progress_revision(p_tenant uuid,p_student uuid,p_exam uuid,p_version integer)
returns table(exam_id uuid, version integer, exam jsonb, result jsonb)
language sql stable security invoker set search_path='' as $$
  select v.exam_id,v.version,v.snapshot->'exam',r.value - 'student_id' - 'enrolment_id' - 'rank' - 'student_name' - 'public_code'
  from public.exam_participants p
  join public.exam_publication_versions v on v.institute_id=p.institute_id and v.exam_id=p.exam_id
  cross join lateral jsonb_array_elements(v.snapshot->'results') r
  where p.institute_id=p_tenant and p.student_id=p_student and v.exam_id=p_exam and v.version=p_version
    and (r.value->>'student_id')::uuid=p_student
$$;


create function exams_private.preserve_roster()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if exists (
    select 1 from public.exam_participants p
    join public.exams e using (institute_id,batch_id)
    where p.institute_id=old.institute_id and p.enrolment_id=old.id and e.id=p.exam_id
      and (new.cancelled or e.exam_on < new.joined_on or e.exam_on > coalesce(new.closed_on,'infinity'))
  ) then
    raise exception 'This enrolment change would invalidate a frozen exam participant';
  end if;
  return new;
end;
$$;
create index exam_participants_by_enrolment on public.exam_participants(institute_id,enrolment_id,exam_id);
create trigger exams_preserve_enrolment before update of joined_on,closed_on,cancelled on public.enrolments
  for each row execute function exams_private.preserve_roster();

-- The Phase 3 command has two temporary, table-level exam gates.
-- Retain its finance checks and other behavior while the trigger checks actual participants.
do $$
declare
  command_sql text:=pg_get_functiondef('registry_private.command(uuid,text,jsonb)'::regprocedure);
  placeholder constant text:=$placeholder$ or to_regclass('public.exam_participants') is not null$placeholder$;
  revised_sql text:=replace(command_sql,placeholder,'');
begin
  if length(command_sql)-length(revised_sql)<>2*length(placeholder) then
    raise exception 'Registry command differs from the reviewed Phase 3 implementation';
  end if;
  execute revised_sql;
end;
$$;

revoke all on all tables in schema exams_private from public,anon,authenticated;
revoke all on all functions in schema exams_private from public,anon,authenticated;
revoke all on function public.exam_command(uuid,uuid,text,jsonb),public.exam_roster(uuid,uuid),
  public.exam_progress(uuid,uuid,date,date),public.exam_progress_revision(uuid,uuid,uuid,integer) from public,anon,authenticated;
grant execute on function exams_private.command(uuid,uuid,text,jsonb),exams_private.roster(uuid,uuid,date),
  public.exam_command(uuid,uuid,text,jsonb),public.exam_roster(uuid,uuid),
  public.exam_progress(uuid,uuid,date,date),public.exam_progress_revision(uuid,uuid,uuid,integer) to authenticated;

commit;


begin;

create schema communications_private;
revoke all on schema communications_private from public,anon,authenticated;
grant usage on schema communications_private to authenticated;

create table public.communication_consents (
  institute_id uuid not null,
  student_id uuid not null,
  phone text not null check(phone ~ '^\+[1-9][0-9]{7,14}$'),
  status text not null check(status in ('allowed','opted_out')),
  recorded_by uuid not null references public.profiles(id),
  recorded_at timestamptz not null default now(),
  primary key(institute_id,student_id),
  foreign key(institute_id,student_id) references public.students(institute_id,id)
);
create table public.communication_settings (
  institute_id uuid primary key references public.institutes(id),
  upi_address text not null check(upi_address ~ '^[a-zA-Z0-9._-]{2,128}@[a-zA-Z0-9.-]{2,64}$'),
  payee text not null check(length(btrim(payee)) between 1 and 80),
  verified_by uuid not null references public.profiles(id),
  verified_at timestamptz not null default now()
);
create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references public.institutes(id),
  author_id uuid not null references public.profiles(id),
  request_key uuid not null,
  kind text not null check(kind in ('fee','receipt','progress','holiday','schedule','exam','achievement','general')),
  template_version integer not null default 1,
  audience jsonb not null,
  title text not null check(length(btrim(title)) between 1 and 100),
  body text not null check(length(body)<=500),
  prepared_at timestamptz not null default now(),
  unique(institute_id,id),
  unique(institute_id,author_id,request_key)
);
create index announcements_recent on public.announcements(institute_id,prepared_at desc,id);
create table public.announcement_targets (
  institute_id uuid not null,
  announcement_id uuid not null,
  student_id uuid not null,
  group_size integer not null check(group_size between 1 and 500),
  fingerprint text not null check(fingerprint ~ '^[0-9a-f]{64}$'),
  handed_off_at timestamptz,
  confirmed_sent_at timestamptz,
  primary key(institute_id,announcement_id,student_id),
  foreign key(institute_id,announcement_id) references public.announcements(institute_id,id),
  foreign key(institute_id,student_id) references public.students(institute_id,id),
  check(confirmed_sent_at is null or handed_off_at is not null)
);
create table public.notifications (
  institute_id uuid not null references public.institutes(id),
  profile_id uuid not null references public.profiles(id),
  event_key text not null check(length(event_key) between 1 and 160),
  read_at timestamptz not null default now(),
  primary key(institute_id,profile_id,event_key),
  foreign key(institute_id,profile_id) references public.institute_members(institute_id,profile_id)
);

do $$
declare relation text;
begin
  foreach relation in array array['communication_consents','communication_settings','announcements','announcement_targets','notifications'] loop
    execute format('alter table public.%I enable row level security',relation);
    execute format('revoke all on table public.%I from public,anon,authenticated',relation);
    execute format('grant select on table public.%I to authenticated',relation);
    execute format('create policy communications_admin_read on public.%I for select to authenticated using (
      (select auth.jwt()->>''aal'')=''aal2'' and institute_id in (
        select institute_id from public.institute_members where profile_id=(select auth.uid())
        and status=''active'' and role=''administrator''))',relation);
  end loop;
  create policy notification_owner on public.notifications as restrictive for select to authenticated
    using(profile_id=(select auth.uid()));
end;
$$;

create function public.communication_preview(p_tenant uuid,p_kind text,p_scope text,p_students uuid[],p_batch uuid,p_source uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  with local as (
    select (statement_timestamp() at time zone i.timezone)::date as today
    from public.institutes i where i.id=p_tenant
  ), candidates as materialized (
    select s.id,s.name,s.public_code,s.whatsapp,s.archived_at,s.status
    from public.students s cross join local l
    where s.institute_id=p_tenant and (
      (p_scope in ('student','selected') and s.id=any(p_students)) or
      (p_scope in ('active','dues','batch') and s.status='active' and s.archived_at is null and
        (p_scope<>'batch' or exists(select 1 from public.enrolments e where e.institute_id=p_tenant
          and e.student_id=s.id and e.batch_id=p_batch and e.eligible_dates @> l.today)))
    )
    order by s.name,s.id limit 501
  ), details as (
    select s.*, co.status as consent,co.phone as consent_phone,co.recorded_at,
      case p_kind
        when 'fee' then (select jsonb_build_object('total',sum(v.due_paise),
          'items',jsonb_agg(jsonb_build_object('invoice',v.invoice_number,'due',v.due_on,'paise',v.due_paise,
            'batch',b.name,'month',lower(bc.service_days)) order by v.due_on,v.invoice_number))
          from public.finance_invoice_balances v
          join public.enrolments e on e.institute_id=v.institute_id and e.id=v.enrolment_id
          join public.batches b on b.institute_id=e.institute_id and b.id=e.batch_id
          join public.billing_cycles bc on bc.institute_id=v.institute_id and bc.id=v.cycle_id
          where v.institute_id=p_tenant and v.student_id=s.id and v.due_paise>0 having count(*)>0)
        when 'receipt' then (select jsonb_build_object('number',v.receipt_number,'day',v.cash_on,'paise',v.amount_paise)
          from public.finance_payment_balances v where v.institute_id=p_tenant and v.student_id=s.id and v.id=p_source and v.corrected_paise=0)
        when 'progress' then (select jsonb_build_object('details',r.exam,'result',r.result,'version',r.version)
          from public.exam_progress(p_tenant,s.id,'1900-01-01',l.today) r limit 1)
        else '{}'::jsonb end as detail
    from candidates s cross join local l left join public.communication_consents co
      on co.institute_id=p_tenant and co.student_id=s.id
  ), reviewed as (
    select d.*,case when whatsapp !~ '^\+[1-9][0-9]{7,14}$' then 'Invalid number'
      when consent='opted_out' then 'Opted out'
      when consent is distinct from 'allowed' or consent_phone is distinct from whatsapp then 'Consent unconfirmed for this number'
      when p_kind='fee' and detail is null then 'No outstanding balance'
      when p_kind='receipt' and detail is null then 'Receipt unavailable or corrected'
      when p_kind='progress' and detail is null then 'No published progress'
      else null end as skip,
      case when p_kind in ('fee','receipt','progress') then id::text else whatsapp end as group_key
    from details d where p_scope<>'dues' or (p_kind='fee' and detail is not null)
  ), allowed as (
    select group_key,min(id::text)::uuid as student_id, min(whatsapp) as phone,
      jsonb_agg(jsonb_build_object('id',id,'name',name,'detail',detail,'consent_at',recorded_at) order by id) as members
    from reviewed where skip is null group by group_key
  ), payee as (
    select jsonb_build_object('upi',upi_address,'name',payee,'verified_at',verified_at) as data
    from public.communication_settings where institute_id=p_tenant and p_kind='fee'
  )
  select jsonb_build_object(
    'limited',(select count(*)>500 from candidates),
    'recipients',coalesce((select jsonb_agg(jsonb_build_object('student_id',student_id,'phone',phone,
      'members',members,'payment',(select data from payee),
      'fingerprint',encode(sha256(convert_to(jsonb_build_array(p_kind,phone,members,(select data from payee))::text,'UTF8')),'hex'))
      order by student_id) from allowed),'[]'::jsonb),
    'skipped',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'reason',skip) order by name,id)
      from reviewed where skip is not null),'[]'::jsonb)
  )
$$;

create function public.communication_inbox(p_tenant uuid)
returns table(event_key text,kind text,title text,day date,read_at timestamptz)
language sql stable security invoker set search_path='' as $$
  with local as (
    select (statement_timestamp() at time zone timezone)::date today from public.institutes where id=p_tenant
  ), upcoming as (
    select 'holiday:'||h.id::text as key,'holiday' as kind,h.title,h.holiday_on as day
    from public.holidays h cross join local l where h.institute_id=p_tenant and h.withdrawn_at is null and h.holiday_on between l.today and l.today+7
    union all
    select 'exam:'||e.id::text,'exam',e.title,e.exam_on from public.exams e cross join local l
    where e.institute_id=p_tenant and e.state<>'draft' and e.exam_on between l.today and l.today+7
    union all
    select 'birthday:'||s.id::text||':'||d.day::text,'birthday',s.name,d.day
    from public.students s cross join local l cross join lateral (
      select l.today+n as day from generate_series(0,7) n
    ) d
    where s.institute_id=p_tenant and s.status='active' and s.archived_at is null
      and to_char(s.birth_date,'MM-DD')=to_char(d.day,'MM-DD')
    union all
    select 'handoff:'||a.id::text,'handoff',a.title,(a.prepared_at at time zone i.timezone)::date
    from public.announcements a join public.institutes i on i.id=a.institute_id
    join public.announcement_targets t on t.institute_id=a.institute_id and t.announcement_id=a.id
    cross join local l
    where a.institute_id=p_tenant and a.author_id=(select auth.uid()) and t.handed_off_at is not null
      and a.prepared_at>(l.today-30)::timestamp at time zone i.timezone
  )
  select u.key,u.kind,u.title,u.day,n.read_at from upcoming u
  left join public.notifications n on n.institute_id=p_tenant and n.profile_id=(select auth.uid()) and n.event_key=u.key
  order by n.read_at is not null,u.day,u.key limit 200
$$;

create function communications_private.command(p_tenant uuid,p_op text,p jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  who uuid:=auth.uid();
  a public.announcements;
  t public.announcement_targets;
  sid uuid;
  live_phone text;
  request_id uuid;
  audience jsonb;
  review jsonb;
  target jsonb;
  kind text;
begin
  if who is null or (auth.jwt()->>'aal') is distinct from 'aal2' then
    raise exception 'Verified administrator required' using errcode='42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_tenant::text,4846));
  perform 1 from public.institute_members where institute_id=p_tenant and profile_id=who
    and status='active' and role='administrator' for share;
  if not found then raise exception 'Verified administrator required' using errcode='42501'; end if;
  if p is null or jsonb_typeof(p)<>'object' or octet_length(p::text)>30000 then raise exception 'Invalid communication request'; end if;
  if p_op='consent' then
    sid:=(p->>'student_id')::uuid;
    select whatsapp into live_phone from public.students where institute_id=p_tenant and id=sid;
    if live_phone is null or live_phone is distinct from p->>'phone' then raise exception 'The guardian number changed. Reload before recording consent'; end if;
    if p->'confirm' is distinct from 'true'::jsonb then raise exception 'Confirm the recorded guardian decision'; end if;
    insert into public.communication_consents(institute_id,student_id,phone,status,recorded_by)
    values(p_tenant,sid,live_phone,p->>'status',who)
    on conflict(institute_id,student_id) do update set phone=excluded.phone,status=excluded.status,recorded_by=who,recorded_at=now();
    insert into public.audit_logs(institute_id,actor_id,action,entity_id,change_summary)
    values(p_tenant,who,'communications.consent',sid,jsonb_build_object('status',p->>'status'));
    return '{"recorded":true}'::jsonb;
  elsif p_op='payee' then
    if p->'confirm' is distinct from 'true'::jsonb then raise exception 'Confirm the UPI payee before saving'; end if;
    if p->'clear'='true'::jsonb then
      delete from public.communication_settings where institute_id=p_tenant;
    else
      insert into public.communication_settings(institute_id,upi_address,payee,verified_by)
      values(p_tenant,btrim(p->>'upi'),btrim(p->>'name'),who)
      on conflict(institute_id) do update set upi_address=excluded.upi_address,payee=excluded.payee,verified_by=who,verified_at=now();
    end if;
    insert into public.audit_logs(institute_id,actor_id,action,entity_id)
      values(p_tenant,who,'communications.payee',p_tenant);
    return '{"saved":true}'::jsonb;
  elsif p_op='read' then
    if not exists(select 1 from public.communication_inbox(p_tenant) n where n.event_key=p->>'event') then
      raise exception 'Notification unavailable';
    end if;
    insert into public.notifications(institute_id,profile_id,event_key) values(p_tenant,who,p->>'event') on conflict do nothing;
    return '{"read":true}'::jsonb;
  elsif p_op='prepare' then
    request_id:=(p->>'key')::uuid;
    audience:=p->'audience';
    sid:=(p->>'student_id')::uuid;
    kind:=p->>'kind';
    if request_id is null or kind is null or kind not in ('fee','receipt','progress','holiday','schedule','exam','achievement','general')
      or audience is null or jsonb_typeof(audience->'students') is distinct from 'array'
      or jsonb_array_length(audience->'students')>500 then raise exception 'Invalid communication request'; end if;
  elsif p_op in ('refresh','handoff','sent') then
    select * into a from public.announcements where institute_id=p_tenant and author_id=who and id=(p->>'id')::uuid;
    if not found then raise exception 'Prepared message unavailable'; end if;
    select * into strict t from public.announcement_targets where institute_id=p_tenant and announcement_id=a.id;
    audience:=a.audience;
    sid:=t.student_id;
    kind:=a.kind;
  else
    raise exception 'Unknown communication action';
  end if;

  review:=public.communication_preview(p_tenant,kind,audience->>'scope',
    array(select value::uuid from jsonb_array_elements_text(audience->'students')),
    (audience->>'batch')::uuid,(audience->>'source')::uuid);
  select value into target from jsonb_array_elements(review->'recipients') where (value->>'student_id')::uuid=sid;
  if (review->>'limited')::boolean or target is null or (target->>'fingerprint') is distinct from
    (case when p_op='prepare' then p->>'fingerprint' else t.fingerprint end) then
    raise exception 'Recipient, consent or source data changed. Review a fresh preview';
  end if;

  if p_op='prepare' then
    insert into public.announcements(institute_id,author_id,request_key,kind,audience,title,body)
      values(p_tenant,who,request_id,kind,audience,btrim(p->>'title'),coalesce(btrim(p->>'body'),''))
      on conflict(institute_id,author_id,request_key) do nothing returning * into a;
    if found then
      insert into public.announcement_targets(institute_id,announcement_id,student_id,group_size,fingerprint)
        values(p_tenant,a.id,sid,jsonb_array_length(target->'members'),target->>'fingerprint');
      insert into public.audit_logs(institute_id,actor_id,action,entity_id,change_summary)
        values(p_tenant,who,'communications.prepared',a.id,jsonb_build_object('kind',kind));
    else
      select * into strict a from public.announcements where institute_id=p_tenant and author_id=who and request_key=request_id;
      if a.kind is distinct from kind or a.audience is distinct from audience or a.title is distinct from btrim(p->>'title') or
        a.body is distinct from coalesce(btrim(p->>'body'),'') or not exists(select 1 from public.announcement_targets r
        where r.institute_id=p_tenant and r.announcement_id=a.id and r.student_id=sid and r.fingerprint=target->>'fingerprint') then
        raise exception 'Submit the updated preview again';
      end if;
    end if;
  elsif p_op='handoff' then
    update public.announcement_targets set handed_off_at=now() where institute_id=p_tenant and announcement_id=a.id and handed_off_at is null returning * into t;
    if found then insert into public.audit_logs(institute_id,actor_id,action,entity_id) values(p_tenant,who,'communications.handed_off',a.id); end if;
  elsif p_op='sent' then
    if t.handed_off_at is null then raise exception 'Record handoff before confirming that you sent the message'; end if;
    update public.announcement_targets set confirmed_sent_at=now() where institute_id=p_tenant and announcement_id=a.id and confirmed_sent_at is null returning * into t;
    if found then insert into public.audit_logs(institute_id,actor_id,action,entity_id) values(p_tenant,who,'communications.confirmed_sent',a.id); end if;
  end if;
  return jsonb_build_object('id',a.id,'target',target,'kind',a.kind,'title',a.title,'body',a.body);
end;
$$;

create function public.communication_command(p_tenant uuid,p_op text,p jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select communications_private.command(p_tenant,p_op,p)
$$;

revoke all on all functions in schema communications_private from public,anon,authenticated;
revoke all on function public.communication_preview(uuid,text,text,uuid[],uuid,uuid),public.communication_inbox(uuid),
  public.communication_command(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function communications_private.command(uuid,text,jsonb),public.communication_command(uuid,text,jsonb),
  public.communication_preview(uuid,text,text,uuid[],uuid,uuid),public.communication_inbox(uuid) to authenticated;

commit;


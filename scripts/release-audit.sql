\set ON_ERROR_STOP on

-- This file is run against the synthetic database and its restored copy.
begin read only;

do $$
declare
  expected text[] := array[
    'attendance_command', 'attendance_context', 'attendance_dashboard',
    'attendance_holiday_context', 'attendance_month', 'attendance_report',
    'communication_command', 'communication_inbox', 'communication_preview',
    'exam_command', 'exam_progress', 'exam_progress_revision', 'exam_roster',
    'finance_command', 'finance_dashboard', 'finance_quote', 'finance_totals',
    'financial_report', 'operating_expense_command', 'registry_command', 'registry_import'
  ];
  actual text[];
begin
  if exists (select 1 from pg_class where relnamespace = 'public'::regnamespace
      and relkind in ('r', 'p') and not relrowsecurity) then
    raise exception 'A public table is missing RLS';
  end if;

  if exists (select 1 from pg_class where relnamespace = 'public'::regnamespace
      and relkind = 'v' and not coalesce(reloptions @> array['security_invoker=true'], false)) then
    raise exception 'A public view is missing security_invoker';
  end if;

  if exists (select 1 from pg_class where relnamespace = 'public'::regnamespace
      and relkind in ('r', 'p', 'v', 'm') and (
        has_table_privilege('anon', oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE') or
        has_table_privilege('authenticated', oid, 'INSERT, UPDATE, DELETE, TRUNCATE'))) then
    raise exception 'A public relation allows unauthorized direct access';
  end if;

  if exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and
      (has_function_privilege('anon', oid, 'EXECUTE') or
      (prosecdef and has_function_privilege('authenticated', oid, 'EXECUTE')))) then
    raise exception 'An anonymous or elevated public RPC is callable by a client';
  end if;

  select array_agg(proname::text order by proname) into actual
    from pg_proc where pronamespace = 'public'::regnamespace
    and has_function_privilege('authenticated', oid, 'EXECUTE');

  if actual is distinct from expected then
    raise exception 'The authenticated RPC allowlist changed. Review the intended API surface.';
  end if;

  if not exists (select 1 from public.payments) or not exists (select 1 from public.journal_entries) then
    raise exception 'The restore rehearsal requires a synthetic posted payment and journal';
  end if;

  if exists (
    select 1 from public.journal_entries j left join public.journal_lines l
      on (l.institute_id, l.journal_id, l.currency) = (j.institute_id, j.id, j.currency)
    group by j.id
    having count(l.id) < 2 or sum(l.debit_paise) is distinct from sum(l.credit_paise)
  ) then
    raise exception 'A journal is empty, incomplete or unbalanced';
  end if;

  if exists (
    select 1 from public.journal_lines l left join public.journal_entries j
      on (l.institute_id, l.journal_id, l.currency) = (j.institute_id, j.id, j.currency)
    where j.id is null
  ) then
    raise exception 'A journal line has no matching tenant and currency';
  end if;
end;
$$;

-- Identical counts and digests before/after restore. The evidence contains synthetic aggregates.
select jsonb_build_object(
  'institutes', (select count(*) from public.institutes),
  'memberships', (select count(*) from public.institute_members),
  'students', (select count(*) from public.students),
  'enrolments', (select count(*) from public.enrolments),
  'registers', (select count(*) from public.attendance_registers),
  'exams', (select count(*) from public.exams),
  'authenticated_users', (select count(*) from auth.users),
  'payments', (select count(*) from public.payments),
  'payment_digest', (select md5(string_agg(to_jsonb(p)::text, E'\n' order by id)) from public.payments p),
  'journal_entries', (select count(*) from public.journal_entries),
  'journal_lines', (select count(*) from public.journal_lines),
  'journal_digest', (select md5(string_agg(to_jsonb(l)::text, E'\n' order by id)) from public.journal_lines l),
  'debit_paise', (select sum(debit_paise) from public.journal_lines),
  'credit_paise', (select sum(credit_paise) from public.journal_lines)
);
rollback;

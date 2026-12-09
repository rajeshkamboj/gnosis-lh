import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { BookOpen, CalendarDays } from 'lucide-react';
import {
  DashboardActions,
  DashboardActivity,
  DashboardBars,
  DashboardMetrics,
  DashboardMetricsLoading,
  PanelHeading,
} from '@/components/dashboard';
import { DaySchedule } from '@/components/attendance/day-schedule';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/workspace-states';
import { PageHeading } from '@/components/page-heading';
import { requireWorkspace } from '@/lib/auth/session';
import { registry, rupees } from '@/lib/registry/data';
import { formatMonth, monthShift, todaySchema } from '@/lib/attendance/model';
import { daySchedule } from '@/lib/attendance/today';
import { report, reportFilters } from '@/lib/reporting/data';
import { workspaceDate } from '@/lib/workspace-date';

export const metadata: Metadata = { title: 'Dashboard' };

const activityLabels: Record<string, string> = {
  'registry.student_create': 'Student added',
  'registry.batch_create': 'Batch created',
  'attendance.save': 'Attendance saved',
  'finance.payment': 'Payment confirmed',
  'exam.publish': 'Exam results published',
  'communications.handed_off': 'Notice handed off',
};

function LoadingPanel({ label }: { label: string }) {
  return (
    <Card>
      <p role="status" className="text-sm text-muted-foreground">
        Loading {label}…
      </p>
    </Card>
  );
}

export default async function Dashboard() {
  const ctx = await registry();
  return (
    <div className="space-y-5">
      <PageHeading title="Dashboard" subtitle={workspaceDate(ctx.today)} />
      <section className="relative isolate overflow-hidden rounded-2xl border border-border bg-workspace-hero px-5 py-5 sm:px-7 sm:py-7">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-y-0 right-0 hidden w-1/3 items-center justify-center sm:flex"
        >
          <div className="absolute size-40 rounded-full border border-primary/15" />
          <div className="absolute size-28 rounded-full border border-primary/25" />
          <BookOpen size={42} strokeWidth={1.25} className="text-primary/65" />
        </div>
        <div className="relative max-w-xl">
          <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">Today at Gnosis</h2>
          <p className="mt-2 max-w-sm text-sm text-muted-foreground">
            Open your next register or check collections for the month.
          </p>
        </div>
      </section>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Suspense fallback={<LoadingPanel label="today’s classes" />}>
          <Schedule ctx={ctx} />
        </Suspense>
        <DashboardActions />
      </div>
      <Suspense fallback={<DashboardMetricsLoading />}>
        <Totals ctx={ctx} />
      </Suspense>
      <div className="grid gap-4 md:grid-cols-2">
        <Suspense fallback={<LoadingPanel label="collections" />}>
          <CashTrend ctx={ctx} />
        </Suspense>
        <Suspense fallback={<LoadingPanel label="students by grade" />}>
          <GradeBreakdown ctx={ctx} />
        </Suspense>
        <Suspense fallback={<LoadingPanel label="recent activity" />}>
          <Activity ctx={ctx} />
        </Suspense>
        <Suspense fallback={<LoadingPanel label="upcoming holidays" />}>
          <Holidays ctx={ctx} />
        </Suspense>
      </div>
    </div>
  );
}

type Context = Awaited<ReturnType<typeof registry>>;

async function Totals({ ctx: { db, id, today } }: { ctx: Context }) {
  const [students, batches, finance, attendance] = await Promise.all([
    db
      .from('students')
      .select('id', { count: 'exact', head: true })
      .eq('institute_id', id)
      .eq('status', 'active')
      .is('archived_at', null),
    db
      .from('batches')
      .select('id', { count: 'exact', head: true })
      .eq('institute_id', id)
      .is('archived_at', null)
      .lte('start_date', today)
      .or('closing_date.is.null,closing_date.gte.' + today),
    db.rpc('finance_dashboard', {
      p_tenant: id,
      p_month_start: today.slice(0, 7) + '-01',
      p_today: today,
    }),
    db.rpc('attendance_dashboard', { p_tenant: id, p_day: today }),
  ]);
  const parsed = todaySchema.safeParse(attendance.data);
  const daily = !attendance.error && parsed.success ? parsed.data : null;
  const attendanceNote = daily
    ? daily.eligible
      ? daily.eligible - daily.marked + ' unmarked · ' + daily.absent + ' absent'
      : 'No eligible scheduled classes'
    : 'Attendance data unavailable';
  return (
    <DashboardMetrics
      values={[
        students.error ? null : students.count,
        batches.error ? null : batches.count,
        finance.error || !finance.data ? null : rupees(Number(finance.data.collected_paise)),
        finance.error || !finance.data ? null : rupees(Number(finance.data.due_paise)),
        daily?.eligible ? daily.marked + ' / ' + daily.eligible : null,
      ]}
      attendanceNote={attendanceNote}
      month={formatMonth(today.slice(0, 7))}
    />
  );
}

async function Schedule({ ctx }: { ctx: Context }) {
  return (
    <DaySchedule day={ctx.today} today={ctx.today} classes={await daySchedule(ctx, ctx.today)} />
  );
}

async function GradeBreakdown({ ctx }: { ctx: Context }) {
  const { data, count, error } = await ctx.db
    .from('students')
    .select('grade', { count: 'exact' })
    .eq('institute_id', ctx.id)
    .eq('status', 'active')
    .is('archived_at', null)
    .limit(500);
  const groups = new Map<number, number>();
  for (const { grade } of data ?? []) groups.set(grade, (groups.get(grade) ?? 0) + 1);
  const items =
    error || !data || count !== data.length
      ? null
      : [...groups]
          .sort(([a], [b]) => a - b)
          .map(([grade, value]) => ({ label: 'Grade ' + grade, value, formatted: String(value) }));
  return (
    <DashboardBars
      title="Students by grade"
      href="/students"
      link="View students"
      items={items}
      empty="No active students yet"
    />
  );
}

async function CashTrend({ ctx }: { ctx: Context }) {
  const filters = reportFilters(
    {
      basis: 'cash',
      grain: 'month',
      from: monthShift(ctx.today.slice(0, 7), -2) + '-01',
      to: ctx.today,
    },
    ctx.today,
  );
  const data = filters ? await report(ctx, filters, 0, 1).catch(() => null) : null;
  const periods = data?.summary?.periods;
  return (
    <DashboardBars
      title="Net collections · last 3 months"
      href="/reports/finance?basis=cash"
      link="View report"
      items={
        data
          ? [...(periods ?? [])].reverse().map(({ label, amount_paise }) => ({
              label: /^\d{4}-\d{2}$/.test(label) ? formatMonth(label) : label,
              value: amount_paise,
              formatted: rupees(amount_paise),
            }))
          : null
      }
      empty="No revenue data available"
    />
  );
}

async function Activity({ ctx: { db, id } }: { ctx: Context }) {
  const { data, error } = await db
    .from('audit_logs')
    .select('id,action,created_at')
    .eq('institute_id', id)
    .in('action', Object.keys(activityLabels))
    .order('created_at', { ascending: false })
    .limit(4);
  const date = new Intl.DateTimeFormat('en-IN', {
    month: 'short',
    day: 'numeric',
    timeZone: (await ctxTimezone()).timeZone,
  });
  return (
    <DashboardActivity
      items={
        error || !data
          ? null
          : data.map((row) => ({
              id: row.id,
              title: activityLabels[row.action],
              date: date.format(new Date(row.created_at)),
            }))
      }
    />
  );
}

async function ctxTimezone() {
  const { institute } = await requireWorkspace();
  return { timeZone: institute.timezone };
}

async function Holidays({ ctx: { db, id, today } }: { ctx: Context }) {
  const { data, error } = await db
    .from('holidays')
    .select('id,title,holiday_on')
    .eq('institute_id', id)
    .gte('holiday_on', today)
    .is('withdrawn_at', null)
    .order('holiday_on')
    .order('id')
    .limit(4);
  return (
    <Card>
      <PanelHeading title="Upcoming holidays" href="/calendar" link="View calendar" />
      {data?.length ? (
        <ul className="divide-y divide-border text-sm">
          {data.map((item) => (
            <li key={item.id} className="flex justify-between gap-3 py-2.5">
              <span className="flex items-center gap-2">
                <CalendarDays size={15} className="shrink-0 text-primary" aria-hidden />
                {item.title}
              </span>
              <span className="shrink-0 text-muted-foreground">
                {workspaceDate(item.holiday_on)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState title={error ? 'Holiday calendar unavailable' : 'No upcoming holidays'} />
      )}
    </Card>
  );
}

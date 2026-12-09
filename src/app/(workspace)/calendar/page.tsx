import Link from 'next/link';
import { CalendarDays, ChevronLeft, ChevronRight, Clock3 } from 'lucide-react';
import { PageHeading } from '@/components/page-heading';
import { Card } from '@/components/ui/card';
import { StatusPill } from '@/components/ui/workspace-states';
import { workspaceDate } from '@/lib/workspace-date';
import { Button } from '@/components/ui/button';
import { AttendanceNav, AttendanceUnavailable, ScopeFilter } from '@/components/attendance/shared';
import { param, type SearchParams } from '@/lib/registry/data';
import {
  attendanceWorkspace,
  missingAttendance,
  parseDay,
  parseMonth,
  uuid,
} from '@/lib/attendance/queries';
import { formatMonth, monthDays, monthSchema, monthShift } from '@/lib/attendance/model';

import { calendarExams } from '@/lib/exams/data';

export const metadata = { title: 'Attendance calendar' };
const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function makeTodayLink(today: string, batch: string | null, view: string) {
  return (
    '/calendar?' +
    new URLSearchParams({
      month: today.slice(0, 7),
      day: today,
      ...(batch ? { batch } : {}),
      ...(view ? { view } : {}),
    })
  );
}

export default async function Calendar({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const [ctx, params] = await Promise.all([attendanceWorkspace(), searchParams]);
  const { id, db, today, batches } = ctx;
  const month = parseMonth(params, today);
  const { offset, days } = monthDays(month);
  const requested = parseDay(params, 'day', today);
  const day = requested.startsWith(month) ? requested : days[0];
  const batch = uuid(param(params, 'batch'));
  const view = param(params, 'view');
  const todayHref = makeTodayLink(today, batch, view);
  const makeUrl = (overrides: Record<string, string> = {}) =>
    '/calendar?' +
    new URLSearchParams({
      month,
      ...(batch ? { batch } : {}),
      ...(view ? { view } : {}),
      ...overrides,
    });
  const [query, exams] = await Promise.all([
    db.rpc('attendance_month', {
      p_tenant: id,
      p_month: days[0],
      p_batch: batch,
    }),
    calendarExams(ctx, days[0], days[days.length - 1], batch),
  ]);
  const parsed = monthSchema.safeParse(query.data);
  const headings = (
    <>
      <PageHeading
        title="Attendance calendar"
        subtitle="Review recurring classes, register state and holidays."
        actions={
          <Button asChild>
            <Link
              href={
                '/calendar/holidays?' + new URLSearchParams({ day, ...(batch ? { batch } : {}) })
              }
            >
              Manage holidays
            </Link>
          </Button>
        }
      />
      <AttendanceNav active="calendar" />
    </>
  );
  if (missingAttendance(query.error))
    return (
      <div className="space-y-4">
        {headings}
        <AttendanceUnavailable />
      </div>
    );
  if (query.error || !parsed.success) throw new Error('Attendance calendar is unavailable');
  const { classes, holidays } = parsed.data;
  const classRows = new Map(
    days.map((date) => [date, classes.filter((row) => row.class_on === date)]),
  );
  const holidayRows = new Map(
    days.map((date) => [date, holidays.filter((row) => row.day === date)]),
  );
  const examRows = new Map(days.map((date) => [date, exams.filter((e) => e.exam_on === date)]));
  const selectedClasses = classRows.get(day) ?? [];
  const selectedHolidays = holidayRows.get(day) ?? [];
  const agendaDays = days.filter(
    (date) =>
      classRows.get(date)?.length || holidayRows.get(date)?.length || examRows.get(date)?.length,
  );
  const eventCards = (date: string) => (
    <ul className="divide-y divide-border">
      {holidayRows.get(date)?.map((event) => (
        <li key={event.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm">
          <div>
            <strong>{event.title}</strong>
            <p className="text-muted-foreground">{event.batch_name ?? 'Institute-wide'}</p>
          </div>
          <StatusPill tone="warning">Holiday</StatusPill>
        </li>
      ))}
      {examRows.get(date)?.map((exam) => (
        <li key={exam.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm">
          <div>
            <Link href={'/exams/' + exam.id} className="font-semibold text-primary">
              {exam.title}
            </Link>
            <p className="text-muted-foreground">
              {exam.subject} · {batches.find((batch) => batch.id === exam.batch_id)?.name}
            </p>
          </div>
          <StatusPill tone="learning">Exam</StatusPill>
        </li>
      ))}
      {classRows.get(date)?.map((row) => (
        <li
          key={row.batch_id}
          className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
        >
          <div>
            <strong>{row.batch_name}</strong>
            <p className="mt-1 flex items-center gap-1 text-muted-foreground">
              <Clock3 size={14} aria-hidden />
              {row.starts
                ? row.starts.slice(0, 5) + '–' + row.ends?.slice(0, 5)
                : 'Historical register'}
              {' · ' +
                (row.holiday
                  ? 'Holiday'
                  : row.cancelled
                    ? 'Cancelled'
                    : row.register_id
                      ? 'Register saved'
                      : date <= today
                        ? 'Unmarked'
                        : 'Scheduled')}
            </p>
          </div>
          {!row.holiday && date <= today && (
            <Button variant="outline" asChild>
              <Link href={'/attendance?' + new URLSearchParams({ batch: row.batch_id, day: date })}>
                Open register
              </Link>
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
  return (
    <div className="space-y-4">
      {headings}
      <ScopeFilter
        batches={batches}
        batch={batch}
        date={month}
        mode="month"
        hidden={view ? { view } : {}}
        submit="View calendar"
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button asChild variant="outline">
            <Link aria-label="Previous month" href={makeUrl({ month: monthShift(month, -1) })}>
              <ChevronLeft size={16} />
            </Link>
          </Button>
          <h2 className="text-lg font-bold">{formatMonth(month)}</h2>
          <Button asChild variant="outline">
            <Link aria-label="Next month" href={makeUrl({ month: monthShift(month, 1) })}>
              <ChevronRight size={16} />
            </Link>
          </Button>
        </div>
        <div className="flex flex-wrap gap-2" aria-label="Calendar view">
          <Button asChild variant="outline">
            <Link href={todayHref}>Today</Link>
          </Button>
          <Button asChild variant={view === 'month' ? 'default' : 'outline'}>
            <Link
              href={makeUrl({ view: 'month', day })}
              aria-current={view === 'month' ? 'page' : undefined}
            >
              Month
            </Link>
          </Button>
          <Button asChild variant={view === 'agenda' ? 'default' : 'outline'}>
            <Link
              href={makeUrl({ view: 'agenda', day })}
              aria-current={view === 'agenda' ? 'page' : undefined}
            >
              Agenda
            </Link>
          </Button>
        </div>
      </div>

      {view !== 'agenda' && (
        <div
          className={
            'grid gap-4 xl:grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)] ' +
            (view === 'month' ? '' : 'max-md:hidden')
          }
        >
          <Card className="overflow-hidden p-0">
            <div className="grid grid-cols-7 bg-inset">
              {weekdays.map((name) => (
                <div key={name} className="min-w-0 p-1.5 text-center text-xs font-bold sm:p-2">
                  {name}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-px bg-border">
              {Array.from({ length: offset }, (_, i) => (
                <div key={'offset' + i} className="bg-card" aria-hidden />
              ))}
              {days.map((date) => {
                const lessonCount = classRows.get(date)?.length ?? 0;
                const holidayCount = holidayRows.get(date)?.length ?? 0;
                const examCount = examRows.get(date)?.length ?? 0;
                return (
                  <Link
                    key={date}
                    href={makeUrl({ day: date })}
                    aria-current={date === day ? 'date' : undefined}
                    aria-label={
                      date +
                      ', ' +
                      lessonCount +
                      ' classes, ' +
                      holidayCount +
                      ' holidays, ' +
                      examCount +
                      ' exams'
                    }
                    className={
                      'min-h-14 min-w-0 bg-card p-1 text-center hover:bg-muted sm:min-h-20 sm:p-2 sm:text-left ' +
                      (day === date ? 'ring-2 ring-inset ring-primary' : '')
                    }
                  >
                    <strong
                      className={
                        'inline-grid size-6 place-items-center rounded-md text-sm ' +
                        (date === today ? 'bg-brand-surface text-primary' : '')
                      }
                    >
                      {Number(date.slice(-2))}
                    </strong>
                    {holidayCount > 0 && (
                      <span className="mt-1 block truncate rounded bg-warning-surface px-1 text-[10px] font-semibold text-warning-ink sm:text-xs">
                        Holiday
                      </span>
                    )}
                    {examCount > 0 && (
                      <span className="mt-1 block truncate text-[10px] font-semibold text-learning-ink sm:text-xs">
                        {examCount} exam{examCount === 1 ? '' : 's'}
                      </span>
                    )}
                    {lessonCount > 0 && (
                      <span className="mt-1 block truncate text-[10px] text-primary sm:text-xs">
                        {lessonCount} class{lessonCount > 1 ? 'es' : ''}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          </Card>
          <Card>
            <h3 className="mb-2 flex items-center gap-2 font-bold">
              <CalendarDays size={17} aria-hidden />
              {workspaceDate(day)}
            </h3>
            {selectedClasses.length || selectedHolidays.length || examRows.get(day)?.length ? (
              eventCards(day)
            ) : (
              <p className="text-sm text-muted-foreground">No events on this date.</p>
            )}
          </Card>
        </div>
      )}
      {view !== 'month' && (
        <div className={'grid gap-3 ' + (view === 'agenda' ? '' : 'md:hidden')}>
          {agendaDays.length ? (
            agendaDays.map((date) => (
              <Card key={date} className="p-4">
                <h3 className="font-semibold">
                  {date === today ? 'Today · ' : ''}
                  {workspaceDate(date)}
                </h3>
                {eventCards(date)}
              </Card>
            ))
          ) : (
            <Card>No classes or holidays in this month.</Card>
          )}
        </div>
      )}
    </div>
  );
}

import Link from 'next/link';
import type { ReactNode } from 'react';
import {
  ArrowUpRight,
  CalendarCheck,
  ChartNoAxesCombined,
  CircleAlert,
  Layers3,
  PieChart,
  Users,
  WalletCards,
} from 'lucide-react';
import { Card } from './ui/card';

const metrics = [
  ['Active students', 'Visible active student records', Users],
  ['Active batches', 'Active on the institute date', Layers3],
  ['Fee collections', 'Gross confirmed receipts this month', WalletCards],
  ['Pending dues', 'Outstanding invoice balances', CircleAlert],
  ['Today’s attendance', 'Attendance module pending', CalendarCheck],
] as const;
const actions = [
  ['Add student', '/students/new'],
  ['Create batch', '/batches/new'],
  ['Mark attendance', '/attendance'],
  ['Collect fee', '/fees'],
  ['Create examination', '/exams'],
  ['Send announcement', '/communications'],
] as const;

export function DashboardMetrics({
  studentCount,
  batchCount,
  feeCollections,
  feeDue,
  daily,
}: {
  studentCount: number;
  batchCount: number;
  feeCollections: string;
  feeDue: string;
  daily: { eligible: number; marked: number; absent: number } | null;
}) {
  return (
    <div className={metricsGrid}>
      {metrics.map(([title, note, Icon], index) => (
        <Card key={title} className="p-4">
          <div className="mb-3 flex items-center gap-2">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-primary">
              <Icon size={17} aria-hidden />
            </span>
            <h2 className="text-sm font-semibold">{title}</h2>
          </div>
          <p
            className="text-2xl font-bold tabular-nums"
            aria-label={index === 4 && daily === null ? 'Not available' : undefined}
          >
            {
              [
                studentCount,
                batchCount,
                feeCollections,
                feeDue,
                daily && daily.eligible > 0 ? daily.marked + ' / ' + daily.eligible : '—',
              ][index]
            }
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {index === 4
              ? daily
                ? daily.eligible > 0
                  ? daily.absent + ' absent · ' + (daily.eligible - daily.marked) + ' unmarked'
                  : 'No eligible scheduled classes'
                : 'Attendance data unavailable'
              : note}
          </p>
        </Card>
      ))}
    </div>
  );
}

const metricsGrid = 'grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5';

export function DashboardMetricsLoading() {
  return (
    <div className={metricsGrid} role="status">
      <span className="sr-only">Loading dashboard totals…</span>
      {metrics.map(([title, note, Icon]) => (
        <Card key={title} className="p-4" aria-hidden="true">
          <div className="mb-3 flex items-center gap-2">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-primary">
              <Icon size={17} />
            </span>
            <h2 className="text-sm font-semibold">{title}</h2>
          </div>
          <div className="h-8 w-16 rounded bg-muted motion-safe:animate-pulse" />
          <p className="mt-1 text-xs text-muted-foreground">{note}</p>
        </Card>
      ))}
    </div>
  );
}

export function DashboardOverview({
  totals,
  upcoming,
}: {
  totals: ReactNode;
  upcoming: ReactNode;
}) {
  return (
    <div className="space-y-4">
      {totals}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-[1.65fr_1fr_1fr]">
        <Card>
          <h2 className="font-bold">Revenue overview</h2>
          <p className="mt-1 text-sm text-muted-foreground">Cash collected by period</p>
          <div className="mt-4 grid min-h-44 place-items-center rounded-lg border border-dashed border-field p-4 text-center">
            <div>
              <ChartNoAxesCombined className="mx-auto mb-2 text-primary" aria-hidden />
              <p className="text-sm font-semibold">No revenue data available</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Confirmed payments will appear here.
              </p>
            </div>
          </div>
        </Card>
        <Card>
          <h2 className="font-bold">Students by class</h2>
          <p className="mt-1 text-sm text-muted-foreground">Active students by grade</p>
          <div className="mt-4 grid min-h-44 place-items-center rounded-lg border border-dashed border-field p-4 text-center">
            <div>
              <PieChart className="mx-auto mb-2 text-primary" aria-hidden />
              <p className="text-sm font-semibold">No class data available</p>
            </div>
          </div>
        </Card>
        <Card className="md:col-span-2 xl:col-span-1">
          <h2 className="mb-2 font-bold">Quick actions</h2>
          <ul className="divide-y divide-border">
            {actions.map(([title, href]) => (
              <li key={href}>
                <Link
                  href={href}
                  prefetch={false}
                  className="flex min-h-11 items-center justify-between gap-2 rounded-sm text-sm font-semibold text-primary"
                >
                  {title}
                  <ArrowUpRight size={15} aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <h2 className="mb-3 font-bold">Upcoming activities</h2>
          {upcoming}
        </Card>
        <Card>
          <h2 className="mb-3 font-bold">Recent activity</h2>
          <p className="py-5 text-sm text-muted-foreground">No recent activity available.</p>
        </Card>
      </div>
    </div>
  );
}

export function DashboardHolidays({
  holidays,
}: {
  holidays: { id: string; title: string; holiday_on: string }[];
}) {
  return (
    <div className="overflow-auto">
      <table className="w-full text-left text-sm">
        <thead className="bg-muted">
          <tr>
            <th scope="col" className="rounded-l-md p-3">
              Activity
            </th>
            <th scope="col" className="rounded-r-md p-3">
              Date
            </th>
          </tr>
        </thead>
        <tbody>
          {holidays.length ? (
            holidays.map((holiday) => (
              <tr key={holiday.id} className="border-b border-border">
                <td className="px-3 py-3">
                  <Link
                    className="font-semibold text-primary"
                    href={
                      '/calendar?month=' +
                      holiday.holiday_on.slice(0, 7) +
                      '&day=' +
                      holiday.holiday_on
                    }
                  >
                    {holiday.title}
                  </Link>
                  <p className="text-xs text-muted-foreground">Holiday</p>
                </td>
                <td className="px-3 py-3">{holiday.holiday_on}</td>
              </tr>
            ))
          ) : (
            <tr>
              <td colSpan={2} className="px-3 py-5 text-muted-foreground">
                No scheduled activities available.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

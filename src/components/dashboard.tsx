import Link from 'next/link';
import {
  ArrowRight,
  ArrowUpRight,
  CalendarCheck,
  ChartNoAxesCombined,
  CircleAlert,
  Layers3,
  MessagesSquare,
  Users,
  WalletCards,
} from 'lucide-react';
import { Card } from './ui/card';
import { EmptyState } from './ui/workspace-states';

const metrics = [
  [
    'Active students',
    'Current registry',
    '/students',
    Users,
    'bg-learning-surface text-learning-ink',
  ],
  ['Active batches', 'On the institute date', '/batches', Layers3, 'bg-info-surface text-info-ink'],
  [
    'Fee collections',
    'Confirmed receipts this month, before refunds',
    '/reports/finance?basis=cash',
    WalletCards,
    'bg-success-surface text-success-ink',
  ],
  [
    'Pending dues',
    'Outstanding invoice balances',
    '/reports/finance?basis=dues',
    CircleAlert,
    'bg-warning-surface text-warning-ink',
  ],
  [
    'Today’s attendance',
    'Eligible marks recorded',
    '/attendance',
    CalendarCheck,
    'bg-brand-surface text-primary',
  ],
] as const;
const actions = [
  ['Add student', '/students/new', Users],
  ['Collect fee', '/fees', WalletCards],
  ['Create exam', '/exams/new', CalendarCheck],
  ['Prepare notice', '/communications', MessagesSquare],
] as const;
const metricsGrid = 'grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5';

export function DashboardMetrics({
  values,
  attendanceNote,
  month,
}: {
  values: (string | number | null)[];
  attendanceNote: string;
  month: string;
}) {
  return (
    <div className={metricsGrid}>
      {metrics.map(([title, note, href, Icon, tone], index) => (
        <Link
          key={title}
          href={href}
          prefetch={false}
          className="group min-w-0 rounded-2xl border border-border bg-card p-3 transition-colors hover:bg-inset sm:p-4"
        >
          <div className="mb-3 flex items-start justify-between gap-2">
            <span className={'grid size-9 shrink-0 place-items-center rounded-xl ' + tone}>
              <Icon size={18} aria-hidden />
            </span>
            <ArrowUpRight
              size={15}
              className="text-muted-foreground group-hover:text-primary"
              aria-hidden
            />
          </div>
          <p className="break-words text-xl leading-tight font-semibold tracking-tight tabular-nums sm:text-2xl">
            {values[index] ?? '—'}
          </p>
          <h2 className="mt-1 text-sm font-semibold">{title}</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            {index === 4
              ? attendanceNote
              : index === 2
                ? month + ' · Confirmed gross receipts'
                : note}
          </p>
        </Link>
      ))}
    </div>
  );
}

export function DashboardMetricsLoading() {
  return (
    <div className={metricsGrid} role="status">
      <span className="sr-only">Loading dashboard totals.</span>
      {metrics.map(([title]) => (
        <Card key={title} aria-hidden className="min-h-28">
          <div className="mb-3 size-9 rounded-lg bg-muted motion-safe:animate-pulse" />
          <p className="text-sm font-medium text-muted-foreground">{title}</p>
        </Card>
      ))}
    </div>
  );
}

export function DashboardActions() {
  return (
    <Card>
      <h2 className="text-lg font-semibold tracking-tight">Quick actions</h2>
      <ul className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-1">
        {actions.map(([title, href, Icon]) => (
          <li key={href}>
            <Link
              prefetch={false}
              href={href}
              className="flex min-h-11 items-center gap-2.5 rounded-xl border border-border px-3 py-2 text-sm font-medium hover:bg-inset"
            >
              <Icon size={16} className="shrink-0 text-primary" aria-hidden />
              <span className="flex-1">{title}</span>
              <ArrowRight size={14} className="shrink-0 text-muted-foreground" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function PanelHeading({
  title,
  href,
  link,
}: {
  title: string;
  href?: string;
  link?: string;
}) {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
      {href && (
        <Link
          href={href}
          prefetch={false}
          className="inline-flex min-h-11 items-center gap-1 rounded text-sm font-semibold text-primary"
        >
          {link} <ArrowUpRight size={15} aria-hidden />
        </Link>
      )}
    </div>
  );
}

export function DashboardBars({
  title,
  href,
  link,
  items,
  empty,
}: {
  title: string;
  href: string;
  link: string;
  items: { label: string; value: number; formatted: string }[] | null;
  empty: string;
}) {
  const maximum = Math.max(1, ...(items ?? []).map((item) => Math.abs(item.value)));
  return (
    <Card className="min-w-0">
      <PanelHeading title={title} href={href} link={link} />
      {items?.length ? (
        <ul className="space-y-3 text-sm">
          {items.map((item) => (
            <li key={item.label}>
              <div className="mb-1 flex justify-between gap-2">
                <span className="min-w-0 break-words text-muted-foreground">{item.label}</span>
                <strong className="shrink-0 tabular-nums">{item.formatted}</strong>
              </div>
              <div className="h-1.5 rounded-full bg-muted" aria-hidden>
                <div
                  className={
                    'h-full rounded-full ' + (item.value < 0 ? 'bg-destructive' : 'bg-primary')
                  }
                  style={{ width: (Math.abs(item.value) * 100) / maximum + '%' }}
                />
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState title={items === null ? 'Data unavailable here' : empty} />
      )}
    </Card>
  );
}

export function DashboardActivity({
  items,
}: {
  items: { id: string; title: string; date: string }[] | null;
}) {
  return (
    <Card>
      <PanelHeading title="Recent activity" />
      {items?.length ? (
        <ul className="divide-y divide-border text-sm">
          {items.map((item) => (
            <li key={item.id} className="flex items-center justify-between gap-3 py-2.5">
              <span className="flex items-center gap-2.5">
                <ChartNoAxesCombined size={15} className="shrink-0 text-primary" aria-hidden />
                {item.title}
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">{item.date}</span>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          title={items === null ? 'Activity unavailable' : 'No activity yet'}
          description="Student changes, attendance saves and confirmed payments will appear here."
        />
      )}
    </Card>
  );
}

import Link from 'next/link';
import { ArrowUpRight, CalendarDays, Clock3 } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { EmptyState, StatusPill } from '@/components/ui/workspace-states';
import type { ScheduledClass } from '@/lib/attendance/today';
import { workspaceDate } from '@/lib/workspace-date';

export function DaySchedule({
  day,
  today,
  classes,
  limit = 6,
}: {
  day: string;
  today: string;
  classes: ScheduledClass[] | null;
  limit?: number | null;
}) {
  const dateLabel = day === today ? 'Today’s classes' : workspaceDate(day);
  const calendar = '/calendar?' + new URLSearchParams({ day, month: day.slice(0, 7) });
  const pending = classes?.filter(
    (row) => !row.holiday && !row.cancelled && !row.register_id,
  ).length;
  const visible = limit === null ? classes : classes?.slice(0, limit);

  return (
    <Card aria-label={dateLabel} className="min-w-0">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">{dateLabel}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {pending && day <= today ? pending + ' awaiting marks' : workspaceDate(day)}
          </p>
        </div>
        <Link
          href={calendar}
          className="inline-flex min-h-11 items-center gap-1.5 rounded text-sm font-semibold text-primary"
        >
          Calendar <ArrowUpRight size={15} aria-hidden />
        </Link>
      </div>
      {!visible?.length ? (
        <EmptyState
          title={classes === null ? 'Class schedule is unavailable' : 'No classes scheduled'}
          description={
            classes === null
              ? 'Open Calendar to check the latest schedule.'
              : 'Scheduled classes and their registers will appear here.'
          }
          action={
            <Link href="/batches" className="font-semibold text-primary">
              View batches
            </Link>
          }
        />
      ) : (
        <ul className="divide-y divide-border">
          {visible.map((row) => {
            const state = row.holiday
              ? 'Holiday'
              : row.cancelled
                ? 'Cancelled'
                : row.register_id
                  ? 'Saved register'
                  : day > today
                    ? 'Scheduled'
                    : 'Unmarked';
            const target = '/attendance?' + new URLSearchParams({ batch: row.batch_id, day });
            return (
              <li
                key={row.batch_id}
                className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2.5 py-3 sm:gap-4"
              >
                <span className="hidden size-9 place-items-center rounded-lg bg-inset text-muted-foreground min-[360px]:grid">
                  <CalendarDays size={17} aria-hidden />
                </span>
                <div className="col-start-2 min-w-0">
                  <strong className="block break-words text-sm">{row.batch_name}</strong>
                  {row.starts && (
                    <span className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                      <Clock3 size={12} aria-hidden /> {row.starts.slice(0, 5)}
                      {row.ends ? '–' + row.ends.slice(0, 5) : ''}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <StatusPill
                    tone={
                      state === 'Unmarked'
                        ? 'warning'
                        : state === 'Saved register'
                          ? 'success'
                          : 'neutral'
                    }
                  >
                    {state}
                  </StatusPill>
                  {!row.holiday && day <= today && (
                    <Link
                      href={target}
                      aria-label={'Open register for ' + row.batch_name}
                      className="inline-flex min-h-11 items-center gap-1 rounded text-xs font-semibold text-primary sm:text-sm"
                    >
                      Open register <ArrowUpRight size={14} aria-hidden />
                    </Link>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {limit !== null && classes && classes.length > limit && (
        <Link
          href={'/attendance?' + new URLSearchParams({ day })}
          className="mt-3 inline-flex min-h-11 items-center font-semibold text-primary"
        >
          View all {classes.length} classes
        </Link>
      )}
    </Card>
  );
}

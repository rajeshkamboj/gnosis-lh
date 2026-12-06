import Link from 'next/link';
import { randomUUID } from 'node:crypto';
import { PageHeading } from '@/components/page-heading';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AttendanceOperation } from '@/components/attendance/operations';
import { AttendanceUnavailable } from '@/components/attendance/shared';
import { selectClass } from '@/components/registry/styles';
import { param, type SearchParams } from '@/lib/registry/data';
import { attendanceWorkspace, missingAttendance, parseDay, uuid } from '@/lib/attendance/queries';
import { holidayContextSchema } from '@/lib/attendance/model';

export const metadata = { title: 'Manage holidays' };

export default async function Holidays({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const [{ id, db, today, batches }, params] = await Promise.all([
    attendanceWorkspace(),
    searchParams,
  ]);
  const day = parseDay(params, 'day', today);
  const scope = param(params, 'batch') === 'all' ? 'institute' : param(params, 'scope');
  const batch = scope === 'institute' ? null : uuid(param(params, 'batch'));
  const preview = scope === 'institute' || !!batch;
  const result = preview
    ? await db.rpc('attendance_holiday_context', { p_tenant: id, p_batch: batch, p_day: day })
    : null;
  const parsed = holidayContextSchema.safeParse(result?.data);
  const ctx = parsed.success ? parsed.data : null;
  if (result && !missingAttendance(result.error) && !ctx)
    throw new Error('Holiday preview is unavailable');
  return (
    <div className="space-y-4">
      <PageHeading
        title="Manage holidays"
        subtitle="Preview the affected registers before declaring a holiday."
        actions={
          <Button asChild variant="outline">
            <Link href={'/calendar?month=' + day.slice(0, 7) + '&day=' + day}>
              Back to calendar
            </Link>
          </Button>
        }
      />
      <Card>
        <form className="grid items-end gap-3 sm:grid-cols-[2fr_1fr_auto]">
          <div>
            <label htmlFor="holiday-batch" className="block text-sm">
              Holiday scope
            </label>
            <select
              id="holiday-batch"
              name="batch"
              className={selectClass + ' mt-1'}
              defaultValue={
                scope === 'institute' || param(params, 'batch') === 'all' ? 'all' : (batch ?? '')
              }
              required
            >
              <option value="">Choose a scope</option>
              <option value="all">Institute-wide</option>
              {batches.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="holiday-day" className="block text-sm">
              Holiday date
            </label>
            <Input
              id="holiday-day"
              name="day"
              type="date"
              required
              className="mt-1"
              defaultValue={day}
            />
          </div>
          <Button type="submit" variant="outline">
            Preview holiday
          </Button>
        </form>
      </Card>
      {result && missingAttendance(result.error) ? (
        <AttendanceUnavailable />
      ) : ctx ? (
        <Card className="space-y-4">
          <h2 className="font-bold">
            {ctx.batch_name ?? 'Institute-wide'} · {day}
          </h2>
          {ctx.holiday_id ? (
            <>
              <p className="text-sm">
                {ctx.title} is published. Withdrawal keeps the holiday record and leaves cancelled
                registers closed until explicitly reopened.
              </p>
              <AttendanceOperation
                key={ctx.holiday_id}
                op="withdraw_holiday"
                hidden={{ key: randomUUID(), day, holiday_id: ctx.holiday_id }}
                submit="Withdraw holiday"
              />
            </>
          ) : (
            <>
              {ctx.registers.length > 0 ? (
                <div className="rounded-lg border border-border p-3 text-sm">
                  <p className="font-semibold">Registers that will be cancelled</p>
                  <ul className="mt-1 list-inside list-disc">
                    {ctx.registers.map((row) => (
                      <li key={row.id}>
                        {row.batch} · {row.marked} saved marks
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  There are no saved registers in this scope on the selected date.
                </p>
              )}
              <AttendanceOperation
                key={day + batch + ctx.fingerprint}
                op="publish_holiday"
                title
                confirmation={ctx.registers.length > 0}
                hidden={{
                  key: randomUUID(),
                  day,
                  batch_id: batch ?? '',
                  fingerprint: ctx.fingerprint,
                }}
                submit="Publish holiday"
              />
            </>
          )}
        </Card>
      ) : (
        <Card>Choose a scope and date to see the effect on attendance.</Card>
      )}
    </div>
  );
}

import { randomUUID } from 'node:crypto';
import { notFound } from 'next/navigation';
import { PageHeading } from '@/components/page-heading';
import { Card } from '@/components/ui/card';
import { OfflineRegister } from '@/components/offline/device';
import { AttendanceEditor } from '@/components/attendance/editor';
import { AttendanceOperation } from '@/components/attendance/operations';
import { AttendanceNav, AttendanceUnavailable, ScopeFilter } from '@/components/attendance/shared';
import { param, type SearchParams } from '@/lib/registry/data';
import { attendanceWorkspace, missingAttendance, parseDay, uuid } from '@/lib/attendance/queries';
import { DaySchedule } from '@/components/attendance/day-schedule';
import { daySchedule } from '@/lib/attendance/today';
import { contextSchema } from '@/lib/attendance/model';

export const metadata = { title: 'Attendance register' };

export default async function Attendance({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const [ctx, params] = await Promise.all([attendanceWorkspace(), searchParams]);
  const { id, db, today, batches } = ctx;
  const day = parseDay(params, 'day', today);
  const batch = uuid(param(params, 'batch'));
  const result = batch
    ? await db.rpc('attendance_context', { p_tenant: id, p_batch: batch, p_day: day })
    : null;
  if (result?.error?.code === 'P0002') notFound();
  const parsed = contextSchema.safeParse(result?.data);
  const register = parsed.success ? parsed.data : null;
  if (result && !missingAttendance(result.error) && !register)
    throw new Error('Attendance register is unavailable');

  return (
    <div className="space-y-4">
      <PageHeading
        title="Attendance register"
        subtitle="Mark the students eligible for a batch on its scheduled class date."
      />
      <AttendanceNav active="register" />
      <ScopeFilter
        batches={batches}
        batch={batch}
        date={day}
        mode="day"
        requireBatch
        submit="Open register"
      />
      {result && missingAttendance(result.error) ? (
        <AttendanceUnavailable />
      ) : !register ? (
        <DaySchedule day={day} today={today} classes={await daySchedule(ctx, day)} limit={null} />
      ) : register.holiday ? (
        <Card className="bg-slate-100 dark:bg-slate-900">
          <h2 className="font-bold">Holiday · {register.holiday}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            This class is excluded from attendance. Any cancelled marks are kept in the audit
            history.
          </p>
        </Card>
      ) : register.future || !register.scheduled ? (
        <Card>
          {register.future
            ? 'Attendance opens on the class date.'
            : 'This batch has no class scheduled for this date.'}
        </Card>
      ) : register.cancelled ? (
        <Card className="space-y-3">
          <h2 className="font-bold">Cancelled register</h2>
          <p className="text-sm text-muted-foreground">
            Reopen the class to start with a blank register. Previous marks stay in the audit
            history.
          </p>
          <AttendanceOperation
            op="reopen"
            hidden={{
              key: randomUUID(),
              batch_id: register.batch_id,
              day,
              revision: String(register.revision),
            }}
            submit="Reopen register"
          />
        </Card>
      ) : (
        <>
          <AttendanceEditor
            key={[register.batch_id, day, register.revision, register.roster_key].join(':')}
            register={register}
            day={day}
            requestKey={randomUUID()}
          />
          <OfflineRegister
            snapshot={{
              batch_id: register.batch_id,
              batch_name: register.batch_name,
              day,
              revision: register.revision,
              roster_key: register.roster_key,
              roster: register.roster.map(({ student_id, enrolment_id, name, status }) => ({
                student_id,
                enrolment_id,
                name,
                status,
              })),
            }}
          />
        </>
      )}
    </div>
  );
}

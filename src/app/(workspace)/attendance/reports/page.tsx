import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PageHeading } from '@/components/page-heading';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { RegistryTable } from '@/components/registry/display';
import {
  AttendanceNav,
  AttendanceUnavailable,
  MarkBadge,
  ScopeFilter,
} from '@/components/attendance/shared';
import { param, type SearchParams } from '@/lib/registry/data';
import { attendanceWorkspace, missingAttendance, parseMonth, uuid } from '@/lib/attendance/queries';
import { coverage, formatMonth, reportSchema, type ReportRow } from '@/lib/attendance/model';

export const metadata = { title: 'Attendance reports' };

export default async function AttendanceReports({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const [{ id, db, today, batches }, params] = await Promise.all([
    attendanceWorkspace(),
    searchParams,
  ]);
  const month = parseMonth(params, today);
  const batch = uuid(param(params, 'batch'));
  const student = uuid(param(params, 'student'));
  const [person, result] = await Promise.all([
    student
      ? db
          .from('students')
          .select('id,name')
          .eq('institute_id', id)
          .eq('id', student)
          .limit(1)
          .overrideTypes<{ id: string; name: string }[], { merge: false }>()
      : null,
    batch || student
      ? db.rpc('attendance_report', {
          p_tenant: id,
          p_month: month + '-01',
          p_batch: batch,
          p_student: student,
        })
      : null,
  ]);
  if (person?.error) throw new Error('Student is unavailable');
  if (student && !person?.data?.[0]) notFound();
  const parsed = reportSchema.safeParse(result?.data);
  if (result && !missingAttendance(result.error) && !parsed.success)
    throw new Error('Attendance report is unavailable');
  const rows = parsed.success ? parsed.data : [];
  const counts = coverage(rows);
  const grouped = new Map<string, ReportRow[]>();
  for (const row of rows)
    grouped.set(row.student_id, [...(grouped.get(row.student_id) ?? []), row]);
  const days = [...new Set(rows.map((row) => row.day))].sort();
  const formatRate = (value: number | null) => (value === null ? '—' : value.toFixed(1) + '%');
  const profileName = person?.data?.[0]?.name;
  return (
    <div className="space-y-4">
      <PageHeading
        title={student ? 'Student attendance history' : 'Attendance reports'}
        subtitle={
          profileName
            ? profileName + ' · ' + formatMonth(month)
            : 'Review attendance and marking coverage by month.'
        }
        actions={
          student ? (
            <Button asChild variant="outline">
              <Link href={'/students/' + student}>Student profile</Link>
            </Button>
          ) : undefined
        }
      />
      <AttendanceNav active="reports" />
      <ScopeFilter
        batches={batches}
        batch={batch}
        date={month}
        mode="month"
        requireBatch={!student}
        hidden={student ? { student } : {}}
        submit="View attendance report"
      />
      {result && missingAttendance(result.error) ? (
        <AttendanceUnavailable />
      ) : !result ? (
        <Card>Select a batch to see its monthly attendance report.</Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {[
              ['Attendance rate', formatRate(counts.rate)],
              ['Marked', counts.marked + ' / ' + counts.eligible],
              ['Absent', counts.absent],
              ['Unmarked', counts.unmarked],
            ].map(([label, value]) => (
              <Card key={label} className="p-4">
                <p className="text-sm text-muted-foreground">{label}</p>
                <p className="mt-1 text-xl font-bold">{value}</p>
              </Card>
            ))}
          </div>
          <p className="text-sm text-muted-foreground">
            Attendance rate is present divided by all marked classes, including leave. Holidays,
            cancelled classes and unmarked sessions are excluded from the rate.
          </p>
          {student ? (
            <RegistryTable
              headers={['Class date', 'Batch', 'Status']}
              empty="No eligible classes in this period."
              rows={[...rows]
                .reverse()
                .map((row) => ({
                  id: row.day + row.batch_id,
                  cells: [row.day, row.batch, <MarkBadge key="status" status={row.status} />],
                }))}
            />
          ) : (
            <>
              <h2 className="font-bold">Student summary</h2>
              <RegistryTable
                headers={['Student', 'Present', 'Absent', 'Leave', 'Unmarked', 'Rate']}
                empty="No eligible classes in this period."
                rows={[...grouped.entries()].map(([studentId, records]) => {
                  const totals = coverage(records);
                  return {
                    id: studentId,
                    cells: [
                      <Link
                        key="student"
                        className="font-semibold text-primary"
                        href={
                          '/attendance/reports?' +
                          new URLSearchParams({
                            student: studentId,
                            month,
                            ...(batch ? { batch } : {}),
                          })
                        }
                      >
                        {records[0].name}
                      </Link>,
                      totals.present,
                      totals.absent,
                      totals.leave,
                      totals.unmarked,
                      formatRate(totals.rate),
                    ],
                  };
                })}
              />
              {!!days.length && (
                <Card className="space-y-3">
                  <h2 className="font-bold">Monthly matrix</h2>
                  <p className="text-xs text-muted-foreground">
                    P Present · A Absent · L Leave · U Unmarked · — Ineligible
                  </p>
                  <div
                    className="overflow-x-auto"
                    tabIndex={0}
                    role="region"
                    aria-label="Scrollable monthly matrix"
                  >
                    <table className="w-full min-w-max text-center text-sm">
                      <thead className="bg-muted">
                        <tr>
                          <th scope="col" className="p-3 text-left">
                            Student
                          </th>
                          {days.map((day) => (
                            <th key={day} scope="col" className="p-2" title={day}>
                              {Number(day.slice(-2))}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {[...grouped.entries()].map(([studentId, records]) => {
                          const marksByDay = new Map(records.map((row) => [row.day, row.status]));
                          return (
                            <tr key={studentId}>
                              <th scope="row" className="p-3 text-left">
                                {records[0].name}
                              </th>
                              {days.map((day) => {
                                const status = marksByDay.get(day);
                                const label =
                                  status ?? (marksByDay.has(day) ? 'Unmarked' : 'Ineligible');
                                return (
                                  <td key={day} className="p-2" title={label}>
                                    {marksByDay.has(day) ? label[0].toUpperCase() : '—'}
                                  </td>
                                );
                              })}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </Card>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}

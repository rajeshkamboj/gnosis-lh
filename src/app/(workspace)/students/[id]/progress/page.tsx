import Link from 'next/link';
import { notFound } from 'next/navigation';
import { workspaceDate } from '@/lib/workspace-date';
import { PageHeading } from '@/components/page-heading';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { RegistryTable } from '@/components/registry/display';
import { ProgressExport } from '@/components/exams/progress-export';
import { coverage, monthDays, monthShift, reportSchema } from '@/lib/attendance/model';
import { uuid } from '@/lib/attendance/queries';
import { requireWorkspace } from '@/lib/auth/session';
import { missingExamSchema } from '@/lib/exams/data';
import { displayMarks, progressAverage, statuses, type ProgressRow } from '@/lib/exams/model';
import { param, registry, type SearchParams } from '@/lib/registry/data';
import { dateSchema } from '@/lib/registry/validation';

export const metadata = { title: 'Student progress report' };

export default async function StudentProgress({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const [route, search, { id, db, today }, { institute }] = await Promise.all([
    params,
    searchParams,
    registry(),
    requireWorkspace(),
  ]);
  const studentId = uuid(route.id);
  if (!studentId) notFound();
  const pinnedExam = uuid(param(search, 'exam'));
  const pinnedVersion = Number(param(search, 'revision'));
  const pinned = Boolean(
    pinnedExam &&
    Number.isInteger(pinnedVersion) &&
    pinnedVersion >= 1 &&
    pinnedVersion <= 2147483647,
  );
  if ((param(search, 'exam') || param(search, 'revision')) && !pinned) notFound();
  const requestedFrom = dateSchema.safeParse(param(search, 'from'));
  const requestedTo = dateSchema.safeParse(param(search, 'to'));
  const from = requestedFrom.success
    ? requestedFrom.data
    : monthShift(today.slice(0, 7), -2) + '-01';
  const to = requestedTo.success ? requestedTo.data : today;
  const months = [];
  for (
    let month = from.slice(0, 7);
    month <= to.slice(0, 7) && months.length < 13;
    month = monthShift(month, 1)
  )
    months.push(month);
  const valid =
    from <= to &&
    months.length <= 12 &&
    (!param(search, 'from') || requestedFrom.success) &&
    (!param(search, 'to') || requestedTo.success);
  const [student, results, ...attendance] = await Promise.all([
    db
      .from('students')
      .select('id,name,public_code')
      .eq('institute_id', id)
      .eq('id', studentId)
      .limit(1)
      .overrideTypes<{ id: string; name: string; public_code: string }[], { merge: false }>(),
    pinned
      ? db.rpc('exam_progress_revision', {
          p_tenant: id,
          p_student: studentId,
          p_exam: pinnedExam,
          p_version: pinnedVersion,
        })
      : valid
        ? db.rpc('exam_progress', { p_tenant: id, p_student: studentId, p_from: from, p_to: to })
        : null,
    ...(valid && !pinned
      ? months.map((month) =>
          db.rpc('attendance_report', {
            p_tenant: id,
            p_month: monthDays(month).days[0],
            p_batch: null,
            p_student: studentId,
          }),
        )
      : []),
  ]);
  if (student.error) throw new Error('Student report unavailable');
  const person = student.data?.[0];
  if (!person) notFound();
  if (results?.error && !missingExamSchema(results.error))
    throw new Error('Progress results unavailable');
  const parsed = attendance.map((item) => reportSchema.safeParse(item.data));
  const attendanceReady = parsed.every((item) => item.success);
  const counts = coverage(
    parsed.flatMap((item) =>
      item.success ? item.data.filter((row) => row.day >= from && row.day <= to) : [],
    ),
  );
  const rows: ProgressRow[] = Array.isArray(results?.data) ? results.data : [];
  if (pinned && !results?.error && !rows.length) notFound();
  const latest = rows.find((row) => row.result.percentage !== null);
  const timeline = rows
    .filter((row) => row.result.percentage !== null)
    .slice(0, 10)
    .reverse();
  const period = pinned ? (rows[0]?.exam.exam_on ?? '') : from + ' to ' + to;
  const { average, count } = progressAverage(rows);
  const rate = attendanceReady && counts.rate !== null ? counts.rate.toFixed(1) + '%' : '—';
  const averageText = average === null ? '—' : average.toFixed(2) + '%';
  const subjectGroups = new Map<string, ProgressRow[]>();
  const comparisons = new Map<string, ProgressRow>();
  for (const row of [...rows].reverse()) {
    if (row.result.status !== 'evaluated') continue;
    const subject = row.exam.subject.trim().toLowerCase();
    const group = subjectGroups.get(subject) ?? [];
    const previous = group.at(-1);
    if (previous) comparisons.set(row.exam_id, previous);
    group.push(row);
    subjectGroups.set(subject, group);
  }
  const cardRows = rows.slice(0, 5).map(({ exam, result, version }) => ({
    title: exam.title + ' · ' + exam.subject,
    detail:
      exam.exam_on +
      ' · ' +
      statuses[result.status] +
      (result.marks === null
        ? ''
        : ' · ' + displayMarks(result.marks) + ' / ' + displayMarks(exam.max_marks)) +
      ' · v' +
      version,
  }));
  return (
    <div className="progress-report space-y-4">
      <div className="print:hidden">
        <PageHeading
          title="Student progress report"
          subtitle="Published results, subject trends, and attendance."
          actions={
            <Button asChild variant="outline">
              <Link href={'/students/' + person.id}>Student profile</Link>
            </Button>
          }
        />
      </div>
      {!pinned && (
        <Card className="print:hidden">
          <form className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
            <label className="grid gap-1 text-sm font-medium">
              From
              <Input name="from" type="date" defaultValue={from} required />
            </label>
            <label className="grid gap-1 text-sm font-medium">
              Through
              <Input name="to" type="date" defaultValue={to} required />
            </label>
            <Button variant="outline">Update report</Button>
          </form>
          <nav aria-label="Report date presets" className="mt-3 flex flex-wrap gap-2">
            {(
              [
                ['This month', today.slice(0, 7)],
                ['Last 3 months', monthShift(today.slice(0, 7), -2)],
              ] as const
            ).map(([label, month]) => (
              <Button
                key={label}
                asChild
                variant={from === month + '-01' && to === today ? 'default' : 'outline'}
              >
                <Link
                  href={
                    '/students/' +
                    person.id +
                    '/progress?' +
                    new URLSearchParams({ from: month + '-01', to: today })
                  }
                >
                  {label}
                </Link>
              </Button>
            ))}
          </nav>
        </Card>
      )}
      {!valid && !pinned ? (
        <Card>
          <p role="alert">Choose a valid date range spanning at most 12 calendar months.</p>
        </Card>
      ) : missingExamSchema(results?.error ?? null) ? (
        <Card>Progress reports will be available after the database update.</Card>
      ) : (
        <>
          <Card className="space-y-4 print:break-inside-avoid">
            <div>
              <p className="font-semibold text-primary">GnosisLH · {institute.name}</p>
              <h1 className="text-2xl font-bold">{person.name}</h1>
              <p className="text-sm text-muted-foreground">
                {pinned ? period : workspaceDate(from) + ' to ' + workspaceDate(to)}
                {pinned && ' · Publication v' + pinnedVersion}
              </p>
            </div>
            <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
              {[
                ['Average score', averageText],
                [
                  'Latest evaluated score',
                  latest?.result.percentage == null
                    ? '—'
                    : latest.result.percentage.toFixed(2) + '%',
                ],
                ['Evaluated tests', count],
                ...(!pinned
                  ? [
                      ['Present among marked classes', rate],
                      [
                        'Attendance coverage',
                        attendanceReady
                          ? counts.marked + ' of ' + counts.eligible + ' marked'
                          : 'Unavailable',
                      ],
                    ]
                  : []),
              ].map(([label, value]) => (
                <div
                  key={label}
                  className="rounded-xl border border-border bg-inset p-3 print:bg-white"
                >
                  <dt className="text-sm text-muted-foreground">{label}</dt>
                  <dd className="text-xl font-bold">{value}</dd>
                </div>
              ))}
            </dl>
            <p className="text-sm text-muted-foreground">
              Tests count equally by percentage.{' '}
              {pinned
                ? 'This assessment report uses the selected publication revision.'
                : attendanceReady
                  ? 'Leave is included in marked attendance.'
                  : 'Attendance data is unavailable for this period.'}
            </p>
          </Card>
          {!pinned && timeline.length > 1 && (
            <Card className="space-y-3">
              <h2 className="font-bold">Performance trend</h2>
              <p className="text-sm text-muted-foreground">
                Up to 10 recent evaluated tests in date order.
              </p>
              <ol className="space-y-3">
                {timeline.map(({ exam_id, exam, result }) => (
                  <li key={exam_id} className="space-y-1">
                    <div className="flex flex-wrap justify-between gap-2 text-sm">
                      <span>
                        {exam.exam_on} · {exam.title}
                      </span>
                      <strong>{result.percentage?.toFixed(2)}%</strong>
                    </div>
                    <progress
                      max={100}
                      value={result.percentage ?? 0}
                      className="h-2 w-full accent-primary"
                      aria-label={exam.title + ' percentage'}
                    />
                  </li>
                ))}
              </ol>
            </Card>
          )}
          <h2 className="font-bold">Results by date</h2>
          <RegistryTable
            headers={['Exam', 'Date', 'Result', 'Grade', 'Previous', 'Remarks', 'Revision']}
            empty="No published results in this period."
            rows={rows.map((row) => {
              const { exam, result, version } = row;
              const previous = comparisons.get(row.exam_id);
              return {
                id: row.exam_id,
                cells: [
                  <span key="exam">
                    {exam.title}
                    <small className="block text-muted-foreground">{exam.subject}</small>
                  </span>,
                  exam.exam_on,
                  result.marks === null
                    ? statuses[result.status]
                    : displayMarks(result.marks) +
                      ' / ' +
                      displayMarks(exam.max_marks) +
                      ' · ' +
                      result.percentage?.toFixed(2) +
                      '%',
                  result.grade
                    ? result.grade + ' · ' + (result.passed ? 'Pass' : 'Below pass mark')
                    : '—',
                  previous?.result.percentage == null
                    ? '—'
                    : previous.result.percentage.toFixed(2) + '% · ' + previous.exam.exam_on,
                  result.remarks || '—',
                  'v' + version,
                ],
              };
            })}
          />
          {subjectGroups.size > 0 && (
            <Card className="space-y-3">
              <h2 className="font-bold">Subject averages</h2>
              {[...subjectGroups.values()].map((group) => {
                const summary = progressAverage(group);
                const value = summary.average ?? 0;
                return (
                  <div key={group[0].exam.subject} className="space-y-1">
                    <p className="text-sm">
                      {group[0].exam.subject} · {value.toFixed(2)}% ({summary.count} evaluated)
                    </p>
                    <progress
                      className="h-2 w-full accent-primary"
                      aria-label={group[0].exam.subject + ' average'}
                      value={value}
                      max={100}
                    />
                  </div>
                );
              })}
            </Card>
          )}
          <Card className="space-y-3 print:hidden">
            <h2 className="font-bold">Guardian export</h2>
            <p className="text-sm text-muted-foreground">
              The A4 report includes results and remarks shown above. The PNG preview includes the
              latest five published results in this range, with no remarks or peer information.
            </p>
            {cardRows.map((row) => (
              <p key={row.title + row.detail} className="text-sm">
                <strong>{row.title}</strong> · {row.detail}
              </p>
            ))}
            <ProgressExport
              institute={institute.name}
              name={person.name}
              period={period}
              summary={
                'Average ' +
                averageText +
                ' · ' +
                count +
                ' evaluated' +
                (pinned ? ' · Publication v' + pinnedVersion : ' · Attendance ' + rate)
              }
              rows={cardRows}
            />
          </Card>
        </>
      )}
    </div>
  );
}

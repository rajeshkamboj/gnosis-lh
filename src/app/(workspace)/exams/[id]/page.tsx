import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PageHeading } from '@/components/page-heading';
import { WorkflowProgress } from '@/components/ui/workflow-progress';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { RegistryTable, Status } from '@/components/registry/display';
import {
  ExamForm,
  ResultFields,
  RosterSelection,
  SetupFields,
  TextField,
} from '@/components/exams/forms';
import { uuid } from '@/lib/attendance/queries';
import { examWorkspace, missingExamSchema } from '@/lib/exams/data';
import {
  displayMarks,
  states,
  statuses,
  rosterSchema,
  type Exam,
  type Participant,
  type Publication,
  type Result,
} from '@/lib/exams/model';
import { param, type SearchParams } from '@/lib/registry/data';

export const metadata = { title: 'Exam details' };

export default async function ExamPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const [route, search, ctx] = await Promise.all([params, searchParams, examWorkspace()]);
  const examId = uuid(route.id);
  if (!examId) notFound();
  const { db, id, batches, today } = ctx;
  const found = await db
    .from('exams')
    .select('*')
    .eq('institute_id', id)
    .eq('id', examId)
    .limit(1)
    .overrideTypes<Exam[], { merge: false }>();
  if (missingExamSchema(found.error))
    return <Card>Examinations will be available after the database update.</Card>;
  if (found.error) throw new Error('Exam could not be loaded');
  const exam = found.data?.[0];
  if (!exam) notFound();
  const identity = { exam_id: exam.id, revision: exam.revision };
  const root = '/exams/' + exam.id;
  const selected = uuid(param(search, 'student'));
  const published = exam.state === 'published';
  const draft = exam.state === 'draft';
  const requested = Number(param(search, 'version'));
  const version =
    published && Number.isInteger(requested) && requested > 0 && requested <= exam.publication
      ? requested
      : exam.publication;
  const [eligible, people, marks, release, history] = await Promise.all([
    draft ? db.rpc('exam_roster', { p_tenant: id, p_exam: exam.id }) : null,
    !draft && !published
      ? db
          .from('exam_participants')
          .select('student_id,student_name,public_code')
          .eq('institute_id', id)
          .eq('exam_id', exam.id)
          .order('student_name')
          .order('student_id')
          .overrideTypes<Participant[], { merge: false }>()
      : null,
    !draft && !published
      ? db
          .from('exam_results')
          .select('student_id,status,marks,remarks')
          .eq('institute_id', id)
          .eq('exam_id', exam.id)
          .overrideTypes<(Result & { student_id: string })[], { merge: false }>()
      : null,
    published
      ? db
          .from('exam_publication_versions')
          .select('version,reason,published_at,snapshot')
          .eq('institute_id', id)
          .eq('exam_id', exam.id)
          .eq('version', version)
          .limit(1)
          .overrideTypes<Publication[], { merge: false }>()
      : null,
    published
      ? db
          .from('exam_publication_versions')
          .select('version,reason,published_at')
          .eq('institute_id', id)
          .eq('exam_id', exam.id)
          .order('version', { ascending: false })
          .limit(100)
          .overrideTypes<
            Pick<Publication, 'version' | 'reason' | 'published_at'>[],
            { merge: false }
          >()
      : null,
  ]);
  if ([eligible, people, marks, release, history].some((item) => item?.error))
    throw new Error('Exam workflow could not be loaded');
  const publishedRecord = release?.data?.[0];
  const snapshot = publishedRecord?.snapshot;
  const participants = snapshot?.results ?? people?.data ?? [];
  const results = new Map<
    string,
    Result & { rank?: number | null; grade?: string | null; passed?: boolean | null }
  >((snapshot?.results ?? marks?.data ?? []).map((row) => [row.student_id, row]));
  const student = participants.find((person) => person.student_id === selected);
  const current = version === exam.publication;
  const saved = results.size;
  const roster = draft ? rosterSchema.parse(eligible?.data) : null;

  return (
    <div className="space-y-4">
      <PageHeading
        title={exam.title}
        subtitle={[exam.subject, batches.find((b) => b.id === exam.batch_id)?.name, exam.exam_on]
          .filter(Boolean)
          .join(' · ')}
        actions={
          <>
            <Status value={states[exam.state]} />
            <Button asChild variant="outline">
              <Link href="/exams">All exams</Link>
            </Button>
          </>
        }
      />
      <Card className="space-y-2">
        <WorkflowProgress
          steps={['Exam details', 'Participants', 'Enter marks', 'Publish']}
          anchors={draft ? ['#setup', '#roster'] : ['#details', '#results', '#results', '#results']}
          current={
            draft
              ? 1
              : published || (participants.length > 0 && saved >= participants.length)
                ? 3
                : 2
          }
          complete={published}
        />
        <div id="details" className="flex flex-wrap gap-3 text-sm text-muted-foreground">
          <span>{exam.mode === 'full' ? 'Full batch' : 'Selected students'}</span>
          <span>Maximum {displayMarks(exam.max_marks)}</span>
          <span>Pass {displayMarks(exam.pass_marks)}</span>
          <span>Grading policy v{exam.grading_version}</span>
        </div>
        {exam.description && <p className="text-sm">{exam.description}</p>}
      </Card>
      {draft ? (
        <>
          <Card>
            <details id="setup">
              <summary className="cursor-pointer font-semibold">Edit exam details</summary>
              <div className="mt-4">
                <ExamForm
                  key={exam.revision}
                  operation="setup"
                  fields={identity}
                  token={crypto.randomUUID()}
                  submit="Save exam details"
                >
                  <SetupFields batches={batches} today={today} exam={exam} />
                </ExamForm>
              </div>
            </details>
          </Card>
          <Card>
            <section id="roster" className="space-y-3">
              <h2 className="text-lg font-semibold">Select participants</h2>
              <p className="text-sm text-muted-foreground">
                Eligibility is based on the enrolment covering {exam.exam_on}. Freezing the roster
                records the qualifying enrolment for each selected student.
              </p>
              {roster?.eligible.length ? (
                <ExamForm
                  key={exam.revision + '-' + roster.fingerprint}
                  operation="freeze"
                  fields={{ ...identity, fingerprint: roster.fingerprint }}
                  token={crypto.randomUUID()}
                  submit="Freeze participant roster"
                >
                  <RosterSelection students={roster.eligible} full={exam.mode === 'full'} />
                </ExamForm>
              ) : (
                <p>No students were enrolled in this batch on the exam date.</p>
              )}
            </section>
          </Card>
        </>
      ) : (
        <section id="results" className="space-y-4">
          <Card className="space-y-3">
            <h2 className="text-lg font-semibold">
              {published ? 'Published results' : 'Record results'}
            </h2>
            {published && snapshot ? (
              <>
                <p className="text-sm">
                  Publication v{version}
                  {!current ? ' · Superseded' : ''}
                  {publishedRecord?.reason ? ' · ' + publishedRecord.reason : ''}
                </p>
                <dl className="grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
                  {Object.entries(snapshot.cohort).map(([label, value]) => (
                    <div key={label} className="rounded-lg bg-muted p-3">
                      <dt className="capitalize text-muted-foreground">
                        {label.replaceAll('_', ' ')}
                      </dt>
                      <dd className="font-semibold">
                        {value === null
                          ? '—'
                          : ['average', 'highest', 'lowest'].includes(label)
                            ? displayMarks(value)
                            : value}
                      </dd>
                    </div>
                  ))}
                </dl>
                {(history?.data?.length ?? 0) > 1 && (
                  <nav aria-label="Publication history" className="flex flex-wrap gap-3 text-sm">
                    {history?.data?.map((item) => (
                      <Link
                        className="text-primary underline"
                        aria-current={item.version === version ? 'page' : undefined}
                        key={item.version}
                        href={root + '?version=' + item.version + '#results'}
                      >
                        Version {item.version}
                      </Link>
                    ))}
                  </nav>
                )}
              </>
            ) : (
              <>
                <p className="text-sm text-muted-foreground">
                  {saved} of {participants.length} result statuses recorded. Every participant needs
                  a status before publishing.
                </p>
                {saved === participants.length && saved > 0 && (
                  <ExamForm
                    operation="publish"
                    fields={identity}
                    token={crypto.randomUUID()}
                    submit="Publish results"
                  >
                    <p className="text-sm">Publishing creates an immutable report revision.</p>
                  </ExamForm>
                )}
              </>
            )}
          </Card>
          {student && current && (
            <Card>
              <h3 className="mb-4 font-semibold">
                {student.student_name} · {published ? 'Correct published result' : 'Enter result'}
              </h3>
              <ExamForm
                key={student.student_id + '-' + exam.revision}
                operation={published ? 'correct' : 'mark'}
                fields={{ ...identity, student_id: student.student_id }}
                token={crypto.randomUUID()}
                submit={published ? 'Publish correction' : 'Save result'}
              >
                <ResultFields
                  result={results.get(student.student_id)}
                  max={exam.max_marks}
                  correction={published}
                />
              </ExamForm>
            </Card>
          )}
          <RegistryTable
            headers={['Student', 'Status', 'Marks', 'Grade', 'Rank', 'Action']}
            empty="No frozen participants."
            rows={participants.map((person) => {
              const result = results.get(person.student_id);
              const score = result?.rank;
              return {
                id: person.student_id,
                cells: [
                  <span key="student">
                    {person.student_name}
                    <small className="block text-muted-foreground">{person.public_code}</small>
                  </span>,
                  result ? statuses[result.status] : 'Unrecorded',
                  result?.marks == null ? '—' : displayMarks(result.marks),
                  result?.grade
                    ? result.grade + (result.passed ? ' · Pass' : ' · Below pass mark')
                    : '—',
                  score ?? '—',
                  <div key="actions" className="flex flex-wrap items-center gap-x-3">
                    {current && (
                      <Link
                        key="edit"
                        className="inline-flex min-h-11 items-center font-semibold text-primary"
                        href={root + '?student=' + person.student_id + '#results'}
                      >
                        {published ? 'Correct result' : result ? 'Edit result' : 'Enter result'}
                      </Link>
                    )}
                    {published && (
                      <Link
                        className="inline-flex min-h-11 items-center text-primary underline"
                        href={
                          '/students/' +
                          person.student_id +
                          '/progress?' +
                          new URLSearchParams({ exam: exam.id, revision: String(version) })
                        }
                      >
                        Report v{version}
                      </Link>
                    )}
                  </div>,
                ],
              };
            })}
          />
          {!published && (
            <Card>
              <details>
                <summary className="cursor-pointer font-semibold">Return to draft</summary>
                <div className="mt-4 max-w-xl">
                  <ExamForm
                    operation="reset"
                    fields={identity}
                    token={crypto.randomUUID()}
                    submit="Reset roster and draft results"
                  >
                    <TextField name="reason" label="Reason for resetting" maxLength={500} />
                    <label className="flex min-h-11 items-center gap-2 text-sm">
                      <input type="checkbox" name="confirm" value="true" required /> I reviewed the{' '}
                      {saved} draft results and understand they will be cleared.
                    </label>
                  </ExamForm>
                </div>
              </details>
            </Card>
          )}
        </section>
      )}
    </div>
  );
}

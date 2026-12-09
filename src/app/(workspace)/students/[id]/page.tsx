import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { PageHeading } from '@/components/page-heading';
import { RegistryTable, Status, studentFields, changeReason } from '@/components/registry/display';
import { RegistryForm } from '@/components/registry/form';
import { Placement } from '@/components/registry/placement';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import {
  param,
  registry,
  rupees,
  type Student,
  type Batch,
  type FeePlan,
  type Enrolment,
  type Term,
  type SearchParams,
} from '@/lib/registry/data';
import { rosterStatus } from '@/lib/registry/validation';

export const metadata = { title: 'Student profile' };

export default async function StudentProfile({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const [{ id: studentId }, search, { db, id, today }] = await Promise.all([
    params,
    searchParams,
    registry(),
  ]);
  if (!z.uuid().safeParse(studentId).success) notFound();
  const result = await db
    .from('students')
    .select('*')
    .eq('institute_id', id)
    .eq('id', studentId)
    .limit(1)
    .overrideTypes<Student[], { merge: false }>();
  if (result.error) throw new Error('Student profile unavailable');
  if (!result.data?.[0]) notFound();
  const row = result.data[0];
  const [batchesResponse, plansResponse, historyResponse, statusResponse] = await Promise.all([
    db
      .from('batches')
      .select('*')
      .eq('institute_id', id)
      .order('name')
      .overrideTypes<Batch[], { merge: false }>(),
    db
      .from('fee_plans')
      .select('*')
      .eq('institute_id', id)
      .order('effective_from', { ascending: false })
      .overrideTypes<FeePlan[], { merge: false }>(),
    db
      .from('enrolments')
      .select('*')
      .eq('institute_id', id)
      .eq('student_id', row.id)
      .order('joined_on', { ascending: false })
      .overrideTypes<Enrolment[], { merge: false }>(),
    db
      .from('student_status_events')
      .select('id,new_status,reason,effective_date')
      .eq('institute_id', id)
      .eq('student_id', row.id)
      .order('created_at', { ascending: false })
      .overrideTypes<
        { id: string; new_status: string; reason: string; effective_date: string }[],
        { merge: false }
      >(),
  ]);
  if (batchesResponse.error || plansResponse.error || historyResponse.error || statusResponse.error)
    throw new Error('Student history unavailable');
  const batches = batchesResponse.data ?? [];
  const history = historyResponse.data ?? [];
  const terms = history.length
    ? await db
        .from('enrolment_terms')
        .select('enrolment_id,monthly_paise,effective_from,override_reason')
        .eq('institute_id', id)
        .in(
          'enrolment_id',
          history.map((e) => e.id),
        )
        .order('effective_from', { ascending: false })
        .overrideTypes<Term[], { merge: false }>()
    : { data: [], error: null };
  if (terms.error) throw new Error('Agreed enrolment terms unavailable');
  const root = '/students/' + row.id;
  const mode =
    param(search, 'view') ||
    (param(search, 'destination') || param(search, 'transfer') ? 'enrolments' : 'overview');
  const active = history.filter((e) => rosterStatus(e, today) === 'Active');
  const releaseRows = history.filter((e) => !e.cancelled && (!e.closed_on || e.closed_on > today));
  const releaseCount = releaseRows.length;
  const releaseKey = releaseRows
    .map((e) => e.id + ':' + e.revision)
    .sort()
    .join(',');
  return (
    <div className="space-y-4">
      <PageHeading
        title={row.name}
        subtitle={row.public_code + ' · Grade ' + row.grade + ' · ' + row.school}
        actions={
          <>
            <Status value={row.archived_at ? 'Archived' : row.status} />
            <Button asChild variant="outline">
              <Link href="/students">All students</Link>
            </Button>
          </>
        }
      />
      <nav aria-label="Student profile sections" className="flex flex-wrap gap-2">
        {['Overview', 'Enrolments', 'Edit profile'].map((text, i) => {
          const view = ['overview', 'enrolments', 'edit'][i];
          return (
            <Button key={text} asChild variant={view === mode ? 'default' : 'outline'}>
              <Link href={root + '?view=' + view} aria-current={view === mode ? 'page' : undefined}>
                {text}
              </Link>
            </Button>
          );
        })}
        <Button asChild variant="outline">
          <Link href={'/fees?student=' + row.id}>Fee ledger</Link>
        </Button>
        <Button asChild variant="outline">
          <Link href={'/attendance/reports?student=' + row.id}>Attendance history</Link>
        </Button>
        <Button asChild variant="outline">
          <Link href={root + '/progress'}>Progress report</Link>
        </Button>
        <Button asChild variant="outline">
          <Link href={'/communications/consent?student=' + row.id}>Guardian consent</Link>
        </Button>
      </nav>
      {mode === 'edit' ? (
        <Card>
          <RegistryForm
            key={row.revision}
            action="student_edit"
            hidden={{ id: row.id, revision: String(row.revision) }}
            fields={studentFields(row)}
            submit="Save student details"
          />
        </Card>
      ) : mode === 'enrolments' ? (
        <>
          {row.status === 'active' && !row.archived_at && (
            <Placement
              studentId={row.id}
              batches={batches.filter(
                (b) => !b.archived_at && (!b.closing_date || b.closing_date >= today),
              )}
              plans={plansResponse.data ?? []}
              params={search}
              today={today}
              history={history}
            />
          )}
          <RegistryTable
            headers={[
              'Batch',
              'Enrolment ID',
              'Joining date',
              'Last active day',
              'Agreed monthly fee',
              'Status',
            ]}
            empty="No enrolment history yet."
            rows={history.map((e) => {
              const batch = batches.find((b) => b.id === e.batch_id);
              const term =
                terms.data?.find((t) => t.enrolment_id === e.id && t.effective_from <= today) ??
                terms.data?.find((t) => t.enrolment_id === e.id);
              return {
                id: e.id,
                cells: [
                  <Link
                    key="batch"
                    href={'/batches/' + e.batch_id}
                    className="font-semibold text-primary"
                  >
                    {batch?.name ?? 'Batch'}
                  </Link>,
                  e.id.slice(0, 8).toUpperCase(),
                  e.joined_on,
                  e.closed_on ?? '—',
                  term ? rupees(term.monthly_paise) : '—',
                  <Status key="state" value={rosterStatus(e, today)} />,
                ],
              };
            })}
          />
          {history
            .filter((e) => !e.cancelled && e.closed_on && e.closed_on < today)
            .map((e) => (
              <details
                key={'correction-' + e.id + '-' + e.revision}
                className="rounded-xl border border-border bg-card p-5"
              >
                <summary className="cursor-pointer text-sm font-semibold">
                  Correct historical dates · {batches.find((b) => b.id === e.batch_id)?.name} ·{' '}
                  {e.joined_on}
                </summary>
                <div className="mt-4">
                  <RegistryForm
                    action="date_correction"
                    hidden={{ id: e.id, revision: String(e.revision) }}
                    fields={[
                      {
                        name: 'start_on',
                        label: 'Corrected joining date',
                        type: 'date',
                        defaultValue: e.joined_on,
                      },
                      {
                        name: 'end_on',
                        label: 'Corrected last active day',
                        type: 'date',
                        defaultValue: e.closed_on ?? undefined,
                      },
                      changeReason,
                    ]}
                    review="Review the original period above. Saving updates date eligibility and records the previous dates in the audit trail."
                    submit="Save historical correction"
                  />
                </div>
              </details>
            ))}
          {history
            .filter((e) => !e.cancelled && (!e.closed_on || e.closed_on >= today))
            .map((e) => (
              <Card key={e.id + '-' + e.revision} className="space-y-4">
                <h2 className="font-bold">
                  {batches.find((b) => b.id === e.batch_id)?.name} · {e.joined_on}
                </h2>
                {e.joined_on > today ? (
                  <RegistryForm
                    action="cancel"
                    hidden={{ id: e.id, revision: String(e.revision) }}
                    fields={[changeReason]}
                    review="Cancellation leaves the record in history with no eligible days."
                    submit="Cancel scheduled enrolment"
                  />
                ) : (
                  <RegistryForm
                    action="close"
                    hidden={{ id: e.id, revision: String(e.revision) }}
                    fields={[
                      {
                        name: 'end_on',
                        label: 'Last active day (included)',
                        type: 'date',
                        defaultValue: e.closed_on ?? today,
                      },
                      changeReason,
                    ]}
                    review="The student remains on the roster through the last active day. This change preserves prior dates."
                    submit="Confirm release from this batch"
                  />
                )}
                {plansResponse.data?.some(
                  (plan) =>
                    plan.batch_id === e.batch_id &&
                    plan.effective_from > today &&
                    plan.effective_from > e.joined_on &&
                    (!e.closed_on || plan.effective_from <= e.closed_on),
                ) && (
                  <RegistryForm
                    action="term_adopt"
                    hidden={{ id: e.id, revision: String(e.revision) }}
                    fields={[
                      {
                        name: 'fee_plan_id',
                        label: 'Future plan',
                        options: plansResponse.data
                          .filter(
                            (plan) =>
                              plan.batch_id === e.batch_id &&
                              plan.effective_from > today &&
                              plan.effective_from > e.joined_on &&
                              (!e.closed_on || plan.effective_from <= e.closed_on),
                          )
                          .map((plan) => ({
                            value: plan.id,
                            label: plan.effective_from + ' · ' + rupees(plan.monthly_paise),
                          })),
                      },
                    ]}
                    review="The preceding term remains effective through the day before the new plan starts."
                    submit="Adopt plan for this enrolment"
                  />
                )}
                {e.joined_on <= today && row.status === 'active' && !row.archived_at && (
                  <Button asChild variant="outline">
                    <Link href={root + '?view=enrolments&transfer=' + e.id + '#placement'}>
                      Review transfer
                    </Link>
                  </Button>
                )}
              </Card>
            ))}
        </>
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <h2 className="mb-3 font-bold">Student details</h2>
              <dl className="grid grid-cols-2 gap-3 text-sm">
                {[
                  ['Father’s name', row.father_name],
                  ['Date of birth', row.birth_date],
                  ['Admission date', row.admission_date],
                  ['WhatsApp', row.whatsapp],
                  ['Alternate number', row.alternate_phone],
                  ['Address', row.address],
                  ['Notes', row.notes],
                ]
                  .filter(([, v]) => v)
                  .map(([k, v]) => (
                    <div key={k}>
                      <dt className="text-muted-foreground">{k}</dt>
                      <dd className="break-words">{v}</dd>
                    </div>
                  ))}
              </dl>
            </Card>
            <Card>
              <h2 className="mb-3 font-bold">Current enrolments</h2>
              {active.length ? (
                <ul className="space-y-2">
                  {active.map((e) => (
                    <li key={e.id}>
                      <Link className="text-primary" href={'/batches/' + e.batch_id}>
                        {batches.find((b) => b.id === e.batch_id)?.name ?? 'Batch'}
                      </Link>{' '}
                      · Joined {e.joined_on}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">No current enrolments.</p>
              )}
              <Button
                asChild
                variant={active.length || row.archived_at ? 'outline' : 'default'}
                className="mt-4"
              >
                <Link
                  href={
                    root +
                    '?view=enrolments' +
                    (!active.length && !row.archived_at ? '#placement' : '')
                  }
                >
                  {active.length || row.archived_at ? 'View enrolment history' : 'Add to batch'}
                </Link>
              </Button>
            </Card>
          </div>
          <Card className="space-y-4">
            <h2 className="font-bold">Student status and visibility</h2>
            <RegistryForm
              key={'status-' + row.revision}
              action="student_status"
              hidden={{ id: row.id, revision: String(row.revision) }}
              fields={[
                {
                  name: 'status',
                  label: 'Student status',
                  defaultValue: row.status === 'released' ? '' : row.status,
                  options: ['active', 'inactive'].map((v) => ({
                    value: v,
                    label: v[0].toUpperCase() + v.slice(1),
                  })),
                },
                changeReason,
              ]}
              submit="Save status"
            />
            {row.status !== 'released' && (
              <RegistryForm
                key={'release-' + row.revision}
                action="student_release"
                hidden={{
                  id: row.id,
                  revision: String(row.revision),
                  end_on: today,
                  affected: releaseKey,
                }}
                fields={[changeReason]}
                review={
                  releaseCount +
                  ' open or scheduled enrolment(s) will be closed through ' +
                  today +
                  ' or cancelled if they start later. The history remains visible.'
                }
                submit="Confirm student release"
              />
            )}
            <RegistryForm
              key={'archive-' + row.revision}
              action="student_archive"
              hidden={{ id: row.id, revision: String(row.revision) }}
              fields={[changeReason]}
              review="Archiving changes registry visibility and preserves the student’s dated enrolment history."
              submit={row.archived_at ? 'Restore visibility' : 'Confirm archive'}
            />
          </Card>
          <RegistryTable
            headers={['Status', 'Effective date', 'Reason']}
            empty="No recorded status changes."
            rows={(statusResponse.data ?? []).map((s) => ({
              id: s.id,
              cells: [<Status key="status" value={s.new_status} />, s.effective_date, s.reason],
            }))}
          />
        </>
      )}
    </div>
  );
}

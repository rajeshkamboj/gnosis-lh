import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { PageHeading } from '@/components/page-heading';
import {
  RegistryTable,
  Status,
  batchFields,
  changeReason,
  Pagination,
} from '@/components/registry/display';
import { RegistryForm } from '@/components/registry/form';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  paging,
  param,
  registry,
  rupees,
  weekdays,
  type Batch,
  type Enrolment,
  type FeePlan,
  type Term,
  type SearchParams,
} from '@/lib/registry/data';
import { dateSchema } from '@/lib/registry/validation';

type Session = {
  id: string;
  weekday: number;
  start_time: string;
  end_time: string;
  effective_from: string;
  effective_through: string | null;
};

export const metadata = { title: 'Batch profile' };

export default async function BatchProfile({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const [{ id: batchId }, search, { db, id, today }] = await Promise.all([
    params,
    searchParams,
    registry(),
  ]);
  if (!z.uuid().safeParse(batchId).success) notFound();
  const response = await db
    .from('batches')
    .select('*')
    .eq('institute_id', id)
    .eq('id', batchId)
    .limit(1)
    .overrideTypes<Batch[], { merge: false }>();
  if (response.error) throw new Error('Batch profile unavailable');
  if (!response.data?.[0]) notFound();
  const batch = response.data[0];
  const requestedDate = dateSchema.safeParse(param(search, 'date'));
  const date = requestedDate.success ? requestedDate.data : today;
  const closeDate = dateSchema.safeParse(param(search, 'close_date'));
  const tab = param(search, 'view') || 'roster';
  const { page, from, to } = paging(search);
  const [roster, plans, sessions, affected] = await Promise.all([
    db
      .from('enrolments')
      .select('id,student_id,joined_on,closed_on,students!inner(name,public_code)', {
        count: 'exact',
      })
      .eq('institute_id', id)
      .eq('batch_id', batch.id)
      .contains('eligible_dates', '[' + date + ',' + date + ']')
      .order('joined_on')
      .order('id')
      .range(from, to)
      .overrideTypes<
        (Pick<Enrolment, 'id' | 'student_id' | 'joined_on' | 'closed_on'> & {
          students: { name: string; public_code: string };
        })[],
        { merge: false }
      >(),
    db
      .from('fee_plans')
      .select('*')
      .eq('institute_id', id)
      .eq('batch_id', batch.id)
      .order('effective_from', { ascending: false })
      .overrideTypes<FeePlan[], { merge: false }>(),
    db
      .from('batch_sessions')
      .select('*')
      .eq('institute_id', id)
      .eq('batch_id', batch.id)
      .order('weekday')
      .order('effective_from', { ascending: false })
      .overrideTypes<Session[], { merge: false }>(),
    closeDate.success
      ? db
          .from('enrolments')
          .select('id,revision,joined_on,students!inner(name)', { count: 'exact' })
          .eq('institute_id', id)
          .eq('batch_id', batch.id)
          .eq('cancelled', false)
          .or('closed_on.is.null,closed_on.gt.' + closeDate.data)
          .order('id')
          .overrideTypes<
            { id: string; revision: number; joined_on: string; students: { name: string } }[],
            { merge: false }
          >()
      : Promise.resolve({ count: null, error: null, data: null }),
  ]);
  if (roster.error || plans.error || sessions.error || affected.error)
    throw new Error('Batch data unavailable');
  const entries = roster.data ?? [];
  const terms = entries.length
    ? await db
        .from('enrolment_terms')
        .select('enrolment_id,monthly_paise,effective_from,override_reason')
        .eq('institute_id', id)
        .in(
          'enrolment_id',
          entries.map((e) => e.id),
        )
        .lte('effective_from', date)
        .or('effective_through.is.null,effective_through.gte.' + date)
        .overrideTypes<Term[], { merge: false }>()
    : { data: [], error: null };
  if (terms.error) throw new Error('Roster terms unavailable');
  const state = batch.archived_at
    ? 'Archived'
    : batch.start_date > today
      ? 'Scheduled'
      : batch.closing_date && batch.closing_date < today
        ? 'Closed'
        : 'Active';
  const href = '/batches/' + batch.id;
  return (
    <div className="space-y-4">
      <PageHeading
        title={batch.name}
        subtitle={batch.subject + ' · Grade ' + batch.grade}
        actions={
          <>
            <Status value={state} />
            <Button asChild variant="outline">
              <Link href="/batches">All batches</Link>
            </Button>
            <Button asChild>
              <Link
                href={
                  tab === 'timetable'
                    ? href + '?view=roster'
                    : !sessions.data?.length && state !== 'Archived' && state !== 'Closed'
                      ? href + '?view=timetable'
                      : '/students'
                }
              >
                {tab === 'timetable'
                  ? 'Open roster'
                  : !sessions.data?.length && state !== 'Archived' && state !== 'Closed'
                    ? 'Set timetable'
                    : 'Find a student to enrol'}
              </Link>
            </Button>
          </>
        }
      />
      <nav aria-label="Batch sections" className="flex flex-wrap gap-2">
        {['Roster', 'Timetable', 'Fee plans', 'Manage'].map((label, i) => {
          const value = ['roster', 'timetable', 'plans', 'manage'][i];
          return (
            <Button asChild key={value} variant={value === tab ? 'default' : 'outline'}>
              <Link
                href={href + '?view=' + value}
                aria-current={value === tab ? 'page' : undefined}
              >
                {label}
              </Link>
            </Button>
          );
        })}
        <Button asChild variant="outline">
          <Link href={'/exams?batch=' + batch.id}>Batch exams</Link>
        </Button>
      </nav>
      {tab === 'timetable' ? (
        <>
          <RegistryTable
            headers={['Weekday', 'Starts', 'Ends', 'Effective from', 'Effective through']}
            empty="No teaching sessions have been scheduled."
            rows={(sessions.data ?? []).map((s) => ({
              id: s.id,
              cells: [
                weekdays[s.weekday - 1],
                s.start_time.slice(0, 5),
                s.end_time.slice(0, 5),
                s.effective_from,
                s.effective_through ?? '—',
              ],
            }))}
          />
          <Card className="space-y-4">
            <h2 className="font-bold">Schedule a weekly session</h2>
            <RegistryForm
              action="schedule"
              hidden={{ id: batch.id }}
              fields={[
                {
                  name: 'weekday',
                  label: 'Weekday',
                  options: weekdays.map((day, index) => ({ label: day, value: String(index + 1) })),
                },
                {
                  name: 'start_on',
                  label: 'Effective from',
                  type: 'date',
                  defaultValue: batch.start_date > today ? batch.start_date : today,
                },
                { name: 'starts_at', label: 'Local start time', type: 'time' },
                { name: 'ends_at', label: 'Local end time', type: 'time' },
              ]}
              submit="Save timetable period"
            />
          </Card>
        </>
      ) : tab === 'plans' ? (
        <>
          <RegistryTable
            headers={['Effective from', 'Monthly fee']}
            empty="No fee plans found."
            rows={(plans.data ?? []).map((p) => ({
              id: p.id,
              cells: [p.effective_from, rupees(p.monthly_paise)],
            }))}
          />
          <Card className="space-y-4">
            <h2 className="font-bold">Publish a future plan</h2>
            <RegistryForm
              action="fee_plan"
              hidden={{ id: batch.id }}
              fields={[
                { name: 'start_on', label: 'Effective from', type: 'date' },
                { name: 'monthly_paise', label: 'Monthly fee (₹)' },
              ]}
              review="Applies to new enrolments from the effective date. Existing agreed terms stay in place."
              submit="Publish plan"
            />
          </Card>
        </>
      ) : tab === 'manage' ? (
        <>
          <Card className="space-y-4">
            <h2 className="font-bold">Batch details</h2>
            <p className="text-sm text-muted-foreground">
              First active day {batch.start_date}
              {batch.closing_date ? ' · Last active day ' + batch.closing_date : ''}
            </p>
            <RegistryForm
              key={batch.revision}
              action="batch_edit"
              hidden={{ id: batch.id, revision: String(batch.revision) }}
              fields={batchFields(batch)}
              submit="Save batch details"
            />
          </Card>
          <Card>
            <RegistryForm
              key={'archive-' + batch.revision}
              action="batch_archive"
              hidden={{ id: batch.id, revision: String(batch.revision) }}
              fields={[changeReason]}
              review="Archiving hides this batch in the default registry and preserves enrolments and dated rosters."
              submit={batch.archived_at ? 'Restore visibility' : 'Confirm archive'}
            />
          </Card>
          {!batch.closing_date && (
            <Card className="space-y-4">
              <h2 className="font-bold">Review batch closure</h2>
              <form className="flex flex-wrap items-end gap-3">
                <input type="hidden" name="view" value="manage" />
                <label className="text-sm">
                  Last active day
                  <Input
                    className="mt-1"
                    name="close_date"
                    type="date"
                    defaultValue={closeDate.success ? closeDate.data : today}
                    required
                  />
                </label>
                <Button type="submit" variant="outline">
                  Check affected enrolments
                </Button>
              </form>
              {closeDate.success &&
                (affected.count !== (affected.data?.length ?? 0) ? (
                  <p className="text-sm text-destructive">
                    The complete impact list is unavailable. Reload the preview.
                  </p>
                ) : (
                  <>
                    {!!affected.data?.length && (
                      <ul className="max-h-60 divide-y divide-border overflow-y-auto rounded-md border border-border">
                        {affected.data.map((row) => (
                          <li key={row.id} className="flex justify-between gap-3 p-3 text-sm">
                            <span>{row.students.name}</span>
                            <span className="text-muted-foreground">
                              {row.joined_on > closeDate.data
                                ? 'Cancel scheduled enrolment'
                                : 'Set last active day'}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                    <RegistryForm
                      key={closeDate.data}
                      action="batch_close"
                      hidden={{
                        id: batch.id,
                        revision: String(batch.revision),
                        end_on: closeDate.data,
                        affected: (affected.data ?? [])
                          .map((row) => row.id + ':' + row.revision)
                          .join(','),
                      }}
                      fields={[changeReason]}
                      review={
                        closeDate.data +
                        ' will be the last active day. ' +
                        (affected.count ?? 0) +
                        ' enrolment(s) will be updated in the same transaction.'
                      }
                      submit="Confirm batch closure"
                    />
                  </>
                ))}
            </Card>
          )}
        </>
      ) : (
        <>
          <Card>
            <form className="flex flex-wrap items-end gap-3">
              <label className="text-sm">
                Roster date
                <Input className="mt-1" name="date" type="date" defaultValue={date} required />
              </label>
              <Button type="submit" variant="outline">
                Show roster
              </Button>
            </form>
          </Card>
          <RegistryTable
            headers={[
              'Student',
              'Student ID',
              'Enrolment ID',
              'Joined',
              'Last active day',
              'Agreed monthly fee',
            ]}
            empty="No students are eligible for this batch on that date."
            rows={entries.map((e) => {
              const term = terms.data?.find((t) => t.enrolment_id === e.id);
              return {
                id: e.id,
                cells: [
                  <Link
                    key="name"
                    href={'/students/' + e.student_id + '?view=enrolments'}
                    className="font-semibold text-primary"
                  >
                    {e.students.name}
                  </Link>,
                  e.students.public_code,
                  e.id.slice(0, 8).toUpperCase(),
                  e.joined_on,
                  e.closed_on ?? '—',
                  term ? rupees(term.monthly_paise) : '—',
                ],
              };
            })}
          />
          <Pagination path={href} page={page} count={roster.count ?? 0} filters={{ date }} />
        </>
      )}
    </div>
  );
}

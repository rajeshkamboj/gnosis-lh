import Link from 'next/link';
import { PageHeading } from '@/components/page-heading';
import { RegistryTable, Pagination, Status } from '@/components/registry/display';
import { selectClass } from '@/components/registry/styles';
import { Button } from '@/components/ui/button';
import { FilterToolbar } from '@/components/registry/filter-toolbar';
import { Input } from '@/components/ui/input';
import {
  grades,
  paging,
  param,
  registry,
  rupees,
  weekdays,
  type SearchParams,
  type Batch,
  type FeePlan,
} from '@/lib/registry/data';

export const metadata = { title: 'Batches' };

export default async function Batches({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const [{ db, id, today }, params] = await Promise.all([registry(), searchParams]);
  const { from, to, page } = paging(params);
  const grade = param(params, 'grade');
  const status = param(params, 'status') || 'active';
  const subject = param(params, 'subject').replace(/[%_]/g, '').slice(0, 100);
  const q = param(params, 'q').replace(/[%_]/g, '').slice(0, 100);
  let query = db.from('batches').select('*', { count: 'exact' }).eq('institute_id', id);
  if (status === 'archived') query = query.not('archived_at', 'is', null);
  else query = query.is('archived_at', null);
  if (status === 'active')
    query = query.lte('start_date', today).or('closing_date.is.null,closing_date.gte.' + today);
  if (status === 'closed') query = query.lt('closing_date', today);
  if (status === 'scheduled') query = query.gt('start_date', today);
  if (grade && grades.some((option) => option.value === grade))
    query = query.eq('grade', Number(grade));
  if (subject) query = query.ilike('subject', '%' + subject + '%');
  if (q) query = query.ilike('name', '%' + q + '%');
  const { data, error, count } = await query
    .order('name')
    .order('id')
    .range(from, to)
    .overrideTypes<Batch[], { merge: false }>();
  if (error) throw new Error('Batch registry unavailable');
  const ids = (data ?? []).map((b) => b.id);
  const [plans, sessions] = ids.length
    ? await Promise.all([
        db
          .from('fee_plans')
          .select('*')
          .eq('institute_id', id)
          .in('batch_id', ids)
          .lte('effective_from', today)
          .order('effective_from', { ascending: false })
          .overrideTypes<FeePlan[], { merge: false }>(),
        db
          .from('batch_sessions')
          .select('batch_id,weekday')
          .eq('institute_id', id)
          .in('batch_id', ids)
          .lte('effective_from', today)
          .or('effective_through.is.null,effective_through.gte.' + today)
          .order('weekday')
          .overrideTypes<{ batch_id: string; weekday: number }[], { merge: false }>(),
      ])
    : [
        { data: [], error: null },
        { data: [], error: null },
      ];
  if (plans.error || sessions.error) throw new Error('Batch schedule or plans unavailable');
  return (
    <div className="space-y-4">
      <PageHeading
        title="Batches"
        subtitle="Manage batch schedules, plans and dated rosters."
        actions={
          <Button asChild>
            <Link href="/batches/new">Create batch</Link>
          </Button>
        }
      />
      <FilterToolbar
        path="/batches"
        chips={[
          q && 'Search: ' + q,
          subject && 'Subject: ' + subject,
          grade && 'Grade ' + grade,
          status !== 'active' && 'Status: ' + status,
        ].filter((chip): chip is string => Boolean(chip))}
        advanced={
          <>
            <label className="text-sm">
              Subject
              <Input
                name="subject"
                defaultValue={subject}
                placeholder="All subjects"
                className="mt-1"
              />
            </label>
            <label className="text-sm">
              Grade
              <select name="grade" defaultValue={grade} className={selectClass + ' mt-1'}>
                <option value="">All grades</option>
                {grades.map((g) => (
                  <option key={g.value} value={g.value}>
                    {g.label}
                  </option>
                ))}
              </select>
            </label>
          </>
        }
      >
        <label className="text-sm">
          Search batches
          <Input name="q" defaultValue={q} placeholder="Batch name" className="mt-1" />
        </label>
        <label className="text-sm">
          Status
          <select name="status" defaultValue={status} className={selectClass + ' mt-1'}>
            <option value="active">Active</option>
            <option value="scheduled">Scheduled</option>
            <option value="closed">Closed</option>
            <option value="all">All visible</option>
            <option value="archived">Archived</option>
          </select>
        </label>
      </FilterToolbar>
      <RegistryTable
        headers={['Batch', 'Subject', 'Grade', 'Weekly schedule', 'Monthly plan', 'Status']}
        empty={
          q || subject || grade || status !== 'active'
            ? 'No batches match these filters.'
            : 'No active batches yet.'
        }
        emptyAction={
          q || subject || grade || status !== 'active' ? (
            <Link href="/batches" className="font-semibold text-primary">
              Clear filters
            </Link>
          ) : (
            <Link href="/batches/new" className="font-semibold text-primary">
              Create a batch
            </Link>
          )
        }
        rows={(data ?? []).map((b) => {
          const plan = plans.data?.find((p) => p.batch_id === b.id);
          const days = sessions.data
            ?.filter((s) => s.batch_id === b.id)
            .map((s) => weekdays[s.weekday - 1].slice(0, 3));
          const state = b.archived_at
            ? 'Archived'
            : b.start_date > today
              ? 'Scheduled'
              : b.closing_date && b.closing_date < today
                ? 'Closed'
                : 'Active';
          return {
            id: b.id,
            cells: [
              <Link key="name" href={'/batches/' + b.id} className="font-semibold text-primary">
                {b.name}
              </Link>,
              b.subject,
              b.grade,
              days?.join(' / ') || '—',
              plan ? rupees(plan.monthly_paise) : '—',
              <Status key="state" value={state} />,
            ],
          };
        })}
      />
      <Pagination
        path="/batches"
        page={page}
        count={count ?? 0}
        filters={{ q, grade, subject, status }}
      />
    </div>
  );
}

import Link from 'next/link';
import { ClipboardList, Plus } from 'lucide-react';
import { PageHeading } from '@/components/page-heading';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { RegistryTable, Status } from '@/components/registry/display';
import { selectClass } from '@/components/registry/styles';
import { paging, param, type SearchParams } from '@/lib/registry/data';
import { uuid } from '@/lib/attendance/queries';
import { examWorkspace, missingExamSchema } from '@/lib/exams/data';
import { states, type Exam } from '@/lib/exams/model';

export const metadata = { title: 'Examinations' };

export default async function Exams({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const [{ db, id, batches }, params] = await Promise.all([examWorkspace(), searchParams]);
  const batch = uuid(param(params, 'batch'));
  const state = param(params, 'state');
  const { page, from, to } = paging(params);
  let query = db
    .from('exams')
    .select('*', { count: 'exact' })
    .eq('institute_id', id)
    .order('exam_on', { ascending: false })
    .order('id')
    .range(from, to);
  if (batch) query = query.eq('batch_id', batch);
  if (Object.hasOwn(states, state)) query = query.eq('state', state);
  const { data, error, count } = await query.overrideTypes<Exam[], { merge: false }>();
  const missing = missingExamSchema(error);
  if (error && !missing) throw new Error('Examinations could not be loaded');
  const route = (next: number) =>
    '/exams?' +
    new URLSearchParams({
      page: String(next),
      ...(batch ? { batch } : {}),
      ...(state ? { state } : {}),
    });
  return (
    <div className="space-y-4">
      <PageHeading
        title="Examinations"
        subtitle="Schedule exams, select participants, and publish results."
        actions={
          !missing && (
            <Button asChild>
              <Link href={'/exams/new' + (batch ? '?batch=' + batch : '')}>
                <Plus aria-hidden="true" />
                Create exam
              </Link>
            </Button>
          )
        }
      />
      {missing ? (
        <Card>Examinations will be available after the database update.</Card>
      ) : (
        <>
          <Card>
            <form className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
              <label className="grid gap-1 text-sm font-medium">
                Batch
                <select name="batch" className={selectClass} defaultValue={batch ?? ''}>
                  <option value="">All batches</option>
                  {batches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1 text-sm font-medium">
                Status
                <select name="state" className={selectClass} defaultValue={state}>
                  <option value="">All statuses</option>
                  {Object.entries(states).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <Button variant="outline">Apply filters</Button>
            </form>
          </Card>
          <RegistryTable
            headers={['Exam', 'Batch', 'Date', 'Mode', 'Status']}
            empty={batch || state ? 'No exams match these filters.' : 'No examinations yet.'}
            emptyAction={
              batch || state ? (
                <Link href="/exams" className="font-semibold text-primary">
                  Clear filters
                </Link>
              ) : (
                <Link href="/exams/new" className="font-semibold text-primary">
                  Schedule your first exam
                </Link>
              )
            }
            rows={(data ?? []).map((e) => ({
              id: e.id,
              cells: [
                <Link
                  key="exam"
                  className="inline-flex items-center gap-2 font-semibold text-primary"
                  href={'/exams/' + e.id}
                >
                  <ClipboardList className="size-4" aria-hidden="true" />
                  {e.title}
                </Link>,
                batches.find((b) => b.id === e.batch_id)?.name ?? '—',
                e.exam_on,
                e.mode === 'full' ? 'Full batch' : 'Selected students',
                <Status key="state" value={states[e.state]} />,
              ],
            }))}
          />
          <nav aria-label="Exam pages" className="flex gap-3">
            {page > 1 && (
              <Button asChild variant="outline">
                <Link href={route(page - 1)}>Previous</Link>
              </Button>
            )}
            {(count ?? 0) > to + 1 && (
              <Button asChild variant="outline">
                <Link href={route(page + 1)}>Next</Link>
              </Button>
            )}
          </nav>
        </>
      )}
    </div>
  );
}

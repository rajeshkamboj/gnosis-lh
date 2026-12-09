import Link from 'next/link';
import { PageHeading } from '@/components/page-heading';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { param, paging, registry, type SearchParams } from '@/lib/registry/data';
import { RegistryTable } from '@/components/registry/display';

export const metadata = { title: 'Reports' };

export default async function Reports({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const [{ db, id }, params] = await Promise.all([registry(), searchParams]);
  const search = param(params, 'q').trim().slice(0, 100);
  const { page, from, to } = paging(params);
  let query = db
    .from('students')
    .select('id,public_code,name,grade', { count: 'exact' })
    .eq('institute_id', id)
    .order('name')
    .order('id')
    .range(from, to);
  if (search) query = query.ilike('name', '%' + search.replace(/[%_\\]/g, '\\$&') + '%');
  const { data, error, count } = await query.overrideTypes<
    { id: string; public_code: string; name: string; grade: number }[],
    { merge: false }
  >();
  if (error) throw new Error('Report directory unavailable');
  const route = (next: number) =>
    '/reports?' + new URLSearchParams({ q: search, page: String(next) });
  return (
    <div className="space-y-4">
      <PageHeading
        title="Reports"
        subtitle="Open financial, academic progress or attendance reports."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild>
              <Link href="/reports/finance">Financial reports</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/attendance/reports">Attendance reports</Link>
            </Button>
          </div>
        }
      />
      <Card>
        <form className="flex flex-wrap items-end gap-2">
          <label className="grid min-w-56 gap-1 text-sm font-medium">
            Student name
            <Input name="q" defaultValue={search} maxLength={100} />
          </label>
          <Button variant="outline">Search</Button>
        </form>
      </Card>
      <RegistryTable
        headers={['Student', 'Code', 'Grade', 'Report']}
        empty={search ? 'No students match this search.' : 'No student progress reports yet.'}
        emptyAction={
          search ? (
            <Link href="/reports" className="font-semibold text-primary">
              Clear search
            </Link>
          ) : (
            <Link href="/students/new" className="font-semibold text-primary">
              Add a student
            </Link>
          )
        }
        rows={(data ?? []).map((s) => ({
          id: s.id,
          cells: [
            s.name,
            s.public_code,
            s.grade,
            <Link
              key="progress"
              href={'/students/' + s.id + '/progress'}
              className="inline-flex min-h-11 items-center font-semibold text-primary"
            >
              Progress report
            </Link>,
          ],
        }))}
      />
      <nav aria-label="Report directory pages" className="flex gap-2">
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
    </div>
  );
}

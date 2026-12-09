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
  type SearchParams,
  type Student,
} from '@/lib/registry/data';
import { z } from 'zod';

export const metadata = { title: 'Students' };

export default async function Students({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const [{ db, id, today }, params] = await Promise.all([registry(), searchParams]);
  const { page, from, to } = paging(params);
  const batch = param(params, 'batch');
  const status = param(params, 'status') || 'active';
  const grade = param(params, 'grade');
  const school = param(params, 'school').replace(/[%_]/g, '').slice(0, 120);
  const q = param(params, 'q')
    .replace(/[^\p{L}\p{N} +'-]/gu, '')
    .slice(0, 80)
    .trim();
  const useBatch = z.uuid().safeParse(batch).success;
  const columns = 'id,public_code,name,school,grade,status,archived_at';
  let query = db
    .from('students')
    .select(useBatch ? columns + ',enrolments!inner(id)' : columns, { count: 'exact' })
    .eq('institute_id', id);
  if (status === 'archived') query = query.not('archived_at', 'is', null);
  else {
    query = query.is('archived_at', null);
    if (['active', 'inactive', 'released'].includes(status)) query = query.eq('status', status);
  }
  if (grade && grades.some((option) => option.value === grade))
    query = query.eq('grade', Number(grade));
  if (school) query = query.ilike('school', '%' + school + '%');
  if (q)
    query = query.or(
      'name.ilike.%' +
        q +
        '%,public_code.ilike.%' +
        q +
        '%,whatsapp.ilike.%' +
        q +
        '%,alternate_phone.ilike.%' +
        q +
        '%',
    );
  if (useBatch)
    query = query
      .eq('enrolments.batch_id', batch)
      .contains('enrolments.eligible_dates', '[' + today + ',' + today + ']');
  const [{ data, error, count }, { data: batches, error: batchError }] = await Promise.all([
    query
      .order('name')
      .order('id')
      .range(from, to)
      .overrideTypes<
        Pick<
          Student,
          'id' | 'name' | 'public_code' | 'school' | 'grade' | 'status' | 'archived_at'
        >[],
        { merge: false }
      >(),
    db
      .from('batches')
      .select('id,name')
      .eq('institute_id', id)
      .order('name')
      .overrideTypes<{ id: string; name: string }[], { merge: false }>(),
  ]);
  if (error || batchError) throw new Error('Student registry unavailable');
  const ids = (data ?? []).map((student) => student.id);
  const memberships = ids.length
    ? await db
        .from('enrolments')
        .select('student_id,batches!inner(name)')
        .eq('institute_id', id)
        .in('student_id', ids)
        .contains('eligible_dates', '[' + today + ',' + today + ']')
        .overrideTypes<{ student_id: string; batches: { name: string } }[], { merge: false }>()
    : { data: [], error: null };
  if (memberships.error) throw new Error('Student batch memberships unavailable');
  return (
    <div className="space-y-4">
      <PageHeading
        title="Students"
        subtitle="Find students by name, student ID or contact number."
        actions={
          <>
            <Button asChild variant="outline">
              <Link href="/students/import">Import students</Link>
            </Button>
            <Button asChild>
              <Link href="/students/new">Add student</Link>
            </Button>
          </>
        }
      />
      <FilterToolbar
        path="/students"
        chips={[
          q && 'Search: ' + q,
          school && 'School: ' + school,
          grade && 'Grade ' + grade,
          useBatch &&
            'Batch: ' + (batches?.find((row) => row.id === batch)?.name ?? 'Selected batch'),
          status !== 'active' && 'Status: ' + status,
        ].filter((chip): chip is string => Boolean(chip))}
        advanced={
          <>
            <label className="text-sm">
              School
              <Input
                name="school"
                defaultValue={school}
                placeholder="All schools"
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
            <label className="text-sm">
              Status
              <select name="status" defaultValue={status} className={selectClass + ' mt-1'}>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
                <option value="released">Released</option>
                <option value="all">All visible</option>
                <option value="archived">Archived</option>
              </select>
            </label>
          </>
        }
      >
        <label className="text-sm">
          Search students
          <Input name="q" defaultValue={q} placeholder="Name, ID or phone" className="mt-1" />
        </label>
        <label className="text-sm">
          Batch
          <select name="batch" defaultValue={batch} className={selectClass + ' mt-1'}>
            <option value="">All batches</option>
            {batches?.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
      </FilterToolbar>
      <RegistryTable
        headers={['Student', 'Student ID', 'Grade', 'School', 'Current batches', 'Status']}
        empty={
          q || school || grade || useBatch || status !== 'active'
            ? 'No students match these filters.'
            : 'No active students yet.'
        }
        emptyAction={
          q || school || grade || useBatch || status !== 'active' ? (
            <Link href="/students" className="font-semibold text-primary">
              Clear filters
            </Link>
          ) : (
            <Link href="/students/new" className="font-semibold text-primary">
              Add a student
            </Link>
          )
        }
        rows={(data ?? []).map((row) => ({
          id: row.id,
          cells: [
            <Link key="name" href={'/students/' + row.id} className="font-semibold text-primary">
              {row.name}
            </Link>,
            row.public_code,
            row.grade,
            row.school,
            memberships.data
              ?.filter((link) => link.student_id === row.id)
              .map((link) => link.batches.name)
              .sort()
              .join(', ') || '—',
            <Status key="status" value={row.archived_at ? 'archived' : row.status} />,
          ],
        }))}
      />
      <Pagination
        path="/students"
        page={page}
        count={count ?? 0}
        filters={{ q, school, grade, batch, status }}
      />
    </div>
  );
}

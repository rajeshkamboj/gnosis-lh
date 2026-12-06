import type { Metadata } from 'next';
import { DashboardOverview } from '@/components/dashboard';
import { PageHeading } from '@/components/page-heading';
import { registry } from '@/lib/registry/data';

export const metadata: Metadata = { title: 'Dashboard' };

export default async function Dashboard() {
  const { db, id, today } = await registry();
  const [students, batches] = await Promise.all([
    db
      .from('students')
      .select('id', { count: 'exact', head: true })
      .eq('institute_id', id)
      .eq('status', 'active')
      .is('archived_at', null),
    db
      .from('batches')
      .select('id', { count: 'exact', head: true })
      .eq('institute_id', id)
      .is('archived_at', null)
      .lte('start_date', today)
      .or('closing_date.is.null,closing_date.gte.' + today),
  ]);
  if (students.error || batches.error) throw new Error('Dashboard registry totals unavailable');
  return (
    <>
      <PageHeading
        title="Dashboard"
        subtitle="Attendance, collections and upcoming work at a glance."
      />
      <DashboardOverview studentCount={students.count ?? 0} batchCount={batches.count ?? 0} />
    </>
  );
}

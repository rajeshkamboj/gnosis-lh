import type { Metadata } from 'next';
import { DashboardOverview } from '@/components/dashboard';
import { PageHeading } from '@/components/page-heading';
import { registry, rupees } from '@/lib/registry/data';

export const metadata: Metadata = { title: 'Dashboard' };

export default async function Dashboard() {
  const { db, id, today } = await registry();
  const [students, batches, finance] = await Promise.all([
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
    db.rpc('finance_dashboard', {
      p_tenant: id,
      p_month_start: today.slice(0, 7) + '-01',
      p_today: today,
    }),
  ]);
  if (students.error || batches.error || finance.error)
    throw new Error('Dashboard registry totals unavailable');
  return (
    <>
      <PageHeading
        title="Dashboard"
        subtitle="Attendance, collections and upcoming work at a glance."
      />
      <DashboardOverview
        studentCount={students.count ?? 0}
        batchCount={batches.count ?? 0}
        feeCollections={rupees(Number(finance.data?.collected_paise ?? 0))}
        feeDue={rupees(Number(finance.data?.due_paise ?? 0))}
      />
    </>
  );
}

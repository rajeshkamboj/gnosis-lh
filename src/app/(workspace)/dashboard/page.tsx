import type { Metadata } from 'next';
import { DashboardOverview } from '@/components/dashboard';
import { PageHeading } from '@/components/page-heading';
import { registry, rupees } from '@/lib/registry/data';
import { todaySchema } from '@/lib/attendance/model';
import { missingAttendance } from '@/lib/attendance/queries';

export const metadata: Metadata = { title: 'Dashboard' };

export default async function Dashboard() {
  const { db, id, today } = await registry();
  const [students, batches, finance, attendance, holidays] = await Promise.all([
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
    db.rpc('attendance_dashboard', { p_tenant: id, p_day: today }),
    db
      .from('holidays')
      .select('id,title,holiday_on')
      .eq('institute_id', id)
      .gte('holiday_on', today)
      .is('withdrawn_at', null)
      .order('holiday_on')
      .order('id')
      .limit(5)
      .overrideTypes<{ id: string; title: string; holiday_on: string }[], { merge: false }>(),
  ]);
  if (students.error || batches.error || finance.error)
    throw new Error('Dashboard registry totals unavailable');
  const daily = todaySchema.safeParse(attendance.data);
  const missingHolidays = holidays.error?.code === 'PGRST205' || holidays.error?.code === '42P01';
  if (
    (attendance.error && !missingAttendance(attendance.error)) ||
    (holidays.error && !missingHolidays)
  )
    throw new Error('Dashboard attendance data unavailable');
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
        daily={daily.success ? daily.data : null}
        holidays={holidays.data ?? []}
      />
    </>
  );
}

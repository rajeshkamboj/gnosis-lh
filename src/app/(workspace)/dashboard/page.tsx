import type { Metadata } from 'next';
import { DashboardOverview } from '@/components/dashboard';
import { PageHeading } from '@/components/page-heading';
import { requireWorkspace } from '@/lib/auth/session';

export const metadata: Metadata = { title: 'Dashboard' };

export default async function Dashboard() {
  await requireWorkspace();
  return (
    <>
      <PageHeading
        title="Dashboard"
        subtitle="Attendance, collections and upcoming work at a glance."
      />
      <DashboardOverview />
    </>
  );
}

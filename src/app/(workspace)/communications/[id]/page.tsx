import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { PageHeading } from '@/components/page-heading';
import { Handoff } from '@/components/communications/handoff';
import { targetState, missingCommunications, type TargetState } from '@/lib/communications/data';
import { requireWorkspace } from '@/lib/auth/session';
import { uuid } from '@/lib/attendance/queries';

export const metadata = { title: 'Prepared message' };

export default async function PreparedMessage({ params }: { params: Promise<{ id: string }> }) {
  const [route, ctx] = await Promise.all([params, requireWorkspace()]);
  const id = uuid(route.id);
  if (!id) notFound();
  const { data, error } = await ctx.client
    .from('announcements')
    .select('id,title,announcement_targets(handed_off_at,confirmed_sent_at)')
    .eq('institute_id', ctx.institute.id)
    .eq('id', id)
    .limit(1)
    .overrideTypes<
      { id: string; title: string; announcement_targets: TargetState[] }[],
      { merge: false }
    >();
  if (missingCommunications(error))
    return <Card>Communication will be available after the database update.</Card>;
  if (error) throw new Error('Prepared message could not be loaded');
  const row = data?.[0];
  if (!row) notFound();
  return (
    <div className="max-w-3xl space-y-4">
      <PageHeading
        title={row.title}
        subtitle="Preview and handoff"
        actions={
          <Button variant="outline" asChild>
            <Link href="/communications">All messages</Link>
          </Button>
        }
      />
      <Handoff
        id={row.id}
        institute={ctx.institute.name}
        initial={targetState(row.announcement_targets[0])}
      />
    </div>
  );
}

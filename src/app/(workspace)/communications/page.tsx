import Link from 'next/link';
import { PageHeading } from '@/components/page-heading';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { RegistryTable, Status } from '@/components/registry/display';
import { Compose, type ReceiptChoice } from '@/components/communications/compose';
import {
  missingCommunications,
  studentChoices,
  targetState,
  type TargetState,
} from '@/lib/communications/data';
import { labels, type Kind } from '@/lib/communications/model';
import { param, registry, type SearchParams } from '@/lib/registry/data';
import { uuid } from '@/lib/attendance/queries';

export const metadata = { title: 'Communication' };

export default async function Communications({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const [ctx, search] = await Promise.all([registry(), searchParams]);
  const { db, id } = ctx;
  const query = param(search, 'q').trim().slice(0, 80);
  const selected = uuid(param(search, 'student'));
  const [students, batches, receipts, history, individual] = await Promise.all([
    studentChoices(ctx, query),
    db
      .from('batches')
      .select('id,name')
      .eq('institute_id', id)
      .order('name')
      .limit(500)
      .overrideTypes<{ id: string; name: string }[], { merge: false }>(),
    db
      .from('finance_payment_balances')
      .select('id,student_id,receipt_number,cash_on')
      .eq('institute_id', id)
      .eq('corrected_paise', 0)
      .order('cash_on', { ascending: false })
      .order('id')
      .limit(500)
      .overrideTypes<ReceiptChoice[], { merge: false }>(),
    db
      .from('announcements')
      .select('id,title,kind,prepared_at,announcement_targets(handed_off_at,confirmed_sent_at)')
      .eq('institute_id', id)
      .order('prepared_at', { ascending: false })
      .limit(25)
      .overrideTypes<
        {
          id: string;
          title: string;
          kind: Kind;
          prepared_at: string;
          announcement_targets: TargetState[];
        }[],
        { merge: false }
      >(),
    selected ? studentChoices(ctx, '', selected) : null,
  ]);
  const commandsUnavailable = missingCommunications(history.error);
  if (
    [students, batches, receipts, individual].some((r) => r?.error) ||
    (history.error && !commandsUnavailable)
  )
    throw new Error('Communication could not be loaded');
  const choices = [
    ...new Map(
      [...(individual?.data ?? []), ...(students.data ?? [])].map((row) => [row.id, row]),
    ).values(),
  ];
  return (
    <div className="space-y-4">
      <PageHeading
        title="Communication"
        subtitle="Review recipients, prepare cards, and hand off messages to WhatsApp."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" asChild>
              <Link href="/communications/consent">Guardian consent</Link>
            </Button>
            <Button variant="outline" asChild>
              <Link href="/communications/payee">Payment QR</Link>
            </Button>
          </div>
        }
      />
      {commandsUnavailable ? (
        <Card>Communication will be available after the database update.</Card>
      ) : (
        <>
          <Compose
            query={query}
            students={choices}
            batches={batches.data ?? []}
            receipts={receipts.data ?? []}
            initialStudent={individual?.data?.[0]?.id}
          />
          <h2 className="font-bold">Recent prepared messages</h2>
          <RegistryTable
            headers={['Message', 'Template', 'Status']}
            empty="No messages have been prepared."
            rows={(history.data ?? []).map((row) => ({
              id: row.id,
              cells: [
                <Link
                  className="font-semibold text-primary"
                  key="title"
                  href={'/communications/' + row.id}
                >
                  {row.title}
                </Link>,
                labels[row.kind],
                <Status key="status" value={targetState(row.announcement_targets[0])} />,
              ],
            }))}
          />
        </>
      )}
    </div>
  );
}

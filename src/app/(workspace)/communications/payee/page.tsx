import Link from 'next/link';
import { PageHeading } from '@/components/page-heading';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { PayeeForm } from '@/components/communications/settings';
import { missingCommunications } from '@/lib/communications/data';
import { registry } from '@/lib/registry/data';

export const metadata = { title: 'Payment QR' };

export default async function Payee() {
  const { db, id } = await registry();
  const { data, error } = await db
    .from('communication_settings')
    .select('upi_address,payee')
    .eq('institute_id', id)
    .limit(1)
    .overrideTypes<{ upi_address: string; payee: string }[], { merge: false }>();
  const missing = missingCommunications(error);
  if (error && !missing) throw new Error('Payment QR settings could not be loaded');
  const row = data?.[0];
  return (
    <div className="max-w-3xl space-y-4">
      <PageHeading
        title="Payment QR"
        subtitle="Set the verified payee used on fee reminder cards."
        actions={
          <Button asChild variant="outline">
            <Link href="/communications">Communication</Link>
          </Button>
        }
      />
      <Card className="space-y-3">
        {missing ? (
          <p>Communication will be available after the database update.</p>
        ) : (
          <>
            <p className="text-sm">
              The app includes a QR only when you save a confirmed payee. Scan and verify the
              displayed payee with your UPI app before using cards with guardians.
            </p>
            <PayeeForm upi={row?.upi_address} name={row?.payee} />
          </>
        )}
      </Card>
    </div>
  );
}

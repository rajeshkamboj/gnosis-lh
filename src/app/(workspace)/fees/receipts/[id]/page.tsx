import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { registry, rupees } from '@/lib/registry/data';
import { requireWorkspace } from '@/lib/auth/session';
import { tenderLabels, type Receipt } from '@/lib/finance/data';
import { Card } from '@/components/ui/card';
import { PrintReceipt } from '@/components/finance/print-button';

type Allocation = { id: string; amount_paise: number; fee_invoices: { invoice_number: string } };
type Correction = {
  id: string;
  correction_number: string;
  cash_on: string;
  kind: string;
  amount_paise: number;
};

export const metadata = { title: 'Payment receipt' };

export default async function ReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ db, id }, { institute }, { id: receiptId }] = await Promise.all([
    registry(),
    requireWorkspace(),
    params,
  ]);
  if (!z.uuid().safeParse(receiptId).success) notFound();
  const [source, allocations, corrections] = await Promise.all([
    db
      .from('finance_payment_balances')
      .select('*')
      .eq('institute_id', id)
      .eq('id', receiptId)
      .limit(1)
      .overrideTypes<Receipt[], { merge: false }>(),
    db
      .from('payment_allocations')
      .select('id,amount_paise,fee_invoices!inner(invoice_number)')
      .eq('institute_id', id)
      .eq('payment_id', receiptId)
      .order('created_at')
      .overrideTypes<Allocation[], { merge: false }>(),
    db
      .from('refunds')
      .select('id,correction_number,cash_on,kind,amount_paise')
      .eq('institute_id', id)
      .eq('payment_id', receiptId)
      .order('created_at')
      .overrideTypes<Correction[], { merge: false }>(),
  ]);
  if (source.error || allocations.error || corrections.error)
    throw new Error('Receipt unavailable');
  const row = source.data?.[0];
  if (!row) notFound();
  return (
    <article className="finance-receipt mx-auto max-w-2xl space-y-4 print:max-w-none">
      <div className="flex items-center justify-between gap-3 print:hidden">
        <Link
          href={'/fees?student=' + row.student_id}
          className="text-sm font-semibold text-primary"
        >
          Back to fee ledger
        </Link>
        <PrintReceipt />
      </div>
      <Card className="space-y-6 print:border-0 print:bg-white print:text-black print:shadow-none">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-sm font-bold">{institute.name}</p>
            <h1 className="text-3xl font-bold">Payment receipt</h1>
          </div>
          <p className="font-semibold">{row.receipt_number}</p>
        </div>
        <dl className="grid grid-cols-2 gap-3 border-y border-border py-4 text-sm">
          {[
            ['Student', row.payer_name],
            ['Student ID', row.public_code],
            ['Received on', row.cash_on],
            ['Tender', tenderLabels[row.method]],
            ['Confirmed amount', rupees(row.amount_paise)],
            ['Reference', row.external_ref ?? '—'],
            ['Unapplied advance', rupees(row.advance_paise)],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="text-muted-foreground print:text-gray-700">{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <section>
          <h2 className="font-bold">Allocation history</h2>
          {allocations.data?.length ? (
            <ul className="mt-2 divide-y divide-border">
              {allocations.data.map((item) => (
                <li key={item.id} className="flex justify-between gap-4 py-2 text-sm">
                  <span>{item.fee_invoices.invoice_number}</span>
                  <span>{rupees(item.amount_paise)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm">No invoice allocations.</p>
          )}
        </section>
        {!!corrections.data?.length && (
          <section>
            <h2 className="font-bold">Corrections</h2>
            <ul className="mt-2 divide-y divide-border">
              {corrections.data.map((item) => (
                <li key={item.id} className="flex justify-between gap-4 py-2 text-sm">
                  <span className="capitalize">
                    {item.correction_number} · {item.kind} · {item.cash_on}
                  </span>
                  <span>{rupees(item.amount_paise)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </Card>
    </article>
  );
}

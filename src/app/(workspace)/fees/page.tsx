import Link from 'next/link';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { PageHeading } from '@/components/page-heading';
import { FinanceForm, type Field } from '@/components/finance/form';
import { RegistryTable, Status } from '@/components/registry/display';
import { selectClass } from '@/components/registry/styles';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState, Notice } from '@/components/ui/workspace-states';
import { Input } from '@/components/ui/input';
import { param, registry, rupees, type SearchParams } from '@/lib/registry/data';
import { dateSchema } from '@/lib/registry/validation';
import {
  tenderLabels,
  type Invoice,
  type Receipt,
  quoteSchema,
  type Policy,
} from '@/lib/finance/data';

type StudentChoice = { id: string; name: string; public_code: string };
type Placement = {
  id: string;
  joined_on: string;
  closed_on: string | null;
  batches: { name: string };
};
type Correction = {
  id: string;
  correction_number?: string;
  adjustment_number?: string;
  effective_on?: string;
  cash_on?: string;
  kind: string;
  amount_paise: number;
};

export const metadata = { title: 'Fees and payments' };

export default async function Fees({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const [{ db, id, today }, params] = await Promise.all([registry(), searchParams]);
  const q = param(params, 'q')
    .replace(/[^\p{L}\p{N}\s'-]/gu, '')
    .trim()
    .slice(0, 70);
  const selected = z.uuid().safeParse(param(params, 'student'));
  const tab = param(params, 'view') || 'ledger';
  const view = selected.success ? '/fees?student=' + selected.data : '/fees';
  let choicesQuery = db
    .from('students')
    .select('id,name,public_code')
    .eq('institute_id', id)
    .order('name')
    .order('id')
    .limit(25);
  if (q) choicesQuery = choicesQuery.or('name.ilike.%' + q + '%,public_code.ilike.%' + q + '%');
  const [choices, policyResponse] = await Promise.all([
    choicesQuery.overrideTypes<StudentChoice[], { merge: false }>(),
    db
      .from('billing_policies')
      .select('cycle_mode,due_days,allow_corrections,allow_allocation_override,auto_apply_credit')
      .eq('institute_id', id)
      .lte('effective_on', today)
      .lte('approved_at', new Date().toISOString())
      .order('effective_on', { ascending: false })
      .limit(1)
      .overrideTypes<Policy[], { merge: false }>(),
  ]);
  if (choices.error || policyResponse.error) throw new Error('Fees workspace unavailable');
  const policy = policyResponse.data?.[0];
  const selection = (
    <Card>
      <form className="flex flex-wrap items-end gap-3">
        <label className="w-full text-sm sm:max-w-xs">
          Find a student
          <Input name="q" className="mt-1" placeholder="Student name or ID" defaultValue={q} />
        </label>
        <Button type="submit" variant="outline">
          Search students
        </Button>
      </form>
      <div className="mt-3 flex flex-wrap gap-2">
        {(choices.data ?? []).map((student) => (
          <Link
            className="rounded-lg border border-border px-3 py-2 text-sm text-primary hover:bg-muted"
            key={student.id}
            href={'/fees?student=' + student.id}
          >
            {student.name} · {student.public_code}
          </Link>
        ))}
      </div>
    </Card>
  );
  const gate = !policy && (
    <Notice title="Posting unavailable" tone="warning">
      <p>
        An approved billing policy is required to post invoices, receipts or corrections. You can
        still preview tuition.
      </p>
    </Notice>
  );
  if (!selected.success)
    return (
      <div className="space-y-4">
        <PageHeading
          title="Fees and payments"
          subtitle="Select a student to review invoices, collections and advance credit."
        />
        {gate}
        {selection}
      </div>
    );

  const student = selected.data;
  const [person, placements, invoiceRows, paymentRows, adjustments, refunds, totals] =
    await Promise.all([
      db
        .from('students')
        .select('id,name,public_code')
        .eq('institute_id', id)
        .eq('id', student)
        .limit(1)
        .overrideTypes<StudentChoice[], { merge: false }>(),
      db
        .from('enrolments')
        .select('id,joined_on,closed_on,batches!inner(name)')
        .eq('institute_id', id)
        .eq('student_id', student)
        .eq('cancelled', false)
        .order('joined_on', { ascending: false })
        .overrideTypes<Placement[], { merge: false }>(),
      db
        .from('finance_invoice_balances')
        .select('*')
        .eq('institute_id', id)
        .eq('student_id', student)
        .order('issue_on')
        .order('invoice_number')
        .overrideTypes<Invoice[], { merge: false }>(),
      db
        .from('finance_payment_balances')
        .select('*')
        .eq('institute_id', id)
        .eq('student_id', student)
        .order('cash_on', { ascending: false })
        .order('receipt_number', { ascending: false })
        .overrideTypes<Receipt[], { merge: false }>(),
      db
        .from('fee_adjustments')
        .select('id,adjustment_number,effective_on,kind,amount_paise')
        .eq('institute_id', id)
        .eq('student_id', student)
        .order('created_at', { ascending: false })
        .limit(50)
        .overrideTypes<Correction[], { merge: false }>(),
      db
        .from('refunds')
        .select('id,correction_number,cash_on,kind,amount_paise')
        .eq('institute_id', id)
        .eq('student_id', student)
        .order('created_at', { ascending: false })
        .limit(50)
        .overrideTypes<Correction[], { merge: false }>(),
      db.rpc('finance_totals', { p_tenant: id, p_student: student }),
    ]);
  if (
    [person, placements, invoiceRows, paymentRows, adjustments, refunds, totals].some(
      (result) => result.error,
    )
  )
    throw new Error('Student fee ledger unavailable');
  const profile = person.data?.[0];
  if (!profile)
    return (
      <>
        <PageHeading title="Fees and payments" subtitle="This student is unavailable." />
        {gate}
        {selection}
      </>
    );
  const invoices = invoiceRows.data ?? [];
  const payments = paymentRows.data ?? [];
  const open = invoices.filter((invoice) => invoice.due_paise > 0);
  const due = Number(totals.data?.due_paise ?? 0);
  const advance = Number(totals.data?.advance_paise ?? 0);
  const netCash = Number(totals.data?.net_cash_paise ?? 0);
  const billDay = dateSchema.safeParse(param(params, 'day'));
  const enrolment = z.uuid().safeParse(param(params, 'enrolment'));
  const proposal =
    tab === 'invoice' &&
    billDay.success &&
    enrolment.success &&
    placements.data?.some((row) => row.id === enrolment.data)
      ? await db.rpc('finance_quote', {
          p_tenant: id,
          p_enrolment: enrolment.data,
          p_day: billDay.data,
        })
      : null;
  const parsedQuote = quoteSchema.safeParse(proposal?.data);
  const quote = parsedQuote.success ? parsedQuote.data : null;
  const hidden = { key: randomUUID(), student_id: student };
  const tender = Object.entries(tenderLabels).map(([value, label]) => ({ value, label }));
  const issueDate: Field = {
    name: 'on_day',
    label: 'Cash date',
    type: 'date',
    value: today,
    required: true,
  };
  const amount: Field = { name: 'amount_paise', label: 'Amount (₹)', required: true };
  const paymentFields: Field[] = [
    amount,
    issueDate,
    { name: 'method', label: 'Payment method', options: tender, value: 'cash' },
    { name: 'external_ref', label: 'Verified bank or UPI reference' },
    {
      name: 'ack_duplicate',
      label: 'Confirm a separate cash receipt if a recent match exists',
      type: 'checkbox',
    },
  ];
  if (policy?.allow_allocation_override)
    paymentFields.push(
      {
        name: 'target_id',
        label: 'Allocation order',
        options: [
          { value: '', label: 'Oldest outstanding first' },
          ...open.map((inv) => ({ value: inv.id, label: inv.invoice_number })),
        ],
      },
      { name: 'reason', label: 'Reason for allocation override' },
    );
  const invoiceFields = [
    { value: '', label: 'Choose invoice' },
    ...invoices.map((inv) => ({ value: inv.id, label: inv.invoice_number })),
  ];
  const payChoices = [
    { value: '', label: 'Choose receipt' },
    ...payments.map((rec) => ({
      value: rec.id,
      label: rec.receipt_number + ' · ' + rupees(rec.amount_paise),
    })),
  ];
  return (
    <div className="space-y-4">
      <PageHeading
        title="Fees and payments"
        subtitle={profile.name + ' · ' + profile.public_code}
        actions={
          <>
            <Button asChild variant="outline">
              <Link href={'/students/' + student}>Student profile</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/fees">Change student</Link>
            </Button>
            <Button asChild>
              <Link href={view + (policy ? '&view=collect' : '&view=invoice')}>
                {policy ? 'Record payment' : 'Preview tuition'}
              </Link>
            </Button>
          </>
        }
      />
      {gate}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {[
          ['Outstanding', due],
          ['Unapplied advance', advance],
          ['Lifetime net receipts', netCash],
        ].map(([label, value]) => (
          <Card className="p-4" key={label}>
            <p className="text-sm text-muted-foreground">{label}</p>
            <p className="mt-1 text-xl font-bold tabular-nums">{rupees(Number(value))}</p>
          </Card>
        ))}
      </div>
      <nav aria-label="Fees sections" className="flex flex-wrap gap-2">
        {[
          ['ledger', 'Fee ledger'],
          ['invoice', 'Invoice preview'],
          ['collect', 'Collect fee'],
          ['corrections', 'Corrections'],
        ].map(([key, label]) => (
          <Button asChild key={key} variant={tab === key ? 'default' : 'outline'}>
            <Link href={view + '&view=' + key} aria-current={key === tab ? 'page' : undefined}>
              {label}
            </Link>
          </Button>
        ))}
      </nav>
      {tab === 'invoice' ? (
        <>
          <Card className="space-y-4">
            <h2 className="font-bold">Calculate tuition for a billing cycle</h2>
            <form className="grid items-end gap-3 sm:grid-cols-[2fr_1fr_auto]">
              <input type="hidden" name="student" value={student} />
              <input type="hidden" name="view" value="invoice" />
              <div>
                <label className="block text-sm" htmlFor="billing-enrolment">
                  Enrolment
                </label>
                <select
                  id="billing-enrolment"
                  name="enrolment"
                  required
                  className={selectClass + ' mt-1'}
                  defaultValue={param(params, 'enrolment')}
                >
                  <option value="">Choose enrolment</option>
                  {placements.data?.map((row) => (
                    <option value={row.id} key={row.id}>
                      {row.batches.name} · {row.joined_on}
                      {row.closed_on ? ' to ' + row.closed_on : ''}
                    </option>
                  ))}
                </select>
              </div>
              <label className="text-sm">
                Date in cycle
                <Input
                  name="day"
                  defaultValue={billDay.success ? billDay.data : today}
                  type="date"
                  className="mt-1"
                  required
                />
              </label>
              <Button type="submit" variant="outline">
                Preview invoice
              </Button>
            </form>
            {proposal && (!quote || proposal.error) && (
              <p role="alert" className="text-sm text-destructive">
                The cycle or agreed terms could not be previewed. Check the selected date and
                enrolment.
              </p>
            )}
            {quote && (
              <div className="space-y-3">
                <p className="text-sm">
                  {quote.from
                    ? quote.from +
                      ' through ' +
                      quote.until +
                      ' (end exclusive) · ' +
                      quote.nominal_days +
                      ' calendar days'
                    : 'No billable service on this date'}
                </p>
                <p className="font-semibold">Tuition subtotal · {rupees(quote.amount_paise)}</p>
                {quote.items.length > 0 && (
                  <RegistryTable
                    headers={[
                      'Service from',
                      'Service through',
                      'Billable days',
                      'Cycle rate',
                      'Amount',
                    ]}
                    empty="No tuition lines."
                    rows={quote.items.map((item) => ({
                      id: item.term_id,
                      cells: [
                        item.from,
                        item.through,
                        item.days,
                        rupees(item.rate_paise),
                        rupees(item.amount_paise),
                      ],
                    }))}
                  />
                )}
                {policy &&
                  quote.policy_id &&
                  quote.amount_paise > 0 &&
                  enrolment.success &&
                  billDay.success && (
                    <FinanceForm
                      key={quote.fingerprint}
                      operation="issue"
                      hidden={{
                        ...hidden,
                        target_id: enrolment.data,
                        bill_day: billDay.data,
                        fingerprint: quote.fingerprint,
                      }}
                      fields={[]}
                      submit="Issue invoice"
                    />
                  )}
              </div>
            )}
          </Card>
        </>
      ) : tab === 'collect' ? (
        <Card className="space-y-4">
          <h2 className="font-bold">Record a payment</h2>
          <p className="text-sm text-muted-foreground">
            Money received is applied to outstanding invoices first. Any excess remains available as
            advance credit.
          </p>
          {policy && (
            <FinanceForm
              operation="payment"
              hidden={hidden}
              fields={paymentFields}
              submit="Confirm payment"
              allocation={open.map((row) => ({
                id: row.id,
                number: row.invoice_number,
                due: row.due_paise,
                date: row.issue_on,
              }))}
            />
          )}
        </Card>
      ) : tab === 'corrections' ? (
        <>
          <Card className="space-y-4">
            <h2 className="font-bold">Refunds and receipt reversals</h2>
            <p className="text-sm text-muted-foreground">
              A refund records money actually returned. A reversal corrects an erroneous receipt.
              Both retain the original receipt.
            </p>
            {policy?.allow_corrections ? (
              <>
                <Button asChild variant="outline">
                  <Link href="/account/security?purpose=finance">
                    Verify authenticator for corrections
                  </Link>
                </Button>
                <FinanceForm
                  operation="refund"
                  hidden={hidden}
                  fields={[
                    {
                      name: 'target_id',
                      label: 'Original receipt',
                      options: payChoices,
                      required: true,
                    },
                    {
                      name: 'kind',
                      label: 'Correction type',
                      value: 'refund',
                      options: [
                        { value: 'refund', label: 'Refund' },
                        { value: 'reversal', label: 'Full receipt reversal' },
                      ],
                    },
                    { ...amount, label: 'Refund amount (₹)', required: false },
                    issueDate,
                    { name: 'method', label: 'Tender', value: 'cash', options: tender },
                    { name: 'external_ref', label: 'Verified refund or reversal reference' },
                    { name: 'reason', label: 'Reason', required: true },
                    {
                      name: 'ack_reopen',
                      label: 'Allow this correction to reopen invoice dues',
                      type: 'checkbox',
                    },
                  ]}
                  submit="Confirm receipt correction"
                />
              </>
            ) : (
              <p className="text-sm">Corrections are awaiting policy approval.</p>
            )}
          </Card>
          {policy?.allow_corrections && (
            <Card className="space-y-4">
              <h2 className="font-bold">Invoice adjustment</h2>
              <FinanceForm
                operation="adjust"
                hidden={hidden}
                fields={[
                  {
                    name: 'target_id',
                    label: 'Original invoice',
                    options: invoiceFields,
                    required: true,
                  },
                  {
                    name: 'kind',
                    label: 'Adjustment type',
                    value: 'credit',
                    options: [
                      { value: 'credit', label: 'Credit note' },
                      { value: 'debit', label: 'Debit note' },
                      { value: 'discount', label: 'Discount' },
                    ],
                  },
                  { ...amount, label: 'Fixed amount (₹)', required: false },
                  { name: 'discount_basis_points', label: 'Discount percentage' },
                  { name: 'reason', label: 'Reason', required: true },
                  {
                    name: 'ack_reopen',
                    label: 'Return over-applied funds to advance credit',
                    type: 'checkbox',
                  },
                ]}
                submit="Confirm adjustment"
              />
            </Card>
          )}
        </>
      ) : (
        <>
          {!invoices.length &&
            !payments.length &&
            !adjustments.data?.length &&
            !refunds.data?.length && (
              <EmptyState
                title="No ledger activity yet"
                description="Invoices, confirmed receipts and corrections will appear here."
                action={
                  <Link href={view + '&view=invoice'} className="font-semibold text-primary">
                    Preview this student’s tuition
                  </Link>
                }
              />
            )}
          {invoices.length > 0 && (
            <section className="space-y-2" aria-label="Invoices">
              <h2 className="font-semibold">Invoices</h2>
              <RegistryTable
                headers={[
                  'Invoice',
                  'Issued',
                  'Due date',
                  'Net billed',
                  'Applied',
                  'Outstanding',
                  'Status',
                ]}
                empty="No invoices have been issued for this student."
                rows={invoices.map((inv) => ({
                  id: inv.id,
                  cells: [
                    inv.invoice_number,
                    inv.issue_on,
                    inv.due_on,
                    rupees(inv.net_paise),
                    rupees(inv.allocated_paise),
                    rupees(inv.due_paise),
                    <Status
                      key="status"
                      value={
                        inv.due_paise === 0 ? 'Settled' : inv.due_on < today ? 'Overdue' : 'Open'
                      }
                    />,
                  ],
                }))}
              />
            </section>
          )}
          {payments.length > 0 && (
            <section className="space-y-2" aria-label="Payment history">
              <h2 className="font-semibold">Payment history</h2>
              <RegistryTable
                headers={[
                  'Receipt',
                  'Cash date',
                  'Method',
                  'Received',
                  'Unapplied advance',
                  'Refunded or reversed',
                ]}
                empty="No payments have been confirmed."
                rows={payments.map((rec) => ({
                  id: rec.id,
                  cells: [
                    <Link
                      key="receipt"
                      href={'/fees/receipts/' + rec.id}
                      className="font-semibold text-primary"
                    >
                      {rec.receipt_number}
                    </Link>,
                    rec.cash_on,
                    tenderLabels[rec.method],
                    rupees(rec.amount_paise),
                    rupees(rec.advance_paise),
                    rupees(rec.corrected_paise),
                  ],
                }))}
              />
            </section>
          )}
          {Boolean(adjustments.data?.length || refunds.data?.length) && (
            <section className="space-y-2" aria-label="Corrections and adjustments">
              <h2 className="font-semibold">Corrections and adjustments</h2>
              <RegistryTable
                headers={['Reference', 'Date', 'Type', 'Amount']}
                empty="No money corrections have been recorded."
                rows={[...(adjustments.data ?? []), ...(refunds.data ?? [])]
                  .sort((a, b) =>
                    (b.effective_on ?? b.cash_on ?? '').localeCompare(
                      a.effective_on ?? a.cash_on ?? '',
                    ),
                  )
                  .map((row) => ({
                    id: row.id,
                    cells: [
                      row.adjustment_number ?? row.correction_number,
                      row.effective_on ?? row.cash_on,
                      row.kind,
                      rupees(row.amount_paise),
                    ],
                  }))}
              />
            </section>
          )}
          {policy && advance > 0 && due > 0 && (
            <Card className="space-y-4">
              <h2 className="font-bold">Apply existing advance</h2>
              <FinanceForm
                operation="apply"
                hidden={hidden}
                fields={[
                  {
                    name: 'target_id',
                    label: 'Receipt with advance',
                    required: true,
                    options: [
                      { value: '', label: 'Choose receipt' },
                      ...payments
                        .filter((p) => p.advance_paise > 0)
                        .map((p) => ({
                          value: p.id,
                          label: p.receipt_number + ' · ' + rupees(p.advance_paise),
                        })),
                    ],
                  },
                ]}
                submit="Apply to oldest outstanding"
              />
            </Card>
          )}
          {policy && invoices.length > 0 && (
            <details className="rounded-xl border border-border bg-card p-5">
              <summary className="cursor-pointer font-semibold">Recognize earned tuition</summary>
              <div className="mt-4">
                <FinanceForm
                  operation="recognize"
                  hidden={hidden}
                  fields={[
                    { name: 'target_id', label: 'Invoice', options: invoiceFields, required: true },
                    {
                      name: 'through_on',
                      label: 'Recognize through',
                      value: today,
                      type: 'date',
                      required: true,
                    },
                  ]}
                  submit="Post earned tuition"
                />
              </div>
            </details>
          )}
        </>
      )}
    </div>
  );
}

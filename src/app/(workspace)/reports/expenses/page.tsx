import Link from 'next/link';
import { PageHeading } from '@/components/page-heading';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ExpenseForm } from '@/components/reporting/expense-form';
import { missingReports } from '@/lib/reporting/data';
import { methods } from '@/lib/reporting/model';
import { paging, registry, rupees, type SearchParams } from '@/lib/registry/data';

export const metadata = { title: 'Operating expenses' };
type Expense = {
  id: string;
  category: string;
  description: string;
  evidence_ref: string | null;
  amount_paise: number;
  incurred_on: string;
  paid_on: string | null;
  method: keyof typeof methods | null;
  reversed_on: string | null;
  reason: string | null;
};

export default async function ExpensePage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const [ctx, params] = await Promise.all([registry(), searchParams]);
  const { page, from, to } = paging(params);
  const { data, error, count } = await ctx.db
    .from('operating_expenses')
    .select(
      'id,category,description,evidence_ref,amount_paise,incurred_on,paid_on,method,reversed_on,reason',
      { count: 'exact' },
    )
    .eq('institute_id', ctx.id)
    .order('incurred_on', { ascending: false })
    .order('id')
    .range(from, to)
    .overrideTypes<Expense[], { merge: false }>();
  const missing = missingReports(error?.code);
  if (error && !missing) throw new Error('Expenses unavailable');
  return (
    <div className="space-y-4">
      <PageHeading
        title="Operating expenses"
        subtitle="Record costs, payments and corrections for the operating reports."
        actions={
          <Button asChild variant="outline">
            <Link href="/reports/finance?basis=expenses">Expense report</Link>
          </Button>
        }
      />
      {missing ? (
        <Card>Expenses will be available after the database update.</Card>
      ) : (
        <>
          <Card>
            <ExpenseForm op="record" today={ctx.today} token={crypto.randomUUID()} />
          </Card>
          <Card className="divide-y divide-border">
            <h2 className="pb-3 font-bold">Expense history</h2>
            {!data?.length && (
              <p className="py-3 text-sm text-muted-foreground">No expenses recorded.</p>
            )}
            {data?.map((row) => (
              <article key={row.id} className="space-y-2 py-3">
                <div className="flex flex-wrap justify-between gap-2">
                  <h3 className="min-w-0 font-semibold break-words">{row.description}</h3>
                  <p className="font-bold">{rupees(row.amount_paise)}</p>
                </div>
                <p className="text-sm text-muted-foreground">
                  {row.category} · Incurred {row.incurred_on}
                </p>
                <p className="text-sm">
                  {row.reversed_on
                    ? 'Reversed ' + row.reversed_on
                    : row.paid_on
                      ? 'Paid ' + row.paid_on + (row.method ? ' · ' + methods[row.method] : '')
                      : 'Unpaid'}
                </p>
                {row.evidence_ref && (
                  <p className="text-xs break-words text-muted-foreground">
                    Evidence reference · {row.evidence_ref}
                  </p>
                )}
                {row.reason && (
                  <p className="text-xs break-words text-muted-foreground">
                    Reversal reason · {row.reason}
                  </p>
                )}
                {!row.reversed_on && (
                  <details className="rounded-lg border border-border p-3">
                    <summary className="cursor-pointer text-sm font-semibold">
                      Manage expense
                    </summary>
                    <div className="mt-3 grid gap-4 md:grid-cols-2">
                      {!row.paid_on && (
                        <ExpenseForm
                          op="pay"
                          id={row.id}
                          today={ctx.today}
                          token={crypto.randomUUID()}
                        />
                      )}
                      <ExpenseForm
                        op="reverse"
                        id={row.id}
                        today={ctx.today}
                        token={crypto.randomUUID()}
                      />
                    </div>
                  </details>
                )}
              </article>
            ))}
          </Card>
          <nav aria-label="Expense pages" className="flex gap-2">
            {page > 1 && (
              <Button asChild variant="outline">
                <Link href={'/reports/expenses?page=' + (page - 1)}>Previous</Link>
              </Button>
            )}
            {(count ?? 0) > to + 1 && (
              <Button asChild variant="outline">
                <Link href={'/reports/expenses?page=' + (page + 1)}>Next</Link>
              </Button>
            )}
          </nav>
        </>
      )}
    </div>
  );
}

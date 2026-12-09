import Link from 'next/link';
import { PageHeading } from '@/components/page-heading';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { RegistryTable } from '@/components/registry/display';
import { selectClass } from '@/components/registry/styles';
import { PrintReceipt } from '@/components/finance/print-button';
import { paging, param, registry, rupees, type SearchParams } from '@/lib/registry/data';
import { namesFor, report, reportFilters, type Choice } from '@/lib/reporting/data';
import {
  bases,
  columns,
  cutoff,
  exportLimit,
  filterQuery,
  grains,
  hasBatch,
  hasCategory,
  hasMethod,
  hasStudent,
  metadataRows,
  methods,
  names,
  notes,
} from '@/lib/reporting/model';

export const metadata = { title: 'Financial reports' };
const printCss =
  '@page financial{size:A4 landscape}@media print{.financial-print{page:financial;background:white;color:#133044}.financial-print tr{break-inside:avoid}body:has(.financial-print){background:white;color:black}body:has(.financial-print) :is(aside,header,nav){display:none!important}body:has(.financial-print)>div:has(#workspace-content){margin:0}body:has(.financial-print) #workspace-content{padding:0}}';

export default async function Finance({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const [ctx, params] = await Promise.all([registry(), searchParams]);
  const parsed = bases.safeParse(param(params, 'basis'));
  const basis = parsed.success ? parsed.data : 'cash';
  const filters = reportFilters(params, ctx.today);
  const { page } = paging(params);
  const limit = 50;
  const print = param(params, 'print') === '1';
  const [data, studentResult, batchResult, labels] = await Promise.all([
    filters
      ? report(ctx, filters, print ? 0 : (page - 1) * limit, print ? exportLimit : limit)
      : null,
    !print && hasStudent(basis)
      ? ctx.db
          .from('students')
          .select('id,name')
          .eq('institute_id', ctx.id)
          .order('name')
          .order('id')
          .limit(1000)
          .overrideTypes<Choice[], { merge: false }>()
      : null,
    !print && hasBatch(basis)
      ? ctx.db
          .from('batches')
          .select('id,name')
          .eq('institute_id', ctx.id)
          .order('name')
          .order('id')
          .limit(1000)
          .overrideTypes<Choice[], { merge: false }>()
      : null,
    filters ? namesFor(ctx, filters) : { student: undefined, batch: undefined },
  ]);
  if (studentResult?.error || batchResult?.error)
    throw new Error('Financial report filters are unavailable');
  const query = filters ? filterQuery(filters) : '';
  const canExport = !!data && data.count <= exportLimit;
  const summary = data?.summary;
  const totals =
    summary &&
    (cutoff(basis)
      ? [['Balance', summary.net]]
      : [
          ['Positive movements', summary.positive],
          ['Outflows or reversals', summary.negative],
          ['Net movement', summary.net],
        ]);
  const tableRows =
    data?.rows.map((row) => ({
      id: row.id,
      cells: [
        row.day,
        row.posted_on,
        row.student || '—',
        row.batch || '—',
        row.method || '—',
        row.reference,
        row.label,
        rupees(row.amount_paise),
      ],
    })) ?? [];
  const choices = (list: Choice[], selected?: string | null, name?: string) =>
    selected && name && !list.some((item) => item.id === selected)
      ? [{ id: selected, name }, ...list]
      : list;
  return (
    <div className={(print ? 'financial-print ' : '') + 'space-y-4'}>
      {print && <style>{printCss}</style>}
      <div className="print:hidden">
        <PageHeading
          title={print ? 'Print financial report' : 'Financial reports'}
          subtitle={notes[basis]}
          actions={
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" asChild>
                <Link href={print ? '/reports/finance?' + query : '/reports/expenses'}>
                  {print ? 'Back to report' : 'Manage expenses'}
                </Link>
              </Button>
              {!print && (
                <Button asChild variant="outline">
                  <Link href="/reports">Academic reports</Link>
                </Button>
              )}
            </div>
          }
        />
      </div>
      {!print && (
        <Card className="space-y-4">
          <nav className="space-y-3" aria-label="Financial report types">
            {(
              [
                ['Cash and advances', ['cash', 'allocations', 'advances']],
                ['Billing and dues', ['billing', 'earned', 'dues']],
                ['Expenses and controls', ['expenses', 'expense_cash', 'reconciliation']],
              ] as const
            ).map(([group, types]) => (
              <div key={group} className="flex flex-wrap items-center gap-2">
                <p className="w-full text-xs font-semibold text-muted-foreground sm:w-36">
                  {group}
                </p>
                {types.map((key) => (
                  <Button asChild key={key} variant={key === basis ? 'default' : 'outline'}>
                    <Link
                      prefetch={false}
                      href={'/reports/finance?basis=' + key}
                      aria-current={key === basis ? 'page' : undefined}
                    >
                      {names[key]}
                    </Link>
                  </Button>
                ))}
              </div>
            ))}
          </nav>
          <form className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="basis" value={basis} />
            {!cutoff(basis) && (
              <label className="grid gap-1 text-sm font-medium">
                From
                <Input
                  type="date"
                  name="from"
                  max={ctx.today}
                  defaultValue={param(params, 'from') || ctx.today.slice(0, 7) + '-01'}
                  required
                />
              </label>
            )}
            <label className="grid gap-1 text-sm font-medium">
              {cutoff(basis) ? 'As of' : 'Through'}
              <Input
                type="date"
                name="to"
                max={ctx.today}
                defaultValue={param(params, 'to') || ctx.today}
                required
              />
            </label>
            {hasStudent(basis) && (
              <label className="grid min-w-36 gap-1 text-sm font-medium">
                Student
                <select
                  name="student"
                  className={selectClass}
                  defaultValue={filters?.student ?? ''}
                >
                  <option value="">All students</option>
                  {choices(studentResult?.data ?? [], filters?.student, labels.student).map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {hasBatch(basis) && (
              <label className="grid min-w-36 gap-1 text-sm font-medium">
                Batch
                <select name="batch" className={selectClass} defaultValue={filters?.batch ?? ''}>
                  <option value="">All batches</option>
                  {choices(batchResult?.data ?? [], filters?.batch, labels.batch).map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {hasMethod(basis) && (
              <label className="grid gap-1 text-sm font-medium">
                Method
                <select name="method" className={selectClass} defaultValue={filters?.method ?? ''}>
                  <option value="">All methods</option>
                  {Object.entries(methods).map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {hasCategory(basis) && (
              <label className="grid max-w-44 gap-1 text-sm font-medium">
                Category
                <Input name="category" maxLength={80} defaultValue={filters?.category ?? ''} />
              </label>
            )}
            {basis === 'cash' && (
              <label className="grid gap-1 text-sm font-medium">
                Cash breakdown
                <select
                  name="grain"
                  className={selectClass}
                  defaultValue={filters?.grain ?? 'month'}
                >
                  {Object.entries(grains).map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <Button>Apply filters</Button>
          </form>
        </Card>
      )}
      {!filters ? (
        <Card>
          <p role="alert">Choose a valid date range and filters for this report.</p>
        </Card>
      ) : !data ? (
        <Card>Financial reports will be available after the database update.</Card>
      ) : (
        <>
          <Card className="space-y-3 print:border-0 print:bg-white print:text-black print:shadow-none">
            <h2 className="text-lg font-bold">{names[basis]}</h2>
            <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
              {metadataRows(data, filters, labels).map(([label, value]) => (
                <div key={label}>
                  <dt className="inline font-semibold">{label} </dt>
                  <dd className="inline">{value}</dd>
                </div>
              ))}
            </dl>
            {totals && (
              <dl className="grid gap-2 sm:grid-cols-3">
                {totals.map(([label, amount]) => (
                  <div key={label} className="rounded-lg bg-muted p-3 print:bg-white">
                    <dt className="text-sm">{label}</dt>
                    <dd className="font-bold tabular-nums">{rupees(Number(amount))}</dd>
                  </div>
                ))}
              </dl>
            )}
            {!!summary?.groups.length && (
              <div className="flex flex-wrap gap-2 text-xs">
                {summary.groups.map((x) => (
                  <span className="rounded-full border border-border px-2 py-1" key={x.label}>
                    {x.label} · {rupees(x.amount_paise)}
                  </span>
                ))}
              </div>
            )}
            {!!summary?.periods.length && (
              <details open className="rounded-lg border border-border p-3">
                <summary className="font-semibold">{grains[filters.grain]} cash movement</summary>
                <dl className="mt-2 max-h-48 divide-y divide-border overflow-auto print:max-h-none">
                  {summary.periods.map((x) => (
                    <div className="flex justify-between gap-3 py-1 text-sm" key={x.label}>
                      <dt>{x.label}</dt>
                      <dd>{rupees(x.amount_paise)}</dd>
                    </div>
                  ))}
                </dl>
              </details>
            )}
            {!canExport && <p className="text-sm">Narrow the report to export up to 5,000 rows.</p>}
            {canExport &&
              (print ? (
                <PrintReceipt />
              ) : (
                <div className="flex flex-wrap gap-2">
                  <Button asChild variant="outline">
                    <a download href={'/reports/finance/download?format=csv&' + query}>
                      Download CSV
                    </a>
                  </Button>
                  <Button asChild variant="outline">
                    <a download href={'/reports/finance/download?format=xlsx&' + query}>
                      Download Excel
                    </a>
                  </Button>
                  <Button asChild variant="outline">
                    <Link prefetch={false} href={'/reports/finance?print=1&' + query}>
                      Print or save PDF
                    </Link>
                  </Button>
                </div>
              ))}
          </Card>
          {!print ? (
            <RegistryTable
              headers={columns(basis)}
              rows={tableRows}
              empty="No movements match this report."
            />
          ) : (
            canExport && (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr>
                      {columns(basis).map((x) => (
                        <th key={x} scope="col" className="border p-2">
                          {x}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {tableRows.map((row) => (
                      <tr key={row.id}>
                        {row.cells.map((value, i) => (
                          <td className="break-words border p-2" key={i}>
                            {value}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          )}
          {!print && basis !== 'reconciliation' && (
            <nav className="flex gap-2" aria-label="Financial report pages">
              {page > 1 && (
                <Button asChild variant="outline">
                  <Link href={'/reports/finance?' + query + '&page=' + (page - 1)}>Previous</Link>
                </Button>
              )}
              {data.count > page * limit && (
                <Button asChild variant="outline">
                  <Link href={'/reports/finance?' + query + '&page=' + (page + 1)}>Next</Link>
                </Button>
              )}
            </nav>
          )}
        </>
      )}
    </div>
  );
}

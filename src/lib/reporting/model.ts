import { z } from 'zod';

export const bases = z.enum([
  'cash',
  'allocations',
  'billing',
  'earned',
  'dues',
  'advances',
  'expenses',
  'expense_cash',
  'reconciliation',
]);
export type Basis = z.infer<typeof bases>;
export const names: Record<Basis, string> = {
  cash: 'Collections and refunds',
  allocations: 'Batch allocations',
  billing: 'Billed fees and discounts',
  earned: 'Earned tuition',
  dues: 'Outstanding dues',
  advances: 'Advances',
  expenses: 'Incurred expenses',
  expense_cash: 'Paid expenses',
  reconciliation: 'Reconciliation',
};
export const notes: Record<Basis, string> = {
  cash: 'Receipts and cash outflows by confirmed tender date.',
  allocations:
    'Payments applied to batch invoices by allocation date. Unapplied amounts appear in Advances.',
  billing: 'Invoices and signed adjustments by effective date.',
  earned:
    'Posted recognition by service cutoff, plus corrections by effective date. Later recognition can change a historical service-date report.',
  dues: 'Invoice balances at the cutoff, aged from the due date.',
  advances: 'Unapplied student credit at the cutoff.',
  expenses: 'Expense movements by incurred or reversal date.',
  expense_cash: 'Expense movements by payment or reversal date.',
  reconciliation:
    'Operating results, opening and closing balances, and differences against the fee journal.',
};
export const methods = { cash: 'Cash', upi: 'UPI', bank: 'Bank' } as const;
export const grains = { day: 'Daily', month: 'Monthly', year: 'Yearly' } as const;
export const methodSchema = z.enum(['cash', 'upi', 'bank']);
export const grainSchema = z.enum(['day', 'month', 'year']);
export const cutoff = (basis: Basis) => basis === 'dues' || basis === 'advances';
export const hasBatch = (basis: Basis) =>
  ['allocations', 'billing', 'earned', 'dues'].includes(basis);
export const hasMethod = (basis: Basis) => ['cash', 'allocations', 'expense_cash'].includes(basis);
export const hasCategory = (basis: Basis) => basis === 'expenses' || basis === 'expense_cash';
export const hasStudent = (basis: Basis) => !hasCategory(basis) && basis !== 'reconciliation';
const date = z.iso.date().refine((v) => v >= '1900-01-01' && v <= '2200-12-31');
export const filterSchema = z
  .object({
    basis: bases,
    from: date,
    to: date,
    student: z.uuid().nullable(),
    batch: z.uuid().nullable(),
    method: methodSchema.nullable(),
    category: z.string().trim().max(80).nullable(),
    grain: grainSchema.default('month'),
  })
  .refine(
    (f) =>
      f.from <= f.to &&
      (!f.student || hasStudent(f.basis)) &&
      (!f.batch || hasBatch(f.basis)) &&
      (!f.method || hasMethod(f.basis)) &&
      (!f.category || hasCategory(f.basis)),
  );
export type Filters = z.infer<typeof filterSchema>;

const group = z.object({ label: z.string(), amount_paise: z.number().int() });
export const reportSchema = z.object({
  count: z.number().int().nonnegative(),
  timezone: z.string(),
  generated_at: z.string(),
  rows: z.array(
    z.object({
      id: z.string(),
      day: z.iso.date(),
      posted_on: z.iso.date(),
      student: z.string(),
      batch: z.string(),
      method: z.string(),
      reference: z.string(),
      label: z.string(),
      amount_paise: z.number().int(),
    }),
  ),
  summary: z
    .object({
      net: z.number().int(),
      positive: z.number().int(),
      negative: z.number().int(),
      groups: z.array(group),
      periods: z.array(group),
    })
    .nullable(),
});
export type Report = z.infer<typeof reportSchema>;
export type Cell = string | number;
export const exportLimit = 5000;

export function columns(basis: Basis) {
  return [
    basis === 'dues' ? 'Due date' : basis === 'earned' ? 'Service or correction date' : 'Date',
    'Posting or issue date',
    'Student',
    'Batch',
    'Method',
    'Reference',
    'Category or movement',
    'Amount (INR)',
  ];
}

export function rowCells(row: Report['rows'][number]): Cell[] {
  return [
    row.day,
    row.posted_on,
    row.student,
    row.batch,
    row.method,
    row.reference,
    row.label,
    row.amount_paise / 100,
  ];
}

export function metadataRows(
  report: Report,
  f: Filters,
  labels: { student?: string; batch?: string },
): Cell[][] {
  return [
    ['Basis', notes[f.basis]],
    ['Timezone', report.timezone],
    ['Generated at', report.generated_at],
    ...(cutoff(f.basis)
      ? [['As of', f.to]]
      : [
          ['From', f.from],
          ['Through', f.to],
        ]),
    ['Student', labels.student ?? (f.student ? 'Selected student' : 'All')],
    ['Batch', labels.batch ?? (f.batch ? 'Selected batch' : 'All')],
    ['Method', f.method ?? 'All'],
    ['Category', f.category ?? 'All'],
    ['Report rows', report.count],
  ];
}
export function exportRows(
  report: Report,
  f: Filters,
  labels: { student?: string; batch?: string },
): Cell[][] {
  const rows: Cell[][] = [[names[f.basis]], ...metadataRows(report, f, labels)];
  if (report.summary) {
    rows.push(
      ['Positive movements (INR)', report.summary.positive / 100],
      ['Outflows or reversals (INR)', report.summary.negative / 100],
      ['Net amount (INR)', report.summary.net / 100],
    );
    if (report.summary.groups.length)
      rows.push(
        [],
        ['Group', 'Net amount (INR)'],
        ...report.summary.groups.map((x) => [x.label, x.amount_paise / 100]),
      );
    if (report.summary.periods.length)
      rows.push(
        [],
        [grains[f.grain] + ' period', 'Net collected (INR)'],
        ...report.summary.periods.map((x) => [x.label, x.amount_paise / 100]),
      );
  }
  return [...rows, [], columns(f.basis), ...report.rows.map(rowCells)];
}
export function filterQuery(f: Filters) {
  const params = new URLSearchParams({ basis: f.basis, from: f.from, to: f.to, grain: f.grain });
  for (const key of ['student', 'batch', 'method', 'category'] as const) {
    const value = f[key];
    if (value) params.set(key, value);
  }
  return params.toString();
}

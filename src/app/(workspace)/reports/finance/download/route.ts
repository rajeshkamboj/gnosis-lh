import { registry } from '@/lib/registry/data';
import { namesFor, report, reportFilters } from '@/lib/reporting/data';
import { exportLimit, exportRows } from '@/lib/reporting/model';
import { csv, workbook } from '@/lib/reporting/export';

export async function GET(request: Request) {
  const ctx = await registry();
  const params = Object.fromEntries(new URL(request.url).searchParams);
  const filters = reportFilters(params, ctx.today);
  const format = params.format;
  const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
  if (!filters || (format !== 'csv' && format !== 'xlsx'))
    return new Response('Choose a valid report and format.', { status: 400, headers });
  const [data, label] = await Promise.all([
    report(ctx, filters, 0, exportLimit),
    namesFor(ctx, filters),
  ]);
  if (!data)
    return new Response('Financial reports await the database update.', { status: 503, headers });
  if (data.count > exportLimit)
    return new Response('Narrow the report to export up to 5,000 rows.', { status: 422, headers });
  const rows = exportRows(data, filters, label);
  return new Response(format === 'csv' ? '\uFEFF' + csv(rows) : workbook(rows), {
    headers: {
      ...headers,
      'Content-Type':
        format === 'csv'
          ? 'text/csv; charset=utf-8'
          : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition':
        'attachment; filename="gnosislh-' + filters.basis + '-' + filters.to + '.' + format + '"',
    },
  });
}

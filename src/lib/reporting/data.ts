import 'server-only';
import { param, registry, type SearchParams } from '@/lib/registry/data';
import { bases, cutoff, filterSchema, reportSchema, type Filters } from './model';

export const missingReports = (code?: string) =>
  ['42P01', '42883', 'PGRST202', 'PGRST205'].includes(code ?? '');
export type Context = Awaited<ReturnType<typeof registry>>;
export type Choice = { id: string; name: string };

export function reportFilters(params: SearchParams, today: string) {
  const basis = param(params, 'basis') || 'cash';
  const parsed = bases.safeParse(basis);
  const to = param(params, 'to') || today;
  const from =
    parsed.success && cutoff(parsed.data) ? to : param(params, 'from') || today.slice(0, 7) + '-01';
  const result = filterSchema.safeParse({
    basis,
    from,
    to,
    student: param(params, 'student') || null,
    batch: param(params, 'batch') || null,
    method: param(params, 'method') || null,
    category: param(params, 'category') || null,
    grain: param(params, 'grain') || undefined,
  });
  return result.success && to <= today ? result.data : null;
}
export async function report(ctx: Context, f: Filters, offset: number, limit: number) {
  const { data, error } = await ctx.db.rpc('financial_report', {
    p_tenant: ctx.id,
    p_basis: f.basis,
    p_from: f.from,
    p_to: f.to,
    p_student: f.student,
    p_batch: f.batch,
    p_method: f.method,
    p_category: f.category,
    p_offset: offset,
    p_limit: limit,
    p_grain: f.grain,
  });
  if (error) {
    if (missingReports(error.code)) return null;
    throw new Error('Financial report unavailable');
  }
  return reportSchema.parse(data);
}
export async function namesFor(ctx: Context, f: Filters) {
  const [student, batch] = await Promise.all([
    f.student
      ? ctx.db
          .from('students')
          .select('name')
          .eq('institute_id', ctx.id)
          .eq('id', f.student)
          .limit(1)
          .overrideTypes<{ name: string }[], { merge: false }>()
      : null,
    f.batch
      ? ctx.db
          .from('batches')
          .select('name')
          .eq('institute_id', ctx.id)
          .eq('id', f.batch)
          .limit(1)
          .overrideTypes<{ name: string }[], { merge: false }>()
      : null,
  ]);
  if (student?.error || batch?.error) throw new Error('Report filters unavailable');
  return { student: student?.data?.[0]?.name, batch: batch?.data?.[0]?.name };
}

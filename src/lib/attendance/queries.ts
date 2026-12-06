import 'server-only';
import { z } from 'zod';
import { registry, param, type SearchParams } from '@/lib/registry/data';
import { dateSchema } from '@/lib/registry/validation';

export type Choice = { id: string; name: string };
export function parseDay(params: SearchParams, key: string, fallback: string) {
  const date = dateSchema.safeParse(param(params, key));
  return date.success ? date.data : fallback;
}
export function parseMonth(params: SearchParams, fallback: string) {
  const date = dateSchema.safeParse(param(params, 'month') + '-01');
  return date.success ? date.data.slice(0, 7) : fallback.slice(0, 7);
}
export function uuid(value: string) {
  const result = z.uuid().safeParse(value);
  return result.success ? result.data : null;
}
export const missingAttendance = (error: { code: string } | null) =>
  error?.code === 'PGRST202' || error?.code === '42883';

export async function attendanceWorkspace() {
  const ctx = await registry();
  const { data, error } = await ctx.db
    .from('batches')
    .select('id,name')
    .eq('institute_id', ctx.id)
    .order('name')
    .order('id')
    .overrideTypes<Choice[], { merge: false }>();
  if (error) throw new Error('Attendance batch choices unavailable');
  return { ...ctx, batches: data ?? [] };
}

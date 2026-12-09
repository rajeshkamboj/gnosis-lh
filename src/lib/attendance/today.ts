import 'server-only';
import type { z } from 'zod';
import type { registry } from '@/lib/registry/data';
import { monthSchema } from './model';

export type ScheduledClass = z.infer<typeof monthSchema>['classes'][number];

export async function daySchedule(ctx: Awaited<ReturnType<typeof registry>>, day: string) {
  const { data, error } = await ctx.db.rpc('attendance_month', {
    p_tenant: ctx.id,
    p_month: day.slice(0, 7) + '-01',
    p_batch: null,
  });
  const parsed = monthSchema.safeParse(data);
  if (error || !parsed.success) return null;

  return parsed.data.classes
    .filter((entry) => entry.class_on === day)
    .sort(
      (a, b) =>
        Number(Boolean(a.holiday || a.cancelled || a.register_id)) -
          Number(Boolean(b.holiday || b.cancelled || b.register_id)) ||
        (a.starts ?? '').localeCompare(b.starts ?? '') ||
        a.batch_name.localeCompare(b.batch_name),
    );
}

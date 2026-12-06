import { z } from 'zod';

export const markSchema = z.enum(['present', 'absent', 'leave']);
export type Mark = z.infer<typeof markSchema>;
export const marks = [
  { value: 'present', label: 'Present', short: 'P' },
  { value: 'absent', label: 'Absent', short: 'A' },
  { value: 'leave', label: 'Leave', short: 'L' },
] as const;

export const contextSchema = z.object({
  batch_id: z.uuid(),
  batch_name: z.string(),
  revision: z.number().int().nonnegative(),
  cancelled: z.boolean(),
  holiday: z.string().nullable(),
  roster_key: z.string(),
  scheduled: z.boolean(),
  future: z.boolean(),
  starts: z.string().nullable(),
  ends: z.string().nullable(),
  saved_at: z.string().nullable(),
  roster: z.array(
    z.object({
      student_id: z.uuid(),
      enrolment_id: z.uuid(),
      name: z.string(),
      public_code: z.string(),
      status: markSchema.nullable(),
    }),
  ),
});
export type Register = z.infer<typeof contextSchema>;
export const holidayContextSchema = z.object({
  holiday_id: z.uuid().nullable(),
  title: z.string().nullable(),
  batch_name: z.string().nullable(),
  fingerprint: z.string(),
  registers: z.array(
    z.object({ id: z.uuid(), batch: z.string(), revision: z.number(), marked: z.number() }),
  ),
});
export const monthSchema = z.object({
  classes: z.array(
    z.object({
      class_on: z.iso.date(),
      batch_id: z.uuid(),
      batch_name: z.string(),
      starts: z.string().nullable(),
      ends: z.string().nullable(),
      register_id: z.uuid().nullable(),
      revision: z.number().nullable(),
      cancelled: z.boolean(),
      holiday: z.string().nullable(),
    }),
  ),
  holidays: z.array(
    z.object({
      id: z.uuid(),
      day: z.iso.date(),
      title: z.string(),
      batch_id: z.uuid().nullable(),
      batch_name: z.string().nullable(),
    }),
  ),
});
export const reportSchema = z.array(
  z.object({
    day: z.iso.date(),
    batch: z.string(),
    batch_id: z.uuid(),
    student_id: z.uuid(),
    name: z.string(),
    public_code: z.string(),
    status: markSchema.nullable(),
  }),
);
export type ReportRow = z.infer<typeof reportSchema>[number];
export const todaySchema = z.object({
  eligible: z.number(),
  marked: z.number(),
  absent: z.number(),
});

export function monthDays(month: string) {
  const first = new Date(month + '-01T00:00:00Z');
  const next = new Date(first);
  next.setUTCMonth(first.getUTCMonth() + 1);
  const days = [];
  for (let d = new Date(first); d < next; d.setUTCDate(d.getUTCDate() + 1)) {
    days.push(d.toISOString().slice(0, 10));
  }
  return { offset: (first.getUTCDay() + 6) % 7, days };
}

export function monthShift(month: string, offset: number) {
  const first = new Date(month + '-01T00:00:00Z');
  first.setUTCMonth(first.getUTCMonth() + offset);
  return first.toISOString().slice(0, 7);
}

export function formatMonth(month: string) {
  return new Intl.DateTimeFormat('en-IN', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(month + '-01T00:00:00Z'));
}

export function coverage(rows: Pick<ReportRow, 'status'>[]) {
  const counts = { present: 0, absent: 0, leave: 0, unmarked: 0 };
  for (const row of rows) counts[row.status ?? 'unmarked']++;
  const marked = rows.length - counts.unmarked;
  return {
    ...counts,
    marked,
    eligible: rows.length,
    rate: marked ? (100 * counts.present) / marked : null,
  };
}

export function bulkPresent(current: Record<string, Mark | null>, overwrite: boolean) {
  return Object.fromEntries(
    Object.entries(current).map(([id, value]) => [id, overwrite || !value ? 'present' : value]),
  ) as Record<string, Mark | null>;
}

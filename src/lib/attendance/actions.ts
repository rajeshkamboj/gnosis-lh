'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { registry } from '@/lib/registry/data';
import { dateSchema } from '@/lib/registry/validation';
import { markSchema } from './model';

const base = { key: z.uuid(), day: dateSchema };
const digest = z.string().regex(/^[0-9a-f]{32}$/);
const revision = z
  .string()
  .regex(/^\d{1,9}$/)
  .transform(Number);
const reason = z.string().trim().min(1).max(500);
const changes = z
  .string()
  .max(130_000)
  .transform((value, ctx) => {
    try {
      return JSON.parse(value) as unknown;
    } catch {
      ctx.addIssue({ code: 'custom', message: 'Refresh the register and try again.' });
      return z.NEVER;
    }
  })
  .pipe(
    z
      .array(
        z.object({ student_id: z.uuid(), enrolment_id: z.uuid(), status: markSchema.nullable() }),
      )
      .min(1)
      .max(1000),
  );
const operations = {
  save: z.object({
    ...base,
    batch_id: z.uuid(),
    revision,
    roster_key: digest,
    marks: changes,
    reason: z.string().trim().max(500).optional(),
  }),
  publish_holiday: z.object({
    ...base,
    batch_id: z.union([z.uuid(), z.literal('').transform(() => null)]),
    fingerprint: digest,
    title: z.string().trim().min(1).max(120),
    reason,
    confirm: z.literal('true').optional(),
  }),
  withdraw_holiday: z.object({ ...base, holiday_id: z.uuid(), reason }),
  reopen: z.object({ ...base, batch_id: z.uuid(), revision, reason }),
};
type Operation = keyof typeof operations;
export type AttendanceResult = {
  error?: string;
  conflict?: boolean;
  saved?: boolean;
  retry?: boolean;
  unauthorized?: boolean;
  revision?: number;
  marked?: number;
  eligible?: number;
};

const expected = new Set([
  'A holiday prevents saving attendance',
  'Restore the cancelled register before marking attendance',
  'Attendance can be saved for scheduled classes through today',
  'The register or eligible roster changed. Review the latest version',
  'Enter a reason for editing this register',
  'A student is no longer eligible for this register',
  'There are no attendance changes to save',
  'A holiday already exists for this date and scope',
  'Registers changed. Preview the holiday again',
  'Confirm cancellation of the affected registers',
  'This holiday was already changed',
  'Withdraw the holiday before reopening the register',
  'This class cannot be reopened',
  'The register changed. Review the latest version',
  'This attendance request key was already used with different details',
]);

export async function saveAttendance(
  operation: Operation,
  _previous: AttendanceResult,
  form: FormData,
): Promise<AttendanceResult> {
  const { db, id } = await registry();
  if (!Object.hasOwn(operations, operation)) return { error: 'Unknown attendance action.' };
  const parsed = operations[operation].safeParse(Object.fromEntries(form));
  if (!parsed.success)
    return { error: parsed.error.issues[0]?.message ?? 'Review the required fields.' };
  const { key, ...p } = parsed.data;
  const { data, error } = await db.rpc('attendance_command', {
    p_tenant: id,
    p_key: key,
    p_operation: operation,
    p,
  });
  if (error) {
    const unauthorized = error.code === '42501';
    const unavailableBatch = error.code === 'P0002';
    const conflict =
      error.code === '40001' || error.message === 'A holiday prevents saving attendance';
    return {
      conflict,
      unauthorized,
      retry: !expected.has(error.message) && !unavailableBatch && !unauthorized,
      error: expected.has(error.message)
        ? error.message
        : unavailableBatch
          ? 'This batch is no longer available.'
          : unauthorized
            ? 'An active verified administrator session is required.'
            : 'The change could not be confirmed. Retry this exact submission to recover its result.',
    };
  }
  revalidatePath('/attendance');
  revalidatePath('/attendance/reports');
  revalidatePath('/calendar');
  revalidatePath('/calendar/holidays');
  revalidatePath('/dashboard');
  return { saved: true, revision: data?.revision, marked: data?.marked, eligible: data?.eligible };
}

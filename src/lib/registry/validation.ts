import { z } from 'zod';

const text = (max = 120) => z.string().trim().min(1).max(max);
const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((value) => value || null);
export const dateSchema = z.iso
  .date()
  .refine(
    (value) => value >= '1900-01-01' && value <= '2200-12-31',
    'Choose a date between 1900 and 2200.',
  );
const code = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9-]{0,31}$/, 'Use up to 32 letters, numbers and hyphens.');
const phone = z
  .string()
  .trim()
  .transform((value) => value.replace(/[ ().-]/g, ''))
  .transform((value) => (/^[6-9]\d{9}$/.test(value) ? '+91' + value : value))
  .pipe(
    z
      .string()
      .regex(/^\+[1-9]\d{7,14}$/, 'Enter a valid international or ten-digit Indian number.'),
  );
const grade = z
  .string()
  .regex(/^(?:[1-9]|1[012])$/, 'Choose a grade from 1 to 12.')
  .transform(Number);
const identity = {
  id: z.uuid(),
  revision: z
    .string()
    .regex(/^[1-9]\d*$/)
    .transform(Number),
};
const reason = text(500);
const person = {
  name: text(),
  father_name: text(),
  birth_date: dateSchema,
  school: text(160),
  grade,
  whatsapp: phone,
  alternate_phone: z.union([z.literal('').transform(() => null), phone]).optional(),
  address: optional(500),
  notes: optional(1000),
  admission_date: dateSchema,
};
export const studentSchema = z
  .object({ public_code: code, ...person })
  .refine((row) => row.birth_date < row.admission_date, {
    path: ['admission_date'],
    message: 'Admission must follow the date of birth.',
  });
const money = z
  .string()
  .trim()
  .regex(/^(?:0|[1-9]\d{0,6})(?:\.\d{1,2})?$/, 'Use rupees with at most two decimal places.')
  .transform((value) => {
    const [rupees, fraction = ''] = value.split('.');
    return Number(rupees) * 100 + Number(fraction.padEnd(2, '0'));
  })
  .refine((value) => value <= 100_000_000, 'Fee exceeds the allowed limit.');
const placement = {
  batch_id: z.uuid(),
  start_on: dateSchema,
  fee_plan_id: z.uuid(),
  monthly_paise: z.union([z.literal('').transform(() => null), money]).optional(),
  override_reason: optional(500),
};
const batch = { name: text(), subject: text(100), grade, description: optional(1000) };
export const commands = {
  student_create: studentSchema,
  student_edit: z
    .object({ ...identity, ...person })
    .refine((row) => row.birth_date < row.admission_date, {
      path: ['admission_date'],
      message: 'Admission must follow the date of birth.',
    }),
  student_status: z.object({
    ...identity,
    status: z.enum(['active', 'inactive', 'released']),
    reason,
  }),
  student_release: z.object({
    ...identity,
    end_on: dateSchema,
    affected: z.string().max(50_000),
    reason,
  }),
  student_archive: z.object({ ...identity, reason }),
  batch_create: z.object({ ...batch, start_on: dateSchema, monthly_paise: money }),
  batch_edit: z.object({ ...batch, ...identity }),
  batch_archive: z.object({ ...identity, reason }),
  batch_close: z.object({
    ...identity,
    end_on: dateSchema,
    affected: z.string().max(50_000),
    reason,
  }),
  schedule: z
    .object({
      id: z.uuid(),
      weekday: z.enum(['1', '2', '3', '4', '5', '6', '7']).transform(Number),
      start_on: dateSchema,
      starts_at: z.iso.time(),
      ends_at: z.iso.time(),
    })
    .refine((row) => row.starts_at < row.ends_at, {
      path: ['ends_at'],
      message: 'End time must follow start time.',
    }),
  term_adopt: z.object({ ...identity, fee_plan_id: z.uuid() }),
  fee_plan: z.object({ id: z.uuid(), start_on: dateSchema, monthly_paise: money }),
  enrol: z.object({ ...placement, student_id: z.uuid() }),
  close: z.object({ ...identity, end_on: dateSchema, reason }),
  date_correction: z.object({ ...identity, start_on: dateSchema, end_on: dateSchema, reason }),
  cancel: z.object({ ...identity, reason }),
  transfer: z.object({
    ...identity,
    ...placement,
    end_on: dateSchema,
    reason,
    same_day_confirmed: z.literal('true').optional(),
  }),
};
export type RegistryCommand = keyof typeof commands;

export function rosterStatus(
  row: { joined_on: string; closed_on: string | null; cancelled: boolean },
  date: string,
) {
  if (row.cancelled) return 'Cancelled';
  if (row.joined_on > date) return 'Scheduled';
  if (row.closed_on && row.closed_on < date) return 'Closed';
  return 'Active';
}

export function localDate(timezone: string) {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const value = (type: string) => parts.find((part) => part.type === type)?.value;
  return [value('year'), value('month'), value('day')].join('-');
}

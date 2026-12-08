import { z } from 'zod';

export const labels = {
  fee: 'Fee reminder',
  receipt: 'Payment confirmation',
  progress: 'Progress report',
  holiday: 'Holiday notice',
  schedule: 'Schedule change',
  exam: 'Exam notice',
  achievement: 'Achievement',
  general: 'General announcement',
} as const;
export const kindSchema = z.enum([
  'fee',
  'receipt',
  'progress',
  'holiday',
  'schedule',
  'exam',
  'achievement',
  'general',
]);
export type Kind = z.infer<typeof kindSchema>;
export const privateKind = (kind: Kind) =>
  kind === 'fee' || kind === 'receipt' || kind === 'progress';
export const phoneSchema = z.string().regex(/^\+[1-9]\d{7,14}$/);
export const upiSchema = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9._-]{2,128}@[a-zA-Z0-9.-]{2,64}$/);
export const audienceSchema = z.object({
  scope: z.enum(['student', 'selected', 'batch', 'active', 'dues']),
  students: z.array(z.uuid()).max(500),
  batch: z.uuid().nullable(),
  source: z.uuid().nullable(),
});
export const messageSchema = z
  .object({
    kind: kindSchema,
    title: z.string().trim().min(1).max(100),
    body: z.string().trim().max(500),
    audience: audienceSchema,
  })
  .refine(
    ({ kind, body, audience: a }) =>
      (privateKind(kind) || !!body) &&
      (a.scope !== 'student' || a.students.length === 1) &&
      (a.scope !== 'selected' || a.students.length > 0) &&
      (a.scope !== 'batch' || a.batch !== null) &&
      (a.scope !== 'dues' || kind === 'fee') &&
      (kind !== 'receipt' || (a.scope === 'student' && a.source !== null)),
    'Complete the message and choose a valid recipient scope.',
  );
export type Message = z.infer<typeof messageSchema>;
const recipientSchema = z.object({
  student_id: z.uuid(),
  phone: phoneSchema,
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  members: z.array(z.object({ id: z.uuid(), name: z.string(), detail: z.unknown() })).min(1),
  payment: z.object({ upi: upiSchema, name: z.string() }).nullable(),
});
export type Recipient = z.infer<typeof recipientSchema>;
export const reviewSchema = z.object({
  limited: z.boolean(),
  recipients: z.array(recipientSchema),
  skipped: z.array(z.object({ id: z.uuid(), name: z.string(), reason: z.string() })),
});
export const preparedSchema = z.object({
  id: z.uuid(),
  target: recipientSchema,
  kind: kindSchema,
  title: z.string(),
  body: z.string(),
});
export type Prepared = z.infer<typeof preparedSchema>;
export const inboxSchema = z.array(
  z.object({
    event_key: z.string(),
    kind: z.string(),
    title: z.string(),
    day: z.iso.date(),
    read_at: z.string().nullable(),
  }),
);

export function prefilledMessage(kind: Kind, title: string, body: string) {
  if (kind === 'fee')
    return 'Hello, I have a Gnosis Learning Hub fee reminder to share. Please see the attached card.';
  if (kind === 'receipt')
    return 'Thank you. Please see the attached Gnosis Learning Hub receipt confirmation.';
  if (kind === 'progress')
    return 'Hello, please see the attached Gnosis Learning Hub progress update.';
  return title + '\n\n' + body;
}
export function whatsappLink(number: string, message: string) {
  const phone = phoneSchema.parse(number);
  return 'https://wa.me/' + phone.slice(1) + '?text=' + encodeURIComponent(message);
}
export function paymentLink(upi: string, payee: string, paise: number) {
  if (!Number.isSafeInteger(paise) || paise <= 0)
    throw new Error('A positive INR balance is required.');
  return (
    'upi://pay?pa=' +
    encodeURIComponent(upiSchema.parse(upi)) +
    '&pn=' +
    encodeURIComponent(payee) +
    '&am=' +
    Math.floor(paise / 100) +
    '.' +
    String(paise % 100).padStart(2, '0') +
    '&cu=INR'
  );
}

const feeDetail = z.object({
  total: z.number().int().positive(),
  items: z.array(
    z.object({
      invoice: z.string(),
      due: z.iso.date(),
      paise: z.number().int(),
      batch: z.string(),
      month: z.iso.date(),
    }),
  ),
});
const receiptDetail = z.object({
  number: z.string(),
  day: z.iso.date(),
  paise: z.number().int().positive(),
});
const progressDetail = z.object({
  details: z.object({
    title: z.string(),
    subject: z.string(),
    exam_on: z.iso.date(),
    max_marks: z.number(),
  }),
  result: z.object({
    status: z.string(),
    marks: z.number().nullable(),
    grade: z.string().nullable(),
    remarks: z.string(),
  }),
  version: z.number().int(),
});
const money = (paise: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(paise / 100);

export function cardDetails(prepared: Prepared) {
  const { kind, title, body, target } = prepared;
  const member = target.members[0];
  if (kind === 'fee') {
    const data = feeDetail.parse(member.detail);
    const lines = [
      member.name,
      'Outstanding balance ' + money(data.total),
      ...data.items
        .slice(0, 8)
        .map(
          (i) =>
            i.batch +
            ' · ' +
            i.month.slice(0, 7) +
            ' · ' +
            i.invoice +
            ' · ' +
            money(i.paise) +
            ' · due ' +
            i.due,
        ),
    ];
    if (data.items.length > 8)
      lines.push(
        'Includes ' +
          (data.items.length - 8) +
          ' more invoices. Contact the institute for a breakdown.',
      );
    if (target.payment)
      lines.push(
        'UPI payee ' + target.payment.name + ' (' + target.payment.upi + ')',
        'Scan in your UPI app and verify the payee before paying.',
      );
    return {
      lines,
      upi: target.payment ? paymentLink(target.payment.upi, target.payment.name, data.total) : null,
    };
  }
  if (kind === 'receipt') {
    const data = receiptDetail.parse(member.detail);
    return {
      lines: [
        member.name,
        'Confirmed payment ' + money(data.paise),
        'Receipt ' + data.number,
        'Payment date ' + data.day,
      ],
      upi: null,
    };
  }
  if (kind === 'progress') {
    const { details, result, version } = progressDetail.parse(member.detail);
    const labels: Record<string, string> = {
      evaluated: 'Evaluated',
      absent: 'Absent',
      exempted: 'Exempted',
      not_evaluated: 'Not evaluated',
    };
    const mark =
      result.marks === null
        ? labels[result.status]
        : result.marks / 100 +
          ' / ' +
          details.max_marks / 100 +
          (result.grade ? ' · Grade ' + result.grade : '');
    return {
      lines: [
        member.name,
        details.title + ' · ' + details.subject,
        details.exam_on + ' · Publication v' + version,
        mark,
        ...(result.remarks ? [result.remarks] : []),
      ],
      upi: null,
    };
  }
  return { lines: [body || title], upi: null };
}

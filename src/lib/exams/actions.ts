'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { registry } from '@/lib/registry/data';
import { dateSchema } from '@/lib/registry/validation';
import { marksSchema, statusSchema } from './model';

const letters = (length: number) => z.string().trim().min(1).max(length);
const identity = {
  exam_id: z.uuid(),
  revision: z
    .string()
    .regex(/^\d{1,9}$/)
    .transform(Number),
};
const setup = {
  batch_id: z.uuid(),
  title: letters(120),
  subject: letters(80),
  exam_on: dateSchema,
  description: z.string().trim().max(1000),
  mode: z.enum(['full', 'selected']),
  max_marks: marksSchema,
  pass_marks: marksSchema,
};
const mark = {
  ...identity,
  student_id: z.uuid(),
  status: statusSchema,
  marks: z.union([z.literal('').transform(() => null), marksSchema]),
  remarks: z.string().trim().max(500),
};
const operations = {
  create: z.object(setup),
  setup: z.object({ ...identity, ...setup }),
  freeze: z.object({
    ...identity,
    fingerprint: z.string().regex(/^[a-f0-9]{32}$/),
    students: z.array(z.uuid()).min(1, 'Select at least one eligible student.').max(1000),
  }),
  reset: z.object({
    ...identity,
    reason: letters(500),
    confirm: z.literal('true').transform(() => true),
  }),
  mark: z.object(mark),
  publish: z.object(identity),
  correct: z.object({ ...mark, reason: letters(500) }),
};
export type ExamOperation = keyof typeof operations;
export type ExamReply = { error?: string };
const businessErrors = new Set([
  'Submit the revised form again',
  'Exam unavailable',
  'Return the exam to draft before editing setup',
  'Choose a batch running on the exam date',
  'Only draft rosters can be frozen',
  'Only students enrolled on the exam date can participate',
  'Select between 1 and 1000 distinct eligible students',
  'Confirm the draft reset and provide a reason',
  'Check exam state and supply a correction reason for published results',
  'Enter valid marks for the selected status',
  'Results can only be entered for frozen participants',
  'Record a result status for every participant before publishing',
  'Publish on or after the exam date',
]);

export async function changeExam(
  operation: ExamOperation,
  _previous: ExamReply,
  form: FormData,
): Promise<ExamReply> {
  const { db, id } = await registry();
  if (!Object.hasOwn(operations, operation)) return { error: 'Unknown exam action.' };
  const key = z.uuid().safeParse(form.get('key'));
  const input = operations[operation].safeParse({
    ...Object.fromEntries(form),
    students: form.getAll('students'),
  });
  if (!key.success || !input.success)
    return { error: input.error?.issues[0]?.message ?? 'Reload this form and try again.' };
  const payload = input.data;
  if ('max_marks' in payload && (payload.max_marks <= 0 || payload.pass_marks > payload.max_marks))
    return {
      error: 'Maximum marks must be positive and pass marks must not exceed maximum marks.',
    };
  if (
    'marks' in payload &&
    'status' in payload &&
    (payload.status === 'evaluated') !== (payload.marks !== null)
  )
    return { error: 'Enter marks for evaluated results only.' };
  const { data, error } = await db.rpc('exam_command', {
    p_tenant: id,
    p_key: key.data,
    p_op: operation,
    p: payload,
  });
  if (error) {
    if (error.code === '40001')
      return { error: 'The exam or roster changed. Reload and review the latest version.' };
    if (error.code === '42501')
      return { error: 'An active verified administrator session is required.' };
    return {
      error: businessErrors.has(error.message)
        ? error.message
        : 'The change could not be confirmed. Retry this submission.',
    };
  }
  revalidatePath('/exams');
  revalidatePath('/calendar');
  revalidatePath('/students', 'layout');
  const exam = z.object({ id: z.uuid() }).parse(data);
  redirect('/exams/' + exam.id + ('student_id' in payload ? '#results' : ''));
}

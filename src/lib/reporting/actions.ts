'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { registry } from '@/lib/registry/data';
import { dateSchema } from '@/lib/registry/validation';
import { money } from '@/lib/finance/money';
import { methodSchema } from './model';

export type ExpenseState = { error?: string; saved?: boolean; retry?: boolean };
export type ExpenseOp = 'record' | 'pay' | 'reverse';
const trimmed = (max: number) => z.string().trim().min(1).max(max);
const empty = z.literal('').transform(() => null);
const fields = {
  record: z
    .object({
      category: trimmed(80),
      description: trimmed(180),
      evidence_ref: z.string().trim().max(180),
      amount_paise: money,
      incurred_on: dateSchema,
      paid_on: dateSchema.or(empty),
      method: methodSchema.or(empty),
    })
    .refine(
      (p) => (!p.paid_on && !p.method) || (!!p.paid_on && !!p.method && p.paid_on >= p.incurred_on),
      'Enter a payment date and method together, on or after the incurred date.',
    ),
  pay: z.object({ id: z.uuid(), paid_on: dateSchema, method: methodSchema }),
  reverse: z.object({
    id: z.uuid(),
    reason: trimmed(500),
    confirmed: z.literal('true').transform(() => true),
  }),
};
const safeErrors = new Set([
  'Reload before changing a previously submitted request',
  'Choose valid incurred and payment dates and a matching tender',
  'Expense unavailable or already reversed',
  'This expense already has a payment',
  'Confirm the reversal and provide a reason',
  'That financial period is locked',
  'Expense reversal requires recent authenticator verification',
]);
export async function changeExpense(
  op: ExpenseOp,
  _previous: ExpenseState,
  form: FormData,
): Promise<ExpenseState> {
  if (!Object.hasOwn(fields, op)) return { error: 'Choose a valid expense action.' };
  const key = z.uuid().safeParse(form.get('key'));
  const input = fields[op].safeParse(Object.fromEntries(form));
  if (!key.success || !input.success)
    return { error: input.error?.issues[0]?.message ?? 'Reload before retrying.' };
  const { id, db } = await registry();
  const { error } = await db.rpc('operating_expense_command', {
    p_tenant: id,
    p_key: key.data,
    p_op: op,
    p: input.data,
  });
  if (error)
    return {
      retry: !safeErrors.has(error.message),
      error: safeErrors.has(error.message)
        ? error.message
        : 'The result is unconfirmed. Retry the same expense request.',
    };
  revalidatePath('/reports/expenses');
  revalidatePath('/reports/finance');
  return { saved: true };
}

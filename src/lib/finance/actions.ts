'use server';

import { revalidatePath } from 'next/cache';
import { registry } from '@/lib/registry/data';
import { operations, type FinanceOperation } from './validation';

export type FinanceResult = {
  error?: string;
  fields?: Record<string, string>;
  saved?: boolean;
  receipt?: string;
  number?: string;
  retry?: boolean;
};

const expected = new Set([
  'Finance posting is awaiting an approved billing policy',
  'Choose a valid posting date',
  'That financial period is locked',
  'Corrections require approval, recent authenticator verification and a reason',
  'That enrolment cannot be billed',
  'The quote changed. Review it again',
  'The cycle is not eligible for posting',
  'Review the recent matching cash receipt before confirming',
  'Allocation override requires approval and reason',
  'Selected invoice has no outstanding amount',
  'Use the original tender for this correction',
  'A receipt with a refund cannot be reversed in full',
  'Amount exceeds remaining receipt value',
  'Confirm that this correction reopens invoice dues',
  'Confirm that over-applied funds return to advance credit',
  'Adjustment exceeds eligible invoice value',
  'Enter a positive adjustment amount',
  'No new tuition has been earned through that date',
  'Choose a valid service cutoff',
  'This operation key was already used with different details',
]);

export async function saveFinance(
  operation: FinanceOperation,
  _prev: FinanceResult,
  form: FormData,
): Promise<FinanceResult> {
  const { db, id } = await registry();
  if (!Object.hasOwn(operations, operation)) return { error: 'Unknown finance action.' };
  const result = operations[operation].safeParse(Object.fromEntries(form));
  if (!result.success) {
    const fields: Record<string, string> = {};
    for (const issue of result.error.issues) fields[String(issue.path[0])] ??= issue.message;
    return { error: 'Review the highlighted fields.', fields };
  }
  const { key, ...p } = result.data;
  const { data, error } = await db.rpc('finance_command', {
    p_tenant: id,
    p_key: key,
    p_operation: operation,
    p,
  });
  if (error) {
    if (expected.has(error.message)) return { error: error.message };
    if (error.code === '23505' || error.code === '23P01')
      return { error: 'A document, billing cycle or tender reference already exists.' };
    if (error.code === 'P0002')
      return { error: 'The selected student or document is unavailable.' };
    if (error.code === '23514' || error.code === '23502')
      return { error: 'Check the amount, tender and bank reference.' };
    return {
      retry: true,
      error:
        'The transaction could not be confirmed. Retry this exact submission to recover its result.',
    };
  }
  revalidatePath('/fees');
  revalidatePath('/dashboard');
  return {
    saved: true,
    number: data?.number ?? undefined,
    receipt: operation === 'payment' ? data?.id : undefined,
  };
}

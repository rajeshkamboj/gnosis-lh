import { z } from 'zod';
import { dateSchema } from '../registry/validation';

import { money } from './money';

const base = { key: z.uuid(), student_id: z.uuid() };
const target = z.uuid();
const reference = z.string().trim().max(80).optional();
const reason = z.string().trim().min(1).max(500);
const method = z.enum(['cash', 'upi', 'bank']);
const yes = z.literal('true').optional();
const optionalMoney = z.union([money, z.literal('').transform(() => undefined)]).optional();
const optionalTarget = z.union([target, z.literal('').transform(() => undefined)]).optional();
const percent = z
  .union([
    z
      .string()
      .trim()
      .regex(/^\d{1,3}(?:\.\d{1,2})?$/)
      .transform((value) => {
        const [whole, fraction = ''] = value.split('.');
        return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
      })
      .refine((value) => value > 0 && value <= 10_000, 'Choose a percentage between 0 and 100.'),
    z.literal('').transform(() => undefined),
  ])
  .optional();
export const operations = {
  issue: z.object({
    ...base,
    target_id: target,
    bill_day: dateSchema,
    fingerprint: z.string().regex(/^[0-9a-f]{32}$/),
  }),
  payment: z.object({
    ...base,
    on_day: dateSchema,
    amount_paise: money,
    method,
    external_ref: reference,
    ack_duplicate: yes,
    target_id: optionalTarget,
    reason: z.string().trim().max(500).optional(),
  }),
  apply: z.object({ ...base, target_id: target }),
  refund: z.object({
    ...base,
    target_id: target,
    kind: z.enum(['refund', 'reversal']),
    on_day: dateSchema,
    amount_paise: optionalMoney,
    method,
    external_ref: reference,
    reason,
    ack_reopen: yes,
  }),
  adjust: z
    .object({
      ...base,
      target_id: target,
      kind: z.enum(['credit', 'debit', 'discount']),
      amount_paise: optionalMoney,
      discount_basis_points: percent,
      reason,
      ack_reopen: yes,
    })
    .superRefine((row, ctx) => {
      if ((row.amount_paise === undefined) === (row.discount_basis_points === undefined)) {
        ctx.addIssue({
          code: 'custom',
          path: ['amount_paise'],
          message: 'Enter one fixed amount or one discount percentage.',
        });
      }
      if (row.discount_basis_points !== undefined && row.kind !== 'discount') {
        ctx.addIssue({
          code: 'custom',
          path: ['discount_basis_points'],
          message: 'Percentages are only available for discounts.',
        });
      }
    }),
  recognize: z.object({ ...base, target_id: target, through_on: dateSchema }),
};
export type FinanceOperation = keyof typeof operations;

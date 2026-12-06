import { z } from 'zod';
export type Invoice = {
  id: string;
  student_id: string;
  enrolment_id: string;
  invoice_number: string;
  issue_on: string;
  due_on: string;
  amount_paise: number;
  net_paise: number;
  allocated_paise: number;
  due_paise: number;
  payer_name: string;
  public_code: string;
};
export type Receipt = {
  id: string;
  student_id: string;
  receipt_number: string;
  cash_on: string;
  amount_paise: number;
  advance_paise: number;
  corrected_paise: number;
  payer_name: string;
  public_code: string;
  method: 'cash' | 'upi' | 'bank';
  external_ref: string | null;
};
export const quoteSchema = z.object({
  fingerprint: z.string(),
  policy_id: z.uuid().nullable().optional(),
  from: z.string().optional(),
  until: z.string().optional(),
  nominal_days: z.number().optional(),
  amount_paise: z.number(),
  items: z.array(
    z.object({
      term_id: z.uuid(),
      from: z.string(),
      through: z.string(),
      days: z.number(),
      rate_paise: z.number(),
      amount_paise: z.number(),
    }),
  ),
});
export type Policy = {
  cycle_mode: string;
  due_days: number;
  allow_corrections: boolean;
  allow_allocation_override: boolean;
  auto_apply_credit: boolean;
};
export const tenderLabels = { cash: 'Cash', upi: 'UPI', bank: 'Bank transfer' };

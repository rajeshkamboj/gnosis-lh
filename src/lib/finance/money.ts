import { z } from 'zod';

export const money = z
  .string()
  .trim()
  .regex(/^(?:0|[1-9]\d{0,6})(?:\.\d{1,2})?$/, 'Enter rupees with up to two decimal places.')
  .transform((value) => {
    const [rupees, fraction = ''] = value.split('.');
    return Number(rupees) * 100 + Number(fraction.padEnd(2, '0'));
  })
  .refine(
    (paise) => paise > 0 && paise <= 100_000_000,
    'Enter a positive amount up to ₹10,00,000.',
  );

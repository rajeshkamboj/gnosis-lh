import { z } from 'zod';

export const emailSchema = z.string().trim().max(254).pipe(z.email());
export const codeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'Enter the six-digit code.');
export const factorSchema = z.uuid();
export const tokenSchema = z
  .string()
  .min(16)
  .max(512)
  .regex(/^[a-zA-Z0-9_-]+$/);
export const invitationTypeSchema = z.enum(['email', 'invite']);

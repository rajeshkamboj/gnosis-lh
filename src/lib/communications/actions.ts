'use server';

import QRCode from 'qrcode';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { registry } from '@/lib/registry/data';
import {
  cardDetails,
  messageSchema,
  phoneSchema,
  preparedSchema,
  privateKind,
  reviewSchema,
  upiSchema,
} from './model';

const allowedErrors = new Set([
  'Verified administrator required',
  'The guardian number changed. Reload before recording consent',
  'Confirm the recorded guardian decision',
  'Confirm the UPI payee before saving',
  'Notification unavailable',
  'Prepared message unavailable',
  'Recipient, consent or source data changed. Review a fresh preview',
  'Submit the updated preview again',
  'Record handoff before confirming that you sent the message',
]);

async function command(operation: string, p: Record<string, unknown>) {
  const { db, id } = await registry();
  const { data, error } = await db.rpc('communication_command', {
    p_tenant: id,
    p_op: operation,
    p,
  });
  return error
    ? {
        error: allowedErrors.has(error.message)
          ? error.message
          : 'Communication could not be saved. Reload and try again.',
      }
    : { data };
}

export async function reviewCommunication(input: unknown) {
  const msg = messageSchema.safeParse(input);
  if (!msg.success) return { error: msg.error.issues[0].message };
  const { db, id } = await registry();
  const { kind, audience: a } = msg.data;
  const { data, error } = await db.rpc('communication_preview', {
    p_tenant: id,
    p_kind: kind,
    p_scope: a.scope,
    p_students: a.students,
    p_batch: a.batch,
    p_source: a.source,
  });
  const parsed = reviewSchema.safeParse(data);
  if (error || !parsed.success) return { error: 'Recipient review could not be loaded.' };
  if (parsed.data.limited)
    return {
      error: 'The scope exceeds 500 students. Review smaller batches or selected students.',
    };
  return { message: msg.data, review: parsed.data };
}

export async function prepareCommunication(
  input: unknown,
  key: unknown,
  student: unknown,
  fingerprint: unknown,
) {
  const msg = messageSchema.safeParse(input);
  const identity = z
    .object({
      key: z.uuid(),
      student_id: z.uuid(),
      fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
    })
    .safeParse({ key, student_id: student, fingerprint });
  if (!msg.success || !identity.success)
    return { error: 'Review recipients again before preparing the message.' };
  const result = await command('prepare', {
    ...msg.data,
    ...identity.data,
    body: privateKind(msg.data.kind) ? '' : msg.data.body,
  });
  if (result.error) return { error: result.error };
  const prepared = preparedSchema.safeParse(result.data);
  if (!prepared.success) return { error: 'The prepared message could not be opened.' };
  revalidatePath('/communications');
  return { id: prepared.data.id };
}

export async function exportCommunication(input: unknown) {
  const id = z.uuid().safeParse(input);
  if (!id.success) return { error: 'Choose a prepared message.' };
  const result = await command('refresh', { id: id.data });
  if (result.error) return { error: result.error };
  const prepared = preparedSchema.parse(result.data);
  const card = cardDetails(prepared);
  return {
    prepared,
    lines: card.lines,
    qr: card.upi
      ? await QRCode.toDataURL(card.upi, { errorCorrectionLevel: 'M', width: 352, margin: 4 })
      : null,
    expires: Date.now() + 30_000,
  };
}

export async function updateCommunication(input: unknown, operation: unknown) {
  const parsed = z
    .object({ id: z.uuid(), operation: z.enum(['handoff', 'sent']) })
    .safeParse({ id: input, operation });
  if (!parsed.success) return { error: 'Choose an available message action.' };
  const result = await command(parsed.data.operation, { id: parsed.data.id });
  if (result.error) return { error: result.error };
  revalidatePath('/communications');
  revalidatePath('/notifications');
  return { saved: true };
}

export async function saveConsent(_previous: { error?: string; saved?: boolean }, form: FormData) {
  const data = z
    .object({
      student_id: z.uuid(),
      phone: phoneSchema,
      status: z.enum(['allowed', 'opted_out']),
      confirm: z.literal('true').transform(() => true),
    })
    .safeParse(Object.fromEntries(form));
  if (!data.success)
    return { error: 'Confirm the guardian decision and check the current number.' };
  const result = await command('consent', data.data);
  if (result.error) return { error: result.error };
  revalidatePath('/communications');
  return { saved: true };
}

export async function savePayee(_previous: { error?: string; saved?: boolean }, form: FormData) {
  if (form.get('confirm') !== 'true') return { error: 'Confirm the payee decision before saving.' };
  const clear = form.get('intent') === 'clear';
  const data = z
    .object({ upi: upiSchema, name: z.string().trim().min(1).max(80) })
    .safeParse(Object.fromEntries(form));
  if (!clear && !data.success) return { error: 'Enter a valid UPI address and payee name.' };
  const result = await command('payee', { ...data.data, clear, confirm: true });
  if (result.error) return { error: result.error };
  revalidatePath('/communications');
  return { saved: true };
}

export async function readNotification(form: FormData) {
  const event = z.string().min(1).max(160).safeParse(form.get('event'));
  if (!event.success) throw new Error('Invalid notification.');
  const result = await command('read', { event: event.data });
  if (result.error) throw new Error(result.error);
  revalidatePath('/notifications');
}

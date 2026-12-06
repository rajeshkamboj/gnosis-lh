'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireWorkspace } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import { commands, type RegistryCommand } from './validation';

export type RegistryState = { error?: string; fields?: Record<string, string>; saved?: boolean };

const errors: Record<string, string> = {
  '23P01':
    'This date overlaps an existing enrolment or timetable period. Review the current dates.',
  '23505': 'A matching code or effective date already exists.',
  '23514': 'One or more values conflict with the saved record.',
  '23503': 'One of the selected records is no longer available.',
  P0002: 'The record changed or is no longer available. Reload this page.',
  '42501': 'An active administrator session is required.',
};
const allowedMessages = new Set([
  'Student changed or admission would follow an enrolment',
  'Close all active and scheduled enrolments before releasing the student',
  'Student changed',
  'Batch changed',
  'Choose a valid last active date and reason',
  'Closure preview changed. Review the current enrolments again',
  'Choose a future effective date within the batch lifetime',
  'Choose an effective date within the batch lifetime',
  'Only future placements can be cancelled',
  'Invalid last active day',
  'Use the historical correction procedure for linked modules',
  'Corrected dates must stay within the batch lifetime, admission and agreed terms',
  'Only a closed enrolment can be corrected',
  'Student or batch is unavailable on the joining date',
  'Review the transfer dates and explicitly confirm any same-day transfer',
  'Fee plan changed. Review the agreed terms again',
  'Explain the fee override',
  'Last active day falls after batch closure',
  'This enrolment change would invalidate saved attendance. Clear the affected marks first',
  'This enrolment has posted fees in the affected dates. A linked finance correction is required',
  'This rate has posted fees in the affected dates. A linked finance correction is required',
  'Choose a prospective plan within the enrolment dates',
  'Release preview changed. Review the current enrolments again',
]);

export async function saveRegistry(
  action: RegistryCommand,
  _previous: RegistryState,
  form: FormData,
): Promise<RegistryState> {
  const { institute } = await requireWorkspace();
  if (!Object.hasOwn(commands, action)) return { error: 'Unknown registry action.' };
  const parsed = commands[action].safeParse(Object.fromEntries(form));
  if (!parsed.success) {
    const fields: Record<string, string> = {};
    for (const issue of parsed.error.issues) fields[String(issue.path[0])] ??= issue.message;
    return { error: 'Check the highlighted fields.', fields };
  }
  const client = await createClient();
  if (!client) return { error: 'Student and batch management is unavailable.' };
  const { data, error } = await client.rpc('registry_command', {
    p_institute: institute.id,
    p_action: action,
    p: parsed.data,
  });
  if (error)
    return {
      error:
        errors[error.code] ??
        (allowedMessages.has(error.message) ? error.message : 'The change could not be saved.'),
    };
  revalidatePath('/students/[id]', 'page');
  revalidatePath('/batches/[id]', 'page');
  revalidatePath('/students');
  revalidatePath('/batches');
  revalidatePath('/dashboard');
  if (action === 'student_create' && typeof data === 'string') redirect('/students/' + data);
  if (action === 'batch_create' && typeof data === 'string') redirect('/batches/' + data);
  return { saved: true };
}

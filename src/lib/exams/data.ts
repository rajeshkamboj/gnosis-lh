import 'server-only';

import { registry } from '@/lib/registry/data';
import type { Exam } from './model';

export const missingExamSchema = (error: { code: string } | null) =>
  ['42P01', 'PGRST205', 'PGRST202', '42883'].includes(error?.code ?? '');

export async function examWorkspace() {
  const ctx = await registry();
  const { data, error } = await ctx.db
    .from('batches')
    .select('id,name')
    .eq('institute_id', ctx.id)
    .order('name')
    .order('id')
    .overrideTypes<{ id: string; name: string }[], { merge: false }>();
  if (error) throw new Error('Exam batches could not be loaded');
  return { ...ctx, batches: data ?? [] };
}

export async function calendarExams(
  ctx: Awaited<ReturnType<typeof registry>>,
  first: string,
  last: string,
  batch: string | null,
) {
  let query = ctx.db
    .from('exams')
    .select('id,title,subject,exam_on,batch_id,state')
    .eq('institute_id', ctx.id)
    .neq('state', 'draft')
    .gte('exam_on', first)
    .lte('exam_on', last)
    .order('exam_on')
    .order('id');
  if (batch) query = query.eq('batch_id', batch);
  const { data, error } = await query.overrideTypes<
    Pick<Exam, 'id' | 'title' | 'subject' | 'exam_on' | 'batch_id' | 'state'>[],
    { merge: false }
  >();
  if (error && !missingExamSchema(error)) throw new Error('Calendar exams could not be loaded');
  return data ?? [];
}

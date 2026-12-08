import 'server-only';
import { registry } from '@/lib/registry/data';
import type { StudentChoice } from '@/components/communications/compose';

export function missingCommunications(error: { code: string } | null | undefined) {
  return ['PGRST205', 'PGRST202', '42P01', '42883'].includes(error?.code ?? '');
}
export type TargetState = { handed_off_at: string | null; confirmed_sent_at: string | null };
export function targetState(target?: TargetState) {
  if (target?.confirmed_sent_at) return 'Confirmed sent';
  if (target?.handed_off_at) return 'Handed off';
  return 'Prepared';
}
export function studentChoices(
  { db, id }: Awaited<ReturnType<typeof registry>>,
  search: string,
  student?: string | null,
) {
  let query = db.from('students').select('id,name,public_code,whatsapp').eq('institute_id', id);
  if (student) query = query.eq('id', student);
  else if (search) query = query.ilike('name', '%' + search.replace(/[%_\\]/g, '\\$&') + '%');
  return query
    .order('name')
    .order('id')
    .limit(100)
    .overrideTypes<StudentChoice[], { merge: false }>();
}

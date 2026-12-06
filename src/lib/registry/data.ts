import 'server-only';

import { requireWorkspace } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import { localDate } from './validation';

export async function registry() {
  const [{ institute }, db] = await Promise.all([requireWorkspace(), createClient()]);
  if (!db) throw new Error('Registry connection unavailable');
  return { db, id: institute.id, today: localDate(institute.timezone) };
}

export type SearchParams = Record<string, string | string[] | undefined>;
export function param(params: SearchParams, key: string) {
  const value = params[key];
  return typeof value === 'string' ? value : '';
}

export function paging(params: SearchParams) {
  const raw = Number(param(params, 'page'));
  const page = Number.isInteger(raw) && raw >= 1 && raw <= 1000 ? raw : 1;
  return { page, from: (page - 1) * 25, to: page * 25 - 1 };
}

export const rupees = (paise: number) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
  }).format(paise / 100);

export const weekdays = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];

export const grades = Array.from({ length: 12 }, (_, i) => ({
  value: String(i + 1),
  label: 'Grade ' + (i + 1),
}));

export type Student = {
  id: string;
  public_code: string;
  name: string;
  father_name: string;
  birth_date: string;
  school: string;
  grade: number;
  whatsapp: string;
  alternate_phone: string | null;
  address: string | null;
  notes: string | null;
  admission_date: string;
  status: 'active' | 'inactive' | 'released';
  archived_at: string | null;
  revision: number;
};
export type Batch = {
  id: string;
  name: string;
  subject: string;
  grade: number;
  start_date: string;
  closing_date: string | null;
  archived_at: string | null;
  description: string | null;
  revision: number;
};
export type FeePlan = {
  id: string;
  batch_id: string;
  effective_from: string;
  monthly_paise: number;
};
export type Enrolment = {
  id: string;
  student_id: string;
  batch_id: string;
  joined_on: string;
  closed_on: string | null;
  cancelled: boolean;
  revision: number;
  close_reason: string | null;
};
export type Term = {
  enrolment_id: string;
  monthly_paise: number;
  effective_from: string;
  override_reason: string | null;
};

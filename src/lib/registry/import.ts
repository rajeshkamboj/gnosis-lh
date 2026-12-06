'use server';

import { createHash } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { registry } from './data';
import { studentSchema } from './validation';
import { columns, parseCsv } from './csv';

const limit = 100;
type ImportRow = {
  number: number;
  code: string;
  name: string;
  state: 'Create' | 'Existing' | 'Review' | 'Invalid';
  message?: string;
};
type ImportState = {
  rows?: ImportRow[];
  fingerprint?: string;
  error?: string;
  completed?: boolean;
  created?: number;
  updated?: number;
};
type Match = {
  id: string;
  public_code: string;
  name: string;
  birth_date: string;
  whatsapp: string;
  revision: number;
};

export async function reviewImport(_previous: ImportState, form: FormData): Promise<ImportState> {
  const { db, id } = await registry();
  const file = form.get('file');
  if (
    !(file instanceof File) ||
    !file.size ||
    file.size > 512_000 ||
    !file.name.toLowerCase().endsWith('.csv')
  ) {
    return { error: 'Choose a CSV file no larger than 500 KB.' };
  }
  let rows: string[][];
  try {
    rows = parseCsv(new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()));
  } catch {
    return { error: 'Unable to read this CSV. Use UTF-8 and check the quoting.' };
  }
  const header = rows.shift()?.map((value) => value.trim());
  if (
    !header ||
    new Set(header).size !== header.length ||
    header.some((value) => !(columns as readonly string[]).includes(value)) ||
    columns
      .filter((key) => !['alternate_phone', 'address', 'notes'].includes(key))
      .some((key) => !header.includes(key))
  ) {
    return {
      error:
        'Use the template headings. The alternate phone, address and notes columns are optional.',
    };
  }
  if (rows.length < 1 || rows.length > limit)
    return { error: 'A file must contain 1 to 100 student records.' };
  const parsed = rows.map((row, index) => {
    const values = Object.fromEntries(header.map((key, i) => [key, row[i] ?? '']));
    const validation = studentSchema.safeParse(values);
    return {
      index: index + 2,
      values,
      result: validation.success && row.length === header.length ? validation.data : null,
      message:
        row.length !== header.length
          ? 'Column count differs from the heading.'
          : validation.success
            ? undefined
            : validation.error.issues[0]?.message,
    };
  });
  const counts = new Map<string, number>();
  for (const item of parsed)
    if (item.result)
      counts.set(item.result.public_code, (counts.get(item.result.public_code) ?? 0) + 1);
  const valid = parsed.flatMap((item) => (item.result ? [item.result] : []));
  const codes = [...counts.keys()];
  const birthDates = [...new Set(valid.map((row) => row.birth_date))];
  const [exact, candidates] = codes.length
    ? await Promise.all([
        db
          .from('students')
          .select('id,public_code,name,birth_date,whatsapp,revision')
          .eq('institute_id', id)
          .in('public_code', codes)
          .overrideTypes<Match[], { merge: false }>(),
        db
          .from('students')
          .select('id,public_code,name,birth_date,whatsapp,revision')
          .eq('institute_id', id)
          .in('birth_date', birthDates)
          .overrideTypes<Match[], { merge: false }>(),
      ])
    : [
        { data: [], error: null },
        { data: [], error: null },
      ];
  if (exact.error || candidates.error)
    return { error: 'Could not check existing records. Try again.' };
  const normal = (value: string) => value.trim().toLowerCase().replace(/\s+/g, ' ');
  const matches = new Map((exact.data ?? []).map((row) => [row.public_code, row]));
  const preview: ImportRow[] = parsed.map((item) => {
    const row = item.result;
    if (!row || counts.get(row.public_code)! > 1)
      return {
        number: item.index,
        code: item.values.public_code ?? '',
        name: item.values.name ?? '',
        state: 'Invalid',
        message: item.message ?? 'Duplicate student ID in this file.',
      };
    const exists = matches.get(row.public_code);
    const duplicate = candidates.data?.some(
      (candidate) =>
        candidate.public_code !== row.public_code &&
        candidate.birth_date === row.birth_date &&
        (normal(candidate.name) === normal(row.name) || candidate.whatsapp === row.whatsapp),
    );
    return {
      number: item.index,
      code: row.public_code,
      name: row.name,
      state: exists ? 'Existing' : duplicate ? 'Review' : 'Create',
      message: exists
        ? 'Existing records are skipped unless selected for update.'
        : duplicate
          ? 'Possible match on birth date and name or phone. Review before creating.'
          : undefined,
    };
  });
  const fingerprint = createHash('sha256')
    .update(
      JSON.stringify({
        header,
        parsed: valid,
        preview,
        existing: [...matches].sort(([a], [b]) => a.localeCompare(b)),
      }),
    )
    .digest('hex');
  if (form.get('intent') !== 'commit') return { rows: preview, fingerprint };
  if (form.get('fingerprint') !== fingerprint)
    return {
      error: 'The file or registry changed. Review a fresh preview before importing.',
      rows: preview,
      fingerprint,
    };
  if (preview.some((row) => row.state === 'Invalid'))
    return { error: 'Correct all invalid rows before importing.', rows: preview, fingerprint };
  const approvals = new Set(form.getAll('approved').map(String));
  const operations = valid.flatMap((row, index) => {
    const kind = preview[index].state;
    if (kind !== 'Create' && !approvals.has(row.public_code)) return [];
    const optionalColumns = ['alternate_phone', 'address', 'notes'] as const;
    const record: Partial<typeof row> = { ...row };
    for (const key of optionalColumns) if (!header.includes(key)) delete record[key];
    return [{ record, existing: matches.get(row.public_code) ?? null }];
  });
  if (!operations.length)
    return { error: 'There are no selected changes to save.', rows: preview, fingerprint };
  const { data, error } = await db.rpc('registry_import', { p_institute: id, p_rows: operations });
  if (error || !data)
    return {
      error: 'No rows were applied. A record may have changed. Review the file again.',
      rows: preview,
      fingerprint,
    };
  revalidatePath('/students');
  revalidatePath('/dashboard');
  return { completed: true, created: Number(data.created), updated: Number(data.updated) };
}

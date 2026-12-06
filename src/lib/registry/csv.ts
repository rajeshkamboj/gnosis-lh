export const columns = [
  'public_code',
  'name',
  'father_name',
  'birth_date',
  'school',
  'grade',
  'whatsapp',
  'alternate_phone',
  'address',
  'notes',
  'admission_date',
] as const;

export function parseCsv(input: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let closed = false;
  const source = input.replace(/^\uFEFF/, '');
  for (let i = 0; i < source.length; i++) {
    const character = source[i];
    if (quoted) {
      if (character === '"' && source[i + 1] === '"') {
        field += '"';
        i++;
      } else if (character === '"') {
        quoted = false;
        closed = true;
      } else field += character;
      continue;
    }
    if (character === ',' || character === '\n' || character === '\r') {
      row.push(field);
      field = '';
      closed = false;
      if (character !== ',') {
        if (character === '\r' && source[i + 1] === '\n') i++;
        if (row.some((value) => value.trim())) rows.push(row);
        row = [];
      }
    } else if (character === '"' && !field && !closed) quoted = true;
    else if (character === '"' || closed) throw new Error('Invalid quoting in the CSV.');
    else field += character;
  }
  if (quoted) throw new Error('An opening quote has no matching closing quote.');
  row.push(field);
  if (row.some((value) => value.trim())) rows.push(row);
  return rows;
}

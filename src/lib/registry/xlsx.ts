import { columns } from './csv';

const maxArchive = 512_000;
const maxXml = 1_000_000;
const decoder = new TextDecoder('utf-8', { fatal: true });

type Entry = { offset: number; compressed: number; size: number; method: number };

function readDirectory(bytes: ArrayBuffer) {
  const view = new DataView(bytes);
  let end = bytes.byteLength - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (
    end < 0 ||
    view.getUint16(end + 4, true) ||
    view.getUint16(end + 6, true) ||
    end + 22 + view.getUint16(end + 20, true) !== bytes.byteLength
  ) {
    throw new Error('This workbook is not a supported XLSX file.');
  }
  const count = view.getUint16(end + 10, true);
  const size = view.getUint32(end + 12, true);
  let position = view.getUint32(end + 16, true);
  if (count > 512 || position + size !== end)
    throw new Error('The workbook directory is too large or invalid.');
  const entries = new Map<string, Entry>();
  for (let i = 0; i < count; i++) {
    if (position + 46 > end || view.getUint32(position, true) !== 0x02014b50)
      throw new Error('Invalid workbook entry.');
    const length = view.getUint16(position + 28, true);
    const next =
      position +
      46 +
      length +
      view.getUint16(position + 30, true) +
      view.getUint16(position + 32, true);
    if (next > end || view.getUint16(position + 8, true) & 1)
      throw new Error('Encrypted or invalid workbook entry.');
    const name = decoder.decode(new Uint8Array(bytes, position + 46, length));
    if (entries.has(name)) throw new Error('Duplicate workbook entry.');
    entries.set(name, {
      offset: view.getUint32(position + 42, true),
      compressed: view.getUint32(position + 20, true),
      size: view.getUint32(position + 24, true),
      method: view.getUint16(position + 10, true),
    });
    position = next;
  }
  if (position !== end) throw new Error('Invalid workbook directory.');
  return { view, entries, directoryStart: end - size };
}

async function parseWorkbook(bytes: ArrayBuffer) {
  const { view, entries, directoryStart } = readDirectory(bytes);
  let remaining = maxXml;
  return async function xml(name: string) {
    const entry = entries.get(name);
    if (!entry || entry.size > remaining || ![0, 8].includes(entry.method)) {
      throw new Error('Workbook contains an unsupported or oversized worksheet.');
    }
    const { offset, compressed, size, method } = entry;
    if (offset + 30 > directoryStart || view.getUint32(offset, true) !== 0x04034b50)
      throw new Error('Invalid workbook data.');
    const start =
      offset + 30 + view.getUint16(offset + 26, true) + view.getUint16(offset + 28, true);
    if (start + compressed > directoryStart || (method === 0 && compressed !== size))
      throw new Error('Invalid workbook data.');
    const input = new Blob([bytes.slice(start, start + compressed)]);
    const stream =
      method === 8
        ? input.stream().pipeThrough(new DecompressionStream('deflate-raw'))
        : input.stream();
    const reader = stream.getReader();
    const output = new Uint8Array(size);
    let written = 0;
    try {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        if (written + chunk.value.byteLength > size)
          throw new Error('Workbook expansion exceeds the declared size.');
        output.set(chunk.value, written);
        written += chunk.value.byteLength;
      }
    } finally {
      await reader.cancel();
    }
    if (written !== size) throw new Error('Incomplete workbook entry.');
    remaining -= size;
    const source = decoder.decode(output);
    if (/<!DOCTYPE|<!ENTITY/i.test(source))
      throw new Error('Unsupported XML declaration in workbook.');
    const document = new DOMParser().parseFromString(source, 'application/xml');
    if (document.getElementsByTagName('parsererror').length)
      throw new Error('Invalid worksheet XML.');
    return document;
  };
}

function nodes(parent: Document | Element, tag: string) {
  return Array.from(parent.getElementsByTagNameNS('*', tag));
}

function cellIndex(reference: string | null) {
  const letters = reference?.match(/^([A-Z]{1,3})[1-9]\d*$/)?.[1];
  if (!letters) throw new Error('Invalid worksheet cell address.');
  return [...letters].reduce((value, letter) => value * 26 + letter.charCodeAt(0) - 64, 0) - 1;
}

function serialDate(value: string, date1904: boolean) {
  if (!/^\d{1,6}$/.test(value)) return value;
  const serial = Number(value);
  if (!date1904 && serial === 60) throw new Error('Excel date 29 February 1900 does not exist.');
  const base = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, serial < 60 ? 31 : 30);
  return new Date(base + serial * 86_400_000).toISOString().slice(0, 10);
}

export async function workbookToCsv(file: File) {
  if (!file.size || file.size > maxArchive)
    throw new Error('Choose an XLSX file no larger than 500 KB.');
  const bytes = await file.arrayBuffer();
  const xml = await parseWorkbook(bytes);
  const workbook = await xml('xl/workbook.xml');
  const first = nodes(workbook, 'sheet')[0];
  if (!first) throw new Error('The workbook has no worksheet.');
  const relationId = Array.from(first.attributes).find(
    (attribute) => attribute.localName === 'id',
  )?.value;
  const relations = await xml('xl/_rels/workbook.xml.rels');
  const relation = nodes(relations, 'Relationship').find(
    (link) => link.getAttribute('Id') === relationId,
  );
  const rawPath = relation?.getAttribute('Target') ?? '';
  const sheetPath = rawPath.startsWith('/') ? rawPath.slice(1) : 'xl/' + rawPath;
  if (
    relation?.getAttribute('TargetMode') === 'External' ||
    !/^xl\/worksheets\/[A-Za-z0-9_.-]+\.xml$/.test(sheetPath)
  ) {
    throw new Error('The first worksheet is missing or external.');
  }
  const hasSharedStrings = nodes(relations, 'Relationship').some((link) =>
    link.getAttribute('Type')?.endsWith('/sharedStrings'),
  );
  const shared = hasSharedStrings
    ? nodes(await xml('xl/sharedStrings.xml'), 'si').map((item) =>
        nodes(item, 't')
          .map((t) => t.textContent)
          .join(''),
      )
    : [];
  const sheet = await xml(sheetPath);
  const date1904 = ['true', '1'].includes(
    nodes(workbook, 'workbookPr')[0]?.getAttribute('date1904') ?? '',
  );
  const rows: string[][] = [];
  for (const row of nodes(sheet, 'row')) {
    const values: string[] = [];
    for (const cell of nodes(row, 'c')) {
      const value = nodes(cell, 'v')[0]?.textContent ?? '';
      const type = cell.getAttribute('t');
      if (nodes(cell, 'f').length || type === 'e' || type === 'b')
        throw new Error('Replace formulas, errors and booleans with values before importing.');
      const text =
        type === 's'
          ? shared[Number(value)]
          : type === 'inlineStr'
            ? nodes(cell, 't')
                .map((t) => t.textContent)
                .join('')
            : value;
      if (text === undefined) throw new Error('Invalid workbook text reference.');
      if (!text) continue;
      const index = cellIndex(cell.getAttribute('r'));
      if (index >= columns.length)
        throw new Error('The worksheet has data beyond the template columns.');
      const dateColumn = ['birth_date', 'admission_date'].includes(rows[0]?.[index]?.trim() ?? '');
      values[index] =
        dateColumn && !type
          ? serialDate(text, date1904)
          : dateColumn && type === 'd'
            ? text.slice(0, 10)
            : text;
      if (dateColumn && type === 'n') values[index] = serialDate(text, date1904);
    }
    if (values.some((value) => value.trim())) rows.push(values);
    if (rows.length > 101) throw new Error('A workbook may contain up to 100 student records.');
  }
  const width = rows[0]?.length ?? 0;
  if (rows.some((row) => row.length > width))
    throw new Error('A worksheet row extends beyond the headings.');
  const csv = rows
    .map((row) =>
      Array.from(
        { length: width },
        (_, i) => '"' + (row[i] ?? '').replaceAll('"', '""') + '"',
      ).join(','),
    )
    .join('\r\n');
  return new File([csv], file.name.replace(/\.xlsx$/i, '.csv'), { type: 'text/csv' });
}

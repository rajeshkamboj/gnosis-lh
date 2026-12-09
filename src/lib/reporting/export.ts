import { crc32 } from 'node:zlib';
import type { Cell } from './model';

export function csv(rows: Cell[][]) {
  return (
    rows
      .map((row) =>
        row
          .map((value) => {
            if (typeof value === 'number') return String(value);
            const clean = value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
            const safe = /^[\s\uFEFF]*[=+\-@＝＋－＠]|^[\t\r\n]/u.test(clean) ? "'" + clean : clean;
            return '"' + safe.replaceAll('"', '""') + '"';
          })
          .join(','),
      )
      .join('\r\n') + '\r\n'
  );
}
function xmlText(value: string) {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}
export function workbook(rows: Cell[][]) {
  const namespace = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const relationship = 'http://schemas.openxmlformats.org/package/2006/relationships';
  const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const sheet = rows
    .map(
      (row, i) =>
        '<row r="' +
        (i + 1) +
        '">' +
        row
          .map((cell) =>
            typeof cell === 'number'
              ? '<c t="n"><v>' + cell + '</v></c>'
              : '<c t="inlineStr"><is><t xml:space="preserve">' + xmlText(cell) + '</t></is></c>',
          )
          .join('') +
        '</row>',
    )
    .join('');
  const files = {
    '[Content_Types].xml':
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    '_rels/.rels':
      '<Relationships xmlns="' +
      relationship +
      '"><Relationship Id="rId1" Type="' +
      office +
      '/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml':
      '<workbook xmlns="' +
      namespace +
      '" xmlns:r="' +
      office +
      '"><sheets><sheet name="Report" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':
      '<Relationships xmlns="' +
      relationship +
      '"><Relationship Id="rId1" Type="' +
      office +
      '/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml':
      '<worksheet xmlns="' + namespace + '"><sheetData>' + sheet + '</sheetData></worksheet>',
  };
  const local: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  let directoryBytes = 0;
  for (const [filename, value] of Object.entries(files)) {
    const name = Buffer.from(filename);
    const data = Buffer.from('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + value);
    const checksum = crc32(data);
    const header = Buffer.alloc(30);
    const directory = Buffer.alloc(46);
    header.writeUInt32LE(0x04034b50);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(33, 12);
    header.writeUInt32LE(checksum, 14);
    header.writeUInt32LE(data.length, 18);
    header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(name.length, 26);
    directory.writeUInt32LE(0x02014b50);
    directory.writeUInt16LE(20, 4);
    directory.writeUInt16LE(20, 6);
    directory.writeUInt16LE(33, 14);
    directory.writeUInt32LE(checksum, 16);
    directory.writeUInt32LE(data.length, 20);
    directory.writeUInt32LE(data.length, 24);
    directory.writeUInt16LE(name.length, 28);
    directory.writeUInt32LE(offset, 42);
    local.push(header, name, data);
    central.push(directory, name);
    offset += header.length + name.length + data.length;
    directoryBytes += directory.length + name.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(directoryBytes, 12);
  end.writeUInt32LE(offset, 16);
  return Uint8Array.from(Buffer.concat([...local, ...central, end]));
}

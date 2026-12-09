import { test } from 'node:test';
import assert from 'node:assert/strict';
import { csv, workbook } from '../../src/lib/reporting/export.ts';
import { filterSchema, exportRows, reportSchema } from '../../src/lib/reporting/model.ts';

test('spreadsheet downloads protect formula-like text and preserve monetary values', () => {
  const rows = [[' =2+2', '<a>&', -19.22]];
  const value = csv(rows);
  assert.match(value, /^"' =2\+2"/);
  assert.match(value, /-19\.22\r\n$/);
  const zip = Buffer.from(workbook(rows));
  assert.equal(zip.readUInt32LE(0), 0x04034b50);
  assert.equal(zip.readUInt32LE(zip.length - 22), 0x06054b50);
  assert.match(zip.toString(), /<c t="inlineStr"><is><t xml:space="preserve"> =2\+2<\/t>/);
  assert.match(zip.toString(), /&lt;a&gt;&amp;/);
  assert.match(zip.toString(), /<c t="n"><v>-19\.22<\/v><\/c>/);
});
test('exports preserve basis, timezone, filters and period totals', () => {
  const filters = filterSchema.parse({
    basis: 'cash',
    from: '2026-12-01',
    to: '2026-12-08',
    student: null,
    batch: null,
    method: 'upi',
    category: null,
  });
  const report = reportSchema.parse({
    count: 0,
    timezone: 'Asia/Kolkata',
    generated_at: '2026-12-08T00:00:00Z',
    rows: [],
    summary: {
      net: -1922,
      positive: 0,
      negative: 1922,
      groups: [],
      periods: [{ label: '2026-12', amount_paise: -1922 }],
    },
  });
  const rows = exportRows(report, filters, {});
  assert.deepEqual(
    rows.find((r) => r[0] === 'Timezone'),
    ['Timezone', 'Asia/Kolkata'],
  );
  assert.deepEqual(
    rows.find((r) => r[0] === 'Method'),
    ['Method', 'upi'],
  );
  assert.deepEqual(
    rows.find((r) => r[0] === '2026-12'),
    ['2026-12', -19.22],
  );
  assert.equal(filterSchema.safeParse({ ...filters, basis: 'reconciliation' }).success, false);
});

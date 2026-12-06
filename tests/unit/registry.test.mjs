import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv } from '../../src/lib/registry/csv.ts';
import { commands, rosterStatus, studentSchema } from '../../src/lib/registry/validation.ts';

test('parses quoted commas, newline and escaped quotes in a UTF-8 CSV', () => {
  assert.deepEqual(parseCsv('\uFEFFid,notes\r\nA,"Hello, ""world""\nNext row"\r\n'), [
    ['id', 'notes'],
    ['A', 'Hello, "world"\nNext row'],
  ]);
  assert.throws(() => parseCsv('A,"broken'));
});

test('normalizes phone numbers and rejects impossible admission dates', () => {
  const student = {
    public_code: ' demo-01 ',
    name: 'Student',
    father_name: 'Guardian',
    school: 'Test School',
    grade: '6',
    birth_date: '2014-01-01',
    admission_date: '2026-01-01',
    whatsapp: '90000 00000',
  };
  const parsed = studentSchema.parse(student);
  assert.equal(parsed.public_code, 'DEMO-01');
  assert.equal(parsed.whatsapp, '+919000000000');
  assert.equal(
    studentSchema.safeParse({ ...student, admission_date: '2013-06-01' }).success,
    false,
  );
});

test('stores paise exactly and treats the day of release as active', () => {
  assert.equal(
    commands.fee_plan.parse({
      id: '20000000-0000-4000-8000-000000000011',
      start_on: '2027-01-01',
      monthly_paise: '0.29',
    }).monthly_paise,
    29,
  );
  const row = { joined_on: '2026-01-01', closed_on: '2026-02-12', cancelled: false };
  assert.equal(rosterStatus(row, '2026-02-12'), 'Active');
  assert.equal(rosterStatus(row, '2026-02-13'), 'Closed');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { bulkPresent, coverage, monthDays, monthShift } from '../../src/lib/attendance/model.ts';

test('bulk marking preserves explicit absence and leave unless replacement is requested', () => {
  const marks = { a: 'absent', b: 'leave', c: null };
  assert.deepEqual(bulkPresent(marks, false), { a: 'absent', b: 'leave', c: 'present' });
  assert.deepEqual(bulkPresent(marks, true), { a: 'present', b: 'present', c: 'present' });
  assert.equal(marks.c, null);
});

test('rates exclude unmarked classes and the month grid handles leap days', () => {
  assert.equal(coverage([{ status: 'present' }, { status: 'leave' }, { status: null }]).rate, 50);
  assert.equal(coverage([{ status: null }]).rate, null);
  assert.equal(monthDays('2028-02').days.at(-1), '2028-02-29');
  assert.equal(monthShift('2026-12', 1), '2027-01');
});

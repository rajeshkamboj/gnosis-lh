import test from 'node:test';
import assert from 'node:assert/strict';
import { money } from '../../src/lib/finance/money.ts';

test('finance input converts rupees without floating point rounding', () => {
  assert.equal(money.parse('1200.25'), 120025);
  assert.equal(money.parse('0.29'), 29);
  for (const bad of ['0', '0.001', '-1', '1e2', '1000000.01'])
    assert.equal(money.safeParse(bad).success, false);
});

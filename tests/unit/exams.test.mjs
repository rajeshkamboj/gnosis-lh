import { test } from 'node:test';
import assert from 'node:assert/strict';
import { displayMarks, marksSchema, progressAverage } from '../../src/lib/exams/model.ts';

test('marks use exact hundredths and preserve an evaluated zero', () => {
  assert.equal(marksSchema.parse('40.05'), 4005);
  assert.equal(marksSchema.parse('0'), 0);
  assert.equal(displayMarks(4000), '40');
  assert.equal(displayMarks(4005), '40.05');
  assert.equal(marksSchema.safeParse('1.235').success, false);
  assert.equal(marksSchema.safeParse('-0.01').success, false);
});

test('progress gives evaluated percentages equal weight and counts evaluated zero', () => {
  const result = (marks, maximum, status = 'evaluated') => ({
    exam: { max_marks: maximum },
    result: { marks, status },
  });
  assert.deepEqual(
    progressAverage([result(500, 1000), result(0, 4000), result(null, 3000, 'absent')]),
    { average: 25, count: 2 },
  );
  assert.deepEqual(progressAverage([result(null, 3000, 'exempted')]), { average: null, count: 0 });
});

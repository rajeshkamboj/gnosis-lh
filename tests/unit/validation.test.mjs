import assert from 'node:assert/strict';
import test from 'node:test';
import {
  codeSchema,
  emailSchema,
  factorSchema,
  invitationTypeSchema,
  tokenSchema,
} from '../../src/lib/auth/validation.ts';

test('email validation normalizes whitespace and rejects malformed or oversized values', () => {
  assert.equal(emailSchema.parse(' admin@example.test '), 'admin@example.test');
  assert.equal(emailSchema.safeParse('not-an-email').success, false);
  assert.equal(emailSchema.safeParse('a'.repeat(255) + '@example.test').success, false);
});

test('MFA validation requires a UUID and exactly six digits', () => {
  assert.equal(codeSchema.parse('001234'), '001234');
  assert.equal(codeSchema.safeParse('12345x').success, false);
  assert.equal(factorSchema.safeParse('missing').success, false);
});

test('confirmation restricts OTP types and rejects malformed token hashes', () => {
  assert.equal(invitationTypeSchema.safeParse('invite').success, true);
  assert.equal(invitationTypeSchema.safeParse('recovery').success, false);
  assert.equal(tokenSchema.safeParse('https://example.test/').success, false);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paymentLink, prefilledMessage, whatsappLink } from '../../src/lib/communications/model.ts';

test('private WhatsApp text contains no private names, marks, balances or receipt notes', () => {
  for (const kind of ['fee', 'receipt', 'progress']) {
    const text = prefilledMessage(kind, 'Synthetic Private Name', '₹3,400 · 38 / 50');
    const link = new URL(whatsappLink('+919000000000', text));
    assert.equal(link.origin, 'https://wa.me');
    assert.equal(link.pathname, '/919000000000');
    assert.ok(!link.searchParams.get('text').includes('Synthetic Private Name'));
    assert.ok(!link.searchParams.get('text').includes('3,400'));
  }
});

test('chat and verified payment links encode values as data', () => {
  const body = '<script> & ? / 🌿';
  assert.equal(new URL(whatsappLink('+919000000000', body)).searchParams.get('text'), body);
  assert.throws(() => whatsappLink('+91/evil', 'message'));
  const upi = new URL(paymentLink('synthetic@bank', 'Synthetic & Centre', 60401));
  assert.equal(upi.searchParams.get('pa'), 'synthetic@bank');
  assert.equal(upi.searchParams.get('pn'), 'Synthetic & Centre');
  assert.equal(upi.searchParams.get('am'), '604.01');
  assert.equal(upi.searchParams.get('cu'), 'INR');
  assert.throws(() => paymentLink('wrong & payee', 'Synthetic', 60401));
});

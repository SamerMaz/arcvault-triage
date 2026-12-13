const test = require('node:test');
const assert = require('node:assert/strict');
const { checkEnrichment } = require('./check-enrichment');

const invoiceMessage =
  'Invoice #8821 shows a charge of $1,240 but our contract rate is $980/month. Can someone look into this?';

const good = {
  core_issue: 'Invoice #8821 charges $1,240 instead of the $980/month contract rate.',
  identifiers: [{ type: 'invoice_number', value: '8821' }],
  amounts: [
    { label: 'charged', value: 1240 },
    { label: 'expected', value: 980 },
  ],
  urgency: 'Medium',
  urgency_evidence: 'Can someone look into this?',
};

test('passes a valid enrichment through unchanged', () => {
  assert.deepEqual(checkEnrichment(good, invoiceMessage), {
    ...good,
    enrichment_valid: true,
    enrichment_issues: [],
  });
});

test('an identifier that is not in the message is dropped and reported', () => {
  const result = checkEnrichment(
    { ...good, identifiers: [...good.identifiers, { type: 'account_id', value: 'ACC-4471' }] },
    invoiceMessage,
  );
  assert.deepEqual(result.identifiers, [{ type: 'invoice_number', value: '8821' }]);
  assert.equal(result.enrichment_valid, false);
  assert.match(result.enrichment_issues[0], /identifier not found.*ACC-4471/);
});

test('an amount that is not in the message is dropped, so code never computes on an invented number', () => {
  const result = checkEnrichment({ ...good, amounts: [...good.amounts, { label: 'other', value: 260 }] }, invoiceMessage);
  assert.deepEqual(result.amounts, good.amounts);
  assert.match(result.enrichment_issues[0], /amount not found.*260/);
});

test('amounts must be numbers, not strings', () => {
  const result = checkEnrichment({ ...good, amounts: [{ label: 'charged', value: '$1,240' }] }, invoiceMessage);
  assert.deepEqual(result.amounts, []);
  assert.equal(result.enrichment_valid, false);
});

test('unknown identifier type or amount label falls back to "other" but keeps the value', () => {
  const result = checkEnrichment(
    { ...good, identifiers: [{ type: 'invoice', value: '#8821' }], amounts: [{ label: 'billed', value: 1240 }, good.amounts[1]] },
    invoiceMessage,
  );
  assert.deepEqual(result.identifiers, [{ type: 'other', value: '#8821' }]);
  assert.deepEqual(result.amounts, [{ label: 'other', value: 1240 }, good.amounts[1]]);
  assert.equal(result.enrichment_valid, true);
});

test('money in the message that the model left out is reported', () => {
  const result = checkEnrichment({ ...good, amounts: [good.amounts[0]] }, invoiceMessage);
  assert.deepEqual(result.amounts, [good.amounts[0]]);
  assert.equal(result.enrichment_valid, false);
  assert.deepEqual(result.enrichment_issues, ['amount in message was not extracted: 980']);
});

test('urgency evidence that is paraphrased instead of quoted is cleared and reported', () => {
  const result = checkEnrichment({ ...good, urgency_evidence: 'Customer wants this fixed today' }, invoiceMessage);
  assert.equal(result.urgency_evidence, '');
  assert.equal(result.enrichment_valid, false);
  assert.equal(result.enrichment_issues.length, 1);
});

test('quote matching ignores case, spacing and dash or quote style', () => {
  const message = 'Checked our end — it’s definitely on yours.  Multiple users affected.';
  const result = checkEnrichment(
    { ...good, identifiers: [], amounts: [], urgency: 'High', urgency_evidence: "it's definitely on yours. multiple users affected" },
    message,
  );
  assert.equal(result.enrichment_valid, true);
});

test('only High urgency needs a supporting quote', () => {
  for (const urgency of ['Low', 'Medium']) {
    assert.equal(checkEnrichment({ ...good, urgency, urgency_evidence: '' }, invoiceMessage).enrichment_valid, true);
  }
  const high = checkEnrichment({ ...good, urgency: 'High', urgency_evidence: '' }, invoiceMessage);
  assert.match(high.enrichment_issues[0], /no supporting quote/);
});

test('invalid urgency is nulled, not guessed', () => {
  const result = checkEnrichment({ ...good, urgency: 'urgent' }, invoiceMessage);
  assert.equal(result.urgency, null);
  assert.equal(result.enrichment_valid, false);
});

test('missing or non-object input is invalid and returns empty fields', () => {
  for (const raw of [null, undefined, 'text', {}]) {
    const result = checkEnrichment(raw, invoiceMessage);
    assert.equal(result.enrichment_valid, false);
    assert.equal(result.core_issue, '');
    assert.deepEqual(result.identifiers, []);
    assert.deepEqual(result.amounts, []);
    assert.equal(result.urgency, null);
  }
});

test('digits that are part of another number, or not written as money, are not amounts', () => {
  const result = checkEnrichment(
    { ...good, amounts: [...good.amounts, { label: 'other', value: 40 }, { label: 'other', value: 8821 }] },
    invoiceMessage,
  );
  assert.deepEqual(result.amounts, good.amounts);
  assert.equal(result.enrichment_issues.length, 2);
});

test('a fragment of a longer identifier, or a single character, is not an identifier', () => {
  for (const value of ['88', '882', 'a', 'nvoice']) {
    const result = checkEnrichment({ ...good, identifiers: [{ type: 'invoice_number', value }] }, invoiceMessage);
    assert.deepEqual(result.identifiers, [], value);
    assert.equal(result.enrichment_valid, false, value);
  }
});

test('repeated identifiers and amounts are kept once', () => {
  const result = checkEnrichment(
    { ...good, identifiers: [...good.identifiers, ...good.identifiers], amounts: [...good.amounts, ...good.amounts] },
    invoiceMessage,
  );
  assert.deepEqual(result.identifiers, good.identifiers);
  assert.deepEqual(result.amounts, good.amounts);
  assert.equal(result.enrichment_valid, true);
});

test('a non-breaking hyphen from the model still matches a plain hyphen in the message', () => {
  const result = checkEnrichment(
    { ...good, identifiers: [], amounts: [], urgency: 'Low', urgency_evidence: 'compliance\u2011heavy org' },
    "We're a compliance-heavy org and this would save us hours every month.",
  );
  assert.equal(result.enrichment_valid, true);
});

test('a failed LLM call is named as the cause, not hidden behind field errors', () => {
  const result = checkEnrichment(undefined, invoiceMessage, 'Rate limit reached');
  assert.equal(result.enrichment_valid, false);
  assert.equal(result.enrichment_issues[0], 'enrichment call failed: Rate limit reached');
});

const test = require('node:test');
const assert = require('node:assert/strict');
const { checkClassification } = require('./check-classification');

const good = {
  reason: 'Dashboard is down for multiple users.',
  category: 'Incident/Outage',
  priority: 'High',
  confidence: 0.934,
};

test('passes a valid classification through unchanged', () => {
  assert.deepEqual(checkClassification(good), {
    category: 'Incident/Outage',
    priority: 'High',
    confidence: 0.934,
    classification_reason: 'Dashboard is down for multiple users.',
    classification_valid: true,
    classification_issues: [],
  });
});

test('confidence just under 0.7 is not rounded up past the escalation threshold', () => {
  assert.equal(checkClassification({ ...good, confidence: 0.696 }).confidence, 0.696);
});

test('unknown category nulls it and forces confidence to 0', () => {
  const result = checkClassification({ ...good, category: 'Outage' });
  assert.equal(result.category, null);
  assert.equal(result.confidence, 0);
  assert.equal(result.classification_valid, false);
  assert.match(result.classification_issues[0], /invalid category/);
});

test('wrong-case priority is rejected, not guessed', () => {
  const result = checkClassification({ ...good, priority: 'high' });
  assert.equal(result.priority, null);
  assert.equal(result.confidence, 0);
});

test('confidence outside 0..1 or not a number is rejected', () => {
  for (const confidence of [85, -0.1, '0.9', undefined]) {
    const result = checkClassification({ ...good, confidence });
    assert.equal(result.confidence, 0, `confidence ${confidence}`);
    assert.equal(result.classification_valid, false);
  }
});

test('missing or non-object input is invalid on every field', () => {
  for (const raw of [null, undefined, 'Bug Report', {}]) {
    const result = checkClassification(raw);
    assert.equal(result.classification_valid, false);
    assert.equal(result.classification_issues.length, 3);
    assert.equal(result.classification_reason, '');
  }
});

test('a failed LLM call is named as the cause, not hidden behind field errors', () => {
  const result = checkClassification(undefined, { message: 'Rate limit reached' });
  assert.equal(result.classification_valid, false);
  assert.equal(result.confidence, 0);
  assert.equal(result.classification_issues[0], 'classification call failed: Rate limit reached');
});

test('an LLM error invalidates the record even if the output looks complete', () => {
  const result = checkClassification(good, 'timeout');
  assert.equal(result.classification_valid, false);
  assert.equal(result.confidence, 0);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const { routeRequest, QUEUES, FALLBACK_QUEUE } = require('./route-request');
const { CATEGORIES } = require('./check-classification');

const classified = (overrides = {}) => ({
  category: 'Bug Report',
  priority: 'Medium',
  confidence: 0.95,
  classification_valid: true,
  ...overrides,
});

test('every category the classifier can return has a queue', () => {
  assert.deepEqual(Object.keys(QUEUES).sort(), [...CATEGORIES].sort());
});

const expected = {
  'Bug Report': 'Engineering',
  'Incident/Outage': 'Engineering',
  'Feature Request': 'Product',
  'Billing Issue': 'Billing',
  'Technical Question': 'Support',
};

for (const [category, queue] of Object.entries(expected)) {
  test(`${category} goes to ${queue}`, () => {
    const result = routeRequest(classified({ category }));
    assert.equal(result.queue, queue);
    assert.equal(result.routing_rule, `category:${category}`);
    assert.equal(result.routing_reason, `${category} requests go to ${queue}`);
  });
}

test('confidence of exactly 0.7 routes normally', () => {
  assert.equal(routeRequest(classified({ confidence: 0.7 })).queue, 'Engineering');
});

test('confidence just below 0.7 goes to Triage', () => {
  const result = routeRequest(classified({ confidence: 0.696 }));
  assert.equal(result.queue, FALLBACK_QUEUE);
  assert.equal(result.routing_rule, 'fallback:low_confidence');
  assert.equal(result.routing_reason, 'Confidence 0.696 is below 0.70, sent to Triage for manual sorting');
});

test('a failed classification goes to Triage', () => {
  const result = routeRequest(classified({ category: null, confidence: 0, classification_valid: false }));
  assert.equal(result.queue, FALLBACK_QUEUE);
  assert.equal(result.routing_rule, 'fallback:invalid_classification');
});

test('a confident but unmapped category goes to Triage', () => {
  const result = routeRequest(classified({ category: 'Sales Lead' }));
  assert.equal(result.queue, FALLBACK_QUEUE);
  assert.equal(result.routing_rule, 'fallback:unknown_category');
});

test('an inherited property name is not treated as a category', () => {
  assert.equal(routeRequest(classified({ category: 'constructor' })).queue, FALLBACK_QUEUE);
});

test('a missing or non-numeric confidence goes to Triage', () => {
  assert.equal(routeRequest(classified({ confidence: undefined })).queue, FALLBACK_QUEUE);
  assert.equal(routeRequest(classified({ confidence: '0.9' })).queue, FALLBACK_QUEUE);
});

test('empty input goes to Triage instead of throwing', () => {
  assert.equal(routeRequest(undefined).queue, FALLBACK_QUEUE);
  assert.equal(routeRequest(null).queue, FALLBACK_QUEUE);
});

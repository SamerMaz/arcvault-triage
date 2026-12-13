const test = require('node:test');
const assert = require('node:assert/strict');
const { escalateRequest, billingError, CONFIDENCE_THRESHOLD } = require('./escalate-request');
const { routeRequest, CONFIDENCE_THRESHOLD: ROUTING_THRESHOLD } = require('./route-request');

function routed(fields) {
  const record = {
    message: 'Is there a way to set up SSO with Okta?',
    category: 'Technical Question',
    confidence: 0.95,
    classification_valid: true,
    classification_issues: [],
    amounts: [],
    enrichment_valid: true,
    ...fields,
  };
  return { ...record, ...routeRequest(record) };
}

const rules = (result) => result.escalation_reasons.map((r) => r.rule);

test('a confident, ordinary request keeps its standard queue', () => {
  const result = escalateRequest(routed({}));
  assert.deepEqual(result, {
    queue: 'Support',
    standard_queue: 'Support',
    escalated: false,
    escalation_reasons: [],
  });
});

test('routing and escalation use the same confidence threshold', () => {
  assert.equal(CONFIDENCE_THRESHOLD, ROUTING_THRESHOLD);
});

test('confidence below 0.7 escalates and keeps the standard queue for reference', () => {
  const result = escalateRequest(routed({ confidence: 0.696 }));
  assert.equal(result.queue, 'Escalation');
  assert.equal(result.standard_queue, 'Triage');
  assert.equal(result.escalated, true);
  assert.deepEqual(rules(result), ['confidence:low']);
  assert.deepEqual(rules(escalateRequest(routed({ confidence: 0.7 }))), []);
});

test('a classification that cannot be trusted escalates', () => {
  const failed = routed({ classification_valid: false, confidence: 0, category: null });
  assert.deepEqual(rules(escalateRequest(failed)), ['classification:untrusted']);
  assert.deepEqual(rules(escalateRequest(routed({ confidence: 95 }))), ['classification:untrusted']);
  assert.deepEqual(rules(escalateRequest(routed({ category: 'Sales' }))), ['classification:untrusted']);
  for (const raw of [undefined, null, 'text', {}]) {
    const result = escalateRequest(raw);
    assert.equal(result.queue, 'Escalation');
    assert.equal(result.standard_queue, null);
    assert.deepEqual(rules(result), ['classification:untrusted']);
  }
});

test('escalation keywords match whole words in any case', () => {
  assert.deepEqual(rules(escalateRequest(routed({ message: 'Is this an OUTAGE on your side?' }))), ['keyword:outage']);
  assert.deepEqual(rules(escalateRequest(routed({ message: 'Two outages this week.' }))), ['keyword:outage']);
  assert.deepEqual(rules(escalateRequest(routed({ message: 'The API is down for all\nusers.' }))), [
    'keyword:down_for_all_users',
  ]);
  assert.deepEqual(rules(escalateRequest(routed({ message: 'Reports are down for everyone.' }))), [
    'keyword:down_for_all_users',
  ]);
  assert.deepEqual(rules(escalateRequest(routed({ message: 'Our routages table looks wrong.' }))), []);
  assert.deepEqual(rules(escalateRequest(routed({ message: 'Scroll down for all options.' }))), []);
});

test('an incident escalates even without a keyword', () => {
  const result = escalateRequest(
    routed({ category: 'Incident/Outage', message: 'Your dashboard stopped loading. Multiple users affected.' }),
  );
  assert.equal(result.queue, 'Escalation');
  assert.equal(result.standard_queue, 'Engineering');
  assert.deepEqual(rules(result), ['category:incident']);
});

test('every rule that fires is listed', () => {
  const result = escalateRequest(
    routed({ category: 'Incident/Outage', confidence: 0.5, message: 'Total outage, down for all users.' }),
  );
  assert.deepEqual(rules(result), [
    'confidence:low',
    'keyword:outage',
    'keyword:down_for_all_users',
    'category:incident',
  ]);
});

test('a billing error is the gap between charged and expected', () => {
  const billing = (amounts, extra) => escalateRequest(routed({ category: 'Billing Issue', amounts, ...extra }));
  const sample3 = billing([
    { label: 'charged', value: 1240 },
    { label: 'expected', value: 980 },
  ]);
  assert.equal(sample3.queue, 'Billing');
  assert.equal(sample3.escalated, false);

  const over = billing([
    { label: 'charged', value: 2150 },
    { label: 'expected', value: 1400 },
  ]);
  assert.equal(over.queue, 'Escalation');
  assert.equal(over.standard_queue, 'Billing');
  assert.deepEqual(over.escalation_reasons, [
    {
      rule: 'billing:amount_over_500',
      detail: 'Billing error of $750 (charged $2,150, expected $1,400) is over $500',
    },
  ]);

  const undercharged = billing([
    { label: 'charged', value: 100 },
    { label: 'expected', value: 900 },
  ]);
  assert.deepEqual(rules(undercharged), ['billing:amount_over_500']);

  const exactly500 = billing([
    { label: 'charged', value: 1500 },
    { label: 'expected', value: 1000 },
  ]);
  assert.equal(exactly500.escalated, false);
});

test('with no charged and expected pair, the largest amount is the billing error', () => {
  assert.deepEqual(billingError([{ label: 'charged', value: 1240 }]), {
    value: 1240,
    paired: false,
    basis: 'no charged and expected pair to compare',
  });
  const result = escalateRequest(
    routed({ category: 'Billing Issue', amounts: [{ label: 'charged', value: 1240 }] }),
  );
  assert.equal(
    result.escalation_reasons[0].detail,
    'Largest amount in the message, $1,240 (no charged and expected pair to compare) is over $500',
  );
  assert.deepEqual(billingError([{ label: 'other', value: 40 }, { label: 'other', value: 300 }]).value, 300);
  assert.equal(billingError([]), null);
  assert.equal(billingError(undefined), null);
  assert.equal(billingError([{ label: 'charged', value: 'lots' }]), null);
});

test('with several charged or expected amounts the widest gap counts', () => {
  const error = billingError([
    { label: 'charged', value: 100 },
    { label: 'charged', value: 880 },
    { label: 'expected', value: 900 },
  ]);
  assert.equal(error.value, 800);
  assert.equal(error.basis, 'charged $100, expected $900');
});

test('the gap is rounded to cents before it is compared with the limit', () => {
  const amounts = [
    { label: 'charged', value: 700.2 },
    { label: 'expected', value: 200.2 },
  ];
  assert.equal(billingError(amounts).value, 500);
  assert.equal(escalateRequest(routed({ category: 'Billing Issue', amounts })).escalated, false);
});

test('amounts only escalate billing issues', () => {
  const result = escalateRequest(routed({ category: 'Feature Request', amounts: [{ label: 'other', value: 9000 }] }));
  assert.equal(result.escalated, false);
});

test('a billing issue whose enrichment failed escalates, because its amounts are unknown', () => {
  const result = escalateRequest(routed({ category: 'Billing Issue', amounts: [], enrichment_valid: false }));
  assert.deepEqual(rules(result), ['billing:amount_unverified']);
  const other = escalateRequest(routed({ enrichment_valid: false }));
  assert.equal(other.escalated, false);
});

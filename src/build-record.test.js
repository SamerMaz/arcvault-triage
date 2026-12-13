const test = require('node:test');
const assert = require('node:assert/strict');
const { buildRecord, recordFileName } = require('./build-record');

const working = {
  request_id: 'ARC-003',
  source: 'Support Portal',
  message: 'Invoice #8821 shows a charge of $1,240 but our contract rate is $980/month.',
  received_at: '2026-12-13T15:00:00.000Z',
  category: 'Billing Issue',
  priority: 'Medium',
  confidence: 0.96,
  classification_reason: 'A disputed charge.',
  classification_valid: true,
  classification_issues: [],
  core_issue: 'Invoice #8821 charges $1,240 instead of $980.',
  identifiers: [{ type: 'invoice_number', value: '8821' }],
  amounts: [
    { label: 'charged', value: 1240 },
    { label: 'expected', value: 980 },
  ],
  urgency: 'Medium',
  urgency_evidence: '',
  enrichment_valid: true,
  enrichment_issues: [],
  queue: 'Billing',
  standard_queue: 'Billing',
  routing_rule: 'category:Billing Issue',
  routing_reason: 'Billing Issue requests go to Billing',
  escalated: false,
  escalation_reasons: [],
  summary: 'Invoice #8821 charges $1,240. The contract rate is $980/month.',
  summary_valid: true,
  summary_issues: [],
};

test('groups the working fields into one block per step, in a fixed order', () => {
  const record = buildRecord(working);
  assert.deepEqual(Object.keys(record), [
    'id',
    'received_at',
    'source',
    'message',
    'classification',
    'enrichment',
    'routing',
    'escalation',
    'summary',
    'checks',
  ]);
  assert.deepEqual(record.classification, {
    category: 'Billing Issue',
    priority: 'Medium',
    confidence: 0.96,
    reason: 'A disputed charge.',
  });
  assert.deepEqual(record.enrichment.identifiers, working.identifiers);
  assert.deepEqual(record.enrichment.amounts, working.amounts);
  assert.deepEqual(record.routing, {
    queue: 'Billing',
    standard_queue: 'Billing',
    rule: 'category:Billing Issue',
    reason: 'Billing Issue requests go to Billing',
  });
  assert.deepEqual(record.escalation, { flagged: false, reasons: [] });
  assert.equal(record.summary, working.summary);
  assert.deepEqual(record.checks, {
    classification_valid: true,
    enrichment_valid: true,
    summary_valid: true,
    issues: [],
  });
});

test('collects the issues of every step in order', () => {
  const record = buildRecord({
    ...working,
    classification_valid: false,
    classification_issues: ['classification call failed: Rate limit reached'],
    summary_valid: false,
    summary_issues: ['missing summary'],
  });
  assert.equal(record.checks.classification_valid, false);
  assert.deepEqual(record.checks.issues, ['classification call failed: Rate limit reached', 'missing summary']);
});

test('an escalated record shows the escalation queue, the standard queue and the reasons', () => {
  const reasons = [{ rule: 'billing:amount_over_500', detail: 'Billing error of $750 is over $500' }];
  const record = buildRecord({ ...working, queue: 'Escalation', escalated: true, escalation_reasons: reasons });
  assert.equal(record.routing.queue, 'Escalation');
  assert.equal(record.routing.standard_queue, 'Billing');
  assert.deepEqual(record.escalation, { flagged: true, reasons });
});

test('missing input still gives a complete record with every check failed', () => {
  for (const raw of [undefined, null, 'text', {}]) {
    const record = buildRecord(raw);
    assert.equal(record.id, 'unknown');
    assert.equal(record.classification.category, null);
    assert.deepEqual(record.enrichment.identifiers, []);
    assert.equal(record.routing.queue, null);
    assert.deepEqual(record.escalation, { flagged: false, reasons: [] });
    assert.deepEqual(record.checks, {
      classification_valid: false,
      enrichment_valid: false,
      summary_valid: false,
      issues: [],
    });
  }
});

test('file names keep normal ids and never contain a path', () => {
  assert.equal(recordFileName('ARC-001'), 'ARC-001.json');
  assert.equal(recordFileName('REQ-1432'), 'REQ-1432.json');
  assert.equal(recordFileName(17), '17.json');
  assert.equal(recordFileName('../../etc/passwd'), 'etc_passwd.json');
  assert.equal(recordFileName('C:\\temp\\x'), 'C_temp_x.json');
  assert.equal(recordFileName('..'), 'unknown.json');
  assert.equal(recordFileName(''), 'unknown.json');
  assert.equal(recordFileName(undefined), 'unknown.json');
  assert.equal(recordFileName('a'.repeat(200)).length, 85);
});

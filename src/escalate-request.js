const ESCALATION_QUEUE = 'Escalation';
const CONFIDENCE_THRESHOLD = 0.7;
const BILLING_ERROR_LIMIT = 500;
const KEYWORDS = [
  { rule: 'keyword:outage', label: 'outage', pattern: /\boutages?\b/ },
  {
    rule: 'keyword:down_for_all_users',
    label: 'down for all users',
    pattern: /\bdown for (?:all (?:of )?(?:our |the )?users|everyone|everybody)\b/,
  },
];

const toCents = (value) => Math.round(value * 100) / 100;
const money = (value) => `$${toCents(value).toLocaleString('en-US')}`;

// "Billing error" is read as the size of the error, not the size of the invoice:
// charged minus expected when the message gives both, otherwise the largest amount it names.
// With several charged or expected amounts the widest gap counts: when in doubt, a human looks.
function billingError(amounts) {
  const valid = (Array.isArray(amounts) ? amounts : []).filter((a) => Number.isFinite(a?.value));
  const values = (label) => valid.filter((a) => a.label === label).map((a) => a.value);
  let widest = null;
  for (const charged of values('charged')) {
    for (const expected of values('expected')) {
      const gap = toCents(Math.abs(charged - expected));
      if (!widest || gap > widest.value) {
        widest = { value: gap, paired: true, basis: `charged ${money(charged)}, expected ${money(expected)}` };
      }
    }
  }
  if (widest || !valid.length) return widest;
  return {
    value: Math.max(...valid.map((a) => a.value)),
    paired: false,
    basis: 'no charged and expected pair to compare',
  };
}

// Runs after routing. Every rule is checked and every rule that fires is listed, so the
// reviewer sees all the reasons. An escalated record keeps its standard queue for reference.
function escalateRequest(record) {
  const input = record && typeof record === 'object' ? record : {};
  const reasons = [];
  const add = (rule, detail) => reasons.push({ rule, detail });

  const confidence = input.confidence;
  const classified = input.classification_valid === true;
  if (!classified) {
    add('classification:untrusted', 'Classification failed its check');
  } else if (typeof confidence !== 'number' || !(confidence >= 0 && confidence <= 1)) {
    add('classification:untrusted', `Confidence ${JSON.stringify(confidence)} is not a number between 0 and 1`);
  } else if (confidence < CONFIDENCE_THRESHOLD) {
    add('confidence:low', `Confidence ${confidence} is below ${CONFIDENCE_THRESHOLD.toFixed(2)}`);
  } else if (typeof input.routing_rule !== 'string' || !input.routing_rule.startsWith('category:')) {
    add('classification:untrusted', `Routing found no standard queue (rule ${JSON.stringify(input.routing_rule)})`);
  }

  const message = String(input.message ?? '').toLowerCase().replace(/\s+/g, ' ');
  for (const { rule, label, pattern } of KEYWORDS) {
    if (pattern.test(message)) add(rule, `Message contains "${label}"`);
  }

  if (classified && input.category === 'Incident/Outage') {
    add('category:incident', 'Classified as Incident/Outage');
  }

  if (classified && input.category === 'Billing Issue') {
    const error = billingError(input.amounts);
    if (error && error.value > BILLING_ERROR_LIMIT) {
      const subject = error.paired ? 'Billing error of' : 'Largest amount in the message,';
      add('billing:amount_over_500', `${subject} ${money(error.value)} (${error.basis}) is over ${money(BILLING_ERROR_LIMIT)}`);
    } else if (input.enrichment_valid !== true) {
      add('billing:amount_unverified', 'Enrichment failed its check, so the billing amounts cannot be trusted');
    }
  }

  const standardQueue = input.queue ?? null;
  const escalated = reasons.length > 0;
  return {
    queue: escalated ? ESCALATION_QUEUE : standardQueue,
    standard_queue: standardQueue,
    escalated,
    escalation_reasons: reasons,
  };
}

module.exports = { escalateRequest, billingError, ESCALATION_QUEUE, CONFIDENCE_THRESHOLD, BILLING_ERROR_LIMIT };

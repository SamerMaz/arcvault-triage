const QUEUES = {
  'Bug Report': 'Engineering',
  'Incident/Outage': 'Engineering',
  'Feature Request': 'Product',
  'Billing Issue': 'Billing',
  'Technical Question': 'Support',
};
const FALLBACK_QUEUE = 'Triage';
const CONFIDENCE_THRESHOLD = 0.7;

function routeRequest(record) {
  const input = record && typeof record === 'object' ? record : {};
  const fallback = (rule, reason) => ({
    queue: FALLBACK_QUEUE,
    routing_rule: `fallback:${rule}`,
    routing_reason: `${reason}, sent to ${FALLBACK_QUEUE} for manual sorting`,
  });

  if (input.classification_valid !== true) {
    const cause = Array.isArray(input.classification_issues) ? input.classification_issues[0] : null;
    return fallback('invalid_classification', `Classification failed its check${cause ? ` (${cause})` : ''}`);
  }

  const confidence = input.confidence;
  if (typeof confidence !== 'number' || !(confidence >= 0 && confidence <= 1)) {
    return fallback('invalid_confidence', `Confidence ${JSON.stringify(confidence)} is not a number between 0 and 1`);
  }
  if (confidence < CONFIDENCE_THRESHOLD) {
    return fallback(
      'low_confidence',
      `Confidence ${confidence} is below ${CONFIDENCE_THRESHOLD.toFixed(2)}`,
    );
  }

  const known = typeof input.category === 'string' && Object.hasOwn(QUEUES, input.category);
  const queue = known ? QUEUES[input.category] : null;
  if (!queue) return fallback('unknown_category', `No queue is mapped to category ${JSON.stringify(input.category)}`);

  return {
    queue,
    routing_rule: `category:${input.category}`,
    routing_reason: `${input.category} requests go to ${queue}`,
  };
}

module.exports = { routeRequest, QUEUES, FALLBACK_QUEUE, CONFIDENCE_THRESHOLD };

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

  if (input.classification_valid !== true) return fallback('invalid_classification', 'Classification failed its check');

  const confidence = input.confidence;
  if (typeof confidence !== 'number' || Number.isNaN(confidence)) {
    return fallback('invalid_classification', 'Confidence is not a number');
  }
  if (confidence < CONFIDENCE_THRESHOLD) {
    return fallback(
      'low_confidence',
      `Confidence ${confidence} is below ${CONFIDENCE_THRESHOLD.toFixed(2)}`,
    );
  }

  const queue = Object.hasOwn(QUEUES, input.category) ? QUEUES[input.category] : null;
  if (!queue) return fallback('unknown_category', `No queue is mapped to category ${JSON.stringify(input.category)}`);

  return {
    queue,
    routing_rule: `category:${input.category}`,
    routing_reason: `${input.category} requests go to ${queue}`,
  };
}

module.exports = { routeRequest, QUEUES, FALLBACK_QUEUE, CONFIDENCE_THRESHOLD };

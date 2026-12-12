const CATEGORIES = ['Bug Report', 'Feature Request', 'Billing Issue', 'Technical Question', 'Incident/Outage'];
const PRIORITIES = ['Low', 'Medium', 'High'];

// Any invalid field forces confidence to 0, so the record falls through to the
// low-confidence fallback (step 4) and human escalation (step 6) instead of passing as confident.
function checkClassification(raw) {
  const input = raw && typeof raw === 'object' ? raw : {};
  const issues = [];

  const category = CATEGORIES.includes(input.category) ? input.category : null;
  if (!category) issues.push(`invalid category: ${JSON.stringify(input.category)}`);

  const priority = PRIORITIES.includes(input.priority) ? input.priority : null;
  if (!priority) issues.push(`invalid priority: ${JSON.stringify(input.priority)}`);

  const validConfidence = typeof input.confidence === 'number' && input.confidence >= 0 && input.confidence <= 1;
  if (!validConfidence) issues.push(`invalid confidence: ${JSON.stringify(input.confidence)}`);

  const valid = issues.length === 0;
  return {
    category,
    priority,
    confidence: valid ? input.confidence : 0,
    classification_reason: typeof input.reason === 'string' ? input.reason.trim() : '',
    classification_valid: valid,
    classification_issues: issues,
  };
}

module.exports = { checkClassification, CATEGORIES, PRIORITIES };

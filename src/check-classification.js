const CATEGORIES = ['Bug Report', 'Feature Request', 'Billing Issue', 'Technical Question', 'Incident/Outage'];
const PRIORITIES = ['Low', 'Medium', 'High'];

// Any invalid field or a failed LLM call marks the record invalid and forces confidence to 0.
// Routing (step 4) then sends it to Triage as fallback:invalid_classification, and it can
// never pass as confident in escalation (step 6).
function checkClassification(raw, llmError) {
  const input = raw && typeof raw === 'object' ? raw : {};
  const issues = [];
  if (llmError) issues.push(`classification call failed: ${llmError.message ?? llmError}`);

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

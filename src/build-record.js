// The id comes from the sender, so it is never used as a path as-is: "../../x" becomes "x.json".
function recordFileName(id) {
  const safe = String(id ?? '')
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
  return `${safe || 'unknown'}.json`;
}

// Turns the flat working data of the pipeline into the record a team receives:
// fixed field order, one block per step, and every failed check listed in one place.
function buildRecord(raw) {
  const input = raw && typeof raw === 'object' ? raw : {};
  const list = (value) => (Array.isArray(value) ? value : []);

  return {
    id: String(input.request_id ?? 'unknown'),
    received_at: input.received_at ?? null,
    source: input.source ?? null,
    message: input.message ?? '',
    classification: {
      category: input.category ?? null,
      priority: input.priority ?? null,
      confidence: input.confidence ?? null,
      reason: input.classification_reason ?? '',
    },
    enrichment: {
      core_issue: input.core_issue ?? '',
      identifiers: list(input.identifiers),
      amounts: list(input.amounts),
      urgency: input.urgency ?? null,
      urgency_evidence: input.urgency_evidence ?? '',
    },
    routing: {
      queue: input.queue ?? null,
      standard_queue: input.standard_queue ?? null,
      rule: input.routing_rule ?? null,
      reason: input.routing_reason ?? '',
    },
    escalation: {
      flagged: input.escalated === true,
      reasons: list(input.escalation_reasons),
    },
    summary: input.summary ?? '',
    checks: {
      classification_valid: input.classification_valid === true,
      enrichment_valid: input.enrichment_valid === true,
      summary_valid: input.summary_valid === true,
      issues: [
        ...list(input.classification_issues),
        ...list(input.enrichment_issues),
        ...list(input.summary_issues),
      ],
    },
  };
}

module.exports = { buildRecord, recordFileName };

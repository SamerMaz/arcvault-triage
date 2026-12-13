const IDENTIFIER_TYPES = ['account_id', 'invoice_number', 'error_code', 'other'];
const AMOUNT_LABELS = ['charged', 'expected', 'other'];
const URGENCIES = ['Low', 'Medium', 'High'];

// Models often swap straight quotes and hyphens for typographic ones when they copy text.
function normalizeText(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

// True only when needle sits in haystack as whole words: "88" is not found in "8821".
function foundAsToken(haystack, needle) {
  if (!needle) return false;
  for (let i = haystack.indexOf(needle); i !== -1; i = haystack.indexOf(needle, i + 1)) {
    const before = haystack[i - 1] ?? ' ';
    const after = haystack[i + needle.length] ?? ' ';
    if (!/[a-z0-9]/.test(before) && !/[a-z0-9]/.test(after)) return true;
  }
  return false;
}

// Only numbers written as money count: "$1,240" or "980 USD", not an invoice or error number.
function moneyInText(text) {
  const pattern = /[$\u20AC\u00A3]\s?(\d[\d,]*(?:\.\d+)?)|(\d[\d,]*(?:\.\d+)?)\s?(?:usd|eur|gbp|dollars?|euros?|pounds?)\b/g;
  return [...text.matchAll(pattern)].map((m) => Number((m[1] ?? m[2]).replace(/,/g, '')));
}

// Anything the model claims to have extracted must literally appear in the message.
// Values that do not are dropped and reported, so an invented ID never reaches a queue.
function checkEnrichment(raw, message, llmError) {
  const input = raw && typeof raw === 'object' ? raw : {};
  const haystack = normalizeText(message);
  const issues = [];
  if (llmError) issues.push(`enrichment call failed: ${llmError.message ?? llmError}`);

  const coreIssue = typeof input.core_issue === 'string' ? input.core_issue.trim() : '';
  if (!coreIssue) issues.push('missing core_issue');

  const identifiers = [];
  if (!Array.isArray(input.identifiers)) issues.push('identifiers is not a list');
  for (const item of Array.isArray(input.identifiers) ? input.identifiers : []) {
    const value = typeof item?.value === 'string' ? item.value.trim() : '';
    if (value.length < 2 || !foundAsToken(haystack, normalizeText(value))) {
      issues.push(`identifier not found in message: ${JSON.stringify(item?.value)}`);
      continue;
    }
    const type = IDENTIFIER_TYPES.includes(item.type) ? item.type : 'other';
    if (!identifiers.some((kept) => kept.type === type && kept.value === value)) identifiers.push({ type, value });
  }

  const amounts = [];
  const money = moneyInText(haystack);
  if (!Array.isArray(input.amounts)) issues.push('amounts is not a list');
  for (const item of Array.isArray(input.amounts) ? input.amounts : []) {
    const value = item?.value;
    if (typeof value !== 'number' || !money.includes(value)) {
      issues.push(`amount not found in message: ${JSON.stringify(value)}`);
      continue;
    }
    const label = AMOUNT_LABELS.includes(item.label) ? item.label : 'other';
    if (!amounts.some((kept) => kept.label === label && kept.value === value)) amounts.push({ label, value });
  }
  for (const value of new Set(money)) {
    if (!amounts.some((kept) => kept.value === value)) issues.push(`amount in message was not extracted: ${value}`);
  }

  const urgency = URGENCIES.includes(input.urgency) ? input.urgency : null;
  if (!urgency) issues.push(`invalid urgency: ${JSON.stringify(input.urgency)}`);

  let evidence = typeof input.urgency_evidence === 'string' ? input.urgency_evidence.trim() : '';
  if (evidence && !foundAsToken(haystack, normalizeText(evidence))) {
    issues.push(`urgency evidence is not a quote from the message: ${JSON.stringify(evidence)}`);
    evidence = '';
  }
  if (!evidence && urgency === 'High') issues.push('urgency High has no supporting quote');

  return {
    core_issue: coreIssue,
    identifiers,
    amounts,
    urgency,
    urgency_evidence: evidence,
    enrichment_valid: issues.length === 0,
    enrichment_issues: issues,
  };
}

module.exports = { checkEnrichment, IDENTIFIER_TYPES, AMOUNT_LABELS, URGENCIES };

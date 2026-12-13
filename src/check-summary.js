const MIN_SENTENCES = 2;
const MAX_SENTENCES = 3;

// A dot inside "arcvault.io/user" or "$1,240.50" does not end a sentence: only one followed by a space or the end does.
const ABBREVIATION = /\b(?:e\.g|i\.e|etc|vs|inc|ltd|corp|approx)\.$/i;

function countSentences(text) {
  let count = 0;
  let counted = 0;
  for (const match of text.matchAll(/[.!?]+["')\]]*(?=\s|$)/g)) {
    const end = match.index + match[0].length;
    if (end < text.length && ABBREVIATION.test(text.slice(0, end))) continue;
    count += 1;
    counted = end;
  }
  return text.slice(counted).trim() ? count + 1 : count;
}

// Numbers are compared as written, not as values: "0088" is not "88" and "2.10" is not "2.1".
// A comma only joins digits as a thousands separator, so "8821,8822" stays two numbers.
function numbersIn(text) {
  const pattern = /(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?/g;
  return (String(text ?? '').match(pattern) ?? []).map((n) => n.replace(/,/g, ''));
}

// Models like typographic quotes and hyphens; downstream tools and searches work better with plain ones.
function toPlainText(text) {
  return text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

// The summary is free text, so it cannot be checked field by field. Two things can be:
// its length, and that every number in it (IDs, error codes, amounts) is written in the message.
// A failing summary is kept and flagged, because the team still needs something to read.
function checkSummary(raw, message, llmError) {
  const input = raw && typeof raw === 'object' ? raw : {};
  const issues = [];
  if (llmError) issues.push(`summary call failed: ${llmError.message ?? llmError}`);

  const summary = typeof input.summary === 'string' ? toPlainText(input.summary) : '';
  if (!summary) {
    issues.push('missing summary');
  } else {
    const sentences = countSentences(summary);
    if (sentences < MIN_SENTENCES || sentences > MAX_SENTENCES) {
      issues.push(`summary has ${sentences} sentence(s), expected ${MIN_SENTENCES} to ${MAX_SENTENCES}`);
    }
    const known = numbersIn(message);
    const invented = [...new Set(numbersIn(summary).filter((n) => !known.includes(n)))];
    if (invented.length) issues.push(`summary has numbers that are not in the message: ${invented.join(', ')}`);
  }

  return {
    summary,
    summary_valid: issues.length === 0,
    summary_issues: issues,
  };
}

module.exports = { checkSummary, MIN_SENTENCES, MAX_SENTENCES };

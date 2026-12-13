const test = require('node:test');
const assert = require('node:assert/strict');
const { checkSummary } = require('./check-summary');

const message =
  'Invoice #8821 shows a charge of $1,240 but our contract rate is $980/month. Can someone look into this?';
const good =
  'The customer reports that invoice #8821 charges $1,240 while their contract rate is $980/month. They ask for the invoice to be reviewed.';

test('passes a two-sentence summary that only uses numbers from the message', () => {
  assert.deepEqual(checkSummary({ summary: good }, message), {
    summary: good,
    summary_valid: true,
    summary_issues: [],
  });
});

test('collapses line breaks and extra spaces', () => {
  const result = checkSummary({ summary: `  ${good.replace('. They', '.\n\nThey')}  ` }, message);
  assert.equal(result.summary, good);
  assert.equal(result.summary_valid, true);
});

test('typographic quotes and hyphens become plain ones', () => {
  const result = checkSummary({ summary: 'The issue is on ArcVault\u2019s side for a compliance\u2011heavy org. They ask for a fix.' }, message);
  assert.equal(result.summary, "The issue is on ArcVault's side for a compliance-heavy org. They ask for a fix.");
});

test('a calculated number that is not in the message is reported, and the summary is kept', () => {
  const summary = `${good} The overcharge is $260.`;
  const result = checkSummary({ summary }, message);
  assert.equal(result.summary, summary);
  assert.equal(result.summary_valid, false);
  assert.deepEqual(result.summary_issues, ['summary has numbers that are not in the message: 260']);
});

test('one sentence is too short and four are too long', () => {
  const one = checkSummary({ summary: 'Invoice #8821 looks wrong.' }, message);
  assert.match(one.summary_issues[0], /1 sentence\(s\), expected 2 to 3/);
  const four = checkSummary({ summary: 'One. Two! Three? Four.' }, message);
  assert.match(four.summary_issues[0], /4 sentence\(s\)/);
});

test('dots inside URLs and amounts do not count as sentence ends', () => {
  const login = 'I get a 403 error on arcvault.io/user/jsmith since version 2.1.';
  const summary = 'The user at arcvault.io/user/jsmith gets a 403 error. It started with version 2.1.';
  assert.equal(checkSummary({ summary }, login).summary_valid, true);
});

test('abbreviations do not end a sentence, and a last sentence without a period still counts', () => {
  const outage = 'Acme Inc. cannot open the dashboard.';
  assert.equal(checkSummary({ summary: 'Acme Inc. reports an outage, e.g. on the dashboard. They ask for a fix.' }, outage).summary_valid, true);
  assert.equal(checkSummary({ summary: 'Acme Inc. reports an outage' }, outage).summary_valid, false);
  assert.equal(checkSummary({ summary: 'They report an outage. They ask for a fix' }, outage).summary_valid, true);
});

test('numbers are compared as written, so an altered id is caught', () => {
  const cases = [
    ['Account 12345678901234567890 is locked.', 'Account 12345678901234567891 is locked. They ask for help.'],
    ['We run version 2.1 here.', 'They run version 2.10. They ask for help.'],
    ['Invoice 0088 is wrong.', 'Invoice 88 is wrong. They ask for help.'],
  ];
  for (const [text, summary] of cases) assert.equal(checkSummary({ summary }, text).summary_valid, false, summary);
});

test('a comma between two ids is not a thousands separator', () => {
  const result = checkSummary(
    { summary: 'Invoices 8821 and 8822 are wrong. They ask for help.' },
    'invoices 8821,8822 wrong',
  );
  assert.equal(result.summary_valid, true);
});

test('a missing or non-string summary is invalid', () => {
  for (const raw of [undefined, null, {}, { summary: '' }, { summary: 42 }, 'text']) {
    const result = checkSummary(raw, message);
    assert.equal(result.summary, '');
    assert.equal(result.summary_valid, false);
    assert.deepEqual(result.summary_issues, ['missing summary']);
  }
});

test('a failed LLM call is the first issue', () => {
  const result = checkSummary(undefined, message, { message: 'Rate limit reached' });
  assert.deepEqual(result.summary_issues, ['summary call failed: Rate limit reached', 'missing summary']);
});

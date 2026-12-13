# What the AI got wrong, and how it was fixed

A running log of mistakes made by the AI assistant (Claude Code) while building this,
and how each was caught.

## Step 2: Classification

- **Picked a retired model.** The first plan used Groq's `llama-3.3-70b-versatile`. Groq's
  deprecation page shows it was shut down for free-tier accounts in August 2026.
  Fixed by switching to the recommended replacement, `openai/gpt-oss-120b`.
  Caught by checking Groq's docs before building, not by a failed run.
- **Rounded confidence before the escalation threshold.** `checkClassification()` rounded
  confidence to 2 decimals, so `0.696` became `0.70` and would pass the `< 0.7` escalation
  rule: an uncertain request would skip human review. Caught by `/code-review`. Fixed by
  keeping the raw value (rounding down with `Math.floor` was rejected too: floating point
  turns `0.29` into `0.28`). A test now pins `0.696` staying below the threshold.
- **Customer text could escape its quote block in the prompt.** The message sat between
  `"""` marks without escaping, so a message containing `"""` could close the block and
  inject text the model reads as instructions. Caught by `/code-review`. Fixed by replacing
  `"""` inside the message with `"` before it reaches the model.

## Step 3: Enrichment

- **Import command only worked in PowerShell.** The documented
  `n8n import:workflow --input=/tmp/wf.json` failed in Git Bash with `ENOENT ... C:/Users/.../Temp/wf.json`:
  Git Bash rewrites arguments that look like Unix paths into Windows paths before Docker sees
  them. The publish step then silently re-published the old version. Caught by reading the
  command output on the first re-import. Fixed by writing the path as `//tmp/wf.json`, which
  both shells pass through unchanged.
- **Second LLM call pushed the test run over Groq's rate limit.** Adding enrichment doubled the
  tokens per request, and `send-samples.mjs` fired all five requests at once: about 11,500
  tokens against a free-tier limit of 8,000 per minute, so some calls failed with
  "Rate limit reached". Caught on the first run with enrichment. Fixed two ways: both LLM nodes
  now retry on failure (3 tries, 5 s apart), and the sample script waits 20 s between requests.
- **"Must appear in the message" check was a loose substring test.** The first
  `checkEnrichment()` accepted an amount if its digits appeared anywhere, so `40` (inside
  `$1,240`) or `8821` (the invoice number) passed as sums of money, and `88` passed as an
  identifier. Caught by `/code-review` before the first run. Fixed: amounts must equal a number
  written as money (`$1,240`, `980 USD`), and identifiers and quotes must match on word
  boundaries. Repeated values are now kept once.
- **The prompt-injection fix from step 2 was incomplete.** Replacing `"""` with `"` leaves a
  run of five quotes as `"""` again, so a message could still close its quote block. Caught by
  `/code-review`. Fixed in both LLM nodes by collapsing any run of three or more quotes.
- **A failed LLM call looked like bad model output.** With "continue on error", a rate-limited
  enrichment call produced `missing core_issue` and similar, hiding the real cause. Caught by
  `/code-review`. Fixed: the node passes the error on and the record's first issue is
  `enrichment call failed: <reason>`.
- **Evidence rule was stricter than the data.** I required a supporting quote for Medium
  urgency. On the invoice sample the model correctly returned Medium with no quote (the
  message is calm: "Can someone look into this?"), and the check marked a correct record
  invalid. Caught on the first real run. Fixed: only High urgency needs a quote, and the
  prompt now says to leave it empty rather than force one.

## Step 4: Routing

- **A failed classification call was hidden, and routing made it worse.** The gap knowingly left
  in step 3 (Check Classification ignored the LLM node's error) meant a rate-limited call showed
  up as `invalid category: undefined`, and the new Triage reason said only "Classification failed
  its check". Caught by `/code-review`. Fixed: the node passes the error on, the first issue is
  `classification call failed: <reason>`, and the routing reason quotes that first issue.
- **A comment described routing that no longer existed.** `checkClassification()` said invalid
  records reach the "low-confidence fallback". Routing checks `classification_valid` first and
  labels them `fallback:invalid_classification`, so anything filtering on
  `fallback:low_confidence` (such as step 6) would have missed them. Caught by `/code-review`.
  Fixed the comment.
- **Two different failures shared one rule label, and bad confidence values slipped through.**
  A non-numeric confidence was labelled `fallback:invalid_classification`, the same as a failed
  check, and a value like `95` (a percentage) or a category passed as a list still routed
  normally. None is reachable through Check Classification today. Caught by `/code-review`.
  Fixed: confidence must be a number from 0 to 1 or the record goes to Triage as
  `fallback:invalid_confidence`, and a category must be a string. Tests pin each label.

## Step 5: Structured Output

- **The summary copied the customer's sentence, first person included.** The first summary
  prompt said to give details "copied exactly as written in the message". The model copied a
  whole sentence: "Invoice #8821 shows a charge of $1,240 but our contract rate is $980/month",
  so a note for the Billing team said "our contract rate". Caught by reading the first real
  output file. Fixed: the prompt now says to keep each value exactly but write the sentence
  itself, in third person, never "we" or "our".
- **A sentence-by-sentence template made the summary repeat itself.** The prompt described
  "Sentence 1", "Sentence 2" and "Sentence 3". The model filled all three slots even when the
  first already held every detail, producing "The invoice number is #8821 and the amounts in
  question are $1,240 and $980/month" as filler. Adding a "state each fact once" rule on top
  did not help. Caught on the second and third test runs. Fixed by replacing the template with
  a list of what the sentences must cover between them, plus a ban on sentences that only
  restate identifiers or amounts.
- **A third LLM call would have broken the sample run again.** Same trap as step 3: three calls
  per request is about 3,500 tokens, and at one request every 20 s that exceeds Groq's 8,000
  tokens per minute. Caught before running, from the step 3 note. Fixed by raising the default
  gap in `send-samples.mjs` to 30 s.
- **The summary invented details that no check can catch.** On the first full run the billing
  summary added "The overcharge impacts the customer's current billing cycle", and after one
  fix it still wrote "on the latest billing cycle". Neither is in the message, and the record
  passed: `checkSummary()` only verifies sentence count and numbers. The model was padding to
  reach a second sentence. Caught by reading all five summaries against their messages. Fixed
  in the prompt: the customer's request gets its own final sentence, no sentence may be added
  to reach the length, no context (billing period, plan, deadline) unless the message names it,
  and claims are reported as claims ("they believe"). Known limit: invented wording without a
  number is still only caught by a human reading it, and two summaries end with an implied
  request ("They ask ArcVault to resolve the login issue") the customer did not write.
- **Typographic characters in the output.** Summaries came back with a non-breaking hyphen
  ("compliance‑heavy") and a curly apostrophe, which break plain-text search downstream.
  Caught in the same read-through. Fixed in `checkSummary()`, which now converts them to plain
  ones.
- **The summary number check compared values, not text.** `numbersIn()` ran every number through
  `Number()`, so an account id altered in its last digit (beyond 2^53), `2.10` for `2.1` and
  `88` for `0088` all passed as "in the message". It also read any comma between digits as a
  thousands separator, so `8821,8822` became one number and a correct summary was flagged.
  Caught by `/code-review`. Fixed: numbers are compared as written, and a comma only counts
  when exactly three digits follow it.
- **Sentences were counted by punctuation alone.** "Acme Inc. reports an outage" counted as two
  sentences and passed, while a summary whose last sentence had no period failed. Caught by
  `/code-review`. Fixed: common abbreviations are skipped and unterminated closing text counts.
- **An empty request id slipped past the fallback.** `body.id ?? REQ-<execution>` keeps an empty
  string, so two forms posting `id: ""` would both be written to `unknown.json`, the second
  replacing the first. Caught by `/code-review`. Fixed in Normalize Request: only a number or a
  non-empty string is accepted as the id.
- **Reviewed and left as is.** (1) A request that reuses an id overwrites that id's file: this
  is the intended behaviour (a re-sent request replaces its record), but it does mean the
  sender controls the key; a production version would key on a server-side id. (2) If the write
  fails, for example because `output/records/` was deleted, the webhook has already answered
  200 and the failure is only visible in n8n's Executions list; production would need an error
  workflow that alerts someone.

## Tooling: sync script, hook and /redeploy skill

Found by `/code-review` on the tooling commit (69d9810), before it was relied on.

- **The sync script could cut the glue out of a node.** It rebuilt each Code node from the
  `src/` file plus whatever followed the marker comment. A node with no marker, or nothing after
  it, came out as the `src/` copy alone: a function that is defined and never called, so the
  node returns nothing. Fixed: the script stops with an error when the marker or the glue is
  missing.
- **The sync test only checked `includes()`.** A node that held the `src/` copy anywhere, even
  after stale code, passed. Fixed: the node must start with the exact copy, then the marker,
  then non-empty glue.
- **`/redeploy` could pass on stale records.** It read `output/records.json` after sending the
  samples, but a failed run leaves the previous files in place, so old records looked like a
  success. Fixed: the skill notes the start time and only accepts records whose `received_at`
  is later.
- **The hook failed on every correct `src/` edit.** It ran the tests right after an edit, and
  the sync test fails until the copy in the workflow is refreshed. Fixed: the hook runs the
  sync script first, then the tests.

## Step 6: Escalation

- **"Billing error > $500" has two readings.** Not an AI mistake, but an assumption worth
  recording. Open since step 3: does sample 3 ($1,240 charged, $980 contract rate) cross the
  limit? Comparing the invoice total would escalate it; the error itself is $260.
  Decided before coding: the billing error is charged minus expected when the message gives
  both, otherwise the largest amount named. Sample 3 stays in Billing, and an extra sample
  with a $750 gap shows the rule firing.
- **Keywords alone miss the one real incident in the samples.** Sample 5 says "stopped
  loading" and "multiple users affected", never "outage" or "down for all users". A
  keyword-only rule, which is what the spec's examples suggest, would have left it
  unescalated. Caught while planning, by checking each rule against the five messages. Fixed
  with a rule on the classified category (Incident/Outage); the trade-off is that this rule
  depends on the LLM's category, not only on fixed words.
- **The summary prompt would have received a team it has no guidance for.** The summary step
  is told the receiving team and has a line for each of the five queues. Escalation overrides
  `queue`, so the prompt would have said "Receiving team: Escalation". Caught while wiring
  the node. Fixed: the prompt reads `standard_queue`, so the note is still written for the
  team that owns the subject.
- **The billing rule trusted whatever amounts the model returned.** If the enrichment model
  left an amount out, `enrichment_valid` stayed true (the check only dropped invented amounts),
  the escalation rule saw no gap, and a large billing error stayed in the Billing queue.
  Caught by `/code-review`. Fixed in `checkEnrichment()`: money written in the message that was
  not extracted is now an issue, which makes a Billing Issue escalate as
  `billing:amount_unverified`.
- **Several amounts were paired wrongly.** The first `billingError()` compared the highest
  charged amount with the lowest expected one, so "charged $100 instead of $900; last month
  $880" came out as a $20 gap. Caught by `/code-review`. Fixed: the widest gap over every
  charged and expected pair counts, which can over-escalate but never hides a large error.
- **Floating point could push a gap of exactly $500 over the limit.** `700.20 - 200.20` is
  `500.00000000000006`, so the record escalated with the reason "$500 is over $500". Caught by
  `/code-review`. Fixed by rounding the gap to cents before comparing.
- **The fallback reason called any large amount a "billing error".** With no charged and
  expected pair, the largest amount is used (agreed, and safe: a human looks), but the reason
  read "Billing error of $1,240". Caught by `/code-review`. Fixed: the reason now says "Largest
  amount in the message" and that there was no pair to compare.
- **Summaries change between runs, and one run repeated itself.** Running `/redeploy` twice on
  the same workflow gave the same category, priority, queue and escalation for all seven
  requests (one confidence moved from 0.96 to 0.95), but six of seven summaries were worded
  differently, although the model runs at temperature 0. In the second run the summary for
  sample 1 said "which started after the update last Tuesday. They attribute the issue to the
  update last Tuesday": the same fact twice, which the prompt forbids and `checkSummary()`
  cannot detect. Caught by comparing the run with the previous one, as the skill requires.
  Not fixed: the committed records are from the first run. This is the reason every decision
  field (queue, escalation) is computed in code and only the summary is free text.
- **Claude ran the deploy by hand instead of using the skill.** For the first two deploys of
  this step it followed the steps of `/redeploy` without invoking it, skipped the comparison
  with the previous run, and the skill did not send the extra samples. Caught when asked
  directly whether the skill had been used. Fixed: the skill now sends the extras, and it was
  run for real, which is how the entry above was found.

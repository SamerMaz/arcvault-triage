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

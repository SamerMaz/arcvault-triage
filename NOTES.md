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

# Architecture

## System design

One n8n workflow, started by a webhook. Each request runs through it once, top to bottom.

```
Inbound Request (webhook)
  -> Normalize Request        id, source, message, received_at
  -> Classify Request  (LLM)  -> Check Classification
  -> Enrich Request    (LLM)  -> Check Enrichment
  -> Route Request     (JS)
  -> Check Escalation  (JS)
  -> Summarize Request (LLM)  -> Check Summary
  -> Build Record -> Write Record   output/records/<id>.json
```

**What triggers what.** A `POST` to `/webhook/arcvault-intake` starts one execution. The
webhook answers at once and the rest runs in the background. Nodes run in sequence; there
are no branches. Escalation changes a field on the record, it does not fork the flow, so
every request produces a record of the same shape.

**The split between LLM and code.** The LLM does three language tasks: classify, extract,
summarize. Each call returns JSON against a schema, and a code node checks the result
before anything uses it:

- a category or priority outside the allowed list invalidates the classification and
  forces confidence to 0;
- an identifier, amount or urgency quote that is not literally in the message is dropped
  and reported;
- a summary must be 2-3 sentences and may only contain numbers found in the message.

Routing and escalation are plain JavaScript functions with unit tests. They are
deterministic, and each decision carries a rule label and a reason in the record, so a
person can see why a request went where it did. I did not use an AI Agent node: nothing
in this pipeline needs the model to choose its own next step, and an agent would make the
routing harder to test and explain.

**Where state is held.** Nothing is shared between requests. Within a run, the data
travels from node to node as one item. The durable output is one JSON file per request,
on a folder mounted from the host. n8n's own database (a Docker volume) holds the Groq
credential, encrypted, and the execution history, which is the audit trail for a failed
run. The workflow file in git is the source of truth; n8n runs an imported copy.

**Model.** `openai/gpt-oss-120b` on Groq, temperature 0. Groq's free tier is fast; its
limit is 8,000 tokens per minute, which is about two requests.

## Routing logic

| Category | Queue | Why |
|---|---|---|
| Bug Report | Engineering | a defect needs someone who can fix code |
| Incident/Outage | Engineering | same team, higher urgency; escalation handles the urgency |
| Feature Request | Product | a product decision, not a fix |
| Billing Issue | Billing | needs access to invoices and contracts |
| Technical Question | Support | answerable without a code change |

The map is one object in `src/route-request.js`. The fallback queue is **Triage**: a
request goes there when confidence is below 0.7, the classification failed its check, or
the category has no queue. Sending an uncertain request to a best-guess team is exactly
the "wrong queue" problem the scenario describes, so uncertainty gets its own queue.

## Escalation logic

A record is flagged and its queue becomes `Escalation` when any rule fires. All rules are
checked and every one that fires is listed. The routed queue is kept as `standard_queue`,
so the reviewer knows who to pass it to.

There are two kinds of rule:

- **The pipeline is unsure**: confidence below 0.7, or a classification that failed its
  check. A person decides what the request is.
- **The request is too serious for a normal queue**: the words "outage" or "down for all
  users", the category Incident/Outage, or a billing error over $500.

Three choices worth explaining:

- **Incidents escalate by category, not only by keyword.** Sample 5 says the dashboard
  "stopped loading" for "multiple users" and never uses the word "outage". Keywords alone
  would miss the one real incident in the samples. The cost is that this rule depends on
  the model's category.
- **"Billing error > $500" is read as the size of the error.** Sample 3 is charged $1,240
  against a contract rate of $980. The error is $260, so it stays in Billing. The code
  subtracts the amounts itself; the model only extracts them, labelled as charged or
  expected. If only one amount is given, that amount is compared with the limit.
- **Missing data escalates.** A billing issue whose amounts could not be verified is
  escalated, because the rule cannot be evaluated. When in doubt, a human looks.

## At production scale

**Reliability**
- Persist the request before answering the webhook, or put a queue in front, so a crash
  does not lose it. Today a failed run is only visible in n8n's Executions list.
- Add an error workflow that alerts someone, and send records that fail to a dead-letter
  store. LLM calls already retry three times.
- Generate the record id on the server. Today the sender's id is the file name, so a
  reused id overwrites a record.
- Write to a database, not files, and run n8n in queue mode with several workers.

**Cost**
- Merge classification and enrichment into one call if an evaluation shows no loss in
  quality; that removes a third of the tokens.
- Use a smaller model for classification and keep the larger one for summaries.

**Latency**
- A request takes three sequential LLM calls. Classification and enrichment do not depend
  on each other and could run in parallel.
- A paid tier removes the rate limit that forces 30 seconds between test requests.

**Quality**
- Build a labelled set of real requests and measure accuracy on every prompt change.
  Five samples show that it works, not how often it fails.
- Calibrate the 0.7 threshold against that set. The confidence is self-reported by the
  model and has not been measured.
- Redact personal data before it reaches a third-party model.

## Phase 2, with another week

1. **Real destinations**: post each record to the team's tool (a Slack channel, a ticket
   system) instead of a file, with the escalation queue as its own channel.
2. **A review loop**: let the reviewer correct the category on an escalated record, and
   store the corrections as evaluation data and few-shot examples.
3. **An evaluation harness**: a script that replays a labelled set through the prompts and
   reports accuracy, run before any prompt change is merged.
4. **Incident grouping**: when several requests about the same outage arrive within
   minutes, attach them to one incident instead of escalating each.
5. **A check on summary content**: a second pass that verifies each sentence is supported
   by the message. Today only numbers and length are checked, and wording varies between
   runs.

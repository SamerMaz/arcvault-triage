# ArcVault Intake & Triage

An n8n workflow that takes an unstructured customer request, classifies and enriches it
with an LLM, routes it to a queue, flags it for human review when needed, and writes one
structured JSON record per request.

Built as a take-home for an AI Engineer role. The scenario and the five sample requests
come from the assignment.

## Deliverables

| Deliverable | Where |
|---|---|
| Workflow (n8n export) | [`workflows/arcvault-triage.json`](workflows/arcvault-triage.json) |
| Output records | [`output/records.json`](output/records.json), one file per request in [`output/records/`](output/records/) |
| Prompt documentation | [`docs/prompts.md`](docs/prompts.md) |
| Architecture write-up | [`docs/architecture.md`](docs/architecture.md) |
| What the AI got wrong | [`NOTES.md`](NOTES.md) |

## How it works

![The workflow on the n8n canvas](docs/images/workflow.png)

```
Webhook -> Normalize -> Classify (LLM) -> Check -> Enrich (LLM) -> Check
        -> Route (JS) -> Escalate (JS) -> Summarize (LLM) -> Check -> Build Record -> Write file
```

| Step | What happens | Done by |
|---|---|---|
| 1. Ingestion | `POST /webhook/arcvault-intake` with `id`, `source`, `message` | n8n webhook |
| 2. Classification | category, priority, confidence, one-line reason | LLM, then a code check |
| 3. Enrichment | core issue, identifiers, amounts, urgency with a supporting quote | LLM, then a code check |
| 4. Routing | category to queue, with a Triage fallback | plain JavaScript |
| 6. Escalation | flags the record and moves it to the Escalation queue | plain JavaScript |
| 5. Structured output | 2-3 sentence summary, then the JSON record | LLM for the summary, code for the record |

Escalation is step 6 in the assignment. It runs before the summary so that the record is
built once, with its final queue.

The main design rule: **the LLM only does language work.** It classifies, extracts and
summarizes. Every decision a team acts on (which queue, whether a human must look) is
made by small JavaScript functions in [`src/`](src/) that are unit tested and always give
the same answer for the same input. Every LLM output passes a code check before it is
used; for example, an identifier or amount the model returns is dropped unless it
literally appears in the message.

The model is `openai/gpt-oss-120b` on Groq's free tier, at temperature 0.

## Routing and escalation

| Category | Queue |
|---|---|
| Bug Report, Incident/Outage | Engineering |
| Feature Request | Product |
| Billing Issue | Billing |
| Technical Question | Support |
| Low confidence or failed classification | Triage |

A record is escalated when any of these is true. Its queue becomes `Escalation`, and the
queue above is kept as `standard_queue`.

| Rule | Fires when |
|---|---|
| `confidence:low` | confidence is below 0.7 |
| `classification:untrusted` | the classification failed its check or has no mapped queue |
| `keyword:outage`, `keyword:down_for_all_users` | the message contains those words |
| `category:incident` | the category is Incident/Outage |
| `billing:amount_over_500` | a billing issue where charged minus expected is over $500 |
| `billing:amount_unverified` | a billing issue whose amounts could not be verified |

## Results

Five samples from the assignment, plus two extras that show the escalation rules the
samples do not trigger.

| Request | Category | Priority | Confidence | Queue | Escalation |
|---|---|---|---|---|---|
| ARC-001 login 403 | Bug Report | High | 0.95 | Engineering | no |
| ARC-002 bulk export | Feature Request | Low | 0.95 | Product | no |
| ARC-003 invoice $1,240 vs $980 | Billing Issue | Medium | 0.96 | Billing | no ($260 gap) |
| ARC-004 SSO with Okta | Technical Question | Low | 0.96 | Support | no |
| ARC-005 dashboard not loading | Incident/Outage | High | 0.96 | Escalation | `category:incident` |
| EXTRA-001 vague follow-up | Bug Report | Medium | 0.55 | Escalation | `confidence:low` |
| EXTRA-002 invoice $2,150 vs $1,400 | Billing Issue | Medium | 0.95 | Escalation | `billing:amount_over_500` |

## Run it

Needs Docker, Node 20 or later, and a free Groq API key.

```sh
cp .env.example .env          # then set N8N_ENCRYPTION_KEY as the file explains
docker compose up -d          # n8n at http://localhost:5678
```

1. Open http://localhost:5678 and create the owner account.
2. Add a credential of type **Groq** with your API key.
3. Import the workflow:

   ```sh
   docker cp workflows/arcvault-triage.json arcvault-n8n:/tmp/wf.json
   docker exec arcvault-n8n n8n import:workflow --input=//tmp/wf.json
   ```

4. Open the workflow, select your credential in the **Groq Chat Model** node, and publish it.
5. Send the requests and collect the records:

   ```sh
   node scripts/send-samples.mjs                              # the five samples, 30 s apart
   node scripts/send-samples.mjs samples/extra-requests.json  # the two extras
   node scripts/collect-output.mjs                            # writes output/records.json
   ```

Run the unit tests with `node --test`. They need no dependencies.

The 30-second gap keeps three LLM calls per request under Groq's free limit of 8,000
tokens per minute.

## How I used AI

I built this with Claude Code, and set it up so that its work could be checked rather
than trusted.

- **[`CLAUDE.md`](CLAUDE.md)** holds the design rules and commands, so every session
  starts from the same constraints (for example: routing is plain JavaScript, not an
  agent).
- **A hook** ([`.claude/hooks/`](.claude/hooks/run-tests-on-edit.mjs)) re-syncs the
  workflow and runs the unit tests after every edit to `src/` or `workflows/`. A failing
  test is handed straight back to the assistant.
- **A skill** ([`/redeploy`](.claude/skills/redeploy/SKILL.md)) imports the workflow into
  n8n, sends the samples, and compares the new records with the previous run. It rejects
  records left over from an earlier run.
- **A sync script and test** keep each n8n Code node an exact copy of its `src/` file, so
  the code that is unit tested is the code that runs.
- **A review before every commit.** Each step went through an AI code review, and the
  findings were fixed before pushing.

[`NOTES.md`](NOTES.md) lists every mistake the AI made and how it was caught: a retired
model, a rounding bug that let uncertain requests skip review, summaries that invented
details, and others. It also records the limits that were left in place.

## Known limits

- Summary wording changes between runs, even at temperature 0. The code check only
  verifies sentence count and that every number appears in the message.
- The model's confidence is self-reported. It separates clear requests from vague ones in
  these samples, but it has not been calibrated against labelled data.
- The webhook answers before processing finishes, so a failed run is only visible in
  n8n's Executions list.
- A request that reuses an id overwrites that id's record.

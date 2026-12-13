# ArcVault Intake & Triage

Take-home for an AI Engineer role: an n8n workflow that ingests unstructured customer
requests, classifies and enriches them with an LLM, routes them to a queue, flags
escalations, and writes structured JSON records.

The assignment spec is `docs/assignment.md` (local only, gitignored: not ours to publish).

## Pipeline

1. Ingestion: webhook `POST /webhook/arcvault-intake`
2. Classification (LLM): category, priority, confidence
3. Enrichment (LLM): one-sentence issue, identifiers, urgency signal
4. Routing: deterministic JS
5. Escalation: deterministic JS, right after routing (`src/escalate-request.js`): confidence
   < 0.7, untrusted classification, keywords, Incident/Outage, billing error > $500.
   Overrides `queue` with `Escalation` and keeps the routed one as `standard_queue`.
6. Structured output: LLM summary, then one JSON record per request in `output/records/`

The spec numbers escalation as step 6; it runs before the summary so the record is built once.

## Design rules

- The LLM (Groq, via an n8n credential) only does language work: classify, enrich, summarize.
- Routing and escalation are plain JavaScript in `src/`, unit tested with `node --test`,
  not an AI Agent node. They must be deterministic and explainable.
- `workflows/arcvault-triage.json` is the source of truth for the workflow. After
  editing in the n8n UI, export it back to this file.
- Secrets live only in `.env` (n8n encryption key) and n8n's credential store (Groq key).
  Never write a key into a file, commit or log.
- Keep it small: a clean, explained 4-6 step workflow beats an overbuilt one.

## Commands

```sh
docker compose up -d                       # start n8n at http://localhost:5678
docker compose logs -f n8n                 # follow n8n logs
node scripts/send-samples.mjs              # POST samples/requests.json to the published webhook
node scripts/send-samples.mjs --test       # same, to the editor's test webhook
node scripts/send-samples.mjs samples/extra-requests.json   # two extras that show escalation rules
node scripts/collect-output.mjs            # merge output/records/*.json into output/records.json
node scripts/sync-workflow.mjs             # copy src/ into the workflow's Code nodes
node --test                                # run unit tests in src/
```

Import or re-import the workflow from the file (the `//tmp` double slash stops Git Bash
from rewriting the container path into a Windows one):

```sh
docker cp workflows/arcvault-triage.json arcvault-n8n:/tmp/wf.json
docker exec arcvault-n8n n8n import:workflow --input=//tmp/wf.json
docker exec arcvault-n8n n8n publish:workflow --id=ArcVaultTriage01
```

## Claude Code setup

- Each Code node holds a copy of one `src/` file (the map is `workflows/code-nodes.json`),
  then a marker comment, then its n8n glue. Edit the `src/` file and run the sync script;
  never edit the copy. `src/workflow-sync.test.js` fails when they differ. A new Code node
  needs the marker line and its glue in the workflow file, and an entry in the map.
- `.claude/settings.json` runs the sync script and `node --test` after every edit to `src/`
  or `workflows/` (hook in `.claude/hooks/`), allows the routine commands above and denies
  reading `.env`.
- `/redeploy` (`.claude/skills/redeploy/`) syncs, tests, imports, publishes, sends the
  samples and reads the records back. Use it instead of running the import by hand.

## Conventions

- n8n is pinned to 3.5.6; files use LF line endings (`.gitattributes`).
- One commit per build step, pushed to `main`, conventional commit messages.
- Log anything the AI got wrong, and how it was fixed, in `NOTES.md` (asked about in the interview).

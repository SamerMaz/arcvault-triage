---
name: redeploy
description: Push the workflow file into the running n8n container and prove it works. Use after any change to src/ or workflows/arcvault-triage.json, or when asked to redeploy, re-import or re-run the samples.
---

# Redeploy the ArcVault workflow

`workflows/arcvault-triage.json` is the source of truth. n8n only runs what was last
imported, so a change in the repo does nothing until these steps are done. Stop at the
first step that fails and report its output.

1. **Sync and test.** Run `node scripts/sync-workflow.mjs`, then `node --test`. The sync
   copies `src/` into the Code nodes; the tests include a check that the copies match.
2. **Check n8n is up.** `docker compose ps` must show `arcvault-n8n` running. If not,
   `docker compose up -d` and wait for http://localhost:5678 to answer.
3. **Import and publish.** The `//tmp` double slash stops Git Bash from rewriting the
   container path into a Windows one.

   ```sh
   docker cp workflows/arcvault-triage.json arcvault-n8n:/tmp/wf.json
   docker exec arcvault-n8n n8n import:workflow --input=//tmp/wf.json
   docker exec arcvault-n8n n8n publish:workflow --id=ArcVaultTriage01
   ```

4. **Take a baseline.** Read `output/records.json` if it exists: it is the previous run,
   and the next steps overwrite it. Note the current UTC time as the start of this run.
5. **Send the samples.** `node scripts/send-samples.mjs` posts the five samples, 30 seconds apart
   (Groq's free tier allows 8,000 tokens a minute, and a request costs three LLM calls).
   Run it in the background. It retries the 404 that the webhook gives for about 10
   seconds after a publish, and exits non-zero unless every request got a 2xx: check for
   five 200s. To try one request, pass a file holding a one-item array.
   Wait 30 seconds, then send the two extras the same way:
   `node scripts/send-samples.mjs samples/extra-requests.json`. They show the
   low-confidence and billing escalation rules, which none of the five samples trigger.
6. **Collect and read the results.** The webhook answers "Workflow was started" at once,
   so a 200 does not prove the run worked. Give the last request about 20 seconds, run
   `node scripts/collect-output.mjs`, then read `output/records.json`. A record belongs
   to this run only if its `received_at` is later than the start time from step 4. An
   older one is left over from a previous run: report that request as failed.

## What to report

One row per request: id, category, priority, confidence, queue, standard queue, the
escalation rules that fired, and whether every `*_valid` flag is true. Call out any record that is missing or stale, any flag that is
false, and any value that changed from the baseline (or say there was no baseline). Say
so plainly if a step was skipped.

## Rules

- Never print, read or write the Groq key or `.env`. The key lives in n8n's credential store.
- Do not edit the workflow inside the container. Edit the file, then redeploy.
- If the user changed the workflow in the n8n UI, ask them to export it to
  `workflows/arcvault-triage.json` first, or the import will overwrite their change.

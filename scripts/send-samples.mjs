// Usage: node scripts/send-samples.mjs [--test] [--gap=seconds] [file]
// --test targets the editor's "Listen for test event" URL instead of the published one.
import { readFile } from 'node:fs/promises';

const args = process.argv.slice(2);
const test = args.includes('--test');
const file = args.find((a) => !a.startsWith('--')) ?? new URL('../samples/requests.json', import.meta.url);
const base = process.env.N8N_URL ?? 'http://localhost:5678';
const url = `${base}/${test ? 'webhook-test' : 'webhook'}/arcvault-intake`;

// Each request costs three LLM calls (~3,500 tokens) against Groq's free 8,000 tokens/minute,
// so requests are spaced out. Override with --gap=<seconds>.
const gapArg = args.find((a) => a.startsWith('--gap='));
const gapMs = (gapArg ? Number(gapArg.slice(6)) : 30) * 1000;

const requests = JSON.parse(await readFile(file, 'utf8'));
for (const [i, req] of requests.entries()) {
  if (i > 0 && gapMs > 0) await new Promise((resolve) => setTimeout(resolve, gapMs));
  let res;
  // Right after a publish the webhook answers 404 for about 10 seconds.
  for (let attempt = 0; attempt < 6; attempt += 1) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 5000));
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req),
    });
    if (res.status !== 404 || i > 0) break;
  }
  console.log(`${req.id} -> ${res.status} ${await res.text()}`);
  if (!res.ok) process.exitCode = 1;
}

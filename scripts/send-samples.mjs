// Usage: node scripts/send-samples.mjs [--test] [file]
// --test targets the editor's "Listen for test event" URL instead of the published one.
import { readFile } from 'node:fs/promises';

const args = process.argv.slice(2);
const test = args.includes('--test');
const file = args.find((a) => !a.startsWith('--')) ?? new URL('../samples/requests.json', import.meta.url);
const base = process.env.N8N_URL ?? 'http://localhost:5678';
const url = `${base}/${test ? 'webhook-test' : 'webhook'}/arcvault-intake`;

const requests = JSON.parse(await readFile(file, 'utf8'));
for (const req of requests) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
  });
  console.log(`${req.id} -> ${res.status} ${await res.text()}`);
}

// Usage: node scripts/collect-output.mjs
// Merges the per-request files in output/records/ into output/records.json, sorted by id.
import { readdir, readFile, writeFile } from 'node:fs/promises';

const dir = new URL('../output/records/', import.meta.url);
const target = new URL('../output/records.json', import.meta.url);

const files = (await readdir(dir)).filter((name) => name.endsWith('.json')).sort();
const records = [];
for (const name of files) records.push(JSON.parse(await readFile(new URL(name, dir), 'utf8')));
records.sort((a, b) => String(a.id).localeCompare(String(b.id), 'en', { numeric: true }));

await writeFile(target, JSON.stringify(records, null, 2) + '\n');
console.log(`${records.length} record(s) -> output/records.json`);

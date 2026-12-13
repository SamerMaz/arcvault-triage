// Usage: node scripts/sync-workflow.mjs
// Copies each src/ file listed in workflows/code-nodes.json into its n8n Code node.
// A synced node is: the src/ copy, a blank line, the marker line, then the n8n glue.
import { readFile, writeFile } from 'node:fs/promises';

const workflowUrl = new URL('../workflows/arcvault-triage.json', import.meta.url);
const workflow = JSON.parse(await readFile(workflowUrl, 'utf8'));
const { marker, nodes } = JSON.parse(await readFile(new URL('../workflows/code-nodes.json', import.meta.url), 'utf8'));

let changed = 0;
for (const [nodeName, file] of Object.entries(nodes)) {
  const node = workflow.nodes.find((n) => n.name === nodeName);
  if (!node) throw new Error(`node "${nodeName}" is missing from the workflow: add it before syncing`);

  const old = node.parameters?.jsCode;
  const at = typeof old === 'string' ? old.indexOf(marker) : -1;
  const glue = at === -1 ? '' : old.slice(at + marker.length).trim();
  if (glue === '') {
    throw new Error(`node "${nodeName}" needs the marker line followed by its glue code:\n${marker}`);
  }

  const src = (await readFile(new URL(`../src/${file}`, import.meta.url), 'utf8'))
    .replace(/\nmodule\.exports[^\n]*\n?$/, '')
    .trimEnd();
  const next = `${src}\n\n${marker}\n${glue}`;

  if (next !== old) {
    node.parameters.jsCode = next;
    changed += 1;
    console.log(`synced ${nodeName} <- src/${file}`);
  }
}

if (changed > 0) await writeFile(workflowUrl, JSON.stringify(workflow, null, 2) + '\n');
console.log(changed > 0 ? `${changed} node(s) updated` : 'workflow already in sync');

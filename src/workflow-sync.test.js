const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const workflowDir = path.join(__dirname, '..', 'workflows');
const workflow = JSON.parse(fs.readFileSync(path.join(workflowDir, 'arcvault-triage.json'), 'utf8'));
const { marker, nodes } = JSON.parse(fs.readFileSync(path.join(workflowDir, 'code-nodes.json'), 'utf8'));

function srcWithoutExports(file) {
  const src = fs.readFileSync(path.join(__dirname, file), 'utf8');
  return src.replace(/\nmodule\.exports[^\n]*\n?$/, '').trimEnd();
}

test('every Code node that holds a src/ copy is listed in code-nodes.json', () => {
  assert.ok(Object.keys(nodes).length > 0, 'code-nodes.json lists no nodes');
  const marked = workflow.nodes.filter((n) => n.parameters?.jsCode?.includes(marker)).map((n) => n.name);
  assert.deepEqual(marked.sort(), Object.keys(nodes).sort());
});

for (const [nodeName, file] of Object.entries(nodes)) {
  test(`${nodeName} node holds an exact copy of src/${file}, then its glue`, () => {
    const node = workflow.nodes.find((n) => n.name === nodeName);
    assert.ok(node, `node "${nodeName}" missing from workflow`);
    const head = `${srcWithoutExports(file)}\n\n${marker}\n`;
    const code = node.parameters.jsCode;
    assert.ok(code.startsWith(head), `workflow copy differs from src/${file}: run node scripts/sync-workflow.mjs`);
    assert.notEqual(code.slice(head.length).trim(), '', `node "${nodeName}" has no glue after the marker`);
  });
}

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const workflow = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'workflows', 'arcvault-triage.json'), 'utf8'));

function srcWithoutExports(file) {
  const src = fs.readFileSync(path.join(__dirname, file), 'utf8');
  return src.replace(/\nmodule\.exports[^\n]*\n?$/, '').trimEnd();
}

const copies = {
  'Check Classification': 'check-classification.js',
  'Check Enrichment': 'check-enrichment.js',
  'Route Request': 'route-request.js',
  'Check Summary': 'check-summary.js',
  'Build Record': 'build-record.js',
};

for (const [nodeName, file] of Object.entries(copies)) {
  test(`${nodeName} node holds an exact copy of src/${file}`, () => {
    const node = workflow.nodes.find((n) => n.name === nodeName);
    assert.ok(node, `node "${nodeName}" missing from workflow`);
    assert.ok(
      node.parameters.jsCode.includes(srcWithoutExports(file)),
      `workflow copy differs from src/${file}: re-sync it`,
    );
  });
}

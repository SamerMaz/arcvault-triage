const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const workflow = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'workflows', 'arcvault-triage.json'), 'utf8'));

function srcWithoutExports(file) {
  const src = fs.readFileSync(path.join(__dirname, file), 'utf8');
  return src.replace(/\nmodule\.exports[^\n]*\n?$/, '').trimEnd();
}

test('Check Classification node holds an exact copy of src/check-classification.js', () => {
  const node = workflow.nodes.find((n) => n.name === 'Check Classification');
  assert.ok(node, 'node "Check Classification" missing from workflow');
  assert.ok(
    node.parameters.jsCode.includes(srcWithoutExports('check-classification.js')),
    'workflow copy differs from src/check-classification.js: re-sync it',
  );
});

// PostToolUse hook: after Claude edits src/ or workflows/, re-sync the Code nodes and run
// the unit tests. A failure exits 2, which hands the output back to Claude to fix.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../..', import.meta.url));

let input = '';
for await (const chunk of process.stdin) input += chunk;

let file = '';
try {
  file = JSON.parse(input).tool_input?.file_path ?? '';
} catch {
  process.exit(0);
}

const relative = path.relative(root, path.resolve(root, file)).replaceAll('\\', '/');
if (!/^(src|workflows)\//.test(relative)) process.exit(0);

for (const args of [['scripts/sync-workflow.mjs'], ['--test']]) {
  const run = spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8' });
  if (run.status !== 0) {
    console.error(`node ${args.join(' ')} failed after editing ${relative}:\n${run.stdout}${run.stderr}`);
    process.exit(2);
  }
}

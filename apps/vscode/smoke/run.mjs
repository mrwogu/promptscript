// Starts a real VS Code with the bundled extension. CI only: it opens a window.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runTests } from '@vscode/test-electron';

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const workspace = mkdtempSync(join(tmpdir(), 'prs-smoke-'));
writeFileSync(
  join(workspace, 'project.prs'),
  '@meta{id:"a" syntax:"1.4.0"}\n@identty { a: "b" }\n'
);

try {
  await runTests({
    version: process.env['VSCODE_VERSION'] || 'stable',
    extensionDevelopmentPath: app,
    extensionTestsPath: join(app, 'smoke/suite.cjs'),
    // A fresh profile each run, the suite changes a setting
    launchArgs: [workspace, '--disable-extensions', `--user-data-dir=${join(workspace, '.user')}`],
  });
} finally {
  rmSync(workspace, { recursive: true, force: true });
}

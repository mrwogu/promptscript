// Installs the packed VSIX into a real VS Code and runs the suite. CI only: it opens a window.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  downloadAndUnzipVSCode,
  resolveCliArgsFromVSCodeExecutablePath,
  runTests,
} from '@vscode/test-electron';

const DOWNLOAD_RETRIES = 2;

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const vsix = readdirSync(app).find((file) => file.endsWith('.vsix'));
if (!vsix) throw new Error(`No .vsix in ${app}, run "pnpm nx package vscode" first`);

async function download(version) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await downloadAndUnzipVSCode(version);
    } catch (error) {
      if (attempt === DOWNLOAD_RETRIES) throw error;
      console.warn(`Download of VS Code failed, trying again: ${error}`);
    }
  }
}

const root = mkdtempSync(join(tmpdir(), 'prs-smoke-'));
const workspace = join(root, 'workspace');
// VS Code wants an extension under development, this one does nothing
const harness = join(root, 'harness');
const profile = [
  `--extensions-dir=${join(root, 'extensions')}`,
  `--user-data-dir=${join(root, 'user')}`,
];
mkdirSync(workspace);
mkdirSync(harness);
writeFileSync(
  join(workspace, 'project.prs'),
  '@meta{id:"a" syntax:"1.4.0"}\n@identty { a: "b" }\n'
);
writeFileSync(join(workspace, 'base.prs'), '@identity {\n}\n');
writeFileSync(join(workspace, 'imports.prs'), '@use ./base\n@use ../outside\n');
writeFileSync(join(root, 'outside.prs'), '@identity {\n}\n');
writeFileSync(
  join(harness, 'package.json'),
  JSON.stringify({ name: 'harness', version: '0.0.0', publisher: 'ps', engines: { vscode: '*' } })
);

try {
  const vscodeExecutablePath = await download(process.env['VSCODE_VERSION'] || 'stable');
  const [cli, ...args] = resolveCliArgsFromVSCodeExecutablePath(vscodeExecutablePath, {
    reuseMachineInstall: true,
  });
  const install = spawnSync(cli, [...args, ...profile, '--install-extension', join(app, vsix)], {
    stdio: 'inherit',
  });
  if (install.status !== 0) throw new Error(`Could not install ${vsix}`);
  await runTests({
    vscodeExecutablePath,
    extensionDevelopmentPath: harness,
    extensionTestsPath: join(app, 'smoke/suite.cjs'),
    launchArgs: [workspace, ...profile],
  });
} finally {
  rmSync(root, { recursive: true, force: true });
}

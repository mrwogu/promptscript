/** The entries of build profiles, and the vendor directory, after `prs lock` and `prs update`. */
import { readFile, rm, writeFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compileCommand } from '../compile.js';
import { updateCommand } from '../update.js';
import { vendorSyncCommand } from '../vendor.js';
import {
  clearOutput,
  createRepository,
  enterProject,
  leaveProject,
  listen,
  lock,
  printed,
  publishNamed,
  readLockfile,
  redirectToHost,
  succeeds,
} from './lock-test-project.js';

// The cache of a git registry gets its folder when the module loads, so HOME is set before
const home = await vi.hoisted(async () => {
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const folder = mkdtempSync(join(tmpdir(), 'prs-lock-home-'));
  process.env['HOME'] = folder;
  return folder;
});

const BASE = 'https://git.example.com/org/';
const STALE = 'The vendor directory does not match the lockfile';

let served: string;
let server: Server;
let project: string;

const publishTo = (name: string, files: Record<string, string>): Promise<void> =>
  publishNamed(served, name, files);

const prs = (name: string, body = ''): string =>
  `@meta { id: "${name}" syntax: "1.0.0" }\n${body}\n@standards { ${name}: ["rule ${name}"] }\n`;

const writeBuilds = (...names: string[]): Promise<void> =>
  writeFile(
    'promptscript.yaml',
    [
      'id: t',
      "syntax: '1.0.0'",
      'includePromptScriptSkill: false',
      'builds:',
      ...names.flatMap((name) => [
        `  ${name}:`,
        `    entry: .promptscript/${name}.prs`,
        `    output: out/${name}`,
        '    targets:',
        '      - claude',
      ]),
      '',
    ].join('\n')
  );

const writeBuild = (name: string, repository: string): Promise<void> =>
  writeFile(
    `.promptscript/${name}.prs`,
    prs(name, repository ? `@use github.com/org/${repository}/m` : '')
  );

async function compileAll(): Promise<void> {
  await succeeds(() => compileCommand({ allBuilds: true, force: true }));
}

const built = (name: string): Promise<string> => readFile(`out/${name}/CLAUDE.md`, 'utf-8');

const pinned = async (): Promise<Record<string, string>> =>
  Object.fromEntries(
    Object.entries((await readLockfile()).dependencies).map(([url, { commit }]) => [url, commit])
  );

const emptyCache = async (): Promise<void> => {
  for (const root of ['home', home]) {
    await rm(join(root, '.promptscript'), { recursive: true, force: true });
  }
};

async function update(packageName?: string): Promise<string> {
  clearOutput();
  await updateCommand(packageName, {});
  expect(process.exitCode).toBeUndefined();
  return printed();
}

describe('prs lock and the entries of build profiles', () => {
  beforeEach(async () => {
    served = await createRepository('prs-builds-');
    const listening = await listen(served);
    server = listening.server;
    project = await enterProject('prs-builds-project-');
    await redirectToHost(listening.host, ['https://github.com/', BASE]);
    await publishTo('x', { 'm.prs': prs('x1') });
    await publishTo('y', { 'm.prs': prs('y1') });
    await writeBuilds('one', 'two');
    await writeBuild('one', 'x');
    await writeBuild('two', 'y');
  });

  afterEach(async () => {
    server.close();
    await leaveProject(project);
    await rm(served, { recursive: true, force: true });
    await rm(join(home, '.promptscript'), { recursive: true, force: true });
  });

  it.each([undefined, 'org/y'])('updates the pins of build entries, asked for %s', async (name) => {
    await lock();
    const before = await pinned();
    await publishTo('y', { 'm.prs': prs('y2') });

    await update(name);
    await emptyCache();
    await compileAll();

    expect((await pinned())['https://github.com/org/y']).not.toBe(
      before['https://github.com/org/y']
    );
    expect(await built('two')).toContain('rule y2');
  });

  it('drops the pin of an import which left a build entry', async () => {
    await lock();
    await writeBuild('two', '');

    await lock();

    expect(Object.keys(await pinned())).toEqual(['https://github.com/org/x']);
    await compileAll();
  });

  it('vendors what every build entry imports', async () => {
    await lock();

    await succeeds(() => vendorSyncCommand({}));
    await emptyCache();
    server.close();
    await compileAll();

    expect(await built('one')).toContain('rule x1');
    expect(await built('two')).toContain('rule y1');
  });

  it('says that the vendor directory does not match until the next sync', async () => {
    await lock();
    await succeeds(() => vendorSyncCommand({}));
    expect(await update()).not.toContain(STALE);
    await publishTo('y', { 'm.prs': prs('y2') });

    const output = await update();

    expect(output).toContain(`${STALE} for https://github.com/org/y.`);
    expect(output).toContain('prs vendor sync');
    expect(await lock()).toContain('prs vendor sync');
    await succeeds(() => vendorSyncCommand({}));
    expect(await lock()).not.toContain(STALE);
    await compileAll();
    expect(await built('two')).toContain('rule y2');
  });

  it('names a new import which is not vendored yet', async () => {
    await writeBuild('two', '');
    await lock();
    await succeeds(() => vendorSyncCommand({}));
    await writeBuild('two', 'y');

    const output = await lock();

    expect(output).toContain(`${STALE} for https://github.com/org/y.`);
  });

  it('says nothing about a vendor directory which is not there', async () => {
    await lock();
    await publishTo('y', { 'm.prs': prs('y2') });

    expect(await update()).not.toContain(STALE);
  });
});

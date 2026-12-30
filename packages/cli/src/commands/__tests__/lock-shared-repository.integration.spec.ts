import { execFileSync } from 'node:child_process';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { type Server } from 'node:http';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { LockfileDependency } from '@promptscript/core';
import { stringify as stringifyYaml } from 'yaml';
import { compileCommand } from '../compile.js';
import { lockCommand } from '../lock.js';
import { skillsAddCommand, skillsUpdateCommand } from '../skills.js';
import { validateCommand } from '../validate.js';
import { vendorSyncCommand } from '../vendor.js';
import {
  createRepository,
  publish,
  listen,
  enterProject,
  leaveProject,
  redirectToHost,
  configure,
  writeEntry,
  printed,
  clearOutput,
  succeeds,
  lock,
  compile,
  readLockfile,
} from './lock-test-project.js';

const REPO = 'https://git.test/org/repo';
const SKILL = 'git.test/org/repo/sk/demo/SKILL.md';
const withAccount = (account: string): string => `https://bot:${account}@git.test/org/repo`;

describe.skipIf(process.platform === 'win32')('one repository used in several ways', () => {
  let served: string;
  let server: Server;
  let project: string;
  let first: string;

  const sharedPin = async (): Promise<LockfileDependency> =>
    (await readLockfile()).dependencies[REPO]!;

  beforeEach(async () => {
    served = await createRepository('prs-shared-served-');
    first = await publish(
      served,
      {
        'co/base.prs': '@meta { id: "base" syntax: "1.0.0" }\n@standards { a: ["one"] }\n',
        'sk/demo/SKILL.md': '---\nname: demo\ndescription: d\n---\nBody\n',
        'skills/a.prs':
          '@meta { id: "a" syntax: "1.0.0" }\n' +
          '@skills { a: { description: "d" content: "c" references: ["references/r.md"] } }\n',
        'skills/references/r.md': 'one\n',
      },
      '1.0.0'
    );
    const listening = await listen(served);
    server = listening.server;
    project = await enterProject('prs-shared-project-');
    await redirectToHost(listening.host, [
      'https://git.test/',
      'https://bot:PW1@git.test/',
      'https://bot:PW2@git.test/',
    ]);
  });

  afterEach(async () => {
    await leaveProject(project);
    server.close();
    await rm(served, { recursive: true, force: true });
  });

  it('keeps the version of a registry import when a skill is added and updated', async () => {
    await configure(`  '@x': '${withAccount('PW1')}'`);
    await writeEntry('@inherit @x/co/base@1.0.0');
    await publish(served, { 'later.txt': 'later\n' });
    await lock();

    await succeeds(() => skillsAddCommand(SKILL, {}));
    expect(await sharedPin()).toMatchObject({ version: '1.0.0', commit: first });
    await succeeds(() => skillsUpdateCommand(undefined, {}));

    expect(await sharedPin()).toMatchObject({ version: '1.0.0', commit: first });
    expect(Object.keys((await readLockfile()).dependencies)).toHaveLength(2);
    expect((await readLockfile()).dependencies).toHaveProperty([SKILL]);
    await compile();
  });

  it('repairs a lockfile with two pins of one repository with prs skills update', async () => {
    await configure(`  '@x': '${withAccount('PW1')}'`);
    await writeEntry('@inherit @x/co/base@1.0.0');
    const latest = await publish(served, { 'later.txt': 'later\n' });
    await lock();
    await succeeds(() => skillsAddCommand(SKILL, {}));
    // What an earlier version wrote: the import under its URL with the
    // password, and the skills of the same repository at the latest commit
    const old = await readLockfile();
    const pinned = old.dependencies[REPO]!;
    const moved = { version: 'latest', commit: latest };
    old.dependencies = {
      [withAccount('PW1')]: {
        version: '1.0.0',
        commit: first,
        integrity: pinned.integrity,
      },
      [REPO]: { ...pinned, ...moved },
      [SKILL]: { ...old.dependencies[SKILL]!, ...moved },
    };
    await writeFile('promptscript.lock', stringifyYaml(old));
    clearOutput();
    await compileCommand({ force: true });
    expect(process.exitCode).toBe(1);

    expect(await succeeds(() => skillsUpdateCommand(undefined, {}))).toContain('two entries');

    expect(await sharedPin()).toMatchObject({ version: '1.0.0', commit: first });
    expect(await readFile('promptscript.lock', 'utf-8')).not.toContain('PW1');
    await compile();
  });

  it('checks references in the cache folder that is at the locked commit', async () => {
    const aliases = [`  '@x': '${withAccount('PW1')}'`, `  '@y': '${withAccount('PW2')}'`];
    await configure(...aliases);
    await writeEntry('@use @x/skills/a');
    await lock();
    await compile();
    await publish(served, { 'skills/references/r.md': 'two\n' });
    await writeEntry('@use @y/skills/a');

    await lock(true);

    await compile();
  });

  it('does not accept a reference from a folder because its hash matches', async () => {
    const aliases = [`  '@x': '${withAccount('PW1')}'`, `  '@y': '${withAccount('PW2')}'`];
    await configure(...aliases);
    await writeEntry('@use @x/skills/a');
    await lock();
    await compile();
    const stale = (await readLockfile()).references!;
    await publish(served, { 'skills/references/r.md': 'two\n' });
    await writeEntry('@use @y/skills/a');
    await lock(true);
    await compile();
    const updated = await readLockfile();
    updated.references = stale;
    await writeFile('promptscript.lock', stringifyYaml(updated));
    clearOutput();

    await compileCommand({ force: true });

    expect(process.exitCode, printed()).toBe(1);
    expect(printed()).toContain('hash mismatch');
  });

  it('pins the import of a registry file from another repository', async () => {
    const commit = await publish(served, {
      'co/uses.prs':
        '@meta { id: "uses" syntax: "1.0.0" }\n@use git.test/org/other/co/extra\n@use @core/base\n',
      '@core/base.prs': '@meta { id: "base" syntax: "1.0.0" }\n@standards { c: ["three"] }\n',
      'co/extra.prs': '@meta { id: "extra" syntax: "1.0.0" }\n@standards { b: ["two"] }\n',
    });
    execFileSync('git', ['clone', '--quiet', '--bare', 'repo.git', 'other.git'], {
      cwd: join(served, 'org'),
    });
    await configure(`  '@x': '${withAccount('PW1')}'`, `  '@other': 'https://git.test/org/other'`);
    await writeEntry('@use @x/co/uses');

    await lock();

    expect(await sharedPin()).toMatchObject({ commit });
    expect((await readLockfile()).dependencies['https://git.test/org/other']).toMatchObject({
      commit,
    });
    await compile();
    await succeeds(() => validateCommand({}));
    await succeeds(() => vendorSyncCommand({}));
    await compile();
  });

  it('locks and compiles an inline import from a repository', async () => {
    await publish(served, {
      'co/phase.prs':
        '@meta { id: "phase" syntax: "1.0.0" }\n@skills { phase: { description: "p" content: "PHASE" } }\n',
    });
    await configure(`  '@x': '${withAccount('PW1')}'`);
    await writeEntry('@skills { s: { description: "d" content: "MAIN" }\n@use @x/co/phase }');

    await lock();

    await compile();
    await succeeds(() => validateCommand({}));
  });

  it('does not print a query token in a Git error', async () => {
    await configure(`  '@x': 'https://localhost:1/org/repo.git?access_token=tok3nvalue'`);
    await writeEntry('@inherit @x/co/base@^1.0.0');
    process.exitCode = undefined;

    await lockCommand({});

    expect(process.exitCode).toBe(1);
    expect(printed()).toContain('unable to access');
    expect(printed()).not.toContain('tok3nvalue');
  });
});

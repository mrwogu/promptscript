/** Every lockfile which `prs lock` writes must work with `prs compile`. */
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { compileCommand } from '../compile.js';
import { lockCommand } from '../lock.js';
import { validateCommand } from '../validate.js';
import { vendorSyncCommand } from '../vendor.js';
import {
  clearOutput,
  compile,
  createRepository,
  enterProject,
  gitIn,
  leaveProject,
  listen,
  lock,
  printed,
  readLockfile,
  redirectToHost,
  succeeds,
  writeConfig,
  writeEntry,
} from './lock-test-project.js';

const BASE = 'https://git.example.com/org/';

let served: string;
let server: Server;
let project: string;

/** Commit the files and push them to `org/<name>.git`. */
async function publishTo(name: string, files: Record<string, string>, tag?: string): Promise<void> {
  const work = join(served, name);
  const bare = join(served, `org/${name}.git`);
  try {
    gitIn(served)('init', '--quiet', '--initial-branch=main', name);
    gitIn(served)('init', '--quiet', '--bare', '--initial-branch=main', `org/${name}.git`);
  } catch {
    // The repository is there already
  }
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(work, path, '..'), { recursive: true });
    await writeFile(join(work, path), content);
  }
  gitIn(work)('add', '.');
  gitIn(work)('commit', '--quiet', '-m', 'c');
  if (tag) gitIn(work)('tag', tag);
  gitIn(work)('push', '--quiet', '--tags', bare, 'main');
}

const prs = (name: string, body = ''): string =>
  `@meta { id: "${name}" syntax: "1.0.0" }\n${body}\n@standards { ${name}: ["rule ${name}"] }\n`;

const ALIASES = ['registries:', `  '@x': ${BASE}x`, `  '@y': ${BASE}y`];

const lockfileText = async (): Promise<string> =>
  (await readFile('promptscript.lock', 'utf-8')).replace(/lockedAt: .*/g, '');

const compiled = (): Promise<string> => readFile('CLAUDE.md', 'utf-8');

/** Lock, compile with an empty cache, validate, and lock again without a change. */
async function lockThenCompile(): Promise<void> {
  await lock();
  const first = await lockfileText();
  await rm('home/.promptscript', { recursive: true, force: true });
  await compile();
  await succeeds(() => validateCommand({ strict: true }));
  await lock();
  expect(await lockfileText()).toBe(first);
}

async function failingLock(): Promise<string> {
  clearOutput();
  await lockCommand({});
  expect(process.exitCode).toBe(1);
  return printed();
}

describe('prs lock then prs compile', () => {
  beforeEach(async () => {
    served = await createRepository('prs-lock-compile-');
    const listening = await listen(served);
    server = listening.server;
    project = await enterProject('prs-lock-compile-project-');
    await redirectToHost(listening.host, ['https://git.example.com/', 'https://github.com/']);
    await writeConfig(...ALIASES);
  });

  afterEach(async () => {
    server.close();
    await leaveProject(project);
    await rm(served, { recursive: true, force: true });
  });

  it('reads every import again when a registry file holds the repository back', async () => {
    const skill = '@skills { s: { description: "d" content: "c" references: ["./refs/r.md"] } }';
    await publishTo(
      'y',
      { 'b.prs': prs('b', skill), 'refs/r.md': 'old\n', 'c.prs': prs('c') },
      'v1.0.0'
    );
    await publishTo('y', { 'refs/r.md': 'new\n' }, 'v2.0.0');
    await publishTo('x', { 'a.prs': prs('a', '@use @y/c@v1.0.0') });
    await writeEntry('@use @y/b\n@use @x/a');

    await lockThenCompile();

    expect((await readLockfile()).dependencies[`${BASE}y`]?.version).toBe('v1.0.0');
    expect(Object.keys((await readLockfile()).references ?? {})).toEqual([
      `${BASE}y\0refs/r.md\0v1.0.0`,
    ]);
  });

  it('writes nothing when a path is not in the version a registry file asks for', async () => {
    await publishTo('y', { 'c.prs': prs('c') }, 'v1.0.0');
    await publishTo('y', { 'n.prs': prs('n') });
    await publishTo('x', { 'a.prs': prs('a', '@use @y/c@v1.0.0') });
    await writeEntry('@use @y/n\n@use @x/a');

    const output = await failingLock();

    expect(output).toContain("path 'n' does not exist");
    expect(output).toContain(`${BASE}y is read at v1.0.0, asked for by a.prs in ${BASE}x`);
    await expect(readFile('promptscript.lock')).rejects.toThrow('ENOENT');
  });

  it('keeps the version of the project and warns about the one of a registry file', async () => {
    await publishTo('y', { 'c.prs': prs('c') }, 'v1.0.0');
    await publishTo('y', { 'c.prs': prs('c2'), 'n.prs': prs('n') }, 'v2.0.0');
    await publishTo('x', { 'a.prs': prs('a', '@use @y/c@v1.0.0') });
    await writeEntry('@use @y/n@v2.0.0\n@use @x/a');

    const output = await lock();

    expect(output).toContain(`a.prs in ${BASE}x asks for v1.0.0 of ${BASE}y`);
    await compile();
    expect(await compiled()).toContain('rule c2');
  });

  it('names each file when registry files ask for versions which do not fit', async () => {
    await publishTo('y', { 'c.prs': prs('c') }, 'v1.0.0');
    await publishTo('y', { 'c.prs': prs('c2') }, 'v2.0.0');
    await publishTo('x', {
      'a.prs': prs('a', '@use @y/c@v1.0.0'),
      'd.prs': prs('d', '@use @y/c@v2.0.0'),
    });
    await writeEntry('@use @x/a\n@use @x/d');

    const output = await failingLock();

    expect(output).toContain(`a.prs in ${BASE}x asks for v1.0.0`);
    expect(output).toContain(`d.prs in ${BASE}x asks for v2.0.0`);
    expect(output).toContain('@use of your project');
    await expect(readFile('promptscript.lock')).rejects.toThrow('ENOENT');
  });

  it('combines the ranges of registry files', async () => {
    await publishTo('y', { 'c.prs': prs('c') }, 'v1.0.0');
    await publishTo('y', { 'c.prs': prs('c2') }, 'v1.1.0');
    await publishTo('x', {
      'a.prs': prs('a', '@use @y/c@^1.0.0'),
      'd.prs': prs('d', '@use @y/c@~1.0.0'),
    });
    await writeEntry('@use @x/a\n@use @x/d');

    await lockThenCompile();

    expect((await readLockfile()).dependencies[`${BASE}y`]?.version).toBe('v1.0.0');
  });

  it('locks the imports of every build entry', async () => {
    await publishTo('x', { 'a.prs': prs('a') });
    await publishTo('y', { 'c.prs': prs('y') });
    await publishTo('z', { 'c.prs': prs('c') });
    await writeConfig(
      ...ALIASES,
      'builds:',
      '  extra:',
      '    entry: .promptscript/extra.prs',
      '    targets:',
      '      - github'
    );
    await writeFile('.promptscript/extra.prs', prs('extra', '@use github.com/org/z/c'));
    await writeEntry('@use @x/a');

    await lock();
    await compile();
    await succeeds(() => compileCommand({ allBuilds: true, force: true }));
  });

  it('locks a project which only has builds', async () => {
    await publishTo('x', { 'a.prs': prs('a') });
    await publishTo('y', { 'c.prs': prs('c') });
    await writeFile(
      'promptscript.yaml',
      [
        'id: t',
        "syntax: '1.0.0'",
        'includePromptScriptSkill: false',
        ...ALIASES,
        'builds:',
        '  extra:',
        '    entry: .promptscript/extra.prs',
        '    targets:',
        '      - github',
        '',
      ].join('\n')
    );
    await writeFile('.promptscript/extra.prs', prs('extra', '@use @y/c'));

    await lock();

    await succeeds(() => compileCommand({ allBuilds: true, force: true }));
  });

  it.each([
    ['prs update', (): Promise<void> => lockCommand({ update: true, command: 'update' })],
    [
      'prs lock with a new import',
      async (): Promise<void> => {
        await writeEntry('@use @x/a\n@use github.com/org/z/c');
        await lockCommand({});
      },
    ],
    [
      'prs lock without a lockfile',
      async (): Promise<void> => {
        await rm('promptscript.lock');
        await lockCommand({});
      },
    ],
  ])('asks for prs vendor sync after %s', async (_name, change) => {
    await publishTo('x', { 'a.prs': prs('a') });
    await publishTo('y', { 'c.prs': prs('c') });
    await publishTo('z', { 'c.prs': prs('z') });
    await writeEntry('@use @x/a');
    await lock();
    await succeeds(() => vendorSyncCommand({}));
    expect(await lock()).not.toContain('prs vendor sync');
    await publishTo('x', { 'a.prs': prs('a2') });

    const output = await succeeds(change);

    expect(output).toContain('Run `prs vendor sync`');
    await succeeds(() => vendorSyncCommand({}));
    await compile();
  });
});

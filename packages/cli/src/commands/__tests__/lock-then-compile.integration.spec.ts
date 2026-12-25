/** Every lockfile which `prs lock` writes must work with `prs compile`. */
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compileCommand } from '../compile.js';
import { lockCommand } from '../lock.js';
import { skillsAddCommand } from '../skills.js';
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
  gitIn(work)('-c', 'commit.gpgSign=false', 'commit', '--quiet', '-m', 'c');
  if (tag) gitIn(work)('tag', tag);
  gitIn(work)('push', '--quiet', '--tags', bare, 'main');
}

const prs = (name: string, body = ''): string =>
  `@meta { id: "${name}" syntax: "1.0.0" }\n${body}\n@standards { ${name}: ["rule ${name}"] }\n`;

const ALIASES = ['registries:', `  '@x': ${BASE}x`, `  '@y': ${BASE}y`];

const lockfileText = async (): Promise<string> =>
  (await readFile('promptscript.lock', 'utf-8')).replaceAll(/lockedAt: .*/g, '');

const compiled = (): Promise<string> => readFile('CLAUDE.md', 'utf-8');

const emptyCache = async (): Promise<void> => {
  for (const root of ['home', home]) {
    await rm(join(root, '.promptscript'), { recursive: true, force: true });
  }
};

/**
 * Lock, compile and validate with an empty cache, lock again without a change, and get the
 * same lockfile without an old one and without a cache.
 */
async function lockThenCompile(): Promise<void> {
  await lock();
  const first = await lockfileText();
  await emptyCache();
  await compile();
  await succeeds(() => validateCommand({ strict: true }));
  await lock();
  expect(await lockfileText()).toBe(first);
  await emptyCache();
  await rm('promptscript.lock');
  await lock();
  expect(await lockfileText()).toBe(first);
}

const skill = (name: string, references: string): string =>
  prs(name, `@skills { ${name}: { description: "d" content: "c" references: ["${references}"] } }`);

const SKILL_MD = '---\nname: m\ndescription: d\n---\nBody\n';

const DEFAULT_REGISTRY = ['registry:', '  git:', `    url: ${BASE}reg`, '    ref: main'];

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
    await redirectToHost(listening.host, [
      'https://git.example.com/',
      'https://github.com/',
      'git@git.example.com:',
    ]);
    await writeConfig(...ALIASES);
  });

  afterEach(async () => {
    server.close();
    await leaveProject(project);
    await rm(served, { recursive: true, force: true });
    await rm(join(home, '.promptscript'), { recursive: true, force: true });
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

  it('names nobody for the pin of an added skill when another repository fails', async () => {
    await publishTo('z', { 'sk/m/SKILL.md': SKILL_MD }, 'v1.0.0');
    await publishTo('x', { 'a.prs': prs('a') });
    await publishTo('y', { 'c.prs': prs('y') });
    await writeEntry('');
    await succeeds(() => skillsAddCommand('github.com/org/z/sk/m/SKILL.md@v1.0.0', {}));
    await writeEntry('@use @y/n');

    const output = await failingLock();

    expect(output).toContain("path 'n' does not exist");
    expect(output).not.toContain('is read at');
  });

  // The newest `a` asks for another version of `b` than the `a` which the graph ends up with
  async function publishOutdatedRequest(second: string): Promise<void> {
    await publishTo('b', { 'm.prs': prs('b1') }, 'v1.0.0');
    await publishTo('b', { 'm.prs': prs('b2') }, 'v2.0.0');
    await publishTo('a', { 'm.prs': prs('a1', second) }, 'v1.0.0');
    await publishTo('a', { 'm.prs': prs('a2', '@use github.com/org/b/m@v2.0.0') });
    await publishTo('x', {
      'm.prs': prs('x', '@use github.com/org/a/m@v1.0.0\n@use github.com/org/b/m@v1.0.0'),
    });
    await writeConfig();
    await writeEntry('@use github.com/org/a/m\n@use github.com/org/x/m');
  }

  it('drops the requests of a version which is not selected', async () => {
    await publishOutdatedRequest('');

    await lockThenCompile();

    const versions = Object.fromEntries(
      Object.entries((await readLockfile()).dependencies).map(([url, { version }]) => [
        url,
        version,
      ])
    );
    expect(versions['https://github.com/org/b']).toBe('v1.0.0');
    expect(await compiled()).not.toContain('rule b2');
  });

  // Only the newest `a` asks for a range which no tag of `b` meets
  async function publishUnmetRange(imports: string): Promise<void> {
    await publishTo('b', { 'm.prs': prs('b1') }, 'v1.0.0');
    await publishTo('a', { 'm.prs': prs('a1', '@use github.com/org/b/m@v1.0.0') }, 'v1.0.0');
    await publishTo('a', { 'm.prs': prs('a2', '@use github.com/org/b/m@^9.0.0') });
    await publishTo('x', { 'm.prs': prs('x', '@use github.com/org/a/m@v1.0.0') });
    await writeConfig();
    await writeEntry(imports);
  }

  it('drops a version of a file which is not selected when nothing matches it', async () => {
    await publishUnmetRange('@use github.com/org/a/m\n@use github.com/org/x/m');

    await lockThenCompile();

    expect((await readLockfile()).dependencies['https://github.com/org/b']?.version).toBe('v1.0.0');
  });

  it('names the selected file which asks for a version which nothing matches', async () => {
    await publishUnmetRange('@use github.com/org/a/m');

    const output = await failingLock();

    expect(output).toContain('^9.0.0');
    expect(output).toContain(`m.prs in https://github.com/org/a asks for ^9.0.0`);
    await expect(readFile('promptscript.lock')).rejects.toThrow('ENOENT');
  });

  it.each([
    ['is dropped with the version which is not selected', '\n@use github.com/org/x/m', 0],
    ['is named with the file which asks', '', 1],
  ])('a tag which is not there %s', async (_name, more, code) => {
    await publishTo('b', { 'm.prs': prs('b1') }, 'v1.0.0');
    await publishTo('a', { 'm.prs': prs('a1', '@use github.com/org/b/m@v1.0.0') }, 'v1.0.0');
    await publishTo('a', { 'm.prs': prs('a2', '@use github.com/org/b/m@release-9') });
    await publishTo('x', { 'm.prs': prs('x', '@use github.com/org/a/m@v1.0.0') });
    await writeConfig();
    await writeEntry(`@use github.com/org/a/m${more}`);
    clearOutput();

    await lockCommand({});

    expect(process.exitCode ?? 0).toBe(code);
    if (code === 1) {
      expect(printed()).toContain('m.prs in https://github.com/org/a asks for release-9');
    }
  });

  it('refuses two versions which the selected files ask for', async () => {
    await publishOutdatedRequest('@use github.com/org/b/m@v2.0.0');

    const output = await failingLock();

    expect(output).toContain('v1.0.0');
    expect(output).toContain('v2.0.0');
    expect(output).toContain('fits all imports');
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

  it('warns about a build entry which does not exist', async () => {
    await publishTo('x', { 'a.prs': prs('a') });
    await publishTo('y', { 'c.prs': prs('c') });
    await writeConfig(
      ...ALIASES,
      'builds:',
      '  extra:',
      '    entry: .promptscript/gone.prs',
      '    targets:',
      '      - github'
    );
    await writeEntry('@use @x/a');

    const output = await lock();

    expect(output).toContain('Build entry not found');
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

  it('hashes the references of an imported repository which also gives an added skill', async () => {
    await publishTo('z', { 'sk/m/SKILL.md': SKILL_MD, 'c.prs': skill('c', './refs/r.md') });
    await publishTo('z', { 'refs/r.md': 'r\n' });
    await publishTo('x', { 'a.prs': prs('a', '@use github.com/org/z/c') });
    await publishTo('y', { 'c.prs': prs('y') });
    await writeEntry('@use @x/a');
    await succeeds(() => skillsAddCommand('github.com/org/z/sk/m/SKILL.md', {}));
    await writeEntry('@use @x/a');

    await lock();
    await compile();

    expect(Object.keys((await readLockfile()).references ?? {})).toHaveLength(1);
  });

  it.each([
    ['its own folder', './refs/r.md', 'sk/refs/r.md', 'sk/c'],
    ['a nested folder', './refs/deep/r.md', 'sk/refs/deep/r.md', 'sk/c'],
    ['a folder next to an import at the root', './refs/r.md', 'refs/r.md', 'c'],
  ])('reads a reference in %s with any state of the cache', async (_name, ref, file, path) => {
    await publishTo('z', { [`${path}.prs`]: skill('c', ref), 'other/o.prs': prs('o') });
    await publishTo('z', { [file]: 'r\n' });
    await publishTo('x', { 'a.prs': prs('a') });
    await publishTo('y', { 'c.prs': prs('y') });
    // A first import of another folder leaves a sparse checkout without the reference
    await writeEntry(`@use github.com/org/z/other/o\n@use github.com/org/z/${path}`);

    await lockThenCompile();
  });

  it.each([
    ['a .git suffix', `${BASE}y.git`],
    ['SSH', 'git@git.example.com:org/y'],
    ['a trailing slash', `${BASE}y/`],
  ])('takes %s in a registry file for the repository of the project', async (_name, url) => {
    await publishTo('y', { 'c.prs': prs('c') }, 'v1.0.0');
    await publishTo('y', { 'c.prs': prs('c2'), 'n.prs': prs('n') }, 'v2.0.0');
    await publishTo('x', { 'a.prs': prs('a', '@use @other/c@v1.0.0') });
    await writeConfig(...ALIASES, `  '@other': ${url}`);
    await writeEntry('@use @y/n@v2.0.0\n@use @x/a');

    const output = await lock();

    expect(output).toContain('asks for v1.0.0');
    await compile();
    expect(await compiled()).toContain('rule c2');
  });

  it.each([
    ['the project', '@skills { @use @z/sk@v1.0.0 }'],
    ['a registry file', '@use @x/a'],
  ])('reads an inline use of another repository in %s', async (_name, entry) => {
    await publishTo('z', { 'sk/SKILL.md': SKILL_MD }, 'v1.0.0');
    await publishTo('x', { 'a.prs': prs('a', '@skills { @use @z/sk@v1.0.0 }') });
    await publishTo('y', { 'c.prs': prs('y') });
    await writeConfig(...ALIASES, `  '@z': ${BASE}z`);
    await writeEntry(entry);

    await lock();
    await compile();

    expect(Object.keys((await readLockfile()).dependencies)).toContain(`${BASE}z`);
  });

  it('counts the files of the default registry as registry files', async () => {
    await publishTo('y', { 'c.prs': prs('c') }, 'v1.0.0');
    await publishTo('y', { 'c.prs': prs('c2'), 'n.prs': prs('n') }, 'v2.0.0');
    await publishTo('x', { 'a.prs': prs('a') });
    await publishTo('reg', { '@core/base.prs': prs('base', '@use @y/c@v1.0.0') });
    await writeConfig(...ALIASES, ...DEFAULT_REGISTRY);
    await writeEntry('@use @y/n@v2.0.0\n@use @core/base');

    const output = await lock();

    expect(output).toContain(`@core/base.prs in ${BASE}reg asks for v1.0.0 of ${BASE}y`);
    await compile();
    expect(await compiled()).toContain('rule c2');
  });

  it('reads the default registry at the pin of an update', async () => {
    await publishTo('y', { 'c.prs': prs('c') }, 'v1.0.0');
    await publishTo('y', { 'c.prs': prs('c2') }, 'v2.0.0');
    await publishTo('x', { 'a.prs': prs('a') });
    await publishTo('reg', { '@core/base.prs': prs('base', '@use github.com/org/y/c@v1.0.0') });
    await writeConfig(...DEFAULT_REGISTRY);
    await writeEntry('@use @core/base');
    await lock();
    await publishTo('reg', { '@core/base.prs': prs('base', '@use github.com/org/y/c@v2.0.0') });

    await lock(true);

    await compile();
    expect(await compiled()).toContain('rule c2');
  });

  it('names the file which asks for an older version of its own repository', async () => {
    await publishTo('y', { 'a.prs': prs('a'), 'c.prs': prs('c') }, 'v1.0.0');
    await publishTo('y', { 'a.prs': prs('a', '@use @y/c@v1.0.0') }, 'v2.0.0');
    await publishTo('x', { 'a.prs': prs('a') });
    await writeEntry('@use @y/a');

    const output = await failingLock();

    expect(output).toContain(`a.prs in ${BASE}y asks for v1.0.0`);
    expect(output).toContain('@use of your project');
  });

  it('names the files of the project which ask for two versions', async () => {
    await publishTo('y', { 'c.prs': prs('c') }, 'v1.0.0');
    await publishTo('y', { 'c.prs': prs('c2') }, 'v2.0.0');
    await publishTo('x', { 'a.prs': prs('a') });
    await writeFile('.promptscript/other.prs', prs('other', '@use @y/c@v2.0.0'));
    await writeEntry('@use @y/c@v1.0.0\n@use ./other');

    const output = await failingLock();

    expect(output).toContain('.promptscript/project.prs asks for v1.0.0');
    expect(output).toContain('.promptscript/other.prs asks for v2.0.0');
  });

  it('does not take an unreachable repository for a version conflict', async () => {
    await publishTo('x', { 'a.prs': prs('a', '@use github.com/org/gone/c@v1.0.0') });
    await publishTo('y', { 'c.prs': prs('c') });
    await writeEntry('@use @x/a');

    const output = await failingLock();

    expect(output).not.toContain('No single version');
  });

  it('does not say it updated a skill which prs update leaves alone', async () => {
    await publishTo('z', { 'sk/m/SKILL.md': SKILL_MD });
    await publishTo('x', { 'a.prs': prs('a') });
    await publishTo('y', { 'c.prs': prs('y') });
    await writeEntry('@use @x/a');
    await succeeds(() => skillsAddCommand('github.com/org/z/sk/m/SKILL.md', {}));
    await writeEntry('@use @x/a');
    clearOutput();

    await lockCommand({ update: true, command: 'update', updatePackage: 'org/z' });

    expect(process.exitCode).toBe(1);
    expect(printed()).toContain('No dependency matched');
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

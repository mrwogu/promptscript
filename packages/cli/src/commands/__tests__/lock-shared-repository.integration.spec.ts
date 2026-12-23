import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Lockfile, LockfileDependency } from '@promptscript/core';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { compileCommand } from '../compile.js';
import { lockCommand } from '../lock.js';
import { skillsAddCommand, skillsUpdateCommand } from '../skills.js';
import { serveGit } from './git-http-backend.js';

const REPO = 'https://git.test/org/repo';
const SKILL = 'git.test/org/repo/sk/demo/SKILL.md';
const withPassword = (password: string): string => `https://bot:${password}@git.test/org/repo`;

describe.skipIf(process.platform === 'win32')('one repository used in several ways', () => {
  const originalCwd = process.cwd();
  const originalHome = process.env['HOME'];
  let served: string;
  let server: Server;
  let project: string;
  let output: string[];
  let first: string;

  const git = (...args: string[]): string =>
    execFileSync('git', args, { cwd: served, stdio: 'pipe' }).toString().trim();
  /** Commit the files to the served repository and return the commit. */
  const publish = async (files: Record<string, string>, tag?: string): Promise<string> => {
    for (const [path, content] of Object.entries(files)) {
      await mkdir(dirname(join(served, 'work', path)), { recursive: true });
      await writeFile(join(served, 'work', path), content);
    }
    git('-C', 'work', 'add', '.');
    git('-C', 'work', '-c', 'user.name=t', '-c', 'user.email=t@t.invalid', 'commit', '-m', 'c');
    if (tag) git('-C', 'work', 'tag', tag);
    git('-C', 'work', 'push', '--quiet', '--tags', join(served, 'org/repo.git'), 'main');
    return git('-C', 'work', 'rev-parse', 'HEAD');
  };
  const configure = (...aliases: string[]): Promise<void> =>
    writeFile(
      'promptscript.yaml',
      [
        'id: t',
        "syntax: '1.0.0'",
        'includePromptScriptSkill: false',
        'registries:',
        ...aliases,
        'targets:',
        '  - claude',
        '',
      ].join('\n')
    );
  const imports = (line: string): Promise<void> =>
    writeFile('.promptscript/project.prs', `@meta { id: "p" syntax: "1.0.0" }\n${line}\n`);
  const succeeds = async (command: () => Promise<unknown>): Promise<string> => {
    output = [];
    process.exitCode = undefined;
    await command();
    const printed = output.join('\n');
    expect(process.exitCode ?? 0, printed).toBe(0);
    return printed;
  };
  const lock = (update?: boolean): Promise<string> =>
    succeeds(() => lockCommand(update ? { update } : {}));
  const compile = (): Promise<string> => succeeds(() => compileCommand({ force: true }));
  const lockfile = async (): Promise<Lockfile> =>
    parseYaml(await readFile('promptscript.lock', 'utf-8')) as Lockfile;
  const sharedPin = async (): Promise<LockfileDependency> => (await lockfile()).dependencies[REPO]!;

  beforeEach(async () => {
    served = await mkdtemp(join(tmpdir(), 'prs-shared-served-'));
    git('init', '--quiet', '--initial-branch=main', 'work');
    git('init', '--quiet', '--bare', '--initial-branch=main', 'org/repo.git');
    // Served with and without ".git", as hosting services do
    await symlink('repo.git', join(served, 'org/repo'));
    first = await publish(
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
    server = createServer((request, response) => serveGit(served, request, response));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const local = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;

    project = await mkdtemp(join(tmpdir(), 'prs-shared-project-'));
    process.env['HOME'] = join(project, 'home');
    process.chdir(project);
    await mkdir('.promptscript');
    await mkdir('home');
    await writeFile(
      'home/.gitconfig',
      [
        `[url "${local}"]`,
        '  insteadOf = https://git.test/',
        '  insteadOf = https://bot:PW1@git.test/',
        '  insteadOf = https://bot:PW2@git.test/',
        '',
      ].join('\n')
    );
    output = [];
    const capture = (...values: unknown[]): void => {
      output.push(values.map(String).join(' '));
    };
    vi.spyOn(console, 'log').mockImplementation(capture);
    vi.spyOn(console, 'warn').mockImplementation(capture);
    vi.spyOn(console, 'error').mockImplementation(capture);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    process.chdir(originalCwd);
    process.env['HOME'] = originalHome;
    process.exitCode = undefined;
    server.close();
    await rm(served, { recursive: true, force: true });
    await rm(project, { recursive: true, force: true });
  });

  it('keeps the version of a registry import when a skill is added and updated', async () => {
    await configure(`  '@x': '${withPassword('PW1')}'`);
    await imports('@inherit @x/co/base@1.0.0');
    await publish({ 'later.txt': 'later\n' });
    await lock();

    await succeeds(() => skillsAddCommand(SKILL, {}));
    expect(await sharedPin()).toMatchObject({ version: '1.0.0', commit: first });
    await succeeds(() => skillsUpdateCommand(undefined, {}));

    expect(await sharedPin()).toMatchObject({ version: '1.0.0', commit: first });
    expect(Object.keys((await lockfile()).dependencies)).toHaveLength(2);
    expect((await lockfile()).dependencies).toHaveProperty([SKILL]);
    await compile();
  });

  it('repairs a lockfile with two pins of one repository with prs skills update', async () => {
    await configure(`  '@x': '${withPassword('PW1')}'`);
    await imports('@inherit @x/co/base@1.0.0');
    const latest = await publish({ 'later.txt': 'later\n' });
    await lock();
    await succeeds(() => skillsAddCommand(SKILL, {}));
    // What an earlier version wrote: the import under its URL with the
    // password, and the skills of the same repository at the latest commit
    const old = await lockfile();
    const pinned = old.dependencies[REPO]!;
    const moved = { version: 'latest', commit: latest };
    old.dependencies = {
      [withPassword('PW1')]: {
        version: '1.0.0',
        commit: first,
        integrity: pinned.integrity,
      },
      [REPO]: { ...pinned, ...moved },
      [SKILL]: { ...old.dependencies[SKILL]!, ...moved },
    };
    await writeFile('promptscript.lock', stringifyYaml(old));
    output = [];
    process.exitCode = undefined;
    await compileCommand({ force: true });
    expect(process.exitCode).toBe(1);

    expect(await succeeds(() => skillsUpdateCommand(undefined, {}))).toContain('two entries');

    expect(await sharedPin()).toMatchObject({ version: '1.0.0', commit: first });
    expect(await readFile('promptscript.lock', 'utf-8')).not.toContain('PW1');
    await compile();
  });

  it('checks references in the cache folder that is at the locked commit', async () => {
    const aliases = [`  '@x': '${withPassword('PW1')}'`, `  '@y': '${withPassword('PW2')}'`];
    await configure(...aliases);
    await imports('@use @x/skills/a');
    await lock();
    await compile();
    await publish({ 'skills/references/r.md': 'two\n' });
    await imports('@use @y/skills/a');

    await lock(true);

    await compile();
  });

  it('does not accept a reference from a folder because its hash matches', async () => {
    const aliases = [`  '@x': '${withPassword('PW1')}'`, `  '@y': '${withPassword('PW2')}'`];
    await configure(...aliases);
    await imports('@use @x/skills/a');
    await lock();
    await compile();
    const stale = (await lockfile()).references!;
    await publish({ 'skills/references/r.md': 'two\n' });
    await imports('@use @y/skills/a');
    await lock(true);
    await compile();
    const updated = await lockfile();
    updated.references = stale;
    await writeFile('promptscript.lock', stringifyYaml(updated));
    process.exitCode = undefined;
    output = [];

    await compileCommand({ force: true });

    expect(process.exitCode, output.join('\n')).toBe(1);
    expect(output.join('\n')).toContain('hash mismatch');
  });

  it('does not print a query token in a Git error', async () => {
    await configure(`  '@x': 'https://localhost:1/org/repo.git?access_token=tok3nvalue'`);
    await imports('@inherit @x/co/base@^1.0.0');
    process.exitCode = undefined;

    await lockCommand({});

    expect(process.exitCode).toBe(1);
    expect(output.join('\n')).toContain('unable to access');
    expect(output.join('\n')).not.toContain('tok3nvalue');
  });
});

import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Lockfile } from '@promptscript/core';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { compileCommand } from '../compile.js';
import { lockCommand } from '../lock.js';
import { resolveCommand } from '../resolve-cmd.js';
import { skillsAddCommand, skillsUpdateCommand } from '../skills.js';
import { serveGit } from './git-http-backend.js';

const SKILL = 'git.test/org/repo/sk/demo/SKILL.md';

describe.skipIf(process.platform === 'win32')('two pins of one repository', () => {
  const originalCwd = process.cwd();
  const originalHome = process.env['HOME'];
  let served: string;
  let server: Server;
  let project: string;
  let output: string[];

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
  const lock = (): Promise<string> => succeeds(() => lockCommand({}));
  const compile = (): Promise<string> => succeeds(() => compileCommand({ force: true }));
  const lockfile = async (): Promise<Lockfile> =>
    parseYaml(await readFile('promptscript.lock', 'utf-8')) as Lockfile;
  const versions = async (): Promise<string[]> =>
    Object.values((await lockfile()).dependencies)
      .map((dependency) => dependency.version)
      .sort((a, b) => a.localeCompare(b));
  const compiled = (): Promise<string> => readFile('CLAUDE.md', 'utf-8');

  beforeEach(async () => {
    served = await mkdtemp(join(tmpdir(), 'prs-two-pins-served-'));
    git('init', '--quiet', '--initial-branch=main', 'work');
    git('init', '--quiet', '--bare', '--initial-branch=main', 'org/repo.git');
    // Served with and without ".git", as hosting services do
    await symlink('repo.git', join(served, 'org/repo'));
    await publish(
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
    await publish(
      {
        'co/base.prs': '@meta { id: "base" syntax: "1.0.0" }\n@standards { b: ["two"] }\n',
        'sk/demo/SKILL.md': '---\nname: demo\ndescription: d\n---\nSecond body\n',
      },
      '2.0.0'
    );
    server = createServer((request, response) => serveGit(served, request, response));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const local = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;

    project = await mkdtemp(join(tmpdir(), 'prs-two-pins-project-'));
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
        '  insteadOf = ssh://git@git.test/',
        '  insteadOf = git@git.test:',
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

  const PAIRS: [string, string][] = [
    ['https://git.test/org/repo', 'ssh://git@git.test/org/repo'],
    ['ssh://git@git.test/org/repo', 'https://git.test/org/repo'],
    ['https://bot:PW1@git.test/org/repo', 'git@git.test:org/repo'],
    ['git@git.test:org/repo', 'https://bot:PW1@git.test/org/repo'],
    ['https://git.test/org/repo', 'https://git.test/org/repo.git'],
    ['https://git.test/org/repo.git', 'https://git.test/org/repo'],
  ];

  it.each(PAIRS)('compiles each import from its own pin: %s and %s', async (a, b) => {
    await configure(`  '@a': '${a}'`, `  '@b': '${b}'`);
    await imports('@use @a/co/base@1.0.0 as one\n@use @b/co/base@2.0.0 as two');
    await lock();
    expect(await versions()).toEqual(['1.0.0', '2.0.0']);

    await compile();

    const output = await compiled();
    expect(output).toContain('one');
    expect(output).toContain('two');
    const resolved = await succeeds(() => resolveCommand('@b/co/base@2.0.0', {}));
    expect(resolved).toContain('2.0.0');
    expect(resolved).not.toContain('1.0.0');
  });

  it('compiles an added skill from the pin of the skill, not of an SSH import', async () => {
    await configure("  '@a': 'ssh://git@git.test/org/repo'");
    await imports('');
    await succeeds(() => skillsAddCommand(SKILL, {}));
    const added = await lockfile();
    await rm('promptscript.lock');
    await imports('@use @a/co/base@1.0.0 as one');
    await lock();
    const imported = await lockfile();
    // The lockfile as two commands of an older release left it
    await writeFile(
      'promptscript.lock',
      stringifyYaml({
        ...added,
        dependencies: { ...imported.dependencies, ...added.dependencies },
      })
    );
    await imports(`@use @a/co/base@1.0.0 as one\n@use ${SKILL.replace('/SKILL.md', '')}`);

    await compile();

    expect(await readFile('.claude/skills/demo/SKILL.md', 'utf-8')).toContain('Second body');
  });

  const SSH = 'ssh://git@git.test/org/repo';
  const SCP = 'git@git.test:org/repo';
  const HTTPS = 'https://git.test/org/repo.git';
  const IMPORTS = '@use @a/co/base@1.0.0 as one\n@use @b/co/base@2.0.0 as two';

  /** A lockfile with an SSH and an scp entry of one repository, at different pins. */
  const twoPins = async (): Promise<void> => {
    await configure(`  '@a': '${SSH}'`, `  '@b': '${SCP}'`);
    await imports(IMPORTS);
    await lock();
  };
  const oneHttpsAlias = async (): Promise<void> => {
    await configure(`  '@c': '${HTTPS}'`);
    await imports('@use @c/co/base@1.0.0');
  };

  it.each([
    ['lock', {}],
    ['update', { update: true }],
  ])('pins a third way to write the URL again with prs %s', async (_name, options) => {
    await twoPins();
    await oneHttpsAlias();

    const printed = await succeeds(() => lockCommand(options));

    expect(printed).toContain('different pins');
    expect(await versions()).toEqual(['1.0.0']);
    await compile();
  });

  it('adds and updates a skill beside two pins of other ways to write the URL', async () => {
    await twoPins();

    await succeeds(() => skillsAddCommand(SKILL, {}));
    await compile();
    await succeeds(() => skillsUpdateCommand(undefined, {}));

    await compile();
    expect((await lockfile()).dependencies).toHaveProperty([SSH]);
    expect((await lockfile()).dependencies).toHaveProperty([SCP]);
  });

  /** The command that the message of a failed one names, run, and the failed one again. */
  const repairsAsSaid = async (): Promise<void> => {
    output = [];
    process.exitCode = undefined;
    await compileCommand({ force: true });
    expect(process.exitCode).toBe(1);
    const named = /(?:`|")prs (lock|skills update)(?:`|")/.exec(output.join('\n'))?.[1];
    expect(named, output.join('\n')).toBeDefined();

    await succeeds(() => (named === 'lock' ? lockCommand({}) : skillsUpdateCommand(undefined, {})));

    await compile();
  };

  it('repairs what it says when a reader finds two pins', async () => {
    await twoPins();
    await oneHttpsAlias();

    await repairsAsSaid();
  });

  it('repairs what it says when both pins hold skills', async () => {
    await twoPins();
    const written = await lockfile();
    for (const dependency of Object.values(written.dependencies)) {
      Object.assign(dependency, { source: 'md', skills: [SKILL] });
    }
    await writeFile('promptscript.lock', stringifyYaml(written));
    await oneHttpsAlias();

    await repairsAsSaid();
  });

  it('repairs what it says for two entries that differ in credentials only', async () => {
    await configure("  '@a': 'https://git.test/org/repo'");
    await imports('@use @a/co/base@1.0.0 as one');
    await lock();
    const written = await lockfile();
    const [entry] = Object.values(written.dependencies);
    written.dependencies['https://bot:PW1@git.test/org/repo'] = {
      ...entry!,
      version: '2.0.0',
      commit: '2'.repeat(40),
    };
    await writeFile('promptscript.lock', stringifyYaml(written));

    await repairsAsSaid();
  });
});

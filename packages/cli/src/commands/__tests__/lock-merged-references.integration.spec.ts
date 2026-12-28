import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Compiler } from '@promptscript/compiler';
import { Resolver } from '@promptscript/resolver';
import { compileCommand } from '../compile.js';
import { collectRegistryReferences } from '../lock-reference-scanner.js';
import {
  clearOutput,
  compile,
  configure,
  createRepository,
  enterProject,
  leaveProject,
  listen,
  lock,
  printed,
  publish,
  readLockfile,
  redirectToHost,
} from './lock-test-project.js';

const REPO = 'https://git.test/org/repo';
const NEW = '@meta { id: "t" syntax: "1.7.0" }\n';
const OLD = '@meta { id: "t" syntax: "1.2.0" }\n';
const skill = (fields: string): string => `@skills { s: { description: "d" ${fields} } }\n`;
const BASE = skill('content: "c" references: ["./refs/base.md"]');
const LOCAL = skill('');
const OWN = skill('references: ["./refs/own.md"]');
const BOTH = skill('references: ["./refs/base.md", "./refs/own.md"]');

describe('the files of reference paths after a merge or an @override', () => {
  let root: string;

  beforeEach(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), 'prs-merged-refs-')));
  });

  afterEach(() => rm(root, { recursive: true, force: true }));

  /** The paths which `prs lock` hashes, and the ones for which `prs compile` asks. */
  async function lockedAndAsked(entry: string, more: Record<string, string> = {}) {
    const files: Record<string, string> = {
      'project.prs': entry,
      'refs/own.md': 'own',
      'imp/base.prs': `${NEW}${BASE}`,
      'imp/old.prs': `${OLD}${BASE}`,
      'imp/s/SKILL.md': '---\nname: s\ndescription: d\nreferences:\n  - refs/base.md\n---\nBody\n',
      'imp/s/refs/base.md': 'base',
      'imp/refs/base.md': 'base',
      'imp/refs/other.md': 'other',
      ...more,
    };
    for (const [path, content] of Object.entries(files)) {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), content);
    }
    const options = {
      registryPath: root,
      projectRoot: root,
      localPath: join(root, '.promptscript'),
      cacheDir: join(root, 'cache'),
      cache: false,
    };
    const file = join(root, 'project.prs');

    const { ast, errors } = await new Resolver(options).resolve(file);
    expect(errors).toEqual([]);
    const roots = [{ repoUrl: REPO, version: 'v1', cachePath: join(root, 'imp') }];
    const references = await collectRegistryReferences(ast!, roots);

    const dependency = { version: 'v1', commit: 'a'.repeat(40), integrity: 'sha256-x' };
    const compiler = new Compiler({
      resolver: {
        ...options,
        referenceRoots: { [REPO]: [join(root, 'imp')] },
        lockfile: { version: 1, dependencies: { [REPO]: dependency } },
      },
      formatters: ['claude'],
    });
    const compiled = await compiler.compile(file);

    const asked = compiled.errors.map(
      ({ message }) => /^Reference file "(.*)" has no integrity hash/.exec(message)?.[1] ?? message
    );
    return { locked: Object.keys(references).map((key) => key.split('\0')[1]), asked };
  }

  it.each([
    ['@inherit, a skill without references', `${NEW}@inherit ./imp/base\n${LOCAL}`],
    ['@inherit, a skill with references', `${NEW}@inherit ./imp/base\n${OWN}`],
    ['@inherit, the same path in both', `${NEW}@inherit ./imp/base\n${BOTH}`],
    ['@inherit below the skill', `${NEW}${BOTH}@inherit ./imp/base\n`],
    ['@inherit in an old syntax', `${OLD}@inherit ./imp/old\n${LOCAL}`],
    ['@inherit in an old syntax, both paths', `${OLD}@inherit ./imp/old\n${BOTH}`],
    ['@use, a skill without references', `${NEW}@use ./imp/base\n${LOCAL}`],
    ['@use, a skill with references', `${NEW}@use ./imp/base\n${OWN}`],
    ['@use, the same path in both', `${NEW}@use ./imp/base\n${BOTH}`],
    ['@override of another field', `${NEW}@use ./imp/base\n@override skills.s.content { "n" }\n`],
  ])('should ask for the hash of the imported file only: %s', async (_name, entry) => {
    const { locked, asked } = await lockedAndAsked(entry);

    expect(locked).toEqual(['refs/base.md']);
    expect(asked).toEqual(['refs/base.md']);
  });

  it.each(['@use ./imp/base\n@use ./imp/same\n', '@use ./imp/same\n@use ./imp/base\n'])(
    'should ask for the hash of the file of two equal skills: %s',
    async (uses) => {
      const { locked, asked } = await lockedAndAsked(`${NEW}${uses}`, {
        'imp/same.prs': `${NEW}${BASE}`,
      });

      expect(locked).toEqual(['refs/base.md']);
      expect(asked).toEqual(['refs/base.md']);
    }
  );

  it.each([LOCAL, OWN])('should ask for the hash of a file of a skill folder: %s', async (own) => {
    const { locked, asked } = await lockedAndAsked(`${NEW}@use ./imp/s\n${own}`);

    expect(locked).toEqual(['s/refs/base.md']);
    expect(asked).toEqual(['s/refs/base.md']);
  });

  it('should ask for the hash of a path next to a SKILL.md of the project', async () => {
    const { locked, asked } = await lockedAndAsked(`${NEW}@inherit ./imp/base\n`, {
      '.promptscript/skills/s/SKILL.md':
        '---\nname: s\ndescription: d\nreferences:\n  - mine.md\n---\nBody\n',
      '.promptscript/skills/s/mine.md': 'mine',
    });

    expect(locked).toEqual(['refs/base.md']);
    expect(asked).toEqual(['refs/base.md']);
  });

  it.each([
    ['a merge', skill('references: ["""./refs/own.md"""]')],
    [
      'an @override',
      '@override skills.s.references { ["""./refs/base.md""", """./refs/own.md"""] }\n',
    ],
  ])('should read paths in text blocks after %s', async (_name, body) => {
    const text = skill('content: "c" references: ["""./refs/base.md"""]');
    const { locked, asked } = await lockedAndAsked(`${NEW}@use ./imp/text\n${body}`, {
      'imp/text.prs': `${NEW}${text}`,
      'refs/base.md': 'a file of the project',
      'imp/refs/own.md': 'a file of the registry',
    });

    expect(locked).toEqual(['refs/base.md']);
    expect(asked).toEqual(['refs/base.md']);
  });

  it('should ask for the hash of an imported file below two merges', async () => {
    const { locked, asked } = await lockedAndAsked(`${NEW}@inherit ./mid\n${LOCAL}`, {
      'mid.prs': `${NEW}@inherit ./imp/base\n${OWN}`,
    });

    expect(locked).toEqual(['refs/base.md']);
    expect(asked).toEqual(['refs/base.md']);
  });

  it('should ask for the hash of an imported file whose path has a parameter', async () => {
    const params = '@meta { id: "t" syntax: "1.7.0" params: { p: string } }\n';
    const { locked, asked } = await lockedAndAsked(`${NEW}@inherit ./mid(p: "base")\n`, {
      'mid.prs': `${params}@inherit ./imp/par(p: "{{p}}")\n${LOCAL}`,
      'imp/par.prs': `${params}${skill('content: "c" references: ["./refs/{{p}}.md"]')}`,
    });

    expect(locked).toEqual(['refs/base.md']);
    expect(asked).toEqual(['refs/base.md']);
  });

  it.each([
    ['./refs/base.md', './refs/{{p}}.md'],
    ['./refs/{{p}}.md', './refs/base.md'],
  ])('should keep the files of paths which a parameter makes equal: %s, %s', async (base, own) => {
    const params = '@meta { id: "t" syntax: "1.7.0" params: { p: string } }\n';
    const { locked, asked } = await lockedAndAsked(`${NEW}@inherit ./mid(p: "base")\n`, {
      'mid.prs': `${params}@inherit ./imp/par(p: "{{p}}")\n${skill(`references: ["${own}"]`)}`,
      'imp/par.prs': `${params}${skill(`content: "c" references: ["${base}"]`)}`,
    });

    expect(locked).toEqual(['refs/base.md']);
    expect(new Set(asked)).toEqual(new Set(['refs/base.md']));
  });

  const created = (path: string): [string, string][] => [
    ['the block', `@extend skills { z: { description: "d" references: ["${path}"] } }\n`],
    ['the skill', `@extend skills.z { description: "d" references: ["${path}"] }\n`],
  ];

  it.each(created('./refs/base.md'))(
    'should ask for the hash of a file of a skill which a registry file creates with @extend: %s',
    async (_name, extend) => {
      const z = '@skills { z: { description: "l" } }\n';
      const { locked, asked } = await lockedAndAsked(`${NEW}@use ./imp/new\n${z}`, {
        'imp/new.prs': `${NEW}@use ./sub/s\n${extend}`,
        'imp/sub/s.prs': `${NEW}@skills { s: { description: "d" content: "c" } }\n`,
      });

      expect(locked).toEqual(['refs/base.md']);
      expect(asked).toEqual(['refs/base.md']);
    }
  );

  it.each(created('./refs/own.md'))(
    'should look for a file of a skill which the project creates with @extend next to it: %s',
    async (_name, extend) => {
      const { locked, asked } = await lockedAndAsked(`${NEW}@use ./imp/base\n${extend}`);

      expect(locked).toEqual(['refs/base.md']);
      expect(asked).toEqual(['refs/base.md']);
    }
  );

  it.each([
    ['a file', './imp/ph', 'refs/base.md'],
    ['a skill folder', './imp/s', 's/refs/base.md'],
  ])('should ask for the hash of a file of a phase: %s', async (_name, path, expected) => {
    const entry = `${NEW}@skills {\n  s: { description: "d" content: "c" references: ["./refs/own.md"] }\n  @use ${path}\n}\n`;
    const { locked, asked } = await lockedAndAsked(entry, { 'imp/ph.prs': `${NEW}${BASE}` });

    expect(locked).toEqual([expected]);
    expect(asked).toEqual([expected]);
  });

  it.each([
    ['imported from a folder', '@use ./lib/s\n', 'lib/s'],
    ['of the project', '@skills { s: {} }\n', '.promptscript/skills/s'],
  ])(
    'should ask for the hash of a file of a phase in a SKILL.md %s',
    async (_name, statement, folder) => {
      const entry = `${NEW}${statement}@extend skills {\n  @use ./imp/ph\n}\n`;
      const { locked, asked } = await lockedAndAsked(entry, {
        'imp/ph.prs': `${NEW}@skills { ph: { description: "d" content: "c" references: ["p.md"] } }\n`,
        'imp/p.md': 'p',
        [`${folder}/SKILL.md`]: '---\nname: s\ndescription: d\nreferences:\n  - a.md\n---\nBody\n',
        [`${folder}/a.md`]: 'a',
      });

      expect(locked).toEqual(['p.md']);
      expect(asked).toEqual(['p.md']);
    }
  );

  it.each([
    ['is removed', '', []],
    [
      'is removed and added again',
      '@extend skills.s { references: ["refs/base.md"] }\n',
      ['s/refs/base.md'],
    ],
    [
      'is removed and added again with another spelling',
      '@extend skills.s { references: ["./refs/base.md"] }\n',
      ['s/refs/base.md'],
    ],
    [
      'is removed and comes back with an @override',
      '@override skills.s.references { ["./refs/base.md"] }\n',
      ['s/refs/base.md'],
    ],
    [
      'is removed and comes back with another content',
      '@extend skills.s { content: "New" }\n@extend skills.s { references: ["./refs/base.md"] }\n',
      ['s/refs/base.md'],
    ],
    [
      'is removed and comes back with a phase',
      '@extend skills {\n  @use ./back\n}\n',
      ['s/refs/base.md'],
    ],
  ])(
    'should ask for the hash of a file of a skill folder which %s',
    async (_name, extend, expected) => {
      const { locked, asked } = await lockedAndAsked(`${NEW}@inherit ./mid\n${extend}`, {
        'mid.prs': `${NEW}@use ./imp/s\n@extend skills.s { references: ["!refs/base.md"] }\n`,
        'back.prs': `${NEW}@skills { ph: { description: "d" content: "c" references: ["./refs/base.md"] } }\n`,
      });

      expect(locked).toEqual(expected);
      expect(asked).toEqual(expected);
    }
  );

  const overrides = (paths: string): [string, string][] => [
    ['the list', `@override skills.s.references { [${paths}] }`],
    [
      'the skill',
      `@override skills.s { { description: "d" content: "n" references: [${paths}] } }`,
    ],
    ['the block', `@override skills { s: { description: "d" references: [${paths}] } }`],
  ];

  it.each(overrides('"./refs/own.md"'))(
    'should look for a new path next to the @override: %s',
    async (_name, override) => {
      const { locked, asked } = await lockedAndAsked(`${NEW}@use ./imp/base\n${override}\n`, {
        'imp/refs/own.md': 'the file of the registry',
      });

      expect(locked).toEqual([]);
      expect(asked).toEqual([]);
    }
  );

  it.each(overrides('"./refs/base.md", "./refs/own.md"'))(
    'should keep the hash of a path which the @override repeats: %s',
    async (_name, override) => {
      const { locked, asked } = await lockedAndAsked(`${NEW}@inherit ./imp/base\n${override}\n`, {
        'refs/base.md': 'a file of the project',
      });

      expect(locked).toEqual(['refs/base.md']);
      expect(asked).toEqual(['refs/base.md']);
    }
  );

  it.each(overrides('"./refs/other.md"'))(
    'should find a new path next to the base when the project has no such file: %s',
    async (_name, override) => {
      const { locked, asked } = await lockedAndAsked(`${NEW}@use ./imp/base\n${override}\n`);

      expect(locked).toEqual(['refs/other.md']);
      expect(asked).toEqual(['refs/other.md']);
    }
  );

  it('should not let an @override of a registry file leave its repository', async () => {
    const entry = `${NEW}@use ./imp/over\n`;
    const files = {
      'imp/over.prs': `${NEW}@use ./base\n@override skills.s.references { ["../refs/own.md"] }\n`,
    };

    await expect(lockedAndAsked(entry, files)).rejects.toThrow(
      'Reference path escapes its repository: ../refs/own.md'
    );
  });
});

describe.skipIf(process.platform === 'win32')('prs lock and prs compile', () => {
  let served: string;
  let server: Server;
  let project: string;

  beforeEach(async () => {
    served = await createRepository('prs-merged-served-');
    await publish(served, { 'co/base.prs': `${NEW}${BASE}`, 'co/refs/base.md': 'base\n' }, '1.0.0');
    const listening = await listen(served);
    server = listening.server;
    project = await enterProject('prs-merged-project-');
    await redirectToHost(listening.host, ['https://git.test/']);
    await configure(`  '@x': '${REPO}'`);
    await mkdir('.promptscript/refs');
    await writeFile('.promptscript/refs/own.md', 'own\n');
  });

  afterEach(async () => {
    await leaveProject(project);
    server.close();
    await rm(served, { recursive: true, force: true });
  });

  it.each([
    ['@inherit and a local skill', `@inherit @x/co/base@1.0.0\n${LOCAL}`],
    ['@use and a local skill', `@use @x/co/base@1.0.0\n${OWN}`],
    [
      '@override with a path of the project',
      '@use @x/co/base@1.0.0\n@override skills.s.references { ["./refs/base.md", "./refs/own.md"] }\n',
    ],
  ])('should lock the imported file and then compile: %s', async (_name, body) => {
    await writeFile('.promptscript/project.prs', `${NEW}${body}`);

    await lock();
    const { references, ...lockfile } = await readLockfile();
    await compile();

    expect(Object.keys(references ?? {}).map((key) => key.split('\0')[1])).toEqual([
      'co/refs/base.md',
    ]);
    await writeFile('promptscript.lock', JSON.stringify(lockfile));
    clearOutput();
    await compileCommand({ force: true });
    expect(process.exitCode).toBe(1);
    expect(printed()).toContain('"co/refs/base.md" has no integrity hash in lockfile');
  });

  it('should lock and compile a list which has only a path of the project', async () => {
    await writeFile(
      '.promptscript/project.prs',
      `${NEW}@use @x/co/base@1.0.0\n@override skills.s.references { ["./refs/own.md"] }\n`
    );

    await lock();
    await compile();

    expect((await readLockfile()).references ?? {}).toEqual({});
  });
});

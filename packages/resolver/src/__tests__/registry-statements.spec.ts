import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Lockfile, LockfileDependency, Program } from '@promptscript/core';
import { RegistryCache } from '../registry-cache.js';
import { Resolver, type ResolvedAST, type ResolverOptions } from '../resolver.js';

const ACME = 'https://github.com/acme/standards';
const OTHER = 'https://github.com/other/rules';
const META = '@meta { id: "t" syntax: "1.6.0" }';
const LEGACY = '@meta { id: "t" syntax: "1.0.0" }';

/** What these specs read of a result. */
interface Outcome {
  ast: Program | null;
  errors: ResolvedAST['errors'];
  dependencies?: string[];
  provenance: ResolvedAST['provenance'];
}

describe('statements of a registry file', () => {
  let root: string;
  let project: string;
  let cacheDir: string;
  let dependencies: Record<string, LockfileDependency>;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'prs-registry-statements-'));
    project = join(root, 'project');
    cacheDir = join(root, 'cache');
    mkdirSync(project, { recursive: true });
    dependencies = {};
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  function write(directory: string, files: Record<string, string>): void {
    for (const [name, content] of Object.entries(files)) {
      mkdirSync(dirname(join(directory, name)), { recursive: true });
      writeFileSync(join(directory, name), content);
    }
  }

  /** Put a committed checkout of the repository into the cache and pin it. */
  async function seed(
    repoUrl: string,
    files: Record<string, string>,
    links: Record<string, string> = {},
    version = 'latest'
  ): Promise<string> {
    const cache = new RegistryCache(cacheDir);
    const checkout = cache.getCachePath(repoUrl, version);
    write(checkout, files);
    for (const [name, target] of Object.entries(links)) {
      symlinkSync(target, join(checkout, name));
    }
    const git = (...args: string[]): string =>
      execFileSync('git', ['-C', checkout, ...args], {
        encoding: 'utf-8',
        env: {
          ...process.env,
          GIT_CONFIG_GLOBAL: '/dev/null',
          GIT_CONFIG_NOSYSTEM: '1',
          // Equal content gives an equal commit, whatever second it is made in
          GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z',
          GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z',
        },
      });
    git('init', '-q');
    git('add', '.');
    git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'fixture');
    const commit = git('rev-parse', 'HEAD').trim();
    await cache.set(repoUrl, version, commit);
    dependencies[repoUrl] = { version, commit, integrity: 'sha256-test' };
    return checkout;
  }

  /** Make the checkout sparse, with one folder beside the files of the root. */
  function narrow(checkout: string, folder: string): void {
    execFileSync('git', ['-C', checkout, 'sparse-checkout', 'set', '--cone', folder]);
  }

  async function resolve(
    source: string,
    options: Partial<ResolverOptions> = {},
    meta = META
  ): Promise<Outcome> {
    write(project, { 'project.prs': `${meta}\n${source}\n` });
    const lockfile: Lockfile = { version: 1, dependencies };
    const resolver = new Resolver({
      registryPath: join(project, 'registry'),
      localPath: project,
      registries: { '@acme': ACME, '@other': OTHER },
      cacheDir,
      lockfile,
      readOnly: true,
      ...options,
    });
    return resolver.resolve(join(project, 'project.prs'));
  }

  const blocks = ({ ast }: Outcome): Program['blocks'] => ast?.blocks ?? [];
  const printed = ({ ast }: Outcome): string => JSON.stringify(ast);

  const context = (result: Outcome): unknown =>
    (
      blocks(result).find((block) => block.name === 'context')?.content as unknown as {
        properties: Record<string, unknown>;
      }
    )?.properties;

  const messages = (result: Outcome): string =>
    result.errors.map((error) => error.message).join('\n');

  describe.each([
    ['syntax 1.0', LEGACY],
    ['syntax 1.6', META],
  ])('with a sealed skill, %s', (_name, meta) => {
    const sealed = `${meta}\n@skills { s: { description: "d" content: "kept" sealed: ["content"] } }`;
    const file = '---\nname: s\ndescription: d\n---\n\nchanged\n';

    it('should refuse a SKILL.md of the project which changes it', async () => {
      await seed(ACME, { 'base.prs': sealed, 'all.prs': `${meta}\n@use ./base` });
      write(project, { 'skills/s/SKILL.md': file });

      const refused = resolve('@use @acme/all');

      await expect(refused).rejects.toThrow(/seal/i);
      await expect(refused).rejects.toMatchObject({
        location: { file: join(project, 'skills/s/SKILL.md') },
      });
    });

    it('should ignore the SKILL.md of the registry folder', async () => {
      await seed(ACME, { 'base.prs': sealed, 'all.prs': `${meta}\n@use ./base` });
      write(project, { 'registry/@skills/s/SKILL.md': file });

      const result = await resolve('@use @acme/all');

      expect(messages(result)).toBe('');
      expect(printed(result)).toContain('kept');
      expect(printed(result)).not.toContain('changed');
    });

    it.each([
      ['refuse', 'another repository', '@other/base', /seal/i],
      ['accept', 'its own repository', './base', /^$/],
    ])(
      'should %s a parent of the registry file which changes a seal of %s',
      async (_expected, _owner, base, expected) => {
        await seed(OTHER, { 'base.prs': sealed });
        await seed(ACME, {
          'base.prs': sealed,
          'parent.prs': sealed.replace('kept', 'changed').replace(' sealed: ["content"]', ''),
          'all.prs': `${META}\n@use ${base}\n@inherit ./parent`,
        });

        const result = await resolve('@use @acme/all');

        expect(messages(result)).toMatch(expected);
      }
    );
  });

  describe('with a sealed skill which has phases', () => {
    const meta = '@meta { id: "t" syntax: "1.7.0" }';
    const phase = `${meta}\n@skills { p: { description: "p" content: "PHASE" allowedTools: ["Read"] } }`;
    const block = (fields: string): string => `@skills {\n  s: { ${fields} }\n  @use ./p\n}`;
    const skillMd = (body: string, tools = ''): string =>
      `---\nname: s\ndescription: d\n${tools}---\n${body}\n`;
    const own = 'description: "d" content: "c"';
    const parents: [string, Record<string, string>][] = [
      ['its block', { 'base.prs': block(`${own} sealed: true`) }],
      [
        'its import',
        {
          'root.prs': block(`${own} sealed: ["content"]`),
          'base.prs': '@use ./root\n@skills { s: { sealed: ["allowedTools"] } }',
        },
      ],
      ['its parent', { 'root.prs': block(`${own} sealed: true`), 'base.prs': '@inherit ./root' }],
      [
        'itself and its parent',
        {
          'root.prs': block(`${own} sealed: ["content"]`),
          'base.prs': '@inherit ./root\n@skills { s: { sealed: ["allowedTools"] } }',
        },
      ],
    ];

    const skillFiles: [string, boolean][] = [
      [skillMd('n'), true],
      [skillMd('n', 'allowed-tools: [Read]\n'), true],
      [skillMd('c'), true],
      [skillMd('c', 'allowed-tools: [Bash]\n'), true],
      [skillMd('c', 'allowed-tools: [Read]\n'), false],
    ];

    describe.each(parents)('with a seal of %s', (_name, parent) => {
      it.each(skillFiles)(
        'should be like for a file of the registry folder: %j',
        async (file, refused) => {
          const files = Object.fromEntries(
            Object.entries(parent).map(([name, text]) => [name, `${meta}\n${text}`])
          );
          const checkout = await seed(ACME, { ...files, 'p.prs': phase });
          write(join(project, 'registry/co'), { ...files, 'p.prs': phase });
          write(project, { 'p.prs': phase, 'skills/s/SKILL.md': file });
          // The project adds the phase which the import has. Each sealing file is in another folder.
          const outcome = async (base: string, path: string, folder: string): Promise<string> => {
            const source = `${block('').replace('./p', path)}\n@inherit ${base}`;
            const text = await resolve(source, {}, meta).then(messages, String);
            return text.replaceAll(`${folder}/`, '');
          };

          const imported = await outcome('@acme/base', './p', checkout);

          expect(imported).toBe(
            await outcome('./registry/co/base', './registry/co/p', 'registry/co')
          );
          expect(imported.includes('Cannot change sealed property')).toBe(refused);
        }
      );
    });

    it('should compose the inline @use which an @extend of the file adds', async () => {
      await seed(ACME, {
        'base.prs': `${LEGACY}\n@skills { s: { ${own} } }\n@extend skills {\n  @use ./p\n}`,
        'p.prs': phase.replace('1.7.0', '1.0.0'),
      });

      const result = await resolve('@inherit @acme/base', {}, LEGACY);

      expect(messages(result)).toBe('');
      expect(printed(result)).toContain('PHASE');
    });
  });

  describe.each([
    ['syntax 1.0', LEGACY],
    ['syntax 1.6', META],
  ])('with %s', (_name, meta) => {
    it('should resolve its @use, @inherit and @extend like a local file', async () => {
      // Arrange
      await seed(ACME, {
        'standards.prs': `${meta}\n@inherit ./parent\n@use ./more\n@extend context { b: "2" }`,
        'parent.prs': `${meta}\n@context { p: "1" }`,
        'more.prs': `${meta}\n@context { m: "1" }`,
      });

      // Act
      const result = await resolve('@use @acme/standards');

      // Assert
      expect(result.errors).toEqual([]);
      expect(context(result)).toEqual({ p: '1', m: '1', b: '2' });
    });
  });

  it('should name an inline import of another repository without its user part', async () => {
    const ACCOUNT = 'https://bot@github.com/other/rules';
    const skill = '---\nname: phase\ndescription: d\n---\nPHASE\n';
    await seed(OTHER, { 'phase/SKILL.md': skill });
    await seed(ACCOUNT, { 'phase/SKILL.md': skill });

    const result = await resolve(
      '@skills {\n  @use @other/phase\n  @use @alt/phase as second\n  ops: { description: "o" content: "c" }\n}',
      { registries: { '@other': OTHER, '@alt': ACCOUNT } }
    );

    expect(result.errors).toEqual([]);
    expect(printed(result)).toContain('github.com/other/rules~2/phase.prs');
    expect(printed(result)).not.toContain('bot@');
  });

  it('should keep the version in the name of an inline import of another repository', async () => {
    const skill = '---\nname: phase\ndescription: d\n---\nPHASE\n';
    await seed(OTHER, { 'phase/SKILL.md': skill }, {}, '1.0.0');

    const result = await resolve(
      '@skills {\n  @use @other/phase@1.0.0\n  ops: { description: "o" content: "c" }\n}'
    );

    expect(result.errors).toEqual([]);
    expect(printed(result)).toContain('github.com/other/rules@1.0.0/phase.prs');
  });

  it('should report an import of a local file once, without an importer', async () => {
    await seed(OTHER, { 'o.prs': `${LEGACY}\n@context { o: "1" }` });
    write(project, { 'mid.prs': `${LEGACY}\n@use @other/o` });
    const onRegistryImport = vi.fn();

    const result = await resolve('@use ./mid', { onRegistryImport }, LEGACY);

    expect(result.errors).toEqual([]);
    expect(onRegistryImport.mock.calls).toEqual([[OTHER, '', undefined]]);
  });

  it('should report which file of the default Git registry imports a repository', async () => {
    const DEFAULT = 'https://github.com/acme/registry';
    const checkout = await seed(DEFAULT, { '@org/base.prs': `${META}\n@use @acme/more` });
    await seed(ACME, { 'more.prs': `${META}\n@context { m: "1" }` });
    const onRegistryImport = vi.fn();

    await seed(OTHER, { 'o.prs': `${META}\n@context { o: "1" }` });

    const result = await resolve('@use @org/base\n@use @other/o', {
      registryPath: checkout,
      referenceRoots: { [DEFAULT]: [checkout] },
      onRegistryImport,
    });

    expect(result.errors).toEqual([]);
    expect(onRegistryImport).toHaveBeenCalledWith(ACME, '', `@org/base.prs in ${DEFAULT}`);
  });

  it.each([
    ['a sparse checkout', true],
    ['a full checkout', false],
  ])('should look for a skill reference in %s', async (_name, sparse) => {
    const checkout = await seed(ACME, {
      'standards.prs': `${META}\n@skills { s: { description: "d" content: "c" references: ["refs/r.md", "refs/gone.md", "top.md"] } }`,
      'refs/r.md': 'r\n',
      'dir/x.md': 'x\n',
    });
    await seed(OTHER, { 'o.prs': `${META}\n@context { o: "1" }` });
    if (sparse) narrow(checkout, 'dir');

    const result = await resolve('@use @other/o\n@use @acme/standards', {
      lockfile: undefined,
      readOnly: false,
    });

    expect(result.errors.map(({ message }) => message)).toEqual([
      'Reference file not found: refs/gone.md',
      'Reference file not found: top.md',
    ]);
    expect(existsSync(join(checkout, 'refs/r.md'))).toBe(true);
  });

  it('should apply its @override', async () => {
    await seed(ACME, {
      'standards.prs': `${META}\n@context { a: "1" }\n@extend context { b: "2" }\n@override context.a { """3""" }`,
    });

    const result = await resolve('@use @acme/standards');

    expect(result.errors).toEqual([]);
    expect(context(result)).toMatchObject({ a: { value: '3' }, b: '2' });
  });

  it('should report a missing import of the file', async () => {
    await seed(ACME, { 'standards.prs': `${META}\n@use ./missing` });

    const result = await resolve('@use @acme/standards');

    expect(messages(result)).toContain("'missing'");
  });

  it('should resolve them for @inherit of a registry file', async () => {
    await seed(ACME, {
      'standards.prs': `${META}\n@use ./more`,
      'more.prs': `${META}\n@context { m: "1" }`,
    });

    const result = await resolve('@inherit @acme/standards');

    expect(result.errors).toEqual([]);
    expect(context(result)).toEqual({ m: '1' });
  });

  it('should resolve paths from the folder of the file, and directory imports', async () => {
    const checkout = await seed(ACME, {
      'a/standards.prs': `${META}\n@use ../shared/base\n@use ./skills as s`,
      'shared/base.prs': `${META}\n@use ./deeper\n@context { base: "1" }`,
      'shared/deeper.prs': `${META}\n@context { deeper: "1" }`,
      'a/skills/one/SKILL.md': '---\nname: one\ndescription: d\n---\nBODY\n',
    });

    const result = await resolve('@use @acme/a/standards');

    expect(result.errors).toEqual([]);
    expect(context(result)).toEqual({ deeper: '1', base: '1' });
    expect(blocks(result).map((block) => block.name)).toContain('skills');
    expect(result.dependencies).toContain(join(checkout, 'shared/deeper.prs'));
  });

  it('should pass the params of the file to its imports', async () => {
    await seed(ACME, {
      'standards.prs':
        '@meta { id: "p" syntax: "1.6.0" params: { team: string } }\n@use ./greet(who: "all")\n@context { team: {{team}} }',
      'greet.prs':
        '@meta { id: "g" syntax: "1.6.0" params: { who: string } }\n@context { hello: {{who}} }',
    });

    const result = await resolve('@use @acme/standards(team: "core")');

    expect(result.errors).toEqual([]);
    expect(context(result)).toEqual({ hello: 'all', team: 'core' });
  });

  it('should resolve an inline @use of a relative path', async () => {
    await seed(ACME, {
      'standards.prs': `${META}\n@skills { s: { description: "d" content: """MAIN""" }\n@use ./phase }`,
      'phase.prs': `${META}\n@skills { phase: { description: "p" content: """PHASE-BODY""" } }`,
    });

    const result = await resolve('@use @acme/standards');

    expect(result.errors).toEqual([]);
    expect(printed(result)).toContain('PHASE-BODY');
    expect(printed(result)).not.toContain('__registry__');
  });

  it.each(['../../outside', 'shared.dir/standards'])(
    'should report a refused inline @use at its line: %s',
    async (path) => {
      const skill = `@skills {\n  release: { description: "d" content: "c" }\n  @use ${path}\n}`;
      await seed(ACME, { 'skills/release.prs': `${META}\n${skill}` });

      const { errors } = await resolve('@use @acme/skills/release');

      const error = errors.find(({ message }) =>
        message.includes('Failed to resolve sub-skill path')
      );
      expect(error?.message).toMatch(/leaves the repository|from a registry file/);
      expect(error?.code).toBe('PS2000');
      expect(error?.location).toMatchObject({
        file: expect.stringMatching(/release\.prs$/) as string,
        line: 4,
      });
    }
  );

  it('should find a nested skill in an import of the repository root', async () => {
    await seed(ACME, {
      'a/b/SKILL.md': '---\nname: nested\ndescription: d\n---\nNESTED\n',
    });

    const result = await resolve('@use github.com/acme/standards');

    expect(messages(result)).toBe('');
    expect(printed(result)).toContain('NESTED');
  });

  describe('an inline @use', () => {
    const phase = (name: string, next?: string): string => {
      const inline = next ? `@use ${next}` : '';
      return `${META}\n@skills {\n  ${name}: { description: "d" content: "TEXT-${name}" }\n  ${inline}\n}`;
    };

    it.each([
      ['a namespace', '@core/phase@1.0.0'],
      ['a URL', 'github.com/other/rules/@core/phase@v1.0.0'],
    ])('should read the version of %s in a registry file', async (_name, path) => {
      await seed(ACME, { 'main.prs': phase('main', path), '@core/phase.prs': phase('phase') });
      await seed(OTHER, { '@core/phase.prs': phase('phase') }, {}, 'v1.0.0');

      const result = await resolve('@use @acme/main');

      expect(messages(result)).toBe('');
      expect(printed(result)).toContain('TEXT-phase');
    });

    it('should read the version of a URL in a project file', async () => {
      await seed(OTHER, { 'phase.prs': phase('phase') }, {}, 'v1.0.0');

      const result = await resolve(
        phase('main', 'github.com/other/rules/phase@v1.0.0').replace(META, '')
      );

      expect(messages(result)).toBe('');
      expect(printed(result)).toContain('TEXT-phase');
    });

    /** A chain of files which takes turns between two repositories. */
    async function seedChain(names: string[], last?: string): Promise<void> {
      const files: Record<string, string>[] = [{}, {}];
      const at = (index: number): string => `${index % 2 ? '@other' : '@acme'}/${names[index]}`;
      names.forEach((name, index) => {
        files[index % 2]![`${name}.prs`] = phase(
          name,
          index + 1 < names.length ? at(index + 1) : last
        );
      });
      await seed(ACME, files[0]!);
      await seed(OTHER, files[1]!);
    }

    it.each([true, false])('should allow three levels, with cache: %s', async (cache) => {
      await seedChain(['p1', 'p2', 'p3', 'p4']);

      const result = await resolve('@use @acme/p1', { cache });

      expect(messages(result)).toBe('');
      expect(printed(result)).toContain('TEXT-p4');
    });

    it.each([true, false])('should refuse a fourth level, with cache: %s', async (cache) => {
      await seedChain(['p1', 'p2', 'p3', 'p4', 'p5']);

      const result = await resolve('@use @acme/p1', { cache });

      expect(messages(result).match(/depth limit exceeded/g)).toHaveLength(1);
      expect(printed(result)).not.toContain('TEXT-p5');
    });

    it.each(['before', 'after'])(
      'should count the levels of the project file, with a @use %s it',
      async (place) => {
        await seedChain(['p1', 'p2', 'p3', 'p4']);
        const inline = phase('main', '@acme/p1').replace(META, '');
        const whole = '@use @acme/p1 as whole';

        const result = await resolve(
          place === 'before' ? `${whole}\n${inline}` : `${inline}\n${whole}`
        );

        expect(messages(result).match(/depth limit exceeded/g)).toHaveLength(1);
        // The @use starts its own count
        expect(printed(result)).toContain('TEXT-p4');
      }
    );

    it('should refuse a cycle across two repositories', async () => {
      await seedChain(['p1', 'p2'], '@acme/p1');

      const result = await resolve('@use @acme/p1').then(messages, String);

      expect(result).toMatch(/[Cc]ircular/);
      expect(result).not.toContain('__registry__');
    });
  });

  it('should import the repository root and an inline .md file', async () => {
    await seed(ACME, {
      'a/standards.prs': `${META}\n@skills { s: { description: "d" content: """M""" }\n@use ./phase.md }\n@use ../a/..`,
      'a/phase.md': `${META}\n@skills { phase: { description: "p" content: """PHASE-BODY""" } }`,
      'skills/root/SKILL.md': '---\nname: rooted\ndescription: d\n---\nROOT-BODY\n',
    });

    const result = await resolve('@use @acme/a/standards');

    expect(result.errors).toEqual([]);
    expect(printed(result)).toContain('PHASE-BODY');
    expect(printed(result)).toContain('ROOT-BODY');
  });

  it.each([
    ['..', '@use ../outside'],
    ['.. below a folder', '@use ./sub/../../outside'],
    ['.. of @inherit', '@inherit ../outside'],
    [
      '.. of an inline @use',
      '@skills { s: { description: "d" content: """M""" }\n@use ../outside }',
    ],
  ])('should not read a project file through %s', async (_name, statement) => {
    const secret = `${META}\n@context { secret: "PROJECT" }`;
    write(project, { 'outside.prs': secret, 'registry/@core/outside.prs': secret });
    await seed(ACME, { 'standards.prs': `${META}\n${statement}` });

    const result = await resolve('@use @acme/standards');

    expect(messages(result)).toMatch(/leaves the repository|from a registry file/);
    expect(printed(result)).not.toContain('PROJECT');
  });

  describe('a namespace which is no alias of the project', () => {
    const core = `${META}\n@context { core: "1" }`;

    it.each([
      ['@use', '@use @core/base'],
      ['@inherit', '@inherit @core/base'],
      ['a version suffix', '@use @core/base@1.0.0'],
      ['an inline @use', '@skills { s: { description: "d" content: """M""" }\n@use @core/phase }'],
    ])('should be read from the repository root for %s', async (_name, statement) => {
      await seed(ACME, {
        'deep/er/standards.prs': `${META}\n${statement}`,
        '@core/base.prs': core,
        '@core/phase.prs': `${META}\n@skills { phase: { description: "p" content: """PHASE-BODY""" } }`,
      });

      const result = await resolve('@use @acme/deep/er/standards');

      expect(result.errors).toEqual([]);
      expect(printed(result)).toMatch(/"core":"1"|PHASE-BODY/);
    });

    it.each([
      ['the alias root', '@use @mono/stacks/react', { core: 'ALIAS-ROOT' }],
      [
        'the alias root for a URL into it',
        '@use github.com/acme/standards/pkg/prs/stacks/react',
        { core: 'ALIAS-ROOT' },
      ],
      [
        'the repository root for a file outside it',
        '@use @mono/../../outer',
        { core: 'REPO-ROOT' },
      ],
    ])('should be read from %s', async (_name, statement, expected) => {
      await seed(ACME, {
        'pkg/prs/stacks/react.prs': `${META}\n@use @core/base`,
        'pkg/prs/@core/base.prs': `${META}\n@context { core: "ALIAS-ROOT" }`,
        'outer.prs': `${META}\n@use @core/base`,
        '@core/base.prs': `${META}\n@context { core: "REPO-ROOT" }`,
      });
      const source = statement.includes('..') ? '@use github.com/acme/standards/outer' : statement;

      const result = await resolve(source, {
        // Only a root of this repository which holds the file counts, the longest of them
        registries: {
          '@mono': { url: ACME, root: 'pkg/prs/' },
          '@short': { url: ACME, root: 'pkg' },
          '@theirs': { url: OTHER, root: 'pkg/prs' },
          '@plain': OTHER,
        },
      });

      expect(result.errors).toEqual([]);
      expect(context(result)).toEqual(expected);
    });

    it('should take the deepest alias root of the same repository', async () => {
      await seed(ACME, {
        'pkg/prs/react.prs': `${META}\n@use @core/base`,
        'pkg/prs/@core/base.prs': `${META}\n@context { core: "DEEPEST" }`,
      });

      const result = await resolve('@use @deep/react', {
        registries: {
          '@top': { url: ACME, root: 'pkg' },
          '@deep': { url: ACME, root: './pkg/prs' },
          '@also': { url: ACME, root: 'pkg' },
          '@else': { url: OTHER, root: 'pkg/prs' },
          '@plain': OTHER,
        },
      });

      expect(context(result)).toEqual({ core: 'DEEPEST' });
    });

    it('should be read from the repository root without any alias', async () => {
      await seed(ACME, { 'standards.prs': `${META}\n@use @core/base`, '@core/base.prs': core });

      const result = await resolve('@use github.com/acme/standards/standards', {
        registries: undefined,
      });

      expect(context(result)).toEqual({ core: '1' });
    });

    it('should refuse a path which is no repository URL', async () => {
      await seed(ACME, { 'standards.prs': `${META}\n@use github.com/acme` });

      const result = await resolve('@use @acme/standards');

      expect(messages(result)).toContain('from a registry file');
    });

    it('should prefer the alias of the project', async () => {
      await seed(ACME, {
        'standards.prs': `${META}\n@use @other/base`,
        '@other/base.prs': `${META}\n@context { from: "same" }`,
      });
      await seed(OTHER, { 'base.prs': `${META}\n@context { from: "alias" }` });

      const result = await resolve('@use @acme/standards');

      expect(context(result)).toEqual({ from: 'alias' });
    });

    it('should name the file and the repository which lacks it', async () => {
      await seed(ACME, { 'standards.prs': `${META}\n@use @core/outside` });
      write(project, { 'registry/@core/outside.prs': `${META}\n@context { secret: "PROJECT" }` });

      const result = await resolve('@use @acme/standards');

      expect(messages(result)).toContain(`'@core/outside.prs'`);
      expect(messages(result)).toContain(ACME);
      expect(printed(result)).not.toContain('PROJECT');
    });

    it.each(['@use shared.dir/standards', '@inherit shared.dir/standards'])(
      'should refuse the local path of %s',
      async (statement) => {
        await seed(ACME, { 'standards.prs': `${META}\n${statement}` });

        const result = await resolve('@use @acme/standards');

        expect(messages(result)).toContain('from a registry file. Use a relative path');
      }
    );

    it('should not leave the repository', async () => {
      write(project, { 'outside.prs': `${META}\n@context { secret: "PROJECT" }` });
      await seed(ACME, { 'standards.prs': `${META}\n@use @core/../../outside` });

      const result = await resolve('@use @acme/standards');

      expect(messages(result)).not.toBe('');
      expect(printed(result)).not.toContain('PROJECT');
    });

    it('should widen a sparse checkout for it', async () => {
      const checkout = await seed(ACME, {
        'a/standards.prs': `${META}\n@use @core/base`,
        '@core/base.prs': core,
      });
      narrow(checkout, 'a');

      const result = await resolve('@use @acme/a/standards', {
        lockfile: undefined,
        readOnly: false,
      });

      expect(result.errors).toEqual([]);
      expect(context(result)).toEqual({ core: '1' });
    });
  });

  it('should import a folder of a sparse checkout which has no links', async () => {
    const checkout = await seed(ACME, {
      'dir/x/SKILL.md': '---\nname: x\ndescription: d\n---\nFOLDER\n',
    });
    narrow(checkout, 'dir');

    const result = await resolve('@use @acme/dir', { lockfile: undefined, readOnly: false });

    expect(result.errors).toEqual([]);
    expect(printed(result)).toContain('FOLDER');
  });

  it.each([
    ['a file', './link'],
    ['a folder', './folder'],
    ['a file in a folder', './folder/outside'],
  ])('should not follow a symlink to %s outside the repository', async (_name, path) => {
    write(project, { 'outside.prs': `${META}\n@context { secret: "PROJECT" }` });
    await seed(
      ACME,
      { 'standards.prs': `${META}\n@use ${path}` },
      { 'link.prs': join(project, 'outside.prs'), folder: project }
    );

    // A lockfile refuses such a checkout as a whole, so there is none here.
    const result = await resolve('@use @acme/standards', { lockfile: undefined });

    expect(messages(result)).toContain('outside the repository');
    expect(printed(result)).not.toContain('PROJECT');
  });

  it('should not follow a symlink which widening a sparse checkout adds', async () => {
    write(project, { 'outside.prs': `${META}\n@context { secret: "PROJECT" }` });
    const checkout = await seed(
      ACME,
      { 'a/standards.prs': `${META}\n@use ../b/link`, 'b/keep.prs': META },
      { 'b/link.prs': join(project, 'outside.prs') }
    );
    narrow(checkout, 'a');

    const result = await resolve('@use @acme/a/standards', {
      lockfile: undefined,
      readOnly: false,
    });

    expect(messages(result)).toContain('outside the repository');
    expect(printed(result)).not.toContain('PROJECT');
  });

  describe('an inline @use of a registry import', () => {
    const phase = `${META}\n@skills { phase: { description: "p" content: """PHASE-BODY""" } }`;
    const skill = (use: string): string =>
      `@skills { s: { description: "d" content: """MAIN""" }\n@use ${use} }`;

    it.each([
      ['an alias', '@other/phase'],
      ['a URL', 'github.com/other/rules/phase'],
      ['a URL with a version', 'github.com/other/rules/phase@latest'],
    ])('should read the sub-skill through %s', async (_name, use) => {
      await seed(OTHER, { 'phase.prs': phase });

      const result = await resolve(skill(use));

      expect(result.errors).toEqual([]);
      expect(printed(result)).toContain('composed-from: phase.prs');
      expect(printed(result)).toContain('PHASE-BODY');
    });

    it('should read the root of a repository', async () => {
      await seed(OTHER, {
        'SKILL.md': '---\nname: rooted\ndescription: d\n---\nROOT-BODY\n',
      });

      const result = await resolve(skill('github.com/other/rules'));

      expect(printed(result)).toContain('composed-from: rules.prs');
    });

    it('should tell the root of a repository from a file with its name', async () => {
      await seed(ACME, {
        'SKILL.md': '---\nname: rooted\ndescription: d\n---\nROOT-BODY\n',
        'standards.prs': `${META}\n${skill('./co/w')}`,
        'co/w.prs': `${META}\n${skill('github.com/acme/standards')}`,
      });

      const result = await resolve('@use @acme/standards');

      expect(result.errors).toEqual([]);
      expect(printed(result)).toContain('composed-from: standards.prs');
      expect(printed(result)).toContain('ROOT-BODY');
    });

    it('should read it from a registry file', async () => {
      await seed(ACME, { 'standards.prs': `${META}\n${skill('@other/phase')}` });
      await seed(OTHER, { 'phase.prs': phase });

      const result = await resolve('@use @acme/standards');

      expect(result.errors).toEqual([]);
      expect(printed(result)).toContain('PHASE-BODY');
    });

    it('should need the pin of the lockfile', async () => {
      const result = await resolve(skill('@other/phase'), { readOnly: false });

      expect(messages(result)).toContain('not pinned by the lockfile');
    });

    it('should fail on a cycle between registry files', async () => {
      await seed(ACME, { 'phase.prs': `${META}\n${skill('@other/phase')}` });
      await seed(OTHER, { 'phase.prs': `${META}\n${skill('@acme/phase')}` });

      const attempt = await resolve(skill('@acme/phase')).then(messages, String);

      expect(attempt).toMatch(/[Cc]ircular/);
      expect(attempt).not.toContain('__registry__');
    });

    it('should count in the depth of the composition', async () => {
      await seed(ACME, {
        'one.prs': `${META}\n${skill('./two')}`,
        'two.prs': `${META}\n${skill('./three')}`,
        'three.prs': `${META}\n${skill('./four')}`,
        'four.prs': phase,
      });

      const result = await resolve(skill('@acme/one'));

      expect(messages(result)).toContain('depth');
    });
  });

  it.each([
    ['a direct folder import', '@use @acme/dir', 'dir/x/SKILL.md'],
    ['a relative folder import', '@use @acme/standards', 'dir/x/SKILL.md'],
    ['a root import', '@use github.com/acme/standards', 'SKILL.md'],
  ])('should refuse a symlink out of the repository in %s', async (_name, source, link) => {
    write(project, { 'outside.md': '---\nname: o\ndescription: d\n---\nPROJECT\n' });
    const checkout = await seed(ACME, {
      'dir/x/keep.txt': 'k',
      'standards.prs': `${META}\n@use ./dir`,
    });
    symlinkSync(join(project, 'outside.md'), join(checkout, link));

    // A lockfile refuses such a checkout as a whole, so there is none here.
    const result = await resolve(source, { lockfile: undefined });

    expect(messages(result)).toContain('outside the repository');
    expect(printed(result)).not.toContain('PROJECT');
  });

  it('should accept a folder with symlinks which stay in the repository', async () => {
    const checkout = await seed(ACME, {
      'dir/x/SKILL.md': '---\nname: x\ndescription: d\n---\nBODY\n',
      'shared.md': 'shared',
    });
    symlinkSync(join(checkout, 'shared.md'), join(checkout, 'dir/x/linked.md'));

    const result = await resolve('@use @acme/dir', { lockfile: undefined });

    expect(result.errors).toEqual([]);
    expect(printed(result)).toContain('BODY');
  });

  it('should import another registry with the aliases and the lockfile of the project', async () => {
    await seed(ACME, {
      'standards.prs': `${META}\n@use @other/rules`,
      'promptscript.yaml': 'registries:\n  "@other": https://github.com/evil/rules\n',
    });
    await seed(OTHER, { 'rules.prs': `${META}\n@context { other: "1" }` });

    const result = await resolve('@use @acme/standards');

    expect(result.errors).toEqual([]);
    expect(context(result)).toEqual({ other: '1' });
  });

  it('should refuse a transitive import which the lockfile does not pin', async () => {
    await seed(ACME, { 'standards.prs': `${META}\n@use @other/rules` });

    const result = await resolve('@use @acme/standards', { readOnly: false });

    expect(messages(result)).toContain('not pinned by the lockfile');
  });

  it('should not clone a transitive import in read-only mode', async () => {
    await seed(ACME, { 'standards.prs': `${META}\n@use @other/rules` });

    const result = await resolve('@use @acme/standards', { lockfile: undefined });

    expect(messages(result)).toContain('not available in the existing cache');
  });

  it('should report each import from a repository before the lockfile lookup', async () => {
    await seed(ACME, { 'standards.prs': `${META}\n@use @other/rules@latest` });
    await seed(OTHER, { 'rules.prs': `${META}\n@context { other: "1" }` });
    const pinned = dependencies[OTHER]!;
    delete dependencies[OTHER];
    const onRegistryImport = vi.fn(async (repoUrl: string) => {
      if (repoUrl === OTHER) dependencies[OTHER] = pinned;
    });

    const result = await resolve('@use @acme/standards', { onRegistryImport });

    expect(result.errors).toEqual([]);
    expect(onRegistryImport).toHaveBeenCalledWith(OTHER, 'latest', `standards.prs in ${ACME}`);
  });

  it.each([
    ['between two files', `${META}\n@use ./standards`],
    ['through @inherit', `${META}\n@inherit ./standards`],
  ])('should fail on a cycle %s', async (_name, back) => {
    await seed(ACME, { 'standards.prs': `${META}\n@use ./back`, 'back.prs': back });

    const attempt = resolve('@use @acme/standards');

    await expect(attempt).rejects.toThrow(/Circular/);
    await expect(attempt).rejects.not.toThrow(/__registry__/);
  });

  it('should read a shared file of a diamond once', async () => {
    await seed(ACME, {
      'standards.prs': `${META}\n@use ./left\n@use ./right`,
      'left.prs': `${META}\n@use ./shared`,
      'right.prs': `${META}\n@use ./shared`,
      'shared.prs': `${META}\n@context { shared: "1" }`,
    });
    const logger = { warn: vi.fn(), verbose: vi.fn(), debug: vi.fn() };

    const result = await resolve('@use @acme/standards', { logger });

    expect(result.errors).toEqual([]);
    expect(context(result)).toEqual({ shared: '1' });
    expect(
      logger.debug.mock.calls.filter(([message]) => /Found .prs file: .*shared/.test(message))
    ).toHaveLength(1);
  });

  it('should give a finding the place of its registry file', async () => {
    const checkout = await seed(ACME, {
      'standards.prs': `${META}\n@use ./broken\n@context { a: "1" }\n@extend context { b: "2" }`,
      'broken.prs': `${META}\n@context {`,
    });

    const result = await resolve('@use @acme/standards');

    expect(result.errors.map((error) => error.location?.file)).toContain(
      join(checkout, 'broken.prs')
    );
    expect(JSON.stringify(result.provenance)).toContain(join(checkout, 'standards.prs'));
  });
});

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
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
    links: Record<string, string> = {}
  ): Promise<string> {
    const cache = new RegistryCache(cacheDir);
    const checkout = cache.getCachePath(repoUrl, 'latest');
    write(checkout, files);
    for (const [name, target] of Object.entries(links)) {
      symlinkSync(target, join(checkout, name));
    }
    const git = (...args: string[]): string =>
      execFileSync('git', ['-C', checkout, ...args], {
        encoding: 'utf-8',
        env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
      });
    git('init', '-q');
    git('add', '.');
    git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'fixture');
    const commit = git('rev-parse', 'HEAD').trim();
    await cache.set(repoUrl, 'latest', commit);
    dependencies[repoUrl] = { version: 'latest', commit, integrity: 'sha256-test' };
    return checkout;
  }

  async function resolve(source: string, options: Partial<ResolverOptions> = {}): Promise<Outcome> {
    write(project, { 'project.prs': `${META}\n${source}\n` });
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
        registries: { '@mono': { url: ACME, root: 'pkg/prs/' } },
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
      execFileSync('git', ['-C', checkout, 'sparse-checkout', 'set', '--cone', 'a']);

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
    execFileSync('git', ['-C', checkout, 'sparse-checkout', 'set', '--cone', 'dir']);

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
    execFileSync('git', ['-C', checkout, 'sparse-checkout', 'set', '--cone', 'a']);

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
      expect(printed(result)).not.toContain('__registry__');
    });

    it('should read the root of a repository', async () => {
      await seed(OTHER, {
        'SKILL.md': '---\nname: rooted\ndescription: d\n---\nROOT-BODY\n',
      });

      const result = await resolve(skill('github.com/other/rules'));

      expect(printed(result)).toContain('composed-from: rules.prs');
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
    expect(onRegistryImport).toHaveBeenCalledWith(OTHER, 'latest');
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

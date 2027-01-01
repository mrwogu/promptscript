import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { noopLogger } from '@promptscript/core';
import { parse } from '@promptscript/parser';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { WrittenImport } from '../import-targets.js';
import { RegistryCache } from '../registry-cache.js';
import { Resolver } from '../resolver.js';
import type { ResolvedAST, ResolverOptions } from '../resolver.js';

const META = '@meta { id: "t" syntax: "1.6.0" }';
const LEGACY = '@meta { id: "t" syntax: "1.5.0" }';
const ACME = 'https://github.com/acme/standards';
const skill = (name: string): string => `---\nname: ${name}\ndescription: d\n---\nText\n`;

describe('the files of imports', () => {
  let root: string;
  let project: string;
  let entry: string;

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'prs-imports-')));
    project = join(root, 'project');
    entry = join(project, 'project.prs');
    write({ 'project/.git/HEAD': 'x' });
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  function write(files: Record<string, string>): void {
    for (const [name, content] of Object.entries(files)) {
      const path = join(root, name);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, content);
    }
  }

  function createResolver(options: Partial<ResolverOptions> = {}): Resolver {
    return new Resolver({
      registryPath: join(root, 'registry'),
      localPath: project,
      projectRoot: project,
      cacheDir: join(root, 'cache'),
      readOnly: true,
      ...options,
    });
  }

  /** The import in a line of a file, with the place which the parser gives it. */
  function importIn(file: string, text: string): WrittenImport {
    const { ast } = parse(text, { filename: file });
    const path = ast?.inherit?.path ?? ast?.uses[0]?.path;
    if (!path) throw new Error(`No import in ${file}`);
    return path;
  }

  /** Resolve an entry with one import and tell where it leads. */
  async function targetIn(
    text: string,
    options: Partial<ResolverOptions> = {}
  ): Promise<string | undefined> {
    writeFileSync(entry, text);
    const result = await createResolver(options).resolve(entry);
    return result.imports?.targetOf(importIn(entry, text));
  }

  describe.each([
    ['1.6.0', META],
    ['1.5.0', LEGACY],
  ])('with syntax %s', (_syntax, meta) => {
    it.each([
      ['a file', '@use ./a', 'project/a.prs'],
      ['a file with its extension', '@use ./a.prs', 'project/a.prs'],
      ['a file with an own @inherit', '@use ./child', 'project/child.prs'],
      ['a parent', '@inherit ./a', 'project/a.prs'],
      ['a Markdown file', '@use ./s.md', 'project/s.md'],
      ['a folder of skills', '@use ./skills-of-us', 'project/skills-of-us'],
      ['a file of the registry', '@use @core/r', 'registry/@core/r.prs'],
    ])('should lead to %s', async (_name, statement, file) => {
      write({
        'project/a.prs': `${meta}\n@context { a: "1" }`,
        'project/child.prs': `${meta}\n@inherit ./a\n`,
        'project/s.md': skill('s'),
        'project/skills-of-us/one/SKILL.md': skill('one'),
        'registry/@core/r.prs': `${meta}\n@context { r: "1" }`,
      });

      const target = await targetIn(`${meta}\n${statement}\n`);

      expect(target).toBe(join(root, file));
    });

    it('should lead from an inline @use of a skill to its file', async () => {
      const text = `${meta}\n@skills {\n  @use ./part\n  s: { description: "d" content: "c" }\n}\n`;
      write({
        'project/part.prs': `${meta}\n@skills { part: { description: "d" content: "c" } }`,
        'project/project.prs': text,
      });
      const loc = { file: entry, line: 3, column: 8 };

      const result = await createResolver().resolve(entry);

      expect(result.errors).toEqual([]);
      expect(result.imports?.targetOf({ raw: './part', loc })).toBe(join(project, 'part.prs'));
    });

    it('should not mix up two inline @use of one block', async () => {
      const part = (name: string): string =>
        `${meta}\n@skills { ${name}: { description: "d" content: "c" } }`;
      write({
        'project/one.prs': part('one'),
        'project/two.prs': part('two'),
        'project/project.prs': `${meta}\n@skills {\n  @use ./one\n  @use ./two\n  s: { description: "d" content: "c" }\n}\n`,
      });

      const { imports } = await createResolver().resolve(entry);

      const targets = ['./one', './two'].map((raw, index) =>
        imports?.targetOf({ raw, loc: { file: entry, line: index + 3, column: 8 } })
      );
      expect(targets).toEqual([join(project, 'one.prs'), join(project, 'two.prs')]);
    });
  });

  it('should lead to a file with a syntax error', async () => {
    write({ 'project/a.prs': `${META}\n@context { a: ` });

    const target = await targetIn(`${META}\n@use ./a\n`);

    expect(target).toBe(join(project, 'a.prs'));
  });

  it('should know the imports of an imported file', async () => {
    const middle = `${META}\n@use ./b\n`;
    write({
      'project/project.prs': `${META}\n@use ./a\n`,
      'project/a.prs': middle,
      'project/b.prs': META,
    });

    const { imports } = await createResolver().resolve(entry);

    expect(imports?.targetOf(importIn(join(project, 'a.prs'), middle))).toBe(
      join(project, 'b.prs')
    );
  });

  it('should lead into the cached copy of a repository', async () => {
    const cache = new RegistryCache(join(root, 'cache'));
    const folder = cache.getCachePath(ACME, 'latest');
    const author = ['-c', 'user.name=t', '-c', 'user.email=t@example.com'];
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'a.prs'), `${META}\n@context { a: "1" }`);
    execFileSync('git', ['-C', folder, 'init', '-q']);
    execFileSync('git', ['-C', folder, 'add', '-A']);
    execFileSync('git', ['-C', folder, ...author, 'commit', '-qm', 't']);
    await cache.set(ACME, 'latest', 'unknown');

    const target = await targetIn(`${META}\n@use @acme/a\n`, { registries: { '@acme': ACME } });

    expect(target).toBe(join(folder, 'a.prs'));
  });

  it('should have no file for a missing one', async () => {
    const target = await targetIn(`${META}\n@use ./missing\n`);

    expect(target).toBeUndefined();
  });

  it('should have no file for a repository which is not in the cache', async () => {
    const target = await targetIn(`${META}\n@use @acme/a\n`, { registries: { '@acme': ACME } });

    expect(target).toBeUndefined();
  });

  it.skipIf(process.platform === 'win32')('should have no file for a refused link', async () => {
    write({ 'outside/a.prs': META });
    symlinkSync(join(root, 'outside/a.prs'), join(project, 'a.prs'));

    const target = await targetIn(`${META}\n@use ./a\n`);

    expect(target).toBeUndefined();
  });

  describe('after a change', () => {
    const text = `${META}\n@use ./a\n`;
    const resolveTwice = async (
      change: (resolver: Resolver) => void
    ): Promise<{ first: ResolvedAST; second: ResolvedAST }> => {
      write({ 'project/project.prs': text, 'project/a.prs': META, 'project/b.prs': META });
      const resolver = createResolver();
      const first = await resolver.resolve(entry);
      change(resolver);
      return { first, second: await resolver.resolve(entry) };
    };

    it('should keep the files of a cached result', async () => {
      const { first, second } = await resolveTwice(() => {});

      expect(second).toBe(first);
      expect(second.imports?.targetOf(importIn(entry, text))).toBe(join(project, 'a.prs'));
    });

    it('should drop the imports which a changed file no longer writes', async () => {
      const { second } = await resolveTwice((resolver) => {
        writeFileSync(entry, `${META}\n@use ./b\n`);
        resolver.invalidate([entry]);
      });

      expect(second.imports?.targetOf(importIn(entry, text))).toBeUndefined();
      expect(second.imports?.targetOf(importIn(entry, `${META}\n@use ./b\n`))).toBe(
        join(project, 'b.prs')
      );
    });

    it.skipIf(process.platform === 'win32').each([true, false])(
      'should drop a file which is refused or gone now, with a cache: %s',
      async (cache) => {
        write({ 'project/project.prs': text, 'project/a.prs': META, 'outside.prs': META });
        const resolver = createResolver({ cache });
        const target = async (): Promise<string | undefined> =>
          (await resolver.resolve(entry)).imports?.targetOf(importIn(entry, text));
        const a = join(project, 'a.prs');
        const targets = [await target()];

        rmSync(a);
        symlinkSync(join(root, 'outside.prs'), a);
        resolver.invalidate([a]);
        targets.push(await target());
        rmSync(a);
        resolver.invalidate([a]);
        targets.push(await target());

        expect(targets).toEqual([a, undefined, undefined]);
      }
    );

    it('should keep the files as long as the result, also when a folder changed', async () => {
      const { first, second } = await resolveTwice((resolver) => resolver.invalidate([project]));

      expect(second).toBe(first);
      expect(second.imports?.targetOf(importIn(entry, text))).toBe(join(project, 'a.prs'));
    });

    it('should drop the files of a file which nobody imports any more', async () => {
      const middle = `${META}\n@use ./b\n`;
      write({ 'project/project.prs': text, 'project/a.prs': middle, 'project/b.prs': META });
      const resolver = createResolver();
      await resolver.resolve(entry);
      write({ 'project/project.prs': META });
      resolver.invalidate([entry, join(project, 'a.prs')]);

      const { imports } = await resolver.resolve(entry);

      expect(imports?.targetOf(importIn(join(project, 'a.prs'), middle))).toBeUndefined();
    });

    it('should have files of their own for each result without a cache', async () => {
      write({ 'project/project.prs': text, 'project/a.prs': META, 'project/b.prs': META });
      const resolver = createResolver({ cache: false });
      const first = await resolver.resolve(entry);
      const other = `${META}\n@use ./b\n`;
      write({ 'project/other.prs': other });

      const second = await resolver.resolve(join(project, 'other.prs'));

      const place = importIn(entry, text);
      expect(first.imports?.targetOf(place)).toBe(join(project, 'a.prs'));
      expect(second.imports?.targetOf(place)).toBeUndefined();
    });

    it('should not get the files of a resolution which started before the change', async () => {
      write({ 'project/project.prs': text, 'project/a.prs': META, 'project/b.prs': META });
      const changed = `${META}\n@use ./b\n`;
      let second: Promise<ResolvedAST> | undefined;
      const verbose = (message: string): void => {
        if (second || message !== `Parsing ${join(project, 'a.prs')}`) return;
        writeFileSync(entry, changed);
        resolver.invalidate([entry]);
        second = resolver.resolve(entry);
      };
      const resolver = createResolver({ logger: { ...noopLogger, verbose } });

      await resolver.resolve(entry);

      const imports = (await second)?.imports;
      expect(imports?.targetOf(importIn(entry, text))).toBeUndefined();
      expect(imports?.targetOf(importIn(entry, changed))).toBe(join(project, 'b.prs'));
    });

    it('should keep all files when the cache is cleared while it resolves', async () => {
      const both = `${text}@use ./b\n`;
      write({ 'project/project.prs': both, 'project/a.prs': META, 'project/b.prs': META });
      const verbose = (message: string): void => {
        if (message === `Parsing ${join(project, 'b.prs')}`) resolver.clearCache();
      };
      const resolver = createResolver({ logger: { ...noopLogger, verbose } });
      const first = await resolver.resolve(entry);

      const second = await resolver.resolve(entry);

      const targets = [first, second].map(({ imports }) =>
        imports?.targetOf(importIn(entry, both))
      );
      expect(targets).toEqual([join(project, 'a.prs'), join(project, 'a.prs')]);
    });

    it('should drop the files of a composed file which nobody uses any more', async () => {
      const part = `${text}@skills { part: { description: "d" content: "c" } }\n`;
      write({
        'project/project.prs': `${META}\n@skills {\n  @use ./part\n  s: { description: "d" content: "c" }\n}\n`,
        'project/part.prs': part,
        'project/a.prs': META,
      });
      const file = join(project, 'part.prs');
      const resolver = createResolver();
      const first = await resolver.resolve(entry);
      write({ 'project/project.prs': META });
      resolver.invalidate([entry, file]);

      const second = await resolver.resolve(entry);

      expect(first.imports?.targetOf(importIn(file, part))).toBe(join(project, 'a.prs'));
      expect(second.imports?.targetOf(importIn(file, part))).toBeUndefined();
    });

    it('should keep the files of an import when its result as the entry is gone', async () => {
      const shared = `${META}\n@use ./b\n@skills { s: { description: "d" content: "c" references: ["./docs/x.md"] } }\n`;
      write({
        'project/project.prs': text,
        'project/a.prs': shared,
        'project/b.prs': META,
        'project/docs/x.md': 'x',
      });
      const file = join(project, 'a.prs');
      const resolver = createResolver();
      await resolver.resolve(entry);
      await resolver.resolve(file);
      resolver.invalidate([join(project, 'docs/x.md')]);

      const { imports } = await resolver.resolve(entry);

      expect(imports?.targetOf(importIn(file, shared))).toBe(join(project, 'b.prs'));
    });

    it('should keep the files of an import when its result as a parent is gone', async () => {
      const shared = `${META}\n@use ./b\n`;
      write({
        'project/project.prs': `${META}\n@use ./other/.promptscript/f\n`,
        'project/child.prs': `${META}\n@inherit ./other/.promptscript/f\n`,
        'project/other/.promptscript/f.prs': shared,
        'project/other/.promptscript/b.prs': META,
      });
      const folder = join(project, 'other/.promptscript');
      const resolver = createResolver({ localPath: join(project, '.promptscript') });
      const first = await resolver.resolve(entry);
      await resolver.resolve(join(project, 'child.prs'));
      resolver.invalidate([join(folder, 'skills/s/SKILL.md')]);

      const second = await resolver.resolve(entry);

      expect(second).toBe(first);
      expect(second.imports?.targetOf(importIn(join(folder, 'f.prs'), shared))).toBe(
        join(folder, 'b.prs')
      );
    });

    it('should keep the files when no file changed', async () => {
      const { first, second } = await resolveTwice((resolver) => resolver.invalidate([]));

      expect(second).toBe(first);
    });

    it('should fill the files again after the cache was cleared', async () => {
      const { second } = await resolveTwice((resolver) => resolver.clearCache());

      expect(second.imports?.targetOf(importIn(entry, text))).toBe(join(project, 'a.prs'));
    });
  });
});

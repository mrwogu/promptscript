import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RegistryCache } from '../registry-cache.js';
import { Resolver } from '../resolver.js';
import type { ResolverOptions } from '../resolver.js';

const META = '@meta { id: "t" syntax: "1.6.0" }';
const ACME = 'https://github.com/acme/standards';
const context = (text: string): string => `${META}\n@context { a: "${text}" }\n`;

describe('the unsaved text of an editor', () => {
  let root: string;
  let project: string;
  let entry: string;
  let unsaved: Map<string, string>;
  let asked: string[];

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'prs-unsaved-')));
    project = join(root, 'project');
    entry = join(project, 'project.prs');
    unsaved = new Map();
    asked = [];
    write({ 'project/.git/HEAD': 'x' });
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  function write(files: Record<string, string>): void {
    for (const [name, content] of Object.entries(files)) {
      mkdirSync(dirname(join(root, name)), { recursive: true });
      writeFileSync(join(root, name), content);
    }
  }

  /** Put a repository with one file into the cache. */
  async function cacheCopy(cacheDir: string, url: string, text: string): Promise<string> {
    const cache = new RegistryCache(cacheDir);
    const folder = cache.getCachePath(url, 'latest');
    const author = ['-c', 'user.name=t', '-c', 'user.email=t@example.com'];
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'a.prs'), text);
    execFileSync('git', ['-C', folder, 'init', '-q']);
    execFileSync('git', ['-C', folder, 'add', '-A']);
    execFileSync('git', ['-C', folder, ...author, 'commit', '-qm', 't']);
    await cache.set(url, 'latest', 'unknown');
    return join(folder, 'a.prs');
  }

  function createResolver(options: Partial<ResolverOptions> = {}): Resolver {
    return new Resolver({
      registryPath: join(root, 'registry'),
      localPath: project,
      projectRoot: project,
      cacheDir: join(root, 'cache'),
      readOnly: true,
      unsavedText: (path) => {
        asked.push(path);
        return unsaved.get(path);
      },
      ...options,
    });
  }

  async function resolve(
    resolver = createResolver(),
    path = entry
  ): Promise<{ errors: string; output: string }> {
    const result = await resolver.resolve(path);
    return {
      errors: result.errors.map((error) => error.message).join('\n'),
      output: JSON.stringify(result.canonicalAst),
    };
  }

  it('should replace the text of the entry and of an import', async () => {
    write({ 'project/project.prs': context('OLD-ENTRY'), 'project/a.prs': context('OLD-A') });
    unsaved.set(entry, `${META}\n@use ./a\n@context { b: "NEW-ENTRY" }`);
    unsaved.set(join(project, 'a.prs'), context('NEW-A'));

    const { errors, output } = await resolve();

    expect(errors).toBe('');
    expect(output).toContain('NEW-ENTRY');
    expect(output).toContain('NEW-A');
    expect(output).not.toContain('OLD-');
  });

  it('should not ask for a copy of a registry which a link of the project leads to', async () => {
    const cacheDir = join(project, 'Cache');
    const copy = await cacheCopy(cacheDir, ACME, context('COPY'));
    symlinkSync(dirname(copy), join(project, 'linked'), 'junction');
    write({ 'project/project.prs': `${META}\n@use ./linked/a\n` });

    const { errors, output } = await resolve(createResolver({ cacheDir }));

    expect(errors).toBe('');
    expect(output).toContain('COPY');
    expect(asked).toEqual([entry]);
  });

  it('should not ask for a copy of a registry which is written with other letters', async (test) => {
    const cacheDir = join(project, 'Cache');
    const copy = await cacheCopy(cacheDir, ACME, context('COPY'));
    const other = relative(project, copy).replace('Cache', 'cache').split(sep).join('/');
    // Only some disks find a file with other letters
    test.skip(!existsSync(join(project, other)));
    write({ 'project/project.prs': `${META}\n@use ./${other}\n` });

    const { errors, output } = await resolve(createResolver({ cacheDir }));

    expect(errors).toBe('');
    expect(output).toContain('COPY');
    expect(asked).toEqual([entry]);
  });

  it('should keep the text of the disk for a file without an unsaved text', async () => {
    write({ 'project/project.prs': context('ON-DISK') });

    const { output } = await resolve();

    expect(asked).toContain(entry);
    expect(output).toContain('ON-DISK');
  });

  it.each([
    ['a changed text', (resolver: Resolver, path: string): void => resolver.invalidate([path])],
    ['a cleared cache', (resolver: Resolver): void => resolver.clearCache()],
  ])('should not keep a result which began before %s', async (_name, change) => {
    const imported = join(project, 'a.prs');
    write({ 'project/project.prs': `${META}\n@use ./a\n`, 'project/a.prs': context('ON-DISK') });
    unsaved.set(imported, `${META}\n@use ./b\n@context { a: "OLD" }`);
    write({ 'project/b.prs': context('B') });
    let isChanged = false;
    const resolver = createResolver({
      unsavedText: (path) => {
        // The old text of `a.prs` is read already
        if (path.endsWith('b.prs') && !isChanged) {
          isChanged = true;
          unsaved.set(imported, context('NEW'));
          change(resolver, imported);
        }
        return unsaved.get(path);
      },
    });

    const first = await resolve(resolver);
    const second = await resolve(resolver);

    expect(first.output).toContain('OLD');
    expect(second.output).toContain('NEW');
    expect(second.output).not.toContain('OLD');
    const { imports } = await resolver.resolve(entry);
    const place = { raw: './b', loc: { file: imported, line: 2, column: 6 } };
    expect(imports?.targetOf(place)).toBeUndefined();
  });

  it('should take an empty unsaved text as a text', async () => {
    write({
      'project/project.prs': `${META}\n@use ./a\n`,
      'project/a.prs': context('ON-DISK'),
    });
    unsaved.set(join(project, 'a.prs'), '');

    const { output } = await resolve();

    expect(output).not.toContain('ON-DISK');
  });

  it('should report a syntax error of the unsaved text', async () => {
    write({ 'project/project.prs': context('ON-DISK') });
    unsaved.set(entry, `${META}\n@context { a: `);

    const { errors } = await resolve();

    expect(errors).not.toBe('');
  });

  it('should use the next text after the file was invalidated', async () => {
    write({ 'project/project.prs': `${META}\n@use ./a\n`, 'project/a.prs': context('ON-DISK') });
    const imported = join(project, 'a.prs');
    const resolver = createResolver();
    unsaved.set(imported, context('FIRST'));
    const first = await resolve(resolver);
    unsaved.set(imported, context('SECOND'));

    resolver.invalidate([imported]);
    const second = await resolve(resolver);

    expect(first.output).toContain('FIRST');
    expect(second.output).toContain('SECOND');
  });

  it('should not create a missing file', async () => {
    write({ 'project/project.prs': `${META}\n@use ./missing\n` });
    unsaved.set(join(project, 'missing.prs'), context('NEW'));

    const { errors, output } = await resolve();

    expect(errors).toContain('missing');
    expect(output).not.toContain('NEW');
    expect(asked).not.toContain(join(project, 'missing.prs'));
  });

  it.skipIf(process.platform === 'win32')(
    'should not be asked for a link out of the repository',
    async () => {
      write({ 'project/project.prs': `${META}\n@use ./a\n`, 'outside/a.prs': context('ON-DISK') });
      symlinkSync(join(root, 'outside/a.prs'), join(project, 'a.prs'));
      unsaved.set(join(project, 'a.prs'), context('NEW'));

      const { errors, output } = await resolve();

      expect(errors).toContain('Link not allowed');
      expect(output).not.toContain('NEW');
      expect(asked).not.toContain(join(project, 'a.prs'));
    }
  );

  it('should not be asked for a Markdown file', async () => {
    write({
      'project/project.prs': `${META}\n@use ./s.md\n`,
      'project/s.md': '---\nname: s\ndescription: d\n---\nON-DISK\n',
    });

    const { output } = await resolve();

    expect(output).toContain('ON-DISK');
    expect(asked).not.toContain(join(project, 's.md'));
  });

  it.each([
    ['the registry folder', 'registry/@core/a.prs'],
    ['a registry checkout in the project', 'project/registry/@core/a.prs'],
  ])('should not be asked for a file of %s', async (_name, file) => {
    write({
      'project/project.prs': `${META}\n@use @core/a\n`,
      [file]: context('ON-DISK'),
      [join(dirname(dirname(file)), '.git/HEAD')]: 'x',
    });
    unsaved.set(join(root, file), context('NEW'));

    const { errors, output } = await resolve(
      createResolver({ registryPath: join(root, dirname(dirname(file))) })
    );

    expect(errors).toBe('');
    expect(output).toContain('ON-DISK');
    expect(asked).not.toContain(join(root, file));
  });

  it('should replace a file of a plain registry folder, which is a part of the project', async () => {
    write({
      'project/project.prs': `${META}\n@use @core/a\n`,
      'project/registry/@core/a.prs': context('ON-DISK'),
    });
    unsaved.set(join(project, 'registry/@core/a.prs'), context('NEW'));

    const { errors, output } = await resolve(
      createResolver({ registryPath: join(project, 'registry') })
    );

    expect(errors).toBe('');
    expect(output).toContain('NEW');
  });

  it('should not be asked for a file of a cached repository', async () => {
    const cacheDir = join(project, 'cache');
    const file = await cacheCopy(cacheDir, ACME, context('ON-DISK'));
    write({ 'project/project.prs': `${META}\n@use @acme/a\n` });
    unsaved.set(file, context('NEW'));

    const { errors, output } = await resolve(
      createResolver({ cacheDir, registries: { '@acme': ACME } })
    );

    expect(errors).toBe('');
    expect(output).toContain('ON-DISK');
    expect(asked).not.toContain(file);
  });

  it.each([
    [
      'the registry cache',
      'project/cache/a.prs',
      (): Partial<ResolverOptions> => ({ cacheDir: join(project, 'cache') }),
    ],
    [
      'the vendored copies',
      'project/vendor/a.prs',
      (): Partial<ResolverOptions> => ({ vendorDir: join(project, 'vendor') }),
    ],
    [
      'the checkout of the default registry',
      'project/checkout/a.prs',
      (): Partial<ResolverOptions> => ({ referenceRoots: { [ACME]: [join(project, 'checkout')] } }),
    ],
    [
      'the checkout of the registry repository',
      'project/checkout/a.prs',
      (): Partial<ResolverOptions> => ({
        registryRepository: { directory: join(project, 'checkout'), urls: [ACME] },
      }),
    ],
    ['a folder outside of the project', 'other/a.prs', (): Partial<ResolverOptions> => ({})],
  ])('should not be asked for an entry in %s', async (_name, file, options) => {
    write({ [file]: context('ON-DISK') });

    const { output } = await resolve(createResolver(options()), join(root, file));

    expect(output).toContain('ON-DISK');
    expect(asked).toEqual([]);
  });

  it('should find the repositories which only the unsaved text of an entry imports', async () => {
    const cacheDir = join(root, 'cache');
    await cacheCopy(cacheDir, ACME, `${META}\n@use github.com/acme/other/a\n`);
    await cacheCopy(cacheDir, 'https://github.com/acme/other', context('OF-OTHER'));
    const second = join(project, 'second.prs');
    write({
      'project/project.prs': `${META}\n@use github.com/acme/standards/a\n`,
      'project/second.prs': META,
    });
    const known = createResolver({ projectEntries: [second] });

    const before = await resolve(known).catch((error: unknown) => ({ errors: String(error) }));
    unsaved.set(second, `${META}\n@use github.com/acme/other/a\n`);
    const after = await resolve(createResolver({ projectEntries: [second] }));

    expect(before.errors).toContain('github.com/acme/other');
    expect(after.errors).toBe('');
    expect(after.output).toContain('OF-OTHER');
  });
});

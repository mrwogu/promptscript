import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  createLogger,
  ErrorCode,
  FileNotFoundError,
  OriginRecord,
  ResolveError,
  type SourceLocation,
} from '@promptscript/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { shownPlace, withPlace } from '../import-place.js';
import { RegistryCache } from '../registry-cache.js';
import { Resolver, type ResolverOptions } from '../resolver.js';

const META = '@meta { id: "t" syntax: "1.6.0" }';
const ACME = 'https://github.com/acme/standards';

describe('the place of an import which cannot be read', () => {
  let root: string;
  let project: string;
  let entry: string;

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'prs-import-place-')));
    project = join(root, 'project');
    entry = join(project, 'project.prs');
    mkdirSync(project);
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
  async function cacheCopy(text: string): Promise<void> {
    const cache = new RegistryCache(join(root, 'cache'));
    const folder = cache.getCachePath(ACME, 'latest');
    const author = ['-c', 'user.name=t', '-c', 'user.email=t@example.com'];
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'a.prs'), text);
    execFileSync('git', ['-C', folder, 'init', '-q']);
    execFileSync('git', ['-C', folder, 'add', '-A']);
    execFileSync('git', ['-C', folder, ...author, 'commit', '-qm', 't']);
    await cache.set(ACME, 'latest', 'unknown');
  }

  async function errorsOf(text: string, options: Partial<ResolverOptions> = {}) {
    write({ 'project/project.prs': `${META}\n${text}\n` });
    const resolver = new Resolver({
      registryPath: join(root, 'registry'),
      localPath: project,
      projectRoot: project,
      cacheDir: join(root, 'cache'),
      readOnly: true,
      ...options,
    });
    return (await resolver.resolve(entry)).errors;
  }

  it.each(['@use ./missing', '@inherit ./missing'])(
    'should be the one of the import: %s',
    async (text) => {
      const [error, ...others] = await errorsOf(text);

      expect(others).toEqual([]);
      expect(error).toBeInstanceOf(FileNotFoundError);
      expect(error).toMatchObject({
        name: 'FileNotFoundError',
        code: ErrorCode.FILE_NOT_FOUND,
        message: `File not found: ${join(project, 'missing.prs')}`,
        location: { file: entry, line: 2, column: 1 },
      });
    }
  );

  it.each(['@use', '@inherit'])(
    'should be in the file which imports a file out of the project: %s',
    async (directive) => {
      const file = join(project, 'a.prs');
      write({ 'project/a.prs': `${META}\n\n${directive} ../../outside\n` });

      const errors = await errorsOf(`${directive} ./a`);

      const kind = directive === '@use' ? 'import' : 'parent';
      expect(errors).toHaveLength(1);
      expect(errors[0]).toMatchObject({
        code: ErrorCode.RESOLVE_ERROR,
        message: `Failed to resolve ${kind}: Path traversal outside project root is not allowed: ../../outside`,
        location: { file, line: 3, column: 1 },
      });
      expect(errors[0]?.cause).not.toHaveProperty('code');
    }
  );

  it('should be the one of an inline import', async () => {
    const text = '@skills {\n  one: { description: "d" content: "c" }\n  @use ./missing\n}';

    const errors = await errorsOf(text);

    expect(errors.map(({ location }) => location?.line)).toEqual([4, 4]);
    expect(errors[0]).toBeInstanceOf(FileNotFoundError);
  });

  it('should be the one of an import of a folder without skills', async () => {
    write({ 'project/empty/notes.txt': 'x' });

    const [error] = await errorsOf('@use ./empty');

    expect(error).toMatchObject({
      message: `No skills found in directory: ${join(project, 'empty')}`,
      location: { file: entry, line: 2 },
    });
  });

  it('should be the one of each import of the same file', async () => {
    write({
      'project/a.prs': `${META}\n\n@use ./missing\n`,
      'project/b.prs': `${META}\n@use ./missing\n`,
    });

    const errors = await errorsOf('@use ./a\n@use ./b\n@use ./missing');

    expect(errors.map(({ location }) => [location?.file, location?.line])).toEqual([
      [join(project, 'a.prs'), 3],
      [join(project, 'b.prs'), 2],
      [entry, 4],
    ]);
  });

  it.each(['@use', '@inherit'])(
    'should be the one of a registry which is not in the cache: %s',
    async (directive) => {
      const errors = await errorsOf(`${directive} @acme/a`, { registries: { '@acme': ACME } });

      expect(errors).toHaveLength(1);
      expect(errors[0]?.message).toContain('is not available in the existing cache');
      expect(errors[0]?.location).toMatchObject({ file: entry, line: 2, column: 1 });
    }
  );

  it.each([
    ['its alias', '@acme/a', { '@acme': ACME }, '@acme/a.prs'],
    ['its owner and name', 'github.com/acme/standards/a', undefined, 'acme/standards/a.prs'],
  ])('should name a registry file by %s', async (_name, path, registries, file) => {
    await cacheCopy(`${META}\n@use ./missing\n`);

    const errors = await errorsOf(`@use ${path}`, { registries });

    const missing = errors.filter(({ message }) => message.includes("'missing'"));
    expect(missing.length).toBeGreaterThan(0);
    for (const { location } of missing) expect(location).toMatchObject({ file, line: 2 });
  });

  it('should be next to the warning about an @extend without a target', async () => {
    const warn = vi.fn();
    const warnAt = vi.fn();
    const text = '@extend nothing { a: "b" }';

    await errorsOf(text, { logger: createLogger({ warn }) });
    await errorsOf(text, { logger: createLogger({ warn: vi.fn(), warnAt }) });

    const message = expect.stringContaining('@extend target "nothing" not found') as string;
    expect(warn.mock.calls).toEqual([[message]]);
    expect(warnAt.mock.calls).toEqual([
      [message, expect.objectContaining({ file: entry, line: 2, column: 1 })],
    ]);
    expect(warnAt.mock.calls[0]?.[0]).toBe(warn.mock.calls[0]?.[0]);
  });

  it('should not be needed for another warning', async () => {
    write({ 'project/part.prs': META });
    const warn = vi.fn();
    const warnAt = vi.fn();

    await errorsOf('@use ./part into "one"', {
      skillTargets: { './part': 'two' },
      logger: createLogger({ warn, warnAt }),
    });

    expect(warn.mock.calls).toEqual([[expect.stringContaining('overrides skillTargets')]]);
    expect(warnAt).not.toHaveBeenCalled();
  });

  it('should name the registry file of such an @extend', async () => {
    await cacheCopy(`${META}\n@extend nothing { a: "b" }\n`);
    const warnAt = vi.fn();

    await errorsOf('@use @acme/a', {
      registries: { '@acme': ACME },
      logger: createLogger({ warnAt }),
    });

    expect(warnAt.mock.calls.map(([, place]) => place as SourceLocation)).toMatchObject([
      { file: '@acme/a.prs', line: 2 },
    ]);
  });
});

describe('withPlace', () => {
  const place = { file: 'a.prs', line: 1, column: 2 };

  it('should keep the first place', () => {
    const error = new ResolveError('x', place);

    expect(withPlace(error, { ...place, line: 9 })).toBe(error);
  });

  it('should not change the given error', () => {
    const error = new FileNotFoundError('/b.prs');

    const placed = withPlace(error, place);

    expect(error.location).toBeUndefined();
    expect(placed).toMatchObject({ path: '/b.prs', stack: error.stack, location: place });
    expect(placed.format()).toBe(`${error.format()}\n  at a.prs:1:2`);
  });
});

describe('shownPlace', () => {
  const placeOf = (file: string, origins: OriginRecord): string =>
    shownPlace({ file, line: 1, column: 1 }, origins).file;

  it('should name a file of the default registry as an import does', () => {
    const registryRepository = { directory: '/cache/x', urls: [ACME] };
    const origins = new OriginRecord({ registryDirectory: '/cache/x', registryRepository });

    expect(placeOf('/cache/x/@company/a.prs', origins)).toBe('@company/a.prs');
  });

  it('should keep the path of a registry folder and of the project', () => {
    const origins = new OriginRecord({ projectRoot: '/work', registryDirectory: '/registry' });

    expect(placeOf('/registry/@company/a.prs', origins)).toBe('/registry/@company/a.prs');
    expect(placeOf('/work/a.prs', origins)).toBe('/work/a.prs');
  });

  it('should leave out the folder of an alias, as an import does', () => {
    const entry = { url: ACME, root: 'packages/rules/' };
    const origins = new OriginRecord({ registries: { '@acme': entry } });
    origins.addRepository('/cache/x', [ACME]);

    expect(placeOf('/cache/x/packages/rules/a.prs', origins)).toBe('@acme/a.prs');
    expect(placeOf('/cache/x/other/a.prs', origins)).toBe('acme/standards/other/a.prs');
  });

  it.each([
    ['./rules', 'rules/a.prs'],
    ['./packages/../rules/', 'rules/a.prs'],
    ['.', 'a.prs'],
    ['./', 'a.prs'],
  ])('should leave out the folder of an alias which is written as %s', (folder, path) => {
    const entry = { url: ACME, root: folder };
    const origins = new OriginRecord({ registries: { '@acme': entry } });
    origins.addRepository('/cache/x', [ACME]);

    expect(placeOf(`/cache/x/${path}`, origins)).toBe('@acme/a.prs');
  });

  it('should take an empty root of YAML for none', () => {
    const entry = { url: ACME, root: null as unknown as string };
    const origins = new OriginRecord({ registries: { '@acme': entry } });
    origins.addRepository('/cache/x', [ACME]);

    expect(placeOf('/cache/x/a.prs', origins)).toBe('@acme/a.prs');
  });

  it('should name a repository of the disk by its folder', () => {
    const origins = new OriginRecord();
    origins.addRepository('/cache/x', ['file:///home/me/rules.git']);

    expect(placeOf('/cache/x/a.prs', origins)).toBe('rules/a.prs');
  });
});

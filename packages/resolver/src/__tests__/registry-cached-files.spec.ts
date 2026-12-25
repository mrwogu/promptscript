import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GitRegistry } from '../git-registry.js';
import { RegistryCache } from '../registry-cache.js';
import { Resolver } from '../resolver.js';

const lookups = vi.hoisted((): string[] => []);

vi.mock('../vendor-manifest.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../vendor-manifest.js')>();
  return {
    ...actual,
    hasFilesOfFolder: (directory: string, folder: string): Promise<boolean> => {
      lookups.push(folder);
      return actual.hasFilesOfFolder(directory, folder);
    },
  };
});

const skill = (name: string): string => `---\nname: ${name}\ndescription: d\n---\nBODY-${name}\n`;

describe('the files of a cached copy', () => {
  let root: string;
  let served: string;
  let url: string;
  let checkout: string;
  let resolver: Resolver;

  const git = (directory: string, ...args: string[]): string =>
    execFileSync(
      'git',
      ['-C', directory, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args],
      { encoding: 'utf-8', stdio: 'pipe' }
    ).trim();

  async function resolve(...paths: string[]): Promise<{ errors: string; output: string }> {
    const uses = paths.map((path) => `@use @x/${path}`).join('\n');
    writeFileSync(join(root, 'project.prs'), `@meta { id: "t" syntax: "1.7.0" }\n${uses}\n`);
    const result = await resolver.resolve(join(root, 'project.prs'));
    return {
      errors: result.errors.map((error) => error.message).join('\n'),
      output: JSON.stringify(result.canonicalAst),
    };
  }

  /** Put a copy with only these folders into the cache. */
  async function cacheCopy(version: string, ...folders: string[]): Promise<void> {
    const cache = new RegistryCache(join(root, 'cache'));
    checkout = cache.getCachePath(url, version);
    mkdirSync(dirname(checkout), { recursive: true });
    git(root, 'clone', '-q', '--sparse', url, checkout);
    if (folders.length > 0) git(checkout, 'sparse-checkout', 'set', ...folders);
    else git(checkout, 'sparse-checkout', 'disable');
    await cache.set(url, version, 'unknown');
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'prs-cached-files-'));
    served = join(root, 'served');
    for (const name of ['a', 'b', 'c']) {
      mkdirSync(join(served, 'skills', name, 'sub'), { recursive: true });
      writeFileSync(join(served, 'skills', name, 'SKILL.md'), skill(name));
      writeFileSync(join(served, 'skills', name, 'sub', 'extra.txt'), name);
    }
    git(served, 'init', '-q');
    git(served, 'add', '-A');
    git(served, 'commit', '-qm', 't');
    url = pathToFileURL(served).href;
    resolver = new Resolver({
      registryPath: join(root, 'registry'),
      localPath: root,
      registries: { '@x': url },
      cacheDir: join(root, 'cache'),
      cache: false,
    });
    lookups.length = 0;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  it('should be looked up once for all imports of a folder', async () => {
    await cacheCopy('latest', 'skills');

    const first = await resolve('skills/a', 'skills/b', 'skills/c/SKILL.md');
    const lookupsOfFirst = [...lookups];
    resolver.invalidate([join(root, 'project.prs')]);
    await resolve('skills/a');

    expect(first.errors).toBe('');
    expect(lookupsOfFirst).toEqual(['skills']);
    expect(lookups).toEqual(['skills', 'skills']);
  });

  it('should be looked up again after a new clone', async () => {
    await cacheCopy('latest');
    rmSync(join(checkout, 'skills/b/sub/extra.txt'));

    const { errors } = await resolve('skills/a/SKILL.md', 'skills/b/SKILL.md', 'skills/a/SKILL.md');

    expect(errors).toBe('');
    expect(existsSync(join(checkout, 'skills/a/sub/extra.txt'))).toBe(true);
    expect(existsSync(join(checkout, 'skills/b/sub/extra.txt'))).toBe(true);
    expect(lookups.filter((folder) => folder === 'skills/a')).toHaveLength(2);
  });

  it('should be fetched after another command has changed the copy', async () => {
    await cacheCopy('latest', 'skills/a');
    const lockFile = join(checkout, '.git/info/sparse-checkout.lock');
    writeFileSync(lockFile, '');
    setTimeout(() => rmSync(lockFile), 1000);

    const { errors, output } = await resolve('skills/b/SKILL.md');

    expect(errors).toBe('');
    expect(output).toContain('BODY-b');
    expect(existsSync(join(checkout, 'skills/a/sub/extra.txt'))).toBe(true);
    expect(existsSync(join(checkout, 'skills/b/sub/extra.txt'))).toBe(true);
  }, 30000);

  it('should not be fetched again when another command has fetched them', async () => {
    await cacheCopy('latest', 'skills/a');
    const lockFile = join(checkout, '.git/info/sparse-checkout.lock');
    const addPaths = vi.spyOn(GitRegistry.prototype, 'addSparsePaths');
    addPaths.mockImplementationOnce(async () => {
      git(checkout, 'sparse-checkout', 'add', 'skills/b');
      throw new Error(`fatal: Unable to create '${lockFile}': File exists.`);
    });

    const { errors, output } = await resolve('skills/b/SKILL.md');

    expect(errors).toBe('');
    expect(output).toContain('BODY-b');
    expect(addPaths).toHaveBeenCalledTimes(1);
  });

  it('should be named in the error when they cannot be fetched', async () => {
    await cacheCopy('latest');
    rmSync(join(checkout, 'skills/b/sub/extra.txt'));
    renameSync(served, join(root, 'away'));

    const { errors } = await resolve('skills/b/SKILL.md');

    expect(errors).toContain('does not have all files of skills/b/SKILL.md');
    expect(errors).toMatch(/and they cannot be fetched: \w+/);
    expect(existsSync(join(checkout, 'skills/b/SKILL.md'))).toBe(true);
  });

  it('should keep the folders of other imports in a new clone', async () => {
    const commit = git(served, 'rev-parse', 'HEAD');
    await cacheCopy(commit, 'skills/a', 'skills/b');
    git(checkout, 'commit', '-q', '--allow-empty', '-m', 'other');

    const { errors } = await resolve(`skills/b/SKILL.md@${commit}`);

    expect(errors).toBe('');
    expect(git(checkout, 'rev-parse', 'HEAD')).toBe(commit);
    expect(existsSync(join(checkout, 'skills/a/sub/extra.txt'))).toBe(true);
    expect(existsSync(join(checkout, 'skills/c/sub/extra.txt'))).toBe(false);
  });
});

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve as absolute } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createEditorResolver } from '../editor-resolver.js';
import { getCacheKey } from '../git-url-utils.js';
import { RegistryCache } from '../registry-cache.js';
import { createResolver, type ResolverOptions } from '../resolver.js';
import { getVendorRepositoryRelativePath } from '../vendor-manifest.js';
import { expectNoGit, skipWhereGitIsNotNoticed } from './no-git.js';
import { editorWithEveryFile } from './editor-text.js';

const META = '@meta { id: "t" syntax: "1.6.0" }';
const KEPT = 'KEPT-OUT';
const skill = (name: string): string => `---\nname: ${name}\ndescription: d\n---\nBODY-${name}\n`;

describe.each([
  ['with the text on the disk', false, undefined],
  ['with the text of an editor', false, editorWithEveryFile(KEPT)],
  ['without Git', true, undefined],
  ['without Git, with the text of an editor', true, editorWithEveryFile(KEPT)],
] as const)('the bounds of a registry folder, %s', (_run, withoutGit, unsavedText) => {
  let root: string;
  let project: string;
  let registry: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'prs-bounds-'));
    project = join(root, 'project');
    registry = join(root, 'registry');
    write(root, {
      'elsewhere/s.md': skill('s') + KEPT,
      'elsewhere/p.prs': `${META}\n@context { p: "${KEPT}" }`,
      'project/secret.prs': `${META}\n@context { s: "${KEPT}" }`,
      'registry/@core/keep.txt': 'k',
    });
  });
  beforeEach((context) => {
    if (withoutGit) skipWhereGitIsNotNoticed(context);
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

  function commitAll(checkout: string): void {
    const author = ['-c', 'user.name=t', '-c', 'user.email=t@example.com'];
    execFileSync('git', ['-C', checkout, 'init', '-q']);
    execFileSync('git', ['-C', checkout, 'add', '-A']);
    execFileSync('git', ['-C', checkout, ...author, 'commit', '-qm', 't']);
  }

  function resolve(...args: Parameters<typeof resolveProject>): ReturnType<typeof resolveProject> {
    const run = (): ReturnType<typeof resolveProject> => resolveProject(...args);
    return withoutGit ? expectNoGit(root, run) : run();
  }

  async function resolveProject(
    source: string,
    options: Partial<ResolverOptions> = {}
  ): Promise<{ errors: string; output: string; warnings: string }> {
    write(project, { 'project.prs': `${META}\n${source}\n` });
    const warnings: string[] = [];
    const create = withoutGit ? createEditorResolver : createResolver;
    // An editor reads a registry folder outside of the project only when it is a checkout
    const directory = options.registryPath ?? registry;
    const resolver = create({
      ...(withoutGit && { registryRepository: { directory, urls: ['https://github.com/a/b'] } }),
      registryPath: registry,
      localPath: project,
      projectRoot: project,
      cacheDir: join(root, 'cache'),
      readOnly: true,
      logger: {
        verbose: () => {},
        debug: () => {},
        warn: (message: string) => warnings.push(message),
      },
      unsavedText,
      ...options,
    });
    try {
      const result = await resolver.resolve(join(project, 'project.prs'));
      return {
        errors: result.errors.map((error) => error.message).join('\n'),
        output: JSON.stringify(result.canonicalAst),
        warnings: warnings.join('\n'),
      };
    } catch (error) {
      return { errors: String(error), output: '', warnings: warnings.join('\n') };
    }
  }

  it.each([
    '@use @core/../../elsewhere/s.md',
    '@use @core/../../elsewhere/p',
    '@use @core/../../elsewhere',
    '@inherit @core/../../elsewhere/p',
  ])('should refuse a namespace path which leaves the registry: %s', async (source) => {
    const { errors, output } = await resolve(source);

    expect(errors).toContain('outside the registry');
    expect(output).not.toContain(KEPT);
  });

  it.each([
    ['into the project', '../../project/secret'],
    ['into another folder', '../../elsewhere/p'],
  ])('should refuse a relative import of a registry file %s', async (_name, path) => {
    write(registry, { '@core/a.prs': `${META}\n@use ${path}` });

    const { errors, output } = await resolve('@use @core/a');

    expect(errors).toContain('not allowed');
    expect(output).not.toContain(KEPT);
  });

  it('should refuse a relative import into the project from a checkout inside it', async () => {
    const vendored = join(project, 'vendor/registry');
    write(vendored, {
      '.promptscript-git/HEAD': 'x',
      '@core/a.prs': `${META}\n@use ../../../secret`,
    });

    const { errors, output } = await resolve('@use @core/a', { registryPath: vendored });

    expect(errors).toContain('not allowed');
    expect(output).not.toContain(KEPT);
  });

  it('should read a folder of the project whose name starts with two dots', async () => {
    write(project, { '..y/k.prs': `${META}\n@context { k: "IN-DOTS" }` });

    const { errors, output } = await resolve('@use ./..y/k');

    expect(errors).toBe('');
    expect(output).toContain('IN-DOTS');
  });

  it('should read a registry folder which is a link inside a repository', async () => {
    const real = join(root, 'real');
    write(real, { '@core/a.prs': `${META}\n@context { a: "1" }` });
    const repository = join(root, 'repository');
    mkdirSync(join(repository, '.git'), { recursive: true });
    symlinkSync(real, join(repository, 'registry'));

    const { errors, output } = await resolve('@use @core/a', {
      registryPath: join(repository, 'registry'),
    });

    expect(errors).toBe('');
    expect(output).toContain('"1"');
  });

  describe('a folder import', () => {
    beforeEach(() => {
      write(registry, { '@core/dir/own/SKILL.md': skill('own') });
    });

    function link(name: string, target: string): void {
      mkdirSync(dirname(join(registry, name)), { recursive: true });
      symlinkSync(target, join(registry, name));
    }

    it.each([
      ['a link without a target', '@core/dir/own/absent.md', 'absent'],
      ['a skill link without a target', '@core/dir/other/SKILL.md', 'absent'],
      ['a link to the registry itself', '@core/dir/own/all', '../../..'],
    ])('should not fail on %s', async (_name, name, target) => {
      link(name, target);

      const { errors, output } = await resolve('@use @core/dir');

      expect(errors).toBe('');
      expect(output).toContain('BODY-own');
    });

    it('should say that the target of a skipped skill is missing', async () => {
      link('@core/dir/other/SKILL.md', 'absent');

      const { warnings } = await resolve('@use @core/dir');

      expect(warnings).toContain('target of the link is missing');
    });

    it('should say that the target of an imported file is missing', async () => {
      link('@core/gone.md', 'absent');

      const { errors } = await resolve('@use @core/gone.md');

      expect(errors).toContain('target is missing');
    });
  });

  describe('a repository URL', () => {
    const URLS = [
      'https://evil.com/../github.com',
      'https://github.com/acme/..',
      'https://github.com/./repo',
      'https://github.com//repo',
      'https://github.com/acme/%2e%2e',
      'https://github.com/acme/%2E%2e%2Fother',
      'https://github.com/acme\\..\\x',
      'https://../acme/repo',
      'git@github.com:../x',
      'git@github.com:acme/..',
      'ssh://git@github.com/acme/../x',
      'file:///tmp/a/../b',
      'https://github.com/acme/.\t./x',
      'https://github.com/acme/.\r./x',
      'https://github.com/acme/.\n./x',
      'https://github.com/acme/repo\0',
      'https://github.com/acme/repo%09',
      'bob@..:acme/repo',
      'git@.:acme/repo',
    ];

    it.each(URLS)('should have no cache path: %s', (url) => {
      const cache = new RegistryCache(join(root, 'cache'));

      expect(() => cache.getCachePath(url, 'latest')).toThrow('Invalid Git repository URL');
      expect(() => getVendorRepositoryRelativePath(url)).toThrow();
    });

    it.each([
      '@use evil.com/../github.com@acme',
      '@use github.com/acme/../x',
      '@use github.com/../acme/x',
    ])('should be refused in %s', async (source) => {
      const { errors } = await resolve(source);

      expect(errors).toContain('Invalid Git repository URL');
    });

    it.each([
      'https://github.com/acme/repo',
      'https://github.com/acme/repo.git/',
      'https://host:8443/acme/repo',
      'git@github.com:acme/repo.git',
      'git@host:/srv/repo',
      'file:///tmp/repo',
      'ssh://git@host/srv/repo',
    ])('should have a cache path: %s', (url) => {
      const cache = new RegistryCache(join(root, 'cache'));

      expect(cache.getCachePath(url, 'latest')).toContain(join(root, 'cache', 'checkouts'));
      expect(getCacheKey(url)).not.toContain('/');
    });

    it('should have no vendor path for a host which becomes `..`', () => {
      expect(() => getVendorRepositoryRelativePath('https://\u3002\u3002/acme/repo')).toThrow(
        'Invalid Git repository URL'
      );
    });

    it.each(['https://u:s3cret@host/a', 'https://u:s3cret@host/'])(
      'should show %s without its user part when it has no repository path',
      (url) => {
        expect(() => getVendorRepositoryRelativePath(url)).toThrow(
          /^Invalid Git repository URL: https:\/\/host\/a?$/
        );
      }
    );

    it('should keep the scp form with a port apart from the https form', () => {
      const cache = new RegistryCache(join(root, 'cache'));

      expect(cache.getCachePath('git@h:8443/a/b', 'latest')).not.toBe(
        cache.getCachePath('https://h:8443/a/b', 'latest')
      );
    });

    it.each(['https://file/owner/repo', 'https://File/owner/repo', 'https://_Nested/owner/repo'])(
      'should give %s a hashed folder',
      (url) => {
        const cache = new RegistryCache(join(root, 'cache'));

        expect(cache.getCachePath(url, 'latest')).toMatch(
          /checkouts.[_]nested.[0-9a-f]{16}.latest$/
        );
      }
    );

    it('should keep a port and a path segment of the same digits apart', () => {
      const cache = new RegistryCache(join(root, 'cache'));

      for (const [left, right] of [
        ['https://host:8443/acme/repo', 'https://host/8443/acme/repo'],
        ['https://host:8443/repo', 'https://host/8443/repo'],
      ]) {
        expect(cache.getCachePath(left!, 'latest')).not.toBe(cache.getCachePath(right!, 'latest'));
      }
    });

    it.each([
      ['/srv/git/std', 'file:///srv/git/std'],
      ['../std', 'file://'],
      ['C:\\git\\std', 'file:///C:/git/std'],
    ])('should say how to write the local repository %s', async (url, advice) => {
      const { errors } = await resolve('@use @loc/a', { registries: { '@loc': url } });

      expect(errors).toContain('file:// URL');
      expect(errors).toContain(advice);
    });

    it.each([
      '//bob:s3cret@host/org/repo',
      '//t0ken@host/org/repo',
      '/bob:s3cret@host/org/repo',
      './bob:s3cret@host/org/repo',
      'C:\\bob:s3cret@host',
      'https:/\\bob:s3cret@host/..',
      '\\\\bob:s3cret@host\\repo',
      'bob:s3cret@host/..',
      'bob:s3cret@host\\..\\repo',
      't0ken@host/..',
      'https://t0ken@host/../repo',
      '//bob:s3/cret@host/repo',
      '//bob:s3#cret@host/repo',
      '//host/repo?token=s3cret',
      '/srv/repo?access_token=s3cret',
      '/srv/repo?access_token=s3@cret',
    ])('should keep the credentials of %s out of the message', async (url) => {
      const cache = new RegistryCache(join(root, 'cache'));
      const messages = [
        await resolve('@use @loc/a', { registries: { '@loc': url } }).then((r) => r.errors),
      ];
      for (const path of [
        () => cache.getCachePath(url, 'latest'),
        () => getVendorRepositoryRelativePath(url),
      ]) {
        try {
          path();
        } catch (error) {
          messages.push(String(error));
        }
      }

      expect(messages[0]).toContain('Invalid Git repository URL');
      // The random name of the folder can hold such letters
      expect(messages.join('\n').replaceAll(root, '')).not.toMatch(/bob|s3|cret|t0ken/);
    });

    it.each(['//host/org/repo', '/srv/bob@host/repo'])(
      'should not call %s a local repository',
      async (url) => {
        const { errors } = await resolve('@use @loc/a', { registries: { '@loc': url } });

        expect(errors).not.toContain('file://');
      }
    );

    it('should not use what has no Git data in its folder', async () => {
      const cache = new RegistryCache(join(root, 'cache'));
      const url = 'https://github.com/acme/repo';
      await cache.set(url, 'latest', 'unknown');
      expect(await cache.has(url, 'latest')).toBe(false);

      mkdirSync(join(cache.getCachePath(url, 'latest'), '.git'));

      expect(await cache.has(url, 'latest')).toBe(true);
    });

    it('should not put a repository into the checkout of another one', () => {
      const cache = new RegistryCache(join(root, 'cache'));
      const paths = [
        'https://github.com/acme',
        'https://github.com/acme/repo',
        'https://github.com/acme/repo/latest',
        'https://github.com/acme/repo/latest/deep',
      ].map((url) => cache.getCachePath(url, 'latest'));

      for (const outer of paths) {
        for (const inner of paths.filter((path) => path !== outer)) {
          expect(relative(outer, inner).startsWith('..')).toBe(true);
          expect(absolute(inner)).not.toBe(absolute(outer));
        }
      }
    });
  });

  it('should refuse an inline import which leaves the registry', async () => {
    const { errors, output } = await resolve('@skills {\n  @use @core/../../elsewhere/s.md\n}');

    expect(errors).toContain('outside the registry');
    expect(output).not.toContain(KEPT);
  });

  it('should refuse an inline import into the project from a checkout inside it', async () => {
    const vendored = join(project, 'vendor/registry');
    write(vendored, {
      '.promptscript-git/HEAD': 'x',
      '@core/a.prs': `${META}\n@skills {\n  @use ../../../secret\n}`,
    });

    const { errors, output } = await resolve('@use @core/a', { registryPath: vendored });

    expect(errors).toContain('not allowed');
    expect(output).not.toContain(KEPT);
  });

  it('should say that the target of an imported namespace path is missing', async () => {
    symlinkSync('absent', join(registry, '@core/gone.prs'));

    const { errors } = await resolve('@use @core/gone');

    expect(errors).toContain('target is missing');
  });

  it('should say that the target of a file in a repository is missing', async () => {
    const acme = 'https://github.com/acme/standards';
    const cache = new RegistryCache(join(root, 'cache'));
    const checkout = cache.getCachePath(acme, 'latest');
    mkdirSync(join(checkout, 'skills'), { recursive: true });
    symlinkSync('absent', join(checkout, 'skills/gone.prs'));
    commitAll(checkout);
    await cache.set(acme, 'latest', 'unknown');

    const { errors } = await resolve('@use @acme/skills/gone.prs', {
      registries: { '@acme': acme },
    });

    expect(errors).toContain('is a link and its target is missing');
  });

  describe('an @extend of a skill which is found on disk', () => {
    const EXTEND = '@extend skills.found {\n  description: "EXTENDED"\n}';

    beforeEach(() => {
      write(project, { 'skills/found/SKILL.md': skill('found') });
    });

    it('should apply in a file of the project', async () => {
      const { errors, output } = await resolve(EXTEND);

      expect(errors).toBe('');
      expect(output).toContain('EXTENDED');
    });

    it('should not reach a skill of the project from a file of a repository', async () => {
      const acme = 'https://github.com/acme/standards';
      const cache = new RegistryCache(join(root, 'cache'));
      const checkout = cache.getCachePath(acme, 'latest');
      write(checkout, { 'skills.prs': `${META}\n${EXTEND}` });
      commitAll(checkout);
      await cache.set(acme, 'latest', 'unknown');

      const { errors, output } = await resolve('@use @acme/skills.prs', {
        registries: { '@acme': acme },
      });

      expect(errors).toBe('');
      expect(output).toContain('BODY-found');
      expect(output).not.toContain('EXTENDED');
    });
  });

  it.each([true, false])(
    'should tell a read-only run about a missing file (imported folder: %s)',
    async (isImported) => {
      const acme = 'https://github.com/acme/standards';
      const cache = new RegistryCache(join(root, 'cache'));
      const checkout = cache.getCachePath(acme, 'latest');
      write(checkout, {
        'skills/foo/SKILL.md': skill('foo'),
        'skills/foo/extra.txt': 'e',
        'other/deep/file.txt': 'o',
      });
      commitAll(checkout);
      const missing = isImported ? 'skills/foo/extra.txt' : 'other/deep/file.txt';
      execFileSync('git', ['-C', checkout, 'update-index', '--skip-worktree', missing]);
      rmSync(join(checkout, missing));
      await cache.set(acme, 'latest', 'unknown');

      const { errors, output } = await resolve('@use @acme/skills/foo/SKILL.md', {
        registries: { '@acme': acme },
      });

      // Only Git knows that the file belongs to the folder
      if (isImported && !withoutGit) {
        expect(errors).toContain('does not have all files of skills/foo/SKILL.md');
      } else {
        expect(errors).toBe('');
        expect(output).toContain('BODY-foo');
      }
    }
  );

  it('should follow a sparse checkout to the target of a link', async () => {
    const acme = 'https://github.com/acme/standards';
    const cache = new RegistryCache(join(root, 'cache'));
    const checkout = cache.getCachePath(acme, 'latest');
    write(checkout, { 'skills/foo/keep.txt': 'k', 'shared/SKILL.md': skill('shared') });
    mkdirSync(join(checkout, 'skills/foo/linked'), { recursive: true });
    symlinkSync('../../../shared/SKILL.md', join(checkout, 'skills/foo/linked/SKILL.md'));
    commitAll(checkout);
    execFileSync('git', ['-C', checkout, 'sparse-checkout', 'set', '--cone', 'skills']);
    await cache.set(acme, 'latest', 'unknown');

    const { errors, output } = await resolve('@use @acme/skills/foo', {
      registries: { '@acme': acme },
      readOnly: false,
    });

    if (withoutGit) {
      // The file of the link is not on the disk, and nothing may fetch it
      expect(errors).toContain('Cannot resolve registry import');
      expect(existsSync(join(checkout, 'shared'))).toBe(false);
      return;
    }
    expect(errors).toBe('');
    expect(output).toContain('BODY-shared');
  }, 30000);
});

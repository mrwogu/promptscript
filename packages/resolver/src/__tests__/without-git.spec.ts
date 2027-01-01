import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { parse } from '@promptscript/parser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEditorResolver } from '../editor-resolver.js';
import { RegistryCache } from '../registry-cache.js';
import { isEditorRegistry } from '../repository-files.js';
import { createResolver } from '../resolver.js';
import type { ResolvedAST, Resolver, ResolverOptions } from '../resolver.js';
import {
  getVendorRepositoryRelativePath,
  hashVendorRepository,
  readCheckedOutCommit,
  VENDOR_GIT_DIR,
  VENDOR_MANIFEST_FILE,
} from '../vendor-manifest.js';
import { EDITOR_LIMITS } from '../editor-limits.js';
import { lowerLimits } from './lower-limits.js';
import { assertVerifiedResolution, isWithoutGit, withoutGit } from '../without-git.js';

const META = '@meta { id: "t" syntax: "1.6.0" }';
const ACME = 'https://github.com/acme/standards';
const SECRET = 'KEPT-OUT';
const AUTHOR = ['-c', 'user.name=t', '-c', 'user.email=t@example.com'];

// A shell script stands in for Git, which Windows does not start
describe.skipIf(process.platform === 'win32')('a resolver without Git', () => {
  let root: string;
  let project: string;
  let cacheDir: string;
  let vendorDir: string;
  let checkout: string;
  let commit: string;
  let gitLog: string;

  beforeEach(async () => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'prs-without-git-')));
    project = join(root, 'project');
    cacheDir = join(root, 'cache');
    vendorDir = join(project, 'vendor');
    gitLog = join(root, 'git.log');
    const cache = new RegistryCache(cacheDir);
    checkout = cache.getCachePath(ACME, 'v1.0.0');
    write(checkout, {
      'a.prs': `${META}\n@context { a: "FROM-REGISTRY" }`,
      'skills/one/SKILL.md': '---\nname: one\ndescription: d\n---\nSKILL-TEXT\n',
    });
    commit = commitAll(checkout);
    await cache.set(ACME, 'v1.0.0', commit);
    write(root, {
      'project/project.prs': `${META}\n@use @acme/a@v1.0.0\n`,
      'home/x': '',
      'bin/git': `#!/bin/sh\necho "$@" >> '${gitLog}'\nexit 1\n`,
    });
    chmodSync(join(root, 'bin/git'), 0o755);
    vi.stubEnv('HOME', join(root, 'home'));
    vi.stubEnv('PATH', `${join(root, 'bin')}${delimiter}${process.env['PATH'] ?? ''}`);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  });

  function write(directory: string, files: Record<string, string>): void {
    for (const [name, content] of Object.entries(files)) {
      mkdirSync(dirname(join(directory, name)), { recursive: true });
      writeFileSync(join(directory, name), content);
    }
  }

  function commitAll(folder: string): string {
    const git = (...args: string[]): string =>
      execFileSync('git', ['-C', folder, ...args], { encoding: 'utf-8' }).trim();
    git('init', '-q');
    git('add', '-A');
    git(...AUTHOR, 'commit', '-qm', 't');
    return git('rev-parse', 'HEAD');
  }

  /** Move the cached copy into the vendor folder. */
  async function vendorCopy(integrity?: string): Promise<string> {
    const path = getVendorRepositoryRelativePath(ACME);
    const folder = join(vendorDir, path);
    mkdirSync(dirname(folder), { recursive: true });
    renameSync(checkout, folder);
    rmSync(join(folder, '.prs-registry-meta.json'));
    renameSync(join(folder, '.git'), join(folder, VENDOR_GIT_DIR));
    const entry = {
      version: 'v1.0.0',
      commit,
      path,
      integrity: integrity ?? (await hashVendorRepository(folder)),
    };
    write(vendorDir, {
      [VENDOR_MANIFEST_FILE]: JSON.stringify({ version: 1, dependencies: { [ACME]: entry } }),
    });
    return folder;
  }

  const lockfile = (locked = commit): ResolverOptions['lockfile'] => ({
    version: 1,
    dependencies: { [ACME]: { version: 'v1.0.0', commit: locked, integrity: 'sha256-x' } },
  });

  function editorResolver(options: Partial<ResolverOptions> = {}): Resolver {
    return createEditorResolver(projectOptions(options));
  }

  function projectOptions(options: Partial<ResolverOptions> = {}): ResolverOptions {
    return {
      registryPath: join(project, 'registry'),
      localPath: project,
      projectRoot: project,
      registries: { '@acme': ACME },
      cacheDir,
      lockfile: lockfile(),
      ...options,
    };
  }

  async function resolve(
    options: Partial<ResolverOptions> = {},
    resolver = editorResolver(options)
  ): Promise<{ errors: string; output: string; result: ResolvedAST }> {
    const result = await resolver.resolve(join(project, 'project.prs'));
    return {
      errors: result.errors.map((error) => error.message).join('\n'),
      output: JSON.stringify(result.canonicalAst),
      result,
    };
  }

  /** All files below the root and what they hold, to see any change. */
  function snapshot(): string {
    const hash = createHash('sha256');
    const names = readdirSync(root, { recursive: true, withFileTypes: true })
      .map((entry) => `${entry.isFile() ? 'file' : 'other'} ${join(entry.parentPath, entry.name)}`)
      .sort((left, right) => (left < right ? -1 : 1));
    for (const name of names) {
      hash.update(name);
      if (name.startsWith('file ')) hash.update(readFileSync(name.slice('file '.length)));
    }
    return hash.digest('hex');
  }

  describe.each([
    ['cached', false],
    ['vendored', true],
  ])('with a %s copy', (_name, isVendored) => {
    const options = async (): Promise<Partial<ResolverOptions>> => {
      if (!isVendored) return {};
      await vendorCopy();
      return { vendorDir };
    };

    it('should read it, start no Git and change no file', async () => {
      const used = await options();
      const before = snapshot();

      const { errors, output, result } = await resolve(used);

      expect(errors).toBe('');
      expect(output).toContain('FROM-REGISTRY');
      expect(result.unverified).toEqual([ACME]);
      expect(existsSync(gitLog)).toBe(false);
      expect(snapshot()).toBe(before);
    });

    it('should start Git when only the name of the option is given', async () => {
      const named = { withoutGit: true, 'promptscript.withoutGit': true, WITHOUT_GIT: true };
      vi.stubEnv('WITHOUT_GIT', 'true');
      vi.stubEnv('PROMPTSCRIPT_WITHOUT_GIT', 'true');

      const used = projectOptions({ ...(await options()), ...named, readOnly: true });
      const { result } = await resolve({}, createResolver(used));

      expect(existsSync(gitLog)).toBe(true);
      expect(result.errors).not.toEqual([]);
      expect(result.unverified).toBeUndefined();
    });

    it('should refuse another commit than the locked one', async () => {
      const used = await options();

      const { errors, output } = await resolve({ ...used, lockfile: lockfile('b'.repeat(40)) });

      expect(errors).toMatch(/does not match locked commit|out of sync with the lockfile/);
      expect(output).not.toContain('FROM-REGISTRY');
      expect(existsSync(gitLog)).toBe(false);
    });

    it('should refuse a link out of the copy', async () => {
      write(root, { 'elsewhere.prs': `${META}\n@context { a: "${SECRET}" }` });
      rmSync(join(checkout, 'a.prs'));
      symlinkSync(join(root, 'elsewhere.prs'), join(checkout, 'a.prs'));
      const used = isVendored ? { vendorDir } : {};
      if (isVendored) await vendorCopy('sha256-x').catch(() => undefined);

      const { errors, output } = await resolve(used);

      expect(errors).toMatch(/resolves outside the repository|[Ss]ymbolic links/);
      expect(output).not.toContain(SECRET);
    });
  });

  it('should refuse a vendored copy whose files do not have the hash of the manifest', async () => {
    const folder = await vendorCopy();
    write(folder, { 'a.prs': `${META}\n@context { a: "CHANGED" }` });

    const { errors, output, result } = await resolve({ vendorDir });

    expect(errors).toContain('do not match the manifest');
    expect(output).not.toContain('CHANGED');
    expect(result.unverified).toEqual([ACME]);
  });

  it('should refuse a vendored copy with links in its Git data', async () => {
    const folder = await vendorCopy();
    symlinkSync(join(root, 'home/x'), join(folder, VENDOR_GIT_DIR, 'linked'));

    const { errors } = await resolve({ vendorDir });

    expect(errors).toContain('Symbolic links are not allowed in vendor Git metadata');
  });

  it('should refuse a vendored copy whose Git data is a file', async () => {
    const folder = await vendorCopy();
    rmSync(join(folder, VENDOR_GIT_DIR), { recursive: true });
    write(folder, { [VENDOR_GIT_DIR]: 'gitdir: ../elsewhere' });

    const { errors } = await resolve({ vendorDir });

    expect(errors).toContain('Invalid vendor Git metadata directory');
  });

  it.each([
    ['is a link', (file: string): void => symlinkSync(join(root, 'recorded.json'), file)],
    ['is no JSON', (file: string): void => writeFileSync(file, '{')],
    ['holds no commit', (file: string): void => writeFileSync(file, '{ "commit": 1 }')],
    ['holds only a text', (file: string): void => writeFileSync(file, '"x"')],
  ])('should refuse a cached copy whose record %s', async (_name, change) => {
    const file = join(checkout, '.prs-registry-meta.json');
    renameSync(file, join(root, 'recorded.json'));
    change(file);

    const { errors } = await resolve();

    expect(errors).toContain('does not match locked commit');
  });

  it('should not clone a missing copy', async () => {
    rmSync(checkout, { recursive: true });

    const { errors, result } = await resolve();

    expect(errors).toContain('not available in the existing cache');
    expect(result.unverified).toEqual([]);
    expect(existsSync(gitLog)).toBe(false);
  });

  it('should refuse each way to Git', async () => {
    const resolver = editorResolver() as unknown as {
      getGitRegistry(url: string): unknown;
      hasImportedFiles(cachePath: string, folder: string): Promise<boolean>;
      verifyCacheCommit(cachePath: string, commit: string): Promise<void>;
    };

    expect(() => resolver.getGitRegistry(ACME)).toThrow('may not start Git');
    await expect(resolver.hasImportedFiles(checkout, 'skills')).rejects.toThrow('may not start');
    await expect(resolver.verifyCacheCommit(checkout, commit)).rejects.toThrow('may not start');
    expect(existsSync(gitLog)).toBe(false);
  });

  it('should not wait for a command which changes the copy', async () => {
    write(project, { 'project.prs': `${META}\n@use @acme/skills/one/SKILL.md@v1.0.0\n` });
    write(checkout, { '.git/prs-changing': '\n' });

    const { errors } = await resolve();

    expect(errors).toContain('Another command changes the cached copy');
  });

  it('should tell that a copy lacks the imported folder', async () => {
    rmSync(join(checkout, 'skills'), { recursive: true });
    write(project, { 'project.prs': `${META}\n@use @acme/skills/one/SKILL.md@v1.0.0\n` });

    const { errors } = await resolve();

    expect(errors).toContain('does not have all files');
  });

  it('should compare the hashes of references without Git', async () => {
    const hash = `sha256-${createHash('sha256')
      .update(readFileSync(join(checkout, 'a.prs')))
      .digest('hex')}`;
    const references = {
      [`${ACME}\0a.prs\0v1.0.0`]: { hash, size: 1, lockedAt: '2026-01-01T00:00:00Z' },
    };
    const withReferences = { ...lockfile()!, references };

    write(project, { 'project.prs': `${META}\n@context { a: "1" }` });
    const resolver = editorResolver({ lockfile: withReferences });

    const errors = await resolver.verifyReferenceHashes(withReferences);
    const { result } = await resolve({}, resolver);

    expect(errors.map((error) => error.message)).toEqual([]);
    expect(result.unverified).toEqual([ACME]);
    expect(existsSync(gitLog)).toBe(false);
  });

  it('should compare the hashes of references in a vendored copy', async () => {
    await vendorCopy();
    const hash = `sha256-${createHash('sha256').update('x').digest('hex')}`;
    const entry = { hash, size: 1, lockedAt: '2026-01-01T00:00:00Z' };
    const errorsFor = async (locked: object): Promise<string[]> => {
      const references = { [`${ACME}\0a.prs\0v1.0.0`]: entry, 'not a key': entry };
      const withReferences = { ...lockfile()!, references, ...locked };
      const errors = await editorResolver({ vendorDir }).verifyReferenceHashes(withReferences);
      return errors.map(({ message }) => message);
    };

    expect(await errorsFor({})).toEqual([expect.stringContaining('hash mismatch: a.prs')]);
    expect(await errorsFor({ dependencies: {} })).toEqual([
      expect.stringContaining('Vendored reference repository is not pinned'),
    ]);
    expect(existsSync(gitLog)).toBe(false);
  });

  it('should list a vendored copy whose references could not be compared', async () => {
    const folder = await vendorCopy('sha256-other');
    write(project, { 'project.prs': META });
    const entry = { hash: 'sha256-x', size: 1, lockedAt: '2026-01-01T00:00:00Z' };
    const locked = { ...lockfile()!, references: { [`${ACME}\0a.prs\0v1.0.0`]: entry } };
    const resolver = editorResolver({ vendorDir });

    const errors = await resolver.verifyReferenceHashes(locked);
    const { result } = await resolve({}, resolver);

    expect(existsSync(folder)).toBe(true);
    expect(errors[0]?.message).toContain('do not match the manifest');
    expect(result.unverified).toEqual([ACME]);
  });

  it('should list no repository for a project without one', async () => {
    write(project, { 'project.prs': `${META}\n@context { a: "1" }` });

    const { result } = await resolve();

    expect(result.unverified).toEqual([]);
  });

  describe('the list of repositories which are not verified', () => {
    const FAILING = {
      'skills/two/SKILL.md': '---\nname: two\ndescription: d\nreferences: [missing.md]\n---\nTWO\n',
    };
    const BROKEN = `${META}\n@use ./missing\n`;
    const BROKEN_SKILL = { '@skills/own/SKILL.md': '---\nname: [\n---\nCORE\n' };

    it('should have a copy whose import fails after the read', async () => {
      write(checkout, FAILING);
      write(project, {
        'mid.prs': `${META}\n@use @acme/skills/two@v1.0.0\n`,
        'project.prs': `${META}\n@use ./mid\n`,
      });

      const { errors, result } = await resolve();

      expect(errors).toContain('missing.md');
      expect(result.unverified).toEqual([ACME]);
    });

    it('should have it also when another file of the project was read before', async () => {
      write(checkout, FAILING);
      write(project, {
        'mid.prs': `${META}\n@use @acme/skills/two@v1.0.0\n`,
        'project.prs': `${META}\n@use ./mid\n`,
        'other.prs': `${META}\n@use ./mid\n`,
        'plain.prs': `${META}\n@context { a: "1" }\n`,
      });
      const resolver = editorResolver();
      await resolve({}, resolver);

      const other = await resolver.resolve(join(project, 'other.prs'));
      const again = await resolver.resolve(join(project, 'other.prs'));
      const plain = await resolver.resolve(join(project, 'plain.prs'));

      expect(other.unverified).toEqual([ACME]);
      expect(again.unverified).toEqual([ACME]);
      expect(plain.unverified).toEqual([]);
    });

    it('should have a copy which only the look for the syntax version read', async () => {
      write(project, {
        'mid.prs': `@meta { id: "t" syntax: "1.4.0" }\n@use @acme/a@v1.0.0\n`,
        'project.prs': `@meta { id: "t" syntax: "1.4.0" }\n@use ./mid\n`,
      });
      const resolver = editorResolver();

      const first = await resolver.resolve(join(project, 'project.prs'));
      const mid = await resolver.resolve(join(project, 'mid.prs'));

      expect(first.unverified).toEqual([ACME]);
      expect(mid.unverified).toEqual([ACME]);
    });

    it.each([
      ['an import', '@use @core/base', { '@core/base.prs': `${META}\n@context { a: "CORE" }` }],
      ['a failing import', '@use @core/base', { '@core/base.prs': BROKEN }],
      [
        'a skill',
        '@skills { own: {} }',
        { '@skills/own/SKILL.md': '---\nname: own\ndescription: d\n---\nCORE\n' },
      ],
      ['a skill which can not be parsed', '@skills { own: {} }', BROKEN_SKILL],
      [
        'such a skill of an imported file',
        '@use ./mid',
        { ...BROKEN_SKILL, '../project/mid.prs': `${META}\n@skills { own: {} }\n` },
      ],
    ])('should have the default registry for %s', async (_name, source, files) => {
      const registryPath = join(root, 'default-registry');
      write(registryPath, files);
      write(project, { 'project.prs': `${META}\n${source}\n` });
      const repoUrl = 'https://github.com/acme/default';

      const { result } = await resolve({
        registryPath,
        referenceRoots: { [repoUrl]: [registryPath] },
      });

      expect(result.unverified).toEqual([repoUrl]);
    });
  });

  it.each([
    ['is outside', (): string => join(root, 'elsewhere')],
    [
      'is a link to a folder outside',
      (): string => {
        symlinkSync(join(root, 'elsewhere'), join(project, 'linked'));
        return join(project, 'linked');
      },
    ],
  ])('should not read the manifest of a vendor folder which %s', async (_name, place) => {
    write(root, { [`elsewhere/${VENDOR_MANIFEST_FILE}`]: SECRET });

    const { errors, result } = await resolve({ vendorDir: place() });

    expect(errors).toContain('The vendor folder leads out of the project');
    expect(errors).not.toContain('elsewhere');
    expect(result.unverified).toEqual([]);
  });

  describe('the registry folder', () => {
    const FILES = { '@core/base.prs': `${META}\n@context { a: "${SECRET}" }` };
    const place = {
      outside: (): string => join(root, 'elsewhere'),
      linked: (): string => {
        symlinkSync(join(root, 'elsewhere'), join(project, 'linked'));
        return join(project, 'linked');
      },
    };

    beforeEach(() => {
      write(join(root, 'elsewhere'), FILES);
      write(project, { 'project.prs': `${META}\n@inherit @core/base\n` });
    });

    it.each(['outside', 'linked'] as const)('should not be read when it is %s', async (kind) => {
      const { errors, output, result } = await resolve({ registryPath: place[kind]() });

      expect(errors).toContain('The registry folder is outside of the project');
      expect(output).not.toContain(SECRET);
      expect(result.ast).toBeNull();
      expect(result.unverified).toEqual([]);
    });

    it('should not be followed when a link names the network', () => {
      symlinkSync('//host/share', join(project, 'network'));
      symlinkSync('network', join(project, 'linked'));

      expect(isEditorRegistry(join(project, 'network'), project, [cacheDir])).toBe(false);
      expect(isEditorRegistry(join(project, 'linked/sub'), project, [cacheDir])).toBe(false);
    });

    it('should be allowed as a link to a folder of the project, and when it is missing', () => {
      mkdirSync(join(project, 'own'));
      symlinkSync('own', join(project, 'linked'));

      expect(isEditorRegistry(join(project, 'linked'), project, [])).toBe(true);
      expect(isEditorRegistry(join(project, 'missing/sub'), project, [])).toBe(true);
      expect(isEditorRegistry(project, project, [])).toBe(true);
    });

    it('should be allowed beside the project when one repository has both', () => {
      write(project, { '.git/HEAD': 'x', 'sub/x': '', 'own/x': '' });
      symlinkSync(project, join(root, 'alias'));
      symlinkSync(join(project, 'sub'), join(root, 'sub'));
      const isAllowed = (registry: string, projectRoot: string): boolean =>
        isEditorRegistry(join(root, registry), join(root, projectRoot), []);

      expect(isAllowed('project/own', 'project/sub')).toBe(true);
      expect(isAllowed('alias/own', 'alias/sub')).toBe(true);
      expect(isAllowed('project/own', 'sub')).toBe(true);
      // This is beside the link and not in the repository
      expect(isAllowed('own', 'sub')).toBe(false);
    });

    it.each([
      ['a folder of the project', (): Partial<ResolverOptions> => ({})],
      [
        'the checkout of the registry',
        (): Partial<ResolverOptions> => ({
          registryRepository: { directory: place.outside(), urls: ['https://github.com/a/b'] },
        }),
      ],
      ['in the cache', (): Partial<ResolverOptions> => ({ cacheDir: root })],
    ])('should be read when it is %s', async (name, options) => {
      const registryPath = name.includes('project') ? join(project, 'own') : place.outside();
      write(registryPath, FILES);

      const { errors, output, result } = await resolve({ registryPath, ...options() });

      expect(errors).toBe('');
      expect(output).toContain(SECRET);
      expect(result.unverified).toEqual(
        name.includes('checkout') ? ['https://github.com/a/b'] : []
      );
    });

    it.each(['//host/share', String.raw`\\host\share`])(
      'should not be on the network: %s',
      (path) => {
        expect(isEditorRegistry(path, project, [cacheDir])).toBe(false);
        expect(isEditorRegistry(`${path}/registry`, path, [])).toBe(process.platform !== 'win32');
      }
    );
  });

  it('should keep its own list of the repositories which are not verified', async () => {
    const resolver = editorResolver();
    const { result } = await resolve({}, resolver);

    expect(() => (result.unverified as string[]).push('https://x.example')).toThrow(TypeError);
    result.unverified = [];
    const { result: again } = await resolve({}, resolver);

    expect(again).toBe(result);
    expect(again.unverified).toEqual([ACME]);
  });

  it('should not tell whether a file outside is there', async () => {
    write(root, { 'cache/there.md': 'x' });
    const reference = { hash: 'sha256-x', size: 1, lockedAt: '2026-01-01T00:00:00Z' };
    const messages = await Promise.all(
      ['../there.md', '../not-there.md'].map(async (path) => {
        const locked = { ...lockfile()!, references: { [`${ACME}\0${path}\0v1.0.0`]: reference } };
        const errors = await editorResolver().verifyReferenceHashes(locked);
        return errors.map(({ message }) => message.replace(path, 'PATH'));
      })
    );

    expect(messages[0]).toEqual(['Reference path escapes its repository: PATH']);
    expect(messages[1]).toEqual(messages[0]);
  });

  describe('a link which leads out of a copy', () => {
    const KINDS = ['there', 'not-there'];

    /** The errors for a link to a file or folder outside which exists, and to one which does not. */
    async function errorsFor(
      name: string,
      used: string,
      options: () => Promise<Partial<ResolverOptions>> = async () => ({})
    ): Promise<string[]> {
      write(root, { 'there/SKILL.md': `---\nname: s\n---\n${SECRET}\n`, 'there/a.prs': META });
      write(project, { 'project.prs': `${META}\n@use @acme/${used}@v1.0.0\n` });
      mkdirSync(dirname(join(checkout, name)), { recursive: true });
      const messages: string[] = [];
      for (const kind of KINDS) {
        rmSync(join(checkout, name), { force: true });
        symlinkSync(join(root, kind, name.endsWith('.md') ? 'SKILL.md' : ''), join(checkout, name));
        const { errors, output } = await resolve(await options());
        expect(output).not.toContain(SECRET);
        messages.push(errors);
      }
      return messages;
    }

    it.each([
      ['an imported folder', 'folder', 'folder', 'resolves outside the repository'],
      ['a folder on the way', 'way', 'way/a', 'resolves outside the repository'],
      ['a skill in an imported folder', 'many/s/SKILL.md', 'many', 'links outside the repository'],
      ['an imported skill', 'one/SKILL.md', 'one', 'links outside the repository'],
    ])('should be refused the same way without a target: %s', async (_name, name, used, text) => {
      const [there, missing] = await errorsFor(name, used);

      expect(there).toContain(text);
      expect(missing).toBe(there);
    });

    it('should not be looked at for a locked reference', async () => {
      const reference = { hash: 'sha256-x', size: 1, lockedAt: '2026-01-01T00:00:00Z' };
      write(root, { there: 'x' });
      const messages = KINDS.map(async (kind) => {
        symlinkSync(join(root, kind), join(checkout, `${kind}.md`));
        const references = { [`${ACME}\0${kind}.md\0v1.0.0`]: reference };
        const errors = await editorResolver().verifyReferenceHashes({
          ...lockfile()!,
          references,
        });
        return errors.map(({ message }) => message);
      });

      expect(await Promise.all(messages)).toEqual(
        KINDS.map((kind) => [`Reference path escapes its repository: ${kind}.md`])
      );
    });

    it('should be refused in a vendored copy', async () => {
      const folder = await vendorCopy();
      symlinkSync(join(root, 'there'), join(folder, 'link'));

      const { errors } = await resolve({ vendorDir });

      expect(errors).toContain('Symbolic links must resolve inside vendor repositories');
    });

    it.skipIf(process.getuid?.() === 0)(
      'should have the same error when the folder outside is closed',
      async () => {
        const registryPath = join(root, 'default-registry');
        write(registryPath, { '@core/x': '' });
        write(root, {
          'closed/in/a.prs': META,
          'project/project.prs': `${META}\n@use @core/l/in/a\n`,
        });
        symlinkSync(join(root, 'closed'), join(registryPath, '@core/l'));
        const registryRepository = { directory: registryPath, urls: [ACME] };

        const { errors: open } = await resolve({ registryPath, registryRepository });
        chmodSync(join(root, 'closed'), 0o000);
        const { errors: closed } = await resolve({ registryPath, registryRepository });
        chmodSync(join(root, 'closed'), 0o755);

        expect(open).toContain('is not a file of the registry');
        expect(closed).toBe(open);
      }
    );
  });

  it('should take a SKILL.md of the registry whose link has no target for missing, as prs does', async () => {
    const registryPath = join(project, 'registry');
    mkdirSync(join(registryPath, '@skills/s'), { recursive: true });
    symlinkSync('missing.md', join(registryPath, '@skills/s/SKILL.md'));
    write(project, { 'project.prs': `${META}\n@skills { s: { description: "d" } }\n` });

    const { errors } = await resolve();
    const plain = await createResolver(projectOptions()).resolve(join(project, 'project.prs'));

    expect(errors).toBe(plain.errors.map(({ message }) => message).join('\n'));
    expect(errors).not.toContain('outside the repository');
  });

  it('should not read metadata of the cache which is too large or a link', async () => {
    const file = join(checkout, '.prs-registry-meta.json');
    const text = readFileSync(file, 'utf-8');
    writeFileSync(file, text.padEnd(EDITOR_LIMITS.fileBytes + 1, ' '));
    const { errors: large } = await resolve();
    writeFileSync(join(root, 'meta'), text);
    rmSync(file);
    symlinkSync(join(root, 'meta'), file);

    const { errors: linked } = await resolve();

    expect(large).toContain('does not match locked commit');
    expect(linked).toContain('does not match locked commit');
  });

  it('should have an error for an entry file out of its registry', async () => {
    const result = await editorResolver().resolve('@core/../../outside');

    expect(result.errors.map(({ message }) => message).join()).toContain('Path traversal');
    expect(result.unverified).toEqual([]);
  });

  describe('an error which stops the resolution', () => {
    it('should be in the result', async () => {
      write(project, {
        'project.prs': `${META}\n@use @acme/a@v1.0.0\n@use ./loop\n`,
        'loop.prs': `${META}\n@use ./project\n`,
      });

      const { errors, result } = await resolve();

      expect(errors).toContain('Circular dependency detected');
      expect(result.ast).toBeNull();
      expect(result.unverified).toEqual([ACME]);
    });

    it('should have no files of imports from an earlier call', async () => {
      const text = `${META}\n@use ./a\n`;
      write(project, { 'project.prs': `${META}\n@use ./b\n`, 'b.prs': text, 'a.prs': META });
      const resolver = editorResolver();
      const written = parse(text, { filename: join(project, 'b.prs') }).ast!.uses[0]!.path;
      const { imports } = await resolver.resolve(join(project, 'project.prs'));
      write(project, { 'project.prs': `${META}\n@use ./b\n@use ./project\n` });
      resolver.invalidate([join(project, 'project.prs')]);

      const stopped = await resolver.resolve(join(project, 'project.prs'));

      expect(imports?.targetOf(written)).toBe(join(project, 'a.prs'));
      expect(stopped.ast).toBeNull();
      expect(stopped.imports?.targetOf(written)).toBeUndefined();
    });

    it('should not name the folder where a link leads', async () => {
      write(root, { 'elsewhere/SKILL.md': `---\nname: s\n---\n${SECRET}\n` });
      symlinkSync(join(root, 'elsewhere'), join(project, 'folder'));
      write(project, { 'project.prs': `${META}\n@use ./folder/SKILL.md\n` });

      const { errors } = await resolve();
      const plain = await createResolver(projectOptions()).resolve(join(project, 'project.prs'));

      expect(errors).toContain('Link not allowed');
      expect(errors).not.toContain('elsewhere');
      expect(plain.errors.map(({ message }) => message).join()).toContain('elsewhere');
    });
  });

  it.each([
    ['a local skill', 'skills/s/SKILL.md'],
    ['a universal skill', '.agents/skills/s/SKILL.md'],
  ])('should not open the file outside to which %s links', async (_name, file) => {
    write(root, { secret: `---\nname: s\ndescription: d\n---\n${SECRET}\n` });
    mkdirSync(dirname(join(project, file)), { recursive: true });
    symlinkSync(join(root, 'secret'), join(project, file));
    write(project, { 'project.prs': `${META}\n@skills { s: { description: "d" } }\n` });
    const looked: string[] = [];
    const isGeneratedCopy = (path: string): boolean => looked.push(path) < 0;

    const { errors } = await resolve({ skills: { universalDir: '.agents', isGeneratedCopy } });

    expect(errors).toContain('Link not allowed');
    expect(looked).toEqual([]);
  });

  it('should not read a skill ignore file which is a link to the outside', async () => {
    write(root, { ignore: `${SECRET}\n` });
    write(project, {
      'skills/s/SKILL.md': '---\nname: s\ndescription: d\n---\nS\n',
      'project.prs': `${META}\n@skills { s: { description: "d" } }\n`,
    });
    symlinkSync(join(root, 'ignore'), join(project, 'skills/s/.skillignore'));

    const { errors, result } = await resolve();

    expect(errors).toContain('Link not allowed');
    expect(result.ast).toBeNull();
  });

  it('should not read a vendor manifest which is a link to the outside', async () => {
    await vendorCopy();
    renameSync(join(vendorDir, VENDOR_MANIFEST_FILE), join(root, 'manifest'));
    symlinkSync(join(root, 'manifest'), join(vendorDir, VENDOR_MANIFEST_FILE));

    const { errors, output } = await resolve({ vendorDir });

    expect(errors).toContain('not a regular file');
    expect(output).not.toContain('FROM-REGISTRY');
  });

  it.each([
    ['the skill ignore file', '.skillignore'],
    ['a listed reference', 'notes.md'],
    ['a listed script', 'run.sh'],
  ])('should not wait for %s of a skill which is a pipe', async (_name, file) => {
    write(project, {
      'skills/s/SKILL.md':
        '---\nname: s\ndescription: d\nreferences: [notes.md]\nscripts: [run.sh]\n---\nS\n',
      'project.prs': `${META}\n@skills { s: { description: "d" references: ["notes.md"] } }\n`,
      ...(file === 'notes.md' ? {} : { 'notes.md': 'n', 'skills/s/notes.md': 'n' }),
      ...(file === 'run.sh' ? {} : { 'skills/s/run.sh': 'echo\n' }),
    });
    execFileSync('mkfifo', [join(project, 'skills/s', file)]);

    const { errors } = await resolve();

    expect(errors).toContain(file);
  });

  it('should not wait for a locked reference which is a pipe', async () => {
    execFileSync('mkfifo', [join(checkout, 'pipe.md')]);
    const reference = { hash: 'sha256-x', size: 1, lockedAt: '2026-01-01T00:00:00Z' };
    const locked = { ...lockfile()!, references: { [`${ACME}\0pipe.md\0v1.0.0`]: reference } };

    const errors = await editorResolver().verifyReferenceHashes(locked);

    expect(errors.map(({ message }) => message).join()).toContain('Not a regular file');
  });

  describe('the limits', () => {
    it.each([
      ['a .prs file', 'big.prs', '@use ./big'],
      ['a skill', 'big/SKILL.md', '@use ./big/SKILL.md'],
      ['a folder with a skill', 'big/SKILL.md', '@use ./big'],
    ])('should refuse %s which is too large', async (_name, file, source) => {
      write(project, {
        [file]: '#'.repeat(EDITOR_LIMITS.fileBytes + 1),
        'project.prs': `${META}\n${source}\n`,
      });

      const { errors } = await resolve();

      expect(errors).toContain('File is too large for an editor');
    });

    it.each([
      ['a .prs file', 'pipe.prs', '@use ./pipe'],
      ['a skill', 'pipe/SKILL.md', '@use ./pipe/SKILL.md'],
      ['a folder with a skill', 'pipe/SKILL.md', '@use ./pipe'],
    ])('should not wait for %s which is a pipe', async (_name, file, source) => {
      mkdirSync(dirname(join(project, file)), { recursive: true });
      execFileSync('mkfifo', [join(project, file)]);
      write(project, { 'project.prs': `${META}\n${source}\n` });

      const { errors } = await resolve();

      expect(errors).toContain('Not a regular file');
    });

    it('should stop when too many files are resolved', async () => {
      lowerLimits({ files: 6 });
      const uses = [0, 1, 2];
      const layer = (next: string): string =>
        `${META}\n@skills {\n  s: { description: "d" content: "x" }\n${
          next ? uses.map((index) => `  @use ./${next}${index} as p${index}`).join('\n') : ''
        }\n}\n`;
      write(project, {
        'project.prs': layer('a'),
        ...Object.fromEntries(
          uses.flatMap((index) => [
            [`a${index}.prs`, layer('b')],
            [`b${index}.prs`, layer('')],
          ])
        ),
      });
      const resolver = editorResolver();

      const { errors, result } = await resolve({}, resolver);
      const small = await resolver.resolve(join(project, 'b0.prs'));

      expect(errors).toBe('Too much work for an editor: more than 6 files to resolve.');
      expect(result.ast).toBeNull();
      expect(small.errors).toEqual([]);
    });

    const chain = (count: number): Record<string, string> =>
      Object.fromEntries(
        Array.from({ length: count }, (_, index) => [
          index ? `f${index}.prs` : 'project.prs',
          `${META}\n${index + 1 < count ? `@use ./f${index + 1}` : '@context { a: "1" }'}\n`,
        ])
      );

    it('should count the skills which are found in folders once', async () => {
      const skill = (name: string): [string, string] => [
        `skills/${name}/SKILL.md`,
        `---\nname: ${name}\ndescription: d\n---\nS\n`,
      ];
      lowerLimits({ files: 6 });
      const names = ['s0', 's1', 's2', 's3'];
      write(project, {
        ...Object.fromEntries(names.map(skill)),
        'project.prs': `${META}\n@use ./a\n`,
        'a.prs': `${META}\n@skills { s0: { description: "d" } }\n`,
      });

      const { errors } = await resolve();
      write(project, Object.fromEntries([skill('more')]));
      const { errors: errorsOfOneMore } = await resolve();

      expect(errors).toBe('');
      expect(errorsOfOneMore).toContain('files to resolve');
    });

    it.each([
      ['too large', 'File is too large for an editor'],
      ['a pipe', 'Not a regular file'],
    ])('should tell that a found SKILL.md is %s', async (kind, message) => {
      const file = join(project, 'skills/s/SKILL.md');
      write(project, { 'project.prs': META, 'skills/s/SKILL.md': '' });
      if (kind === 'a pipe') {
        rmSync(file);
        execFileSync('mkfifo', [file]);
      } else {
        writeFileSync(file, '#'.repeat(EDITOR_LIMITS.fileBytes + 1));
      }

      const { errors } = await resolve();

      expect(errors).toContain(message);
    });

    it('should tell that the files of the references are too large together', async () => {
      lowerLimits({ totalBytes: 1 });
      const hash = `sha256-${'0'.repeat(64)}`;
      const references = {
        [`${ACME}\0a.prs\0v1.0.0`]: { hash, size: 1, lockedAt: '2026-01-01T00:00:00Z' },
      };

      const errors = await editorResolver().verifyReferenceHashes({ ...lockfile()!, references });

      expect(errors.map(({ message }) => message)).toEqual([
        expect.stringContaining('more than 1 bytes to read'),
      ]);
    });

    it.each(['CLAUDE.md', '.clinerules', 'commands/c.md'])(
      'should tell that %s of an imported folder is too large',
      async (name) => {
        write(checkout, { [`native/${name}`]: '#'.repeat(EDITOR_LIMITS.fileBytes + 1) });
        write(project, { 'project.prs': `${META}\n@use @acme/native@v1.0.0\n` });

        const { errors } = await resolve();

        expect(errors).toContain('File is too large for an editor');
      }
    );

    it.each(['big.prs', 'big.md'])(
      'should know the file of %s, which is too large',
      async (name) => {
        const source = `${META}\n@use @acme/${name}@v1.0.0\n`;
        write(checkout, { [name]: '#'.repeat(EDITOR_LIMITS.fileBytes + 1) });
        write(project, { 'project.prs': source });
        const written = parse(source, { filename: join(project, 'project.prs') }).ast!.uses[0]!
          .path;

        const { errors, result } = await resolve();

        expect(errors).toContain('File is too large for an editor');
        expect(result.errors[0]!.location?.file).toBe(join(project, 'project.prs'));
        expect(result.imports?.targetOf(written)).toBe(join(checkout, name));
      }
    );

    it('should count all files of a vendored copy, apart from the files which are resolved', async () => {
      write(checkout, { 'asset.bin': 'x'.repeat(8000) });
      await vendorCopy();
      const source = `${META}\n@use @acme/a@v1.0.0\n@use @acme/skills/one@v1.0.0\n`;
      write(project, { 'project.prs': source });

      lowerLimits({ fileBytes: 4000, totalBytes: 8000, hashedBytes: 12_000 });
      const { errors } = await resolve({ vendorDir });
      lowerLimits({ hashedBytes: 8000 });
      const { errors: errorsOfLess } = await resolve({ vendorDir });

      expect(errors).toBe('');
      expect(errorsOfLess).toContain('bytes in vendored copies');
    });

    it.each(['1.6.0', '1.4.0'])(
      'should look at the time between the statements of a file with syntax %s',
      async (syntax) => {
        write(project, {
          'project.prs': `@meta { id: "t" syntax: "${syntax}" }\n@context { a: "1" }\n@extend context { a: "2" }\n`,
        });
        let now = 0;
        vi.spyOn(performance, 'now').mockImplementation(() => now);
        const resolver = editorResolver();
        const internals = resolver as unknown as {
          resolveStatements(...args: unknown[]): Promise<unknown>;
        };
        const statements = internals.resolveStatements.bind(resolver);
        let isLeft = false;
        vi.spyOn(internals, 'resolveStatements').mockImplementation(async (...args) => {
          now = EDITOR_LIMITS.milliseconds + 1;
          const result = await statements(...args);
          isLeft = true;
          return result;
        });

        const { errors } = await resolve({}, resolver);
        vi.restoreAllMocks();

        expect(errors).toContain('ms.');
        expect(isLeft).toBe(false);
      }
    );

    it('should stop when the imports are too deep', async () => {
      lowerLimits({ depth: 5 });
      write(project, chain(6));

      const { errors } = await resolve();
      const { errors: errorsOfOneLess } = await editorResolver().resolve(join(project, 'f1.prs'));

      expect(errors).toContain('imports which are more than 5 files deep');
      expect(errorsOfOneLess).toEqual([]);
    });

    const uses = (...files: string[]): string =>
      [META, ...files.map((file) => `@use ${file}`), ''].join('\n');

    it.each([
      ['files', { files: 5, uses: 2 }, { files: 4 }, 'more than 4 files to resolve'],
      ['uses', { files: 5, uses: 2 }, { uses: 1 }, 'files which are used again more than 1 times'],
      ['depth', { depth: 5 }, { depth: 4 }, 'more than 4 files deep'],
    ])('should count a file which is used again with all below it: %s', async (...given) => {
      const [, enough, low, message] = given;
      // One way to b has 2 files, the other one 4. The second a comes from the cache
      write(project, {
        'project.prs': uses('./a', './c'),
        'a.prs': uses('./b'),
        'b.prs': META,
        'c.prs': uses('./d'),
        'd.prs': uses('./a'),
      });

      lowerLimits(enough);
      const { errors, result } = await resolve();
      lowerLimits(low);
      const { errors: errorsOfLess } = await resolve();

      expect(errors).toBe('');
      expect(result.canonicalAst).not.toBeNull();
      expect(errorsOfLess).toContain(message);
    });

    it('should count an import of a repository each time', async () => {
      const again = '@acme/a@v1.0.0';
      write(project, { 'project.prs': uses(again, again, again) });

      lowerLimits({ files: 2, uses: 2 });
      const { errors } = await resolve();
      lowerLimits({ uses: 1 });
      const { errors: errorsOfLess } = await resolve();

      expect(errors).toBe('');
      expect(errorsOfLess).toContain('used again more than 1 times');
    });

    it('should resolve many files which share a file with many parts', async () => {
      const numbers = (count: number): number[] => Array.from({ length: count }, (_, i) => i);
      write(project, {
        'project.prs': uses(...numbers(40).map((index) => `./topic${index}`)),
        'common.prs': uses(...numbers(20).map((index) => `./part${index}`)),
        ...Object.fromEntries(numbers(40).map((i) => [`topic${i}.prs`, uses('./common')])),
        ...Object.fromEntries(numbers(20).map((i) => [`part${i}.prs`, META])),
      });

      const { errors, result } = await resolve();

      expect(errors).toBe('');
      expect(result.sources).toHaveLength(62);
    });

    it('should stop when a few files use each other very often', async () => {
      const files = Array.from({ length: 14 }, (_, index) => index);
      write(project, {
        'project.prs': uses('./f0'),
        ...Object.fromEntries(
          files.map((index) => [
            `f${index}.prs`,
            index < 13 ? uses(`./f${index + 1} as a`, `./f${index + 1} as b`) : META,
          ])
        ),
      });

      const { errors } = await resolve();

      expect(errors).toBe(
        'Too much work for an editor: files which are used again more than 5000 times.'
      );
    });

    it('should count the result of an earlier call', async () => {
      write(project, chain(3));
      const resolver = editorResolver();

      const { errors } = await resolve({}, resolver);
      lowerLimits({ uses: 2 });
      const { errors: errorsOfLess } = await resolve({}, resolver);

      expect(errors).toBe('');
      expect(errorsOfLess).toContain('used again more than 2 times');
    });

    it('should count the manifest of the vendor folder, once for all imports', async () => {
      await vendorCopy();
      write(project, { 'project.prs': uses('@acme/a@v1.0.0', '@acme/skills/one@v1.0.0') });
      const manifest = join(vendorDir, VENDOR_MANIFEST_FILE);
      writeFileSync(manifest, readFileSync(manifest, 'utf-8').padEnd(5000));

      lowerLimits({ totalBytes: 6000 });
      const { errors } = await resolve({ vendorDir });
      lowerLimits({ totalBytes: 4999 });
      const { errors: errorsOfLess } = await resolve({ vendorDir });

      expect(errors).toBe('');
      expect(errorsOfLess).toContain('more than 4999 bytes to read');
    });

    it('should stop when it takes too long, also after the last file is read', async () => {
      write(project, chain(3));
      let now = 0;
      vi.spyOn(performance, 'now').mockImplementation(() => now);
      const resolver = editorResolver();
      const { loader } = resolver as unknown as { loader: { load(path: string): Promise<string> } };
      const load = loader.load.bind(loader);
      vi.spyOn(loader, 'load').mockImplementation(async (path) => {
        const text = await load(path);
        if (path.endsWith('f2.prs')) now = EDITOR_LIMITS.milliseconds + 1;
        return text;
      });

      const { errors, result } = await resolve({}, resolver);
      vi.restoreAllMocks();

      expect(errors).toBe('Too much work for an editor: more than 10000 ms.');
      expect(result.ast).toBeNull();
    });

    it('should refuse an unsaved text which is too large', async () => {
      write(project, { 'big.prs': META, 'project.prs': `${META}\n@use ./big\n` });
      const large = '#'.repeat(EDITOR_LIMITS.fileBytes + 1);

      const { errors } = await resolve({
        unsavedText: (path) => (path.endsWith('big.prs') ? large : undefined),
      });

      expect(errors).toContain('File is too large for an editor');
    });

    it('should stop when the unsaved texts are too large together', async () => {
      lowerLimits({ totalBytes: 5000 });
      const names = ['f0', 'f1', 'f2'];
      const text = `${META}\n#`.padEnd(2000, ' ');
      write(project, {
        ...Object.fromEntries(names.map((name) => [`${name}.prs`, META])),
        'project.prs': `${META}\n${names.map((name) => `@use ./${name}`).join('\n')}\n`,
      });

      const { errors } = await resolve({
        unsavedText: (path) => (path.endsWith('project.prs') ? undefined : text),
      });

      expect(errors).toContain('bytes to read');
    });

    it('should stop when the files are too large together', async () => {
      lowerLimits({ totalBytes: 5000 });
      const names = ['f0', 'f1', 'f2'];
      const text = `${META}\n@context { a: "1" }\n#`.padEnd(2000, ' ');
      write(project, {
        ...Object.fromEntries(names.map((name) => [`${name}.prs`, text])),
        'project.prs': `${META}\n${names.map((name) => `@use ./${name}`).join('\n')}\n`,
      });

      const { errors } = await resolve();

      expect(errors).toContain('bytes to read');
    });
  });

  it('should have the commit of a clone without a locked one', async () => {
    vi.unstubAllEnvs();

    expect(await readCheckedOutCommit(checkout)).toBe(commit);
    expect(await readCheckedOutCommit(project)).toBeUndefined();
  });
});

describe('the options of a resolver without Git', () => {
  const OPTIONS: ResolverOptions = { registryPath: 'registry' };

  it('should keep the mark in a copy', () => {
    expect(isWithoutGit(OPTIONS)).toBe(false);
    expect(isWithoutGit({ ...withoutGit(OPTIONS) })).toBe(true);
  });

  it.each([false, 'true', 1, null])('should refuse the value %s for the mark', (value) => {
    const [key] = Object.getOwnPropertySymbols(withoutGit(OPTIONS));
    const wrong = { ...OPTIONS, [key!]: value };

    expect(() => createResolver(wrong)).toThrow('Only `createEditorResolver` may set');
    expect(() => assertVerifiedResolution(wrong)).toThrow('Only `createEditorResolver` may set');
  });

  it('should stop a caller which compiles with the mark', () => {
    expect(() => assertVerifiedResolution(OPTIONS)).not.toThrow();
    expect(() => assertVerifiedResolution(withoutGit(OPTIONS))).toThrow('are not verified');
  });

  it('should not come out of the package', async () => {
    const exported = await import('../index.js');

    const keys = Object.getOwnPropertySymbols(withoutGit({}));

    expect(Object.values(exported)).not.toContain(keys[0]);
    expect(Object.keys(exported)).not.toContain('withoutGit');
  });
});

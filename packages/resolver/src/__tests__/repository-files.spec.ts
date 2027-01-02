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
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  hasEntry,
  assertWriteStaysInProject,
  isMissingFile,
  isReachedInRepository,
  projectRefusal,
  registryBoundOf,
  resolveEntryToProjectRoot,
} from '../repository-files.js';

describe('hasEntry', () => {
  it.each([true, false])('should find no path which the system refuses, follows: %s', (follows) => {
    // A path cannot have such a character, and a name cannot be so long
    for (const path of ['a\0b', 'x'.repeat(5000)]) expect(hasEntry(path, follows)).toBe(false);
  });
});

describe('isMissingFile', () => {
  it('should know only the errors of the file system for a missing file', () => {
    const errorOf = (code: string): Error => Object.assign(new Error('x'), { code });

    expect(['ENOENT', 'ENOTDIR'].map((code) => isMissingFile(errorOf(code)))).toEqual([true, true]);
    expect([errorOf('EACCES'), new Error('ENOENT'), 'ENOENT'].map(isMissingFile)).toEqual([
      false,
      false,
      false,
    ]);
  });
});

describe.skipIf(process.platform === 'win32')('projectRefusal', () => {
  it('should leave a registry of a linked project to the rules of registry files', () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'prs-refusal-')));
    try {
      const registry = join(root, 'real', 'registry');
      mkdirSync(join(registry, '@core'), { recursive: true });
      writeFileSync(join(root, 'secret.prs'), 'x');
      symlinkSync(join(root, 'real'), join(root, 'linked'));
      symlinkSync(join(root, 'secret.prs'), join(registry, '@core', 'a.prs'));
      symlinkSync(join(root, 'secret.prs'), join(root, 'real', 'a.prs'));
      const refusal = (path: string): string | undefined =>
        projectRefusal(join(root, 'real', path), registry, join(root, 'linked'));

      expect(refusal('registry/@core/a.prs')).toBeUndefined();
      expect(refusal('a.prs')).toContain(`${join(root, 'real', 'a.prs')} leads to a file in`);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe.skipIf(process.platform === 'win32')('isReachedInRepository', () => {
  let root: string;
  let project: string;

  const link = (target: string, name: string): void => symlinkSync(target, join(project, name));
  const isReached = (path: string, from = project): boolean =>
    isReachedInRepository(join(from, path), from);

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'prs-reached-')));
    project = join(root, 'repository', 'project');
    mkdirSync(join(project, 'folder', 'deep'), { recursive: true });
    mkdirSync(join(root, 'repository', '.git'));
    for (const path of ['project/a.prs', 'project/folder/b.prs', 'c.prs', '.git/x']) {
      writeFileSync(join(root, 'repository', path), 'x');
    }
    writeFileSync(join(root, 'outside.prs'), 'x');
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('should follow links which stay in the repository', () => {
    link('./folder/b.prs', 'relative.prs');
    link('../c.prs', 'above.prs');
    link(join(root, 'repository', 'c.prs'), 'absolute.prs');
    link('folder/deep', 'deep');
    link('deep/../b.prs', 'through.prs');
    link(join(project, 'deep') + '/../b.prs', 'written-through.prs');
    link('..', 'repository');
    link(project, 'project');

    const files = 'a.prs relative.prs above.prs absolute.prs through.prs written-through.prs';
    for (const path of `${files} repository project`.split(' ')) {
      expect(isReached(path), path).toBe(true);
    }
  });

  it('should take the written path of a linked project', () => {
    const linked = join(root, 'linked');
    symlinkSync(project, linked);
    link(join(linked, 'a.prs'), 'written.prs');

    expect(isReached('written.prs', linked)).toBe(true);
  });

  it('should refuse all other ways', () => {
    link(join(root, 'outside.prs'), 'absolute.prs');
    link('../../outside.prs', 'relative.prs');
    link('../.git/x', 'git.prs');
    link('loop.prs', 'loop.prs');
    link('gone', 'dangling.prs');
    link('../..', 'parent.prs');
    // The folder in the middle leads out, also when a file with the name is in the project
    mkdirSync(join(root, 'far', 'deep'), { recursive: true });
    link(join(root, 'far', 'deep'), 'hop');
    link(join(project, 'hop') + '/../a.prs', 'hop.prs');

    const files = 'absolute.prs relative.prs git.prs loop.prs dangling.prs parent.prs hop.prs';
    for (const path of files.split(' ')) {
      expect(isReached(path), path).toBe(false);
    }
    expect(isReached('gone.prs')).toBe(false);
    expect(isReached('../../outside.prs')).toBe(false);
  });
});

describe('registryBoundOf', () => {
  let project: string;

  beforeEach(() => {
    project = mkdtempSync(join(tmpdir(), 'prs-repository-files-'));
  });
  afterEach(() => {
    rmSync(project, { recursive: true, force: true });
  });

  it('should set no bound for a registry folder of the project which is not there', () => {
    const registry = join(project, 'registry');

    expect(registryBoundOf(join(registry, 'base.prs'), registry, project)).toBeUndefined();
  });

  it('should set no bound for a plain registry folder of the project', () => {
    const registry = join(project, 'registry');
    mkdirSync(registry);

    expect(registryBoundOf(join(registry, 'base.prs'), registry, project)).toBeUndefined();
  });

  it.skipIf(process.platform === 'win32')(
    'should set the bound of a folder which a project link leads out to',
    () => {
      const registry = join(project, 'project', 'registry');
      mkdirSync(join(project, 'shared'));
      mkdirSync(join(project, 'project'));
      symlinkSync(join(project, 'shared'), registry);

      const bound = registryBoundOf(join(registry, 'base.prs'), registry, join(project, 'project'));

      expect(bound).toBe(registry);
    }
  );

  it.skipIf(process.platform === 'win32')(
    'should set no bound for a plain folder of a project reached through a link',
    () => {
      mkdirSync(join(project, 'real', 'registry'), { recursive: true });
      const linked = join(project, 'linked');
      symlinkSync(join(project, 'real'), linked);
      const registry = join(linked, 'registry');

      expect(registryBoundOf(join(registry, 'base.prs'), registry, linked)).toBeUndefined();
    }
  );

  it('should set no bound for a link to a project folder written in another case', (context) => {
    mkdirSync(join(project, 'Own', 'registry'), { recursive: true });
    // Only a disk which ignores case has the folder under another name too.
    if (!existsSync(join(project, 'OWN'))) context.skip();
    const root = join(project, 'Own');
    symlinkSync(join(project, 'OWN', 'registry'), join(root, 'linked'));
    const registry = join(root, 'linked');

    expect(registryBoundOf(join(registry, 'base.prs'), registry, root)).toBeUndefined();
  });
});

describe.skipIf(process.platform === 'win32')('assertWriteStaysInProject', () => {
  let root: string;
  let repo: string;
  let project: string;

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'prs-write-links-')));
    repo = join(root, 'repo');
    project = join(repo, 'app');
    for (const folder of ['out', 'repo/.git', 'repo/shared', 'repo/app/src']) {
      mkdirSync(join(root, folder), { recursive: true });
    }
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  });

  const check =
    (path: string, from = project) =>
    (): void =>
      assertWriteStaysInProject(join(from, path), from);

  it('should allow paths without a link, also ones which do not exist', () => {
    expect(check('src/a.prs')).not.toThrow();
    expect(check('new/folder/a.prs')).not.toThrow();
  });

  it.each([
    ['a folder of the project', 'src'],
    ['a folder of the repository', '../shared'],
    ['a file which does not exist yet', '../shared/new.prs'],
    ['the repository itself', '..'],
  ])('should allow a link to %s', (_what, target) => {
    symlinkSync(target, join(project, 'link'));

    expect(check('link')).not.toThrow();
    expect(check('link/a.prs')).not.toThrow();
  });

  it.each([
    ['a folder outside', '../../out'],
    ['a missing file outside', '../../out/new.prs'],
    ['a missing file outside, by its absolute path', () => join(root, 'out/new.prs')],
  ])('should refuse a link to %s', (_what, target) => {
    symlinkSync(typeof target === 'string' ? target : target(), join(project, 'link'));

    const message = `Link not allowed: ${join(project, 'link')} leads to ${join(root, 'out')}`;
    expect(check('link')).toThrow(message);
    expect(check('link/new/a.prs')).toThrow(message);
    expect(check('link')).toThrow('outside the Git repository of the project');
  });

  it('should name the link which leads out, not one before it which stays', () => {
    symlinkSync('../shared', join(project, 'first'));
    symlinkSync('../../out', join(repo, 'shared', 'second'));

    expect(check('first/second/a.prs')).toThrow(`${join(project, 'first', 'second')} leads to`);
  });

  it('should follow a chain of links without a target', () => {
    symlinkSync('b', join(project, 'a'));
    symlinkSync('../../out/new.prs', join(project, 'b'));

    expect(check('a')).toThrow('Link not allowed');
  });

  it('should follow a linked folder before a step up', () => {
    mkdirSync(join(root, 'out', 'deep'));
    symlinkSync('../../out/deep', join(repo, 'shared', 'far'));
    symlinkSync('../shared/far/../new.prs', join(project, 'link'));

    expect(check('link')).toThrow(join(root, 'out', 'new.prs'));
  });

  it('should refuse a link into the Git data', () => {
    symlinkSync('../.git/new', join(project, 'link'));

    expect(check('link')).toThrow('in the Git data of the Git repository of the project');
  });

  it('should fail for links which lead back to themselves', () => {
    symlinkSync('b', join(project, 'a'));
    symlinkSync('a', join(project, 'b'));

    expect(check('a')).toThrow('ELOOP');
  });

  it('should take the project as the limit when there is no repository', () => {
    rmSync(join(repo, '.git'), { recursive: true });
    symlinkSync('../shared', join(project, 'link'));

    expect(check('link/a.prs')).toThrow('outside the project');
  });

  it('should not count a repository in the home folder', () => {
    vi.stubEnv('HOME', repo);
    symlinkSync('../shared', join(project, 'link'));

    expect(check('link/a.prs')).toThrow('outside the project');
  });

  it('should work when the home folder does not exist', () => {
    vi.stubEnv('HOME', join(root, 'nobody'));
    symlinkSync('../shared', join(project, 'link'));

    expect(check('link/a.prs')).not.toThrow();
  });

  it('should leave a path which is written as outside, or as Git data, to the caller', () => {
    writeFileSync(join(root, 'out', 'a.prs'), '');
    symlinkSync('a.prs', join(root, 'out', 'b.prs'));

    expect(check('../../out/b.prs')).not.toThrow();
    expect(check('../.git/x')).not.toThrow();
  });

  it('should work for a project which is reached through a link', () => {
    symlinkSync(project, join(root, 'via'));
    symlinkSync('../../out', join(project, 'link'));

    expect(check('src/a.prs', join(root, 'via'))).not.toThrow();
    expect(check('link/a.prs', join(root, 'via'))).toThrow('Link not allowed');
  });
});

describe.skipIf(process.platform === 'win32')('resolveEntryToProjectRoot', () => {
  let root: string;
  let realRoot: string;
  let linkRoot: string;

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'prs-entry-root-')));
    realRoot = join(root, 'real');
    linkRoot = join(root, 'link');
    mkdirSync(join(realRoot, 'a'), { recursive: true });
    mkdirSync(join(realRoot, 'b', 'child'), { recursive: true });
    symlinkSync(realRoot, linkRoot);
    symlinkSync(join(realRoot, 'b', 'child'), join(realRoot, 'a', 'jump'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('should preserve an already-absolute path unchanged when no root rewrite is needed', () => {
    const entry = `${realRoot}/a/jump/../entry.prs`;

    expect(resolveEntryToProjectRoot(realRoot, entry)).toBe(entry);
  });

  it('should rewrite a symlinked root while preserving symlink-bearing suffixes', () => {
    const entry = `${linkRoot}/a/jump/../entry.prs`;

    expect(resolveEntryToProjectRoot(realRoot, entry)).toBe(`${realRoot}/a/jump/../entry.prs`);
  });

  it('should rewrite a symlinked root itself and leave outside paths unchanged', () => {
    const outside = join(root, 'outside', 'entry.prs');

    expect(resolveEntryToProjectRoot(realRoot, linkRoot)).toBe(realRoot);
    expect(resolveEntryToProjectRoot(realRoot, './entry.prs')).toBe(join(realRoot, 'entry.prs'));
    expect(resolveEntryToProjectRoot(realRoot, outside)).toBe(outside);
  });

  it('should preserve file symlinks so parser format selection keeps the original extension', () => {
    const targetFile = join(realRoot, 'instructions.txt');
    const outsideDir = join(root, 'outside');
    const reviewLink = join(outsideDir, 'review.md');
    mkdirSync(outsideDir, { recursive: true });
    writeFileSync(targetFile, '# Review\n');
    symlinkSync(targetFile, reviewLink);

    expect(resolveEntryToProjectRoot(realRoot, reviewLink)).toBe(reviewLink);
  });
});

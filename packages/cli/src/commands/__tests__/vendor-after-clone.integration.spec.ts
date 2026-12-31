import {
  appendFile,
  chmod,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { compileCommand } from '../compile.js';
import { validateCommand } from '../validate.js';
import { vendorCheckCommand, vendorSyncCommand } from '../vendor.js';
import {
  clearOutput,
  compile,
  configure,
  createRepository,
  enterProject,
  gitIn,
  leaveProject,
  lock,
  printed,
  publish,
  readLockfile,
  succeeds,
  writeEntry,
} from './lock-test-project.js';

const REPOSITORY = '.promptscript/vendor/git.test/org/repo';
const isWindows = process.platform === 'win32';

const FILES = {
  'SKILL.md': '---\nname: root\ndescription: d\nscripts:\n  - run.sh\n---\n\ntext\n',
  'docs/lf.md': 'one\ntwo\n',
  'docs/crlf.md': 'one\r\ntwo\r\n',
  'run.sh': '#!/bin/sh\necho run\n',
};

const LINKED_SKILL = '---\nname: root\ndescription: d\nreferences:\n  - docs/lf.md\n---\n\ntext\n';

describe('a clone of a project with a committed vendor folder', { timeout: 60_000 }, () => {
  let project: string;
  let served: string;

  beforeEach(async () => {
    project = await enterProject('prs-vendor-clone-');
    served = await createRepository('prs-vendor-clone-git-');
    // The files of the test, not what Git for Windows makes of them
    gitIn(join(served, 'work'))('config', 'core.autocrlf', 'false');
  });

  afterEach(async () => {
    await leaveProject(project);
    await rm(served, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });

  /** Lock and vendor the repository at `v1.0.0`, or at `version`. */
  async function vendor(
    files: Record<string, string> = {},
    version: (commit: string) => string = () => '@v1.0.0'
  ): Promise<void> {
    await publish(served, { ...FILES, ...files }, 'v0.9.0');
    const work = gitIn(join(served, 'work'));
    work('update-index', '--chmod=+x', 'run.sh');
    if (!isWindows) await chmod(join(served, 'work', 'run.sh'), 0o755);
    const commit = await publish(served, { 'last.md': 'last\n' }, 'v1.0.0');
    await writeFile(
      'home/.gitconfig',
      `[url "${pathToFileURL(served).href}/"]\n  insteadOf = https://git.test/\n` +
        '[user]\n  name = t\n  email = t@t.invalid\n[commit]\n  gpgSign = false\n'
    );
    await configure("  '@r': https://git.test/org/repo");
    await writeEntry(`@use git.test/org/repo${version(commit)}`);
    await lock();
    await succeeds(() => vendorSyncCommand({}));
  }

  /** Commit the project, and go to a clone of it which has no cache and no registry. */
  async function cloneProject(autocrlf = false): Promise<void> {
    const git = gitIn(project);
    const setting = `core.autocrlf=${autocrlf}`;
    git('init', '--quiet', '--initial-branch=main');
    await writeFile('.gitignore', '/home/\n/clone/\n');
    git('-c', setting, 'add', '--all');
    git('-c', setting, 'add', '--force', '.promptscript/vendor');
    git('commit', '--quiet', '-m', 'project');
    git('clone', '--quiet', '-c', setting, project, 'clone');
    await rm(join(project, 'home/.promptscript'), { recursive: true, force: true });
    await rm(join(served, 'org'), { recursive: true, force: true });
    process.chdir(join(project, 'clone'));
  }

  async function check(): Promise<string> {
    clearOutput();
    await vendorCheckCommand({});
    const isRefused = process.exitCode === 1;
    const output = printed();
    clearOutput();
    return isRefused ? output : 'ok';
  }

  it.each([
    ['a tag', () => '@v1.0.0'],
    ['a branch', () => '@main'],
    ['a commit', (commit: string) => `@${commit}`],
    ['no pin', () => ''],
  ])('compiles without the registry for %s', async (_name, version) => {
    await vendor({}, version);
    await cloneProject();

    expect(await check()).toBe('ok');
    await compile();

    const files = await readdir('.claude/skills/root', { recursive: true });
    expect(files.map((file) => file.replaceAll('\\', '/'))).toContain('docs/crlf.md');
  });

  it('keeps two repositories apart when the path of one is inside the other', async () => {
    await publish(served, { 'base.prs': '@meta { id: "b" syntax: "1.0.0" }\n' }, 'v1.0.0');
    // The bare repository is a folder, so the address `org/repo/other` works like in a group
    const work = join(served, 'work');
    gitIn(served)('clone', '--quiet', '--bare', work, 'org/repo.git/other');
    await writeFile(
      'home/.gitconfig',
      `[url "${pathToFileURL(served).href}/"]\n  insteadOf = https://git.test/\n`
    );
    await configure("  '@r': https://git.test/org/repo", "  '@o': https://git.test/org/repo/other");
    await writeEntry('@use @r/base\n@use @o/base');
    await lock();
    await succeeds(() => vendorSyncCommand({}));

    expect(await check()).toBe('ok');
    expect(await readdir(REPOSITORY)).not.toContain('other');
    expect(await readdir('.promptscript/vendor/_nested')).toEqual([
      expect.stringMatching(/^other-[0-9a-f]{16}$/),
    ]);
    await compile();
  });

  it('works for a nested repository in the folder of 2.0.2', async () => {
    await publish(
      served,
      { 'skills/root/SKILL.md': LINKED_SKILL, 'skills/root/docs/lf.md': 'one\n' },
      'v1.0.0'
    );
    gitIn(served)('clone', '--quiet', '--bare', join(served, 'work'), 'org/repo.git/other');
    await writeFile(
      'home/.gitconfig',
      `[url "${pathToFileURL(served).href}/"]\n  insteadOf = https://git.test/\n`
    );
    await configure("  '@o': https://git.test/org/repo/other");
    await writeEntry('@use @o/skills/root');
    await lock();
    await succeeds(() => vendorSyncCommand({}));
    const [folder] = await readdir('.promptscript/vendor/_nested');
    const manifestPath = '.promptscript/vendor/.vendor-manifest.json';
    const manifest = await readFile(manifestPath, 'utf-8');
    await mkdir(REPOSITORY, { recursive: true });
    await rename(`.promptscript/vendor/_nested/${folder}`, join(REPOSITORY, 'other'));
    await rm('.promptscript/vendor/_nested', { recursive: true });
    await writeFile(manifestPath, manifest.replace(`_nested/${folder}`, 'git.test/org/repo/other'));
    await cloneProject();

    expect(await check()).toBe('ok');
    await compile();
    await succeeds(() => validateCommand({}));

    // The compiler still knows the files as those of the repository
    const { references, ...lockfile } = await readLockfile();
    expect(Object.keys(references ?? {})).toHaveLength(1);
    await writeFile('promptscript.lock', JSON.stringify(lockfile));
    clearOutput();
    await compileCommand({ force: true });
    expect(process.exitCode).toBe(1);
    expect(printed()).toContain('"skills/root/docs/lf.md" has no integrity hash in lockfile');

    await appendFile(join(REPOSITORY, 'other/skills/root/docs/lf.md'), 'x');
    expect(await check()).toContain('do not match commit');
  });

  it('works for a folder from before the ref and the attributes', async () => {
    await vendor();
    await rm(join(REPOSITORY, '.promptscript-git/refs/prs'), { recursive: true });
    await unlink('.promptscript/vendor/.gitattributes');
    await cloneProject();
    await expect(stat(join(REPOSITORY, '.promptscript-git/refs'))).rejects.toThrow('ENOENT');

    expect(await check()).toBe('ok');
  });

  it('keeps the line endings when Git converts them in the project', async () => {
    await vendor();
    await cloneProject(true);

    expect(await readFile(join(REPOSITORY, 'docs/lf.md'), 'utf-8')).toBe('one\ntwo\n');
    expect(await readFile(join(REPOSITORY, 'docs/crlf.md'), 'utf-8')).toBe('one\r\ntwo\r\n');
    expect(await check()).toBe('ok');
  });

  it.each(['ident', 'filter=upper', 'working-tree-encoding=UTF-16LE'])(
    'keeps the files when the project has the rule %s',
    async (rule) => {
      const content = 'one $Id: abc $\ntwo\n';
      await vendor({ 'docs/id.md': content });
      gitIn(project)('config', '--global', 'filter.upper.clean', 'tr a-z A-Z');
      await writeFile('.gitattributes', `*.md ${rule}\n`);
      await cloneProject();

      expect(await readFile(join(REPOSITORY, 'docs/id.md'), 'utf-8')).toBe(content);
      expect(await check()).toBe('ok');
    }
  );

  it('says why it is refused when the repository has its own text rule', async () => {
    await vendor({ '.gitattributes': '* text=auto\n', 'docs/crlf.md': 'now\nlf\n' });
    await cloneProject(true);

    expect(await check()).toMatch(/Git has changed the line endings of .*prs vendor sync/s);
  });

  it('takes the executable bit from the commit when the project lost it', async () => {
    await vendor();
    if (!isWindows) await chmod(join(REPOSITORY, 'run.sh'), 0o644);
    await cloneProject();

    expect(await check()).toBe('ok');
    await compile();

    if (isWindows) return;
    expect((await stat(join(REPOSITORY, 'run.sh'))).mode & 0o111).toBe(0);
    expect((await stat('.claude/skills/root/scripts/run.sh')).mode & 0o111).toBe(0o111);
  });

  it.each([
    ['changed', () => appendFile(join(REPOSITORY, 'docs/lf.md'), 'x')],
    ['added', () => writeFile(join(REPOSITORY, 'docs/new.md'), 'x')],
    ['missing', () => unlink(join(REPOSITORY, 'docs/lf.md'))],
  ])('refuses a file which is %s', async (_name, change) => {
    await vendor();
    await cloneProject();
    await change();

    expect(await check()).toContain('do not match commit');
  });
});

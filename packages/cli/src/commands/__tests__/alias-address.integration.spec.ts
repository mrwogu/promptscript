import { readFile, rm, writeFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { stringify as stringifyYaml } from 'yaml';
import { compileCommand } from '../compile.js';
import { lockCommand } from '../lock.js';
import { vendorSyncCommand } from '../vendor.js';
import {
  clearOutput,
  compile,
  configure,
  createRepository,
  enterProject,
  gitIn,
  leaveProject,
  listen,
  lock,
  printed,
  publish,
  readLockfile,
  redirectToHost,
  succeeds,
  writeConfig,
  writeEntry,
} from './lock-test-project.js';

const context = (text: string): string =>
  `@meta { id: "base" syntax: "1.0.0" }\n@context { """${text}""" }\n`;

/** Tags of the served repository, each on a commit which names it. */
const TAGS = ['v1.0.0', 'v1.0.1', 'v1.2.0', 'v1.3.0-beta.1', 'v2.0.0', '3.0.0', 'v3.0.0'];

let served: string;
let server: Server;
let host: string;
const commits = new Map<string, string>();

beforeAll(async () => {
  served = await createRepository('prs-address-repo-');
  for (const tag of TAGS) {
    commits.set(tag, await publish(served, { 'base.prs': context(`TAG ${tag}`) }, tag));
  }
  const git = gitIn(join(served, 'work'));
  git('checkout', '--quiet', '-b', '1.x');
  await writeFile(join(served, 'work/base.prs'), context('BRANCH 1.x'));
  git('commit', '--quiet', '-am', 'branch');
  git('push', '--quiet', join(served, 'org/repo.git'), '1.x');
  git('checkout', '--quiet', 'main');
  await publish(served, { 'base.prs': context('MAIN') });
  ({ server, host } = await listen(served));
});

afterAll(async () => {
  server.close();
  await rm(served, { recursive: true, force: true });
});

const built = (): Promise<string> => readFile('CLAUDE.md', 'utf-8');

describe('a version of an alias import', () => {
  let project: string;

  beforeEach(async () => {
    project = await enterProject('prs-address-range-');
    await configure(`  '@company': ${pathToFileURL(join(served, 'org/repo.git')).href}`);
  });

  afterEach(async () => {
    await leaveProject(project);
  });

  it.each([
    ['1.0.0', 'v1.0.0'],
    ['v1.0.0', 'v1.0.0'],
    ['^1.0.0', 'v1.2.0'],
    ['~1.0.0', 'v1.0.1'],
    ['~1.0', 'v1.0.1'],
    ['~1', 'v1.2.0'],
    ['^1', 'v1.2.0'],
    ['1.0.x', 'v1.0.1'],
    ['2.x', 'v2.0.0'],
    ['^1.3.0-beta.1', 'v1.3.0-beta.1'],
    ['3.0.0', '3.0.0'],
  ])('should build %s from the tag %s, with and without a lockfile', async (version, tag) => {
    await writeEntry(`@use @company/base@${version}`);

    await compile();
    const unlocked = await built();
    await lock();
    await compile();

    expect(unlocked).toContain(`TAG ${tag}`);
    expect(await built()).toContain(`TAG ${tag}`);
    const pins = Object.values((await readLockfile()).dependencies);
    expect(pins).toMatchObject([{ version: tag, commit: commits.get(tag) }]);
  });

  it('should take a branch which has the name of a range', async () => {
    await writeEntry('@use @company/base@1.x');

    await compile();
    const unlocked = await built();
    await lock();
    await compile();

    expect(unlocked).toContain('BRANCH 1.x');
    expect(await built()).toContain('BRANCH 1.x');
  });

  it.each(['4.0.0', '^4.0.0'])('should say that %s is not found', async (version) => {
    await writeEntry(`@use @company/base@${version}`);

    await compileCommand({ force: true });

    expect(process.exitCode).toBe(1);
    expect(printed()).toContain(`Git ref not found: ${version} in file://`);

    clearOutput();
    await lockCommand({});

    expect(process.exitCode).toBe(1);
    expect(printed()).toContain('No remote version of file://');
    expect(printed()).toContain(`matches ${version}`);
  });
});

describe('a version of the default registry', () => {
  let project: string;

  beforeEach(async () => {
    project = await enterProject('prs-address-ref-');
  });

  afterEach(async () => {
    await leaveProject(project);
  });

  const registry = (ref: string): Promise<void> =>
    writeConfig(
      'registry:',
      '  git:',
      `    url: ${pathToFileURL(join(served, 'org/repo.git')).href}`,
      `    ref: '${ref}'`
    );

  it.each([
    ['^1.0.0', 'v1.2.0'],
    ['~1.0.0', 'v1.0.1'],
    ['1.0.0', 'v1.0.0'],
  ])('should build the ref %s from the tag %s', async (ref, tag) => {
    await registry(ref);
    await writeEntry('@use ./local');
    await writeFile('.promptscript/local.prs', context('LOCAL'));

    await compile();
    await lock();
    await compile();

    const pins = Object.values((await readLockfile()).dependencies);
    expect(pins).toMatchObject([{ version: tag, commit: commits.get(tag) }]);
  });
});

describe('an alias address without https://', () => {
  let project: string;

  beforeEach(async () => {
    project = await enterProject('prs-address-bare-');
    await redirectToHost(host, ['https://github.com/']);
    await writeEntry('@use @company/base@^1.0.0');
  });

  afterEach(async () => {
    await leaveProject(project);
  });

  const alias = (url: string): Promise<void> => configure(`  '@company': ${url}`);

  it('should compile, lock and vendor like the address with https://', async () => {
    await alias('github.com/org/repo');

    await compile();
    await lock();
    await succeeds(() => vendorSyncCommand({}));
    await compile();

    expect(await built()).toContain('TAG v1.2.0');
    expect(Object.keys((await readLockfile()).dependencies)).toEqual([
      'https://github.com/org/repo',
    ]);
  });

  it.each([
    ['github.com/org/repo', 'https://github.com/org/repo'],
    ['https://github.com/org/repo', 'github.com/org/repo'],
  ])('should read a lockfile with %s when the config says %s', async (locked, configured) => {
    const dependency = { version: 'v1.0.0', commit: commits.get('v1.0.0'), integrity: 'sha256-' };
    await writeFile(
      'promptscript.lock',
      stringifyYaml({ version: 1, dependencies: { [locked]: dependency } })
    );
    await writeEntry('@use @company/base');
    await alias(configured);

    await compile();

    expect(await built()).toContain('TAG v1.0.0');
  });
});

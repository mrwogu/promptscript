/** The hash of a reference is found however the repository of the skill is written. */
import { mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { lockCommand } from '../lock.js';
import { vendorSyncCommand } from '../vendor.js';
import {
  compile,
  createRepository,
  enterProject,
  gitIn,
  leaveProject,
  listen,
  lock,
  readLockfile,
  redirectToHost,
  succeeds,
  writeConfig,
  writeEntry,
} from './lock-test-project.js';

let served: string;
let server: Server;
let project: string;

const emptyCache = (): Promise<void> => rm('home/.promptscript', { recursive: true, force: true });

const prs = (name: string, body = ''): string =>
  `@meta { id: "${name}" syntax: "1.0.0" }\n${body}\n@standards { ${name}: ["rule ${name}"] }\n`;

const SPELLINGS = {
  https: 'https://github.com/org/y',
  'https with .git': 'https://github.com/org/y.git',
  'a trailing slash': 'https://github.com/org/y/',
  'a host in capitals': 'https://GitHub.com/org/y',
  'ssh://': 'ssh://git@github.com/org/y',
  'the scp form': 'git@github.com:org/y',
};

const NAMES = Object.keys(SPELLINGS) as (keyof typeof SPELLINGS)[];
const PAIRS = NAMES.flatMap((first) =>
  NAMES.filter((second) => second !== first).map((second) => [first, second] as const)
);

async function publishRepository(tag: string, rule: string): Promise<void> {
  const work = join(served, 'y');
  const git = gitIn(served);
  if (tag === 'v1.0.0') {
    git('init', '--quiet', '--initial-branch=main', 'y');
    git('init', '--quiet', '--bare', '--initial-branch=main', 'org/y.git');
    await symlink('y.git', join(served, 'org/y'));
    await mkdir(join(work, 'refs'), { recursive: true });
  }
  await writeFile(join(work, 'n.prs'), prs('n', `@knowledge { k: """\n${rule}\n""" }`));
  await writeFile(
    join(work, 'c.prs'),
    prs('c', '@skills { s: { description: "d" content: "c" references: ["./refs/r.md"] } }')
  );
  await writeFile(join(work, 'refs/r.md'), 'r\n');
  gitIn(work)('add', '.');
  gitIn(work)('-c', 'commit.gpgSign=false', 'commit', '--quiet', '-m', 'c');
  gitIn(work)('tag', tag);
  gitIn(work)('push', '--quiet', join(served, 'org/y.git'), 'main', tag);
}

async function lockThenCompile(): Promise<void> {
  await lock();
  await emptyCache();
  await compile();
  expect(Object.keys((await readLockfile()).references ?? {}).length).toBeGreaterThan(0);
}

describe('the spellings of one repository', () => {
  beforeEach(async () => {
    served = await createRepository('prs-spellings-');
    const listening = await listen(served);
    server = listening.server;
    project = await enterProject('prs-spellings-project-');
    await redirectToHost(listening.host, [
      'https://github.com/',
      'https://GitHub.com/',
      'ssh://git@github.com/',
      'git@github.com:',
    ]);
    await publishRepository('v1.0.0', 'first text');
  });

  afterEach(async () => {
    server.close();
    await leaveProject(project);
    await rm(served, { recursive: true, force: true });
  });

  it.each(PAIRS)('compiles with %s for one alias and %s for another', async (first, second) => {
    await writeConfig('registries:', `  '@y': ${SPELLINGS[first]}`, `  '@w': ${SPELLINGS[second]}`);
    await writeEntry('@use @y/n\n@use @w/c');

    await lockThenCompile();
  });

  it.each(NAMES)('compiles a host path import beside an alias with %s', async (name) => {
    await writeConfig('registries:', `  '@y': ${SPELLINGS[name]}`);
    await writeEntry('@use github.com/org/y/c');

    await lockThenCompile();
  });

  it.each(NAMES.flatMap((name) => [[name, ''] as const, [name, '@use @y/n\n'] as const]))(
    'compiles from vendor with %s for an alias, after %j',
    async (name, use) => {
      await writeConfig('registries:', `  '@y': ${SPELLINGS[name]}`);
      await writeEntry(`${use}@use github.com/org/y/c`);
      await lockThenCompile();

      await succeeds(() => vendorSyncCommand({}));
      await emptyCache();
      await compile();
    }
  );

  it.each([SPELLINGS['https with .git'], SPELLINGS['the scp form'], 'org/y'])(
    'updates every spelling for prs update %s',
    async (name) => {
      await writeConfig(
        'registries:',
        `  '@y': ${SPELLINGS['https with .git']}`,
        `  '@q': ${SPELLINGS['the scp form']}`
      );
      await writeEntry('@use @y/n\n@use @q/c');
      await lockThenCompile();
      await publishRepository('v2.0.0', 'second text');

      await succeeds(() => lockCommand({ update: true, updatePackage: name }));

      const pins = Object.values((await readLockfile()).dependencies);
      expect(new Set(pins.map(({ commit }) => commit)).size).toBe(1);
      await compile();
    }
  );

  it.each(NAMES)('vendors one version for an unused alias with %s', async (name) => {
    await publishRepository('v2.0.0', 'second text');
    await writeConfig('registries:', `  '@y': ${SPELLINGS[name]}`);
    await writeEntry('@use github.com/org/y/c@v1.0.0');
    await lockThenCompile();

    await succeeds(() => vendorSyncCommand({}));
    await emptyCache();
    await compile();
  });

  it.each(['@^1.0.0', ''])(
    'gives an unused alias the pin of an import of v1.0.0 and one of "%s"',
    async (second) => {
      await publishRepository('v2.0.0', 'second text');
      await writeConfig('registries:', `  '@y': ${SPELLINGS['https with .git']}`);
      await writeEntry(`@use github.com/org/y/c@v1.0.0\n@use github.com/org/y/c${second} as other`);
      await lockThenCompile();

      await succeeds(() => vendorSyncCommand({}));
      await emptyCache();
      await compile();
    }
  );

  it('lets an unused alias decide nothing about two versions of the project', async () => {
    await publishRepository('v2.0.0', 'second text');
    await writeConfig(
      'registries:',
      `  '@y': ${SPELLINGS['https with .git']}`,
      `  '@q': ${SPELLINGS['the scp form']}`
    );
    await writeEntry('@use @y/n@v2.0.0 as two\n@use github.com/org/y/n@v1.0.0 as one');

    await lock();
    await emptyCache();
    await compile();
  });
});

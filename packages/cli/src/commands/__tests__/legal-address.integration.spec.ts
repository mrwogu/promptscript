import { appendFile, mkdir, rm, symlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  compile,
  createRepository,
  enterProject,
  leaveProject,
  lock,
  publish,
  succeeds,
  writeConfig,
  writeEntry,
} from './lock-test-project.js';
import { vendorSyncCommand } from '../vendor.js';

// The Git cache takes the home folder when its module is loaded
const home = await vi.hoisted(async () => {
  const { mkdtemp } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const temporary = await mkdtemp(join(tmpdir(), 'prs-legal-home-'));
  const real = ['HOME', 'USERPROFILE'].map((name) => [name, process.env[name]] as const);
  for (const [name] of real) process.env[name] = temporary;
  return { real, temporary };
});

/** Legal values, each of which Git has to get as it is written. */
const legal = [
  'https://intranet/a@b/x',
  'https://intranet/@scope.name/x',
  'https://git.test/o/r@release-1.2',
  'https://git.test/o/r@v1.2.0',
  'https://git.test:8443/o/r@v1.2.0',
  'https://intranet:8443/@scope.name/x',
  'https://[::1]:8443/a@b.c/x',
  'ssh://git@git.test:22/o/r@v1.2.0',
  'ssh://git@intranet/a@b.c/x',
  'git@git.test:a@b.com/x',
  'git@gitlab.corp:2024/repo',
  'git@git.test:@scope.name/x',
  'work:org/a@b/r',
  'file://project/a@b.c/x',
  'd:/repos/a@b.c/r',
];

/** Legal values which look like a user part that was not encoded. */
const warned = new Set([
  'https://intranet/a@b/x',
  'https://intranet/@scope.name/x',
  'https://intranet:8443/@scope.name/x',
  'work:org/a@b/r',
  'https://[::1]:8443/a@b.c/x',
]);

describe.skipIf(process.platform === 'win32')('a legal address with "@"', () => {
  let served: string;
  let project: string;

  afterAll(async () => {
    for (const [name, value] of home.real) process.env[name] = value;
    await rm(home.temporary, { recursive: true, force: true });
  });

  beforeEach(async () => {
    served = await createRepository('prs-legal-served-');
    await publish(served, { 'base.prs': '@meta { id: "base" syntax: "1.0.0" }\n' }, 'v1.0.0');
    project = await enterProject('prs-legal-project-');
    await mkdir('home', { recursive: true });
  });

  afterEach(async () => {
    await leaveProject(project);
    await rm(served, { recursive: true, force: true });
  });

  it.each(['git@git.test:a@b.com/x', 'git@gitlab.corp:2024/repo'])(
    'compiles from the vendor folder: %s',
    async (url) => {
      await appendFile(
        'home/.gitconfig',
        `[url "file://${served}/org/repo"]\n\tinsteadOf = ${JSON.stringify(url)}\n`
      );
      await writeConfig(
        'registry:',
        '  git:',
        `    url: '${url}'`,
        '    ref: v1.0.0',
        'registries: {}'
      );
      await writeEntry('');
      await lock();
      await succeeds(() => vendorSyncCommand({}));

      await compile();
    }
  );

  it.each(legal)('reaches Git unchanged through lock and compile: %s', async (value) => {
    let url = value;
    // Git asks no rewrite for a local repository, so it has to be there
    if (value.startsWith('file://')) {
      url = value.replace('project', project);
      const folder = url.slice('file://'.length);
      await mkdir(dirname(folder), { recursive: true });
      await symlink(join(served, 'org/repo.git'), folder);
    }
    // Git rewrites a URL only when it starts with the value as it is written
    await appendFile(
      'home/.gitconfig',
      `[url "file://${served}/org/repo"]\n\tinsteadOf = ${JSON.stringify(url)}\n`
    );
    await writeConfig(
      'registry:',
      '  git:',
      `    url: '${url}'`,
      '    ref: v1.0.0',
      'registries: {}'
    );
    await writeEntry('');

    await lock();
    await compile();

    const said = await lock();

    expect(said).not.toContain('Failed');
    // A key which may hold a part of a password is written with a warning
    expect(said.includes('as %40 in a path')).toBe(warned.has(value));
  });
});

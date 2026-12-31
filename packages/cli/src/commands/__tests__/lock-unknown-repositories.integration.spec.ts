import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkCommand } from '../check.js';
import { compileCommand } from '../compile.js';
import { diffCommand } from '../diff.js';
import { lockCommand } from '../lock.js';
import { validateCommand } from '../validate.js';
import {
  clearOutput,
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
  succeeds,
  writeConfig,
  writeEntry,
} from './lock-test-project.js';

const REPO = 'https://git.test/org/repo';
const META = '@meta { id: "base" syntax: "1.0.0" }\n';

describe.skipIf(process.platform === 'win32')('a repository the project does not know', () => {
  let served: string;
  let project: string;
  let server: Server;
  let requests: string[];

  beforeEach(async () => {
    served = await createRepository('prs-unknown-');
    project = await enterProject('prs-unknown-project-');
    requests = [];
    const listening = await listen(served, (request, response) => {
      requests.push(request.url ?? '');
      response.writeHead(404).end();
    });
    server = listening.server;
    const config = (...args: string[]): string =>
      gitIn(project)('config', '--file', 'home/.gitconfig', ...args);
    config(`url.file://${served}/org/repo.insteadOf`, REPO);
    config(`url.http://${listening.host}/.insteadOf`, 'https://hidden.test/');
    await writeFile('ssh', `#!/bin/sh\necho "$*" >> "${project}/ssh.log"\nexit 255\n`);
    await chmod('ssh', 0o755);
    vi.stubEnv('GIT_SSH_COMMAND', join(project, 'ssh'));
    await configure(`  '@x': '${REPO}'`);
    await writeEntry('@use @x/base');
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await new Promise((done) => server.close(done));
    await leaveProject(project);
    await rm(served, { recursive: true, force: true });
  });

  const publishImport = (path: string): Promise<string> =>
    publish(served, { 'base.prs': `${META}@use ${path}\n` });

  async function refused(command: () => Promise<unknown>): Promise<void> {
    clearOutput();
    await command();

    expect(printed()).toContain('which the project does not know');
    expect(printed()).toContain(`'@org-hidden'`);
    expect(process.exitCode).toBe(1);
    expect(requests).toEqual([]);
    expect(existsSync(join(project, 'ssh.log'))).toBe(false);
  }

  it.each<[string, () => Promise<unknown>]>([
    ['lock', () => lockCommand({})],
    ['update', () => lockCommand({ update: true, command: 'update' })],
    ['compile', () => compileCommand({ force: true })],
    ['validate', () => validateCommand({})],
    [
      'diff',
      // Diff reads the caches only, which this compile fills
      async () => {
        await compileCommand({ force: true });
        clearOutput();
        await diffCommand({});
      },
    ],
  ])('should be refused by %s before any request', async (_, command) => {
    await publishImport('hidden.test/org/hidden/s');

    await refused(command);
  });

  it('should fail the resolution of check before any request', async () => {
    await publishImport('hidden.test/org/hidden/s');
    // check does not read a registry which is not cached yet
    await lock().catch(() => undefined);
    clearOutput();

    await checkCommand({});

    expect(process.exitCode).toBe(1);
    expect(requests).toEqual([]);
  });

  it('should start no ssh for it', async () => {
    await publishImport('git@hidden.test:org/hidden/s');

    await refused(() => lockCommand({}));
  });

  it('should not be added by update to an existing lockfile', async () => {
    await publish(served, { 'base.prs': META });
    await lock();
    const before = await readFile('promptscript.lock', 'utf-8');
    await publishImport('hidden.test/org/hidden/s');

    await refused(() => lockCommand({ update: true, command: 'update' }));

    expect(await readFile('promptscript.lock', 'utf-8')).toBe(before);
  });

  it('should accept it in one validated file when the project entry imports it', async () => {
    const other = await createRepository('prs-unknown-other-');
    try {
      await publish(other, { 's.prs': META });
      gitIn(project)(
        'config',
        '--file',
        'home/.gitconfig',
        `url.file://${other}/org/repo.insteadOf`,
        'https://known.test/org/repo'
      );
      await publishImport('known.test/org/repo/s');
      await writeEntry('@use known.test/org/repo/s');
      await writeFile('.promptscript/single.prs', `${META}@use @x/base\n`);

      await succeeds(() => validateCommand({ files: ['.promptscript/single.prs'] }));
    } finally {
      await rm(other, { recursive: true, force: true });
    }
  });

  it('should stay accepted by lock and update once the lockfile has it', async () => {
    const other = await createRepository('prs-unknown-other-');
    try {
      await publish(other, { 's.prs': META });
      gitIn(project)(
        'config',
        '--file',
        'home/.gitconfig',
        `url.file://${other}/org/repo.insteadOf`,
        'https://known.test/org/repo'
      );
      await publishImport('known.test/org/repo/s');
      await configure(`  '@x': '${REPO}'`, `  '@k': 'https://known.test/org/repo'`);
      await lock();
      await configure(`  '@x': '${REPO}'`);

      await lock();
      await lock(true);

      expect(Object.keys((await readLockfile()).dependencies)).toContain(
        'https://known.test/org/repo'
      );
    } finally {
      await rm(other, { recursive: true, force: true });
    }
  });

  it('should be refused in a file of a registry folder outside the project', async () => {
    const registry = await mkdtemp(join(tmpdir(), 'prs-unknown-registry-'));
    try {
      await mkdir(join(registry, '@team'));
      await writeFile(join(registry, '@team/base.prs'), `${META}@use hidden.test/org/hidden/s\n`);
      await writeConfig('registry:', `  path: '${registry}'`);
      await writeEntry('@use @team/base');

      await refused(() => lockCommand({}));
    } finally {
      await rm(registry, { recursive: true, force: true });
    }
  });

  it('should be refused in a folder which a link in the project leads out to', async () => {
    const registry = await mkdtemp(join(tmpdir(), 'prs-unknown-registry-'));
    try {
      await mkdir(join(registry, '@team'));
      await writeFile(join(registry, '@team/base.prs'), `${META}@use hidden.test/org/hidden/s\n`);
      await symlink(registry, 'linked');
      await writeConfig('registry:', `  path: './linked'`);
      await writeEntry('@use @team/base');

      await refused(() => lockCommand({}));
      await refused(() => compileCommand({ force: true }));
    } finally {
      await rm(registry, { recursive: true, force: true });
    }
  });

  it('should need no entry for the import of a file of a plain folder in the project', async () => {
    await publish(served, { 'base.prs': META });
    await mkdir('folder/@team', { recursive: true });
    await writeFile('folder/@team/base.prs', `${META}@use ${REPO.slice('https://'.length)}/base\n`);
    await configure();
    await writeConfig('registry:', `  path: './folder'`);
    await writeEntry('@use @team/base');

    await succeeds(() => lockCommand({}));
  });
});

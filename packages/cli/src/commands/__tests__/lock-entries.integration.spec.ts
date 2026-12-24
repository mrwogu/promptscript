import { readFile, rm, writeFile } from 'node:fs/promises';
import { type Server } from 'node:http';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stringify as stringifyYaml } from 'yaml';
import { compileCommand } from '../compile.js';
import { skillsAddCommand, skillsRemoveCommand, skillsUpdateCommand } from '../skills.js';
import { serveGit } from './git-http-backend.js';
import {
  clearOutput,
  compile,
  configure,
  createRepository,
  enterProject,
  leaveProject,
  listen,
  lock,
  publish,
  readLockfile,
  redirectToHost,
  succeeds,
  writeConfig,
  writeEntry,
} from './lock-test-project.js';

// The Git cache takes the home folder when its module is loaded
const home = await vi.hoisted(async () => {
  const { mkdtemp } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const temporary = await mkdtemp(join(tmpdir(), 'prs-entries-home-'));
  const real = ['HOME', 'USERPROFILE'].map((name) => [name, process.env[name]] as const);
  for (const [name] of real) process.env[name] = temporary;
  return { real, temporary };
});

const files = {
  'base.prs': '@meta { id: "base" syntax: "1.0.0" }\n@context { """BASE""" }\n',
  'sk/demo/SKILL.md': '---\nname: demo\ndescription: d\n---\nBody\n',
};

describe.skipIf(process.platform === 'win32')('entries of the lockfile', () => {
  let served: string;
  let server: Server;
  let host: string;
  let project: string;
  let sent: Array<string | undefined>;

  afterAll(async () => {
    for (const [name, value] of home.real) process.env[name] = value;
    await rm(home.temporary, { recursive: true, force: true });
  });

  beforeEach(async () => {
    served = await createRepository('prs-entries-served-');
    await publish(served, files, 'v1.0.0');
    sent = [];
    ({ server, host } = await listen(served, (request, response) => {
      // The private address refuses every request
      if (request.url?.startsWith('/private/')) {
        response.writeHead(401).end();
        return;
      }
      sent.push(request.headers.authorization);
      serveGit(served, request, response);
    }));
    project = await enterProject('prs-entries-project-');
    await redirectToHost(host, ['https://git.test/']);
  });

  afterEach(async () => {
    await leaveProject(project);
    server.close();
    await rm(served, { recursive: true, force: true });
  });

  it('keeps the name of a single skill, so that update and remove find it', async () => {
    const skill = 'git.test/org/repo/sk/demo/SKILL.md@v1.0.0';
    await configure("  '@x': git.test/org/repo");
    await writeEntry('@use @x/base@v1.0.0');
    await lock();
    await succeeds(() => skillsAddCommand(skill, {}));
    const names = Object.keys((await readLockfile()).dependencies);

    await lock();

    expect(Object.keys((await readLockfile()).dependencies)).toEqual(names);
    expect(await succeeds(() => skillsUpdateCommand(undefined, {}))).toContain('demo');
    await succeeds(() => skillsRemoveCommand('demo', {}));
    expect(Object.keys((await readLockfile()).dependencies)).toEqual(['https://git.test/org/repo']);
  });

  it('says that one of two pins of a repository is dropped', async () => {
    await configure("  '@x': git.test/org/repo");
    await writeEntry('@use @x/base@v1.0.0');
    await lock();
    const stored = await readLockfile();
    const pin = stored.dependencies['https://git.test/org/repo']!;
    stored.dependencies['git.test/org/repo'] = { ...pin };
    await writeFile('promptscript.lock', stringifyYaml(stored));

    const said = await lock();

    expect(said).toContain('was pinned twice');
    expect(Object.keys((await readLockfile()).dependencies)).toEqual(['https://git.test/org/repo']);
    await compile();
  });

  it('asks the fallback for a version without the token', async () => {
    await writeConfig(
      'registry:',
      '  git:',
      `    url: http://${host}/private/repo`,
      `    fallbackUrl: http://${host}/org/repo`,
      '    ref: ^1.0.0',
      '    auth:',
      '      type: token',
      '      token: the-token',
      'registries: {}'
    );
    await writeEntry('');
    clearOutput();

    await compileCommand({});

    expect(sent.length).toBeGreaterThan(0);
    expect(sent.filter(Boolean)).toEqual([]);
    expect(await readFile('CLAUDE.md', 'utf-8')).toBeTruthy();
  });
});

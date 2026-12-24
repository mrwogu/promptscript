import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { stringify as stringifyYaml } from 'yaml';
import { compileCommand } from '../compile.js';
import { serveGit } from './git-http-backend.js';
import {
  gitIn,
  commitWork,
  listen,
  enterProject,
  leaveProject,
  configure,
  writeConfig,
  writeEntry,
  printed,
  lock,
  compile,
  readLockfile,
} from './lock-test-project.js';

// The Git cache takes the home folder when its module is loaded
const home = await vi.hoisted(async () => {
  const { mkdtemp } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const temporary = await mkdtemp(join(tmpdir(), 'prs-paths-home-'));
  const real = ['HOME', 'USERPROFILE'].map((name) => [name, process.env[name]] as const);
  for (const [name] of real) process.env[name] = temporary;
  return { real, temporary };
});

const skill = (name: string): string =>
  [
    '---',
    `name: ${name}`,
    'description: d',
    'references:',
    '  - references/r.md',
    '---',
    'Body',
    '',
  ].join('\n');

describe.skipIf(process.platform === 'win32')('registry paths of prs lock', () => {
  let served: string;
  let server: Server;
  let url: string;
  let project: string;
  let authorization: string[];

  const imports = (...lines: string[]): Promise<void> => writeEntry(lines.join('\n'));
  const referencePaths = async (): Promise<string[]> =>
    Object.keys((await readLockfile()).references ?? {})
      .map((key) => key.split('\0')[1]!)
      .sort((left, right) => left.localeCompare(right));

  beforeAll(async () => {
    served = await mkdtemp(join(tmpdir(), 'prs-paths-served-'));
    const git = gitIn(served);
    const file = async (path: string, content: string): Promise<void> => {
      await mkdir(dirname(join(served, 'work', path)), { recursive: true });
      await writeFile(join(served, 'work', path), content);
    };
    git('init', '--initial-branch=main', 'work');
    await file('std/sec.prs', '@meta { id: "sec" syntax: "1.0.0" }\n');
    for (const name of ['a', 'b']) {
      await file(`skills/${name}/SKILL.md`, skill(name));
      await file(`skills/${name}/references/r.md`, `reference ${name}\n`);
    }
    await file(
      'std/helper.prs',
      '@meta { id: "helper" syntax: "1.0.0" }\n@skills { helper: { description: "d" content: "c" } }\n'
    );
    // A file of the same name beside the skill folders is not the reference
    await file('skills/references/r.md', 'decoy\n');
    commitWork(served, 'a');
    git('clone', '--bare', 'work', 'org/repo.git');
    const listening = await listen(served, (request, response) => {
      if (request.headers.authorization) authorization.push(request.headers.authorization);
      serveGit(served, request, response);
    });
    server = listening.server;
    url = `http://${listening.host}/org/repo.git`;
  });

  afterAll(async () => {
    server.close();
    await rm(served, { recursive: true, force: true });
    await rm(home.temporary, { recursive: true, force: true });
    for (const [name, value] of home.real) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  beforeEach(async () => {
    project = await enterProject('prs-paths-project-');
    await configure(`  '@x': '${url}'`);
    authorization = [];
  });

  afterEach(async () => {
    await leaveProject(project);
  });

  it('asks an http registry over http and keeps its URL as the lock key', async () => {
    await imports('@inherit @x/std/sec');

    await lock();

    expect(Object.keys((await readLockfile()).dependencies)).toEqual([url]);
    await compile();
  });

  it('sends no token to an http registry', async () => {
    await writeConfig(
      'registry:',
      '  git:',
      `    url: '${url}'`,
      '    auth:',
      '      type: token',
      '      token: dummy-token'
    );
    await imports();

    await lock();

    expect(Object.keys((await readLockfile()).dependencies)).toEqual([url]);
    expect(authorization).toEqual([]);
  });

  it('locks the references of a skill folder and checks their hashes', async () => {
    await imports('@use @x/skills/a');

    await lock();

    expect(await referencePaths()).toEqual(['skills/a/references/r.md']);
    await compile();

    const stored = await readLockfile();
    const [key, reference] = Object.entries(stored.references!)[0]!;
    stored.references = { [key]: { ...reference, hash: `sha256-${'0'.repeat(64)}` } };
    await writeFile('promptscript.lock', stringifyYaml(stored));
    process.exitCode = undefined;

    await compileCommand({ force: true });

    expect(process.exitCode, printed()).toBe(1);
  });

  it('keeps references of the same name apart between skill folders', async () => {
    await imports('@use @x/skills/a as one', '@use @x/skills/b as two');

    await lock();

    expect(await referencePaths()).toEqual([
      'skills/a/references/r.md',
      'skills/b/references/r.md',
    ]);
    await compile();
  });

  it('takes a reference that @extend adds from the folder of that file', async () => {
    await writeFile('.promptscript/loc.md', 'local\n');
    await imports(
      '@use @x/std/helper as z',
      '@extend z.skills.helper { references: ["./loc.md"] }'
    );

    await lock();

    expect(await referencePaths()).toEqual([]);
    await compile();
  });

  it('locks each reference of a folder that holds several skills', async () => {
    await imports('@use @x/skills');

    await lock();

    expect(await referencePaths()).toEqual([
      'skills/a/references/r.md',
      'skills/b/references/r.md',
    ]);
    await compile();
  });
});

import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Lockfile } from '@promptscript/core';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { compileCommand } from '../compile.js';
import { lockCommand } from '../lock.js';
import { vendorCheckCommand, vendorSyncCommand } from '../vendor.js';
import { validateCommand } from '../validate.js';
import { serveGit } from './git-http-backend.js';
import {
  gitIn,
  commitWork,
  listen,
  enterProject,
  leaveProject,
  configure,
  writeEntry,
  printed,
  clearOutput,
  succeeds,
  lock,
  compile,
} from './lock-test-project.js';

const PASSWORD = 'pwsecret';
const WARNING = 'If it is a password or token, change it';

describe.skipIf(process.platform === 'win32')('registry passwords and the lockfile', () => {
  let served: string;
  let server: Server;
  let host: string;
  let project: string;

  const registryUrl = (userInfo: string): string => `http://${userInfo}${host}/org/repo.git`;
  const configureRegistry = (url: string): Promise<void> => configure(`  '@x': '${url}'`);
  const read = (file: string): Promise<string> => readFile(join(project, file), 'utf-8');
  /** The lockfile as earlier versions wrote it: the password in the key. */
  const writeOldLock = async (): Promise<void> => {
    const text = await read('promptscript.lock');
    const old = text.replaceAll(registryUrl(''), registryUrl(`bot:${PASSWORD}@`));
    expect(old).toContain(PASSWORD);
    await writeFile('promptscript.lock', old);
  };

  beforeAll(async () => {
    served = await mkdtemp(join(tmpdir(), 'prs-lock-served-'));
    const git = gitIn(served);
    git('init', '--initial-branch=main', 'work');
    await mkdir(join(served, 'work', 'std'));
    await writeFile(
      join(served, 'work', 'std', 'sec.prs'),
      '@meta { id: "sec" syntax: "1.0.0" }\n@standards { security: ["Use TLS"] }\n'
    );
    await mkdir(join(served, 'work', 'skills', 'references'), { recursive: true });
    await writeFile(
      join(served, 'work', 'skills', 'a.prs'),
      '@meta { id: "a" syntax: "1.0.0" }\n' +
        '@skills { a: { description: "d" content: "c" references: ["references/r.md"] } }\n'
    );
    await writeFile(join(served, 'work', 'skills', 'references', 'r.md'), 'reference\n');
    commitWork(served, 'a', '1.0.0');
    await writeFile(join(served, 'work', 'second.txt'), 'second\n');
    commitWork(served, 'b', '2.0.0');
    git('clone', '--bare', 'work', 'org/repo.git');
    ({ server, host } = await listen(served, (request, response) => {
      if (request.url?.startsWith('/private/')) {
        response.writeHead(401, { 'www-authenticate': 'Basic realm="git"' });
        response.end();
        return;
      }
      serveGit(served, request, response);
    }));
  });

  afterAll(async () => {
    server.close();
    await rm(served, { recursive: true, force: true });
  });

  beforeEach(async () => {
    project = await enterProject('prs-lock-project-');
    await writeEntry('@inherit @x/std/sec');
    await configureRegistry(registryUrl(`bot:${PASSWORD}@`));
  });

  afterEach(async () => {
    await leaveProject(project);
  });

  // Reads the config only, so it fails without opening a dialog
  it('leaves Git without a credential helper', () => {
    // Sees a helper for this URL too. 1 is "not set", a broken config gives 128
    expect(() =>
      gitIn(project)('config', '--get-urlmatch', 'credential.helper', registryUrl(''))
    ).toThrow(expect.objectContaining({ status: 1 }));
  });

  it('keeps the password out of the lockfile and the vendor manifest', async () => {
    await lock();

    const lockfile = await read('promptscript.lock');
    expect(lockfile).toContain(registryUrl(''));
    expect(lockfile).not.toMatch(/pwsecret|bot/);
    expect(await compile()).not.toContain(WARNING);
    expect(await read('CLAUDE.md')).toContain('Use TLS');

    await succeeds(() => vendorSyncCommand({}));
    const manifest = await read('.promptscript/vendor/.vendor-manifest.json');
    expect(manifest).toContain(registryUrl(''));
    expect(manifest).not.toMatch(/pwsecret|bot:/);
    await succeeds(() => vendorCheckCommand({}));
    await rm(join(project, 'home'), { recursive: true, force: true });
    await compile();
  });

  it('works with a lockfile that holds the password, warns, and cleans it on lock', async () => {
    await lock();
    await writeOldLock();

    expect(await compile()).toContain(WARNING);
    await succeeds(() => compileCommand({ check: true }));
    await succeeds(() => validateCommand({ strict: true }));

    expect(await lock()).toContain(WARNING);
    expect(await read('promptscript.lock')).not.toContain(PASSWORD);
    expect(await compile()).not.toContain(WARNING);
  });

  it('keeps the password of a fallback URL out of the lockfile', async () => {
    const closed = `http://${host}/private/repo.git`;
    const fallback = registryUrl(`bot:${PASSWORD}@`);
    await writeFile(
      'promptscript.yaml',
      [
        'id: t',
        "syntax: '1.0.0'",
        'includePromptScriptSkill: false',
        'registries:',
        "  '@x':",
        `    url: '${closed}'`,
        `    fallbackUrl: '${fallback}'`,
        'targets:',
        '  - claude',
        '',
      ].join('\n')
    );

    await lock();

    const lockfile = await read('promptscript.lock');
    expect(lockfile).toContain(`gitUrl: ${registryUrl('')}`);
    expect(lockfile).not.toContain(PASSWORD);
    await compile();
  });

  it('warns about a vendor manifest that holds the password, until the next sync', async () => {
    await lock();
    await succeeds(() => vendorSyncCommand({}));
    const manifest = '.promptscript/vendor/.vendor-manifest.json';
    const text = await read(manifest);
    await writeFile(manifest, text.replaceAll(registryUrl(''), registryUrl(`bot:${PASSWORD}@`)));

    expect(await succeeds(() => vendorCheckCommand({}))).toContain(WARNING);
    await compile();
    await succeeds(() => vendorSyncCommand({}));
    expect(await read(manifest)).not.toContain(PASSWORD);
    expect(await succeeds(() => vendorCheckCommand({}))).not.toContain(WARNING);
  });

  const configureTwo = (): Promise<void> =>
    configure(`  '@x': '${registryUrl('good:PW1@')}'`, `  '@y': '${registryUrl('good:PW2@')}'`);
  const imports = (first: string, second: string): Promise<void> =>
    writeEntry(`@use @x/std/sec@${first} as one\n@use @y/std/sec@${second} as two`);

  it('does not pick one of two versions when two registries differ in credentials', async () => {
    await configureTwo();
    await imports('1.0.0', '2.0.0');
    process.exitCode = undefined;

    await lockCommand({});

    expect(process.exitCode).toBe(1);
    expect(printed()).toMatch(/1\.0\.0, 2\.0\.0/);
    // The random name of the project folder can hold a mark
    expect(printed().replaceAll(basename(project), '')).not.toMatch(/PW1|PW2/);
  });

  it('verifies the references of a skill imported through the second registry', async () => {
    await configureTwo();
    await writeEntry('@use @x/std/sec as one\n@use @y/skills/a');
    await lock();
    const lockfile = parseYaml(await read('promptscript.lock')) as Lockfile;
    const [key, reference] = Object.entries(lockfile.references ?? {})[0]!;
    await compile();

    lockfile.references = { [key]: { ...reference, hash: `sha256-${'0'.repeat(64)}` } };
    await writeFile('promptscript.lock', stringifyYaml(lockfile));
    clearOutput();
    await compileCommand({ force: true });

    expect(process.exitCode, printed()).toBe(1);
  });

  it('asks for prs lock when an old lockfile has two different pins of one repository', async () => {
    await configureTwo();
    await imports('1.0.0', '1.0.0');
    await lock();
    const stored = await read('promptscript.lock');
    const parsed = JSON.parse(JSON.stringify(parseYaml(stored))) as Lockfile;
    const pin = parsed.dependencies[registryUrl('')]!;
    await writeFile(
      'promptscript.lock',
      stringifyYaml({
        version: 1,
        dependencies: {
          [registryUrl('good:PW1@')]: pin,
          [registryUrl('good:PW2@')]: { ...pin, version: '2.0.0', commit: 'b'.repeat(40) },
        },
      })
    );
    clearOutput();

    await compileCommand({ force: true });

    expect(process.exitCode).toBe(1);
    expect(printed()).toContain('two entries');
    expect(printed()).toContain('prs lock');
    expect(await lock()).toContain('two entries');
    await compile();
  });

  it('does not print a token written without a scheme', async () => {
    await configureRegistry(`tok3nvalue@${host}/org/repo`);
    await writeEntry('@use @x/std/sec@1.0.0 as one\n' + '@use @x/std/sec@2.0.0 as two');
    process.exitCode = undefined;

    await lockCommand({});

    expect(process.exitCode).toBe(1);
    expect(printed()).not.toContain('tok3nvalue');
  });

  it.each([
    ['removed', ''],
    ['changed', 'bot:other@'],
  ])('still finds the pin when the password is %s in the config', async (_name, userInfo) => {
    await lock();
    await writeOldLock();
    await configureRegistry(registryUrl(userInfo));

    expect(await compile()).toContain(WARNING);
    await lock();
    expect(await read('promptscript.lock')).not.toMatch(/pwsecret|other/);
    await compile();
  });

  it('does not print a token written as a user name when tags cannot be listed', async () => {
    await configureRegistry(`http://tok3nvalue@${host}/private/repo.git`);
    await writeEntry('@use @x/std/sec@^1.0.0 as one');
    process.exitCode = undefined;

    await lockCommand({});

    expect(process.exitCode).toBe(1);
    expect(printed()).toContain('could not read Password');
    expect(printed()).not.toContain('tok3nvalue');
  });
});

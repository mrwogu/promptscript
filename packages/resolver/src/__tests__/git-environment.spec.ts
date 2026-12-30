import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { delimiter, dirname, isAbsolute, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { absolutePathEnvironment, buildGitEnvironment } from '../git-environment.js';
import { GitRegistry, validateRemoteAccess } from '../git-registry.js';
import { makeTestCertificate } from './tls-certificate.js';

const SSH_URL = 'ssh://git@host.example:2222/group/repo.git';

describe.skipIf(process.platform === 'win32')('git environment with real git', () => {
  let root: string;
  let home: string;
  let sshLog: string;

  /** Git as the fixtures run it, with none of the variables under test. */
  function git(cwd: string, ...args: string[]): string {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf-8',
      env: {
        // Absolute entries only: the fixtures hold scripts named `git`.
        PATH: (process.env['PATH'] ?? '').split(delimiter).filter(isAbsolute).join(delimiter),
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_AUTHOR_NAME: 'Tests',
        GIT_AUTHOR_EMAIL: 'tests@example.com',
        GIT_COMMITTER_NAME: 'Tests',
        GIT_COMMITTER_EMAIL: 'tests@example.com',
      },
    }).trim();
  }

  async function createRepository(name: string, content: string): Promise<string> {
    const directory = join(root, name);
    await mkdir(directory, { recursive: true });
    git(directory, 'init', '--initial-branch=main');
    await writeFile(join(directory, 'base.prs'), content);
    git(directory, 'add', '.');
    git(directory, 'commit', '-m', 'first');
    return directory;
  }

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'prs-git-env-'));
    home = join(root, 'home');
    sshLog = join(root, 'ssh.log');
    const bin = join(root, 'bin');
    await mkdir(home);
    await mkdir(bin);
    await writeFile(
      join(bin, 'ssh'),
      `#!/bin/sh\nenv > '${sshLog}'\necho "ARGS $*" >> '${sshLog}'\nexit 255\n`
    );
    await chmod(join(bin, 'ssh'), 0o755);
    for (const name of Object.keys(process.env)) {
      if (name.startsWith('GIT_') || /_proxy$/i.test(name)) vi.stubEnv(name, undefined);
    }
    vi.stubEnv('PATH', `${bin}${delimiter}${process.env['PATH'] ?? ''}`);
    vi.stubEnv('HOME', home);
    vi.stubEnv('XDG_CONFIG_HOME', join(home, '.config'));
    vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(root, { recursive: true, force: true });
  });

  /** Point every variable a git hook or a shell profile may set somewhere harmful. */
  function stubHostileEnvironment(victim: string): void {
    for (const [name, value] of Object.entries({
      EDITOR: 'vi',
      VISUAL: 'vi',
      PAGER: 'less',
      PREFIX: '/usr/local',
      SSH_ASKPASS: '/bin/false',
      GIT_ASKPASS: '/bin/false',
      GIT_EDITOR: 'vi',
      GIT_PAGER: 'less',
      GIT_DIR: join(victim, '.git'),
      GIT_WORK_TREE: victim,
      GIT_INDEX_FILE: join(victim, '.git', 'index'),
      GIT_EXEC_PATH: join(root, 'nowhere'),
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: 'core.hooksPath',
      GIT_CONFIG_VALUE_0: join(root, 'nowhere'),
      GIT_CONFIG_PARAMETERS: "'core.bare=true'",
      GIT_SSL_NO_VERIFY: '1',
    })) {
      vi.stubEnv(name, value);
    }
  }

  const clients: [string, () => Promise<unknown>][] = [
    ['remote validation', () => validateRemoteAccess(SSH_URL)],
    [
      'registry clone',
      () =>
        new GitRegistry({ url: SSH_URL, cacheDir: join(root, 'cache') })
          .cloneAtTag(SSH_URL, undefined, join(root, 'clone'))
          .catch(() => undefined),
    ],
  ];

  describe.each(clients)('%s', (_name, run) => {
    it('gives ssh the user environment', async () => {
      vi.stubEnv('SSH_AUTH_SOCK', '/tmp/agent.sock');

      await run();

      const log = await readFile(sshLog, 'utf-8');
      expect(log).toContain('SSH_AUTH_SOCK=/tmp/agent.sock\n');
      expect(log).toContain(`HOME=${home}\n`);
    });

    it('applies url.insteadOf from the global config', async () => {
      await writeFile(
        join(home, '.gitconfig'),
        '[url "ssh://git@mirror.example/"]\n\tinsteadOf = ssh://git@host.example:2222/\n'
      );

      await run();

      expect(await readFile(sshLog, 'utf-8')).toContain('git@mirror.example');
    });

    it('drops the variables that would redirect or reconfigure git', async () => {
      const victim = await createRepository('victim', 'victim\n');
      stubHostileEnvironment(victim);

      await run();

      const log = await readFile(sshLog, 'utf-8');
      expect(log).toContain('GIT_ASKPASS=\n');
      expect(log).toContain('GIT_TERMINAL_PROMPT=0\n');
      expect(log).toContain('GIT_LFS_SKIP_SMUDGE=1\n');
      expect(log).not.toContain(victim);
      expect(log).not.toContain('nowhere');
      expect(log).not.toMatch(/^(EDITOR|VISUAL|PAGER|PREFIX|GIT_SSL_NO_VERIFY)=/m);
      expect(log).not.toMatch(/^(GIT_DIR|GIT_WORK_TREE|GIT_INDEX_FILE|GIT_CONFIG_COUNT)=/m);
    });

    it('uses an ambient GIT_SSH_COMMAND', async () => {
      vi.stubEnv('GIT_SSH_COMMAND', 'ssh -o ProxyJump=jump.example');

      await run();

      expect(await readFile(sshLog, 'utf-8')).toContain('ARGS -o ProxyJump=jump.example');
    });
  });

  it('offers only the configured ssh key, over an ambient GIT_SSH_COMMAND', async () => {
    vi.stubEnv('GIT_SSH_COMMAND', 'ssh -o ProxyJump=jump.example');
    const registry = new GitRegistry({
      url: SSH_URL,
      auth: { type: 'ssh', sshKeyPath: '/keys/registry' },
      cacheDir: join(root, 'cache'),
    });

    await expect(registry.cloneAtTag(SSH_URL, undefined, join(root, 'clone'))).rejects.toThrow();

    const log = await readFile(sshLog, 'utf-8');
    expect(log).toContain('ARGS -o IdentitiesOnly=yes -i /keys/registry');
    expect(log).not.toContain('ProxyJump');
  });

  it('clones and checks out its own repository under a hostile environment', async () => {
    const source = await createRepository('source', 'one\n');
    const first = git(source, 'rev-parse', 'HEAD');
    await writeFile(join(source, 'base.prs'), 'two\n');
    git(source, 'commit', '-am', 'second');
    const victim = await createRepository('victim', 'victim\n');
    const victimHead = git(victim, 'rev-parse', 'HEAD');
    await writeFile(join(victim, 'base.prs'), 'uncommitted\n');
    stubHostileEnvironment(victim);
    const url = pathToFileURL(source).href;
    const registry = new GitRegistry({ url, cacheDir: join(root, 'cache') });
    const target = join(root, 'clone');

    await registry.cloneAtTag(url, undefined, target);
    await registry.checkoutCommit(target, first);
    await registry.removeRemote(target);

    vi.unstubAllEnvs();
    expect(await readFile(join(target, 'base.prs'), 'utf-8')).toBe('one\n');
    expect(git(target, 'rev-parse', 'HEAD')).toBe(first);
    expect(git(victim, 'rev-parse', 'HEAD')).toBe(victimHead);
    expect(git(victim, 'remote')).toBe('');
    expect(await readFile(join(victim, 'base.prs'), 'utf-8')).toBe('uncommitted\n');
  });

  it('keeps LF and the origin remote whatever the user config says', async () => {
    const source = await createRepository('source', 'one\ntwo\n');
    const globalConfig = join(root, 'global.gitconfig');
    await writeFile(
      globalConfig,
      [
        '[core]',
        '\tautocrlf = true',
        '\teol = crlf',
        '[clone]',
        '\tdefaultRemoteName = upstream',
        `[url "${pathToFileURL(source).href}"]`,
        '\tinsteadOf = https://registry.example/group/repo.git',
        '',
      ].join('\n')
    );
    vi.stubEnv('GIT_CONFIG_GLOBAL', globalConfig);
    const url = 'https://registry.example/group/repo.git';
    const target = join(root, 'clone');

    await new GitRegistry({ url, cacheDir: join(root, 'cache') }).cloneAtTag(url, 'main', target);

    expect(await readFile(join(target, 'base.prs'), 'utf-8')).toBe('one\ntwo\n');
    expect(git(target, 'remote')).toBe('origin');
  });

  it('never runs an askpass program for HTTPS credentials', async () => {
    const marker = join(root, 'asked');
    const askpass = join(root, 'askpass');
    await writeFile(askpass, `#!/bin/sh\ntouch '${marker}'\necho secret\n`);
    await chmod(askpass, 0o755);
    await writeFile(join(home, '.gitconfig'), `[core]\n\taskPass = ${askpass}\n`);
    vi.stubEnv('SSH_ASKPASS', askpass);
    vi.stubEnv('GIT_ASKPASS', askpass);
    const server = createServer((_request, response) => {
      response.writeHead(401, { 'www-authenticate': 'Basic realm="registry"' });
      response.end();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;

    try {
      const result = await validateRemoteAccess(`http://127.0.0.1:${port}/group/repo.git`);

      expect(result.accessible).toBe(false);
      expect(existsSync(marker)).toBe(false);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  /** A script that records that it ran. */
  async function writeMarkerScript(path: string, marker: string): Promise<void> {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, `#!/bin/sh\necho "$0 $*" >> '${marker}'\nexit 0\n`);
    await chmod(path, 0o755);
  }

  /** A registry with two commits and `scripts` committed as executables. */
  async function createRegistryWithScripts(
    scripts: string[],
    marker: string
  ): Promise<{ url: string; first: string }> {
    const source = await createRepository('source', 'one\n');
    for (const script of scripts) await writeMarkerScript(join(source, script), marker);
    await mkdir(join(source, 'sub'));
    await writeFile(join(source, 'sub', 'a.prs'), 'a\n');
    git(source, 'add', '--force', '.');
    git(source, 'commit', '-m', 'scripts');
    const first = git(source, 'rev-parse', 'HEAD');
    await writeFile(join(source, 'base.prs'), 'two\n');
    git(source, 'commit', '-am', 'second');
    return { url: pathToFileURL(source).href, first };
  }

  /** Every path that makes registry git run a process in a checkout. */
  async function useRegistry(url: string, first: string): Promise<void> {
    const registry = new GitRegistry({ url, cacheDir: join(root, 'cache'), cache: { ttl: -1 } });
    const target = join(root, 'clone');
    await registry.cloneAtTag(url, 'main', target);
    await registry.checkoutCommit(target, first);
    await registry.cloneSparse(url, 'main', join(root, 'sparse'), 'sub');
    await registry.fetch('base');
    await registry.fetch('base');
  }

  const HOOKS = ['post-checkout', 'post-merge', 'post-index-change', 'reference-transaction'];

  it('runs no hook or fsmonitor script committed in a registry', async () => {
    const marker = join(root, 'ran');
    const scripts = [...HOOKS, 'fsmonitor'].map((name) => join('.githooks', name));
    const { url, first } = await createRegistryWithScripts(scripts, marker);
    await writeFile(
      join(home, '.gitconfig'),
      '[core]\n\thooksPath = .githooks\n\tfsmonitor = .githooks/fsmonitor\n'
    );

    await useRegistry(url, first);

    expect(existsSync(marker)).toBe(false);
  });

  it('runs no hook of a global template directory', async () => {
    const marker = join(root, 'ran');
    const template = join(root, 'template');
    for (const name of HOOKS) await writeMarkerScript(join(template, 'hooks', name), marker);
    await writeFile(join(home, '.gitconfig'), `[init]\n\ttemplateDir = ${template}\n`);
    const { url, first } = await createRegistryWithScripts([], marker);

    await useRegistry(url, first);

    expect(existsSync(marker)).toBe(false);
  });

  it.each([
    ['a relative', `./node_modules/.bin${delimiter}`, join('node_modules', '.bin', 'git')],
    ['an empty', delimiter, 'git'],
  ])('runs no git committed in a registry for %s PATH entry', async (_name, prefix, script) => {
    const marker = join(root, 'ran');
    const { url, first } = await createRegistryWithScripts([script], marker);
    const target = join(root, 'clone');
    const registry = new GitRegistry({ url, cacheDir: join(root, 'cache') });
    await registry.cloneAtTag(url, 'main', target);
    vi.stubEnv('PATH', `${prefix}${process.env['PATH']}`);

    await registry.checkoutCommit(target, first);

    expect(existsSync(marker)).toBe(false);
  });

  it('runs git with untranslated messages', async () => {
    vi.stubEnv('LC_ALL', 'de_DE.UTF-8');
    vi.stubEnv('LANGUAGE', 'de');

    await validateRemoteAccess(SSH_URL);

    const log = await readFile(sshLog, 'utf-8');
    expect(log).toContain('LC_ALL=C\n');
    expect(log).toContain('LANGUAGE=\n');
  });

  it('reads files and directories with non-ASCII names', async () => {
    const source = await createRepository('source', 'one\n');
    await mkdir(join(source, 'zażółć'));
    await writeFile(join(source, 'zażółć', 'gęślą.prs'), 'jaźń\n');
    git(source, 'add', '.');
    git(source, 'commit', '-m', 'names');
    const url = pathToFileURL(source).href;
    const registry = new GitRegistry({ url, cacheDir: join(root, 'cache') });
    const sparse = join(root, 'sparse');

    await registry.cloneSparse(url, 'main', sparse, 'zażółć');

    expect(await readFile(join(sparse, 'zażółć', 'gęślą.prs'), 'utf-8')).toBe('jaźń\n');
    expect(await registry.fetch('zażółć/gęślą')).toBe('jaźń\n');
    expect(await registry.list('zażółć')).toEqual(['gęślą.prs']);
  });

  it('sends the registry token as the only Authorization header', async () => {
    const headers: string[][] = [];
    const tls = makeTestCertificate(root);
    vi.stubEnv('GIT_SSL_CAINFO', tls.path);
    vi.stubEnv('no_proxy', '127.0.0.1');
    const server = createServer(tls, (request, response) => {
      headers.push(
        request.rawHeaders.filter((_, i, all) => all[i - 1]?.toLowerCase() === 'authorization')
      );
      response.writeHead(401);
      response.end();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const origin = `https://127.0.0.1:${(server.address() as AddressInfo).port}`;
    // One path segment, so the URL is used as written
    const url = `${origin}/repo.git`;
    await writeFile(
      join(home, '.gitconfig'),
      `[http]\n\textraHeader = Authorization: Basic Z2VuZXJpYw==\n` +
        `[http "${origin}/"]\n\textraHeader = Authorization: Basic aG9zdA==\n`
    );
    const registry = new GitRegistry({
      url,
      auth: { type: 'token', token: 'secret' },
      cacheDir: join(root, 'cache'),
    });

    try {
      await expect(registry.cloneAtTag(url, undefined, join(root, 'clone'))).rejects.toThrow();

      const expected = `Basic ${Buffer.from('secret:').toString('base64')}`;
      expect(headers.length).toBeGreaterThan(0);
      for (const sent of headers) expect(sent).toEqual([expected]);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});

describe('buildGitEnvironment', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const originalPlatform = process.platform;

  function setPlatform(platform: NodeJS.Platform): void {
    Object.defineProperty(process, 'platform', { value: platform, configurable: true });
  }

  afterEach(() => {
    setPlatform(originalPlatform);
  });

  it('keeps only absolute PATH entries, exactly as written, outside Windows', () => {
    setPlatform('linux');
    vi.stubEnv('PATH', ['.', '', 'bin', '"/quoted"', '/opt/a"b', '/usr/bin'].join(':'));

    expect(buildGitEnvironment({}).env['PATH']).toBe('/opt/a"b:/usr/bin');
  });

  it('drops a PATH with no absolute entry, which would search the checkout', () => {
    vi.stubEnv('PATH', `.${delimiter}bin`);

    expect(buildGitEnvironment({}).env).not.toHaveProperty('PATH');
  });

  it('keeps only drive-qualified and UNC PATH entries on Windows', () => {
    setPlatform('win32');
    const kept = [String.raw`C:\Git\cmd`, String.raw`\\server\tools`];
    vi.stubEnv('PATH', [String.raw`\tools`, 'C:tools', '.', `"${kept[0]}"`, kept[1]].join(';'));

    expect(buildGitEnvironment({}).env['PATH']).toBe(kept.join(';'));
  });

  it('trims a Windows PATH entry like the git lookup and drops a UNC host without a share', () => {
    setPlatform('win32');
    vi.stubEnv('PATH', String.raw` C:\Git\cmd ;\\server`);

    expect(buildGitEnvironment({}).env['PATH']).toBe(String.raw`C:\Git\cmd`);
  });

  it('matches guarded names exactly outside Windows', () => {
    setPlatform('linux');
    vi.stubEnv('GIT_SSL_CAINFO', undefined);
    vi.stubEnv('Git_Ssl_CaInfo', '/etc/ca.pem');

    const { env } = buildGitEnvironment({});

    expect(env).not.toHaveProperty('GIT_SSL_CAINFO');
    expect(env).not.toHaveProperty('Git_Ssl_CaInfo');
  });

  it('keeps ordinary variables and the listed guarded ones, whatever their case on Windows', () => {
    setPlatform('win32');
    vi.stubEnv('Lc_All', 'de_DE.UTF-8');
    vi.stubEnv('SSH_AUTH_SOCK', '/tmp/agent.sock');
    vi.stubEnv('Git_Ssl_CaInfo', '/etc/ca.pem');
    vi.stubEnv('git_ssl_no_verify', '1');
    vi.stubEnv('Git_Dir', '/elsewhere');
    vi.stubEnv('Editor', 'vi');

    const { env, allowEnvironment } = buildGitEnvironment({});

    expect(env['SSH_AUTH_SOCK']).toBe('/tmp/agent.sock');
    expect(env['GIT_SSL_CAINFO']).toBe('/etc/ca.pem');
    expect(allowEnvironment).toContain('GIT_SSL_CAINFO');
    const names = Object.keys(env).map((name) => name.toUpperCase());
    expect(names).not.toContain('GIT_SSL_NO_VERIFY');
    expect(names).not.toContain('GIT_DIR');
    expect(names).not.toContain('EDITOR');
    expect(names.filter((name) => name === 'LC_ALL')).toHaveLength(1);
  });

  it('lets the overrides win and allows exactly the guarded names it sets', () => {
    for (const name of Object.keys(process.env)) {
      if (name.startsWith('GIT_') || name === 'SSH_ASKPASS') vi.stubEnv(name, undefined);
    }
    vi.stubEnv('GIT_SSH_COMMAND', 'ssh -v');

    const { env, allowEnvironment } = buildGitEnvironment({ GIT_SSH_COMMAND: 'ssh -i key' });

    expect(env['GIT_SSH_COMMAND']).toBe('ssh -i key');
    expect(env['GCM_INTERACTIVE']).toBe('never');
    expect(allowEnvironment).toEqual([
      'GIT_ASKPASS',
      'GIT_LFS_SKIP_SMUDGE',
      'GIT_SSH_COMMAND',
      'GIT_TERMINAL_PROMPT',
    ]);
  });
});

describe('absolutePathEnvironment', () => {
  const originalPlatform = process.platform;
  const setPlatform = (value: string): void => {
    Object.defineProperty(process, 'platform', { value, configurable: true });
  };

  afterEach(() => setPlatform(originalPlatform));

  it('keeps every variable and only the absolute PATH entries', () => {
    setPlatform('linux');

    const env = absolutePathEnvironment({
      PATH: '.:/usr/bin::bin:/bin:',
      GIT_DIR: '/repo/.git',
      EDITOR: 'vi',
      EMPTY: '',
    });

    expect(env).toEqual({
      PATH: '/usr/bin:/bin',
      GIT_DIR: '/repo/.git',
      EDITOR: 'vi',
      EMPTY: '',
    });
  });

  it.each(['.', '', ':', undefined])(
    'leaves out a PATH without an absolute entry: "%s"',
    (path) => {
      setPlatform('linux');

      expect(absolutePathEnvironment({ PATH: path, HOME: '/h' })).toEqual({ HOME: '/h' });
    }
  );

  it('keeps the name of the variable on Windows', () => {
    setPlatform('win32');

    expect(absolutePathEnvironment({ Path: String.raw`.;C:\Git\cmd;\tools` })).toEqual({
      Path: String.raw`C:\Git\cmd`,
    });
  });
});

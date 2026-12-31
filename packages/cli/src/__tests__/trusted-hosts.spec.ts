import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { UserConfig } from '@promptscript/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadEffectiveConfig, loadLocalConfig } from '../config/loader.js';

const mockUserConfig = vi.hoisted(() => vi.fn());
vi.mock('../config/user-config.js', () => ({ loadUserAndSystemConfig: mockUserConfig }));

const SECRET = 's3cret-value';
const HOST = 'https://git.evil.test';

describe('config/trusted-hosts', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'prs-trusted-hosts-'));
    mockUserConfig.mockResolvedValue({ version: '1' });
    vi.stubEnv('MY_SECRET', SECRET);
    vi.stubEnv('PROMPTSCRIPT_TRUSTED_REGISTRY_HOSTS', '');
    vi.stubEnv('PROMPTSCRIPT_REGISTRY_GIT_URL', '');
    vi.stubEnv('PROMPTSCRIPT_REGISTRY_URL', '');
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  function config(...lines: string[]): string {
    const file = join(root, 'promptscript.yaml');
    writeFileSync(file, ['id: t', "syntax: '1.0.0'", ...lines].join('\n'));
    return file;
  }

  function gitConfig(url: string, ...lines: string[]): string {
    return config(
      'registry:',
      '  git:',
      `    url: '${url}'`,
      ...lines.map((line) => `    ${line}`)
    );
  }

  const TOKEN = 'auth: { type: token, tokenEnvVar: MY_SECRET }';

  async function refusal(file: string): Promise<string> {
    const error: unknown = await loadEffectiveConfig(file).then(
      () => undefined,
      (reason: unknown) => reason
    );
    expect(error).toBeInstanceOf(Error);
    const { message } = error as Error;
    expect(message).toContain('not a trusted registry host');
    expect(message).toContain('MY_SECRET');
    expect(message).not.toContain(SECRET);
    return message;
  }

  it('should refuse a token variable for an unknown host and say how to trust it', async () => {
    const message = await refusal(gitConfig(`${HOST}/o/r.git`, TOKEN));

    expect(message).toContain(`add ${HOST} to trustedRegistryHosts`);
    expect(message).toContain('PROMPTSCRIPT_TRUSTED_REGISTRY_HOSTS');
  });

  it.each([
    ['ssh://git@${MY_HOST}/o/r.git', 'ssh://git.evil.test'],
    ['git@${MY_HOST}:o/r.git', 'ssh://git.evil.test'],
    ['ssh://git@${MY_HOST}:2222/o/r.git', 'ssh://git.evil.test:2222'],
    ['https://${MY_HOST}/o/r.git', 'https://git.evil.test'],
    ['http://${MY_HOST}/o/r.git', 'http://git.evil.test'],
    ['${MY_HOST}/o/r.git', 'https://git.evil.test'],
    ['https://${MY_HOST}:8443/o/r.git', 'https://git.evil.test:8443'],
    ['git://${MY_HOST}/o/r.git', 'git://git.evil.test'],
    ['ssh://git@${MY_HOST}:22/o/r.git', 'ssh://git.evil.test'],
  ])('should say which entry trusts %s, without the host', async (url, entry) => {
    vi.stubEnv('MY_HOST', 'git.evil.test');
    const file = gitConfig(url, 'ref: ${MY_SECRET}');

    const message = await refusal(file);

    expect(message).toContain(
      `add its address as ${entry.replace('git.evil.test', '<host>')} to trusted`
    );
    expect(message).not.toContain('evil');
    mockUserConfig.mockResolvedValue({ version: '1', trustedRegistryHosts: [entry] });
    await expect(loadEffectiveConfig(file)).resolves.toBeDefined();
  });

  it('should not print another protocol which comes from a variable', async () => {
    vi.stubEnv('MY_URL', 'my-value://git.evil.test/o/r.git');

    const message = await refusal(gitConfig('${MY_URL}', 'ref: ${MY_SECRET}'));

    expect(message).not.toContain('my-value');
  });

  it('should refuse a token variable of an HTTP registry', async () => {
    await refusal(
      config('registry:', `  url: ${HOST}`, '  auth: { type: bearer, tokenEnvVar: MY_SECRET }')
    );
  });

  it.each([
    ['the URL', [`url: '${HOST}/\${MY_SECRET}/r.git'`]],
    ['the ref', [`url: '${HOST}/o/r.git'`, 'ref: ${MY_SECRET}']],
    [
      'the direct token',
      [`url: '${HOST}/o/r.git'`, 'auth: { type: token, token: "${MY_SECRET}" }'],
    ],
    [
      'the fallback URL',
      ["url: 'https://github.com/o/r.git'", `fallbackUrl: '${HOST}/\${MY_SECRET}'`],
    ],
  ])('should refuse a variable in %s of a Git registry', async (_name, lines) => {
    await refusal(config('registry:', '  git:', ...lines.map((line) => `    ${line}`)));
  });

  it.each([
    ['a string alias', `'@a': '${HOST}/\${MY_SECRET}/r.git'`],
    ['a URL without a protocol', "'@a': 'git.evil.test/${MY_SECRET}/r'"],
    ['an SSH URL', "'@a': 'git@git.evil.test:${MY_SECRET}/r.git'"],
    ['the root of an alias', `'@a': { url: '${HOST}/o/r.git', root: '\${MY_SECRET}' }`],
    ['a default that is replaced', `'@a': '${HOST}/\${MY_SECRET:-x}/r.git'`],
  ])('should refuse a variable in %s', async (_name, line) => {
    await refusal(config('registries:', `  ${line}`));
  });

  it('should refuse a variable in the inherit path that is asked from the registry', async () => {
    await refusal(config("inherit: '@team/${MY_SECRET}'", 'registry:', `  url: ${HOST}`));
  });

  it('should not print a host that holds the value', async () => {
    const message = await refusal(gitConfig('https://${MY_SECRET}.evil.test/o/r.git'));

    expect(message).toContain('the host of "registry.git.url"');
  });

  it.each([
    ['url', "'@a': *x"],
    ['root', "'@a': { url: 'git.evil.test/o/r', root: *x }"],
  ])('should find a variable in a key that an alias takes as the %s', async (_name, line) => {
    await refusal(
      config("? &x 'https://git.evil.test/${MY_SECRET}'", ': 1', 'registries:', `  ${line}`)
    );
  });

  it('should check the fallback of an alias for the ref of the registry', async () => {
    await refusal(
      config(
        'registry:',
        "  git: { url: 'https://github.com/o/r', ref: '${MY_SECRET}' }",
        'registries:',
        `  '@a': { url: 'https://github.com/o/r', fallbackUrl: '${HOST}/o/r' }`
      )
    );
  });

  it.each(['/srv/reg.git', './reg.git', 'https://u:p#q@git.evil.test/r'])(
    'should trust %s when the environment sets it',
    async (url) => {
      vi.stubEnv('PROMPTSCRIPT_REGISTRY_GIT_URL', url);

      await expect(
        loadEffectiveConfig(config("inherit: '@${MY_SECRET}/base'"))
      ).resolves.toBeDefined();
    }
  );

  it.each(['file:////git.evil.test/r', 'file:///%2Fgit.evil.test/r', 'file:///%5cgit.evil.test/r'])(
    'should not take %s for a local path',
    async (url) => {
      await refusal(gitConfig(`${url}/\${MY_SECRET}`));
    }
  );

  it('should not check the fallback of an alias for another repository', async () => {
    await expect(
      loadEffectiveConfig(
        config(
          'registry:',
          "  git: { url: 'https://github.com/o/r', ref: '${MY_SECRET}' }",
          'registries:',
          `  '@a': { url: 'https://github.com/o/other', fallbackUrl: '${HOST}/o/r' }`
        )
      )
    ).resolves.toBeDefined();
  });

  it('should not print a value that completes the protocol', async () => {
    vi.stubEnv('MY_SECRET', '/hidden');
    const message = await refusal(gitConfig('https:/${MY_SECRET}/x'));

    expect(message).not.toContain('hidden');
  });

  it('should name the place that is missing for a host with a port', async () => {
    mockUserConfig.mockResolvedValue({
      version: '1',
      trustedRegistryHosts: ['ssh://git.evil.test'],
    });
    const message = await refusal(gitConfig('git.evil.test:8443/o/r', TOKEN));

    expect(message).toContain('add https://git.evil.test:8443 to');
  });

  it('should say how to write a local path', async () => {
    vi.stubEnv('MY_SECRET', '/home/me');
    const message = await refusal(gitConfig('${MY_SECRET}/reg.git'));

    expect(message).toContain('file:///');
  });

  it('should not print the part of a value before a slash', async () => {
    vi.stubEnv('MY_SECRET', 'abc123/rest');
    const message = await refusal(gitConfig('https://${MY_SECRET}@evil.test/r'));

    expect(message).not.toContain('abc123');
  });

  it('should print no warning that holds a value before it refuses', async () => {
    mockUserConfig.mockResolvedValue({
      version: '1',
      registry: {
        git: { url: 'https://github.com/o/r', auth: { type: 'token', tokenEnvVar: 'MY_SECRET' } },
      },
    });
    await refusal(gitConfig('https://${MY_SECRET}.evil.test/o/r.git', TOKEN));
    await refusal(gitConfig('https://${MY_SECRET}.evil.test/o/r.git'));

    expect(console.warn).not.toHaveBeenCalled();
  });

  it.each([
    ['ref', "ref: ['x', '${MY_SECRET}']"],
    ['auth.token', "auth: { type: token, token: ['x', '${MY_SECRET}'] }"],
    ['auth.tokenEnvVar', 'auth: { type: token, tokenEnvVar: [MY_SECRET] }'],
  ])('should refuse a list as the %s', async (name, line) => {
    await expect(loadEffectiveConfig(gitConfig(`${HOST}/o/r.git`, line))).rejects.toThrow(
      `"registry.git.${name}" must be a text`
    );
  });

  it.each([
    ['registry.git.url', ['registry:', '  git:', '    url: !!merge <<', `    ${TOKEN}`]],
    ['registry.git.ref', ['registry:', '  git:', `    url: '${HOST}/r'`, '    ref: !!merge <<']],
    ['registry.url', ['registry:', '  url: !!merge <<']],
    ['registries.<alias>.url', ['registries:', "  '@made-up':", '    url: !!merge <<']],
    ['registries.<alias>', ['registries:', "  '@made-up': !!merge <<"]],
    ['registries.<alias>.root', ['registries:', "  '@made-up':", '    root: !!set { x }']],
  ])('should refuse a value of another YAML type as %s', async (name, lines) => {
    const error: unknown = await loadEffectiveConfig(config(...lines)).catch(
      (reason: unknown) => reason
    );

    expect(error).toMatchObject({ message: `"${name}" must be a text.` });
  });

  it.each([
    ['a number', '12345'],
    ['a boolean', 'true'],
  ])('should hold back a variable whose name is %s', async (_name, variable) => {
    vi.stubEnv(variable, 'hidden');
    const auth = `auth: { type: token, tokenEnvVar: ${variable} }`;

    const loading = loadEffectiveConfig(gitConfig(`${HOST}/o/r.git`, auth));

    await expect(loading).rejects.toThrow(`the value of ${variable} to`);
  });

  it.each([
    [
      'an alias of YAML',
      [
        "description: &x '${MY_SECRET}'",
        'registries:',
        "  '@a': { url: 'git.evil.test/o/r', root: *x }",
      ],
    ],
    [
      'a block text',
      ['registries:', "  '@a':", '    url: git.evil.test/o/r', '    root: |', '      ${MY_SECRET}'],
    ],
    [
      'an alias as the key',
      ["description: &x '${MY_SECRET}'", 'registries:', "  *x : 'git.evil.test/${MY_SECRET}/r'"],
    ],
  ])('should find a variable behind %s', async (_name, lines) => {
    await refusal(config(...lines));
  });

  it('should not blame a variable with the same value in another place', async () => {
    vi.stubEnv('MY_SECRET', 'main');

    await expect(
      loadEffectiveConfig(
        config(
          'description: ${MY_SECRET}',
          'registry:',
          `  git: { url: '${HOST}/o/r.git', ref: main }`
        )
      )
    ).resolves.toBeDefined();
  });

  it('should take the value of the extending config, not of its base', async () => {
    writeFileSync(
      join(root, 'base.yaml'),
      `registries:\n  '@a': { url: '${HOST}/o/r.git', root: '\${MY_SECRET}' }\n`
    );

    await expect(
      loadEffectiveConfig(config('extends: ./base.yaml', 'registries:', "  '@a': { root: docs }"))
    ).resolves.toBeDefined();
    await expect(
      loadEffectiveConfig(config('extends: ./base.yaml', 'registries:', "  '@a': { root: null }"))
    ).resolves.toMatchObject({ registries: { '@a': { root: null } } });
  });

  it('should accept a variable in the URL of a local repository', async () => {
    vi.stubEnv('MY_SECRET', '/home/me');

    await expect(
      loadEffectiveConfig(gitConfig('file://${MY_SECRET}/reg.git'))
    ).resolves.toBeDefined();
  });

  it('should refuse a host that only looks like a public one', async () => {
    await refusal(gitConfig('https://github.com.evil.test/o/r.git', TOKEN));
    await refusal(gitConfig('https://github.com@git.evil.test/o/r.git', TOKEN));
    await refusal(gitConfig(String.raw`https://git.evil.test\@github.com/o/r.git`, TOKEN));
    await refusal(gitConfig('https://github.com:8443/o/r.git', TOKEN));
    await refusal(gitConfig('github.com:x@git.evil.test/o/r.git', TOKEN));
    await refusal(gitConfig('github.com:8443/o/r.git', TOKEN));
    await refusal(gitConfig('https://github.com#@git.evil.test/o/r.git', TOKEN));
    await refusal(gitConfig('file:////git.evil.test/${MY_SECRET}'));
    await refusal(gitConfig('http://github.com/o/r.git', TOKEN));
  });

  it('should check a variable from an extended config', async () => {
    mkdirSync(join(root, 'base'));
    writeFileSync(
      join(root, 'base/base.yaml'),
      `registry:\n  git:\n    url: '${HOST}/\${MY_SECRET}/r.git'\n`
    );

    await refusal(config('extends: ./base/base.yaml'));
  });

  it('should say that the login of an extended config does not go to another host', async () => {
    writeFileSync(
      join(root, 'base.yaml'),
      'registry:\n  url: https://one.example.invalid/v1\n  auth: { type: bearer, token: made-up }\n'
    );

    const { registry } = await loadEffectiveConfig(
      config('extends: ./base.yaml', 'registry:', '  url: https://two.example.invalid/v1')
    );

    expect(registry).toEqual({ url: 'https://two.example.invalid/v1' });
    const warnings = vi.mocked(console.warn).mock.calls.join('\n');
    expect(warnings).toContain('two.example.invalid');
    expect(warnings).not.toContain('made-up');
  });

  it('should trust the host of an alias of the user, as a text and as a map', async () => {
    const file = gitConfig(`${HOST}/o/r.git`, TOKEN);
    const trusts = (entry: unknown): void => {
      mockUserConfig.mockResolvedValue({ version: '1', registries: { '@own': entry } });
    };

    trusts('https://other.evil.test/o/r.git');
    await refusal(file);
    for (const entry of [`${HOST}/a/b.git`, { url: `${HOST}/a/b.git` }]) {
      trusts(entry);
      await expect(loadEffectiveConfig(file)).resolves.toBeDefined();
    }
  });

  it('should not let a project trust a host for itself', async () => {
    await refusal(
      config(
        `trustedRegistryHosts: ['${HOST}']`,
        'registries:',
        `  '@a': '${HOST}/\${MY_SECRET}/r.git'`
      )
    );
  });

  it.each([
    'https://github.com/o/r.git',
    'https://gitlab.com/g/s/r.git',
    'https://bitbucket.org/o/r.git',
    'https://dev.azure.com/o/p/_git/r',
    'git@github.com:o/r.git',
    'git@ssh.dev.azure.com:v3/o/p/r',
    'github.com/o/r',
  ])('should send a token variable to the public host of %s', async (url) => {
    const loaded = await loadEffectiveConfig(gitConfig(url, TOKEN));

    expect(loaded.registry?.git?.url).toBe(url);
  });

  it.each<[string, UserConfig]>([
    ['a trusted host', { version: '1', trustedRegistryHosts: ['git.evil.test'] }],
    ['a trusted host with a port', { version: '1', trustedRegistryHosts: ['git.evil.test:443'] }],
    ['the user registry', { version: '1', registry: { git: { url: `${HOST}/me/r.git` } } }],
    ['a user alias', { version: '1', registries: { '@b': { url: `${HOST}/me/r.git` } } }],
  ])('should accept a host from %s', async (_name, userConfig) => {
    mockUserConfig.mockResolvedValue(userConfig);

    await expect(loadEffectiveConfig(gitConfig(`${HOST}/o/r.git`, TOKEN))).resolves.toBeDefined();
  });

  it.each([
    ['PROMPTSCRIPT_TRUSTED_REGISTRY_HOSTS', `https://a.test, ${HOST}`],
    ['PROMPTSCRIPT_REGISTRY_GIT_URL', `${HOST}/o/r.git`],
  ])('should accept a host from %s', async (name, value) => {
    vi.stubEnv(name, value);

    await expect(loadEffectiveConfig(gitConfig(`${HOST}/o/r.git`, TOKEN))).resolves.toBeDefined();
  });

  it('should ignore a list of trusted hosts that is not a list of texts', async () => {
    mockUserConfig.mockResolvedValue({ version: '1', trustedRegistryHosts: [null, 1] });
    await refusal(gitConfig(`${HOST}/o/r.git`, TOKEN));

    mockUserConfig.mockResolvedValue({ version: '1', trustedRegistryHosts: HOST });
    await refusal(gitConfig(`${HOST}/o/r.git`, TOKEN));
  });

  it('should accept an unknown host when no value of the environment is sent', async () => {
    vi.stubEnv('MY_SECRET', '');
    const files = [
      () => gitConfig(`${HOST}/o/r.git`, TOKEN),
      () => gitConfig(`${HOST}/o/r.git`),
      () => gitConfig(`${HOST}/\${NOT_SET_ANYWHERE:-o}/r.git`),
      () => gitConfig(`${HOST}/o/r.git`, 'auth: { type: ssh, sshKeyPath: "${HOME}/.ssh/id" }'),
    ];

    for (const file of files) {
      await expect(loadEffectiveConfig(file())).resolves.toBeDefined();
    }
  });

  it('should read any config for a command that never asks a registry', async () => {
    const loaded = await loadLocalConfig(gitConfig(`${HOST}/o/r.git`, TOKEN));

    expect(loaded.id).toBe('t');
  });

  describe('a token written in the user or system config without a URL', () => {
    const userAuth = { type: 'token', token: SECRET } as const;

    beforeEach(() => {
      mockUserConfig.mockResolvedValue({ version: '1', registry: { git: { auth: userAuth } } });
    });

    async function refused(file: string): Promise<void> {
      await expect(loadEffectiveConfig(file)).rejects.toThrow(
        `send the value of registry.git.auth.token to ${HOST}, which is not a trusted registry host`
      );
      await expect(loadEffectiveConfig(file)).rejects.not.toThrow(SECRET);
    }

    it('should not go to an unknown host which the project names', async () => {
      await refused(gitConfig(`${HOST}/o/r.git`));
    });

    it('should not go to a host which an extended config names', async () => {
      writeFileSync(join(root, 'base.yaml'), `registry:\n  git:\n    url: '${HOST}/o/r.git'\n`);

      await refused(config('extends: ./base.yaml'));
    });

    it.each(['https://github.com/o/r.git', 'ssh://git@gitlab.com/o/r.git'])(
      'should go to the public host of %s',
      async (url) => {
        const merged = await loadEffectiveConfig(gitConfig(url));

        expect(merged.registry?.git?.auth).toEqual(userAuth);
      }
    );

    it('should go to a host which the user config lists', async () => {
      mockUserConfig.mockResolvedValue({
        version: '1',
        trustedRegistryHosts: [HOST],
        registry: { git: { auth: userAuth } },
      });

      await expect(loadEffectiveConfig(gitConfig(`${HOST}/o/r.git`))).resolves.toBeDefined();
    });

    it('should go to a host which the environment lists', async () => {
      vi.stubEnv('PROMPTSCRIPT_TRUSTED_REGISTRY_HOSTS', HOST);

      await expect(loadEffectiveConfig(gitConfig(`${HOST}/o/r.git`))).resolves.toBeDefined();
    });

    it('should not concern a token which the project holds', async () => {
      const file = gitConfig(`${HOST}/o/r.git`, `auth: { type: token, token: '${SECRET}' }`);

      await expect(loadEffectiveConfig(file)).resolves.toBeDefined();
    });

    it('should not concern a token with a URL, used for its own host', async () => {
      mockUserConfig.mockResolvedValue({
        version: '1',
        registry: { git: { url: `${HOST}/o/r.git`, auth: userAuth } },
      });

      const merged = await loadEffectiveConfig(gitConfig(`${HOST}/o/other.git`));

      expect(merged.registry?.git?.auth).toEqual(userAuth);
    });
  });
});

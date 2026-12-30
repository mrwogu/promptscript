import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mergeConfigs, resetRegistryWarnings } from '../config/merge-config.js';
import type { PromptScriptConfig, UserConfig } from '@promptscript/core';

describe('config/merge-config', () => {
  const baseProjectConfig: PromptScriptConfig = {
    id: 'test-project',
    syntax: '1.0.0',
    targets: ['github'],
  };

  const emptyUserConfig: UserConfig = { version: '1' };

  it('should return project config when no overrides', () => {
    const result = mergeConfigs(emptyUserConfig, baseProjectConfig, {});

    expect(result.id).toBe('test-project');
    expect(result.targets).toEqual(['github']);
  });

  it('should preserve any explicit telemetry opt-out', () => {
    const result = mergeConfigs(
      { version: '1', telemetry: true },
      { ...baseProjectConfig, telemetry: false },
      { telemetry: true },
      { telemetry: true }
    );

    expect(result.telemetry).toBe(false);
  });

  it('should apply telemetry opt-in when no source opts out', () => {
    const result = mergeConfigs(
      { version: '1', telemetry: true },
      baseProjectConfig,
      {},
      undefined
    );

    expect(result.telemetry).toBe(true);
  });

  it('should merge user registry aliases under project aliases', () => {
    const userConfig: UserConfig = {
      version: '1',
      registries: {
        '@company': 'github.com/user/company',
        '@shared': 'github.com/user/shared',
      },
    };

    const result = mergeConfigs(
      userConfig,
      { ...baseProjectConfig, registries: { '@company': 'github.com/project/company' } },
      {}
    );

    expect(result.registries).toEqual({
      '@company': 'github.com/project/company',
      '@shared': 'github.com/user/shared',
    });
  });

  it('should apply user config registry as base', () => {
    const userConfig: UserConfig = {
      version: '1',
      registry: {
        git: { url: 'https://github.com/user/reg.git', ref: 'main' },
      },
    };

    const result = mergeConfigs(userConfig, baseProjectConfig, {});

    expect(result.registry?.git?.url).toBe('https://github.com/user/reg.git');
    expect(result.registry?.git?.ref).toBe('main');
  });

  it('should let project config override user config registry', () => {
    const userConfig: UserConfig = {
      version: '1',
      registry: {
        git: { url: 'https://github.com/user/reg.git', ref: 'main' },
      },
    };

    const projectConfig: PromptScriptConfig = {
      ...baseProjectConfig,
      registry: {
        git: { url: 'https://github.com/project/reg.git' },
      },
    };

    const result = mergeConfigs(userConfig, projectConfig, {});

    expect(result.registry?.git?.url).toBe('https://github.com/project/reg.git');
  });

  it('should let env overrides override project config', () => {
    const projectConfig: PromptScriptConfig = {
      ...baseProjectConfig,
      registry: {
        git: { url: 'https://github.com/project/reg.git', ref: 'main' },
      },
    };

    const envOverrides: Partial<PromptScriptConfig> = {
      registry: {
        git: { url: 'https://github.com/env/reg.git' },
      },
    };

    const result = mergeConfigs(emptyUserConfig, projectConfig, envOverrides);

    expect(result.registry?.git?.url).toBe('https://github.com/env/reg.git');
  });

  it('should let CLI flags override everything', () => {
    const userConfig: UserConfig = {
      version: '1',
      registry: {
        git: { url: 'https://github.com/user/reg.git' },
      },
    };

    const envOverrides: Partial<PromptScriptConfig> = {
      registry: {
        git: { url: 'https://github.com/env/reg.git' },
      },
    };

    const cliFlags: Partial<PromptScriptConfig> = {
      registry: {
        git: { url: 'https://github.com/cli/reg.git' },
      },
    };

    const result = mergeConfigs(userConfig, baseProjectConfig, envOverrides, cliFlags);

    expect(result.registry?.git?.url).toBe('https://github.com/cli/reg.git');
  });

  it('should deep merge registry cache settings', () => {
    const userConfig: UserConfig = {
      version: '1',
      registry: {
        cache: { enabled: true, ttl: 60000 },
      },
    };

    const envOverrides: Partial<PromptScriptConfig> = {
      registry: {
        cache: { ttl: 120000 },
      },
    };

    const result = mergeConfigs(userConfig, baseProjectConfig, envOverrides);

    expect(result.registry?.cache?.enabled).toBe(true);
    expect(result.registry?.cache?.ttl).toBe(120000);
  });

  it('should override targets from CLI flags', () => {
    const cliFlags: Partial<PromptScriptConfig> = {
      targets: ['claude', 'cursor'],
    };

    const result = mergeConfigs(emptyUserConfig, baseProjectConfig, {}, cliFlags);

    expect(result.targets).toEqual(['claude', 'cursor']);
  });

  it('should preserve project config fields not in overrides', () => {
    const projectConfig: PromptScriptConfig = {
      ...baseProjectConfig,
      description: 'Test project',
      validation: { rules: { 'empty-block': 'warning' } },
    };

    const result = mergeConfigs(emptyUserConfig, projectConfig, {});

    expect(result.description).toBe('Test project');
    expect(result.validation?.rules?.['empty-block']).toBe('warning');
  });

  it('should atomically replace auth from source', () => {
    const userConfig: UserConfig = {
      version: '1',
      registry: {
        git: {
          url: 'https://github.com/user/reg.git',
          auth: { type: 'ssh', sshKeyPath: '/old/key' },
        },
      },
    };

    const envOverrides: Partial<PromptScriptConfig> = {
      registry: {
        git: {
          url: 'https://github.com/env/reg.git',
          auth: { type: 'token', tokenEnvVar: 'GH_TOKEN' },
        },
      },
    };

    const result = mergeConfigs(userConfig, baseProjectConfig, envOverrides);

    expect(result.registry?.git?.auth?.type).toBe('token');
    expect((result.registry?.git?.auth as { tokenEnvVar?: string })?.tokenEnvVar).toBe('GH_TOKEN');
  });

  it('should preserve auth from target when source has no auth', () => {
    const userConfig: UserConfig = {
      version: '1',
      registry: {
        git: {
          url: 'https://github.com/user/reg.git',
          auth: { type: 'ssh', sshKeyPath: '/my/key' },
        },
      },
    };

    const envOverrides: Partial<PromptScriptConfig> = {
      registry: {
        git: { url: 'https://github.com/env/reg.git' },
      },
    };

    const result = mergeConfigs(userConfig, baseProjectConfig, envOverrides);

    expect(result.registry?.git?.url).toBe('https://github.com/env/reg.git');
    expect(result.registry?.git?.auth?.type).toBe('ssh');
  });

  it('should deep merge registry-level auth settings', () => {
    const projectConfig: PromptScriptConfig = {
      ...baseProjectConfig,
      registry: {
        auth: { type: 'bearer' as const, tokenEnvVar: 'OLD_TOKEN' },
      },
    };

    const envOverrides: Partial<PromptScriptConfig> = {
      registry: {
        auth: { type: 'basic' as const, tokenEnvVar: 'NEW_TOKEN' },
      },
    };

    const result = mergeConfigs(emptyUserConfig, projectConfig, envOverrides);

    expect(result.registry?.auth?.type).toBe('basic');
    expect(result.registry?.auth?.tokenEnvVar).toBe('NEW_TOKEN');
  });

  it('should let a project path registry replace the user git registry', () => {
    const userConfig: UserConfig = {
      version: '1',
      registry: {
        git: { url: 'https://github.com/user/reg.git' },
        cache: { ttl: 60000 },
      },
    };

    const projectConfig: PromptScriptConfig = {
      ...baseProjectConfig,
      registry: { path: './registry' },
    };

    const result = mergeConfigs(userConfig, projectConfig, {});

    expect(result.registry).toEqual({ path: './registry', cache: { ttl: 60000 } });
  });

  it('should let a project path registry replace the user url registry', () => {
    const userConfig: UserConfig = {
      version: '1',
      registry: { url: 'https://user-registry.example.com' },
    };

    const projectConfig: PromptScriptConfig = {
      ...baseProjectConfig,
      registry: { path: './registry' },
    };

    const result = mergeConfigs(userConfig, projectConfig, {});

    expect(result.registry).toEqual({ path: './registry' });
  });

  it('should override url from user config', () => {
    const userConfig: UserConfig = {
      version: '1',
      registry: {
        url: 'https://user-registry.example.com',
      },
    };

    const projectConfig: PromptScriptConfig = {
      ...baseProjectConfig,
      registry: {
        url: 'https://project-registry.example.com',
      },
    };

    const result = mergeConfigs(userConfig, projectConfig, {});

    expect(result.registry?.url).toBe('https://project-registry.example.com');
  });

  it('should return source when target registry is undefined', () => {
    const userConfig: UserConfig = {
      version: '1',
      registry: {
        git: { url: 'https://github.com/user/reg.git' },
      },
    };

    // baseProjectConfig has no registry — target will be undefined in deepMergeRegistry
    const result = mergeConfigs(userConfig, baseProjectConfig, {});

    expect(result.registry?.git?.url).toBe('https://github.com/user/reg.git');
  });

  it('should merge path and url overrides from env', () => {
    const projectConfig: PromptScriptConfig = {
      ...baseProjectConfig,
      registry: {
        path: './old-registry',
        url: 'https://old.example.com',
      },
    };

    const envOverrides: Partial<PromptScriptConfig> = {
      registry: {
        path: './new-registry',
        url: 'https://new.example.com',
      },
    };

    const result = mergeConfigs(emptyUserConfig, projectConfig, envOverrides);

    expect(result.registry?.path).toBe('./new-registry');
    expect(result.registry?.url).toBe('https://new.example.com');
  });

  it('should handle env overrides when no registry exists yet', () => {
    // No user config registry, no project registry — merged.registry is undefined
    const envOverrides: Partial<PromptScriptConfig> = {
      registry: {
        git: { url: 'https://github.com/env/reg.git' },
      },
    };

    const result = mergeConfigs(emptyUserConfig, baseProjectConfig, envOverrides);

    expect(result.registry?.git?.url).toBe('https://github.com/env/reg.git');
  });

  it('should convert user config git.path to registry format', () => {
    const userConfig: UserConfig = {
      version: '1',
      registry: {
        git: {
          url: 'https://github.com/user/reg.git',
          ref: 'v2',
          path: 'sub/dir',
          auth: { type: 'ssh', sshKeyPath: '/key' },
        },
      },
    };

    const result = mergeConfigs(userConfig, baseProjectConfig, {});

    expect(result.registry?.git?.url).toBe('https://github.com/user/reg.git');
    expect(result.registry?.git?.ref).toBe('v2');
    expect(result.registry?.git?.path).toBe('sub/dir');
    expect(result.registry?.git?.auth?.type).toBe('ssh');
  });
});

describe('config/merge-config registry credentials', () => {
  const emptyUser: UserConfig = { version: '1' };
  const project: PromptScriptConfig = { id: 'p', syntax: '1.0.0', targets: ['github'] };
  const gitAuth = { type: 'token' as const, tokenEnvVar: 'DUMMY_TOKEN' };
  const httpAuth = { type: 'bearer' as const, tokenEnvVar: 'DUMMY_TOKEN' };
  const userUrl = 'https://git.corp.example/org/registry.git';
  const user: UserConfig = { version: '1', registry: { git: { url: userUrl, auth: gitAuth } } };
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    resetRegistryWarnings();
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    warn.mockRestore();
  });

  const merge = (url: string, from: UserConfig = user) =>
    mergeConfigs(from, { ...project, registry: { git: { url } } }, {}).registry?.git;

  it.each([
    'https://other.example/org/registry.git',
    'http://git.corp.example/org/registry.git',
    'https://git.corp.example:8443/org/registry.git',
    'git@git.corp.example:org/registry.git',
    'https://git.corp.example.other.example/org/registry.git',
    'https://git.corp.example@other.example/org/registry.git',
    'https://other.example\\@git.corp.example/org/registry.git',
    'https://a@b@git.corp.example/org/registry.git',
    'git.corp.example:x@other.example/org/registry.git',
    './local/registry',
  ])('does not give the user token to %s', (url) => {
    const git = merge(url);

    expect(git?.url).toBe(url);
    expect(git?.auth).toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('git.auth'));
  });

  it.each([
    'https://git.corp.example/team/other.git',
    'https://GIT.corp.example:443/org/registry',
    'https://bot@git.corp.example/org/registry.git',
  ])('keeps the user token for %s', (url) => {
    expect(merge(url)?.auth).toEqual(gitAuth);
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([
    ['git@git.corp.example:org/a.git', 'ssh://git@git.corp.example/org/b.git', true],
    ['git@git.corp.example:org/a.git', 'git@GIT.corp.example:org/b.git', true],
    ['git@git.corp.example:org/a.git', 'git@other.example:org/a.git', false],
    ['git@git.corp.example:org/a.git', 'ssh://git.corp.example:2222/org/a.git', false],
    ['git@r:org/a.git', 'ssh://git@r/org/b.git', true],
    ['C:/registry/a.git', 'ssh://c/registry/a.git', false],
    ['https://git.corp.example:0443/a.git', 'https://git.corp.example/b.git', true],
    ['https://git.corp.example:4430/a.git', 'https://git.corp.example/b.git', false],
    ['file:///srv/a', 'file:///srv/a', true],
    ['./a', './b', false],
    ['custom://git.corp.example/a', 'custom://git.corp.example/b', true],
  ])('compares %s with %s', (from, to, kept) => {
    const git = merge(to, { version: '1', registry: { git: { url: from, auth: gitAuth } } });

    expect(git?.auth !== undefined).toBe(kept);
  });

  it('names both places and no URL credentials in the warning', () => {
    merge('https://someone:dummy-secret@other.example/org/registry.git');

    expect(warn).toHaveBeenCalledWith(
      'Warning: registry git.auth set for https://git.corp.example:443 is not used for ' +
        'https://other.example:443. To authenticate there, set git.auth in the same config ' +
        'file as that URL.'
    );
  });

  it('keeps the auth that the source sets for its own URL', () => {
    const own = { type: 'token' as const, tokenEnvVar: 'OWN_TOKEN' };
    const git = mergeConfigs(
      user,
      { ...project, registry: { git: { url: 'https://other.example/r.git', auth: own } } },
      {}
    ).registry?.git;

    expect(git?.auth).toEqual(own);
    expect(warn).not.toHaveBeenCalled();
  });

  it('keeps the token when the source sets no URL, such as only a ref', () => {
    const registry = mergeConfigs(user, project, {
      registry: { git: { ref: 'v2' } as { url: string; ref: string } },
    }).registry;

    expect(registry?.git).toEqual({ url: userUrl, ref: 'v2', auth: gitAuth });
  });

  it('takes a project git registry over a user HTTP registry', () => {
    const http: UserConfig = { version: '1', registry: { url: 'https://registry.corp.example' } };

    expect(merge(userUrl, http)).toEqual({ url: userUrl });
  });

  it('keeps user auth without a URL for the URL of the project', () => {
    const noUrl = { version: '1', registry: { git: { auth: gitAuth } } } as unknown as UserConfig;

    expect(merge(userUrl, noUrl)?.auth).toEqual(gitAuth);
  });

  it('keeps the user token for the user URL when the project sets only fallbackUrl', () => {
    const git = mergeConfigs(
      user,
      {
        ...project,
        registry: {
          git: { fallbackUrl: 'https://other.example/r.git' } as unknown as { url: string },
        },
      },
      {}
    ).registry?.git;

    expect(git?.url).toBe(userUrl);
    expect(git?.auth).toEqual(gitAuth);
  });

  it('drops the user token for an env or flag URL on another host', () => {
    const other = { registry: { git: { url: 'https://other.example/r.git' } } };

    expect(mergeConfigs(user, project, other).registry?.git?.auth).toBeUndefined();
    expect(mergeConfigs(user, project, {}, other).registry?.git?.auth).toBeUndefined();
  });

  const httpProject: PromptScriptConfig = {
    ...project,
    registry: { url: 'https://registry.corp.example/v1', auth: httpAuth },
  };

  it('does not give HTTP auth to a URL on another host', () => {
    const registry = mergeConfigs(emptyUser, httpProject, {
      registry: { url: 'https://other.example/v1' },
    }).registry;

    expect(registry?.auth).toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('registry auth set for'));
  });

  it('does not mix HTTP auth of another host into new auth', () => {
    const registry = mergeConfigs(
      emptyUser,
      httpProject,
      {},
      {
        registry: { url: 'https://other.example/v1', auth: { type: 'basic' } },
      }
    ).registry;

    expect(registry?.auth).toEqual({ type: 'basic' });
    expect(warn).not.toHaveBeenCalled();
  });

  it('keeps HTTP auth for a URL on the same host', () => {
    const registry = mergeConfigs(emptyUser, httpProject, {
      registry: { url: 'https://registry.corp.example/v2' },
    }).registry;

    expect(registry?.auth).toEqual(httpAuth);
  });

  it('drops HTTP auth together with the URL that a path registry replaces', () => {
    const registry = mergeConfigs(
      emptyUser,
      httpProject,
      { registry: { path: './local' } },
      { registry: { url: 'https://other.example/v1' } }
    ).registry;

    expect(registry?.auth).toBeUndefined();
  });

  const withFallback: UserConfig = {
    version: '1',
    registry: { git: { url: userUrl, fallbackUrl: 'git@git.corp.example:org/registry.git' } },
  };

  it('drops the fallbackUrl of a lower layer when the host changes', () => {
    const git = merge('https://other.example/r.git', withFallback);

    expect(git).toEqual({ url: 'https://other.example/r.git' });
    expect(warn).not.toHaveBeenCalled();
  });

  it('keeps the fallbackUrl of a lower layer on the same host', () => {
    expect(merge('https://git.corp.example/b.git', withFallback)?.fallbackUrl).toBe(
      'git@git.corp.example:org/registry.git'
    );
  });

  it('keeps the fallbackUrl that the source sets for its own URL', () => {
    const git = mergeConfigs(withFallback, project, {
      registry: {
        git: { url: 'https://other.example/r.git', fallbackUrl: 'git@other.example:r' },
      },
    }).registry?.git;

    expect(git?.fallbackUrl).toBe('git@other.example:r');
  });

  it('warns once for the same dropped auth', () => {
    merge('https://other.example/r.git');
    merge('https://other.example/r.git');

    expect(warn).toHaveBeenCalledTimes(1);
  });

  it.each<[string, PromptScriptConfig['registry']]>([
    ['git', { git: { url: 'https://other.example/r.git', auth: gitAuth } }],
    ['HTTP', { url: 'https://other.example/v1', auth: httpAuth }],
  ])('notes a %s token variable that the user config sets for another host', (_name, registry) => {
    mergeConfigs(user, { ...project, registry }, {});

    expect(warn.mock.calls).toEqual([
      [
        'Note: this project reads DUMMY_TOKEN for https://other.example:443. ' +
          'Your user config reads it for https://git.corp.example:443.',
      ],
    ]);
  });

  it.each<[string, PromptScriptConfig['registry']]>([
    ['the same host', { git: { url: userUrl, auth: gitAuth } }],
    [
      'another variable',
      { git: { url: 'https://o.example/r', auth: { ...gitAuth, tokenEnvVar: 'B' } } },
    ],
    ['no URL', { auth: httpAuth }],
  ])('has no note for %s', (_name, registry) => {
    mergeConfigs(user, { ...project, registry }, {});

    expect(warn).not.toHaveBeenCalled();
  });
});

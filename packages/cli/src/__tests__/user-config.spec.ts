import { describe, it, expect, vi, beforeEach } from 'vitest';
import { join } from 'node:path';
import {
  loadUserAndSystemConfig,
  loadUserConfig,
  mergeUserConfigs,
  resolveSystemConfigPath,
  SYSTEM_CONFIG_PATH,
} from '../config/user-config.js';

// Mock fs modules
vi.mock('node:fs', () => ({
  existsSync: vi.fn(),
}));

vi.mock('node:fs/promises', () => ({
  readFile: vi.fn(),
}));

vi.mock('node:os', () => ({
  homedir: () => '/mock/home',
}));

import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';

const mockExistsSync = vi.mocked(existsSync);
const mockReadFile = vi.mocked(readFile);

describe('config/user-config', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should return default config when file does not exist', async () => {
    mockExistsSync.mockReturnValue(false);

    const config = await loadUserConfig();

    expect(config).toEqual({ version: '1' });
  });

  it('should load config from custom path', async () => {
    const customPath = '/custom/config.yaml';
    mockExistsSync.mockReturnValue(true);
    mockReadFile.mockResolvedValue(
      `
version: '1'
telemetry: false
registry:
  git:
    url: https://github.com/my-org/registry.git
    ref: main
defaults:
  team: frontend
  targets:
    - github
    - claude
` as unknown as string
    );

    const config = await loadUserConfig(customPath);

    expect(mockExistsSync).toHaveBeenCalledWith(customPath);
    expect(config.version).toBe('1');
    expect(config.telemetry).toBe(false);
    expect(config.registry?.git?.url).toBe('https://github.com/my-org/registry.git');
    expect(config.registry?.git?.ref).toBe('main');
    expect(config.defaults?.team).toBe('frontend');
    expect(config.defaults?.targets).toEqual(['github', 'claude']);
  });

  it('should return default config when file is invalid YAML', async () => {
    mockExistsSync.mockReturnValue(true);
    mockReadFile.mockRejectedValue(new Error('read error'));

    const config = await loadUserConfig();

    expect(config).toEqual({ version: '1' });
  });

  it('should return default config when parsed value is null', async () => {
    mockExistsSync.mockReturnValue(true);
    mockReadFile.mockResolvedValue('' as unknown as string);

    const config = await loadUserConfig();

    expect(config).toEqual({ version: '1' });
  });

  it('should merge partial config with defaults', async () => {
    mockExistsSync.mockReturnValue(true);
    mockReadFile.mockResolvedValue(
      `
version: '1'
defaults:
  team: backend
` as unknown as string
    );

    const config = await loadUserConfig();

    expect(config.version).toBe('1');
    expect(config.defaults?.team).toBe('backend');
    expect(config.registry).toBeUndefined();
  });

  it('should use default path from homedir', async () => {
    mockExistsSync.mockReturnValue(false);

    await loadUserConfig();

    expect(mockExistsSync).toHaveBeenCalledWith(join('/mock/home', '.promptscript', 'config.yaml'));
  });

  it('should load the system config under the user config', async () => {
    mockExistsSync.mockReturnValue(true);
    mockReadFile.mockImplementation(async (path) =>
      path === SYSTEM_CONFIG_PATH
        ? "registries:\n  '@it': github.com/acme/it\n  '@company': github.com/acme/base\n"
        : "registries:\n  '@company': github.com/me/fork\n"
    );

    const config = await loadUserAndSystemConfig();

    expect(config.registries).toEqual({
      '@it': 'github.com/acme/it',
      '@company': 'github.com/me/fork',
    });
  });

  it('should merge the system config under the user config', () => {
    const merged = mergeUserConfigs(
      {
        version: '1',
        telemetry: false,
        registries: { '@company': 'github.com/acme/base', '@it': 'github.com/acme/it' },
        defaults: { targets: ['github'], team: 'platform' },
      },
      {
        version: '1',
        telemetry: true,
        registries: { '@company': 'github.com/me/fork' },
        defaults: { team: 'frontend' },
      }
    );

    expect(merged).toEqual({
      version: '1',
      telemetry: false,
      registries: { '@company': 'github.com/me/fork', '@it': 'github.com/acme/it' },
      defaults: { targets: ['github'], team: 'frontend' },
    });
  });

  it('should let a user url registry replace the system git registry', () => {
    const merged = mergeUserConfigs(
      {
        version: '1',
        registry: { git: { url: 'https://github.com/acme/base.git' }, cache: { ttl: 1000 } },
      },
      { version: '1', registry: { url: 'https://registry.example.com' } }
    );

    expect(merged.registry).toEqual({ url: 'https://registry.example.com', cache: { ttl: 1000 } });
  });

  it('should join the trusted hosts of the system and user config', () => {
    const merged = mergeUserConfigs(
      { version: '1', trustedRegistryHosts: ['https://git.acme.test'] },
      { version: '1', trustedRegistryHosts: ['https://git.me.test'] }
    );

    expect(merged.trustedRegistryHosts).toEqual(['https://git.acme.test', 'https://git.me.test']);
  });

  it('should place the system config under ProgramData on Windows', () => {
    const path = resolveSystemConfigPath('win32', 'D:\\Data');

    expect(path).toBe('D:\\Data\\promptscript\\config.yaml');
  });

  it.each([undefined, '', ' ', 'Data', '.\\Data', 'C:Data'])(
    'should use the default folder on Windows when ProgramData is %j',
    (programData) => {
      const path = resolveSystemConfigPath('win32', programData);

      expect(path).toBe('C:\\ProgramData\\promptscript\\config.yaml');
    }
  );

  it('should place the system config under /etc on other platforms', () => {
    expect(resolveSystemConfigPath('linux')).toBe('/etc/promptscript/config.yaml');
  });
});

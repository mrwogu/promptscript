import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockLoadUserConfig, mockFindConfigFile, mockLoadConfig, mockConsoleLog } = vi.hoisted(
  () => {
    const mockLoadUserConfig = vi.fn();
    const mockFindConfigFile = vi.fn();
    const mockLoadConfig = vi.fn();
    const mockConsoleLog = vi.fn();
    return { mockLoadUserConfig, mockFindConfigFile, mockLoadConfig, mockConsoleLog };
  }
);

vi.mock('../../output/console.js', () => ({
  ConsoleOutput: {
    muted: vi.fn(),
    newline: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock('../../config/user-config.js', () => ({
  loadUserConfig: mockLoadUserConfig,
  SYSTEM_CONFIG_PATH: '/etc/promptscript/config.yaml',
}));

vi.mock('../../config/loader.js', () => ({
  findConfigFile: mockFindConfigFile,
  loadConfig: mockLoadConfig,
}));

import { registryListCommand } from '../registry/list.js';
import { ConsoleOutput } from '../../output/console.js';

describe('registryListCommand', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.exitCode = undefined;
  });

  it('should print a hint when no aliases are configured', async () => {
    mockLoadUserConfig.mockResolvedValue({ version: '1' });
    mockFindConfigFile.mockReturnValue(null);

    await registryListCommand();

    expect(ConsoleOutput.muted).toHaveBeenCalledWith('No registry aliases configured.');
    expect(ConsoleOutput.muted).toHaveBeenCalledWith(expect.stringContaining('prs registry add'));
  });

  it('should display user-level aliases as global', async () => {
    mockLoadUserConfig.mockResolvedValue({
      version: '1',
      registries: { '@company': 'github.com/company/base' },
    });
    mockFindConfigFile.mockReturnValue(null);

    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(mockConsoleLog);

    await registryListCommand();

    const calls = consoleSpy.mock.calls.map((c) => c[0] as string);
    expect(calls.some((line) => line.includes('@company') && line.includes('(global)'))).toBe(true);

    consoleSpy.mockRestore();
  });

  it('should display project-level aliases as project', async () => {
    mockLoadUserConfig.mockResolvedValue({ version: '1' });
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({ registries: { '@team': 'github.com/company/team' } });

    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(mockConsoleLog);

    await registryListCommand();

    const calls = consoleSpy.mock.calls.map((c) => c[0] as string);
    expect(calls.some((line) => line.includes('@team') && line.includes('(project)'))).toBe(true);

    consoleSpy.mockRestore();
  });

  it('should show project overriding user alias for same key', async () => {
    mockLoadUserConfig.mockResolvedValue({
      version: '1',
      registries: { '@company': 'github.com/company/old' },
    });
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({ registries: { '@company': 'github.com/company/new' } });

    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(mockConsoleLog);

    await registryListCommand();

    const calls = consoleSpy.mock.calls.map((c) => c[0] as string);
    // project entry wins — only the project version should appear
    expect(
      calls.some(
        (line) => line.includes('@company') && line.includes('new') && line.includes('(project)')
      )
    ).toBe(true);
    // old entry from global should not be shown for @company
    expect(calls.some((line) => line.includes('old'))).toBe(false);

    consoleSpy.mockRestore();
  });

  it('should show system aliases under user aliases', async () => {
    // System config is loaded first, then the user config
    mockLoadUserConfig
      .mockResolvedValueOnce({
        version: '1',
        registries: { '@company': 'github.com/acme/base', '@it': 'github.com/acme/it' },
      })
      .mockResolvedValueOnce({
        version: '1',
        registries: { '@company': 'github.com/me/fork' },
      });
    mockFindConfigFile.mockReturnValue(null);
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(mockConsoleLog);

    await registryListCommand({ format: 'json' });

    const output = JSON.parse(consoleSpy.mock.calls[0]?.[0] as string) as unknown;
    expect(output).toEqual([
      { alias: '@it', url: 'github.com/acme/it', source: 'system' },
      { alias: '@company', url: 'github.com/me/fork', source: 'global' },
    ]);
    consoleSpy.mockRestore();
  });

  it('should filter aliases by source', async () => {
    mockLoadUserConfig.mockResolvedValue({
      version: '1',
      registries: {
        '@global': 'github.com/company/global',
        '@shared': 'github.com/company/global-shared',
      },
    });
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      registries: {
        '@project': 'github.com/company/project',
        '@shared': 'github.com/company/project-shared',
      },
    });
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(mockConsoleLog);

    await registryListCommand({ source: 'project' });

    const calls = consoleSpy.mock.calls.map((call) => call[0] as string);
    expect(calls.some((line) => line.includes('@project'))).toBe(true);
    expect(calls.some((line) => line.includes('@global'))).toBe(false);
    consoleSpy.mockRestore();

    const globalSpy = vi.spyOn(console, 'log').mockImplementation(mockConsoleLog);
    await registryListCommand({ source: 'global' });
    const globalCalls = globalSpy.mock.calls.map((call) => call[0] as string);
    expect(globalCalls.some((line) => line.includes('global-shared'))).toBe(true);
    globalSpy.mockRestore();
  });

  it('should output merged aliases as JSON', async () => {
    mockLoadUserConfig.mockResolvedValue({
      version: '1',
      registries: { '@company': 'github.com/company/base' },
    });
    mockFindConfigFile.mockReturnValue(null);
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(mockConsoleLog);

    await registryListCommand({ format: 'json' });

    expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('"source": "global"'));
    consoleSpy.mockRestore();
  });

  describe('with a login in the addresses', () => {
    const withLogin = (name: string): string =>
      `https://bot:made-up-password@git.example.invalid/${name}.git`;
    const aliases = [
      { alias: '@system', url: 'https://git.example.invalid/system.git', source: 'system' },
      { alias: '@user', url: 'https://git.example.invalid/user.git', source: 'global' },
      { alias: '@project', url: 'https://git.example.invalid/project.git', source: 'project' },
    ];

    beforeEach(() => {
      mockLoadUserConfig
        .mockResolvedValueOnce({ registries: { '@system': withLogin('system') } })
        .mockResolvedValueOnce({ registries: { '@user': { url: withLogin('user') } } });
      mockFindConfigFile.mockReturnValue('promptscript.yaml');
      mockLoadConfig.mockResolvedValue({ registries: { '@project': withLogin('project') } });
    });

    it.each([
      { source: 'all' as const, shown: aliases },
      { source: 'global' as const, shown: aliases.slice(1, 2) },
      { source: 'project' as const, shown: aliases.slice(2) },
    ])('should leave the login out of the JSON for the source $source', async (given) => {
      const consoleSpy = vi.spyOn(console, 'log').mockImplementation(mockConsoleLog);

      await registryListCommand({ format: 'json', source: given.source });

      const output = JSON.parse(consoleSpy.mock.calls[0]?.[0] as string) as unknown;
      expect(output).toEqual(given.shown);
      consoleSpy.mockRestore();
    });

    it('should show the same addresses as text', async () => {
      const consoleSpy = vi.spyOn(console, 'log').mockImplementation(mockConsoleLog);

      await registryListCommand();

      const output = consoleSpy.mock.calls.flat().join('\n');
      for (const { url } of aliases) expect(output).toContain(`  ${url}  `);
      expect(output).not.toContain('made-up-password');
      consoleSpy.mockRestore();
    });
  });

  describe('with an alias which has no address', () => {
    beforeEach(() => {
      mockLoadUserConfig.mockResolvedValueOnce({ version: '1' }).mockResolvedValueOnce({
        version: '1',
        registries: {
          '@empty': null,
          '@number': { url: 5 },
          '@root': { root: 'prompts' },
          '@ok': 'github.com/company/base',
        },
      });
      mockFindConfigFile.mockReturnValue(null);
      vi.spyOn(console, 'log').mockImplementation(mockConsoleLog);
    });

    it('should list it with null in JSON', async () => {
      await registryListCommand({ format: 'json' });

      expect(JSON.parse(String(mockConsoleLog.mock.calls[0]?.[0]))).toEqual([
        { alias: '@empty', url: null, source: 'global' },
        { alias: '@number', url: null, source: 'global' },
        { alias: '@root', url: null, source: 'global' },
        { alias: '@ok', url: 'github.com/company/base', source: 'global' },
      ]);
      expect(process.exitCode).toBeUndefined();
    });

    it('should say so in the text', async () => {
      await registryListCommand();

      expect(mockConsoleLog.mock.calls.flat()).toEqual([
        '  @empty   →  no address  (global)',
        '  @number  →  no address  (global)',
        '  @root    →  no address  (global)',
        '  @ok      →  github.com/company/base  (global)',
      ]);
      expect(ConsoleOutput.error).not.toHaveBeenCalled();
    });
  });

  it('should reject unsupported list options', async () => {
    await registryListCommand({
      source: 'invalid' as 'all',
      format: 'yaml' as 'text',
    });

    expect(ConsoleOutput.error).toHaveBeenCalledWith(expect.stringContaining('Invalid source'));
    expect(mockLoadUserConfig).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it('should reject unsupported output formats', async () => {
    await registryListCommand({ format: 'yaml' as 'text' });

    expect(ConsoleOutput.error).toHaveBeenCalledWith(expect.stringContaining('Invalid format'));
    expect(mockLoadUserConfig).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it('should handle exception during registry listing', async () => {
    mockLoadUserConfig.mockRejectedValue(new Error('config error'));

    await registryListCommand();

    expect(ConsoleOutput.error).toHaveBeenCalledWith(
      expect.stringContaining('Failed to list registries')
    );
    expect(process.exitCode).toBe(1);
  });

  it('should handle object-form registry entries in user config', async () => {
    mockLoadUserConfig.mockResolvedValue({
      version: '1',
      registries: { '@company': { url: 'github.com/company/base', root: 'packages/prs' } },
    });
    mockFindConfigFile.mockReturnValue(null);

    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(mockConsoleLog);

    await registryListCommand();

    const calls = consoleSpy.mock.calls.map((c) => c[0] as string);
    expect(
      calls.some(
        (line) =>
          line.includes('@company') &&
          line.includes('github.com/company/base') &&
          line.includes('(global)')
      )
    ).toBe(true);

    consoleSpy.mockRestore();
  });

  it('should handle object-form registry entries in project config', async () => {
    mockLoadUserConfig.mockResolvedValue({ version: '1' });
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      registries: { '@team': { url: 'github.com/company/team', root: 'src' } },
    });

    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(mockConsoleLog);

    await registryListCommand();

    const calls = consoleSpy.mock.calls.map((c) => c[0] as string);
    expect(
      calls.some(
        (line) =>
          line.includes('@team') &&
          line.includes('github.com/company/team') &&
          line.includes('(project)')
      )
    ).toBe(true);

    consoleSpy.mockRestore();
  });

  it('should fail when the project config cannot be read', async () => {
    mockLoadUserConfig.mockResolvedValue({
      version: '1',
      registries: { '@company': 'github.com/company/base' },
    });
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockRejectedValue(new Error('read error'));

    await registryListCommand();

    expect(ConsoleOutput.error).toHaveBeenCalledWith(expect.stringContaining('read error'));
    expect(ConsoleOutput.muted).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it('should not need the project config for the global aliases', async () => {
    mockLoadUserConfig.mockResolvedValue({
      version: '1',
      registries: { '@company': 'github.com/company/base' },
    });
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockRejectedValue(new Error('read error'));
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(mockConsoleLog);

    await registryListCommand({ source: 'global' });

    expect(consoleSpy.mock.calls.flat().join('\n')).toContain('@company');
    expect(process.exitCode).toBeUndefined();
    consoleSpy.mockRestore();
  });
});

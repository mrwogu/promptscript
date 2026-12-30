import { describe, it, expect, vi, beforeEach } from 'vitest';

const {
  mockSucceed,
  mockFail,
  mockWarn,
  mockSpinner,
  mockLoadConfig,
  mockExists,
  mockFetch,
  mockRegistry,
  mockExistsSync,
  mockMkdir,
  mockWriteFile,
} = vi.hoisted(() => {
  const mockStart = vi.fn().mockReturnThis();
  const mockSucceed = vi.fn().mockReturnThis();
  const mockFail = vi.fn().mockReturnThis();
  const mockWarn = vi.fn().mockReturnThis();
  const mockSpinner = {
    start: mockStart,
    succeed: mockSucceed,
    fail: mockFail,
    warn: mockWarn,
    text: '',
  };
  const mockLoadConfig = vi.fn();
  const mockExists = vi.fn();
  const mockFetch = vi.fn();
  const mockRegistry = { exists: mockExists, fetch: mockFetch };
  const mockExistsSync = vi.fn();
  const mockMkdir = vi.fn().mockResolvedValue(undefined);
  const mockWriteFile = vi.fn().mockResolvedValue(undefined);
  return {
    mockStart,
    mockSucceed,
    mockFail,
    mockWarn,
    mockSpinner,
    mockLoadConfig,
    mockExists,
    mockFetch,
    mockRegistry,
    mockExistsSync,
    mockMkdir,
    mockWriteFile,
  };
});

vi.mock('../../output/console.js', () => ({
  createSpinner: vi.fn(() => mockSpinner),
  ConsoleOutput: {
    success: vi.fn(),
    error: vi.fn(),
    muted: vi.fn(),
    newline: vi.fn(),
    dryRun: vi.fn(),
    warning: vi.fn(),
  },
}));

vi.mock('../../config/loader.js', () => ({
  loadConfig: mockLoadConfig,
  loadEffectiveConfig: mockLoadConfig,
}));

// The registry folder of these tests is not on the disk.
vi.mock('@promptscript/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@promptscript/core')>()),
  portableRealpathSync: (path: string): string => path,
}));

vi.mock('@promptscript/resolver', async (importOriginal) => ({
  ...(await import('./lock-resolver-exports.js')).lockExports(await importOriginal()),
  createFileSystemRegistry: vi.fn(() => mockRegistry),
  createHttpRegistry: vi.fn(() => mockRegistry),
  createGitRegistry: vi.fn(() => mockRegistry),
  GitCloneError: class GitCloneError extends Error {},
  GitAuthError: class GitAuthError extends Error {},
  GitRefNotFoundError: class GitRefNotFoundError extends Error {},
}));

vi.mock('node:fs', () => ({
  existsSync: mockExistsSync,
  lstatSync: () => undefined,
}));

vi.mock('node:fs/promises', () => ({
  mkdir: mockMkdir,
  writeFile: mockWriteFile,
}));

import { pullCommand } from '../pull.js';
import { ConsoleOutput, createSpinner } from '../../output/console.js';
import {
  createGitRegistry,
  GitAuthError,
  GitCloneError,
  GitRefNotFoundError,
} from '@promptscript/resolver';

describe('pullCommand', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.exitCode = undefined;
    mockSpinner.text = '';
  });

  it('should warn when no inherit is configured', async () => {
    mockLoadConfig.mockResolvedValue({ targets: [] });

    await pullCommand({ dryRun: false });

    expect(mockWarn).toHaveBeenCalledWith('No inheritance configured');
    expect(ConsoleOutput.muted).toHaveBeenCalledWith(
      'Add "inherit" to your config to pull from registry'
    );
  });

  it('should pull file from registry successfully', async () => {
    mockLoadConfig.mockResolvedValue({
      inherit: '@team/base',
      registry: { path: './registry' },
      targets: [],
    });
    mockExistsSync.mockImplementation((path: string) => {
      if (path === './registry') return true;
      return false;
    });
    mockExists.mockResolvedValue(true);
    mockFetch.mockResolvedValue('# Base config content');

    await pullCommand({});

    expect(mockExists).toHaveBeenCalledWith('team/base.prs');
    expect(mockFetch).toHaveBeenCalledWith('team/base.prs');
    expect(mockMkdir).toHaveBeenCalled();
    expect(mockWriteFile).toHaveBeenCalledWith(
      expect.stringContaining('team/base.prs'),
      '# Base config content',
      'utf-8'
    );
    expect(mockSucceed).toHaveBeenCalledWith('Pulled from registry');
  });

  it.each([
    ['@company/@org/base', 'company/@org/base.prs'],
    ['@company/@org/base@1.2.0', 'company/@org/base.prs'],
    ['@company/base@feature/x', 'company/base.prs'],
    ['@company/team/base@feature/docs', 'company/team/base.prs'],
  ])('should pull the file of %s', async (inherit, file) => {
    mockLoadConfig.mockResolvedValue({ inherit, registry: { path: './registry' }, targets: [] });
    mockExistsSync.mockImplementation((path: string) => path === './registry');
    mockExists.mockResolvedValue(true);
    mockFetch.mockResolvedValue('# content');

    await pullCommand({});

    expect(mockFetch).toHaveBeenCalledWith(file);
  });

  it('should show dry-run output without writing files', async () => {
    mockLoadConfig.mockResolvedValue({
      inherit: '@team/base',
      registry: { path: './registry' },
      targets: [],
    });
    mockExistsSync.mockImplementation((path: string) => {
      if (path === './registry') return true;
      return false;
    });
    mockExists.mockResolvedValue(true);
    mockFetch.mockResolvedValue('content');

    await pullCommand({ dryRun: true });

    expect(mockSucceed).toHaveBeenCalledWith('Dry run completed');
    expect(ConsoleOutput.dryRun).toHaveBeenCalledWith(expect.stringContaining('Would fetch'));
    expect(mockExists).not.toHaveBeenCalled();
    expect(mockFetch).not.toHaveBeenCalled();
    expect(mockWriteFile).not.toHaveBeenCalled();
  });

  it('should reject inheritance paths that contain traversal segments', async () => {
    mockLoadConfig.mockResolvedValue({
      inherit: '@team/../../outside',
      registry: { path: './registry' },
      targets: [],
    });
    mockExistsSync.mockReturnValue(true);

    await pullCommand({});

    expect(mockFail).toHaveBeenCalledWith('Error');
    expect(mockFetch).not.toHaveBeenCalled();
    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it('should reject inheritance paths whose resolved relative path starts with dots', async () => {
    mockLoadConfig.mockResolvedValue({
      inherit: '@..outside',
      registry: { path: './registry' },
      targets: [],
    });
    mockExistsSync.mockReturnValue(true);

    await pullCommand({});

    expect(mockFail).toHaveBeenCalledWith('Error');
    expect(mockFetch).not.toHaveBeenCalled();
    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it('should reject multiple Git ref options', async () => {
    await pullCommand({ branch: 'main', tag: 'v1.0.0' });

    expect(mockFail).toHaveBeenCalledWith('Git ref options are mutually exclusive');
    expect(mockLoadConfig).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it('should use the inherit version as the Git ref', async () => {
    mockLoadConfig.mockResolvedValue({
      inherit: '@team/base@v2.0.0',
      registry: { git: { url: 'https://github.com/team/registry.git', ref: 'main' } },
      targets: [],
    });

    await pullCommand({ dryRun: true });

    expect(createGitRegistry).toHaveBeenCalledWith(expect.objectContaining({ ref: 'v2.0.0' }));
  });

  it.each([
    ['branch', 'feature'],
    ['tag', 'v3.0.0'],
    ['commit', 'a'.repeat(40)],
  ] as const)('should use the selected --%s Git ref', async (option, value) => {
    mockLoadConfig.mockResolvedValue({
      inherit: '@team/base@v2.0.0',
      registry: { git: { url: 'https://github.com/team/registry.git', ref: 'main' } },
      targets: [],
    });

    await pullCommand({ [option]: value, dryRun: true });

    expect(createGitRegistry).toHaveBeenCalledWith(expect.objectContaining({ ref: value }));
  });

  it('should fall back to the configured Git ref for an empty inherit version', async () => {
    mockLoadConfig.mockResolvedValue({
      inherit: '@team/base@',
      registry: { git: { url: 'https://github.com/team/registry.git', ref: 'main' } },
      targets: [],
    });

    await pullCommand({ dryRun: true });

    expect(createGitRegistry).toHaveBeenCalledWith(expect.objectContaining({ ref: 'main' }));
  });

  it('should fail when inheritance source is not found in registry', async () => {
    mockLoadConfig.mockResolvedValue({
      inherit: '@team/missing',
      registry: { path: './registry' },
      targets: [],
    });
    mockExistsSync.mockReturnValue(true);
    mockExists.mockResolvedValue(false);

    await pullCommand({});

    expect(mockFail).toHaveBeenCalledWith('Inheritance source not found');
    expect(ConsoleOutput.error).toHaveBeenCalledWith('Not found in registry: @team/missing');
    expect(process.exitCode).toBe(1);
  });

  it('should warn when file already exists without --force', async () => {
    mockLoadConfig.mockResolvedValue({
      inherit: '@team/base',
      registry: { path: './registry' },
      targets: [],
    });
    mockExistsSync.mockReturnValue(true);
    mockExists.mockResolvedValue(true);
    mockFetch.mockResolvedValue('content');

    await pullCommand({});

    expect(mockWarn).toHaveBeenCalledWith('File already exists (use --force to overwrite)');
    expect(mockWriteFile).not.toHaveBeenCalled();
  });

  it('should overwrite existing file with --force', async () => {
    mockLoadConfig.mockResolvedValue({
      inherit: '@team/base',
      registry: { path: './registry' },
      targets: [],
    });
    mockExistsSync.mockReturnValue(true);
    mockExists.mockResolvedValue(true);
    mockFetch.mockResolvedValue('updated content');

    await pullCommand({ force: true });

    expect(mockWriteFile).toHaveBeenCalledWith(
      expect.stringContaining('team/base.prs'),
      'updated content',
      'utf-8'
    );
    expect(mockSucceed).toHaveBeenCalledWith('Pulled from registry');
  });

  it.each([
    ['HTTP', { url: 'https://bot:dummy@registry.example.com' }],
    ['Git', { git: { url: 'https://bot:dummy@registry.example.com/team/repo.git' } }],
  ])('should not show the credentials of the %s registry URL', async (kind, registry) => {
    mockLoadConfig.mockResolvedValue({
      inherit: '@team/base',
      registry,
      targets: [],
    });
    mockExists.mockResolvedValue(false);
    const shown: string[] = [];
    const spinner = {
      ...mockSpinner,
      set text(value: string) {
        shown.push(value);
      },
    };
    vi.mocked(createSpinner).mockReturnValueOnce(
      spinner as unknown as ReturnType<typeof createSpinner>
    );

    await pullCommand({});

    expect(shown).toContainEqual(
      expect.stringContaining(`Connecting to ${kind} registry: https://registry.example.com`)
    );
    expect(shown.join('\n')).not.toMatch(/bot|dummy/);
  });

  it('should set exitCode on error', async () => {
    mockLoadConfig.mockRejectedValue(new Error('Config not found'));

    await pullCommand({});

    expect(mockFail).toHaveBeenCalledWith('Error');
    expect(process.exitCode).toBe(1);
  });

  it('should pull a path with an @ in a folder name', async () => {
    mockLoadConfig.mockResolvedValue({ inherit: 'team/@y/z', registry: { path: './registry' } });
    mockExistsSync.mockImplementation((path: string) => path === './registry');
    mockExists.mockResolvedValue(true);
    mockFetch.mockResolvedValue('text');

    await pullCommand({});

    expect(mockFetch).toHaveBeenCalledWith('team/@y/z.prs');
    expect(process.exitCode).toBeUndefined();
  });

  it.each([
    'bot:pwsecret@host.example/org/repo',
    'pwsecret@host.example/org/repo',
    '@bot:pwsecret@host.example/org/repo',
    '@company/bot:pwsecret@host.example/org/repo',
    'bot:pwsecret@host.example\\org\\repo',
  ])('should refuse the login in the path %s without printing it', async (inherit) => {
    mockLoadConfig.mockResolvedValue({ inherit, registry: { path: './registry' } });
    mockExistsSync.mockReturnValue(true);

    await pullCommand({});
    await pullCommand({ dryRun: true });

    const printed = [ConsoleOutput.error, ConsoleOutput.dryRun, ConsoleOutput.muted, mockFail]
      .flatMap((output) => vi.mocked(output).mock.calls)
      .join('\n');
    expect(printed).toContain('`inherit` in promptscript.yaml has a login');
    expect(printed + mockSpinner.text).not.toContain('pwsecret');
    expect(mockExists).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  describe('with a path which can hold a token', () => {
    const file = 'a/user/pwsecret.prs';

    /** All what the command shows for the path. */
    async function printedFor(inherit: string, options: { dryRun?: boolean }): Promise<string> {
      const texts: string[] = [];
      const spy = vi.spyOn(mockSpinner, 'text', 'set').mockImplementation((text) => {
        texts.push(text);
      });
      mockLoadConfig.mockResolvedValue({ inherit, registry: { path: './registry' } });
      await pullCommand(options);
      spy.mockRestore();
      const outputs = [...Object.values(ConsoleOutput), mockFail, mockWarn, mockSucceed];
      return [...outputs.flatMap((output) => vi.mocked(output).mock.calls), ...texts].join('\n');
    }

    beforeEach(() => {
      mockExistsSync.mockImplementation((path: string) => path === './registry');
      mockExists.mockResolvedValue(true);
      mockFetch.mockResolvedValue('text');
    });

    it.each<
      [string, { dryRun?: boolean }, () => unknown, string, unknown[][], unknown[][], number]
    >([
      ['a dry run', { dryRun: true }, () => undefined, 'Dry run completed', [], [], 0],
      [
        'a missing file',
        {},
        () => mockExists.mockResolvedValue(false),
        'Not found in registry',
        [[file]],
        [],
        0,
      ],
      [
        'an error',
        {},
        () => mockFetch.mockRejectedValue(new Error(`Cannot read /work/${file}`)),
        'Cannot read /work/a/***',
        [[file]],
        [[file]],
        0,
      ],
      [
        'a thrown text',
        {},
        () => mockFetch.mockRejectedValue(`Cannot open /work/${file}`),
        'Cannot open /work/a/***',
        [[file]],
        [[file]],
        0,
      ],
      [
        'a Git error',
        {},
        () => mockFetch.mockRejectedValue(new GitCloneError(`/work/${file}`, 'url')),
        'Git clone failed',
        [[file]],
        [[file]],
        0,
      ],
      [
        'a failed login',
        {},
        () => mockFetch.mockRejectedValue(new GitAuthError(`/work/${file}`, 'url')),
        'Git authentication failed',
        [[file]],
        [[file]],
        0,
      ],
      [
        'a missing ref',
        {},
        () => mockFetch.mockRejectedValue(new GitRefNotFoundError(`/work/${file}`, 'url')),
        'Git ref not found',
        [[file]],
        [[file]],
        0,
      ],
      [
        'a file which is there',
        {},
        () => mockExistsSync.mockReturnValue(true),
        'File already exists',
        [[file]],
        [],
        0,
      ],
      ['a pulled file', {}, () => undefined, 'Pulled from registry', [[file]], [[file]], 1],
    ])(
      'should not print the token for %s',
      async (_, options, prepare, shown, checked, fetched, written) => {
        prepare();

        const printed = await printedFor('@a/user/pwsecret@gitserver/o/r', options);

        expect(printed).toContain(shown);
        expect(mockExists.mock.calls).toEqual(checked);
        expect(mockFetch.mock.calls).toEqual(fetched);
        expect(mockWriteFile).toHaveBeenCalledTimes(written);
        expect(printed).not.toContain('pwsecret');
      }
    );

    it.each([{}, { dryRun: true }])('should refuse a punycode host with %o', async (options) => {
      const printed = await printedFor('@a/user/pwsecret@git.xn--p1ai/o/r', options);

      expect(printed).toContain('has a login');
      expect(mockExists).not.toHaveBeenCalled();
      expect(printed).not.toContain('pwsecret');
    });

    it('should say how to set a branch which looks like a host', async () => {
      const printed = await printedFor('@company/team/base@release.next/docs', {});

      expect(printed).toContain('--branch, --tag or `registry.git.ref`');
      expect(mockExists).not.toHaveBeenCalled();
    });
  });
});

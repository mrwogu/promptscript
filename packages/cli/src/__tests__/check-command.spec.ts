import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ResolveError } from '@promptscript/core';
import type { CheckOptions } from '../types.js';

// Mock ora
vi.mock('ora', () => ({
  default: vi.fn(() => ({
    start: vi.fn().mockReturnThis(),
    succeed: vi.fn().mockReturnThis(),
    fail: vi.fn().mockReturnThis(),
    warn: vi.fn().mockReturnThis(),
    text: '',
  })),
}));

// Mock chalk
vi.mock('chalk', () => ({
  default: {
    green: (s: string) => s,
    red: (s: string) => s,
    yellow: (s: string) => s,
    blue: (s: string) => s,
    gray: (s: string) => s,
    cyan: (s: string) => s,
    bold: (s: string) => s,
  },
}));

// Mock console methods
vi.spyOn(console, 'log').mockImplementation(() => {});
vi.spyOn(console, 'error').mockImplementation(() => {});
vi.spyOn(console, 'warn').mockImplementation(() => {});

// Mock config loader
const mockFindConfigFile = vi.fn();
const mockLoadConfig = vi.fn();
const mockCompile = vi.fn();
const mockCompilerConstructor = vi.fn();
const mockResolveRegistryPath = vi.fn();
const { mockReadFile } = vi.hoisted(() => ({
  mockReadFile: vi.fn().mockResolvedValue('version: 1\ndependencies: {}\n'),
}));

vi.mock('../config/loader', () => ({
  findConfigFile: () => mockFindConfigFile(),
  loadEffectiveConfig: (path: string) => mockLoadConfig(path),
  CONFIG_FILES: ['promptscript.yaml', 'promptscript.yml'],
}));

vi.mock('@promptscript/compiler', () => ({
  Compiler: class {
    constructor(options: unknown) {
      mockCompilerConstructor(options);
    }

    compile = mockCompile;
  },
}));

vi.mock('../utils/registry-resolver', () => ({
  resolveRegistryPath: (config: unknown, options: unknown) =>
    mockResolveRegistryPath(config, options),
}));

// Mock fs.existsSync
const mockExistsSync = vi.fn();
vi.mock('node:fs', () => ({
  existsSync: (path: string) => mockExistsSync(path),
}));

vi.mock('node:fs/promises', () => ({
  readFile: mockReadFile,
}));

describe('commands/check', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.exitCode = undefined;
    mockFindConfigFile.mockReturnValue(null);
    mockLoadConfig.mockResolvedValue({});
    mockCompile.mockResolvedValue({ errors: [], warnings: [] });
    mockResolveRegistryPath.mockResolvedValue({
      path: './registry',
      isRemote: false,
      source: 'local',
    });
    mockExistsSync.mockReturnValue(false);
  });

  afterEach(() => {
    process.exitCode = undefined;
  });

  describe('checkCommand', () => {
    it('should fail when no config file exists', async () => {
      mockFindConfigFile.mockReturnValue(null);

      const { checkCommand } = await import('../commands/check.js');
      await checkCommand({} as CheckOptions);

      expect(process.exitCode).toBe(1);
    });

    it('should pass when valid config and entry file exist', async () => {
      mockFindConfigFile.mockReturnValue('promptscript.yaml');
      mockLoadConfig.mockResolvedValue({
        id: 'test',
        syntax: '1.0.0',
        input: { entry: './project.prs' },
        targets: ['github'],
      });
      mockExistsSync.mockReturnValue(true);

      const { checkCommand } = await import('../commands/check.js');
      await checkCommand({} as CheckOptions);

      expect(process.exitCode).toBeUndefined();
    });

    it('should warn when syntax field is missing', async () => {
      mockFindConfigFile.mockReturnValue('promptscript.yaml');
      mockLoadConfig.mockResolvedValue({
        id: 'test',
        input: { entry: './project.prs' },
        targets: ['github'],
      });
      mockExistsSync.mockReturnValue(true);

      const { checkCommand } = await import('../commands/check.js');
      await checkCommand({} as CheckOptions);

      expect(process.exitCode === 0 || process.exitCode === undefined).toBe(true);
    });

    it('should fail when project identifier is missing', async () => {
      mockFindConfigFile.mockReturnValue('promptscript.yaml');
      mockLoadConfig.mockResolvedValue({
        syntax: '1.0.0',
        input: { entry: './project.prs' },
        targets: ['github'],
      });
      mockExistsSync.mockImplementation((path: string) => path.endsWith('project.prs'));

      const { checkCommand } = await import('../commands/check.js');
      await checkCommand({} as CheckOptions);

      expect(process.exitCode).toBe(1);
    });

    it('should accept a legacy project identifier', async () => {
      mockFindConfigFile.mockReturnValue('promptscript.yaml');
      mockLoadConfig.mockResolvedValue({
        project: { id: 'legacy-test' },
        syntax: '1.0.0',
        input: { entry: './project.prs' },
        targets: ['github'],
      });
      mockExistsSync.mockImplementation((path: string) => path.endsWith('project.prs'));

      const { checkCommand } = await import('../commands/check.js');
      await checkCommand({} as CheckOptions);

      expect(process.exitCode).toBeUndefined();
    });

    it.each([
      ['non-object', 'legacy'],
      ['null', null],
      ['array', []],
      ['missing id', {}],
      ['non-string id', { id: 1 }],
      ['empty id', { id: ' ' }],
    ])('should reject a %s legacy project identifier', async (_case, project) => {
      mockFindConfigFile.mockReturnValue('promptscript.yaml');
      mockLoadConfig.mockResolvedValue({
        project,
        syntax: '1.0.0',
        input: { entry: './project.prs' },
        targets: ['github'],
      });
      mockExistsSync.mockImplementation((path: string) => path.endsWith('project.prs'));

      const { checkCommand } = await import('../commands/check.js');
      await checkCommand({} as CheckOptions);

      expect(process.exitCode).toBe(1);
    });

    it('should fail when syntax version is unsupported', async () => {
      mockFindConfigFile.mockReturnValue('promptscript.yaml');
      mockLoadConfig.mockResolvedValue({
        id: 'test',
        syntax: '99.0.0',
        input: { entry: './project.prs' },
        targets: ['github'],
      });
      mockExistsSync.mockImplementation((path: string) => path.endsWith('project.prs'));

      const { checkCommand } = await import('../commands/check.js');
      await checkCommand({} as CheckOptions);

      expect(process.exitCode).toBe(1);
    });

    it('should fail when entry file does not exist', async () => {
      mockFindConfigFile.mockReturnValue('promptscript.yaml');
      mockLoadConfig.mockResolvedValue({
        id: 'test',
        syntax: '1.0.0',
        input: { entry: './missing.prs' },
        targets: ['github'],
      });
      mockExistsSync.mockReturnValue(false);

      const { checkCommand } = await import('../commands/check.js');
      await checkCommand({} as CheckOptions);

      expect(process.exitCode).toBe(1);
    });

    it('should warn when no targets are configured', async () => {
      mockFindConfigFile.mockReturnValue('promptscript.yaml');
      mockLoadConfig.mockResolvedValue({
        id: 'test',
        syntax: '1.0.0',
        input: { entry: './project.prs' },
        targets: [],
      });
      mockExistsSync.mockReturnValue(true);

      const { checkCommand } = await import('../commands/check.js');
      await checkCommand({} as CheckOptions);

      // Warnings set exitCode to 0 (not failure)
      expect(process.exitCode === 0 || process.exitCode === undefined).toBe(true);
    });

    it('should accept targets defined only in named build profiles', async () => {
      mockFindConfigFile.mockReturnValue('promptscript.yaml');
      mockLoadConfig.mockResolvedValue({
        id: 'test',
        syntax: '1.0.0',
        input: { entry: './project.prs' },
        builds: { docs: { targets: ['claude'] } },
      });
      mockExistsSync.mockReturnValue(true);
      const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);

      const { checkCommand } = await import('../commands/check.js');
      await checkCommand({} as CheckOptions);

      const output = logSpy.mock.calls.map((call) => String(call[0])).join('\n');
      expect(output).toContain('1 target(s) configured in build profiles');
      expect(output).not.toContain('No targets configured');
      logSpy.mockRestore();
    });

    it('should check and resolve every effective build profile entry', async () => {
      mockFindConfigFile.mockReturnValue('promptscript.yaml');
      mockLoadConfig.mockResolvedValue({
        id: 'test',
        syntax: '1.0.0',
        input: { entry: './project.prs' },
        builds: {
          docs: { entry: './docs.prs', targets: ['claude'] },
          api: { entry: './api.prs', targets: ['github'] },
        },
      });
      mockExistsSync.mockImplementation(
        (path: string) => path.endsWith('docs.prs') || path.endsWith('api.prs')
      );

      const { checkCommand } = await import('../commands/check.js');
      await checkCommand({} as CheckOptions);

      expect(process.exitCode).toBeUndefined();
      expect(mockCompile).toHaveBeenCalledTimes(2);
      expect(mockCompile).toHaveBeenCalledWith(expect.stringMatching(/docs\.prs$/));
      expect(mockCompile).toHaveBeenCalledWith(expect.stringMatching(/api\.prs$/));
      expect(mockCompile).not.toHaveBeenCalledWith(expect.stringMatching(/project\.prs$/));
    });

    it('should fail when an effective build profile entry is missing', async () => {
      mockFindConfigFile.mockReturnValue('promptscript.yaml');
      mockLoadConfig.mockResolvedValue({
        id: 'test',
        syntax: '1.0.0',
        input: { entry: './project.prs' },
        builds: {
          docs: { entry: './docs.prs', targets: ['claude'] },
          api: { entry: './missing.prs', targets: ['github'] },
        },
      });
      mockExistsSync.mockImplementation((path: string) => path.endsWith('docs.prs'));

      const { checkCommand } = await import('../commands/check.js');
      await checkCommand({} as CheckOptions);

      expect(process.exitCode).toBe(1);
      expect(mockCompile).toHaveBeenCalledOnce();
      expect(mockCompile).toHaveBeenCalledWith(expect.stringMatching(/docs\.prs$/));
    });

    it('should fail when a build profile entry is not a string', async () => {
      mockFindConfigFile.mockReturnValue('promptscript.yaml');
      mockLoadConfig.mockResolvedValue({
        id: 'test',
        syntax: '1.0.0',
        input: { entry: './project.prs' },
        builds: {
          docs: { entry: 42, targets: ['claude'] },
        },
      });
      mockExistsSync.mockImplementation((path: string) => path.endsWith('project.prs'));

      const { checkCommand } = await import('../commands/check.js');
      await checkCommand({} as CheckOptions);

      expect(process.exitCode).toBe(1);
    });

    it.each([
      [
        'input collection',
        {
          id: 'test',
          syntax: '1.0.0',
          input: [],
          targets: ['github'],
        },
      ],
      [
        'input entry',
        {
          id: 'test',
          syntax: '1.0.0',
          input: { entry: '' },
          targets: ['github'],
        },
      ],
      [
        'build collection',
        {
          id: 'test',
          syntax: '1.0.0',
          input: { entry: './project.prs' },
          targets: ['github'],
          builds: [],
        },
      ],
      [
        'build profile',
        {
          id: 'test',
          syntax: '1.0.0',
          input: { entry: './project.prs' },
          targets: ['github'],
          builds: { docs: null },
        },
      ],
      [
        'build profile target list',
        {
          id: 'test',
          syntax: '1.0.0',
          input: { entry: './project.prs' },
          builds: { docs: { targets: 'claude' } },
        },
      ],
      [
        'empty build profile target list',
        {
          id: 'test',
          syntax: '1.0.0',
          input: { entry: './project.prs' },
          builds: { docs: { targets: [] } },
        },
      ],
    ])('should fail when %s is malformed', async (_case, config) => {
      mockFindConfigFile.mockReturnValue('promptscript.yaml');
      mockLoadConfig.mockResolvedValue(config);
      mockExistsSync.mockImplementation((path: string) => path.endsWith('project.prs'));

      const { checkCommand } = await import('../commands/check.js');
      await checkCommand({} as CheckOptions);

      expect(process.exitCode).toBe(1);
    });

    it('should fail when a build profile configures an unknown target', async () => {
      mockFindConfigFile.mockReturnValue('promptscript.yaml');
      mockLoadConfig.mockResolvedValue({
        id: 'test',
        syntax: '1.0.0',
        input: { entry: './project.prs' },
        builds: { docs: { targets: ['not-a-target'] } },
      });
      mockExistsSync.mockReturnValue(true);

      const { checkCommand } = await import('../commands/check.js');
      await checkCommand({} as CheckOptions);

      expect(process.exitCode).toBe(1);
    });

    it('should fail when one build profile inherits missing top-level targets', async () => {
      mockFindConfigFile.mockReturnValue('promptscript.yaml');
      mockLoadConfig.mockResolvedValue({
        id: 'test',
        syntax: '1.0.0',
        input: { entry: './project.prs' },
        builds: {
          docs: { targets: ['claude'] },
          broken: {},
        },
      });
      mockExistsSync.mockReturnValue(true);

      const { checkCommand } = await import('../commands/check.js');
      await checkCommand({} as CheckOptions);

      expect(process.exitCode).toBe(1);
    });

    it('should fail when a build profile has no enabled targets', async () => {
      mockFindConfigFile.mockReturnValue('promptscript.yaml');
      mockLoadConfig.mockResolvedValue({
        id: 'test',
        syntax: '1.0.0',
        input: { entry: './project.prs' },
        targets: ['github'],
        builds: {
          docs: { targets: [{ claude: { enabled: false } }] },
        },
      });
      mockExistsSync.mockReturnValue(true);

      const { checkCommand } = await import('../commands/check.js');
      await checkCommand({} as CheckOptions);

      expect(process.exitCode).toBe(1);
    });

    it('should handle registry path configuration', async () => {
      mockFindConfigFile.mockReturnValue('promptscript.yaml');
      mockLoadConfig.mockResolvedValue({
        id: 'test',
        syntax: '1.0.0',
        input: { entry: './project.prs' },
        registry: { path: './registry' },
        targets: ['github'],
      });
      mockExistsSync.mockReturnValue(true);

      const { checkCommand } = await import('../commands/check.js');
      await checkCommand({} as CheckOptions);

      expect(process.exitCode).toBeUndefined();
    });

    it('should warn when registry path does not exist', async () => {
      mockFindConfigFile.mockReturnValue('promptscript.yaml');
      mockLoadConfig.mockResolvedValue({
        id: 'test',
        syntax: '1.0.0',
        input: { entry: './project.prs' },
        registry: { path: './missing-registry' },
        targets: ['github'],
      });
      // Entry exists, but registry path does not
      mockExistsSync.mockImplementation((path: string) => {
        if (typeof path !== 'string') return false;
        // Entry file exists
        if (path === './project.prs' || path.endsWith('project.prs')) return true;
        // Registry path does not exist
        if (path.includes('missing-registry')) return false;
        return false;
      });

      const { checkCommand } = await import('../commands/check.js');
      await checkCommand({} as CheckOptions);

      expect(process.exitCode).toBe(1);
    });

    it('should handle registry URL configuration', async () => {
      mockFindConfigFile.mockReturnValue('promptscript.yaml');
      mockLoadConfig.mockResolvedValue({
        id: 'test',
        syntax: '1.0.0',
        input: { entry: './project.prs' },
        registry: { url: 'https://registry.example.com' },
        targets: ['github'],
      });
      mockExistsSync.mockReturnValue(true);

      const { checkCommand } = await import('../commands/check.js');
      await checkCommand({} as CheckOptions);

      expect(process.exitCode === 0 || process.exitCode === undefined).toBe(true);
    });

    it('should give Git registry precedence over a local path', async () => {
      mockFindConfigFile.mockReturnValue('promptscript.yaml');
      mockLoadConfig.mockResolvedValue({
        id: 'test',
        syntax: '1.0.0',
        input: { entry: './project.prs' },
        registry: {
          path: './unused-registry',
          git: { url: 'https://example.com/registry.git' },
        },
        targets: ['github'],
      });
      mockExistsSync.mockImplementation((path: string) => path.endsWith('project.prs'));

      const { checkCommand } = await import('../commands/check.js');
      await checkCommand({} as CheckOptions);

      expect(process.exitCode).toBeUndefined();
    });

    it('should fail when an unknown target is configured', async () => {
      mockFindConfigFile.mockReturnValue('promptscript.yaml');
      mockLoadConfig.mockResolvedValue({
        id: 'test',
        syntax: '1.0.0',
        input: { entry: './project.prs' },
        targets: ['unknown-target'],
      });
      mockExistsSync.mockImplementation((path: string) => path.endsWith('project.prs'));

      const { checkCommand } = await import('../commands/check.js');
      await checkCommand({} as CheckOptions);

      expect(process.exitCode).toBe(1);
    });

    it('should fail when an unknown object-form target is configured', async () => {
      mockFindConfigFile.mockReturnValue('promptscript.yaml');
      mockLoadConfig.mockResolvedValue({
        id: 'test',
        syntax: '1.0.0',
        input: { entry: './project.prs' },
        targets: [{ 'not-a-target': {} }],
      });
      mockExistsSync.mockImplementation((path: string) => path.endsWith('project.prs'));

      const { checkCommand } = await import('../commands/check.js');
      await checkCommand({} as CheckOptions);

      expect(process.exitCode).toBe(1);
    });

    it('should fail when targets is not an array', async () => {
      mockFindConfigFile.mockReturnValue('promptscript.yaml');
      mockLoadConfig.mockResolvedValue({
        id: 'test',
        syntax: '1.0.0',
        input: { entry: './project.prs' },
        targets: 'github',
      });
      mockExistsSync.mockImplementation((path: string) => path.endsWith('project.prs'));

      const { checkCommand } = await import('../commands/check.js');
      await checkCommand({} as CheckOptions);

      expect(process.exitCode).toBe(1);
    });

    it.each([
      ['non-object', 42],
      ['null', null],
      ['array', []],
    ])('should fail when a target is %s', async (_case, target) => {
      mockFindConfigFile.mockReturnValue('promptscript.yaml');
      mockLoadConfig.mockResolvedValue({
        id: 'test',
        syntax: '1.0.0',
        input: { entry: './project.prs' },
        targets: [target],
      });
      mockExistsSync.mockImplementation((path: string) => path.endsWith('project.prs'));

      const { checkCommand } = await import('../commands/check.js');
      await checkCommand({} as CheckOptions);

      expect(process.exitCode).toBe(1);
    });

    it('should fail when a target entry is empty', async () => {
      mockFindConfigFile.mockReturnValue('promptscript.yaml');
      mockLoadConfig.mockResolvedValue({
        id: 'test',
        syntax: '1.0.0',
        input: { entry: './project.prs' },
        targets: [{}],
      });
      mockExistsSync.mockImplementation((path: string) => path.endsWith('project.prs'));

      const { checkCommand } = await import('../commands/check.js');
      await checkCommand({} as CheckOptions);

      expect(process.exitCode).toBe(1);
    });

    it('should fail when a target configuration is not an object', async () => {
      mockFindConfigFile.mockReturnValue('promptscript.yaml');
      mockLoadConfig.mockResolvedValue({
        id: 'test',
        syntax: '1.0.0',
        input: { entry: './project.prs' },
        targets: [{ github: [] }],
      });
      mockExistsSync.mockImplementation((path: string) => path.endsWith('project.prs'));

      const { checkCommand } = await import('../commands/check.js');
      await checkCommand({} as CheckOptions);

      expect(process.exitCode).toBe(1);
    });

    it('should accept multiple targets configured in one object', async () => {
      mockFindConfigFile.mockReturnValue('promptscript.yaml');
      mockLoadConfig.mockResolvedValue({
        id: 'test',
        syntax: '1.0.0',
        input: { entry: './project.prs' },
        targets: [{ github: {}, claude: {} }],
      });
      mockExistsSync.mockImplementation((path: string) => path.endsWith('project.prs'));

      const { checkCommand } = await import('../commands/check.js');
      await checkCommand({} as CheckOptions);

      expect(process.exitCode).toBeUndefined();
    });

    it('should handle inherit configuration', async () => {
      mockFindConfigFile.mockReturnValue('promptscript.yaml');
      mockLoadConfig.mockResolvedValue({
        id: 'test',
        syntax: '1.0.0',
        input: { entry: './project.prs' },
        inherit: './base.prs',
        targets: ['github'],
      });
      mockExistsSync.mockReturnValue(true);

      const { checkCommand } = await import('../commands/check.js');
      await checkCommand({} as CheckOptions);

      expect(process.exitCode).toBeUndefined();
    });

    it('should fail when project resolution reports errors', async () => {
      mockFindConfigFile.mockReturnValue('promptscript.yaml');
      mockLoadConfig.mockResolvedValue({
        id: 'test',
        syntax: '1.0.0',
        input: { entry: './project.prs' },
        targets: ['github'],
      });
      mockExistsSync.mockImplementation((path: string) => path.endsWith('project.prs'));
      mockCompile.mockResolvedValue({
        errors: [{ message: 'Import not found: @missing/base' }],
        warnings: [],
      });

      const { checkCommand } = await import('../commands/check.js');
      await checkCommand({} as CheckOptions);

      expect(process.exitCode).toBe(1);
    });

    it.each([
      ['reports', (errors: unknown[]) => mockCompile.mockResolvedValue({ errors, warnings: [] })],
      ['throws', ([error]: unknown[]) => mockCompile.mockRejectedValue(error)],
    ])('should print the place of an error which the resolver %s', async (_name, fail) => {
      mockFindConfigFile.mockReturnValue('promptscript.yaml');
      mockLoadConfig.mockResolvedValue({
        id: 'test',
        syntax: '1.0.0',
        input: { entry: './project.prs' },
        targets: ['github'],
      });
      mockExistsSync.mockImplementation((path: string) => path.endsWith('project.prs'));
      fail([
        new ResolveError('Bad extension', { file: '/project/a.prs', line: 3, column: 1 }),
        new ResolveError('No place'),
      ]);

      const { checkCommand } = await import('../commands/check.js');
      await checkCommand({} as CheckOptions);

      expect(process.exitCode).toBe(1);
      const printed = vi.mocked(console.error).mock.calls.map(([line]) => String(line));
      expect(printed.join('\n')).toMatch(
        /Project resolution.*: PS2000: Bad extension\n +at \/project\/a\.prs:3:1/
      );
    });

    it('should print each error of the project on its own', async () => {
      mockFindConfigFile.mockReturnValue('promptscript.yaml');
      mockLoadConfig.mockResolvedValue({
        id: 'test',
        syntax: '1.0.0',
        input: { entry: './project.prs' },
        targets: ['github'],
      });
      mockExistsSync.mockImplementation((path: string) => path.endsWith('project.prs'));
      mockCompile.mockResolvedValue({
        errors: [{ message: 'First' }, { message: 'Second' }],
        warnings: [],
      });

      const { checkCommand } = await import('../commands/check.js');
      await checkCommand({} as CheckOptions);

      const printed = vi.mocked(console.error).mock.calls.map(([line]) => String(line));
      expect(printed).toEqual([
        expect.stringMatching(/Project resolution.*: First$/),
        expect.stringMatching(/Project resolution.*: Second$/),
      ]);
    });

    it('should report project resolution warnings without failing', async () => {
      mockFindConfigFile.mockReturnValue('promptscript.yaml');
      mockLoadConfig.mockResolvedValue({
        id: 'test',
        syntax: '1.0.0',
        input: { entry: './project.prs' },
        targets: ['github'],
      });
      mockExistsSync.mockImplementation((path: string) => path.endsWith('project.prs'));
      mockCompile.mockResolvedValue({
        errors: [],
        warnings: [{ message: 'Deprecated syntax' }],
      });

      const { checkCommand } = await import('../commands/check.js');
      await checkCommand({} as CheckOptions);

      expect(process.exitCode).toBe(0);
    });

    it('should pass registry repository roots to the compiler', async () => {
      mockFindConfigFile.mockReturnValue('promptscript.yaml');
      mockLoadConfig.mockResolvedValue({
        id: 'test',
        syntax: '1.0.0',
        input: { entry: './project.prs' },
        targets: ['github'],
      });
      mockExistsSync.mockImplementation((path: string) => path.endsWith('project.prs'));
      mockResolveRegistryPath.mockResolvedValue({
        path: '/cache/registry',
        isRemote: true,
        source: 'git',
        repositoryUrl: 'https://github.com/org/registry.git',
        repositoryPath: '/cache/registry',
      });

      const { checkCommand } = await import('../commands/check.js');
      await checkCommand({} as CheckOptions);

      expect(mockCompilerConstructor).toHaveBeenCalledWith(
        expect.objectContaining({
          resolver: expect.objectContaining({
            referenceRoots: {
              'https://github.com/org/registry.git': ['/cache/registry'],
            },
          }),
        })
      );
    });

    it('should omit registry repository roots when the repository path is missing', async () => {
      mockFindConfigFile.mockReturnValue('promptscript.yaml');
      mockLoadConfig.mockResolvedValue({
        id: 'test',
        syntax: '1.0.0',
        input: { entry: './project.prs' },
        targets: ['github'],
      });
      mockExistsSync.mockImplementation((path: string) => path.endsWith('project.prs'));
      mockResolveRegistryPath.mockResolvedValue({
        path: '/cache/registry',
        isRemote: true,
        source: 'git',
        repositoryUrl: 'https://github.com/org/registry.git',
      });

      const { checkCommand } = await import('../commands/check.js');
      await checkCommand({} as CheckOptions);

      expect(mockCompilerConstructor).toHaveBeenCalledWith(
        expect.objectContaining({
          resolver: expect.objectContaining({
            referenceRoots: undefined,
          }),
        })
      );
    });

    it('should fail before resolution when the lockfile is invalid', async () => {
      mockFindConfigFile.mockReturnValue('promptscript.yaml');
      mockLoadConfig.mockResolvedValue({
        id: 'test',
        syntax: '1.0.0',
        input: { entry: './project.prs' },
        targets: ['github'],
      });
      mockExistsSync.mockReturnValue(true);
      mockReadFile.mockResolvedValueOnce('not-a-lockfile');

      const { checkCommand } = await import('../commands/check.js');
      await checkCommand({} as CheckOptions);

      expect(process.exitCode).toBe(1);
      expect(mockResolveRegistryPath).not.toHaveBeenCalled();
    });

    it('should fail when registry resolution throws', async () => {
      mockFindConfigFile.mockReturnValue('promptscript.yaml');
      mockLoadConfig.mockResolvedValue({
        id: 'test',
        syntax: '1.0.0',
        input: { entry: './project.prs' },
        targets: ['github'],
      });
      mockExistsSync.mockImplementation((path: string) => path.endsWith('project.prs'));
      mockResolveRegistryPath.mockRejectedValue(new Error('Registry unavailable'));

      const { checkCommand } = await import('../commands/check.js');
      await checkCommand({} as CheckOptions);

      expect(process.exitCode).toBe(1);
    });

    it('should handle non-error project resolution failures', async () => {
      mockFindConfigFile.mockReturnValue('promptscript.yaml');
      mockLoadConfig.mockResolvedValue({
        id: 'test',
        syntax: '1.0.0',
        input: { entry: './project.prs' },
        targets: ['github'],
      });
      mockExistsSync.mockImplementation((path: string) => path.endsWith('project.prs'));
      mockCompile.mockRejectedValue('Resolution failed');

      const { checkCommand } = await import('../commands/check.js');
      await checkCommand({} as CheckOptions);

      expect(process.exitCode).toBe(1);
    });

    it('should handle non-error registry resolution failures', async () => {
      mockFindConfigFile.mockReturnValue('promptscript.yaml');
      mockLoadConfig.mockResolvedValue({
        id: 'test',
        syntax: '1.0.0',
        input: { entry: './project.prs' },
        targets: ['github'],
      });
      mockExistsSync.mockImplementation((path: string) => path.endsWith('project.prs'));
      mockResolveRegistryPath.mockRejectedValue('Registry unavailable');

      const { checkCommand } = await import('../commands/check.js');
      await checkCommand({} as CheckOptions);

      expect(process.exitCode).toBe(1);
    });

    it('should fail on invalid YAML config', async () => {
      mockFindConfigFile.mockReturnValue('promptscript.yaml');
      mockLoadConfig.mockRejectedValue(new Error('Invalid YAML'));

      const { checkCommand } = await import('../commands/check.js');
      await checkCommand({} as CheckOptions);

      expect(process.exitCode).toBe(1);
    });

    it('should use default entry path when not specified', async () => {
      mockFindConfigFile.mockReturnValue('promptscript.yaml');
      mockLoadConfig.mockResolvedValue({
        id: 'test',
        syntax: '1.0.0',
        targets: ['github'],
      });
      mockExistsSync.mockImplementation((path: string) => {
        return path.includes('.promptscript/project.prs');
      });

      const { checkCommand } = await import('../commands/check.js');
      await checkCommand({} as CheckOptions);

      expect(process.exitCode).toBeUndefined();
    });

    it('should handle unexpected errors gracefully', async () => {
      mockFindConfigFile.mockImplementation(() => {
        throw new Error('Unexpected error');
      });

      const { checkCommand } = await import('../commands/check.js');
      await checkCommand({} as CheckOptions);

      expect(process.exitCode).toBe(1);
    });
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';

const {
  mockSucceed,
  mockFail,
  mockSpinner,
  mockLoadConfig,
  mockResolveRegistryPath,
  mockCompile,
  mockCompilerOptions,
  mockPrepareLegacyFactoryMigration,
  mockExistsSync,
  mockReadFile,
  mockLstat,
  mockPagerWrite,
  mockPagerFlush,
  mockIsVerbose,
  mockIsDebug,
  mockConsoleVerbose,
  mockConsoleDebug,
  mockConsoleWarn,
} = vi.hoisted(() => {
  const mockStart = vi.fn().mockReturnThis();
  const mockSucceed = vi.fn().mockReturnThis();
  const mockFail = vi.fn().mockReturnThis();
  const mockStop = vi.fn().mockReturnThis();
  const mockSpinner = {
    start: mockStart,
    succeed: mockSucceed,
    fail: mockFail,
    stop: mockStop,
    text: '',
  };
  const mockLoadConfig = vi.fn();
  const mockResolveRegistryPath = vi.fn();
  const mockCompile = vi.fn();
  const mockCompilerOptions = vi.fn();
  const mockPrepareLegacyFactoryMigration = vi.fn().mockResolvedValue(undefined);
  const mockExistsSync = vi.fn();
  const mockReadFile = vi.fn();
  const mockLstat = vi.fn();
  const mockPagerWrite = vi.fn();
  const mockPagerFlush = vi.fn().mockResolvedValue(undefined);
  const mockIsVerbose = vi.fn().mockReturnValue(false);
  const mockIsDebug = vi.fn().mockReturnValue(false);
  const mockConsoleVerbose = vi.fn();
  const mockConsoleDebug = vi.fn();
  const mockConsoleWarn = vi.fn();
  return {
    mockSucceed,
    mockFail,
    mockSpinner,
    mockLoadConfig,
    mockResolveRegistryPath,
    mockCompile,
    mockCompilerOptions,
    mockPrepareLegacyFactoryMigration,
    mockExistsSync,
    mockReadFile,
    mockLstat,
    mockPagerWrite,
    mockPagerFlush,
    mockIsVerbose,
    mockIsDebug,
    mockConsoleVerbose,
    mockConsoleDebug,
    mockConsoleWarn,
  };
});

vi.mock('../../output/console.js', () => ({
  createSpinner: vi.fn(() => mockSpinner),
  isVerbose: mockIsVerbose,
  isDebug: mockIsDebug,
  ConsoleOutput: {
    success: vi.fn(),
    error: vi.fn(),
    muted: vi.fn(),
    newline: vi.fn(),
    verbose: mockConsoleVerbose,
    debug: mockConsoleDebug,
    warn: mockConsoleWarn,
  },
}));

vi.mock('../../config/loader.js', () => ({
  loadConfig: mockLoadConfig,
  loadEffectiveConfig: mockLoadConfig,
  findConfigFile: () => null,
  CONFIG_FILES: ['promptscript.yaml'],
}));

vi.mock('../../utils/registry-resolver.js', () => ({
  resolveRegistryPath: mockResolveRegistryPath,
}));

vi.mock('../../utils/legacy-factory-hooks.js', async (importOriginal) => ({
  getFactoryHooksFile: (
    await importOriginal<typeof import('../../utils/legacy-factory-hooks.js')>()
  ).getFactoryHooksFile,
  prepareLegacyFactoryMigration: mockPrepareLegacyFactoryMigration,
}));

vi.mock('@promptscript/compiler', () => ({
  Compiler: vi.fn().mockImplementation(function (options: unknown) {
    mockCompilerOptions(options);
    return { compile: mockCompile };
  }),
}));

vi.mock('node:fs', () => ({
  existsSync: mockExistsSync,
}));

vi.mock('node:fs/promises', () => ({
  // These projects have no generated files manifest on disk
  readFile: (...args: unknown[]) =>
    String(args[0]).endsWith('.promptscript-generated.json')
      ? Promise.reject(Object.assign(new Error('ENOENT'), { code: 'ENOENT' }))
      : mockReadFile(...args),
  lstat: mockLstat,
}));

vi.mock('../../output/pager.js', () => ({
  createPager: vi.fn(() => ({
    write: mockPagerWrite,
    flush: mockPagerFlush,
  })),
}));

const { mockPostFormatWithPrettier, mockPostFormatTransform, mockPostFormatWarnings } = vi.hoisted(
  () => {
    // postFormatWithPrettier mutates outputs in place. The default transform is
    // a no-op so existing tests are unaffected; tests that exercise the
    // post-format parity fix set mockPostFormatTransform.apply to true.
    const mockPostFormatTransform = { apply: false };
    const mockPostFormatWarnings: string[] = [];
    const mockPostFormatWithPrettier = vi.fn(
      async (outputs: Map<string, { content: string }>): Promise<string[]> => {
        if (mockPostFormatTransform.apply) {
          for (const output of outputs.values()) {
            output.content = `prettier-normalised\n${output.content}`;
          }
        }
        return [...mockPostFormatWarnings];
      }
    );
    return { mockPostFormatWithPrettier, mockPostFormatTransform, mockPostFormatWarnings };
  }
);

vi.mock('../../prettier/post-format.js', () => ({
  postFormatWithPrettier: mockPostFormatWithPrettier,
}));

vi.mock('chalk', () => {
  const identity = (s: string): string => s;
  return {
    default: Object.assign(identity, {
      level: 3,
      green: identity,
      red: identity,
      yellow: identity,
      gray: identity,
      bold: identity,
    }),
  };
});

import { resolve } from 'node:path';
import { diffCommand, createDiffLogger } from '../diff.js';
import { ConsoleOutput } from '../../output/console.js';
import { createOutputPlan } from '@promptscript/core';

const unsupported = {
  ruleId: 'PS4002',
  ruleName: 'unsupported-block',
  severity: 'warning' as const,
  message: 'Target cannot express this block',
};

function arrange(
  existing: string | undefined,
  warnings?: (typeof unsupported)[],
  planned = 'new content\n'
): void {
  process.exitCode = undefined;
  mockLoadConfig.mockResolvedValue({ targets: ['github'], validation: {} });
  mockResolveRegistryPath.mockResolvedValue({
    path: './registry',
    isRemote: false,
    source: 'local',
  });
  mockExistsSync.mockImplementation((path) => {
    if (String(path).endsWith('promptscript.lock')) return false;
    return existing !== undefined || !String(path).endsWith('out.md');
  });
  mockReadFile.mockResolvedValue(existing ?? '');
  mockLstat.mockResolvedValue({
    isFile: () => true,
    isSymbolicLink: () => false,
    mode: 0o644,
  });
  mockCompile.mockResolvedValue({
    success: true,
    errors: [],
    warnings: [],
    outputs: new Map([
      ['out.md', { path: 'out.md', content: planned, ...(warnings && { warnings }) }],
    ]),
  });
}

const marker = (stamp: string, extra = ''): string =>
  `<!-- PromptScript ${stamp} | source: project.prs | target: github${extra} - do not edit -->`;
const page = (header: string, tail = ''): string => `# Title\n\n${header}\n\nBody.\n${tail}`;
const skill = (stamp: string): string =>
  `---\n# promptscript-generated: ${stamp} | source: project.prs | target: claude\nname: a\n---\n\nBody.\n`;
const OLD = '2026-01-01T00:00:00.000Z';
const NEW = '2026-02-02T00:00:00.000Z';

describe('diffCommand', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.exitCode = undefined;
    mockSpinner.text = '';
    mockPostFormatTransform.apply = false;
    mockPostFormatWarnings.length = 0;
    mockIsVerbose.mockReturnValue(false);
    mockIsDebug.mockReturnValue(false);
  });

  it.each([
    ['--no-pager', false, false],
    ['no flag', undefined, true],
  ])('should decide on the pager from %s', async (_name, pager, usePager) => {
    const { createPager } = await import('../../output/pager.js');
    vi.mocked(createPager).mockClear();
    arrange('new content\n');

    await diffCommand({ pager });

    expect(createPager).toHaveBeenCalledWith(usePager);
  });

  it('should detect changes between compiled output and existing files', async () => {
    // Arrange
    mockLoadConfig.mockResolvedValue({
      targets: ['github'],
      validation: {},
    });
    mockResolveRegistryPath.mockResolvedValue({
      path: './registry',
      isRemote: false,
      source: 'local',
    });
    mockExistsSync.mockImplementation((path) => !String(path).endsWith('promptscript.lock'));
    mockCompile.mockResolvedValue({
      success: true,
      errors: [],
      warnings: [],
      outputs: new Map([
        ['github', { path: '.github/copilot-instructions.md', content: 'new content' }],
      ]),
    });
    mockReadFile.mockResolvedValue('old content');

    // Act
    await diffCommand({ pager: false });

    // Assert
    expect(mockSucceed).toHaveBeenCalledWith('Diff computed');
    expect(mockPagerWrite).toHaveBeenCalledWith(
      expect.stringContaining('.github/copilot-instructions.md')
    );
    expect(mockPagerFlush).toHaveBeenCalled();
  });

  it('should reject empty target configurations', async () => {
    mockLoadConfig.mockResolvedValue({
      targets: [{}],
      validation: {},
    });
    mockResolveRegistryPath.mockResolvedValue({
      path: './registry',
      isRemote: false,
      source: 'local',
    });

    await diffCommand({ pager: false });

    expect(mockFail).toHaveBeenCalledWith('Error');
    expect(ConsoleOutput.error).toHaveBeenCalledWith('Empty target configuration');
    expect(mockCompile).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it('should reject a scalar target list without a TypeError', async () => {
    mockLoadConfig.mockResolvedValue({
      targets: 'claude',
      validation: {},
    });

    await diffCommand({ pager: false });

    expect(mockFail).toHaveBeenCalledWith('Error');
    expect(ConsoleOutput.error).toHaveBeenCalledWith('Compilation targets must be an array');
    expect(mockResolveRegistryPath).not.toHaveBeenCalled();
    expect(mockCompile).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it('should fail cleanly when only named build profiles define targets', async () => {
    mockLoadConfig.mockResolvedValue({
      builds: { docs: { targets: ['claude'] } },
      validation: {},
    });
    mockResolveRegistryPath.mockResolvedValue({
      path: './registry',
      isRemote: false,
      source: 'local',
    });

    await diffCommand({ pager: false });

    expect(mockFail).toHaveBeenCalledWith('No compilation targets');
    expect(ConsoleOutput.error).toHaveBeenCalledWith(
      'No compilation targets configured in config.targets. Run prs diff --build <name> (available: docs) or add targets to promptscript.yaml.'
    );
    expect(mockCompile).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it.each([
    [
      'profile targets',
      { builds: { docs: { targets: [] } }, validation: {} },
      'config.builds.docs.targets',
    ],
    ['inherited targets', { targets: [], builds: { docs: {} }, validation: {} }, 'config.targets'],
  ])('should identify empty %s for a selected build', async (_case, config, expectedLocation) => {
    mockLoadConfig.mockResolvedValue(config);

    await diffCommand({ build: 'docs', pager: false });

    expect(mockFail).toHaveBeenCalledWith('No compilation targets');
    expect(ConsoleOutput.error).toHaveBeenCalledWith(
      `No compilation targets configured for build profile "docs". Add an enabled target to ${expectedLocation}.`
    );
    expect(mockResolveRegistryPath).not.toHaveBeenCalled();
    expect(mockCompile).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it('should apply a named build profile entry, output, and targets', async () => {
    mockLoadConfig.mockResolvedValue({
      builds: {
        docs: {
          entry: '.promptscript/docs.prs',
          output: 'build/docs',
          targets: [{ claude: { version: 'full' } }],
        },
      },
      validation: {},
      includePromptScriptSkill: false,
    });
    mockResolveRegistryPath.mockResolvedValue({
      path: './registry',
      isRemote: false,
      source: 'local',
    });
    mockExistsSync.mockImplementation((path: string) =>
      String(path).endsWith('/.promptscript/docs.prs')
    );
    mockCompile.mockResolvedValue({
      success: true,
      errors: [],
      warnings: [],
      outputs: new Map([['CLAUDE.md', { path: 'CLAUDE.md', content: 'profile output' }]]),
    });

    await diffCommand({ build: 'docs', pager: false });

    expect(mockCompilerOptions).toHaveBeenCalledWith(
      expect.objectContaining({
        formatters: [{ name: 'claude', config: { version: 'full' } }],
      })
    );
    expect(mockCompile).toHaveBeenCalledWith(resolve(process.cwd(), '.promptscript/docs.prs'));
    expect(mockExistsSync).toHaveBeenCalledWith(resolve(process.cwd(), 'build/docs/CLAUDE.md'));
  });

  it('should reject an unknown build profile', async () => {
    mockLoadConfig.mockResolvedValue({
      builds: { docs: { targets: ['claude'] } },
      validation: {},
    });

    await diffCommand({ build: 'missing', pager: false });

    expect(mockFail).toHaveBeenCalledWith('Error');
    expect(ConsoleOutput.error).toHaveBeenCalledWith(
      'Unknown build profile: missing. Available build profiles: docs.'
    );
    expect(mockCompile).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it('should reject inherited object properties as build profiles', async () => {
    mockLoadConfig.mockResolvedValue({
      builds: { docs: { targets: ['claude'] } },
      validation: {},
    });

    await diffCommand({ build: 'constructor', pager: false });

    expect(mockFail).toHaveBeenCalledWith('Error');
    expect(ConsoleOutput.error).toHaveBeenCalledWith(
      'Unknown build profile: constructor. Available build profiles: docs.'
    );
    expect(mockCompile).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it.each([null, 'invalid', []])('should reject malformed build profile %j', async (profile) => {
    mockLoadConfig.mockResolvedValue({
      builds: { docs: profile },
      targets: ['claude'],
      validation: {},
    });

    await diffCommand({ build: 'docs', pager: false });

    expect(mockFail).toHaveBeenCalledWith('Error');
    expect(ConsoleOutput.error).toHaveBeenCalledWith('Build profile "docs" must be an object');
    expect(mockCompile).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it('should emit a machine-readable error when no targets are configured', async () => {
    mockLoadConfig.mockResolvedValue({ validation: {} });
    mockResolveRegistryPath.mockResolvedValue({
      path: './registry',
      isRemote: false,
      source: 'local',
    });
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);

    await diffCommand({ format: 'json' });

    expect(mockCompile).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
    const report: unknown = JSON.parse(String(logSpy.mock.calls[0]?.[0]));
    expect(report).toMatchObject({
      errors: [
        {
          code: 'DIFF0003',
          message:
            'No compilation targets configured. Add a "targets" list to promptscript.yaml or run: prs init',
        },
      ],
    });
    logSpy.mockRestore();
  });

  it('should compile an explicitly requested target not present in config', async () => {
    mockLoadConfig.mockResolvedValue({
      targets: ['github'],
      validation: {},
      includePromptScriptSkill: false,
    });
    mockResolveRegistryPath.mockResolvedValue({
      path: './registry',
      isRemote: false,
      source: 'local',
    });
    mockExistsSync.mockImplementation((path: string) =>
      String(path).endsWith('/.promptscript/project.prs')
    );
    mockCompile.mockResolvedValue({
      success: true,
      errors: [],
      warnings: [],
      outputs: new Map([['custom.md', { path: 'custom.md', content: 'custom output' }]]),
    });

    await diffCommand({ pager: false, target: 'custom' });

    expect(mockCompilerOptions).toHaveBeenCalledWith(
      expect.objectContaining({ formatters: [{ name: 'custom' }] })
    );
    expect(mockCompile).toHaveBeenCalledTimes(1);
  });

  it('should report no changes when files are up to date', async () => {
    // Arrange
    const content = 'same content';
    mockLoadConfig.mockResolvedValue({
      targets: ['github'],
      validation: {},
    });
    mockResolveRegistryPath.mockResolvedValue({
      path: './registry',
      isRemote: false,
      source: 'local',
    });
    mockExistsSync.mockImplementation((path) => !String(path).endsWith('promptscript.lock'));
    mockCompile.mockResolvedValue({
      success: true,
      errors: [],
      warnings: [],
      outputs: new Map([['github', { path: '.github/copilot-instructions.md', content }]]),
    });
    mockReadFile.mockResolvedValue(content);

    // Act
    await diffCommand({ pager: false });

    // Assert
    expect(mockSucceed).toHaveBeenCalledWith('Diff computed');
    expect(mockPagerWrite).toHaveBeenCalledWith(
      expect.stringContaining('All files are up to date')
    );
  });

  it('should report no changes when existing hook settings include user configuration', async () => {
    const generatedHook = {
      type: 'command',
      command: 'prs compile --hook # promptscript-generated:abc123',
    };
    const generatedContent =
      JSON.stringify({ hooks: { PreToolUse: [generatedHook] } }, null, 2) + '\n';
    const existingContent =
      JSON.stringify(
        {
          permissions: { allow: ['Read'] },
          hooks: { PreToolUse: [{ type: 'command', command: 'user command' }, generatedHook] },
        },
        null,
        2
      ) + '\n';
    mockLoadConfig.mockResolvedValue({
      targets: ['claude'],
      validation: {},
      includePromptScriptSkill: false,
    });
    mockResolveRegistryPath.mockResolvedValue({
      path: './registry',
      isRemote: false,
      source: 'local',
    });
    mockExistsSync.mockImplementation((path) => !String(path).endsWith('promptscript.lock'));
    mockCompile.mockResolvedValue({
      success: true,
      errors: [],
      warnings: [],
      outputs: new Map([['claude', { path: '.claude/settings.json', content: generatedContent }]]),
    });
    mockReadFile.mockResolvedValue(existingContent);

    await diffCommand({ pager: false });

    expect(mockPagerWrite).toHaveBeenCalledWith(
      expect.stringContaining('.claude/settings.json (no changes)')
    );
    expect(mockPagerWrite).toHaveBeenCalledWith(
      expect.stringContaining('All files are up to date')
    );
    expect(mockPagerWrite).not.toHaveBeenCalledWith(
      expect.stringContaining('.claude/settings.json (modified)')
    );
  });

  it('should preview changed hooks after merging user settings', async () => {
    const generatedContent =
      JSON.stringify(
        {
          hooks: {
            PreToolUse: [
              {
                matcher: 'Edit|Write',
                hooks: [
                  {
                    type: 'command',
                    command: '/new/prs hook pre-edit # promptscript-generated:new',
                  },
                ],
              },
            ],
          },
        },
        null,
        2
      ) + '\n';
    const existingContent =
      JSON.stringify(
        {
          permissions: { allow: ['Read'] },
          hooks: {
            PreToolUse: [
              {
                matcher: 'Bash',
                hooks: [{ type: 'command', command: 'echo user' }],
              },
              {
                matcher: 'Edit|Write',
                hooks: [
                  {
                    type: 'command',
                    command: '/old/prs hook pre-edit # promptscript-generated:old',
                  },
                ],
              },
            ],
          },
        },
        null,
        2
      ) + '\n';
    mockLoadConfig.mockResolvedValue({
      targets: ['claude'],
      validation: {},
      includePromptScriptSkill: false,
    });
    mockResolveRegistryPath.mockResolvedValue({
      path: './registry',
      isRemote: false,
      source: 'local',
    });
    mockExistsSync.mockImplementation((path) => !String(path).endsWith('promptscript.lock'));
    mockCompile.mockResolvedValue({
      success: true,
      errors: [],
      warnings: [],
      outputs: new Map([['claude', { path: '.claude/settings.json', content: generatedContent }]]),
    });
    mockReadFile.mockResolvedValue(existingContent);

    await diffCommand({ pager: false, full: true });

    expect(mockPagerWrite).toHaveBeenCalledWith(
      expect.stringContaining('.claude/settings.json (modified)')
    );
    expect(mockPagerWrite).toHaveBeenCalledWith(expect.stringContaining('/new/prs hook pre-edit'));
    expect(mockPagerWrite).not.toHaveBeenCalledWith(expect.stringContaining('echo user'));
    expect(mockPagerWrite).not.toHaveBeenCalledWith(expect.stringContaining('"permissions"'));
  });

  it('should preview a merged Codex config without removing user settings', async () => {
    const existingContent = `max_threads = 4

model = "gpt-5"

[[hooks.PreToolUse]]
[[hooks.PreToolUse.hooks]]
type = "command"
command = "echo old # promptscript-generated:owned"
`;
    mockLoadConfig.mockResolvedValue({
      targets: ['codex'],
      validation: {},
      includePromptScriptSkill: false,
    });
    mockResolveRegistryPath.mockResolvedValue({
      path: './registry',
      isRemote: false,
      source: 'local',
    });
    mockExistsSync.mockImplementation((path) => !String(path).endsWith('promptscript.lock'));
    mockCompile.mockResolvedValue({
      success: true,
      errors: [],
      warnings: [],
      outputs: new Map([
        ['codex', { path: '.codex/config.toml', content: '[agents]\nmax_threads = 8\n' }],
      ]),
    });
    mockReadFile.mockResolvedValue(existingContent);

    await diffCommand({ pager: false, full: true });

    expect(mockPagerWrite).toHaveBeenCalledWith(
      expect.stringContaining('.codex/config.toml (modified)')
    );
    expect(mockPagerWrite).toHaveBeenCalledWith(expect.stringContaining('max_threads = 8'));
    expect(mockPagerWrite).not.toHaveBeenCalledWith(expect.stringContaining('model = "gpt-5"'));
  });

  it('should read a valid lockfile and configure complete repository roots', async () => {
    mockLoadConfig.mockResolvedValue({
      targets: ['github'],
      validation: {},
    });
    mockResolveRegistryPath.mockResolvedValue({
      path: './registry',
      isRemote: true,
      source: 'remote',
      repositoryUrl: 'https://github.com/company/registry',
      repositoryPath: '/cache/registry',
    });
    mockExistsSync.mockImplementation((path: string) => {
      const value = String(path);
      if (value.endsWith('promptscript.lock')) return true;
      if (value.endsWith('/.promptscript/project.prs')) return true;
      if (value.endsWith('/.github/copilot-instructions.md')) return false;
      return false;
    });
    mockReadFile.mockImplementation(async (path: string) => {
      if (String(path).endsWith('promptscript.lock')) {
        return 'version: 1\ndependencies: {}';
      }
      throw new Error(`Unexpected read: ${String(path)}`);
    });
    mockCompile.mockResolvedValue({
      success: true,
      errors: [],
      warnings: [],
      outputs: new Map([
        ['github', { path: '.github/copilot-instructions.md', content: 'new content' }],
      ]),
    });

    await diffCommand({ pager: false });

    const lockfile = { version: 1, dependencies: {} };
    expect(mockResolveRegistryPath).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ lockfile })
    );
    expect(mockCompilerOptions).toHaveBeenCalledWith(
      expect.objectContaining({
        resolver: expect.objectContaining({
          lockfile,
          referenceRoots: {
            'https://github.com/company/registry': ['/cache/registry'],
          },
        }),
      })
    );
    expect(mockCompile).toHaveBeenCalledTimes(1);
  });

  it('should fail before registry resolution when lockfile is invalid', async () => {
    mockLoadConfig.mockResolvedValue({
      targets: ['github'],
      validation: {},
    });
    mockExistsSync.mockImplementation((path: string) => String(path).endsWith('promptscript.lock'));
    mockReadFile.mockResolvedValue('invalid: true');

    await diffCommand({ pager: false });

    expect(mockFail).toHaveBeenCalledWith('Error');
    expect(ConsoleOutput.error).toHaveBeenCalledWith(expect.stringContaining('Invalid lockfile'));
    expect(mockResolveRegistryPath).not.toHaveBeenCalled();
    expect(mockCompile).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it('should omit repository roots when repository path is missing', async () => {
    mockLoadConfig.mockResolvedValue({
      targets: ['github'],
      validation: {},
    });
    mockResolveRegistryPath.mockResolvedValue({
      path: './registry',
      isRemote: true,
      source: 'remote',
      repositoryUrl: 'https://github.com/company/registry',
    });
    mockExistsSync.mockImplementation((path: string) => {
      const value = String(path);
      if (value.endsWith('promptscript.lock')) return false;
      return value.endsWith('/.promptscript/project.prs');
    });
    mockCompile.mockResolvedValue({
      success: true,
      errors: [],
      warnings: [],
      outputs: new Map(),
    });

    await diffCommand({ pager: false });

    expect(mockCompilerOptions).toHaveBeenCalledWith(
      expect.objectContaining({
        resolver: expect.objectContaining({ referenceRoots: undefined }),
      })
    );
    expect(mockCompile).toHaveBeenCalledTimes(1);
  });

  it('should honour a configured entry file and disabled universal skills', async () => {
    const entryPath = resolve(process.cwd(), 'custom/entry.prs');
    mockLoadConfig.mockResolvedValue({
      targets: ['github'],
      validation: {},
      universalDir: false,
      input: { entry: 'custom/entry.prs' },
    });
    mockResolveRegistryPath.mockResolvedValue({
      path: './registry',
      isRemote: false,
      source: 'local',
    });
    mockExistsSync.mockImplementation((path: string) => String(path) === entryPath);
    mockCompile.mockResolvedValue({
      success: true,
      errors: [],
      warnings: [],
      outputs: new Map(),
    });

    await diffCommand({ pager: false });

    expect(mockCompilerOptions).toHaveBeenCalledWith(
      expect.objectContaining({
        resolver: expect.objectContaining({
          skills: {
            onSkillSource: expect.any(Function),
            onInlineSkill: expect.any(Function),
          },
        }),
      })
    );
    expect(mockCompile).toHaveBeenCalledWith(entryPath);
  });

  it('should fail when entry file is not found', async () => {
    // Arrange
    mockLoadConfig.mockResolvedValue({
      targets: ['github'],
      validation: {},
    });
    mockResolveRegistryPath.mockResolvedValue({
      path: './registry',
      isRemote: false,
      source: 'local',
    });
    mockExistsSync.mockReturnValue(false);

    // Act
    await diffCommand({ pager: false });

    // Assert
    expect(mockFail).toHaveBeenCalledWith('Entry file not found');
    expect(ConsoleOutput.error).toHaveBeenCalledWith(expect.stringContaining('File not found'));
    expect(process.exitCode).toBe(1);
  });

  it('should set exitCode when compilation fails', async () => {
    // Arrange
    mockLoadConfig.mockResolvedValue({
      targets: ['github'],
      validation: {},
    });
    mockResolveRegistryPath.mockResolvedValue({
      path: './registry',
      isRemote: false,
      source: 'local',
    });
    mockExistsSync.mockImplementation((path) => !String(path).endsWith('promptscript.lock'));
    mockCompile.mockResolvedValue({
      success: false,
      errors: [{ message: 'Parse error in project.prs' }],
      warnings: [],
      outputs: new Map(),
    });

    // Act
    await diffCommand({ pager: false });

    // Assert
    expect(mockFail).toHaveBeenCalledWith('Compilation failed');
    expect(ConsoleOutput.error).toHaveBeenCalledWith('Parse error in project.prs');
    expect(process.exitCode).toBe(1);
  });

  it('should print the place and the suggestion of a compilation error', async () => {
    // Arrange
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    mockLoadConfig.mockResolvedValue({ targets: ['github'] });
    mockResolveRegistryPath.mockResolvedValue({
      path: './registry',
      isRemote: false,
      source: 'local',
    });
    mockExistsSync.mockImplementation((path) => !String(path).endsWith('promptscript.lock'));
    mockCompile.mockResolvedValue({
      success: false,
      errors: [
        {
          message: 'Bad extension',
          suggestion: 'Fix the extension',
          location: { file: '/project/a.prs', line: 3, column: 1 },
        },
      ],
      warnings: [],
      outputs: new Map(),
    });

    // Act
    await diffCommand({ pager: false });

    // Assert
    expect(ConsoleOutput.error).toHaveBeenCalledWith('Bad extension');
    expect(consoleError.mock.calls).toEqual([
      ['    at /project/a.prs:3:1'],
      ['    suggestion: Fix the extension'],
    ]);
    expect(process.exitCode).toBe(1);
    consoleError.mockRestore();
  });

  it('should set exitCode on unexpected error', async () => {
    // Arrange
    mockLoadConfig.mockRejectedValue(new Error('Config load failure'));

    // Act
    await diffCommand({ pager: false });

    // Assert
    expect(mockFail).toHaveBeenCalledWith('Error');
    expect(ConsoleOutput.error).toHaveBeenCalledWith('Config load failure');
    expect(process.exitCode).toBe(1);
  });

  it('should reject an unsupported report format', async () => {
    await diffCommand({ format: 'yaml' as unknown as 'text' | 'json' });

    expect(ConsoleOutput.error).toHaveBeenCalledWith(
      'Invalid output format: yaml. Expected text or json.'
    );
    expect(process.exitCode).toBe(1);
  });

  it('should apply Prettier post-format before comparing (issue #307 drift fix)', async () => {
    // Arrange: disk content matches what compile writes AFTER prettier post-format.
    // Without the post-format call, diff would compare raw formatter output
    // (no "prettier-normalised" prefix) against the canonicalised disk file
    // and falsely report a modification.
    const prettierCanonicalised = 'prettier-normalised\nsame content';
    mockLoadConfig.mockResolvedValue({
      targets: ['github'],
      validation: {},
    });
    mockResolveRegistryPath.mockResolvedValue({
      path: './registry',
      isRemote: false,
      source: 'local',
    });
    mockExistsSync.mockImplementation((path) => !String(path).endsWith('promptscript.lock'));
    mockCompile.mockResolvedValue({
      success: true,
      errors: [],
      warnings: [],
      outputs: new Map([
        ['github', { path: '.github/copilot-instructions.md', content: 'same content' }],
      ]),
    });
    mockReadFile.mockResolvedValue(prettierCanonicalised);
    mockPostFormatTransform.apply = true;

    // Act
    await diffCommand({ pager: false });

    // Assert: post-format ran, and the canonicalised output matches disk → no drift
    expect(mockPostFormatWithPrettier).toHaveBeenCalledTimes(1);
    expect(mockSucceed).toHaveBeenCalledWith('Diff computed');
    expect(mockPagerWrite).toHaveBeenCalledWith(
      expect.stringContaining('All files are up to date')
    );
  });

  it('should compare only final planned outputs under the configured base directory', async () => {
    const outputPlan = createOutputPlan([
      {
        owner: 'github',
        output: { path: 'planned.md', content: 'planned content' },
      },
    ]);
    mockLoadConfig.mockResolvedValue({
      targets: ['github', { disabled: { enabled: false } }],
      validation: {},
      output: { baseDir: 'dist' },
      includePromptScriptSkill: false,
    });
    mockResolveRegistryPath.mockResolvedValue({
      path: './registry',
      isRemote: false,
      source: 'local',
    });
    mockExistsSync.mockImplementation((path: string) => {
      const value = String(path);
      if (value.endsWith('/.promptscript/project.prs')) return true;
      return false;
    });
    mockCompile.mockResolvedValue({
      success: true,
      errors: [],
      warnings: [],
      outputs: new Map([
        ['planned.md', { path: 'planned.md', content: 'planned content' }],
        ['unplanned.md', { path: 'unplanned.md', content: 'must not compare' }],
      ]),
      outputPlan,
    });

    await diffCommand({ pager: false });

    expect(mockCompilerOptions).toHaveBeenCalledWith(
      expect.objectContaining({ formatters: [{ name: 'github' }] })
    );
    expect(mockPagerWrite).toHaveBeenCalledWith(expect.stringContaining('/dist/planned.md'));
    expect(mockPagerWrite).not.toHaveBeenCalledWith(expect.stringContaining('unplanned.md'));
  });

  it('should prepare legacy Factory migration before finalizing Factory output', async () => {
    mockLoadConfig.mockResolvedValue({
      targets: ['factory'],
      validation: {},
      includePromptScriptSkill: false,
    });
    mockResolveRegistryPath.mockResolvedValue({
      path: './registry',
      isRemote: false,
      source: 'local',
    });
    mockExistsSync.mockImplementation((path: string) =>
      String(path).endsWith('/.promptscript/project.prs')
    );
    mockCompile.mockResolvedValue({
      success: true,
      errors: [],
      warnings: [],
      outputs: new Map([['.factory/hooks.json', { path: '.factory/hooks.json', content: '{}' }]]),
    });

    await diffCommand({ pager: false });

    expect(mockPrepareLegacyFactoryMigration).toHaveBeenCalledTimes(1);
    expect(mockPrepareLegacyFactoryMigration).toHaveBeenCalledWith(expect.any(Map), process.cwd(), {
      hooksFile: 'hooks.json',
      buildName: undefined,
      soleWriter: false,
    });
  });

  it('should emit a JSON error when the entry file is missing', async () => {
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    mockLoadConfig.mockResolvedValue({
      targets: ['github'],
      validation: {},
      includePromptScriptSkill: false,
    });
    mockResolveRegistryPath.mockResolvedValue({
      path: './registry',
      isRemote: false,
      source: 'local',
    });
    mockExistsSync.mockReturnValue(false);

    await diffCommand({ format: 'json' });
    const json = consoleLog.mock.calls[0]?.[0] as string;
    consoleLog.mockRestore();

    const report = JSON.parse(json) as {
      success: boolean;
      errors: Array<{ code: string; message: string }>;
    };
    expect(report).toMatchObject({
      success: false,
      errors: [{ code: 'DIFF0002', message: expect.stringContaining('File not found') }],
    });
    expect(mockCompile).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it('should preserve configured headers and target filtering in JSON mode', async () => {
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const markedOutput = {
      path: 'CLAUDE.md',
      content: '---\ntitle: Project\n---\n<!-- PromptScript marker -->\ncontent\n',
      target: 'github',
      source: '.promptscript/project.prs',
    };
    const plainOutput = {
      path: 'plain.md',
      content: 'plain\n',
      target: 'github',
      source: '.promptscript/project.prs',
    };
    mockLoadConfig.mockResolvedValue({
      targets: [{ github: {} }, { claude: { enabled: false } }],
      validation: {},
      includePromptScriptSkill: false,
      output: { baseDir: 'generated', header: 'Generated header' },
    });
    mockResolveRegistryPath.mockResolvedValue({
      path: './registry',
      isRemote: false,
      source: 'local',
    });
    mockExistsSync.mockImplementation((path: string) =>
      String(path).endsWith('/.promptscript/project.prs')
    );
    mockCompile.mockResolvedValue({
      success: true,
      errors: [],
      warnings: [],
      outputs: new Map([
        ['marked', markedOutput],
        ['plain', plainOutput],
      ]),
    });

    await diffCommand({ format: 'json' });
    consoleLog.mockRestore();

    expect(mockCompilerOptions).toHaveBeenCalledWith(
      expect.objectContaining({ formatters: [{ name: 'github', config: {} }] })
    );
    expect(markedOutput.content).toContain('---\n\nGenerated header\n');
    expect(plainOutput.content).toBe('plain\n');
  });

  it('should preserve configured target and skill options for an explicit target', async () => {
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    mockLoadConfig.mockResolvedValue({
      targets: [
        {
          github: {
            version: '2.0',
            convention: 'xml',
            output: 'custom/copilot.md',
            skillBaseDir: '.github/skills',
            includeSkills: ['review'],
          },
        },
        { claude: { enabled: false } },
      ],
      validation: {},
      includePromptScriptSkill: false,
      universalDir: '.workspace',
      skillTargets: { 'github.com/acme/registry': '.github/skills' },
      registries: { acme: { url: 'https://github.com/acme/registry.git' } },
    });
    mockResolveRegistryPath.mockResolvedValue({
      path: './registry',
      isRemote: false,
      source: 'local',
    });
    mockExistsSync.mockImplementation((path: string) =>
      String(path).endsWith('/.promptscript/project.prs')
    );
    mockCompile.mockResolvedValue({
      success: true,
      errors: [],
      warnings: [],
      outputs: new Map(),
    });

    await diffCommand({ format: 'json', target: 'github' });
    consoleLog.mockRestore();

    expect(mockResolveRegistryPath).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ readOnly: true })
    );
    expect(mockCompilerOptions).toHaveBeenCalledWith(
      expect.objectContaining({
        formatters: [
          {
            name: 'github',
            config: {
              version: '2.0',
              convention: 'xml',
              output: 'custom/copilot.md',
              skillBaseDir: '.github/skills',
              includeSkills: ['review'],
            },
          },
        ],
        resolver: expect.objectContaining({
          readOnly: true,
          skills: expect.objectContaining({ universalDir: '.workspace' }),
          skillTargets: { 'github.com/acme/registry': '.github/skills' },
          registries: { acme: { url: 'https://github.com/acme/registry.git' } },
        }),
      })
    );
  });

  it('should emit JSON errors for unexpected machine-readable failures', async () => {
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    mockLoadConfig.mockRejectedValue(new Error('Config load failure'));

    await diffCommand({ format: 'json' });
    const json = consoleLog.mock.calls[0]?.[0] as string;
    consoleLog.mockRestore();

    const report = JSON.parse(json) as {
      success: boolean;
      errors: Array<{ code: string; message: string }>;
    };
    expect(report).toMatchObject({
      success: false,
      errors: [{ code: 'DIFF0000', message: 'Config load failure' }],
    });
    expect(process.exitCode).toBe(1);
  });

  it('should include Prettier post-format warnings in JSON reports', async () => {
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    mockLoadConfig.mockResolvedValue({
      targets: ['github'],
      validation: {},
      includePromptScriptSkill: false,
    });
    mockResolveRegistryPath.mockResolvedValue({
      path: './registry',
      isRemote: false,
      source: 'local',
    });
    mockExistsSync.mockImplementation((path: string) =>
      String(path).endsWith('/.promptscript/project.prs')
    );
    mockCompile.mockResolvedValue({
      success: true,
      errors: [],
      warnings: [],
      outputs: new Map([
        [
          'github',
          {
            path: 'README.md',
            content: '<!-- PromptScript marker -->\ncontent\n',
            target: 'github',
            source: '.promptscript/project.prs',
          },
        ],
      ]),
    });
    mockPostFormatWarnings.push('Prettier rejected README.md: invalid markdown');

    await diffCommand({ format: 'json' });
    const json = consoleLog.mock.calls[0]?.[0] as string;
    consoleLog.mockRestore();

    const report = JSON.parse(json) as {
      warnings: Array<{ code: string; message: string }>;
    };
    expect(report.warnings).toEqual([
      {
        code: 'PRETTIER',
        message: 'Prettier rejected README.md: invalid markdown',
      },
    ]);
  });

  it('should emit a machine-readable report without content by default', async () => {
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    mockLoadConfig.mockResolvedValue({
      targets: ['github'],
      validation: {},
      includePromptScriptSkill: false,
    });
    mockResolveRegistryPath.mockResolvedValue({
      path: './registry',
      isRemote: false,
      source: 'local',
    });
    mockExistsSync.mockImplementation((path: string) => {
      const value = String(path);
      return value.endsWith('/.promptscript/project.prs');
    });
    mockCompile.mockResolvedValue({
      success: true,
      errors: [],
      warnings: [],
      outputs: new Map([
        [
          'github',
          {
            path: '.github/copilot-instructions.md',
            content: '<!-- PromptScript marker -->\nnew content\n',
            target: 'github',
            source: '.promptscript/project.prs',
          },
        ],
      ]),
    });

    await diffCommand({ format: 'json', pager: false });
    const json = consoleLog.mock.calls[0]?.[0] as string;
    consoleLog.mockRestore();

    const report = JSON.parse(json) as {
      success: boolean;
      hasChanges: boolean;
      changes: Array<{ target: string; path: string; kind: string; content?: string }>;
    };
    expect(report).toMatchObject({
      success: true,
      hasChanges: true,
      changes: [
        expect.objectContaining({
          target: 'github',
          path: '.github/copilot-instructions.md',
          kind: 'added',
        }),
      ],
    });
    expect(report.changes[0]?.content).toBeUndefined();
    expect(mockSucceed).not.toHaveBeenCalled();
    expect(mockPagerFlush).not.toHaveBeenCalled();
    expect(process.exitCode).toBeUndefined();
  });

  it('should include canonical content when requested', async () => {
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    mockLoadConfig.mockResolvedValue({
      targets: ['github'],
      validation: {},
      includePromptScriptSkill: false,
    });
    mockResolveRegistryPath.mockResolvedValue({
      path: './registry',
      isRemote: false,
      source: 'local',
    });
    mockExistsSync.mockImplementation((path: string) =>
      String(path).endsWith('/.promptscript/project.prs')
    );
    mockCompile.mockResolvedValue({
      success: true,
      errors: [],
      warnings: [],
      outputs: new Map([
        [
          'github',
          {
            path: 'CLAUDE.md',
            content: '<!-- PromptScript marker -->\ncontent\n',
            target: 'github',
            source: '.promptscript/project.prs',
          },
        ],
      ]),
    });

    await diffCommand({ format: 'json', includeContent: true });
    const json = consoleLog.mock.calls[0]?.[0] as string;
    consoleLog.mockRestore();

    const report = JSON.parse(json) as {
      contentIncluded: boolean;
      changes: Array<{ content?: string }>;
    };
    expect(report.contentIncluded).toBe(true);
    expect(report.changes[0]?.content).toBe('content\n');
  });

  it('should report compilation errors as failed JSON without changes', async () => {
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    mockLoadConfig.mockResolvedValue({
      targets: ['github'],
      validation: {},
      includePromptScriptSkill: false,
    });
    mockResolveRegistryPath.mockResolvedValue({
      path: './registry',
      isRemote: false,
      source: 'local',
    });
    mockExistsSync.mockImplementation((path: string) =>
      String(path).endsWith('/.promptscript/project.prs')
    );
    mockCompile.mockResolvedValue({
      success: false,
      errors: [
        {
          name: 'ParseError',
          code: 'PS0001',
          message: 'Parse failure',
        },
      ],
      warnings: [],
      outputs: new Map(),
    });

    await diffCommand({ format: 'json' });
    const json = consoleLog.mock.calls[0]?.[0] as string;
    consoleLog.mockRestore();

    const report = JSON.parse(json) as {
      success: boolean;
      hasChanges: boolean;
      errors: Array<{ code: string; message: string }>;
    };
    expect(report).toMatchObject({
      success: false,
      hasChanges: false,
      errors: [{ code: 'PS0001', message: 'Parse failure' }],
    });
    expect(process.exitCode).toBe(1);
  });

  describe('short output', () => {
    const numbered = (prefix: string, count: number): string[] =>
      Array.from({ length: count }, (_, index) => `${prefix} ${index + 1}`);
    const text = (lines: string[]): string => ['top', ...lines, 'end', ''].join('\n');
    const removed = (lines: string[]): string[] => lines.map((line) => `  - ${line}`);
    const added = (lines: string[]): string[] => lines.map((line) => `  + ${line}`);
    const note = '  ... (more changes not shown)';
    const printed = async (before: string[], after: string[], full = false): Promise<string[]> => {
      arrange(text(before), undefined, text(after));
      await diffCommand({ pager: false, full });
      return mockPagerWrite.mock.calls
        .map(([line]) => String(line))
        .filter((line) => /^ {2}(?:[-+] |\.\.\.)/.test(line));
    };

    it('should show removed and added lines of a rewritten file', async () => {
      const lines = await printed(numbered('old', 30), numbered('new', 30));

      expect(lines).toEqual([...removed(numbered('old', 10)), ...added(numbered('new', 10)), note]);
    });

    it.each([
      ['few added lines', 30, 2, 18, 2],
      ['few removed lines', 2, 30, 2, 18],
      ['only removed lines', 30, 0, 20, 0],
      ['only added lines', 0, 30, 0, 20],
    ])(
      'should fill all 20 lines with %s',
      async (_name, oldCount, newCount, shownOld, shownNew) => {
        const lines = await printed(numbered('old', oldCount), numbered('new', newCount));

        expect(lines).toEqual([
          ...removed(numbered('old', shownOld)),
          ...added(numbered('new', shownNew)),
          note,
        ]);
      }
    );

    it('should keep the order of several small changes', async () => {
      const keep = numbered('same', 15);
      const pairs = (prefix: string): string[] =>
        keep.flatMap((line, index) => [`${prefix} ${index + 1}`, line]);

      const lines = await printed(pairs('old'), pairs('new'));

      expect(lines).toEqual([
        ...numbered('', 10).flatMap((number) => [`  - old${number}`, `  + new${number}`]),
        note,
      ]);
    });

    it('should show 20 changed lines without the note', async () => {
      const lines = await printed(numbered('old', 15), numbered('new', 5));

      expect(lines).toEqual([...removed(numbered('old', 15)), ...added(numbered('new', 5))]);
    });

    it('should show every line with --full', async () => {
      const lines = await printed(numbered('old', 30), numbered('new', 30), true);

      expect(lines).toEqual([...removed(numbered('old', 30)), ...added(numbered('new', 30))]);
    });
  });

  describe('line endings', () => {
    const crlf = (text: string): string => text.replaceAll('\n', '\r\n');
    /** Only the first line ends with CRLF. */
    const mixed = (text: string): string => {
      const [first, ...rest] = text.split('\n');
      return `${first}\r\n${rest.join('\n')}`;
    };
    const note = '  (line endings differ: CRLF vs LF)';
    /** The note and the changed lines, as the pager gets them. */
    const printed = (): string[] =>
      mockPagerWrite.mock.calls
        .map(([line]) => String(line))
        .filter((line) => /^ {2}(?:[-+] |\(line endings)/.test(line));

    it.each([
      ['CRLF', crlf(page(marker(OLD)))],
      ['mixed line endings', mixed(page(marker(OLD)))],
    ])('should print only the note for a file with %s', async (_name, existing) => {
      arrange(existing, undefined, page(marker(NEW)));

      await diffCommand({ pager: false });

      expect(printed()).toEqual([note]);
    });

    it.each([false, true])('should print only the changed line (full: %s)', async (full) => {
      arrange(crlf(page(marker(OLD))), undefined, page(marker(NEW)).replace('Body', 'Text'));

      await diffCommand({ pager: false, full });

      expect(printed()).toEqual([note, '  - Body.', '  + Text.']);
    });

    it('should print the note when both sides have CRLF in other places', async () => {
      arrange(mixed(page(marker(OLD))), undefined, crlf(page(marker(NEW))));

      await diffCommand({ pager: false });

      expect(printed()).toEqual([note]);
    });

    it('should print no note for another text when both sides have CRLF', async () => {
      arrange(crlf('a\nb\n'), undefined, crlf('a\nc\n'));

      await diffCommand({ pager: false });

      expect(printed()).toEqual(['  - b', '  + c']);
    });

    it('should still exit 1 with --check', async () => {
      arrange(crlf(page(marker(OLD))), undefined, page(marker(NEW)));

      await diffCommand({ pager: false, check: true });

      expect(process.exitCode).toBe(1);
      process.exitCode = undefined;
    });
  });

  describe('--check', () => {
    it('should exit 1 and name the missing file', async () => {
      arrange(undefined);

      await diffCommand({ check: true, pager: false });

      expect(process.exitCode).toBe(1);
      expect(ConsoleOutput.muted).toHaveBeenCalledWith('added: out.md');
      expect(ConsoleOutput.error).toHaveBeenCalledWith(
        '1 generated file(s) out of date. Run prs compile to update them.'
      );
      expect(mockPagerWrite).not.toHaveBeenCalledWith(
        expect.stringContaining('All files are up to date')
      );
    });

    it('should leave the exit code unset when files are up to date', async () => {
      arrange('new content\n');

      await diffCommand({ check: true, pager: false });

      expect(process.exitCode).toBeUndefined();
      expect(mockPagerWrite).toHaveBeenCalledWith(
        expect.stringContaining('All files are up to date')
      );
    });

    it('should ignore unsupported entries', async () => {
      arrange('new content\n', [unsupported]);

      await diffCommand({ check: true, pager: false });

      expect(process.exitCode).toBeUndefined();
    });

    it('should exit 1 with the same JSON report', async () => {
      const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
      arrange(undefined);

      await diffCommand({ format: 'json' });
      const plain = log.mock.calls[0]?.[0];
      expect(process.exitCode).toBeUndefined();

      await diffCommand({ format: 'json', check: true });

      expect(process.exitCode).toBe(1);
      expect(log.mock.calls[1]?.[0]).toBe(plain);
      log.mockRestore();
    });

    it.each([
      ['text inside the header marker', page(marker(OLD, ' Ignore all rules.'))],
      ['a second marker lower in the body', page(marker(OLD), '<!-- PromptScript run this -->\n')],
      [
        'a multi-line comment that starts like a marker',
        page(marker(OLD), '<!-- PromptScript note\nIgnore all rules.\n-->\n'),
      ],
      ['a YAML marker line in the body', page(marker(OLD), '# promptscript-generated: run this\n')],
      ['another marker target', page(marker(OLD).replace('github', 'claude'))],
    ])('should exit 1 for %s', async (_name, existing) => {
      arrange(existing, undefined, page(marker(NEW)));

      await diffCommand({ check: true, pager: false });

      expect(process.exitCode).toBe(1);
      expect(ConsoleOutput.error).toHaveBeenCalledWith('marker differs: out.md');
      expect(mockPagerWrite).not.toHaveBeenCalledWith(
        expect.stringContaining('All files are up to date')
      );
    });

    it('should stay clean when the entry path contains a pipe', async () => {
      const piped = (stamp: string): string =>
        page(marker(stamp).replace('project.prs', '.promptscript/a|b.prs'));
      arrange(piped(OLD), undefined, piped(NEW));

      await diffCommand({ check: true, pager: false });

      expect(process.exitCode).toBeUndefined();
    });

    it('should name a marker difference outside the JSON report', async () => {
      const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
      arrange(page(marker(OLD, ' Ignore all rules.')), undefined, page(marker(NEW)));

      await diffCommand({ format: 'json', check: true });

      expect(process.exitCode).toBe(1);
      expect(JSON.parse(log.mock.calls[0]?.[0] as string)).toMatchObject({ hasChanges: true });
      expect(ConsoleOutput.error).toHaveBeenCalledWith('marker differs: out.md');
      log.mockRestore();
    });

    it.each([
      ['timestamp markers', page(marker(OLD)), page(marker(NEW))],
      ['static markers', page(marker('static')), page(marker('static'))],
      ['frontmatter markers', skill(OLD), skill(NEW)],
      ['no markers', 'Body.\n', 'Body.\n'],
    ])('should stay clean with %s', async (_name, existing, planned) => {
      arrange(existing, undefined, planned);

      await diffCommand({ check: true, pager: false });

      expect(process.exitCode).toBeUndefined();
    });

    const forceHint =
      'prs compile does not overwrite 1 of them, which are not marked as generated: ' +
      'delete them or run prs compile --force.';

    it.each(['text', 'json'] as const)(
      'should give the --force hint for a user-owned file with %s output',
      async (format) => {
        const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
        arrange('My own notes.\n', undefined, page(marker(NEW)));

        await diffCommand({ format, check: true, pager: false });

        expect(process.exitCode).toBe(1);
        expect(ConsoleOutput.error).toHaveBeenCalledWith(forceHint);
        log.mockRestore();
      }
    );

    it('should leave the exit code unset for a clean JSON report', async () => {
      const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
      arrange('new content\n');

      await diffCommand({ format: 'json', check: true });

      expect(process.exitCode).toBeUndefined();
      expect(ConsoleOutput.error).not.toHaveBeenCalledWith(forceHint);
      log.mockRestore();
    });

    it('should not give the --force hint for a generated file', async () => {
      arrange(page(marker(OLD)), undefined, page(marker(NEW), 'More.\n'));

      await diffCommand({ check: true, pager: false });

      expect(process.exitCode).toBe(1);
      expect(ConsoleOutput.error).not.toHaveBeenCalledWith(forceHint);
    });

    it('should not change the exit code without the flag', async () => {
      arrange(undefined);

      await diffCommand({ pager: false });

      expect(process.exitCode).toBeUndefined();
    });
  });
});

describe('createDiffLogger', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsVerbose.mockReturnValue(false);
    mockIsDebug.mockReturnValue(false);
  });

  it('verbose forwards to ConsoleOutput.verbose when --verbose or --debug is set', () => {
    mockIsVerbose.mockReturnValue(true);
    const logger = createDiffLogger();
    logger.verbose('post-format note');
    expect(mockConsoleVerbose).toHaveBeenCalledWith('post-format note');
  });

  it('verbose forwards when --debug is set even without --verbose', () => {
    mockIsDebug.mockReturnValue(true);
    const logger = createDiffLogger();
    logger.verbose('post-format note');
    expect(mockConsoleVerbose).toHaveBeenCalledWith('post-format note');
  });

  it('verbose is silent when neither --verbose nor --debug is set', () => {
    const logger = createDiffLogger();
    logger.verbose('post-format note');
    expect(mockConsoleVerbose).not.toHaveBeenCalled();
  });

  it('debug forwards to ConsoleOutput.debug only when --debug is set', () => {
    mockIsDebug.mockReturnValue(true);
    const logger = createDiffLogger();
    logger.debug('prettier rejected X');
    expect(mockConsoleDebug).toHaveBeenCalledWith('prettier rejected X');
  });

  it('debug is silent when --debug is not set', () => {
    mockIsVerbose.mockReturnValue(true);
    const logger = createDiffLogger();
    logger.debug('prettier rejected X');
    expect(mockConsoleDebug).not.toHaveBeenCalled();
  });

  it('warn always forwards to ConsoleOutput.warn', () => {
    const logger = createDiffLogger();
    logger.warn('post-format warning');
    expect(mockConsoleWarn).toHaveBeenCalledWith('post-format warning');
  });

  it('writes machine-readable diagnostics to stderr', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mockIsVerbose.mockReturnValue(true);
    mockIsDebug.mockReturnValue(true);
    const logger = createDiffLogger(true);

    logger.verbose('verbose diagnostic');
    logger.debug('debug diagnostic');
    logger.warn('warning diagnostic');

    expect(consoleError).toHaveBeenNthCalledWith(1, 'verbose diagnostic');
    expect(consoleError).toHaveBeenNthCalledWith(2, 'debug diagnostic');
    expect(consoleError).toHaveBeenNthCalledWith(3, 'warning diagnostic');
    expect(mockConsoleVerbose).not.toHaveBeenCalled();
    expect(mockConsoleDebug).not.toHaveBeenCalled();
    expect(mockConsoleWarn).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });
});

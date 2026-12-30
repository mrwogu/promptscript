import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { resolve } from 'node:path';
import type { CliServices } from '../services.js';

// Mock the compiler module - using vi.hoisted to access the mock in vi.mock
const {
  mockCompile,
  MockCompiler,
  mockWriteFile,
  mockChmod,
  mockMkdir,
  mockReadFile,
  mockExistsSync,
  mockLstatSync,
  mockIsTTY,
  mockCreateHookOutputSafely,
  mockRewriteHookOutputIfUnchanged,
  mockLoadConfig,
  mockChokidarWatch,
  mockWatcherOn,
  mockIsVerbose,
  mockIsDebug,
} = vi.hoisted(() => {
  const mockCompile = vi.fn();
  const mockWriteFile = vi.fn();
  const mockChmod = vi.fn();
  const mockMkdir = vi.fn();
  const mockReadFile = vi.fn();
  const mockExistsSync = vi.fn();
  const mockLstatSync = vi.fn();
  const mockIsTTY = vi.fn();
  const mockCreateHookOutputSafely = vi.fn();
  const mockRewriteHookOutputIfUnchanged = vi.fn();
  const mockLoadConfig = vi.fn();
  const mockWatcherOn = vi.fn().mockReturnThis();
  const mockChokidarWatch = vi.fn().mockReturnValue({
    on: mockWatcherOn,
  });
  const mockIsVerbose = vi.fn().mockReturnValue(false);
  const mockIsDebug = vi.fn().mockReturnValue(false);
  return {
    mockCompile,
    MockCompiler: class {
      compile = mockCompile;
    },
    mockWriteFile,
    mockChmod,
    mockMkdir,
    mockReadFile,
    mockExistsSync,
    mockLstatSync,
    mockIsTTY,
    mockCreateHookOutputSafely,
    mockRewriteHookOutputIfUnchanged,
    mockLoadConfig,
    mockChokidarWatch,
    mockWatcherOn,
    mockIsVerbose,
    mockIsDebug,
  };
});

vi.mock('@promptscript/compiler', () => ({
  Compiler: MockCompiler,
}));

// Mock the config loader
vi.mock('../config/loader.js', () => ({
  loadConfig: () => mockLoadConfig(),
  loadEffectiveConfig: () => mockLoadConfig(),
  findConfigFile: () => null,
  CONFIG_FILES: [
    'promptscript.yaml',
    'promptscript.yml',
    '.promptscriptrc.yaml',
    '.promptscriptrc.yml',
  ],
}));

// The manifest is written with it, and the project folder does not exist
vi.mock('../utils/write-file-atomic.js', () => ({ writeFileAtomic: vi.fn(() => true) }));

// Mock fs/promises
vi.mock('node:fs/promises', async () => ({
  writeFile: (...args: unknown[]) => mockWriteFile(...args),
  chmod: (...args: unknown[]) => mockChmod(...args),
  mkdir: (...args: unknown[]) => mockMkdir(...args),
  ...(await import('./no-manifest-fs.js')).projectWithoutManifest(mockReadFile),
}));

// Mock prettier loader
vi.mock('../prettier/loader.js', () => ({
  resolvePrettierOptions: vi.fn().mockResolvedValue({}),
}));

// Mock prettier post-format so test fixtures are written verbatim
vi.mock('../prettier/post-format.js', () => ({
  postFormatWithPrettier: vi.fn().mockResolvedValue(undefined),
}));

// Mock ora
vi.mock('ora', () => ({
  default: vi.fn().mockReturnValue({
    start: vi.fn().mockReturnThis(),
    succeed: vi.fn().mockReturnThis(),
    fail: vi.fn().mockReturnThis(),
    stop: vi.fn().mockReturnThis(),
    text: '',
  }),
}));

// Mock console output module for isVerbose and isDebug
vi.mock('../output/console.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../output/console.js')>();
  return {
    ...actual,
    isVerbose: () => mockIsVerbose(),
    isDebug: () => mockIsDebug(),
  };
});

// Mock chalk
vi.mock('chalk', () => ({
  default: {
    green: (s: string) => s,
    red: (s: string) => s,
    yellow: (s: string) => s,
    blue: (s: string) => s,
    gray: (s: string) => s,
  },
}));

// Mock fs.existsSync for the entry file check
vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('fs')>();
  return {
    ...actual,
    existsSync: (path: string) =>
      path.endsWith('promptscript.lock') ? false : mockExistsSync(path),
    readFileSync: vi.fn().mockReturnValue(''),
    lstatSync: mockLstatSync.mockImplementation(actual.lstatSync),
  };
});

// Mock pager for isTTY
vi.mock('../output/pager.js', () => ({
  isTTY: () => mockIsTTY(),
}));

vi.mock('../utils/managed-output-cleanup.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../utils/managed-output-cleanup.js')>();
  return {
    ...actual,
    createHookOutputSafely: mockCreateHookOutputSafely.mockImplementation(
      async (path: string, _outputRoot: string, content: string, mode?: number) => {
        await mockWriteFile(path, content, 'utf-8');
        if (mode !== undefined) await mockChmod(path, mode);
        return true;
      }
    ),
    rewriteHookOutputIfUnchanged: mockRewriteHookOutputIfUnchanged.mockImplementation(
      async (
        path: string,
        _outputRoot: string,
        _expectedContent: string,
        content: string,
        mode?: number
      ) => {
        await mockWriteFile(path, content, 'utf-8');
        if (mode !== undefined) await mockChmod(path, mode);
        return true;
      }
    ),
  };
});

// Mock chokidar for watch mode
vi.mock('chokidar', () => ({
  default: {
    watch: (...args: unknown[]) => mockChokidarWatch(...args),
  },
}));

// Import after mocks are set up
import { compileCommand } from '../commands/compile.js';

const PROMPTSCRIPT_MARKER = '> Auto-generated by PromptScript';
const PROMPTSCRIPT_HTML_MARKER = '<!-- PromptScript 2024-01-01T00:00:00.000Z - do not edit -->';
const PROMPTSCRIPT_YAML_MARKER = '# promptscript-generated: 2024-01-01T00:00:00.000Z';

describe('compile command - overwrite protection', () => {
  let consoleSpy: ReturnType<typeof vi.spyOn>;
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>;
  let mockPrompts: {
    input: ReturnType<typeof vi.fn>;
    confirm: ReturnType<typeof vi.fn>;
    checkbox: ReturnType<typeof vi.fn>;
    select: ReturnType<typeof vi.fn>;
  };
  let mockServices: CliServices;

  const defaultConfig = {
    targets: ['claude'],
    registry: { path: './registry' },
  };

  const createMockOutput = (path: string, content: string) => ({
    path,
    content,
    target: 'claude',
  });

  beforeEach(() => {
    vi.clearAllMocks();
    process.exitCode = undefined;
    consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    // Reset fs/promises mocks
    mockWriteFile.mockResolvedValue(undefined);
    mockMkdir.mockResolvedValue(undefined);
    mockReadFile.mockResolvedValue('');

    mockPrompts = {
      input: vi.fn().mockResolvedValue(''),
      confirm: vi.fn().mockResolvedValue(false),
      checkbox: vi.fn().mockResolvedValue([]),
      select: vi.fn().mockResolvedValue('no'),
    };

    mockServices = {
      fs: {
        existsSync: vi.fn(),
        writeFile: vi.fn(),
        mkdir: vi.fn(),
        readFile: vi.fn(),
        readdir: vi.fn(),
        readFileSync: vi.fn(),
      } as unknown as CliServices['fs'],
      prompts: mockPrompts as unknown as CliServices['prompts'],
      cwd: '/mock/project',
    };

    // Default: entry file exists, other files don't
    mockExistsSync.mockImplementation((path: string) => {
      if (path.includes('project.prs')) {
        return true;
      }
      return false;
    });

    mockLoadConfig.mockResolvedValue(defaultConfig);

    // Default: isTTY returns true (interactive mode)
    mockIsTTY.mockReturnValue(true);

    // Default: verbose and debug mode disabled
    mockIsVerbose.mockReturnValue(false);
    mockIsDebug.mockReturnValue(false);
  });

  afterEach(() => {
    consoleSpy.mockRestore();
    consoleErrorSpy.mockRestore();
  });

  describe('when a target output escapes the output directory', () => {
    it('should refuse to write anything', async () => {
      const escaping = '../outside/CLAUDE.md';
      const outputs = new Map([
        ['CLAUDE.md', createMockOutput('CLAUDE.md', 'content')],
        [escaping, createMockOutput(escaping, 'content')],
      ]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      await compileCommand({}, mockServices);

      expect(mockWriteFile).not.toHaveBeenCalled();
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('Output path must be project-relative and contained')
      );
      expect(process.exitCode).toBe(1);
    });

    it('should refuse an absolute path outside the output directory', async () => {
      const escaping = '/etc/promptscript-owned.md';
      const outputs = new Map([[escaping, createMockOutput(escaping, 'content')]]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      await compileCommand({}, mockServices);

      expect(mockWriteFile).not.toHaveBeenCalled();
      expect(process.exitCode).toBe(1);
    });

    it('should refuse an escaping path during dry-run', async () => {
      const escaping = '../outside/CLAUDE.md';
      const outputs = new Map([[escaping, createMockOutput(escaping, 'content')]]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      await compileCommand({ dryRun: true }, mockServices);

      expect(mockWriteFile).not.toHaveBeenCalled();
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('Output path must be project-relative and contained')
      );
      expect(process.exitCode).toBe(1);
    });
  });

  describe('when file does not exist', () => {
    it('should write file normally without prompting', async () => {
      const outputs = new Map([['CLAUDE.md', createMockOutput('CLAUDE.md', 'content')]]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      // File does not exist
      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        return false;
      });

      await compileCommand({}, mockServices);

      expect(mockWriteFile).toHaveBeenCalledWith(resolve('CLAUDE.md'), 'content', 'utf-8');
      expect(mockCreateHookOutputSafely).toHaveBeenCalledWith(
        resolve('CLAUDE.md'),
        process.cwd(),
        'content',
        undefined
      );
      expect(mockPrompts.select).not.toHaveBeenCalled();
    });
  });

  describe('when file exists with PromptScript marker', () => {
    it('should allow owned hook files in non-interactive mode', async () => {
      const path = '.github/hooks/promptscript.json';
      const outputs = new Map([
        [
          path,
          {
            ...createMockOutput(path, '{"version":1,"hooks":{}}'),
            mode: 0o644,
          },
        ],
      ]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });
      mockIsTTY.mockReturnValue(false);
      mockExistsSync.mockReturnValue(true);
      mockReadFile.mockResolvedValue(
        JSON.stringify({
          version: 1,
          hooks: {
            preToolUse: [
              {
                type: 'command',
                bash: 'echo old # promptscript-generated:owned',
              },
            ],
          },
        })
      );

      await compileCommand({}, mockServices);

      expect(mockChmod).toHaveBeenCalledWith(resolve(path), 0o644);
      expect(process.exitCode).toBeUndefined();
    });

    it('should overwrite silently without prompting', async () => {
      const outputs = new Map([['CLAUDE.md', createMockOutput('CLAUDE.md', 'new content')]]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      // File exists
      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        if (path.includes('CLAUDE.md')) return true;
        return false;
      });

      // File contains PromptScript marker
      mockReadFile.mockResolvedValue(`# Some header\n${PROMPTSCRIPT_MARKER}\n\nOld content`);

      await compileCommand({}, mockServices);

      expect(mockWriteFile).toHaveBeenCalledWith(resolve('CLAUDE.md'), 'new content', 'utf-8');
      expect(mockRewriteHookOutputIfUnchanged).toHaveBeenCalledWith(
        resolve('CLAUDE.md'),
        process.cwd(),
        expect.stringContaining(PROMPTSCRIPT_MARKER),
        'new content',
        undefined
      );
      expect(mockPrompts.select).not.toHaveBeenCalled();
    });

    it('should report a guarded rewrite failure for a regular output', async () => {
      const outputs = new Map([['CLAUDE.md', createMockOutput('CLAUDE.md', 'new content')]]);
      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });
      mockExistsSync.mockReturnValue(true);
      mockReadFile.mockResolvedValue(`# Header\n${PROMPTSCRIPT_MARKER}\n\nOld content`);
      mockRewriteHookOutputIfUnchanged.mockResolvedValueOnce(false);

      await compileCommand({}, mockServices);

      expect(process.exitCode).toBe(1);
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('changed or became unsafe while PromptScript was writing it')
      );
    });

    it('should report a guarded rewrite failure for a hook output', async () => {
      const path = '.github/hooks/promptscript.json';
      const outputs = new Map([[path, createMockOutput(path, '{"version":1,"hooks":{}}')]]);
      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });
      mockExistsSync.mockReturnValue(true);
      mockReadFile.mockResolvedValue(
        JSON.stringify({
          version: 1,
          hooks: {
            preToolUse: [
              {
                type: 'command',
                bash: 'echo old # promptscript-generated:owned',
              },
            ],
          },
        })
      );
      mockRewriteHookOutputIfUnchanged.mockResolvedValueOnce(false);

      await compileCommand({}, mockServices);

      expect(process.exitCode).toBe(1);
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('changed while PromptScript was writing hooks')
      );
    });

    // Windows has no executable bit, so compile never updates the mode there.
    it.skipIf(process.platform === 'win32')(
      'should report a guarded mode update failure for unchanged output',
      async () => {
        const outputs = new Map([
          [
            'script.sh',
            {
              ...createMockOutput('script.sh', 'same content'),
              mode: 0o755,
            },
          ],
        ]);
        mockCompile.mockResolvedValue({
          success: true,
          outputs,
          stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
          warnings: [],
          errors: [],
        });
        mockExistsSync.mockReturnValue(true);
        mockReadFile.mockResolvedValue('same content');
        const realLstat = mockLstatSync.getMockImplementation()!;
        mockLstatSync.mockImplementation((path: string, options?: object) =>
          // Only the mode check asks for a missing file without an error.
          options && path.endsWith('script.sh')
            ? { isFile: () => true, isSymbolicLink: () => false, mode: 0o100644 }
            : realLstat(path, options)
        );
        mockRewriteHookOutputIfUnchanged.mockResolvedValueOnce(false);

        await compileCommand({}, mockServices);

        expect(process.exitCode).toBe(1);
        expect(consoleErrorSpy).toHaveBeenCalledWith(
          expect.stringContaining(
            'changed or became unsafe while PromptScript was updating its mode'
          )
        );
        mockLstatSync.mockImplementation(realLstat);
      }
    );

    it('should overwrite a fully owned generated hook file', async () => {
      const path = '.github/hooks/promptscript.json';
      const outputs = new Map([[path, createMockOutput(path, '{"version":1,"hooks":{}}')]]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });
      mockExistsSync.mockReturnValue(true);
      mockReadFile.mockResolvedValue(
        JSON.stringify({
          version: 1,
          hooks: {
            preToolUse: [
              {
                type: 'command',
                bash: 'echo old # promptscript-generated:owned',
                powershell: "& 'echo' 'old' # promptscript-generated:owned",
              },
            ],
          },
        })
      );

      await compileCommand({}, mockServices);

      expect(mockWriteFile).toHaveBeenCalledWith(
        resolve(path),
        '{"version":1,"hooks":{}}',
        'utf-8'
      );
      expect(mockPrompts.select).not.toHaveBeenCalled();
    });

    it('should preserve unmanaged commands while replacing owned hooks', async () => {
      const path = '.github/hooks/promptscript.json';
      const outputs = new Map([[path, createMockOutput(path, '{"version":1,"hooks":{}}')]]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });
      mockExistsSync.mockReturnValue(true);
      mockReadFile.mockResolvedValue(
        JSON.stringify({
          version: 1,
          hooks: {
            preToolUse: [
              {
                type: 'command',
                bash: 'echo old # promptscript-generated:owned',
              },
              {
                type: 'command',
                bash: 'echo user-owned',
              },
            ],
          },
        })
      );
      await compileCommand({}, mockServices);

      expect(mockPrompts.select).not.toHaveBeenCalled();
      const written = mockWriteFile.mock.calls[0]?.[1] as string;
      expect(JSON.parse(written)).toEqual({
        version: 1,
        hooks: {
          preToolUse: [
            {
              type: 'command',
              bash: 'echo user-owned',
            },
          ],
        },
      });
    });

    it('should merge user-owned hook files in non-interactive mode', async () => {
      const path = '.github/hooks/promptscript.json';
      const generated = JSON.stringify({
        version: 1,
        hooks: {
          preToolUse: [{ type: 'command', bash: 'echo generated' }],
        },
      });
      const outputs = new Map([[path, createMockOutput(path, generated)]]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });
      mockIsTTY.mockReturnValue(false);
      mockExistsSync.mockReturnValue(true);
      mockReadFile.mockResolvedValue(
        JSON.stringify({
          version: 1,
          hooks: {
            preToolUse: [{ type: 'command', bash: 'echo user-owned' }],
          },
        })
      );

      await compileCommand({}, mockServices);

      expect(process.exitCode).toBeUndefined();
      expect(consoleErrorSpy).not.toHaveBeenCalledWith(
        expect.stringContaining('Cannot overwrite files not generated by PromptScript')
      );
      const written = mockWriteFile.mock.calls[0]?.[1] as string;
      expect(JSON.parse(written)).toEqual({
        version: 1,
        hooks: {
          preToolUse: [
            { type: 'command', bash: 'echo user-owned' },
            { type: 'command', bash: 'echo generated' },
          ],
        },
      });
    });

    it('should say what to do with a hand-written Codex config.toml', async () => {
      const path = '.codex/config.toml';
      const outputs = new Map([[path, createMockOutput(path, '[mcp_servers.s]\n')]]);
      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });
      mockExistsSync.mockReturnValue(true);
      mockReadFile.mockResolvedValue('model = "x"\n# promptscript-generated: quoted\n');

      mockIsTTY.mockReturnValue(false);

      await compileCommand({}, mockServices);

      expect(process.exitCode).toBe(1);
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('Move your settings to ~/.codex/config.toml')
      );
      expect(mockRewriteHookOutputIfUnchanged).not.toHaveBeenCalled();
    });

    it('should say what Codex reads when it asks about config.toml', async () => {
      const path = '.codex/config.toml';
      const outputs = new Map([[path, createMockOutput(path, '[mcp_servers.s]\n')]]);
      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });
      mockExistsSync.mockReturnValue(true);
      mockReadFile.mockResolvedValue('model = "x"\n');
      mockIsTTY.mockReturnValue(true);
      mockPrompts.select.mockResolvedValue('no');

      await compileCommand({}, mockServices);

      expect(mockPrompts.select).toHaveBeenCalledWith(
        expect.objectContaining({ message: expect.stringContaining('answer No to keep it') })
      );
      expect(mockRewriteHookOutputIfUnchanged).not.toHaveBeenCalled();
    });

    it.each([
      [
        'owned',
        `[[hooks.PreToolUse]]
[[hooks.PreToolUse.hooks]]
type = "command"
command = "echo old # promptscript-generated:owned"
`,
      ],
      [
        'unmarked pre-1.16',
        `[[hooks.post_tool_use]]
id = "fmt"
command = ["pnpm", "format"]
matcher = "Edit"
`,
      ],
    ])('should migrate %s Codex TOML hooks without a prompt', async (_name, hooks) => {
      const path = '.codex/config.toml';
      const outputs = new Map([[path, createMockOutput(path, '[agents]\nmax_threads = 8\n')]]);
      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: {
          totalTime: 100,
          resolveTime: 50,
          validateTime: 25,
          formatTime: 25,
        },
        warnings: [],
        errors: [],
      });
      mockExistsSync.mockReturnValue(true);
      mockReadFile.mockResolvedValue(`max_threads = 8
model = "gpt-5"

${hooks}`);

      await compileCommand({}, mockServices);

      expect(mockPrompts.select).not.toHaveBeenCalled();
      expect(mockWriteFile).toHaveBeenCalledWith(
        resolve(path),
        'model = "gpt-5"\n\n[agents]\nmax_threads = 8 # set by PromptScript\n',
        'utf-8'
      );
    });

    it('should replace empty Codex config after removing owned hooks', async () => {
      const path = '.codex/config.toml';
      const outputs = new Map([[path, createMockOutput(path, '[agents]\nmax_threads = 8\n')]]);
      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: {
          totalTime: 100,
          resolveTime: 50,
          validateTime: 25,
          formatTime: 25,
        },
        warnings: [],
        errors: [],
      });
      mockIsTTY.mockReturnValue(false);
      mockExistsSync.mockReturnValue(true);
      mockReadFile.mockResolvedValue(`[[hooks.PreToolUse]]
[[hooks.PreToolUse.hooks]]
type = "command"
command = "echo old # promptscript-generated:owned"
`);

      await compileCommand({}, mockServices);

      expect(process.exitCode).toBeUndefined();
      expect(mockPrompts.select).not.toHaveBeenCalled();
      expect(mockWriteFile).toHaveBeenCalledWith(
        resolve(path),
        '[agents]\nmax_threads = 8\n',
        'utf-8'
      );
    });
  });

  describe('when file exists without PromptScript marker', () => {
    beforeEach(() => {
      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        if (path.includes('CLAUDE.md')) return true;
        return false;
      });

      // File does NOT contain PromptScript marker
      mockReadFile.mockResolvedValue('# My custom rules\n\nCustom content');
    });

    describe('in interactive mode', () => {
      beforeEach(() => {
        mockIsTTY.mockReturnValue(true);
      });

      it('should prompt user and skip file when user selects no', async () => {
        const outputs = new Map([['CLAUDE.md', createMockOutput('CLAUDE.md', 'new content')]]);

        mockCompile.mockResolvedValue({
          success: true,
          outputs,
          stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
          warnings: [],
          errors: [],
        });

        mockPrompts.select.mockResolvedValue('no');

        await compileCommand({}, mockServices);

        expect(mockPrompts.select).toHaveBeenCalledTimes(1);
        expect(mockWriteFile).not.toHaveBeenCalled();
        // Should show skipped message
        expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('⊘'));
      });

      it('should prompt user and overwrite file when user selects yes', async () => {
        const outputs = new Map([['CLAUDE.md', createMockOutput('CLAUDE.md', 'new content')]]);

        mockCompile.mockResolvedValue({
          success: true,
          outputs,
          stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
          warnings: [],
          errors: [],
        });

        mockPrompts.select.mockResolvedValue('yes');

        await compileCommand({}, mockServices);

        expect(mockPrompts.select).toHaveBeenCalledTimes(1);
        expect(mockWriteFile).toHaveBeenCalledWith(resolve('CLAUDE.md'), 'new content', 'utf-8');
      });

      it('should overwrite all remaining files when user selects all', async () => {
        const outputs = new Map([
          ['CLAUDE.md', createMockOutput('CLAUDE.md', 'content1')],
          ['AGENTS.md', createMockOutput('AGENTS.md', 'content2')],
          ['rules.md', createMockOutput('rules.md', 'content3')],
        ]);

        mockCompile.mockResolvedValue({
          success: true,
          outputs,
          stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
          warnings: [],
          errors: [],
        });

        // All files exist without marker
        mockExistsSync.mockImplementation((path: string) => {
          if (path.includes('project.prs')) return true;
          return true; // All output files exist
        });

        // First prompt: select 'all'
        mockPrompts.select.mockResolvedValue('all');

        await compileCommand({}, mockServices);

        // Should only prompt once (for the first file)
        expect(mockPrompts.select).toHaveBeenCalledTimes(1);
        // All files should be written
        expect(mockWriteFile).toHaveBeenCalledTimes(3);
      });

      it('should handle mixed responses (yes, no, all)', async () => {
        const outputs = new Map([
          ['file1.md', createMockOutput('file1.md', 'content1')],
          ['file2.md', createMockOutput('file2.md', 'content2')],
          ['file3.md', createMockOutput('file3.md', 'content3')],
        ]);

        mockCompile.mockResolvedValue({
          success: true,
          outputs,
          stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
          warnings: [],
          errors: [],
        });

        mockExistsSync.mockImplementation((path: string) => {
          if (path.includes('project.prs')) return true;
          return true;
        });

        // First: yes, Second: no
        mockPrompts.select
          .mockResolvedValueOnce('yes')
          .mockResolvedValueOnce('no')
          .mockResolvedValueOnce('yes');

        await compileCommand({}, mockServices);

        expect(mockPrompts.select).toHaveBeenCalledTimes(3);
        expect(mockWriteFile).toHaveBeenCalledTimes(2); // Only 2 files written
      });
    });

    describe('in non-interactive mode', () => {
      beforeEach(() => {
        mockIsTTY.mockReturnValue(false);
      });

      it('should fail with error listing conflicts', async () => {
        const outputs = new Map([
          ['CLAUDE.md', createMockOutput('CLAUDE.md', 'new content')],
          ['AGENTS.md', createMockOutput('AGENTS.md', 'other content')],
        ]);

        mockCompile.mockResolvedValue({
          success: true,
          outputs,
          stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
          warnings: [],
          errors: [],
        });

        mockExistsSync.mockImplementation((path: string) => {
          if (path.includes('project.prs')) return true;
          return true; // All files exist
        });

        await compileCommand({}, mockServices);

        expect(process.exitCode).toBe(1);
        expect(consoleErrorSpy).toHaveBeenCalledWith(
          expect.stringContaining('Cannot overwrite files not generated by PromptScript')
        );
        expect(mockPrompts.select).not.toHaveBeenCalled();
      });

      it('should not write any file when a later output conflicts', async () => {
        // Arrange: the first output would be written, the second is user-owned
        const outputs = new Map([
          ['NEW.md', createMockOutput('NEW.md', 'new content')],
          ['CLAUDE.md', createMockOutput('CLAUDE.md', 'other content')],
        ]);

        mockCompile.mockResolvedValue({
          success: true,
          outputs,
          stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
          warnings: [],
          errors: [],
        });

        mockExistsSync.mockImplementation((path: string) => {
          if (path.includes('project.prs')) return true;
          if (path.includes('CLAUDE.md')) return true;
          return false; // NEW.md does not exist yet
        });

        // Act
        await compileCommand({}, mockServices);

        // Assert: pre-flight refusal prevents even the conflict-free write
        expect(process.exitCode).toBe(1);
        expect(consoleErrorSpy).toHaveBeenCalledWith(
          expect.stringContaining('Cannot overwrite files not generated by PromptScript')
        );
        expect(mockWriteFile).not.toHaveBeenCalled();
        expect(mockPrompts.select).not.toHaveBeenCalled();
      });

      it('should explain a config.toml which changes during the run', async () => {
        const path = '.codex/config.toml';
        mockCompile.mockResolvedValue({
          success: true,
          outputs: new Map([[path, createMockOutput(path, 'a = 1\n')]]),
          stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
          warnings: [],
          errors: [],
        });
        mockExistsSync.mockReturnValue(true);
        // The check before the writes sees the file as planned, the write loop does not
        let reads = 0;
        mockReadFile.mockImplementation((file: string) =>
          Promise.resolve(file.endsWith('config.toml') && ++reads > 1 ? 'b = 2\n' : 'a = 1\n')
        );

        await compileCommand({}, mockServices);

        expect(process.exitCode).toBe(1);
        expect(consoleErrorSpy).toHaveBeenCalledWith(
          expect.stringContaining('would not write now: b.')
        );
        expect(mockWriteFile).not.toHaveBeenCalled();
      });

      it.each([
        { name: 'only unprovable files', paths: ['.mcp.json'], what: 'these files' },
        { name: 'mixed files', paths: ['CLAUDE.md', '.mcp.json'], what: 'these files' },
        {
          name: 'no unprovable file',
          paths: ['CLAUDE.md'],
          what: 'files not generated by PromptScript',
        },
      ])('should head the refusal of $name', async ({ paths, what }) => {
        mockCompile.mockResolvedValue({
          success: true,
          outputs: new Map(paths.map((path) => [path, createMockOutput(path, 'new')])),
          stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
          warnings: [],
          errors: [],
        });
        mockExistsSync.mockReturnValue(true);
        mockReadFile.mockResolvedValue('{}');

        await compileCommand({}, mockServices);

        expect(consoleErrorSpy).toHaveBeenCalledWith(
          expect.stringContaining(`Cannot overwrite ${what} in non-interactive mode:`)
        );
      });

      it('should give no JSON advice for a hook file', async () => {
        const path = '.claude/settings.json';
        mockCompile.mockResolvedValue({
          success: true,
          outputs: new Map([[path, createMockOutput(path, '{}')]]),
          stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
          warnings: [],
          errors: [],
        });
        mockExistsSync.mockReturnValue(true);
        mockReadFile.mockResolvedValue('// mine\n{ "permissions": {} }');

        await compileCommand({}, mockServices);

        expect(process.exitCode).toBe(1);
        expect(consoleErrorSpy).not.toHaveBeenCalledWith(
          expect.stringContaining('JSON files cannot carry a marker')
        );
      });

      it('should name only the JSON files which the advice means', async () => {
        // The advice is for a project which turned the manifest off
        mockLoadConfig.mockResolvedValue({ ...defaultConfig, output: { manifest: false } });
        const paths = ['.claude/settings.json', '.mcp.json'];
        mockCompile.mockResolvedValue({
          success: true,
          outputs: new Map(paths.map((path) => [path, createMockOutput(path, '{}')])),
          stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
          warnings: [],
          errors: [],
        });
        mockExistsSync.mockReturnValue(true);
        mockReadFile.mockResolvedValue('// mine\n{ "a": 1 }');

        await compileCommand({}, mockServices);

        const note = consoleErrorSpy.mock.calls
          .flat()
          .join('\n')
          .split('JSON files cannot carry a marker')[1]!;
        expect(note).toContain('.mcp.json');
        expect(note).not.toContain('settings.json');
      });

      it('should ask about a JSON file without saying who did not write it', async () => {
        // The advice is for a project which turned the manifest off
        mockLoadConfig.mockResolvedValue({ ...defaultConfig, output: { manifest: false } });
        mockIsTTY.mockReturnValue(true);
        mockCompile.mockResolvedValue({
          success: true,
          outputs: new Map([['.mcp.json', createMockOutput('.mcp.json', 'new')]]),
          stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
          warnings: [],
          errors: [],
        });
        mockExistsSync.mockReturnValue(true);
        mockReadFile.mockResolvedValue('{}');
        mockPrompts.select.mockResolvedValue('no');

        await compileCommand({}, mockServices);

        expect(mockPrompts.select).toHaveBeenCalledWith(
          expect.objectContaining({
            message: expect.stringContaining('PromptScript cannot tell if it generated this file'),
          })
        );
      });

      it('should name the cause for a JSON file which changes during the run', async () => {
        // The advice is for a project which turned the manifest off
        mockLoadConfig.mockResolvedValue({ ...defaultConfig, output: { manifest: false } });
        const outputs = new Map([['.mcp.json', createMockOutput('.mcp.json', 'new')]]);
        mockCompile.mockResolvedValue({
          success: true,
          outputs,
          stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
          warnings: [],
          errors: [],
        });
        mockExistsSync.mockReturnValue(true);
        // The check before the writes sees the file as planned, the write loop does not
        let reads = 0;
        mockReadFile.mockImplementation((path: string) =>
          Promise.resolve(path.endsWith('.mcp.json') && ++reads > 1 ? '{}' : 'new')
        );

        await compileCommand({}, mockServices);

        expect(process.exitCode).toBe(1);
        expect(consoleErrorSpy).toHaveBeenCalledWith(
          expect.stringContaining('JSON files cannot carry a marker')
        );
        expect(mockWriteFile).not.toHaveBeenCalled();
      });

      it('should keep a foreign JSON file which appears while an earlier output is written', async () => {
        // Outputs are written in the order of their paths
        const earlier = '.claude/rules/first.md';
        const earlierPath = resolve(earlier);
        const mcpPath = resolve('.mcp.json');
        const foreign = '{ "mcpServers": { "mine": {} } }';
        const disk = new Map<string, string>();
        mockCompile.mockResolvedValue({
          success: true,
          outputs: new Map([
            [earlier, createMockOutput(earlier, 'new content')],
            ['.mcp.json', createMockOutput('.mcp.json', '{ "mcpServers": {} }')],
          ]),
          stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
          warnings: [],
          errors: [],
        });
        mockExistsSync.mockImplementation(
          (path: string) => path.includes('project.prs') || disk.has(path)
        );
        mockReadFile.mockImplementation((path: string) => Promise.resolve(disk.get(path) ?? ''));
        mockWriteFile.mockImplementation((path: string, content: string) => {
          disk.set(path, content);
          // The check before the writes has passed, another program is faster than the loop
          if (path === earlierPath) disk.set(mcpPath, foreign);
          return Promise.resolve();
        });

        await compileCommand({}, mockServices);

        expect(disk.get(earlierPath)).toBe('new content');
        expect(disk.get(mcpPath)).toBe(foreign);
        expect(consoleErrorSpy).toHaveBeenCalledWith(
          expect.stringContaining(
            `Cannot overwrite these files in non-interactive mode:\n  - ${mcpPath}`
          )
        );
        expect(mockPrompts.select).not.toHaveBeenCalled();
        expect(process.exitCode).toBe(1);
      });
    });

    describe('with --force flag', () => {
      it('should overwrite without prompting', async () => {
        const outputs = new Map([['CLAUDE.md', createMockOutput('CLAUDE.md', 'new content')]]);

        mockCompile.mockResolvedValue({
          success: true,
          outputs,
          stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
          warnings: [],
          errors: [],
        });

        await compileCommand({ force: true }, mockServices);

        expect(mockPrompts.select).not.toHaveBeenCalled();
        expect(mockWriteFile).toHaveBeenCalledWith(resolve('CLAUDE.md'), 'new content', 'utf-8');
      });

      it('should work in non-interactive mode with --force', async () => {
        mockIsTTY.mockReturnValue(false);

        const outputs = new Map([['CLAUDE.md', createMockOutput('CLAUDE.md', 'new content')]]);

        mockCompile.mockResolvedValue({
          success: true,
          outputs,
          stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
          warnings: [],
          errors: [],
        });

        await compileCommand({ force: true }, mockServices);

        expect(mockWriteFile).toHaveBeenCalled();
        expect(process.exitCode).toBeUndefined();
      });

      it('should honor output.overwrite from configuration', async () => {
        mockIsTTY.mockReturnValue(false);
        mockLoadConfig.mockResolvedValue({
          ...defaultConfig,
          output: { overwrite: true },
        });
        mockExistsSync.mockImplementation(
          (path: string) => path.includes('project.prs') || path.endsWith('CLAUDE.md')
        );
        mockReadFile.mockResolvedValue('user content');
        mockCompile.mockResolvedValue({
          success: true,
          outputs: new Map([['CLAUDE.md', createMockOutput('CLAUDE.md', 'generated content')]]),
          stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
          warnings: [],
          errors: [],
        });

        await compileCommand({}, mockServices);

        expect(mockWriteFile).toHaveBeenCalledWith(
          resolve('CLAUDE.md'),
          'generated content',
          'utf-8'
        );
        expect(process.exitCode).toBeUndefined();
      });
    });
  });

  it('should report when a hook output cannot be created safely', async () => {
    const path = '.github/hooks/promptscript.json';
    const outputs = new Map([[path, createMockOutput(path, '{"version":1,"hooks":{}}')]]);

    mockCompile.mockResolvedValue({
      success: true,
      outputs,
      stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
      warnings: [],
      errors: [],
    });
    mockExistsSync.mockImplementation((value: string) => value.includes('project.prs'));
    mockCreateHookOutputSafely.mockImplementationOnce(async () => false);

    await compileCommand({}, mockServices);

    expect(process.exitCode).toBe(1);
    expect(mockWriteFile).not.toHaveBeenCalled();
  });

  describe('with --dry-run flag', () => {
    it('should show what would happen for new files', async () => {
      const outputs = new Map([['CLAUDE.md', createMockOutput('CLAUDE.md', 'content')]]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        return false;
      });

      await compileCommand({ dryRun: true }, mockServices);

      expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('Would write:'));
      expect(mockWriteFile).not.toHaveBeenCalled();
      expect(mockPrompts.select).not.toHaveBeenCalled();
    });

    it('should show overwrite for PromptScript-generated files', async () => {
      const outputs = new Map([['CLAUDE.md', createMockOutput('CLAUDE.md', 'content')]]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        if (path.includes('CLAUDE.md')) return true;
        return false;
      });

      mockReadFile.mockResolvedValue(`${PROMPTSCRIPT_MARKER}\ncontent`);

      await compileCommand({ dryRun: true }, mockServices);

      expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('Would overwrite:'));
      expect(mockWriteFile).not.toHaveBeenCalled();
    });

    it('should show conflict warning for non-PromptScript files', async () => {
      const outputs = new Map([['CLAUDE.md', createMockOutput('CLAUDE.md', 'content')]]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        if (path.includes('CLAUDE.md')) return true;
        return false;
      });

      mockReadFile.mockResolvedValue('# Custom rules');

      await compileCommand({ dryRun: true }, mockServices);

      expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('Would conflict:'));
      expect(mockWriteFile).not.toHaveBeenCalled();
      expect(mockPrompts.select).not.toHaveBeenCalled();
    });
  });

  describe('user cancellation (Ctrl+C)', () => {
    it('should handle ExitPromptError gracefully', async () => {
      const outputs = new Map([['CLAUDE.md', createMockOutput('CLAUDE.md', 'content')]]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        if (path.includes('CLAUDE.md')) return true;
        return false;
      });

      mockReadFile.mockResolvedValue('# Custom rules');

      const exitPromptError = new Error('User cancelled');
      exitPromptError.name = 'ExitPromptError';
      mockPrompts.select.mockRejectedValue(exitPromptError);

      // Should not throw
      await compileCommand({}, mockServices);

      expect(mockWriteFile).not.toHaveBeenCalled();
      expect(process.exitCode).toBeUndefined();
      expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('Compilation cancelled'));
    });
  });

  describe('PromptScript marker detection', () => {
    it('should detect marker in first 10 lines', async () => {
      const outputs = new Map([['CLAUDE.md', createMockOutput('CLAUDE.md', 'content')]]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        if (path.includes('CLAUDE.md')) return true;
        return false;
      });

      // Marker on line 9 (within first 10 lines)
      const lines = Array(8).fill('# Some content');
      lines.push(PROMPTSCRIPT_MARKER);
      mockReadFile.mockResolvedValue(lines.join('\n'));

      await compileCommand({}, mockServices);

      // Should overwrite without prompt since marker is present
      expect(mockPrompts.select).not.toHaveBeenCalled();
      expect(mockWriteFile).toHaveBeenCalled();
    });

    it('should detect marker in extended YAML frontmatter (line 45)', async () => {
      const outputs = new Map([['CLAUDE.md', createMockOutput('CLAUDE.md', 'content')]]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        if (path.includes('CLAUDE.md')) return true;
        return false;
      });

      // Marker on line 45 (after long YAML frontmatter, within first 50 lines)
      const lines = Array(44).fill('# Some content');
      lines.push(PROMPTSCRIPT_MARKER);
      mockReadFile.mockResolvedValue(lines.join('\n'));

      await compileCommand({}, mockServices);

      // Should NOT prompt because marker is within first 50 lines
      expect(mockPrompts.select).not.toHaveBeenCalled();
      expect(mockWriteFile).toHaveBeenCalled();
    });

    it('should NOT detect marker after line 50', async () => {
      const outputs = new Map([['CLAUDE.md', createMockOutput('CLAUDE.md', 'content')]]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        if (path.includes('CLAUDE.md')) return true;
        return false;
      });

      // Marker on line 55 (after first 50 lines)
      const lines = Array(54).fill('# Some content');
      lines.push(PROMPTSCRIPT_MARKER);
      mockReadFile.mockResolvedValue(lines.join('\n'));

      mockPrompts.select.mockResolvedValue('no');

      await compileCommand({}, mockServices);

      // Should prompt because marker is not in first 50 lines
      expect(mockPrompts.select).toHaveBeenCalled();
    });
  });

  describe('skipped files reporting', () => {
    it('should report number of skipped files', async () => {
      const outputs = new Map([
        ['file1.md', createMockOutput('file1.md', 'content1')],
        ['file2.md', createMockOutput('file2.md', 'content2')],
      ]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        return true;
      });

      mockReadFile.mockResolvedValue('# Custom content');
      mockPrompts.select.mockResolvedValue('no');

      await compileCommand({}, mockServices);

      expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('Skipped 2 file(s)'));
    });
  });

  describe('unchanged files detection', () => {
    it('should skip writing when content is unchanged (only marker differs)', async () => {
      const newContent = `${PROMPTSCRIPT_HTML_MARKER}\n\n# Title\n\nSome content`;
      const outputs = new Map([['CLAUDE.md', createMockOutput('CLAUDE.md', newContent)]]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        if (path.includes('CLAUDE.md')) return true;
        return false;
      });

      // Existing file has different timestamp but same content
      const existingContent = `<!-- PromptScript 2023-06-15T12:00:00.000Z - do not edit -->\n\n# Title\n\nSome content`;
      mockReadFile.mockResolvedValue(existingContent);

      await compileCommand({}, mockServices);

      // Should NOT write because content is the same
      expect(mockWriteFile).not.toHaveBeenCalled();
      // Should show unchanged indicator
      expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('○'));
    });

    it('should write when content has actually changed', async () => {
      const newContent = `${PROMPTSCRIPT_HTML_MARKER}\n\n# Title\n\nUpdated content`;
      const outputs = new Map([['CLAUDE.md', createMockOutput('CLAUDE.md', newContent)]]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        if (path.includes('CLAUDE.md')) return true;
        return false;
      });

      // Existing file has different content
      const existingContent = `<!-- PromptScript 2023-06-15T12:00:00.000Z - do not edit -->\n\n# Title\n\nOriginal content`;
      mockReadFile.mockResolvedValue(existingContent);

      await compileCommand({}, mockServices);

      // Should write because content changed
      expect(mockWriteFile).toHaveBeenCalledWith(resolve('CLAUDE.md'), newContent, 'utf-8');
      // Should show success indicator
      expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('✓'));
    });

    it('should report number of unchanged files', async () => {
      const content1 = `${PROMPTSCRIPT_HTML_MARKER}\n\nContent 1`;
      const content2 = `${PROMPTSCRIPT_HTML_MARKER}\n\nContent 2`;
      const outputs = new Map([
        ['file1.md', createMockOutput('file1.md', content1)],
        ['file2.md', createMockOutput('file2.md', content2)],
      ]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        return true;
      });

      // Both files have same content but different timestamps
      mockReadFile.mockImplementation((path: string) => {
        if (path.includes('file1.md')) {
          return Promise.resolve(
            `<!-- PromptScript 2023-01-01T00:00:00.000Z - do not edit -->\n\nContent 1`
          );
        }
        return Promise.resolve(
          `<!-- PromptScript 2023-01-01T00:00:00.000Z - do not edit -->\n\nContent 2`
        );
      });

      await compileCommand({}, mockServices);

      expect(mockWriteFile).not.toHaveBeenCalled();
      expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('Unchanged 2 file(s)'));
    });

    it('should handle mix of unchanged and changed files', async () => {
      const unchangedContent = `${PROMPTSCRIPT_HTML_MARKER}\n\nUnchanged`;
      const changedContent = `${PROMPTSCRIPT_HTML_MARKER}\n\nChanged content`;
      const outputs = new Map([
        ['unchanged.md', createMockOutput('unchanged.md', unchangedContent)],
        ['changed.md', createMockOutput('changed.md', changedContent)],
      ]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        return true;
      });

      mockReadFile.mockImplementation((path: string) => {
        if (path.includes('unchanged.md')) {
          return Promise.resolve(
            `<!-- PromptScript 2023-01-01T00:00:00.000Z - do not edit -->\n\nUnchanged`
          );
        }
        return Promise.resolve(
          `<!-- PromptScript 2023-01-01T00:00:00.000Z - do not edit -->\n\nOriginal`
        );
      });

      await compileCommand({}, mockServices);

      // Only changed.md should be written
      expect(mockWriteFile).toHaveBeenCalledTimes(1);
      expect(mockWriteFile).toHaveBeenCalledWith(resolve('changed.md'), changedContent, 'utf-8');
      expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('Unchanged 1 file(s)'));
    });
  });

  describe('--force with unchanged files', () => {
    it('should not rewrite PromptScript-generated files when only the marker differs', async () => {
      const newContent = `${PROMPTSCRIPT_HTML_MARKER}\n\n# Title\n\nSame content`;
      const outputs = new Map([['CLAUDE.md', createMockOutput('CLAUDE.md', newContent)]]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        if (path.includes('CLAUDE.md')) return true;
        return false;
      });

      // Existing file has different timestamp but same body content
      const existingContent = `<!-- PromptScript 2023-06-15T12:00:00.000Z - do not edit -->\n\n# Title\n\nSame content`;
      mockReadFile.mockResolvedValue(existingContent);

      await compileCommand({ force: true }, mockServices);

      // --force skips prompts, it must not bump the marker timestamp alone
      expect(mockWriteFile).not.toHaveBeenCalled();
      expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('○'));
    });

    it('should not rewrite non-marker files when content matches', async () => {
      const resourceContent = 'import os\nprint("hello")\n';
      const outputs = new Map([
        ['skills/myskill/helper.py', createMockOutput('skills/myskill/helper.py', resourceContent)],
      ]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        if (path.includes('helper.py')) return true;
        return false;
      });

      // Identical content on disk
      mockReadFile.mockResolvedValue(resourceContent);

      await compileCommand({ force: true }, mockServices);

      // Identical content means there is nothing to write, even with --force
      expect(mockWriteFile).not.toHaveBeenCalled();
      expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('○'));
    });

    it('should report an accurate error when a hook output file cannot be read', async () => {
      // Arrange: a hook output that exists on disk but fails to read
      const path = '.github/hooks/promptscript.json';
      const outputs = new Map([[path, createMockOutput(path, '{"version":1,"hooks":{}}')]]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      mockExistsSync.mockReturnValue(true);
      mockReadFile.mockRejectedValue(new Error('Permission denied'));

      // Act
      await compileCommand({ force: true }, mockServices);

      // Assert: the failure names the unreadable file, not a mid-write race
      expect(process.exitCode).toBe(1);
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('exists but could not be read')
      );
      expect(consoleErrorSpy).not.toHaveBeenCalledWith(
        expect.stringContaining('changed while PromptScript was writing hooks')
      );
    });

    it('should still overwrite user files that differ', async () => {
      const newContent = `${PROMPTSCRIPT_HTML_MARKER}\n\n# Title\n\nGenerated content`;
      const outputs = new Map([['CLAUDE.md', createMockOutput('CLAUDE.md', newContent)]]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        if (path.includes('CLAUDE.md')) return true;
        return false;
      });

      mockReadFile.mockResolvedValue('# Hand written instructions');

      await compileCommand({ force: true }, mockServices);

      expect(mockWriteFile).toHaveBeenCalledWith(resolve('CLAUDE.md'), newContent, 'utf-8');
    });
  });

  describe('dry-run with unchanged detection', () => {
    it('should show unchanged status in dry-run mode', async () => {
      const content = `${PROMPTSCRIPT_HTML_MARKER}\n\nSame content`;
      const outputs = new Map([['CLAUDE.md', createMockOutput('CLAUDE.md', content)]]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        if (path.includes('CLAUDE.md')) return true;
        return false;
      });

      // Same content with different timestamp
      mockReadFile.mockResolvedValue(
        `<!-- PromptScript 2020-01-01T00:00:00.000Z - do not edit -->\n\nSame content`
      );

      await compileCommand({ dryRun: true }, mockServices);

      expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('Unchanged:'));
      expect(mockWriteFile).not.toHaveBeenCalled();
    });

    it('should show would overwrite in dry-run mode when content changed', async () => {
      const content = `${PROMPTSCRIPT_HTML_MARKER}\n\nNew content`;
      const outputs = new Map([['CLAUDE.md', createMockOutput('CLAUDE.md', content)]]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        if (path.includes('CLAUDE.md')) return true;
        return false;
      });

      mockReadFile.mockResolvedValue(
        `<!-- PromptScript 2020-01-01T00:00:00.000Z - do not edit -->\n\nOld content`
      );

      await compileCommand({ dryRun: true }, mockServices);

      expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('Would overwrite:'));
      expect(mockWriteFile).not.toHaveBeenCalled();
    });
  });

  describe('non-marker file unchanged detection', () => {
    it('should report unchanged when resource file content matches', async () => {
      const resourceContent = 'import os\nprint("hello")\n';
      const outputs = new Map([
        ['skills/myskill/helper.py', createMockOutput('skills/myskill/helper.py', resourceContent)],
      ]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        if (path.includes('helper.py')) return true;
        return false;
      });

      // Existing file has identical content (no PromptScript marker)
      mockReadFile.mockResolvedValue(resourceContent);

      await compileCommand({}, mockServices);

      expect(mockWriteFile).not.toHaveBeenCalled();
      expect(mockPrompts.select).not.toHaveBeenCalled();
      expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('○'));
    });

    it('should report unchanged in dry-run for non-marker files with matching content', async () => {
      const csvContent = 'a,b,c\n1,2,3\n';
      const outputs = new Map([
        ['skills/myskill/data.csv', createMockOutput('skills/myskill/data.csv', csvContent)],
      ]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        if (path.includes('data.csv')) return true;
        return false;
      });

      // Same content, no marker
      mockReadFile.mockResolvedValue(csvContent);

      await compileCommand({ dryRun: true }, mockServices);

      expect(mockWriteFile).not.toHaveBeenCalled();
      expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('Unchanged:'));
    });
  });

  describe('output directory option', () => {
    it('should write files to custom output directory', async () => {
      const outputs = new Map([['CLAUDE.md', createMockOutput('CLAUDE.md', 'content')]]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        return false;
      });

      await compileCommand({ output: '/custom/output' }, mockServices);

      expect(mockWriteFile).toHaveBeenCalledWith(
        resolve('/custom/output', 'CLAUDE.md'),
        'content',
        'utf-8'
      );
    });
  });

  describe('HTML marker detection', () => {
    it('should detect HTML comment marker format', async () => {
      const outputs = new Map([['CLAUDE.md', createMockOutput('CLAUDE.md', 'new content')]]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        if (path.includes('CLAUDE.md')) return true;
        return false;
      });

      // File contains HTML comment marker
      mockReadFile.mockResolvedValue(`# Title\n\n${PROMPTSCRIPT_HTML_MARKER}\n\nOld content`);

      await compileCommand({}, mockServices);

      // Should recognize as PromptScript-generated and not prompt
      expect(mockPrompts.select).not.toHaveBeenCalled();
    });
  });

  describe('YAML marker detection', () => {
    it('should detect YAML comment marker in frontmatter files', async () => {
      const outputs = new Map([
        [
          '.factory/skills/commit/SKILL.md',
          createMockOutput('.factory/skills/commit/SKILL.md', 'new content'),
        ],
      ]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        if (path.includes('SKILL.md')) return true;
        return false;
      });

      // File contains YAML comment marker inside frontmatter
      mockReadFile.mockResolvedValue(
        `---\n${PROMPTSCRIPT_YAML_MARKER}\nname: commit\ndescription: Create git commits\n---\n\nOld content`
      );

      await compileCommand({}, mockServices);

      // Should recognize as PromptScript-generated and not prompt
      expect(mockPrompts.select).not.toHaveBeenCalled();
    });
  });

  describe('compilation warnings', () => {
    it('should print warnings when present', async () => {
      const outputs = new Map([['CLAUDE.md', createMockOutput('CLAUDE.md', 'content')]]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [
          { ruleId: 'WARN001', message: 'Test warning 1', severity: 'warning' },
          { ruleId: 'WARN002', message: 'Test warning 2', severity: 'warning' },
        ],
        errors: [],
      });

      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        return false;
      });

      await compileCommand({}, mockServices);

      expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('Warnings (2)'));
      expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('WARN001'));
      expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('Test warning 1'));
    });

    it('should print the suggestion under a warning that has one', async () => {
      const outputs = new Map([['CLAUDE.md', createMockOutput('CLAUDE.md', 'content')]]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [
          {
            ruleId: 'PS041',
            message: 'Agent "old-reviewer": model "claude-opus-4" is retired',
            severity: 'warning',
            suggestion: 'Switch to claude-opus-5-5 (Claude Opus 5.5).',
          },
          { ruleId: 'WARN002', message: 'Warning without a suggestion', severity: 'warning' },
        ],
        errors: [],
      });

      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        return false;
      });

      await compileCommand({}, mockServices);

      const printed = consoleSpy.mock.calls.map((call: unknown[]) => String(call[0]));
      const suggestions = printed.filter((line: string) => line.includes('suggestion:'));
      expect(suggestions).toHaveLength(1);
      expect(suggestions[0]).toContain('suggestion: Switch to claude-opus-5-5 (Claude Opus 5.5).');
    });

    it('should not print warnings section when no warnings', async () => {
      const outputs = new Map([['CLAUDE.md', createMockOutput('CLAUDE.md', 'content')]]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        return false;
      });

      await compileCommand({}, mockServices);

      expect(consoleSpy).not.toHaveBeenCalledWith(expect.stringContaining('Warnings'));
    });
  });

  describe('compilation errors', () => {
    it('should print errors with location when compilation fails', async () => {
      mockCompile.mockResolvedValue({
        success: false,
        outputs: new Map(),
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [
          {
            code: 'ERR001',
            message: 'Test error',
            location: { file: 'test.prs', line: 10, column: 5 },
          },
        ],
      });

      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        return false;
      });

      await compileCommand({}, mockServices);

      expect(process.exitCode).toBe(1);
      expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining('Test error'));
      expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('at test.prs:10:5'));
    });
  });

  describe('entry file not found', () => {
    it('should exit with error when project.prs does not exist', async () => {
      mockExistsSync.mockReturnValue(false);

      await compileCommand({}, mockServices);

      expect(process.exitCode).toBe(1);
      expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining('File not found'));
      expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('prs init'));
    });

    it('should use config.input.entry when specified', async () => {
      mockLoadConfig.mockResolvedValue({
        ...defaultConfig,
        input: { entry: 'custom/entry.prs' },
      });

      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('custom/entry.prs')) return true;
        return false;
      });

      const outputs = new Map([['CLAUDE.md', createMockOutput('CLAUDE.md', 'content')]]);
      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      await compileCommand({}, mockServices);

      expect(mockCompile).toHaveBeenCalledWith(expect.stringContaining('custom/entry.prs'));
    });
  });

  describe('target and format options', () => {
    it('should use --target option when specified', async () => {
      const outputs = new Map([['CLAUDE.md', createMockOutput('CLAUDE.md', 'content')]]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        return false;
      });

      await compileCommand({ target: 'github' }, mockServices);

      expect(mockWriteFile).toHaveBeenCalled();
    });

    it('should use --format as alias for --target', async () => {
      const outputs = new Map([['CLAUDE.md', createMockOutput('CLAUDE.md', 'content')]]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        return false;
      });

      await compileCommand({ format: 'claude' }, mockServices);

      expect(mockWriteFile).toHaveBeenCalled();
    });
  });

  describe('registry option', () => {
    it('should use --registry option when specified', async () => {
      const outputs = new Map([['CLAUDE.md', createMockOutput('CLAUDE.md', 'content')]]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        return false;
      });

      await compileCommand({ registry: '/custom/registry' }, mockServices);

      expect(mockWriteFile).toHaveBeenCalled();
    });
  });

  describe('verbose and debug logging', () => {
    it('should output verbose logs when verbose mode is enabled', async () => {
      mockIsVerbose.mockReturnValue(true);
      mockIsDebug.mockReturnValue(false);

      const outputs = new Map([['CLAUDE.md', createMockOutput('CLAUDE.md', 'content')]]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        return false;
      });

      await compileCommand({}, mockServices);

      // Verbose logging is enabled via the Compiler's logger, which we mock
      // The test verifies the compilation completes successfully with verbose mode
      expect(mockWriteFile).toHaveBeenCalled();
    });

    it('should output debug logs when debug mode is enabled', async () => {
      mockIsVerbose.mockReturnValue(false);
      mockIsDebug.mockReturnValue(true);

      const outputs = new Map([['CLAUDE.md', createMockOutput('CLAUDE.md', 'content')]]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        return false;
      });

      await compileCommand({}, mockServices);

      // Debug logging is enabled via the Compiler's logger
      expect(mockWriteFile).toHaveBeenCalled();
    });
  });

  describe('target configuration parsing', () => {
    it('should parse object format targets with config', async () => {
      const outputs = new Map([['CLAUDE.md', createMockOutput('CLAUDE.md', 'content')]]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        return false;
      });

      // Use object format in config
      mockLoadConfig.mockResolvedValue({
        targets: [{ github: { convention: 'xml' } }],
        registry: { path: './registry' },
      });

      await compileCommand({}, mockServices);

      expect(mockWriteFile).toHaveBeenCalled();
    });

    it('should filter out disabled targets', async () => {
      const outputs = new Map([['CLAUDE.md', createMockOutput('CLAUDE.md', 'content')]]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        return false;
      });

      // One enabled, one disabled
      mockLoadConfig.mockResolvedValue({
        targets: [{ github: { enabled: true } }, { claude: { enabled: false } }],
        registry: { path: './registry' },
      });

      await compileCommand({}, mockServices);

      expect(mockWriteFile).toHaveBeenCalled();
    });

    it('should throw error for empty target configuration', async () => {
      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        return false;
      });

      // Empty object target
      mockLoadConfig.mockResolvedValue({
        targets: [{}],
        registry: { path: './registry' },
      });

      await compileCommand({}, mockServices);
      expect(process.exitCode).toBe(1);
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('Empty target configuration')
      );
    });
  });

  describe('isPromptScriptGenerated error handling', () => {
    it('should treat file as not generated if read fails', async () => {
      const outputs = new Map([['CLAUDE.md', createMockOutput('CLAUDE.md', 'content')]]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        if (path.includes('CLAUDE.md')) return true;
        return false;
      });

      // Simulate read error
      mockReadFile.mockRejectedValue(new Error('Permission denied'));
      mockPrompts.select.mockResolvedValue('yes');

      await compileCommand({}, mockServices);

      // Should prompt since file cannot be read (treated as not generated)
      expect(mockPrompts.select).toHaveBeenCalled();
    });
  });

  describe('watch mode', () => {
    beforeEach(() => {
      mockChokidarWatch.mockClear();
      mockWatcherOn.mockClear();
    });

    it('should start watching when --watch flag is provided', async () => {
      const outputs = new Map([['CLAUDE.md', createMockOutput('CLAUDE.md', 'content')]]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        return false;
      });

      await compileCommand({ watch: true }, mockServices);

      // Chokidar 5 watches the project directory and filters events itself.
      expect(mockChokidarWatch).toHaveBeenCalledWith(
        process.cwd(),
        expect.objectContaining({
          persistent: true,
          ignoreInitial: true,
          ignored: expect.any(Function),
        })
      );

      // Should register event handlers
      expect(mockWatcherOn).toHaveBeenCalledWith('change', expect.any(Function));
      expect(mockWatcherOn).toHaveBeenCalledWith('add', expect.any(Function));
      expect(mockWatcherOn).toHaveBeenCalledWith('unlink', expect.any(Function));
      expect(mockWatcherOn).toHaveBeenCalledWith('error', expect.any(Function));

      // Should show watching message
      expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('Watching for changes'));
    });

    it('should trigger recompilation on file change', async () => {
      const outputs = new Map([['CLAUDE.md', createMockOutput('CLAUDE.md', 'content')]]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        return false;
      });

      // Capture the change handler
      let changeHandler: ((filename: string) => void) | undefined;
      mockWatcherOn.mockImplementation((event: string, handler: (filename: string) => void) => {
        if (event === 'change') {
          changeHandler = handler;
        }
        return { on: mockWatcherOn };
      });

      await compileCommand({ watch: true }, mockServices);

      // Verify change handler was registered
      expect(changeHandler).toBeDefined();
    });

    it('should handle file add event', async () => {
      vi.useFakeTimers();
      const outputs = new Map([['CLAUDE.md', createMockOutput('CLAUDE.md', 'content')]]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        return false;
      });

      // Capture the add handler
      let addHandler: ((filename: string) => void) | undefined;
      mockWatcherOn.mockImplementation((event: string, handler: (filename: string) => void) => {
        if (event === 'add') {
          addHandler = handler;
        }
        return { on: mockWatcherOn };
      });

      await compileCommand({ watch: true }, mockServices);

      // Verify add handler was registered
      expect(addHandler).toBeDefined();

      // Trigger add event
      if (addHandler) {
        addHandler('test.prs');
        await vi.advanceTimersByTimeAsync(350);
        expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('File added'));
        expect(mockCompile).toHaveBeenCalledTimes(2);
      }
      vi.useRealTimers();
    });

    it('should handle file unlink event', async () => {
      vi.useFakeTimers();
      const outputs = new Map([['CLAUDE.md', createMockOutput('CLAUDE.md', 'content')]]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        return false;
      });

      // Capture the unlink handler
      let unlinkHandler: ((filename: string) => void) | undefined;
      mockWatcherOn.mockImplementation((event: string, handler: (filename: string) => void) => {
        if (event === 'unlink') {
          unlinkHandler = handler;
        }
        return { on: mockWatcherOn };
      });

      await compileCommand({ watch: true }, mockServices);

      // Verify unlink handler was registered and trigger it
      expect(unlinkHandler).toBeDefined();
      if (unlinkHandler) {
        unlinkHandler('test.prs');
        await vi.advanceTimersByTimeAsync(350);
        expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('File removed'));
        expect(mockCompile).toHaveBeenCalledTimes(2);
      }
      vi.useRealTimers();
    });

    it('should handle watcher error event', async () => {
      const outputs = new Map([['CLAUDE.md', createMockOutput('CLAUDE.md', 'content')]]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        return false;
      });

      // Capture the error handler
      let errorHandler: ((error: unknown) => void) | undefined;
      mockWatcherOn.mockImplementation((event: string, handler: (arg: unknown) => void) => {
        if (event === 'error') {
          errorHandler = handler;
        }
        return { on: mockWatcherOn };
      });

      await compileCommand({ watch: true }, mockServices);

      // Verify error handler was registered and trigger it
      expect(errorHandler).toBeDefined();
      if (errorHandler) {
        errorHandler(new Error('Watch error'));
        expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining('Watcher error'));
      }
    });

    it('should handle non-Error objects in watcher error event', async () => {
      const outputs = new Map([['CLAUDE.md', createMockOutput('CLAUDE.md', 'content')]]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        return false;
      });

      // Capture the error handler
      let errorHandler: ((error: unknown) => void) | undefined;
      mockWatcherOn.mockImplementation((event: string, handler: (arg: unknown) => void) => {
        if (event === 'error') {
          errorHandler = handler;
        }
        return { on: mockWatcherOn };
      });

      await compileCommand({ watch: true }, mockServices);

      // Trigger with non-Error object
      if (errorHandler) {
        errorHandler('string error');
        expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining('string error'));
      }
    });

    it('should debounce rapid file changes', async () => {
      vi.useFakeTimers();

      const outputs = new Map([['CLAUDE.md', createMockOutput('CLAUDE.md', 'content')]]);

      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      mockExistsSync.mockImplementation((path: string) => {
        if (path.includes('project.prs')) return true;
        return false;
      });

      // Capture the change handler
      let changeHandler: ((filename: string) => void) | undefined;
      mockWatcherOn.mockImplementation((event: string, handler: (filename: string) => void) => {
        if (event === 'change') {
          changeHandler = handler;
        }
        return { on: mockWatcherOn };
      });

      await compileCommand({ watch: true }, mockServices);

      // Reset compile mock to track recompilation calls
      mockCompile.mockClear();

      // Trigger multiple rapid changes
      if (changeHandler) {
        changeHandler('file1.prs');
        changeHandler('file2.prs');
        changeHandler('file3.prs');

        // Advance timer past the default debounce period.
        await vi.advanceTimersByTimeAsync(350);

        // Should show file changed message after debounce
        expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('File changed'));
        expect(mockCompile).toHaveBeenCalledTimes(1);
      }

      vi.useRealTimers();
    });

    it('should honor configured include, exclude, debounce, and clearScreen settings', async () => {
      vi.useFakeTimers();
      const clearSpy = vi.spyOn(console, 'clear').mockImplementation(() => {});
      mockLoadConfig.mockResolvedValue({
        ...defaultConfig,
        watch: {
          include: ['.promptscript/**/*.prs'],
          exclude: ['**/*.test.prs'],
          debounce: 25,
          clearScreen: false,
        },
      });
      mockCompile.mockResolvedValue({
        success: true,
        outputs: new Map(),
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      let changeHandler: ((filename: string) => void) | undefined;
      mockWatcherOn.mockImplementation((event: string, handler: (filename: string) => void) => {
        if (event === 'change') changeHandler = handler;
        return { on: mockWatcherOn };
      });

      await compileCommand({ watch: true }, mockServices);
      changeHandler?.(resolve('.promptscript/ignored.test.prs'));
      await vi.advanceTimersByTimeAsync(30);
      expect(mockCompile).toHaveBeenCalledTimes(1);

      changeHandler?.(resolve('.promptscript/project.prs'));
      await vi.advanceTimersByTimeAsync(30);
      expect(mockCompile).toHaveBeenCalledTimes(2);
      expect(clearSpy).not.toHaveBeenCalled();

      clearSpy.mockRestore();
      vi.useRealTimers();
    });

    it('should not recompile when a release file changes', async () => {
      vi.useFakeTimers();
      const clearSpy = vi.spyOn(console, 'clear').mockImplementation(() => {});
      mockCompile.mockResolvedValue({
        success: true,
        outputs: new Map(),
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });

      let changeHandler: ((filename: string) => void) | undefined;
      mockWatcherOn.mockImplementation((event: string, handler: (filename: string) => void) => {
        if (event === 'change') changeHandler = handler;
        return { on: mockWatcherOn };
      });

      await compileCommand({ watch: true }, mockServices);
      changeHandler?.(resolve('.promptscript/releases/prod.json'));
      await vi.advanceTimersByTimeAsync(400);
      expect(mockCompile).toHaveBeenCalledTimes(1);

      changeHandler?.(resolve('.promptscript/project.prs'));
      await vi.advanceTimersByTimeAsync(400);
      expect(mockCompile).toHaveBeenCalledTimes(2);

      clearSpy.mockRestore();
      vi.useRealTimers();
    });

    it('should serialize recompilation when changes arrive during a build', async () => {
      vi.useFakeTimers();
      mockLoadConfig.mockResolvedValue({
        ...defaultConfig,
        watch: { debounce: 10, clearScreen: false },
      });
      let finishRecompile: (() => void) | undefined;
      mockCompile
        .mockResolvedValueOnce({
          success: true,
          outputs: new Map(),
          stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
          warnings: [],
          errors: [],
        })
        .mockImplementationOnce(
          () =>
            new Promise((resolvePromise) => {
              finishRecompile = () =>
                resolvePromise({
                  success: true,
                  outputs: new Map(),
                  stats: {
                    totalTime: 100,
                    resolveTime: 50,
                    validateTime: 25,
                    formatTime: 25,
                  },
                  warnings: [],
                  errors: [],
                });
            })
        )
        .mockResolvedValue({
          success: true,
          outputs: new Map(),
          stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
          warnings: [],
          errors: [],
        });

      let changeHandler: ((filename: string) => void) | undefined;
      mockWatcherOn.mockImplementation((event: string, handler: (filename: string) => void) => {
        if (event === 'change') changeHandler = handler;
        return { on: mockWatcherOn };
      });

      await compileCommand({ watch: true }, mockServices);
      changeHandler?.(resolve('.promptscript/first.prs'));
      await vi.advanceTimersByTimeAsync(15);
      expect(mockCompile).toHaveBeenCalledTimes(2);

      changeHandler?.(resolve('.promptscript/second.prs'));
      await vi.advanceTimersByTimeAsync(15);
      expect(mockCompile).toHaveBeenCalledTimes(2);

      finishRecompile?.();
      await vi.runAllTimersAsync();
      expect(mockCompile).toHaveBeenCalledTimes(3);

      vi.useRealTimers();
    });
  });

  describe('--cwd option', () => {
    it('should resolve .promptscript and config from cwd directory', async () => {
      mockLoadConfig.mockReturnValue(defaultConfig);

      const outputs = new Map([['test', createMockOutput('CLAUDE.md', '# Test')]]);
      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 10, resolveTime: 5, validateTime: 3, formatTime: 2 },
        warnings: [],
        errors: [],
      });

      mockExistsSync.mockImplementation((path: string) => {
        // Config file found in the custom cwd
        if (path === resolve('/my/project', 'promptscript.yaml')) return true;
        // Entry file found in the custom cwd
        if (path === resolve('/my/project', '.promptscript', 'project.prs')) return true;
        // Output file doesn't exist yet
        return false;
      });

      await compileCommand({ cwd: '/my/project' }, mockServices);

      // Should have been called with config path from the cwd directory
      expect(mockLoadConfig).toHaveBeenCalled();
    });

    it('should use cwd as default output directory', async () => {
      mockLoadConfig.mockReturnValue(defaultConfig);

      const outputs = new Map([['test', createMockOutput('CLAUDE.md', '# Test content')]]);
      mockCompile.mockResolvedValue({
        success: true,
        outputs,
        stats: { totalTime: 10, resolveTime: 5, validateTime: 3, formatTime: 2 },
        warnings: [],
        errors: [],
      });

      mockExistsSync.mockImplementation((path: string) => {
        if (path === resolve('/custom/project', 'promptscript.yaml')) return true;
        if (path === resolve('/custom/project', '.promptscript', 'project.prs')) return true;
        return false;
      });

      await compileCommand({ cwd: '/custom/project' }, mockServices);

      // Output should be written relative to the project root (cwd), not current CWD
      expect(mockWriteFile).toHaveBeenCalledWith(
        resolve('/custom/project', 'CLAUDE.md'),
        '# Test content',
        'utf-8'
      );
    });

    it('should fail when entry file not found in cwd directory', async () => {
      mockLoadConfig.mockReturnValue(defaultConfig);

      mockExistsSync.mockImplementation((path: string) => {
        if (path === resolve('/empty/project', 'promptscript.yaml')) return true;
        // Entry file does NOT exist
        return false;
      });

      await compileCommand({ cwd: '/empty/project' }, mockServices);
      expect(process.exitCode).toBe(1);
    });

    it('should fall back to cwd when no config files found', async () => {
      // No config files found in cwd - loadConfig should still be called with undefined
      mockExistsSync.mockReturnValue(false);

      // loadConfig throws when no config file found (simulate)
      mockLoadConfig.mockImplementation(() => {
        throw new Error('Config file not found');
      });

      await compileCommand({ cwd: '/nonexistent' }, mockServices);
      expect(process.exitCode).toBe(1);
    });
  });

  describe('when another compile writes the output during this run', () => {
    const path = 'CLAUDE.md';
    const oldContent = `# Header\n${PROMPTSCRIPT_MARKER}\n\nOld content`;
    let realLstat: (path: string, options?: object) => unknown;

    beforeEach(() => {
      realLstat = mockLstatSync.getMockImplementation()!;
      mockCompile.mockResolvedValue({
        success: true,
        outputs: new Map([[path, createMockOutput(path, 'new content')]]),
        stats: { totalTime: 100, resolveTime: 50, validateTime: 25, formatTime: 25 },
        warnings: [],
        errors: [],
      });
    });

    afterEach(() => {
      mockLstatSync.mockImplementation(realLstat);
    });

    // The other run replaces the file and the guarded write of this run is refused.
    const otherRunWrites = (content: string) => async (): Promise<boolean> => {
      mockReadFile.mockResolvedValue(content);
      mockLstatSync.mockImplementation((value: string, options?: object) =>
        value === resolve(path)
          ? { isFile: () => true, isSymbolicLink: () => false, mode: 0o100644 }
          : realLstat(value, options)
      );
      return false;
    };

    it('should accept a new file which already holds the content', async () => {
      mockExistsSync.mockImplementation((value: string) => value.includes('project.prs'));
      mockCreateHookOutputSafely.mockImplementationOnce(otherRunWrites('new content'));

      await compileCommand({}, mockServices);

      expect(process.exitCode).not.toBe(1);
      expect(consoleErrorSpy).not.toHaveBeenCalled();
      expect(vi.mocked(console.log).mock.calls.flat().join('\n')).toContain(`○ ${resolve(path)}`);
    });

    it('should accept a rewritten file which already holds the content', async () => {
      mockExistsSync.mockReturnValue(true);
      mockReadFile.mockResolvedValue(oldContent);
      mockRewriteHookOutputIfUnchanged.mockImplementationOnce(otherRunWrites('new content'));

      await compileCommand({}, mockServices);

      expect(process.exitCode).not.toBe(1);
      expect(consoleErrorSpy).not.toHaveBeenCalled();
      expect(vi.mocked(console.log).mock.calls.flat().join('\n')).toContain(`○ ${resolve(path)}`);
    });

    it('should report a new file which holds other content', async () => {
      mockExistsSync.mockImplementation((value: string) => value.includes('project.prs'));
      mockCreateHookOutputSafely.mockImplementationOnce(otherRunWrites('other content'));

      await compileCommand({}, mockServices);

      expect(process.exitCode).toBe(1);
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('its output path was not safe to create')
      );
    });
  });
});

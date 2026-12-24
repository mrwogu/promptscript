import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { InspectOptions } from '../types.js';

// Mock ora
vi.mock('ora', () => ({
  default: vi.fn(() => ({
    start: vi.fn().mockReturnThis(),
    stop: vi.fn().mockReturnThis(),
    succeed: vi.fn().mockReturnThis(),
    fail: vi.fn().mockReturnThis(),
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

// Mock console
vi.spyOn(console, 'log').mockImplementation(() => {});
vi.spyOn(console, 'error').mockImplementation(() => {});
vi.spyOn(console, 'warn').mockImplementation(() => {});

// Mock config loader
const mockLoadConfig = vi.fn();
vi.mock('../config/loader', () => ({
  findConfigFile: () => 'promptscript.yaml',
  CONFIG_FILES: ['promptscript.yaml'],
  loadEffectiveConfig: (...args: unknown[]) => mockLoadConfig(...args),
}));

// Mock registry resolver
const mockResolveRegistryPath = vi.fn();
vi.mock('../utils/registry-resolver', () => ({
  resolveRegistryPath: (...args: unknown[]) => mockResolveRegistryPath(...args),
}));

// Mock Resolver
const mockResolve = vi.fn();
const mockResolverOptions = vi.fn();
vi.mock('@promptscript/resolver', () => ({
  Resolver: function MockResolver(options: unknown) {
    mockResolverOptions(options);
    return { resolve: mockResolve };
  },
}));

// Mock fs
const mockExistsSync = vi.fn();
vi.mock('node:fs', () => ({
  existsSync: (path: string) => mockExistsSync(path),
}));

const LOC = { file: '/project/test.prs', line: 1, column: 1 };

function makeResolvedAst(skillsProperties: Record<string, unknown>) {
  return {
    ast: {
      type: 'Program',
      loc: LOC,
      uses: [],
      blocks: [
        {
          type: 'Block',
          name: 'skills',
          loc: LOC,
          content: {
            type: 'ObjectContent',
            properties: skillsProperties,
            loc: LOC,
          },
        },
      ],
      extends: [],
    },
    sources: ['/project/test.prs'],
    errors: [],
  };
}

describe('commands/inspect', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.exitCode = undefined;
    mockLoadConfig.mockResolvedValue({ registries: {} });
    mockResolveRegistryPath.mockResolvedValue({ path: '/registry' });
    mockExistsSync.mockImplementation((path: string) => !path.endsWith('.lock'));
  });

  afterEach(() => {
    process.exitCode = undefined;
  });

  it('should show property-level view by default', async () => {
    mockResolve.mockResolvedValue(
      makeResolvedAst({
        'code-review': {
          description: 'Review code',
          content: { type: 'TextContent', value: 'Review instructions', loc: LOC },
          allowedTools: ['Read', 'Bash'],
        },
      })
    );

    const { inspectCommand } = await import('../commands/inspect.js');
    await inspectCommand('code-review', {} as InspectOptions);

    expect(process.exitCode).toBeUndefined();
    expect(console.log).toHaveBeenCalled();
    const output = (console.log as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0]).join('\n');
    expect(output).toContain('Skill: code-review');
    expect(output).toContain('description');
  });

  it.each([{}, { layers: true }, { format: 'json' }])(
    'should not show resolver data as a property (%o)',
    async (options) => {
      mockResolve.mockResolvedValue(
        makeResolvedAst({
          'code-review': {
            description: 'Review code',
            __rawFrontmatter: 'description: Review code',
            __resolvedRequires: [],
          },
        })
      );

      const { inspectCommand } = await import('../commands/inspect.js');
      await inspectCommand('code-review', options as InspectOptions);

      const output = vi
        .mocked(console.log)
        .mock.calls.map(([line]) => String(line))
        .join('\n');
      expect(output).toContain('description');
      expect(output).not.toContain('__');
    }
  );

  it('should take a map with the field type for a map', async () => {
    const text = { type: 'TextContent', value: 'one\ntwo', loc: LOC };
    const map = { type: 'TextContent', value: 'one', owner: 'docs' };
    mockResolve.mockResolvedValue(makeResolvedAst({ s: { content: text, custom: map } }));

    const { inspectCommand } = await import('../commands/inspect.js');
    await inspectCommand('s', {} as InspectOptions);

    const output = vi.mocked(console.log).mock.calls.join('\n');
    expect(output).toMatch(/content.*\(2 lines\)/);
    expect(output).toMatch(/custom.*\{3 keys\}/);
  });

  it('should use the defining file as the base layer', async () => {
    mockResolve.mockResolvedValue(
      makeResolvedAst({
        'code-review': {
          description: 'Overridden',
          __baseSource: '/registry/@core/skills.prs',
          __layerTrace: [
            {
              property: 'description',
              source: '/registry/@team/overlay.prs',
              strategy: 'replace',
              action: 'replaced',
            },
          ],
        },
      })
    );

    const { inspectCommand } = await import('../commands/inspect.js');
    await inspectCommand('code-review', { layers: true } as InspectOptions);

    const output = (console.log as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0]).join('\n');
    expect(output).toContain('Layer 1 -- skills.prs (base)');
    expect(output).not.toContain('__baseSource');
  });

  it('should use the file of a skill which is a text as the base layer', async () => {
    const at = (file: string) => ({ file: `/registry/@core/${file}`, line: 2, column: 1 });
    const text = { type: 'TextContent', value: 'body', loc: at('extension.prs') };
    const entry = { path: 'skills.code-review', source: at('skills.prs') };
    const { inspectCommand } = await import('../commands/inspect.js');
    for (const [entries, file] of [
      [[entry], 'skills.prs'],
      [[], 'extension.prs'],
    ] as const) {
      const result = { ...makeResolvedAst({ 'code-review': text }), provenance: { entries } };
      mockResolve.mockResolvedValue(result);

      await inspectCommand('code-review', { layers: true } as InspectOptions);

      const { calls } = vi.mocked(console.log).mock;
      expect(calls.map(([line]) => String(line)).join('\n')).toContain(`Layer 1 -- ${file} (base)`);
    }
  });

  it('should show layer-level view with --layers', async () => {
    mockResolve.mockResolvedValue(
      makeResolvedAst({
        'code-review': {
          description: 'Overridden',
          __layerTrace: [
            {
              property: 'description',
              source: '/project/overlay.prs',
              strategy: 'replace',
              action: 'replaced',
            },
          ],
        },
      })
    );

    const { inspectCommand } = await import('../commands/inspect.js');
    await inspectCommand('code-review', { layers: true } as InspectOptions);

    expect(process.exitCode).toBeUndefined();
    const output = (console.log as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0]).join('\n');
    expect(output).toContain('Layer 1');
    expect(output).toContain('Layer 2');
    expect(output).toContain('replaced');
  });

  it('should output valid JSON with --format json', async () => {
    mockResolve.mockResolvedValue(
      makeResolvedAst({
        'code-review': {
          description: 'Review code',
        },
      })
    );

    const { inspectCommand } = await import('../commands/inspect.js');
    await inspectCommand('code-review', { format: 'json' } as InspectOptions);

    expect(process.exitCode).toBeUndefined();
    const jsonCalls = (console.log as ReturnType<typeof vi.fn>).mock.calls;
    expect(jsonCalls.length).toBeGreaterThan(0);
    const parsed = JSON.parse(jsonCalls[0]![0]);
    expect(parsed.skill).toBe('code-review');
    expect(parsed.properties).toBeDefined();
  });

  it('should error when skill is not found', async () => {
    mockResolve.mockResolvedValue(
      makeResolvedAst({
        deploy: { description: 'Deploy service' },
      })
    );

    const { inspectCommand } = await import('../commands/inspect.js');
    await inspectCommand('unknown-skill', {} as InspectOptions);

    expect(process.exitCode).toBe(1);
  });

  it('should error when no @skills block exists', async () => {
    mockResolve.mockResolvedValue({
      ast: {
        type: 'Program',
        loc: LOC,
        uses: [],
        blocks: [
          {
            type: 'Block',
            name: 'identity',
            loc: LOC,
            content: { type: 'TextContent', value: 'test', loc: LOC },
          },
        ],
        extends: [],
      },
      sources: [],
      errors: [],
    });

    const { inspectCommand } = await import('../commands/inspect.js');
    await inspectCommand('any-skill', {} as InspectOptions);

    expect(process.exitCode).toBe(1);
  });

  it('should error when entry file does not exist', async () => {
    mockExistsSync.mockReturnValue(false);

    const { inspectCommand } = await import('../commands/inspect.js');
    await inspectCommand('any-skill', {} as InspectOptions);

    expect(process.exitCode).toBe(1);
  });

  it('should resolve config and entry from --cwd', async () => {
    mockLoadConfig.mockResolvedValue({
      input: { entry: 'custom/main.prs' },
      registries: {},
    });
    mockResolve.mockResolvedValue(
      makeResolvedAst({
        review: { description: 'Review code' },
      })
    );

    const { inspectCommand } = await import('../commands/inspect.js');
    await inspectCommand('review', { cwd: '/workspace' } as InspectOptions);

    expect(mockLoadConfig).toHaveBeenCalledWith('/workspace/promptscript.yaml');
    expect(mockResolve).toHaveBeenCalledWith('/workspace/custom/main.prs');
    expect(process.exitCode).toBeUndefined();
  });

  it('should error when --cwd contains no PromptScript config', async () => {
    mockExistsSync.mockReturnValue(false);

    const { inspectCommand } = await import('../commands/inspect.js');
    await inspectCommand('review', { cwd: '/workspace' } as InspectOptions);

    expect(mockLoadConfig).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it('should resolve an explicit config and remote registry path from --cwd', async () => {
    mockLoadConfig.mockResolvedValue({
      input: { entry: 'custom/main.prs' },
      registries: {},
    });
    mockResolveRegistryPath.mockResolvedValue({
      path: '/cache/remote-registry',
      isRemote: true,
    });
    mockResolve.mockResolvedValue(
      makeResolvedAst({
        review: { description: 'Review code' },
      })
    );

    const { inspectCommand } = await import('../commands/inspect.js');
    await inspectCommand('review', {
      cwd: '/workspace',
      config: 'config/custom.yaml',
    } as InspectOptions);

    expect(mockLoadConfig).toHaveBeenCalledWith('/workspace/config/custom.yaml');
    expect(mockResolverOptions).toHaveBeenCalledWith(
      expect.objectContaining({ registryPath: '/cache/remote-registry' })
    );
    expect(process.exitCode).toBeUndefined();
  });

  it('should error when resolution fails', async () => {
    mockResolve.mockResolvedValue({
      ast: null,
      sources: [],
      errors: [{ message: 'Parse error' }],
    });

    const { inspectCommand } = await import('../commands/inspect.js');
    await inspectCommand('any-skill', {} as InspectOptions);

    expect(process.exitCode).toBe(1);
  });

  it('should show sealed properties in output', async () => {
    mockResolve.mockResolvedValue(
      makeResolvedAst({
        'code-review': {
          description: 'Review',
          content: { type: 'TextContent', value: 'Instructions', loc: LOC },
          sealed: ['content'],
        },
      })
    );

    const { inspectCommand } = await import('../commands/inspect.js');
    await inspectCommand('code-review', {} as InspectOptions);

    expect(process.exitCode).toBeUndefined();
    const output = (console.log as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0]).join('\n');
    expect(output).toContain('sealed');
  });

  it('should handle skill with __layerTrace and __composedFrom metadata', async () => {
    mockResolve.mockResolvedValue(
      makeResolvedAst({
        'code-review': {
          description: 'Composed',
          __layerTrace: [
            {
              property: 'description',
              source: '/overlay.prs',
              strategy: 'replace',
              action: 'replaced',
            },
          ],
          __composedFrom: [{ name: 'phase1', source: '/phase1.prs' }],
        },
      })
    );

    const { inspectCommand } = await import('../commands/inspect.js');
    await inspectCommand('code-review', { format: 'json' } as InspectOptions);

    const parsed = JSON.parse((console.log as ReturnType<typeof vi.fn>).mock.calls[0]![0]);
    expect(parsed.layers).toHaveLength(1);
    expect(parsed.composedFrom).not.toBeNull();
  });
});

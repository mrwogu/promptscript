import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { CodexFormatter } from '../formatters/codex.js';
import type { Program, Value } from '@promptscript/core';
import { createAstBuilders } from './ast-builders.js';

const { createAgentsProgram } = createAstBuilders('test.prs');

function createLoc() {
  return { file: 'test.prs', line: 1, column: 0 };
}

function createProgramWithAgent(): Program {
  return {
    type: 'Program',
    blocks: [
      {
        type: 'Block',
        name: 'identity',
        content: {
          type: 'TextContent',
          value: 'You are a test assistant.',
          loc: createLoc(),
        },
        loc: createLoc(),
      },
      {
        type: 'Block',
        name: 'agents',
        content: {
          type: 'ObjectContent',
          properties: {
            reviewer: {
              description: 'Review changed code',
              content: {
                type: 'TextContent',
                value: 'Review correctness and security.',
                loc: createLoc(),
              },
              reasoningEffort: 'high',
              sandboxMode: 'read-only',
              nicknameCandidates: ['reviewer', 'auditor'],
            } as Record<string, Value>,
          },
          loc: createLoc(),
        },
        loc: createLoc(),
      },
    ],
    uses: [],
    extends: [],
    loc: createLoc(),
  };
}

describe('CodexFormatter', () => {
  let formatter: CodexFormatter;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2024-01-01T00:00:00Z'));
    formatter = new CodexFormatter();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('metadata', () => {
    it('should have name codex', () => {
      expect(formatter.name).toBe('codex');
    });

    it('should have outputPath AGENTS.md', () => {
      expect(formatter.outputPath).toBe('AGENTS.md');
    });

    it('should report .agents/skills as skill base path', () => {
      expect(formatter.getSkillBasePath()).toBe('.agents/skills');
    });

    it('should report SKILL.md as skill file name', () => {
      expect(formatter.getSkillFileName()).toBe('SKILL.md');
    });

    it('should support simple, multifile, and full versions', () => {
      const versions = CodexFormatter.getSupportedVersions();
      expect(versions['simple']).toBeDefined();
      expect(versions['multifile']).toBeDefined();
      expect(versions['full']).toBeDefined();
    });
  });

  describe('simple version', () => {
    it('should emit AGENTS.md as the primary file', () => {
      const result = formatter.format(createProgramWithAgent(), { version: 'simple' });
      expect(result.path).toBe('AGENTS.md');
    });

    it('should not emit additional files in simple mode', () => {
      const result = formatter.format(createProgramWithAgent(), { version: 'simple' });
      expect(result.additionalFiles ?? []).toHaveLength(0);
    });
  });

  describe('multifile version', () => {
    it('should emit AGENTS.md as the primary file', () => {
      const result = formatter.format(createProgramWithAgent(), { version: 'multifile' });
      expect(result.path).toBe('AGENTS.md');
    });

    it('should emit .codex/agents/<name>.toml for agents', () => {
      const result = formatter.format(createProgramWithAgent(), { version: 'multifile' });
      const additional = result.additionalFiles ?? [];
      const agentToml = additional.find((f) => f.path === '.codex/agents/reviewer.toml');
      expect(agentToml).toBeDefined();
    });

    it('should emit native hooks in config.toml', () => {
      const program: Program = {
        ...createProgramWithAgent(),
        blocks: [
          ...createProgramWithAgent().blocks,
          {
            type: 'Block',
            name: 'hooks',
            content: {
              type: 'ObjectContent',
              properties: {
                check: {
                  event: 'pre-tool-use',
                  command: ['echo', 'check'],
                  matcher: 'Edit',
                  timeoutMs: 5000,
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(program, { version: 'multifile' });
      const configFile = (result.additionalFiles ?? []).find(
        (file) => file.path === '.codex/hooks.json'
      );

      expect(configFile?.content).toContain('"PreToolUse"');
      expect(configFile?.content).toContain('echo check # promptscript-generated:check');
    });

    it('should map content to developer_instructions', () => {
      const result = formatter.format(createProgramWithAgent(), { version: 'multifile' });
      const agentToml = (result.additionalFiles ?? []).find(
        (f) => f.path === '.codex/agents/reviewer.toml'
      );
      expect(agentToml).toBeDefined();
      expect(agentToml!.content).toContain('developer_instructions');
      expect(agentToml!.content).toContain('Review correctness and security.');
    });

    it('should map reasoningEffort to model_reasoning_effort', () => {
      const result = formatter.format(createProgramWithAgent(), { version: 'multifile' });
      const agentToml = (result.additionalFiles ?? []).find(
        (f) => f.path === '.codex/agents/reviewer.toml'
      );
      expect(agentToml).toBeDefined();
      expect(agentToml!.content).toContain('model_reasoning_effort = "high"');
    });

    it('should map sandboxMode to sandbox_mode', () => {
      const result = formatter.format(createProgramWithAgent(), { version: 'multifile' });
      const agentToml = (result.additionalFiles ?? []).find(
        (f) => f.path === '.codex/agents/reviewer.toml'
      );
      expect(agentToml).toBeDefined();
      expect(agentToml!.content).toContain('sandbox_mode = "read-only"');
    });

    it('should map nicknameCandidates to nickname_candidates', () => {
      const result = formatter.format(createProgramWithAgent(), { version: 'multifile' });
      const agentToml = (result.additionalFiles ?? []).find(
        (f) => f.path === '.codex/agents/reviewer.toml'
      );
      expect(agentToml).toBeDefined();
      expect(agentToml!.content).toContain('nickname_candidates = ["reviewer", "auditor"]');
    });
  });

  describe('full version', () => {
    it('should emit AGENTS.md as the primary file', () => {
      const result = formatter.format(createProgramWithAgent(), { version: 'full' });
      expect(result.path).toBe('AGENTS.md');
    });

    it('should emit agent TOML files', () => {
      const result = formatter.format(createProgramWithAgent(), { version: 'full' });
      const additional = result.additionalFiles ?? [];
      const agentToml = additional.find((f) => f.path === '.codex/agents/reviewer.toml');
      expect(agentToml).toBeDefined();
    });
  });

  describe('TOML serialization', () => {
    it('should not emit developer_instructions when content is absent', () => {
      const program: Program = {
        type: 'Program',
        blocks: [
          {
            type: 'Block',
            name: 'agents',
            content: {
              type: 'ObjectContent',
              properties: {
                simple: {
                  description: 'Simple agent without content',
                } as Record<string, Value>,
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
        uses: [],
        extends: [],
        loc: createLoc(),
      };
      const result = formatter.format(program, { version: 'multifile' });
      const agentToml = (result.additionalFiles ?? []).find(
        (f) => f.path === '.codex/agents/simple.toml'
      );
      expect(agentToml).toBeDefined();
      expect(agentToml!.content).not.toContain('developer_instructions');
    });

    it('should manage .codex/agents directory', () => {
      const result = formatter.format(createProgramWithAgent(), { version: 'multifile' });
      expect(result.managedOutputDirectories).toContain('.codex/agents');
    });
  });

  describe('project config merge', () => {
    it('should emit .codex/config.toml when maxThreads is set', () => {
      const result = formatter.format(createProgramWithAgent(), {
        version: 'multifile',
        targetConfig: { maxThreads: 8 },
      });
      const configFile = (result.additionalFiles ?? []).find(
        (f) => f.path === '.codex/config.toml'
      );
      expect(configFile).toBeDefined();
      expect(configFile!.content).toBe('[agents]\nmax_threads = 8\n');
    });

    it('should emit .codex/config.toml when maxDepth is set', () => {
      const result = formatter.format(createProgramWithAgent(), {
        version: 'multifile',
        targetConfig: { maxDepth: 2 },
      });
      const configFile = (result.additionalFiles ?? []).find(
        (f) => f.path === '.codex/config.toml'
      );
      expect(configFile).toBeDefined();
      expect(configFile!.content).toBe('[agents]\nmax_depth = 2\n');
    });

    it('should warn that Codex has no setting for agentsFile', () => {
      const result = formatter.format(createProgramWithAgent(), {
        version: 'multifile',
        targetConfig: { agentsFile: 'AGENTS.override.md' },
      });
      const configFile = (result.additionalFiles ?? []).find(
        (f) => f.path === '.codex/config.toml'
      );
      expect(configFile).toBeUndefined();
      expect(result.retiredOutputFiles).toEqual([
        { path: '.codex/config.toml', content: 'agents_file = "AGENTS.override.md"\n' },
      ]);
      expect(result.warnings?.map((w) => `${w.code} ${w.message}`)).toEqual([
        'PS4002 Codex has no setting for "agentsFile", so it is not written.',
      ]);
    });

    it.each([{ maxThreads: 0.5 }, { maxDepth: 0 }])('should not write the limit %j', (limits) => {
      const result = formatter.format(createProgramWithAgent(), {
        version: 'multifile',
        targetConfig: limits,
      });

      const paths = (result.additionalFiles ?? []).map((f) => f.path);
      expect(paths).not.toContain('.codex/config.toml');
    });

    it('should not emit config.toml when no project config options are set', () => {
      const result = formatter.format(createProgramWithAgent(), {
        version: 'multifile',
      });
      const configFile = (result.additionalFiles ?? []).find(
        (f) => f.path === '.codex/config.toml'
      );
      expect(configFile).toBeUndefined();
    });

    it('should manage .codex directory when config is emitted', () => {
      const result = formatter.format(createProgramWithAgent(), {
        version: 'multifile',
        targetConfig: { maxThreads: 4 },
      });
      expect(result.managedOutputDirectories).toContain('.codex');
    });

    it('should floor fractional maxThreads to integer', () => {
      const result = formatter.format(createProgramWithAgent(), {
        version: 'multifile',
        targetConfig: { maxThreads: 8.7 },
      });
      const configFile = (result.additionalFiles ?? []).find(
        (f) => f.path === '.codex/config.toml'
      );
      expect(configFile).toBeDefined();
      expect(configFile!.content).toContain('max_threads = 8');
    });
  });

  describe('AGENTS.md frontmatter', () => {
    it('should not emit frontmatter by default', () => {
      const result = formatter.format(createProgramWithAgent(), { version: 'multifile' });
      expect(result.content).not.toMatch(/^---/);
    });

    it('should emit frontmatter when agentsFrontmatter is experimental', () => {
      const program: Program = {
        type: 'Program',
        meta: {
          type: 'MetaBlock',
          fields: { description: 'Test project', tags: ['typescript', 'testing'] },
          loc: createLoc(),
        },
        blocks: [],
        uses: [],
        extends: [],
        loc: createLoc(),
      };
      const result = formatter.format(program, {
        version: 'multifile',
        targetConfig: { agentsFrontmatter: 'experimental' },
      });
      expect(result.content).toMatch(/^---/);
      expect(result.content).toContain('description: "Test project"');
      expect(result.content).toContain('tags: ["typescript", "testing"]');
    });

    it('should not emit frontmatter when agentsFrontmatter is not set', () => {
      const program: Program = {
        type: 'Program',
        meta: {
          type: 'MetaBlock',
          fields: { description: 'Test' },
          loc: createLoc(),
        },
        blocks: [],
        uses: [],
        extends: [],
        loc: createLoc(),
      };
      const result = formatter.format(program, { version: 'multifile' });
      expect(result.content).not.toMatch(/^---/);
    });
  });

  describe('TOML edge cases', () => {
    it('should serialize null, undefined, and unsupported MCP fields as empty strings', () => {
      const program: Program = {
        type: 'Program',
        blocks: [
          {
            type: 'Block',
            name: 'agents',
            content: {
              type: 'ObjectContent',
              properties: {
                worker: {
                  description: 'Worker agent',
                  mcpServers: {
                    edge: {
                      nullValue: null as unknown as Value,
                      undefinedValue: undefined as unknown as Value,
                      unsupportedValue: Symbol('unsupported') as unknown as Value,
                    },
                  },
                } as Record<string, Value>,
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
        uses: [],
        extends: [],
        loc: createLoc(),
      };

      const result = formatter.format(program, { version: 'multifile' });
      const agentToml = (result.additionalFiles ?? []).find(
        (file) => file.path === '.codex/agents/worker.toml'
      );

      expect(agentToml).toBeDefined();
      expect(agentToml!.content).toContain('nullValue = ""');
      expect(agentToml!.content).toContain('undefinedValue = ""');
      expect(agentToml!.content).toContain('unsupportedValue = ""');
    });

    it('should emit top-level MCP and plugins while skipping primitive agents', () => {
      const program: Program = {
        type: 'Program',
        blocks: [
          {
            type: 'Block',
            name: 'mcpServers',
            content: {
              type: 'ObjectContent',
              properties: {
                remote: { url: 'https://example.com/mcp' },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
          {
            type: 'Block',
            name: 'plugins',
            content: {
              type: 'ObjectContent',
              properties: {
                audit: { version: '1.0.0', source: 'npm' },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
          {
            type: 'Block',
            name: 'agents',
            content: {
              type: 'ObjectContent',
              properties: {
                primitive: 'skip me',
                worker: {
                  description: 'Worker agent',
                  content: 'Do work',
                  mcpServers: {
                    nullable: null,
                    configured: {
                      command: ['node', 'server.mjs'],
                      enabled: false,
                    },
                  },
                } as Record<string, Value>,
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
        uses: [],
        extends: [],
        loc: createLoc(),
      };

      const result = formatter.format(program, { version: 'multifile' });
      const additional = result.additionalFiles ?? [];
      const mcpFile = additional.find((f) => f.path === '.codex/config.toml');
      const pluginsFile = additional.find((f) => f.path === '.codex/plugins.json');
      const workerFile = additional.find((f) => f.path === '.codex/agents/worker.toml');

      expect(mcpFile).toBeDefined();
      expect(mcpFile!.content).toContain('url = "https://example.com/mcp"');
      expect(pluginsFile).toBeDefined();
      expect(pluginsFile!.content).toContain('"audit"');
      expect(workerFile).toBeDefined();
      expect(workerFile!.content).toContain('[mcp_servers.configured]');
      expect(workerFile!.content).toContain('enabled = false');
      expect(workerFile!.content).not.toContain('[mcp_servers.nullable]');
      expect(additional.find((f) => f.path.includes('primitive'))).toBeUndefined();
      expect(result.managedOutputDirectories).toContain('.codex');
      expect(result.managedOutputDirectories).toContain('.codex/agents');
    });

    it('should handle agent with mcpServers', () => {
      const program: Program = {
        type: 'Program',
        blocks: [
          {
            type: 'Block',
            name: 'agents',
            content: {
              type: 'ObjectContent',
              properties: {
                worker: {
                  description: 'Worker agent',
                  content: 'Do work',
                  mcpServers: {
                    fs: { command: ['node', 'fs.mjs'] },
                  },
                } as Record<string, Value>,
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
        uses: [],
        extends: [],
        loc: createLoc(),
      };
      const result = formatter.format(program, { version: 'multifile' });
      const agentToml = (result.additionalFiles ?? []).find(
        (f) => f.path === '.codex/agents/worker.toml'
      );
      expect(agentToml).toBeDefined();
      expect(agentToml!.content).toContain('[mcp_servers.fs]');
      expect(agentToml!.content).toContain('command = "node"\nargs = ["fs.mjs"]');
    });

    it('should resolve agent mcpServers names against the @mcpServers block', () => {
      const program: Program = {
        type: 'Program',
        blocks: [
          {
            type: 'Block',
            name: 'mcpServers',
            content: {
              type: 'ObjectContent',
              properties: {
                fs: { command: ['node', 'fs.mjs'] },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
          {
            type: 'Block',
            name: 'agents',
            content: {
              type: 'ObjectContent',
              properties: {
                worker: {
                  description: 'Worker agent',
                  content: 'Do work',
                  mcpServers: ['fs', 'ghost'],
                } as Record<string, Value>,
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
        uses: [],
        extends: [],
        loc: createLoc(),
      };
      const result = formatter.format(program, { version: 'multifile' });
      const agentToml = (result.additionalFiles ?? []).find(
        (f) => f.path === '.codex/agents/worker.toml'
      );
      expect(agentToml).toBeDefined();
      expect(agentToml!.content).toContain('[mcp_servers.fs]');
      expect(agentToml!.content).toContain('command = "node"\nargs = ["fs.mjs"]');
      // A name without a top-level definition is omitted, not faked.
      expect(agentToml!.content).not.toContain('mcp_servers.ghost');
    });

    it('should quote mcp server names with dots in TOML table headers', () => {
      const program: Program = {
        type: 'Program',
        blocks: [
          {
            type: 'Block',
            name: 'mcpServers',
            content: {
              type: 'ObjectContent',
              properties: {
                'team.fs': { command: ['node', 'fs.mjs'] },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
          {
            type: 'Block',
            name: 'agents',
            content: {
              type: 'ObjectContent',
              properties: {
                worker: {
                  description: 'Worker agent',
                  content: 'Do work',
                  mcpServers: ['team.fs'],
                } as Record<string, Value>,
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
        uses: [],
        extends: [],
        loc: createLoc(),
      };
      const result = formatter.format(program, { version: 'multifile' });
      const agentToml = (result.additionalFiles ?? []).find(
        (f) => f.path === '.codex/agents/worker.toml'
      );
      expect(agentToml).toBeDefined();
      // Unquoted, "team.fs" would parse as nested tables mcp_servers.team.fs.
      expect(agentToml!.content).toContain('[mcp_servers."team.fs"]');
    });

    it('should handle agent with skills array', () => {
      const program: Program = {
        type: 'Program',
        blocks: [
          {
            type: 'Block',
            name: 'agents',
            content: {
              type: 'ObjectContent',
              properties: {
                skilled: {
                  description: 'Skilled agent',
                  content: 'Use skills',
                  skills: ['review', 'test'],
                } as Record<string, Value>,
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
        uses: [],
        extends: [],
        loc: createLoc(),
      };
      const result = formatter.format(program, { version: 'multifile' });
      const agentToml = (result.additionalFiles ?? []).find(
        (f) => f.path === '.codex/agents/skilled.toml'
      );
      expect(agentToml).toBeDefined();
      expect(agentToml!.content).toContain('[skills]');
      expect(agentToml!.content).toContain('config = ["review", "test"]');
    });

    it('should reject unsafe agent name with path traversal', () => {
      const program: Program = {
        type: 'Program',
        blocks: [
          {
            type: 'Block',
            name: 'agents',
            content: {
              type: 'ObjectContent',
              properties: {
                '../escape': {
                  description: 'Bad agent',
                  content: 'escape',
                } as Record<string, Value>,
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
        uses: [],
        extends: [],
        loc: createLoc(),
      };
      const result = formatter.format(program, { version: 'multifile' });
      const agentToml = (result.additionalFiles ?? []).find((f) => f.path.includes('escape'));
      expect(agentToml).toBeUndefined();
    });

    it('should reject agent name with special characters', () => {
      const program: Program = {
        type: 'Program',
        blocks: [
          {
            type: 'Block',
            name: 'agents',
            content: {
              type: 'ObjectContent',
              properties: {
                'bad name!': {
                  description: 'Bad name',
                  content: 'test',
                } as Record<string, Value>,
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
        uses: [],
        extends: [],
        loc: createLoc(),
      };
      const result = formatter.format(program, { version: 'multifile' });
      const agentToml = (result.additionalFiles ?? []).find((f) => f.path.includes('bad'));
      expect(agentToml).toBeUndefined();
    });

    it('should handle agent with model field', () => {
      const program: Program = {
        type: 'Program',
        blocks: [
          {
            type: 'Block',
            name: 'agents',
            content: {
              type: 'ObjectContent',
              properties: {
                modeled: {
                  description: 'Modeled agent',
                  content: 'Use model',
                  model: 'gpt-4',
                } as Record<string, Value>,
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
        uses: [],
        extends: [],
        loc: createLoc(),
      };
      const result = formatter.format(program, { version: 'multifile' });
      const agentToml = (result.additionalFiles ?? []).find(
        (f) => f.path === '.codex/agents/modeled.toml'
      );
      expect(agentToml).toBeDefined();
      expect(agentToml!.content).toContain('model = "gpt-4"');
    });

    it('should map agent models to OpenAI ids and omit other providers', () => {
      const program = createAgentsProgram({
        planner: { description: 'Planner', content: 'Plan.', model: 'GPT-6 Sol' },
        reviewer: { description: 'Reviewer', content: 'Review.', model: 'sonnet' },
      });
      const result = formatter.format(program, { version: 'multifile' });
      const toml = (name: string): string | undefined =>
        result.additionalFiles?.find((f) => f.path === `.codex/agents/${name}.toml`)?.content;

      expect(toml('planner')).toContain('model = "gpt-6-sol"');
      expect(toml('reviewer')).toBeDefined();
      expect(toml('reviewer')).not.toContain('model =');
      expect(result.warnings?.filter((w) => w.code === 'PS4004')).toEqual([
        expect.objectContaining({
          message: expect.stringContaining('Agent "reviewer": model "sonnet"'),
        }),
      ]);
    });

    it('should handle multiple agents', () => {
      const program: Program = {
        type: 'Program',
        blocks: [
          {
            type: 'Block',
            name: 'agents',
            content: {
              type: 'ObjectContent',
              properties: {
                first: { description: 'First', content: 'A' } as Record<string, Value>,
                second: { description: 'Second', content: 'B' } as Record<string, Value>,
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
        uses: [],
        extends: [],
        loc: createLoc(),
      };
      const result = formatter.format(program, { version: 'multifile' });
      const additional = result.additionalFiles ?? [];
      expect(additional.find((f) => f.path === '.codex/agents/first.toml')).toBeDefined();
      expect(additional.find((f) => f.path === '.codex/agents/second.toml')).toBeDefined();
    });

    it('should truncate AGENTS.md when exceeding 32 KiB limit', () => {
      // Create a program with a very large identity block
      const hugeContent = 'A'.repeat(40000);
      const program: Program = {
        type: 'Program',
        blocks: [
          {
            type: 'Block',
            name: 'identity',
            content: {
              type: 'TextContent',
              value: hugeContent,
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
        uses: [],
        extends: [],
        loc: createLoc(),
      };
      const result = formatter.format(program, { version: 'multifile' });
      // Content should be truncated to 32 KiB
      expect(Buffer.byteLength(result.content, 'utf8')).toBeLessThanOrEqual(32768);
      expect(result.truncatedFromBytes).toBeGreaterThan(40000);
      // The whole file of another target wins over the cut one
      expect(result.rank).toBe(4);
      expect(result.maxBytes).toBe(32768);
    });

    it('should truncate AGENTS.md by UTF-8 bytes without splitting multi-byte characters or surrogates', () => {
      // 20,000 two-byte Polish letters = 40,000 UTF-8 bytes (> 32 KiB), even though length <= 32,768
      const multiByteProgram: Program = {
        type: 'Program',
        blocks: [
          {
            type: 'Block',
            name: 'identity',
            content: {
              type: 'TextContent',
              value: 'ż'.repeat(20000),
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
        uses: [],
        extends: [],
        loc: createLoc(),
      };
      const multiByteResult = formatter.format(multiByteProgram, { version: 'full' });
      expect(Buffer.byteLength(multiByteResult.content, 'utf8')).toBeLessThanOrEqual(32768);
      expect(multiByteResult.truncatedFromBytes).toBeGreaterThan(40000);
      expect(multiByteResult.rank).toBe(4);

      // 10,000 four-byte emoji = 40,000 UTF-8 bytes; must not end on a lone surrogate
      const emojiProgram: Program = {
        type: 'Program',
        blocks: [
          {
            type: 'Block',
            name: 'identity',
            content: {
              type: 'TextContent',
              value: '🚀'.repeat(10000),
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
        uses: [],
        extends: [],
        loc: createLoc(),
      };
      const emojiResult = formatter.format(emojiProgram, { version: 'multifile' });
      expect(Buffer.byteLength(emojiResult.content, 'utf8')).toBeLessThanOrEqual(32768);
      expect(emojiResult.truncatedFromBytes).toBeGreaterThan(40000);
      // Must not end on a lone UTF-16 surrogate (TextEncoder replaces lone surrogates with U+FFFD)
      expect(new TextDecoder().decode(new TextEncoder().encode(emojiResult.content))).toBe(
        emojiResult.content
      );
    });

    it('should emit dedicated hooks.json when @hooks block present', () => {
      const program: Program = {
        type: 'Program',
        blocks: [
          {
            type: 'Block',
            name: 'hooks',
            content: {
              type: 'ObjectContent',
              properties: {
                'my-hook': {
                  event: 'pre-tool-use',
                  command: ['echo', 'hello'],
                  cwd: 'project',
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
        uses: [],
        extends: [],
        loc: createLoc(),
      };
      const result = formatter.format(program, { version: 'multifile' });
      const hooksFile = (result.additionalFiles ?? []).find((f) => f.path === '.codex/hooks.json');
      expect(hooksFile).toBeDefined();
      expect(JSON.parse(hooksFile!.content)).toMatchObject({
        hooks: {
          PreToolUse: [
            {
              hooks: [
                {
                  command: expect.stringContaining(
                    'PromptScript codex hook requires a Git worktree project root.'
                  ),
                  commandWindows: expect.stringContaining(
                    '[string]::IsNullOrWhiteSpace($promptscriptProjectRoot)'
                  ),
                },
              ],
            },
          ],
        },
      });
      expect(result.warnings).toBeUndefined();
    });

    it('should skip agents with invalid names', () => {
      const program: Program = {
        type: 'Program',
        blocks: [
          {
            type: 'Block',
            name: 'agents',
            content: {
              type: 'ObjectContent',
              properties: {
                'valid-agent': {
                  description: 'Valid',
                  content: 'OK',
                } as Record<string, Value>,
                'invalid name!': {
                  description: 'Invalid',
                  content: 'Bad',
                } as Record<string, Value>,
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
        uses: [],
        extends: [],
        loc: createLoc(),
      };
      const result = formatter.format(program, { version: 'multifile' });
      const additional = result.additionalFiles ?? [];
      expect(additional.find((f) => f.path === '.codex/agents/valid-agent.toml')).toBeDefined();
      expect(additional.find((f) => f.path.includes('invalid'))).toBeUndefined();
    });

    it('should serialize boolean and number fields in agent TOML', () => {
      const program: Program = {
        type: 'Program',
        blocks: [
          {
            type: 'Block',
            name: 'agents',
            content: {
              type: 'ObjectContent',
              properties: {
                configured: {
                  description: 'Configured agent',
                  content: 'Test',
                  mcpServers: {
                    fs: {
                      command: ['node', 'fs.mjs'],
                      enabled: true,
                      timeout: 30,
                      config: { key: 'value' },
                    } as Record<string, Value>,
                  },
                } as Record<string, Value>,
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
        uses: [],
        extends: [],
        loc: createLoc(),
      };
      const result = formatter.format(program, { version: 'multifile' });
      const agentToml = (result.additionalFiles ?? []).find(
        (f) => f.path === '.codex/agents/configured.toml'
      );
      expect(agentToml).toBeDefined();
      // boolean, number, and inline table should be serialized
      expect(agentToml!.content).toContain('true');
      expect(agentToml!.content).toContain('30');
      expect(agentToml!.content).toContain('{');
    });

    it('should serialize inline table for nested object fields', () => {
      const program: Program = {
        type: 'Program',
        blocks: [
          {
            type: 'Block',
            name: 'agents',
            content: {
              type: 'ObjectContent',
              properties: {
                nested: {
                  description: 'Nested agent',
                  content: 'Test',
                  mcpServers: {
                    api: {
                      command: ['node', 'api.mjs'],
                      config: {
                        team: 'platform',
                        priority: 'high',
                      },
                    } as Record<string, Value>,
                  },
                } as Record<string, Value>,
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
        uses: [],
        extends: [],
        loc: createLoc(),
      };
      const result = formatter.format(program, { version: 'multifile' });
      const agentToml = (result.additionalFiles ?? []).find(
        (f) => f.path === '.codex/agents/nested.toml'
      );
      expect(agentToml).toBeDefined();
      expect(agentToml!.content).toContain('{');
      expect(agentToml!.content).toContain('team');
    });

    it('should serialize empty object as inline table', () => {
      const program: Program = {
        type: 'Program',
        blocks: [
          {
            type: 'Block',
            name: 'agents',
            content: {
              type: 'ObjectContent',
              properties: {
                emptyobj: {
                  description: 'Empty obj agent',
                  content: 'Test',
                  mcpServers: {
                    empty: {
                      command: ['node', 'empty.mjs'],
                      config: {},
                    } as Record<string, Value>,
                  },
                } as Record<string, Value>,
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
        uses: [],
        extends: [],
        loc: createLoc(),
      };
      const result = formatter.format(program, { version: 'multifile' });
      const agentToml = (result.additionalFiles ?? []).find(
        (f) => f.path === '.codex/agents/emptyobj.toml'
      );
      expect(agentToml).toBeDefined();
      expect(agentToml!.content).toContain('{}');
    });
  });
});

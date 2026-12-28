import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { GrokFormatter } from '../formatters/grok.js';
import { ClaudeFormatter } from '../formatters/claude.js';
import type { Block, Program, SourceLocation, Value } from '@promptscript/core';
import type { FormatterOutput } from '../types.js';
import { createAstBuilders } from './ast-builders.js';

const { createSkillsProgram } = createAstBuilders('test.prs');

function createLoc() {
  return { file: 'test.prs', line: 1, column: 0 };
}

function createTestProgram(): Program {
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
    ],
    uses: [],
    extends: [],
    loc: createLoc(),
  };
}

function createHookProgram(): Program {
  return {
    ...createTestProgram(),
    blocks: [
      ...createTestProgram().blocks,
      {
        type: 'Block',
        name: 'hooks',
        content: {
          type: 'ObjectContent',
          properties: {
            check: {
              event: 'post-tool-use',
              command: ['echo', 'check'],
            },
          },
          loc: createLoc(),
        },
        loc: createLoc(),
      } as Program['blocks'][number],
    ],
  };
}

describe('GrokFormatter', () => {
  let formatter: GrokFormatter;
  let claudeFormatter: ClaudeFormatter;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2024-01-01T00:00:00Z'));
    formatter = new GrokFormatter();
    claudeFormatter = new ClaudeFormatter();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('metadata', () => {
    it('should have name grok', () => {
      expect(formatter.name).toBe('grok');
    });

    it('should have outputPath AGENTS.md', () => {
      expect(formatter.outputPath).toBe('AGENTS.md');
    });

    it('should report .claude/skills as skill base path', () => {
      expect(formatter.getSkillBasePath()).toBe('.claude/skills');
    });

    it('should report SKILL.md as skill file name', () => {
      expect(formatter.getSkillFileName()).toBe('SKILL.md');
    });

    it('should report directory references mode', () => {
      expect(formatter.referencesMode()).toBe('directory');
    });

    it('should support simple, multifile, and full versions', () => {
      const versions = GrokFormatter.getSupportedVersions();
      expect(versions['simple']).toBeDefined();
      expect(versions['multifile']).toBeDefined();
      expect(versions['full']).toBeDefined();
    });
  });

  describe('default version', () => {
    it('should emit the same files as full when no version is set', () => {
      const program = createTestProgram();

      const result = formatter.format(program);

      expect(result).toEqual(formatter.format(program, { version: 'full' }));
    });

    it('should write authored skills when no version is set', () => {
      const program: Program = {
        ...createTestProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'skills',
            content: {
              type: 'ObjectContent',
              properties: { inline: { description: 'Inline skill', content: 'Body.' } },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(program);

      expect(result.additionalFiles?.map((file) => file.path)).toContain(
        '.claude/skills/inline/SKILL.md'
      );
    });
  });

  describe('simple version', () => {
    it('should emit AGENTS.md as the primary file', () => {
      const result = formatter.format(createTestProgram(), { version: 'simple' });
      expect(result.path).toBe('AGENTS.md');
    });

    it('should not emit additional files in simple mode', () => {
      const result = formatter.format(createTestProgram(), { version: 'simple' });
      expect(result.additionalFiles ?? []).toHaveLength(0);
    });

    it('should manage Claude settings without emitting them', () => {
      const result = formatter.format(createTestProgram(), { version: 'simple' });

      expect(result.managedOutputFiles).toContain('.claude/settings.json');
      expect(result.additionalFiles ?? []).not.toContainEqual(
        expect.objectContaining({ path: '.claude/settings.json' })
      );
    });
  });

  describe('multifile version', () => {
    it('should emit AGENTS.md as the primary file', () => {
      const result = formatter.format(createTestProgram(), { version: 'multifile' });
      expect(result.path).toBe('AGENTS.md');
    });

    it('should delegate additional files from Claude multifile', () => {
      const result = formatter.format(createTestProgram(), { version: 'multifile' });
      expect(result.additionalFiles).toBeDefined();
      expect(result.additionalFiles!.length).toBeGreaterThan(0);
    });

    it('should propagate guard rule files from Claude multifile', () => {
      const program: Program = {
        ...createTestProgram(),
        blocks: [
          ...createTestProgram().blocks,
          {
            type: 'Block',
            name: 'guards',
            content: {
              type: 'ObjectContent',
              properties: {
                globs: ['**/*.ts'],
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(program, { version: 'multifile' });
      const ruleFile = result.additionalFiles?.find(
        (file) => file.path === '.claude/rules/code-style.md'
      );

      expect(ruleFile).toBeDefined();
      expect(ruleFile?.content).toContain('paths:');
      expect(ruleFile?.content).toContain('**/*.ts');
    });
  });

  describe('full version', () => {
    it('should emit AGENTS.md as the primary file', () => {
      const result = formatter.format(createTestProgram(), { version: 'full' });
      expect(result.path).toBe('AGENTS.md');
    });

    it('should delegate additional files from Claude full', () => {
      const result = formatter.format(createTestProgram(), { version: 'full' });
      expect(result.additionalFiles).toBeDefined();
      expect(result.additionalFiles!.length).toBeGreaterThan(0);
    });

    it('should emit native hooks as an additional file', () => {
      const result = formatter.format(createHookProgram(), { version: 'full' });

      expect(result.additionalFiles).toContainEqual(
        expect.objectContaining({
          path: '.grok/hooks/promptscript.json',
          content: expect.stringContaining('"PostToolUse"'),
        })
      );
    });

    it('should warn at the block of a too short agent timeout and of a hook', () => {
      const agentsLoc = { file: 'test.prs', line: 5, column: 0 };
      const hooksLoc = { file: 'test.prs', line: 9, column: 0 };
      const block = (
        name: 'agents' | 'hooks',
        properties: Record<string, Value>,
        loc: SourceLocation
      ): Block => ({
        type: 'Block',
        name,
        content: { type: 'ObjectContent', properties, loc },
        loc,
      });
      const agent = (timeoutMs: number): Record<string, Value> => ({
        description: 'Works',
        content: 'Work.',
        mcpServers: { own: { command: ['run'], timeoutMs } },
      });
      const program: Program = {
        ...createTestProgram(),
        blocks: [
          block('agents', { short: agent(999), enough: agent(1000) }, agentsLoc),
          block(
            'hooks',
            { remind: { event: 'user-prompt-submit', command: ['echo', 'hi'] } },
            hooksLoc
          ),
        ],
      };

      const result = formatter.format(program, { version: 'full' });

      expect(result.warnings?.map(({ message, location }) => ({ message, location }))).toEqual([
        {
          message:
            'Agent "short": MCP server "own" field "timeoutMs" is below 1000, the shortest "timeout" of ".claude/agents", and will be omitted.',
          location: agentsLoc,
        },
        {
          message:
            'Hook "remind" runs on user-prompt-submit, but grok does not document passing its output to the model.',
          location: hooksLoc,
        },
      ]);
      const agentFile = (name: string): string | undefined =>
        result.additionalFiles?.find(({ path }) => path === `.claude/agents/${name}.md`)?.content;
      expect(agentFile('short')).toContain('command: run');
      expect(agentFile('short')).not.toContain('timeout');
      expect(agentFile('enough')).toContain('timeout: 1000');
    });

    it('should not retain excluded Claude settings through nested files', () => {
      const result = formatter.format(createHookProgram(), { version: 'full' });
      const claudeFile = result.additionalFiles?.find((file) => file.path === 'CLAUDE.md');

      expect(claudeFile?.additionalFiles).toBeUndefined();
      expect(result.additionalFiles).not.toContainEqual(
        expect.objectContaining({ path: '.claude/settings.json' })
      );
    });

    it('should emit Grok plugin config in full mode', () => {
      const program: Program = {
        ...createTestProgram(),
        blocks: [
          ...createTestProgram().blocks,
          {
            type: 'Block',
            name: 'plugins',
            content: {
              type: 'ObjectContent',
              properties: {
                'security-suite': {
                  version: '1.0.0',
                  source: 'npm',
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(program, { version: 'full' });
      const pluginFile = result.additionalFiles?.find((file) => file.path === '.grok/plugins.json');

      expect(pluginFile).toBeDefined();
      const parsed = JSON.parse(pluginFile!.content) as {
        plugins: Record<string, unknown>;
      };
      expect(parsed.plugins['security-suite']).toEqual({
        version: '1.0.0',
        source: 'npm',
      });
    });
  });

  describe('Claude delegation byte-for-byte', () => {
    it('simple version AGENTS.md content should match Claude simple content below the title', () => {
      const ast = createTestProgram();
      const grokResult = formatter.format(ast, { version: 'simple' });
      const claudeResult = claudeFormatter.format(ast, { version: 'simple' });
      expect(grokResult.content).toBe(
        claudeResult.content.replace(/^# CLAUDE\.md\n/, '# AGENTS.md\n')
      );
    });

    it('multifile delegated files should match Claude multifile output', () => {
      const ast = createTestProgram();
      const grokResult = formatter.format(ast, { version: 'multifile' });
      const claudeResult = claudeFormatter.format(ast, { version: 'multifile' });

      // Collect all Claude files
      const claudeFiles: FormatterOutput[] = [
        claudeResult,
        ...(claudeResult.additionalFiles ?? []),
      ];

      // Grok additional files should match Claude files (minus AGENTS.md which is primary)
      const grokAdditional = grokResult.additionalFiles ?? [];
      for (const grokFile of grokAdditional) {
        const claudeMatch = claudeFiles.find((c) => c.path === grokFile.path);
        expect(
          claudeMatch,
          `Grok file ${grokFile.path} should have a Claude counterpart`
        ).toBeDefined();
        expect(grokFile.content).toBe(claudeMatch!.content);
      }
    });

    it('full delegated files should match Claude full output', () => {
      const ast = createTestProgram();
      const grokResult = formatter.format(ast, { version: 'full' });
      const claudeResult = claudeFormatter.format(ast, { version: 'full' });

      const claudeFiles: FormatterOutput[] = [
        claudeResult,
        ...(claudeResult.additionalFiles ?? []),
      ];
      const grokAdditional = grokResult.additionalFiles ?? [];

      for (const grokFile of grokAdditional) {
        const claudeMatch = claudeFiles.find((c) => c.path === grokFile.path);
        expect(
          claudeMatch,
          `Grok file ${grokFile.path} should have a Claude counterpart`
        ).toBeDefined();
        expect(grokFile.content).toBe(claudeMatch!.content);
      }
    });
  });

  describe('additionalFiles propagation', () => {
    it('should propagate additionalFiles from Claude multifile', () => {
      const program: Program = {
        type: 'Program',
        blocks: [
          {
            type: 'Block',
            name: 'skills',
            content: {
              type: 'ObjectContent',
              properties: {
                deploy: {
                  description: 'Deploy skill',
                  content: 'Deploy the app.',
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
      const formatter = new GrokFormatter();
      const result = formatter.format(program, { version: 'multifile' });
      expect(result.additionalFiles).toBeDefined();
      expect(result.additionalFiles!.length).toBeGreaterThan(0);
    });

    it('should propagate additionalFiles from Claude full', () => {
      const program: Program = {
        type: 'Program',
        blocks: [
          {
            type: 'Block',
            name: 'agents',
            content: {
              type: 'ObjectContent',
              properties: {
                reviewer: {
                  description: 'Reviewer agent',
                  content: 'Review code.',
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
      const formatter = new GrokFormatter();
      const result = formatter.format(program, { version: 'full' });
      expect(result.additionalFiles).toBeDefined();
      expect(result.additionalFiles!.length).toBeGreaterThan(0);
    });
  });

  describe('model mapping', () => {
    function createAgentProgram(model: string): Program {
      return {
        ...createTestProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'agents',
            content: {
              type: 'ObjectContent',
              properties: {
                reviewer: { description: 'Reviewer agent', model, content: 'Review code.' },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };
    }

    it('should apply grok model names from models.profiles to delegated agent files', () => {
      const result = formatter.format(createAgentProgram('gpt-6-sol'), {
        version: 'full',
        models: { profiles: { 'gpt-6-sol': { targets: { grok: 'gpt-6-sol-bridge' } } } },
      });

      const agent = result.additionalFiles?.find((f) => f.path === '.claude/agents/reviewer.md');
      expect(agent?.content).toContain('model: gpt-6-sol-bridge');
      expect(result.warnings?.some((w) => w.code === 'PS4004')).toBeFalsy();
    });

    it('should omit models from other providers with a grok PS4004 warning', () => {
      const result = formatter.format(createAgentProgram('gpt-6-sol'), { version: 'full' });

      const agent = result.additionalFiles?.find((f) => f.path === '.claude/agents/reviewer.md');
      expect(agent).toBeDefined();
      expect(agent?.content).not.toContain('model:');
      expect(result.warnings?.filter((w) => w.code === 'PS4004')).toEqual([
        expect.objectContaining({ message: expect.stringContaining('target "grok"') }),
      ]);
    });

    it.each(['multifile', 'full'])(
      'should keep Claude warnings off delegated files in %s mode',
      (version) => {
        const result = formatter.format(createAgentProgram('gpt-6-sol'), { version });

        expect(result.additionalFiles?.filter((f) => f.warnings !== undefined)).toEqual([]);
      }
    );

    it('should map the raw frontmatter model of delegated skill files', () => {
      const ast = createSkillsProgram({
        commit: {
          description: 'Create git commits',
          content: 'Instructions for commit skill...',
          __rawFrontmatter: "name: 'commit'\nmodel: claude-sonnet-4-5",
        },
      });

      const result = formatter.format(ast, { version: 'full' });
      const skillFile = result.additionalFiles?.find((f) =>
        f.path.includes('.claude/skills/commit/SKILL.md')
      );
      expect(skillFile?.content).toContain('model: claude-sonnet-4-5-20250929');
    });
  });
});

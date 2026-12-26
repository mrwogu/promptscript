import { describe, expect, it, beforeEach, vi, afterEach } from 'vitest';
import { parseDocument } from 'yaml';
import type { Block, Program, SourceLocation, Value } from '@promptscript/core';
import { ClaudeFormatter, CLAUDE_VERSIONS } from '../formatters/claude.js';
import type { FormatterOutput } from '../types.js';
import { createAstBuilders } from './ast-builders.js';

const { createAgentsProgram, createSkillsProgram } = createAstBuilders('test.prs');

const createLoc = (): SourceLocation => ({
  file: 'test.prs',
  line: 1,
  column: 1,
});

const createMinimalProgram = (): Program => ({
  type: 'Program',
  uses: [],
  blocks: [],
  extends: [],
  loc: createLoc(),
});

const createStandardsProgram = (properties: Record<string, Value>): Program => ({
  ...createMinimalProgram(),
  blocks: [
    {
      type: 'Block',
      name: 'standards',
      content: {
        type: 'ObjectContent',
        properties,
        loc: createLoc(),
      },
      loc: createLoc(),
    },
  ],
});

describe('ClaudeFormatter', () => {
  let formatter: ClaudeFormatter;

  beforeEach(() => {
    formatter = new ClaudeFormatter();
  });

  /** Format a program and return the result plus one Claude agent file. */
  const formatAgentFile = (ast: Program, name: string) => {
    const result = formatter.format(ast, { version: 'full' });
    const agentFile = result.additionalFiles?.find(
      (file) => file.path === `.claude/agents/${name}.md`
    );
    return { result, agentFile };
  };

  it('should have correct name, outputPath and description', () => {
    expect(formatter.name).toBe('claude');
    expect(formatter.outputPath).toBe('CLAUDE.md');
    expect(formatter.description).toBe('Claude Code instructions (concise Markdown)');
  });

  describe('convention support', () => {
    it('should support markdown convention (default)', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'identity',
            content: {
              type: 'TextContent',
              value: 'Test project',
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };
      const result = formatter.format(ast, { convention: 'markdown' });
      expect(result.content).toContain('## Project');
    });

    it('should support xml convention', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'identity',
            content: {
              type: 'TextContent',
              value: 'Test project',
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };
      const result = formatter.format(ast, { convention: 'xml' });
      // XML convention transforms names to kebab-case
      expect(result.content).toContain('<project>');
      expect(result.content).toContain('</project>');
      // XML convention should not include markdown header
      expect(result.content.startsWith('# CLAUDE.md')).toBe(false);
    });

    it('should default to markdown when no convention specified', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'identity',
            content: {
              type: 'TextContent',
              value: 'Test project',
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };
      const result = formatter.format(ast);
      expect(result.content).toContain('## Project');
    });
  });

  describe('format', () => {
    it('should always start with CLAUDE.md header', () => {
      const ast = createMinimalProgram();
      const result = formatter.format(ast);
      expect(result.path).toBe('CLAUDE.md');
      expect(result.content.startsWith('# CLAUDE.md\n')).toBe(true);
    });

    it('should generate project section from identity block', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'identity',
            content: {
              type: 'TextContent',
              value: 'Checkout microservice for e-commerce platform.\nMore details here.',
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);
      expect(result.content).toContain('## Project');
      expect(result.content).toContain('Checkout microservice for e-commerce platform.');
      // Full identity text is now included for completeness
      expect(result.content).toContain('More details here.');
    });

    it('should generate tech stack as comma-separated list', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'standards',
            content: {
              type: 'ObjectContent',
              properties: {
                code: {
                  languages: ['TypeScript'],
                  frameworks: ['React 18', 'TanStack Query'],
                  testing: ['Vitest'],
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);
      expect(result.content).toContain('## Tech Stack');
      expect(result.content).toContain('TypeScript, React 18, TanStack Query, Vitest');
    });

    it('should render every @context property', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'identity',
            content: { type: 'TextContent', value: 'You are an engineer.', loc: createLoc() },
            loc: createLoc(),
          },
          {
            type: 'Block',
            name: 'context',
            content: {
              type: 'ObjectContent',
              properties: {
                techStack: ['TypeScript', 'Vitest'],
                architecture: 'Layered pipeline with a thin CLI shell.',
                deployment: 'Fly.io, two regions',
                observability: { tracing: 'OpenTelemetry' },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);

      expect(result.content).toContain('## Tech Stack');
      expect(result.content).toContain('TypeScript, Vitest');
      expect(result.content).toContain('## Architecture');
      expect(result.content).toContain('Layered pipeline with a thin CLI shell.');
      expect(result.content).toContain('- Deployment: Fly.io, two regions');
      expect(result.content).toContain('Observability');
      expect(result.content).toContain('OpenTelemetry');
    });

    it('should generate commands section as code block', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'shortcuts',
            content: {
              type: 'ObjectContent',
              properties: {
                '/review': 'Code review',
                '/test': 'Write tests',
                '/docs': 'Generate docs',
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);
      expect(result.content).toContain('## Commands');
      expect(result.content).toContain('```\n');
      expect(result.content).toContain('/review');
      expect(result.content).toContain('Code review');
      expect(result.content).toContain('/test');
      expect(result.content).toContain('Write tests');
      expect(result.content).toContain('/docs');
      expect(result.content).toContain('Generate docs');
    });

    it('should show full command descriptions (first line only)', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'shortcuts',
            content: {
              type: 'ObjectContent',
              properties: {
                '/cmd': 'This is a very long description that is shown in full',
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);
      expect(result.content).toContain('/cmd');
      // Full first line is shown (no truncation)
      expect(result.content).toContain('This is a very long description that is shown in full');
    });

    it('should generate code style section', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'standards',
            content: {
              type: 'ObjectContent',
              properties: {
                code: {
                  style: ['Functional React', 'Custom hooks for logic'],
                  patterns: ['Named exports only'],
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);
      expect(result.content).toContain('## Code Style');
      expect(result.content).toContain('- Functional React');
      expect(result.content).toContain('- Custom hooks for logic');
      expect(result.content).toContain('- Named exports only');
    });

    it("should generate don'ts section from restrictions", () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'restrictions',
            content: {
              type: 'ArrayContent',
              elements: ['No secrets in code', 'No any types'],
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);
      expect(result.content).toContain("## Don'ts");
      expect(result.content).toContain('- No secrets in code');
      expect(result.content).toContain('- No any types');
    });

    it("should handle text content for don'ts section", () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'restrictions',
            content: {
              type: 'TextContent',
              value: 'No secrets\nNo any types\n- Already has dash',
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);
      expect(result.content).toContain("## Don'ts");
      expect(result.content).toContain('- No secrets');
      expect(result.content).toContain('- No any types');
      expect(result.content).toContain('- Already has dash');
    });

    it('should skip empty sections', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'shortcuts',
            content: {
              type: 'ObjectContent',
              properties: {},
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);
      expect(result.content).not.toContain('## Commands');
    });

    it('should handle single value arrays', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'standards',
            content: {
              type: 'ObjectContent',
              properties: {
                code: {
                  languages: 'TypeScript',
                  frameworks: 'React',
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);
      expect(result.content).toContain('TypeScript, React');
    });

    it('should print the fields in the donts section when content is ObjectContent', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'restrictions',
            content: {
              type: 'ObjectContent',
              properties: {
                key: 'value',
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);
      expect(result.content).toContain("## Don'ts\n\n- Key: value");
    });

    it('should extract donts items from ObjectContent with items array', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'restrictions',
            content: {
              type: 'ObjectContent',
              properties: {
                items: ['Never use any type', 'Never skip tests', 'Never commit secrets'],
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);
      expect(result.content).toContain("## Don'ts");
      // Claude formatter transforms "Never" to "Don't"
      expect(result.content).toContain("- Don't use any type");
      expect(result.content).toContain("- Don't skip tests");
      expect(result.content).toContain("- Don't commit secrets");
    });
  });

  describe('version support', () => {
    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2024-01-01T00:00:00Z'));
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('should export CLAUDE_VERSIONS', () => {
      expect(CLAUDE_VERSIONS).toBeDefined();
      expect(CLAUDE_VERSIONS.simple).toBeDefined();
      expect(CLAUDE_VERSIONS.multifile).toBeDefined();
      expect(CLAUDE_VERSIONS.full).toBeDefined();
    });

    it('should have static getSupportedVersions method', () => {
      expect(ClaudeFormatter.getSupportedVersions).toBeDefined();
      expect(ClaudeFormatter.getSupportedVersions()).toBe(CLAUDE_VERSIONS);
    });

    it('should use full mode by default', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'skills',
            content: {
              type: 'ObjectContent',
              properties: {
                commit: {
                  description: 'Create git commits',
                  content: 'Instructions for commit skill...',
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };
      const result = formatter.format(ast);
      // Full mode produces skill files; simple mode would not
      expect(result.additionalFiles).toBeDefined();
      const skillFile = result.additionalFiles?.find((f) => f.path.includes('skills/'));
      expect(skillFile).toBeDefined();
    });

    it('should default to full mode for unknown version', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'skills',
            content: {
              type: 'ObjectContent',
              properties: {
                commit: {
                  description: 'Create git commits',
                  content: 'Instructions for commit skill...',
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };
      const result = formatter.format(ast, { version: 'unknown-version' });
      // Unknown versions fall back to full mode, which produces skill files
      expect(result.additionalFiles).toBeDefined();
      const skillFile = result.additionalFiles?.find((f) => f.path.includes('skills/'));
      expect(skillFile).toBeDefined();
    });

    it('should skip markdown header with XML convention in multifile mode', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'identity',
            content: {
              type: 'TextContent',
              value: 'Test project',
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };
      const result = formatter.format(ast, { version: 'multifile', convention: 'xml' });
      expect(result.content).not.toContain('# CLAUDE.md');
      expect(result.content).toContain('<project>');
    });

    it('should skip markdown header with XML convention in full mode', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'identity',
            content: {
              type: 'TextContent',
              value: 'Test project',
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };
      const result = formatter.format(ast, { version: 'full', convention: 'xml' });
      expect(result.content).not.toContain('# CLAUDE.md');
      expect(result.content).toContain('<project>');
    });

    it('should generate rule files in multifile mode with guards', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'guards',
            content: {
              type: 'ObjectContent',
              properties: {
                globs: ['**/*.ts', '**/*.tsx'],
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
          {
            type: 'Block',
            name: 'standards',
            content: {
              type: 'ObjectContent',
              properties: {
                typescript: { strictMode: true },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'multifile' });
      expect(result.additionalFiles).toBeDefined();
      expect(result.additionalFiles?.length).toBeGreaterThan(0);
      const codeStyleRule = result.additionalFiles?.find((f) =>
        f.path.includes('.claude/rules/code-style.md')
      );
      expect(codeStyleRule).toBeDefined();
      expect(codeStyleRule?.content).toContain('paths:');
    });

    it('should generate skill files in full mode', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'identity',
            content: {
              type: 'TextContent',
              value: 'You are a helpful assistant.',
              loc: createLoc(),
            },
            loc: createLoc(),
          },
          {
            type: 'Block',
            name: 'skills',
            content: {
              type: 'ObjectContent',
              properties: {
                commit: {
                  description: 'Create git commits',
                  context: 'fork',
                  agent: 'general-purpose',
                  content: 'Instructions for commit skill...',
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'full' });
      expect(result.additionalFiles).toBeDefined();
      const skillFile = result.additionalFiles?.find((f) =>
        f.path.includes('.claude/skills/commit/SKILL.md')
      );
      expect(skillFile).toBeDefined();
      expect(skillFile?.content).toContain("name: 'commit'");
      expect(skillFile?.content).toContain("description: 'Create git commits'");
      expect(skillFile?.content).toContain('context: fork');
      expect(skillFile?.content).toContain('agent: general-purpose');
    });

    it('should emit disableModelInvocation, argumentHint and model in skill frontmatter', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'skills',
            content: {
              type: 'ObjectContent',
              properties: {
                deploy: {
                  description: 'Deploy to production',
                  disableModelInvocation: true,
                  argumentHint: '<environment>',
                  model: 'opus',
                  content: 'Deploy instructions.',
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'full' });
      const skillFile = result.additionalFiles?.find((f) =>
        f.path.includes('.claude/skills/deploy/SKILL.md')
      );
      expect(skillFile).toBeDefined();
      expect(skillFile?.content).toContain('disable-model-invocation: true');
      expect(skillFile?.content).toContain("argument-hint: '<environment>'");
      expect(skillFile?.content).toContain('model: opus');
    });

    it('should use raw frontmatter pass-through when __rawFrontmatter is present', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'skills',
            content: {
              type: 'ObjectContent',
              properties: {
                commit: {
                  description: 'Create git commits',
                  context: 'fork',
                  content: 'Instructions for commit skill...',
                  __rawFrontmatter:
                    "name: 'commit'\ndescription: 'Create git commits'\ncontext: fork\ncustom-field: preserved",
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'full' });
      const skillFile = result.additionalFiles?.find((f) =>
        f.path.includes('.claude/skills/commit/SKILL.md')
      );
      expect(skillFile).toBeDefined();
      // Should use raw frontmatter instead of reconstructing
      expect(skillFile?.content).toContain('custom-field: preserved');
      expect(skillFile?.content).toContain("description: 'Create git commits'");
      // Verify frontmatter delimiters wrap raw content
      expect(skillFile?.content).toMatch(/^---\n.*custom-field: preserved.*\n---/s);
    });

    function formatCommitSkill(skill: Record<string, Value>): {
      skillFile: FormatterOutput | undefined;
      result: FormatterOutput;
    } {
      const ast = createSkillsProgram({
        commit: {
          description: 'Create git commits',
          content: 'Instructions for commit skill...',
          ...skill,
        },
      });
      const result = formatter.format(ast, { version: 'full' });
      const skillFile = result.additionalFiles?.find((f) =>
        f.path.includes('.claude/skills/commit/SKILL.md')
      );
      return { skillFile, result };
    }

    it('should write a skill name which ends with an apostrophe', () => {
      const ast = createSkillsProgram({ "a.'": { description: 'D', content: 'C' } });

      const result = formatter.format(ast, { version: 'full' });

      const skillFile = result.additionalFiles?.find((f) => f.path.endsWith('/SKILL.md'));
      expect(skillFile?.content).toContain(`name: "a.'"\n`);
    });

    it.each<[string, Record<string, Value>, string]>([
      ['userInvocable: false', { userInvocable: false }, 'user-invocable: false\n'],
      ['userInvocable: true', { userInvocable: true }, 'user-invocable: true\n'],
      ['no userInvocable', {}, ''],
      ['disableModelInvocation: false', { disableModelInvocation: false }, ''],
      [
        'both, so nobody can invoke it',
        { userInvocable: false, disableModelInvocation: true },
        'user-invocable: false\ndisable-model-invocation: true\n',
      ],
    ])('should write who can invoke a skill: %s', (_name, fields, expected) => {
      const { skillFile } = formatCommitSkill(fields);

      expect(skillFile?.content).toContain(
        `---\nname: 'commit'\ndescription: 'Create git commits'\n${expected}---\n`
      );
    });

    it('should map the raw frontmatter model through the catalog', () => {
      const { skillFile } = formatCommitSkill({
        __rawFrontmatter:
          "name: 'commit'\ndescription: 'Create git commits'\nmodel: claude-sonnet-4-5",
      });

      expect(skillFile?.content).toContain('model: claude-sonnet-4-5-20250929');
    });

    it('should drop a raw frontmatter model the target cannot run, with PS4004', () => {
      const { skillFile, result } = formatCommitSkill({
        __rawFrontmatter: "name: 'commit'\nmodel: gpt-5",
      });

      expect(skillFile).toBeDefined();
      expect(skillFile?.content).not.toContain('model:');
      expect(result.warnings?.filter((w) => w.code === 'PS4004')).toEqual([
        expect.objectContaining({
          message: expect.stringContaining('Skill "commit": model "gpt-5"'),
        }),
      ]);
    });

    it('should let a .prs model override the raw frontmatter one', () => {
      const { skillFile, result } = formatCommitSkill({
        model: 'opus',
        __rawFrontmatter: "name: 'commit'\nmodel: gpt-5",
      });

      expect(skillFile?.content).toContain('model: opus');
      expect(result.warnings?.some((w) => w.code === 'PS4004')).toBeFalsy();
    });

    it('should map a raw frontmatter model with a trailing comment', () => {
      const { skillFile, result } = formatCommitSkill({
        __rawFrontmatter: "name: 'commit'\nmodel: claude-sonnet-4-5 # pinned",
      });

      expect(skillFile?.content).toContain('model: claude-sonnet-4-5-20250929');
      expect(skillFile?.content).not.toContain('# pinned');
      expect(result.warnings?.some((w) => w.code === 'PS4004')).toBeFalsy();
    });

    it('should replace a quoted model key instead of adding a second one', () => {
      const { skillFile } = formatCommitSkill({
        model: 'opus',
        __rawFrontmatter: "name: 'commit'\n'model': gpt-5",
      });

      expect(skillFile?.content).toContain('model: opus');
      expect(skillFile?.content).not.toContain("'model':");
    });

    it.each([
      ['quoted-key', "name: 'commit'\n'model': gpt-5"],
      ['block-scalar', "name: 'commit'\nmodel: |\n  gpt-5"],
    ])('should drop a %s model the target cannot run, with PS4004', (_kind, raw) => {
      const { skillFile, result } = formatCommitSkill({
        __rawFrontmatter: raw,
      });

      expect(skillFile?.content).not.toContain('model');
      expect(result.warnings?.filter((w) => w.code === 'PS4004')).toEqual([
        expect.objectContaining({
          message: expect.stringContaining('Skill "commit": model "gpt-5"'),
        }),
      ]);
    });

    it('should replace a block-scalar model with a single mapped line', () => {
      const { skillFile } = formatCommitSkill({
        __rawFrontmatter: "name: 'commit'\nmodel: |\n  claude-sonnet-4-5",
      });

      expect(skillFile?.content).toContain('model: claude-sonnet-4-5-20250929');
      expect(skillFile?.content).not.toMatch(/^ {2}claude-sonnet-4-5$/m);
      expect(skillFile?.content).not.toContain('model: |');
    });

    it('should add a .prs model to raw frontmatter without one', () => {
      const { skillFile } = formatCommitSkill({
        model: 'sonnet',
        __rawFrontmatter: "name: 'commit'\ncustom-field: kept",
      });

      expect(skillFile?.content).toContain('model: sonnet');
      expect(skillFile?.content).toContain('custom-field: kept');
    });

    it.each([
      [
        'flow mapping',
        '{ name: s, description: d }',
        { name: 's', description: 'd', model: 'sonnet' },
      ],
      [
        'flow mapping with existing model',
        '{ name: s, description: d, model: gpt-5 }',
        { name: 's', description: 'd', model: 'sonnet' },
      ],
      [
        'block mapping with document end marker',
        'name: s\ndescription: d\n...',
        { name: 's', description: 'd', model: 'sonnet' },
      ],
      [
        'flow mapping with document end marker',
        '{ name: s, description: d }\n...',
        { name: 's', description: 'd', model: 'sonnet' },
      ],
      ['empty document with end marker', '...', { model: 'sonnet' }],
    ])(
      'should produce valid YAML when adding a .prs model to %s',
      (label, rawFrontmatter, expected) => {
        const { skillFile } = formatCommitSkill({
          model: 'sonnet',
          __rawFrontmatter: rawFrontmatter,
        });
        expect(skillFile, label).toBeDefined();
        const frontmatter = skillFile!.content.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '';
        const document = parseDocument(frontmatter, { uniqueKeys: true });
        expect(document.errors, `${label}: ${frontmatter}`).toEqual([]);
        expect(document.toJS(), label).toEqual(expected);
      }
    );

    it.each([
      [
        'flow mapping with large integer',
        '{ name: s, description: d, custom-id: 9007199254740993 }',
        ['name: s', 'description: d', 'custom-id: 9007199254740993', 'model: sonnet'],
      ],
      [
        'block mapping with large integer and document end marker',
        'name: s\ndescription: d\ncustom-id: 9007199254740993\n...',
        ['name: s', 'description: d', 'custom-id: 9007199254740993', 'model: sonnet', '...'],
      ],
      [
        'comment-only document with end marker',
        '# comment only\n... # end',
        ['# comment only', 'model: sonnet', '... # end'],
      ],
    ])(
      'should preserve exact integers and comments when adding a .prs model to %s',
      (label, rawFrontmatter, expectedLines) => {
        const { skillFile } = formatCommitSkill({
          model: 'sonnet',
          __rawFrontmatter: rawFrontmatter,
        });
        expect(skillFile, label).toBeDefined();
        const frontmatter = skillFile!.content.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '';
        const document = parseDocument(frontmatter, { uniqueKeys: true, intAsBigInt: true });
        expect(document.errors, `${label}: ${frontmatter}`).toEqual([]);
        for (const expectedLine of expectedLines) {
          expect(frontmatter, label).toContain(expectedLine);
        }
      }
    );

    it('should emit resource files alongside skill SKILL.md in full mode', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'skills',
            content: {
              type: 'ObjectContent',
              properties: {
                'ui-skill': {
                  description: 'UI skill with resources',
                  content: 'Skill content.',
                  resources: [
                    { relativePath: 'data/colors.csv', content: 'red,#ff0000\n' },
                    { relativePath: 'scripts/search.py', content: 'print("hello")\n' },
                  ],
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'full' });

      const skillFile = result.additionalFiles?.find((f) => f.path.endsWith('SKILL.md'));
      expect(skillFile).toBeDefined();
      expect(skillFile?.path).toBe('.claude/skills/ui-skill/SKILL.md');

      const resourceFiles = skillFile?.additionalFiles;
      expect(resourceFiles).toBeDefined();
      expect(resourceFiles).toHaveLength(2);

      const csv = resourceFiles?.find((f) => f.path.includes('colors.csv'));
      expect(csv?.path).toBe('.claude/skills/ui-skill/data/colors.csv');
      expect(csv?.content).toBe('red,#ff0000\n');

      const py = resourceFiles?.find((f) => f.path.includes('search.py'));
      expect(py?.path).toBe('.claude/skills/ui-skill/scripts/search.py');
      expect(py?.content).toBe('print("hello")\n');
    });

    it('should generate CLAUDE.local.md in full mode with @local block', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'identity',
            content: {
              type: 'TextContent',
              value: 'You are a helpful assistant.',
              loc: createLoc(),
            },
            loc: createLoc(),
          },
          {
            type: 'Block',
            name: 'local',
            content: {
              type: 'TextContent',
              value: 'Private instructions for local development.',
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'full' });
      expect(result.additionalFiles).toBeDefined();
      const localFile = result.additionalFiles?.find((f) => f.path === 'CLAUDE.local.md');
      expect(localFile).toBeDefined();
      expect(localFile?.content).toContain('# CLAUDE.local.md');
      expect(localFile?.content).toContain('Private instructions');
      expect(localFile?.content).toContain('Private instructions for local development.');

      // Main file must include the @import directive so Claude Code loads the local file
      expect(result.content).toContain('@CLAUDE.local.md');
    });

    it('should not generate local file when @local block is missing', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'identity',
            content: {
              type: 'TextContent',
              value: 'You are a helpful assistant.',
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'full' });
      const localFile = result.additionalFiles?.find((f) => f.path === 'CLAUDE.local.md');
      expect(localFile).toBeUndefined();
      expect(result.content).not.toContain('@CLAUDE.local.md');
    });

    describe('agent file generation', () => {
      it('should skip agents whose name is unsafe for a file path', () => {
        const ast: Program = {
          ...createMinimalProgram(),
          blocks: [
            {
              type: 'Block',
              name: 'agents',
              content: {
                type: 'ObjectContent',
                properties: {
                  '../escape': { description: 'Traversal attempt', content: 'Body.' },
                  reviewer: { description: 'Safe agent', content: 'Body.' },
                },
                loc: createLoc(),
              },
              loc: createLoc(),
            },
          ],
        };

        const result = formatter.format(ast, { version: 'full' });

        const paths = result.additionalFiles?.map((f) => f.path) ?? [];
        expect(paths).toContain('.claude/agents/reviewer.md');
        expect(paths.some((p) => p.includes('..'))).toBe(false);
      });

      it('should quote an agent description that is not a plain YAML scalar', () => {
        const ast: Program = {
          ...createMinimalProgram(),
          blocks: [
            {
              type: 'Block',
              name: 'agents',
              content: {
                type: 'ObjectContent',
                properties: {
                  reviewer: {
                    description: 'Reviews code. Use when: a PR is ready',
                    tools: 'Read, Grep',
                    content: 'Body.',
                  },
                },
                loc: createLoc(),
              },
              loc: createLoc(),
            },
          ],
        };

        const result = formatter.format(ast, { version: 'full' });
        const agent = result.additionalFiles?.find((f) => f.path === '.claude/agents/reviewer.md');
        expect(agent?.content).toContain("description: 'Reviews code. Use when: a PR is ready'");
        expect(agent?.content).toContain("tools: ['Read', 'Grep']");
      });

      it('should generate agent files in full mode with @agents block', () => {
        const ast: Program = {
          ...createMinimalProgram(),
          blocks: [
            {
              type: 'Block',
              name: 'identity',
              content: {
                type: 'TextContent',
                value: 'You are a helpful assistant.',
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
                  'code-reviewer': {
                    description: 'Reviews code for quality and best practices',
                    tools: ['Read', 'Grep', 'Glob', 'Bash'],
                    model: 'sonnet',
                    content: 'You are a senior code reviewer.',
                  },
                },
                loc: createLoc(),
              },
              loc: createLoc(),
            },
          ],
        };

        const result = formatter.format(ast, { version: 'full' });
        expect(result.additionalFiles).toBeDefined();
        const agentFile = result.additionalFiles?.find((f) =>
          f.path.includes('.claude/agents/code-reviewer.md')
        );
        expect(agentFile).toBeDefined();
        expect(agentFile?.content).toContain('name: code-reviewer');
        expect(agentFile?.content).toContain(
          'description: Reviews code for quality and best practices'
        );
        expect(agentFile?.content).toContain("tools: ['Read', 'Grep', 'Glob', 'Bash']");
        expect(agentFile?.content).toContain('model: sonnet');
        expect(agentFile?.content).toContain('You are a senior code reviewer.');
      });

      it('should generate agent with all supported fields', () => {
        const ast: Program = {
          ...createMinimalProgram(),
          blocks: [
            {
              type: 'Block',
              name: 'agents',
              content: {
                type: 'ObjectContent',
                properties: {
                  'db-reader': {
                    description: 'Execute read-only database queries',
                    tools: ['Bash', 'Read'],
                    disallowedTools: ['Write', 'Edit'],
                    model: 'haiku',
                    permissionMode: 'dontAsk',
                    skills: ['sql-patterns', 'data-analysis'],
                    content: 'You are a database analyst with read-only access.',
                  },
                },
                loc: createLoc(),
              },
              loc: createLoc(),
            },
          ],
        };

        const result = formatter.format(ast, { version: 'full' });
        const agentFile = result.additionalFiles?.find((f) =>
          f.path.includes('.claude/agents/db-reader.md')
        );
        expect(agentFile).toBeDefined();
        expect(agentFile?.content).toContain('name: db-reader');
        expect(agentFile?.content).toContain("tools: ['Bash', 'Read']");
        expect(agentFile?.content).toContain("disallowedTools: ['Write', 'Edit']");
        expect(agentFile?.content).toContain('model: haiku');
        expect(agentFile?.content).toContain('permissionMode: dontAsk');
        expect(agentFile?.content).toContain('skills:');
        expect(agentFile?.content).toContain('  - sql-patterns');
        expect(agentFile?.content).toContain('  - data-analysis');
      });

      it('should emit maxTurns, memory, mcpServers, background and isolation in agent frontmatter', () => {
        const ast: Program = {
          ...createMinimalProgram(),
          blocks: [
            {
              type: 'Block',
              name: 'agents',
              content: {
                type: 'ObjectContent',
                properties: {
                  'bg-worker': {
                    description: 'Background data processor',
                    maxTurns: 50,
                    memory: 'project',
                    mcpServers: ['postgres', 'redis'],
                    background: true,
                    isolation: 'worktree',
                    content: 'Process data in the background.',
                  },
                },
                loc: createLoc(),
              },
              loc: createLoc(),
            },
          ],
        };

        const result = formatter.format(ast, { version: 'full' });
        const agentFile = result.additionalFiles?.find(
          (f) => f.path === '.claude/agents/bg-worker.md'
        );
        expect(agentFile).toBeDefined();
        expect(agentFile?.content).toContain('maxTurns: 50');
        expect(agentFile?.content).toContain('memory: project');
        expect(agentFile?.content).toContain("mcpServers: ['postgres', 'redis']");
        expect(agentFile?.content).toContain('background: true');
        expect(agentFile?.content).toContain('isolation: worktree');
      });

      it('should generate multiple agent files', () => {
        const ast: Program = {
          ...createMinimalProgram(),
          blocks: [
            {
              type: 'Block',
              name: 'agents',
              content: {
                type: 'ObjectContent',
                properties: {
                  'code-reviewer': {
                    description: 'Reviews code',
                    content: 'Review code carefully.',
                  },
                  debugger: {
                    description: 'Debug issues',
                    tools: ['Read', 'Edit', 'Bash'],
                    content: 'You are an expert debugger.',
                  },
                },
                loc: createLoc(),
              },
              loc: createLoc(),
            },
          ],
        };

        const result = formatter.format(ast, { version: 'full' });
        expect(result.additionalFiles).toBeDefined();

        const reviewerFile = result.additionalFiles?.find(
          (f) => f.path === '.claude/agents/code-reviewer.md'
        );
        const debuggerFile = result.additionalFiles?.find(
          (f) => f.path === '.claude/agents/debugger.md'
        );

        expect(reviewerFile).toBeDefined();
        expect(debuggerFile).toBeDefined();
        expect(debuggerFile?.content).toContain("tools: ['Read', 'Edit', 'Bash']");
      });

      it('should generate minimal agent with only required fields', () => {
        const ast: Program = {
          ...createMinimalProgram(),
          blocks: [
            {
              type: 'Block',
              name: 'agents',
              content: {
                type: 'ObjectContent',
                properties: {
                  'simple-agent': {
                    description: 'A simple agent',
                    content: 'Do simple tasks.',
                  },
                },
                loc: createLoc(),
              },
              loc: createLoc(),
            },
          ],
        };

        const result = formatter.format(ast, { version: 'full' });
        const agentFile = result.additionalFiles?.find(
          (f) => f.path === '.claude/agents/simple-agent.md'
        );
        expect(agentFile).toBeDefined();
        expect(agentFile?.content).toContain('name: simple-agent');
        expect(agentFile?.content).toContain('description: A simple agent');
        expect(agentFile?.content).not.toContain('tools:');
        expect(agentFile?.content).not.toContain('model:');
        expect(agentFile?.content).not.toContain('permissionMode:');
        expect(agentFile?.content).toContain('Do simple tasks.');
      });

      it('should serialize a single tool as a YAML array', () => {
        const ast: Program = {
          ...createMinimalProgram(),
          blocks: [
            {
              type: 'Block',
              name: 'agents',
              content: {
                type: 'ObjectContent',
                properties: {
                  'single-tool': {
                    description: 'Agent with one tool',
                    tools: ['Bash'],
                    model: 'sonnet',
                    content: { type: 'TextContent', value: 'Do one thing.' },
                  },
                },
                loc: { file: 'test.prs', line: 1, column: 1 },
              },
              loc: { file: 'test.prs', line: 1, column: 1 },
            },
          ],
        };

        const result = formatter.format(ast, { version: 'full' });
        const agentFile = result.additionalFiles?.find(
          (f) => f.path === '.claude/agents/single-tool.md'
        );
        expect(agentFile).toBeDefined();
        expect(agentFile?.content).toContain("tools: ['Bash']");
      });

      it('should not generate agent files in simple mode', () => {
        const ast: Program = {
          ...createMinimalProgram(),
          blocks: [
            {
              type: 'Block',
              name: 'agents',
              content: {
                type: 'ObjectContent',
                properties: {
                  'my-agent': {
                    description: 'An agent',
                    content: 'Agent content.',
                  },
                },
                loc: createLoc(),
              },
              loc: createLoc(),
            },
          ],
        };

        const result = formatter.format(ast, { version: 'simple' });
        expect(result.additionalFiles).toBeUndefined();
      });

      it('should not generate agent files in multifile mode', () => {
        const ast: Program = {
          ...createMinimalProgram(),
          blocks: [
            {
              type: 'Block',
              name: 'agents',
              content: {
                type: 'ObjectContent',
                properties: {
                  'my-agent': {
                    description: 'An agent',
                    content: 'Agent content.',
                  },
                },
                loc: createLoc(),
              },
              loc: createLoc(),
            },
          ],
        };

        const result = formatter.format(ast, { version: 'multifile' });
        const agentFile = result.additionalFiles?.find((f) => f.path.includes('.claude/agents/'));
        expect(agentFile).toBeUndefined();
      });

      it('should skip agents without description', () => {
        const ast: Program = {
          ...createMinimalProgram(),
          blocks: [
            {
              type: 'Block',
              name: 'agents',
              content: {
                type: 'ObjectContent',
                properties: {
                  'invalid-agent': {
                    content: 'No description provided.',
                  },
                  'valid-agent': {
                    description: 'Has description',
                    content: 'Agent content.',
                  },
                },
                loc: createLoc(),
              },
              loc: createLoc(),
            },
          ],
        };

        const result = formatter.format(ast, { version: 'full' });
        const invalidAgent = result.additionalFiles?.find(
          (f) => f.path === '.claude/agents/invalid-agent.md'
        );
        const validAgent = result.additionalFiles?.find(
          (f) => f.path === '.claude/agents/valid-agent.md'
        );

        expect(invalidAgent).toBeUndefined();
        expect(validAgent).toBeDefined();
      });

      it('should write model names missing from the catalog as-is', () => {
        const ast: Program = {
          ...createMinimalProgram(),
          blocks: [
            {
              type: 'Block',
              name: 'agents',
              content: {
                type: 'ObjectContent',
                properties: {
                  'test-agent': {
                    description: 'Test agent',
                    model: 'opusplan',
                    content: 'Test content.',
                  },
                },
                loc: createLoc(),
              },
              loc: createLoc(),
            },
          ],
        };

        const { result, agentFile } = formatAgentFile(ast, 'test-agent');
        expect(agentFile?.content).toContain('model: opusplan');
        expect(result.warnings?.some((w) => w.code === 'PS4004')).toBeFalsy();
      });

      it('should quote agent model names YAML cannot write bare', () => {
        const ast = createAgentsProgram({
          'gateway-agent': {
            description: 'Agent pinned to a gateway model',
            model: 'custom:team-a',
            content: 'Test content.',
          },
        });

        const { result, agentFile } = formatAgentFile(ast, 'gateway-agent');
        expect(agentFile?.content).toContain("model: 'custom:team-a'");
        expect(result.warnings?.some((w) => w.code === 'PS4004')).toBeFalsy();
      });

      it('should keep agent and skill bodies as written with verbatimMarkdown', () => {
        const body = 'Review the code.\n- first\n- second';
        const agents = createAgentsProgram({
          reviewer: { description: 'Reviews code', content: body },
        });
        const skills = createSkillsProgram({
          notes: { description: 'Notes', content: body },
        });

        const verbatimAgent = formatter
          .format(agents, { version: 'full', verbatimMarkdown: true })
          .additionalFiles?.find((file) => file.path === '.claude/agents/reviewer.md');
        const verbatimSkill = formatter
          .format(skills, { version: 'full', verbatimMarkdown: true })
          .additionalFiles?.find((file) => file.path === '.claude/skills/notes/SKILL.md');
        const { agentFile } = formatAgentFile(agents, 'reviewer');

        // The normalization puts a blank line between text and a list.
        expect(verbatimAgent?.content).toContain('Review the code.\n- first');
        expect(verbatimSkill?.content).toContain('Review the code.\n- first');
        expect(agentFile?.content).toContain('Review the code.\n\n- first');
      });

      it('should omit models from other providers with a PS4004 warning', () => {
        const ast = createAgentsProgram({
          'gpt-agent': {
            description: 'Agent pinned to an OpenAI model',
            model: 'gpt-6-sol',
            content: 'Test content.',
          },
        });

        const { result, agentFile } = formatAgentFile(ast, 'gpt-agent');
        expect(agentFile).toBeDefined();
        expect(agentFile?.content).not.toContain('model:');
        expect(result.warnings?.filter((w) => w.code === 'PS4004')).toEqual([
          expect.objectContaining({
            message: expect.stringContaining('Agent "gpt-agent": model "gpt-6-sol"'),
          }),
        ]);
      });

      it('should not let a model with a line break add frontmatter keys', () => {
        const ast = createAgentsProgram({
          'split-agent': {
            description: 'Agent with a multi-line model',
            model: 'opus\ntools: Bash',
            content: 'Test content.',
          },
        });

        const { result, agentFile } = formatAgentFile(ast, 'split-agent');
        expect(agentFile).toBeDefined();
        expect(agentFile?.content).not.toContain('model:');
        expect(agentFile?.content).not.toContain('tools: Bash');
        expect(result.warnings?.filter((w) => w.code === 'PS4004')).toEqual([
          expect.objectContaining({
            message: expect.stringContaining('has a line break or control character'),
          }),
        ]);
      });

      it('should map pinned models in agents and skills to Claude model ids', () => {
        const ast: Program = {
          ...createMinimalProgram(),
          blocks: [
            {
              type: 'Block',
              name: 'agents',
              content: {
                type: 'ObjectContent',
                properties: {
                  reviewer: {
                    description: 'Reviewer',
                    model: 'Claude Opus 4.5',
                    content: 'Review.',
                  },
                },
                loc: createLoc(),
              },
              loc: createLoc(),
            },
            {
              type: 'Block',
              name: 'skills',
              content: {
                type: 'ObjectContent',
                properties: {
                  deploy: {
                    description: 'Deploy to production',
                    model: 'sonnet-5',
                    content: 'Deploy.',
                  },
                },
                loc: createLoc(),
              },
              loc: createLoc(),
            },
          ],
        };

        const result = formatter.format(ast, { version: 'full' });
        const agentFile = result.additionalFiles?.find(
          (f) => f.path === '.claude/agents/reviewer.md'
        );
        const skillFile = result.additionalFiles?.find(
          (f) => f.path === '.claude/skills/deploy/SKILL.md'
        );
        expect(agentFile?.content).toContain('model: claude-opus-4-5-20251101');
        expect(skillFile?.content).toContain('model: claude-sonnet-5');
      });

      it('should validate permissionMode values', () => {
        const ast: Program = {
          ...createMinimalProgram(),
          blocks: [
            {
              type: 'Block',
              name: 'agents',
              content: {
                type: 'ObjectContent',
                properties: {
                  'agent-1': {
                    description: 'Valid permission',
                    permissionMode: 'acceptEdits',
                    content: 'Content.',
                  },
                  'agent-2': {
                    description: 'Invalid permission',
                    permissionMode: 'invalid-mode',
                    content: 'Content.',
                  },
                },
                loc: createLoc(),
              },
              loc: createLoc(),
            },
          ],
        };

        const result = formatter.format(ast, { version: 'full' });
        const agent1 = result.additionalFiles?.find((f) => f.path === '.claude/agents/agent-1.md');
        const agent2 = result.additionalFiles?.find((f) => f.path === '.claude/agents/agent-2.md');

        expect(agent1?.content).toContain('permissionMode: acceptEdits');
        expect(agent2?.content).not.toContain('permissionMode:');
      });

      it('should support all valid model types', () => {
        const ast: Program = {
          ...createMinimalProgram(),
          blocks: [
            {
              type: 'Block',
              name: 'agents',
              content: {
                type: 'ObjectContent',
                properties: {
                  'sonnet-agent': { description: 'Sonnet', model: 'sonnet', content: 'c' },
                  'opus-agent': { description: 'Opus', model: 'opus', content: 'c' },
                  'haiku-agent': { description: 'Haiku', model: 'haiku', content: 'c' },
                  'inherit-agent': { description: 'Inherit', model: 'inherit', content: 'c' },
                },
                loc: createLoc(),
              },
              loc: createLoc(),
            },
          ],
        };

        const result = formatter.format(ast, { version: 'full' });

        const sonnetAgent = result.additionalFiles?.find(
          (f) => f.path === '.claude/agents/sonnet-agent.md'
        );
        const opusAgent = result.additionalFiles?.find(
          (f) => f.path === '.claude/agents/opus-agent.md'
        );
        const haikuAgent = result.additionalFiles?.find(
          (f) => f.path === '.claude/agents/haiku-agent.md'
        );
        const inheritAgent = result.additionalFiles?.find(
          (f) => f.path === '.claude/agents/inherit-agent.md'
        );

        expect(sonnetAgent?.content).toContain('model: sonnet');
        expect(opusAgent?.content).toContain('model: opus');
        expect(haikuAgent?.content).toContain('model: haiku');
        expect(inheritAgent?.content).toContain('model: inherit');
      });
    });
  });

  describe('testing standards extraction for rule files', () => {
    it('should extract testing rules from standards block with nested object for rule file', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'standards',
            content: {
              type: 'ObjectContent',
              properties: {
                testing: {
                  framework: 'vitest',
                  coverage: 80,
                  pattern: 'AAA',
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
          {
            type: 'Block',
            name: 'guards',
            content: {
              type: 'ObjectContent',
              properties: {
                // globs as array, containing test patterns
                globs: ['**/*.spec.ts', '**/__tests__/**'],
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'full' });
      const testingRule = result.additionalFiles?.find((f) =>
        f.path.includes('.claude/rules/testing.md')
      );
      expect(testingRule).toBeDefined();
      expect(testingRule?.content).toContain('Use vitest for testing');
      expect(testingRule?.content).toContain('Target >80% coverage');
      expect(testingRule?.content).toContain('Follow AAA pattern');
    });

    it('should leave rule files empty when no standards are declared', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'guards',
            content: {
              type: 'ObjectContent',
              properties: {
                globs: ['**/*.spec.ts'],
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'full' });
      const testingRule = result.additionalFiles?.find((f) =>
        f.path.includes('.claude/rules/testing.md')
      );

      expect(testingRule).toBeDefined();
      expect(testingRule?.content.split('---').pop()?.trim()).toBe('# Testing rules and patterns');
    });

    it('should extract rule content from array-shaped standards categories', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'standards',
            content: {
              type: 'ObjectContent',
              properties: {
                typescript: ['Strict mode enabled', 'Named exports only, no default exports'],
                naming: ['Files: `kebab-case.ts`'],
                testing: ['Test files: `*.spec.ts` next to source', 'Framework: Vitest'],
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
          {
            type: 'Block',
            name: 'guards',
            content: {
              type: 'ObjectContent',
              properties: {
                globs: ['**/*.ts', '**/*.spec.ts'],
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'full' });
      const codeStyleRule = result.additionalFiles?.find((f) =>
        f.path.includes('.claude/rules/code-style.md')
      );
      const testingRule = result.additionalFiles?.find((f) =>
        f.path.includes('.claude/rules/testing.md')
      );

      expect(codeStyleRule?.content).toContain('- Strict mode enabled');
      expect(codeStyleRule?.content).toContain('- Named exports only, no default exports');
      expect(codeStyleRule?.content).toContain('- Files: `kebab-case.ts`');
      expect(testingRule?.content).toContain('- Test files: `*.spec.ts` next to source');
      expect(testingRule?.content).toContain('- Framework: Vitest');
      expect(testingRule?.content).not.toContain('Follow project testing conventions.');
    });

    it.each<[string, Record<string, Value>, string]>([
      [
        'start a list below its label',
        {
          typescript: { strictMode: true, exports: true },
          naming: { files: '- `kebab-case.ts`\n- `*.spec.ts`' },
        },
        '- Strict TypeScript, no `any` types\n- Named exports only\n- Files:\n  - `kebab-case.ts`\n  - `*.spec.ts`',
      ],
      [
        'leave out fields which are not set',
        { typescript: { exports: true }, naming: { classes: 'PascalCase' } },
        '- Named exports only',
      ],
      [
        'keep a file name behind its label',
        { typescript: { strictMode: true }, naming: { files: 'kebab-case' } },
        '- Strict TypeScript, no `any` types\n- Files: kebab-case',
      ],
    ])('should %s in the code style rule', (_name, standards, expected) => {
      const block = (name: string, properties: Record<string, Value>): Block => ({
        type: 'Block',
        name,
        content: { type: 'ObjectContent', properties, loc: createLoc() },
        loc: createLoc(),
      });
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [block('standards', standards), block('guards', { globs: ['**/*.ts'] })],
      };

      const result = formatter.format(ast, { version: 'full' });

      const rule = result.additionalFiles?.find((file) => file.path.endsWith('code-style.md'));
      expect(rule?.content.trimEnd().endsWith(`\n${expected}`)).toBe(true);
    });

    it('should use default testing rule content when no testing standards in rule file', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'standards',
            content: {
              type: 'ObjectContent',
              properties: {
                code: ['Write clean code'],
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
          {
            type: 'Block',
            name: 'guards',
            content: {
              type: 'ObjectContent',
              properties: {
                // globs as array, containing test patterns
                globs: ['**/*.spec.ts'],
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'full' });
      const testingRule = result.additionalFiles?.find((f) =>
        f.path.includes('.claude/rules/testing.md')
      );
      expect(testingRule).toBeDefined();
      // When no testing standards, default message should be used
      expect(testingRule?.content).toContain('testing conventions');
    });
  });

  describe('command file generation', () => {
    it('should emit argument-hint, allowed-tools and model for commands', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'shortcuts',
            content: {
              type: 'ObjectContent',
              properties: {
                '/migrate': {
                  prompt: true,
                  description: 'Migrate a module',
                  argumentHint: '<module>',
                  allowedTools: ['Read', 'Bash(git:*)'],
                  model: 'sonnet',
                  content: 'Migrate $ARGUMENTS.',
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'multifile' });
      const commandFile = result.additionalFiles?.find(
        (f) => f.path === '.claude/commands/migrate.md'
      );
      expect(commandFile?.content).toBe(
        [
          '---',
          "description: 'Migrate a module'",
          'argument-hint: <module>',
          "allowed-tools: 'Read, Bash(git:*)'",
          'model: sonnet',
          '---',
          '',
          'Migrate $ARGUMENTS.',
          '',
        ].join('\n')
      );
    });

    it('should keep commas inside parentheses of a tool string', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'agents',
            content: {
              type: 'ObjectContent',
              properties: {
                committer: {
                  description: 'Commits work',
                  tools: 'Read, Bash(git add:*, git commit:*)',
                  content: 'Commit the work.',
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'full' });
      const agentFile = result.additionalFiles?.find(
        (f) => f.path === '.claude/agents/committer.md'
      );
      expect(agentFile?.content).toContain("tools: ['Read', 'Bash(git add:*, git commit:*)']");
    });

    it('should generate command files in multifile mode for shortcuts with prompt: true', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'shortcuts',
            content: {
              type: 'ObjectContent',
              properties: {
                deploy: {
                  prompt: true,
                  description: 'Deploy the application',
                  content: 'Run deployment steps...',
                },
                '/review': 'Simple shortcut',
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'multifile' });
      expect(result.additionalFiles).toBeDefined();
      const commandFile = result.additionalFiles?.find(
        (f) => f.path === '.claude/commands/deploy.md'
      );
      expect(commandFile).toBeDefined();
      expect(commandFile?.content).toContain("description: 'Deploy the application'");
      expect(commandFile?.content).toContain('Run deployment steps...');

      // Simple string shortcuts should NOT generate command files
      const reviewFile = result.additionalFiles?.find(
        (f) => f.path === '.claude/commands/review.md'
      );
      expect(reviewFile).toBeUndefined();
    });

    it('should generate command files in full mode', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'shortcuts',
            content: {
              type: 'ObjectContent',
              properties: {
                test: {
                  content: 'Run all tests with coverage',
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'full' });
      expect(result.additionalFiles).toBeDefined();
      const commandFile = result.additionalFiles?.find(
        (f) => f.path === '.claude/commands/test.md'
      );
      expect(commandFile).toBeDefined();
      expect(commandFile?.content).toContain('Run all tests with coverage');
    });

    it('should not generate command files in simple mode', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'shortcuts',
            content: {
              type: 'ObjectContent',
              properties: {
                deploy: {
                  prompt: true,
                  description: 'Deploy',
                  content: 'Deploy steps...',
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'simple' });
      expect(result.additionalFiles).toBeUndefined();
    });

    it('should strip leading slashes from command names', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'shortcuts',
            content: {
              type: 'ObjectContent',
              properties: {
                '/deploy': {
                  prompt: true,
                  description: 'Deploy',
                  content: 'Deploy steps...',
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'multifile' });
      const commandFile = result.additionalFiles?.find(
        (f) => f.path === '.claude/commands/deploy.md'
      );
      expect(commandFile).toBeDefined();
    });

    it('should use command name as description fallback', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'shortcuts',
            content: {
              type: 'ObjectContent',
              properties: {
                build: {
                  content: 'Build the project',
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'multifile' });
      const commandFile = result.additionalFiles?.find(
        (f) => f.path === '.claude/commands/build.md'
      );
      expect(commandFile).toBeDefined();
      expect(commandFile?.content).toContain("description: 'build'");
    });

    it('should use double quotes when description contains apostrophe', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'shortcuts',
            content: {
              type: 'ObjectContent',
              properties: {
                test: {
                  prompt: true,
                  description: "Run the project's tests",
                  content: 'Test steps...',
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'multifile' });
      const commandFile = result.additionalFiles?.find(
        (f) => f.path === '.claude/commands/test.md'
      );
      expect(commandFile).toBeDefined();
      expect(commandFile?.content).toContain('"Run the project\'s tests"');
    });

    it('should generate command for shortcut with content but no prompt flag', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'shortcuts',
            content: {
              type: 'ObjectContent',
              properties: {
                'monitor-ci': {
                  description: 'Monitor CI pipeline',
                  content: 'You are the CI monitor orchestrator.',
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'full' });
      const commandFile = result.additionalFiles?.find(
        (f) => f.path === '.claude/commands/monitor-ci.md'
      );
      expect(commandFile).toBeDefined();
      expect(commandFile?.content).toContain("description: 'Monitor CI pipeline'");
      expect(commandFile?.content).toContain('You are the CI monitor orchestrator.');
    });
  });

  describe('examples section', () => {
    it('should render examples from @examples block', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'examples',
            content: {
              type: 'ObjectContent',
              properties: {
                'commit-message': {
                  input: 'Fix login bug',
                  output: 'fix(auth): resolve login redirect loop',
                  description: 'Shows conventional commit format',
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);
      expect(result.content).toContain('## Examples');
      expect(result.content).toContain('### Example: commit-message');
      expect(result.content).toContain('Shows conventional commit format');
      expect(result.content).toContain('**Input:**');
      expect(result.content).toContain('Fix login bug');
      expect(result.content).toContain('**Output:**');
      expect(result.content).toContain('fix(auth): resolve login redirect loop');
    });

    it('should not render examples section when no @examples block exists', () => {
      const ast = createMinimalProgram();
      const result = formatter.format(ast);
      expect(result.content).not.toContain('## Examples');
    });
  });

  describe('required context in rule files', () => {
    it('should render required context in generated rule files', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'guards',
            content: {
              type: 'ObjectContent',
              properties: {
                'auth-check': {
                  paths: ['src/auth/**/*.ts'],
                  description: 'Auth rules',
                  content: 'Always validate tokens',
                  __resolvedRequires: [
                    { name: 'api-validation', content: 'Validation rules content here...' },
                  ],
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'multifile' });
      const ruleFile = result.additionalFiles?.find(
        (f) => f.path === '.claude/rules/auth-check.md'
      );
      expect(ruleFile).toBeDefined();
      expect(ruleFile?.content).toContain('## Required Context');
      expect(ruleFile?.content).toContain('### api-validation');
      expect(ruleFile?.content).toContain('Validation rules content here...');
    });
  });

  describe('required context sanitization', () => {
    it('should strip newlines from guard dependency name', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'guards',
            content: {
              type: 'ObjectContent',
              properties: {
                'my-guard': {
                  paths: ['src/**/*.ts'],
                  description: 'Guard rules',
                  content: 'Guard content',
                  __resolvedRequires: [{ name: 'evil\nname\nhere', content: 'some content' }],
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'multifile' });
      const ruleFile = result.additionalFiles?.find((f) => f.path === '.claude/rules/my-guard.md');
      expect(ruleFile).toBeDefined();
      // The heading should not contain raw newlines
      expect(ruleFile?.content).toContain('### evil name here');
      expect(ruleFile?.content).not.toMatch(/### .*\n.*name/);
    });

    it('should strip --- from guard dependency name', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'guards',
            content: {
              type: 'ObjectContent',
              properties: {
                'my-guard': {
                  paths: ['src/**/*.ts'],
                  description: 'Guard rules',
                  content: 'Guard content',
                  __resolvedRequires: [{ name: 'bad---name', content: 'some content' }],
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'multifile' });
      const ruleFile = result.additionalFiles?.find((f) => f.path === '.claude/rules/my-guard.md');
      expect(ruleFile).toBeDefined();
      // The heading should not contain raw ---
      expect(ruleFile?.content).not.toContain('### bad---name');
      expect(ruleFile?.content).toContain('### bad\u2014name');
    });

    it('should escape --- at start of guard dependency content', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'guards',
            content: {
              type: 'ObjectContent',
              properties: {
                'my-guard': {
                  paths: ['src/**/*.ts'],
                  description: 'Guard rules',
                  content: 'Guard content',
                  __resolvedRequires: [{ name: 'dep', content: '---\nfrontmatter: true\n---' }],
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'multifile' });
      const ruleFile = result.additionalFiles?.find((f) => f.path === '.claude/rules/my-guard.md');
      expect(ruleFile).toBeDefined();
      // Content --- should be escaped
      expect(ruleFile?.content).toContain('\\---');
      // Should not have unescaped --- in the required context section (after the frontmatter block)
      const requiredContextIdx = ruleFile!.content.indexOf('## Required Context');
      const afterRequired = ruleFile!.content.substring(requiredContextIdx);
      expect(afterRequired).not.toMatch(/^---$/m);
    });

    it('should skip guard entries with path traversal names', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'guards',
            content: {
              type: 'ObjectContent',
              properties: {
                '../../../etc/passwd': {
                  paths: ['src/**/*.ts'],
                  description: 'Malicious guard',
                  content: 'Evil content',
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'multifile' });
      // Should not generate a rule file for the malicious name
      const maliciousFile = result.additionalFiles?.find((f) => f.path.includes('passwd'));
      expect(maliciousFile).toBeUndefined();
    });

    it('should strip heading markers from guard dependency name', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'guards',
            content: {
              type: 'ObjectContent',
              properties: {
                'my-guard': {
                  paths: ['src/**/*.ts'],
                  description: 'Guard rules',
                  content: 'Guard content',
                  __resolvedRequires: [{ name: '## heading injection', content: 'some content' }],
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'multifile' });
      const ruleFile = result.additionalFiles?.find((f) => f.path === '.claude/rules/my-guard.md');
      expect(ruleFile).toBeDefined();
      // Should not contain ## ## (double heading)
      expect(ruleFile?.content).not.toContain('### ## heading');
      expect(ruleFile?.content).toContain('### heading injection');
    });

    it('should filter out invalid __resolvedRequires entries at runtime', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'guards',
            content: {
              type: 'ObjectContent',
              properties: {
                'my-guard': {
                  paths: ['src/**/*.ts'],
                  description: 'Guard rules',
                  content: 'Guard content',
                  __resolvedRequires: [
                    null,
                    { name: 123, content: 'bad' },
                    { name: 'valid', content: 'Valid content' },
                  ],
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'multifile' });
      const ruleFile = result.additionalFiles?.find((f) => f.path === '.claude/rules/my-guard.md');
      expect(ruleFile).toBeDefined();
      expect(ruleFile?.content).toContain('### valid');
      expect(ruleFile?.content).toContain('Valid content');
    });
  });

  describe('getSkillBasePath', () => {
    it('should return .claude/skills', () => {
      const formatter = new ClaudeFormatter();
      expect(formatter.getSkillBasePath()).toBe('.claude/skills');
    });
  });

  describe('getSkillFileName', () => {
    it('should return SKILL.md', () => {
      const formatter = new ClaudeFormatter();
      expect(formatter.getSkillFileName()).toBe('SKILL.md');
    });
  });

  describe('outputDir override for skills', () => {
    it('writes skill file to custom outputDir path', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'skills',
            content: {
              type: 'ObjectContent',
              properties: {
                deploy: {
                  description: 'Deploy skill',
                  content: 'Deploy instructions',
                  __outputDir: 'skills/custom/deploy',
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'full' });
      const skillFile = result.additionalFiles?.find((f) => f.path.endsWith('SKILL.md'));
      expect(skillFile?.path).toBe('.claude/skills/custom/deploy/SKILL.md');
    });
  });

  describe('workflows', () => {
    it('should emit workflow files when @workflows block present', () => {
      const ast: Program = {
        type: 'Program',
        uses: [],
        extends: [],
        loc: createLoc(),
        blocks: [
          {
            type: 'Block',
            name: 'workflows',
            content: {
              type: 'ObjectContent',
              properties: {
                deploy: {
                  description: 'Deploy workflow',
                  content: 'Run deployment steps',
                },
                review: {
                  description: 'Review workflow',
                  content: 'Review code changes',
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };
      const result = formatter.format(ast, { version: 'full' });
      const deployFile = result.additionalFiles?.find(
        (f) => f.path === '.claude/workflows/deploy.md'
      );
      const reviewFile = result.additionalFiles?.find(
        (f) => f.path === '.claude/workflows/review.md'
      );
      expect(deployFile).toBeDefined();
      expect(deployFile?.content).toContain('# deploy');
      expect(deployFile?.content).toContain('> Deploy workflow');
      expect(reviewFile).toBeDefined();
    });

    it('should skip workflows with invalid names', () => {
      const ast: Program = {
        type: 'Program',
        uses: [],
        extends: [],
        loc: createLoc(),
        blocks: [
          {
            type: 'Block',
            name: 'workflows',
            content: {
              type: 'ObjectContent',
              properties: {
                'bad name!': {
                  description: 'Invalid',
                  content: 'test',
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };
      const result = formatter.format(ast, { version: 'full' });
      const badFile = result.additionalFiles?.find((f) => f.path.includes('bad name'));
      expect(badFile).toBeUndefined();
    });

    it('should skip workflows without description and content', () => {
      const ast: Program = {
        type: 'Program',
        uses: [],
        extends: [],
        loc: createLoc(),
        blocks: [
          {
            type: 'Block',
            name: 'workflows',
            content: {
              type: 'ObjectContent',
              properties: {
                empty: {},
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };
      const result = formatter.format(ast, { version: 'full' });
      const emptyFile = result.additionalFiles?.find(
        (f) => f.path === '.claude/workflows/empty.md'
      );
      expect(emptyFile).toBeUndefined();
    });
  });

  describe('hooks', () => {
    it('should emit settings.json with hooks when @hooks block present', () => {
      const ast: Program = {
        type: 'Program',
        uses: [],
        extends: [],
        loc: createLoc(),
        blocks: [
          {
            type: 'Block',
            name: 'hooks',
            content: {
              type: 'ObjectContent',
              properties: {
                'pre-commit': {
                  event: 'pre-commit',
                  command: ['echo', 'running pre-commit'],
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };
      const result = formatter.format(ast, { version: 'full' });
      const settingsFile = result.additionalFiles?.find((f) => f.path === '.claude/settings.json');
      expect(settingsFile).toBeDefined();
      const parsed = JSON.parse(settingsFile!.content) as Record<string, unknown>;
      expect(parsed).toHaveProperty('hooks');
    });
  });

  describe('MCP servers', () => {
    it('should emit .mcp.json in full mode', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'mcpServers',
            content: {
              type: 'ObjectContent',
              properties: {
                linear: {
                  transport: 'http',
                  url: 'https://mcp.linear.app/mcp',
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'full' });
      const mcpFile = result.additionalFiles?.find((file) => file.path === '.mcp.json');

      expect(mcpFile).toBeDefined();
      const parsed = JSON.parse(mcpFile!.content) as {
        mcpServers: Record<string, { type: string; url: string }>;
      };
      expect(parsed.mcpServers['linear']).toEqual({
        type: 'http',
        url: 'https://mcp.linear.app/mcp',
      });
    });
  });

  describe('custom standards keys', () => {
    it('should render custom @standards.git keys', () => {
      const ast = createStandardsProgram({
        git: {
          format: 'Conventional Commits',
          model: 'Open-source fork model, land changes via a Merge Request',
          branch: '(feat|fix)/{project}/{issue-id}',
          mergeRequest: {
            title: 'the merge commit message (short feat/fix summary)',
            description: 'states purpose and links the Jira issue',
          },
          requireReview: true,
          legacy: false,
          draft: null,
        },
      });

      const result = formatter.format(ast);

      expect(result.content).toContain('## Git Commits');
      expect(result.content).toContain('- Format: Conventional Commits');
      expect(result.content).toContain(
        '- Model: Open-source fork model, land changes via a Merge Request'
      );
      expect(result.content).toContain('- Branch: (feat|fix)/{project}/{issue-id}');
      expect(result.content).toContain(
        '- Merge Request: title: the merge commit message (short feat/fix summary), description: states purpose and links the Jira issue'
      );
      expect(result.content).toContain('- Require Review');
      expect(result.content).not.toContain('Legacy');
      expect(result.content).not.toContain('Draft');
    });

    it('should render custom @standards.config keys', () => {
      const ast = createStandardsProgram({
        config: {
          eslint: 'inherit from eslint.base.config.cjs',
          prettier: 'proseWrap: preserve',
        },
      });

      const result = formatter.format(ast);

      expect(result.content).toContain('## Config Files');
      expect(result.content).toContain('- ESLint: inherit from eslint.base.config.cjs');
      expect(result.content).toContain('- Prettier: proseWrap: preserve');
    });

    it('should render custom @standards.documentation keys', () => {
      const ast = createStandardsProgram({
        documentation: {
          verifyBefore: true,
          styleGuide: 'Use Diataxis structure',
          deprecated: false,
        },
      });

      const result = formatter.format(ast);

      expect(result.content).toContain('## Documentation');
      expect(result.content).toContain('- Review docs before changes');
      expect(result.content).toContain('- Style Guide: Use Diataxis structure');
      expect(result.content).not.toContain('Deprecated');
    });

    it('should prefer authored documentation prose over the default phrasing', () => {
      const ast = createStandardsProgram({
        documentation: {
          verifyBefore: 'read docs/architecture.md before touching the pipeline',
          verifyAfter: 'refresh docs/reference after any public API change',
          codeExamples: 'run every snippet before committing',
        },
      });

      const result = formatter.format(ast);

      expect(result.content).toContain('- read docs/architecture.md before touching the pipeline');
      expect(result.content).toContain('- refresh docs/reference after any public API change');
      expect(result.content).toContain('- run every snippet before committing');
      expect(result.content).not.toContain('Review docs before changes');
      expect(result.content).not.toContain('Update docs after changes');
      expect(result.content).not.toContain('Keep code examples accurate');
    });

    it('should render custom @standards.diagrams keys', () => {
      const ast = createStandardsProgram({
        diagrams: {
          format: 'Mermaid',
          layout: 'flowchart TB',
          renderPng: true,
        },
      });

      const result = formatter.format(ast);

      expect(result.content).toContain('## Diagrams');
      expect(result.content).toContain('- Use Mermaid for diagrams');
      expect(result.content).toContain('- Layout: flowchart TB');
      expect(result.content).toContain('- Render Png');
    });
  });

  describe('autoMode', () => {
    it('should include autoMode in settings when targetConfig.autoMode is set', () => {
      const ast = createMinimalProgram();
      const result = formatter.format(ast, {
        version: 'full',
        targetConfig: { autoMode: 'acceptEdits' },
      });
      const settingsFile = result.additionalFiles?.find((f) => f.path === '.claude/settings.json');
      expect(settingsFile).toBeDefined();
      const parsed = JSON.parse(settingsFile!.content) as Record<string, unknown>;
      expect(parsed).toHaveProperty('autoMode');
      expect(parsed['autoMode']).toBe('acceptEdits');
    });

    it('should not include autoMode when targetConfig.autoMode is not set', () => {
      const ast = createMinimalProgram();
      const result = formatter.format(ast, { version: 'full' });
      const settingsFile = result.additionalFiles?.find((f) => f.path === '.claude/settings.json');
      if (settingsFile) {
        const parsed = JSON.parse(settingsFile.content) as Record<string, unknown>;
        expect(parsed).not.toHaveProperty('autoMode');
      }
    });
  });

  describe('settings', () => {
    it('should write permissions, model, env and enabledPlugins to settings.json', () => {
      const result = formatter.format(createMinimalProgram(), {
        version: 'full',
        targetConfig: {
          settings: {
            model: 'claude-sonnet-4-5',
            permissions: { allow: ['Bash(npm run test:*)'], deny: ['Read(./.env)'] },
            env: { NODE_ENV: 'development' },
            enabledPlugins: { 'code-standards@acme': true },
          },
        },
      });

      const settingsFile = result.additionalFiles?.find((f) => f.path === '.claude/settings.json');
      expect(JSON.parse(settingsFile!.content)).toEqual({
        model: 'claude-sonnet-4-5',
        permissions: { allow: ['Bash(npm run test:*)'], deny: ['Read(./.env)'] },
        env: { NODE_ENV: 'development' },
        enabledPlugins: { 'code-standards@acme': true },
      });
      expect(result.warnings ?? []).toEqual([]);
    });

    it('should not write an empty permissions object', () => {
      const result = formatter.format(createMinimalProgram(), {
        version: 'full',
        targetConfig: { settings: { permissions: {} } },
      });

      expect(
        result.additionalFiles?.find((f) => f.path === '.claude/settings.json')
      ).toBeUndefined();
    });

    it('should not write settings outside the full version', () => {
      const result = formatter.format(createMinimalProgram(), {
        version: 'multifile',
        targetConfig: { settings: { model: 'claude-sonnet-4-5' } },
      });

      expect(
        result.additionalFiles?.find((f) => f.path === '.claude/settings.json')
      ).toBeUndefined();
    });
  });
});

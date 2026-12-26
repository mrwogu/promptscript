import { describe, expect, it, beforeEach } from 'vitest';
import { parseDocument } from 'yaml';
import { createBlockBody, type Program, type SourceLocation, type Value } from '@promptscript/core';
import { CodexFormatter } from '../formatters/codex.js';
import { CrushFormatter } from '../formatters/crush.js';
import { WindsurfFormatter } from '../formatters/windsurf.js';
import { MarkdownInstructionFormatter } from '../markdown-instruction-formatter.js';
import type { MarkdownFormatterConfig } from '../markdown-instruction-formatter.js';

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

const createDefaultConfig = (
  overrides?: Partial<MarkdownFormatterConfig>
): MarkdownFormatterConfig => ({
  name: 'test-formatter',
  outputPath: 'TEST.md',
  description: 'Test formatter',
  defaultConvention: 'markdown',
  mainFileHeader: '# TEST.md',
  dotDir: '.test',
  skillFileName: 'SKILL.md',
  hasAgents: false,
  hasCommands: true,
  hasSkills: true,
  ...overrides,
});

class TestFormatter extends MarkdownInstructionFormatter {
  constructor(config?: Partial<MarkdownFormatterConfig>) {
    super(createDefaultConfig(config));
  }
}

class FrontmatterTestFormatter extends TestFormatter {
  protected override generateFrontmatter(): string {
    return '---\nscope: test\n---';
  }
}

describe('MarkdownInstructionFormatter', () => {
  let formatter: TestFormatter;

  beforeEach(() => {
    formatter = new TestFormatter();
  });

  describe('basic properties', () => {
    it('should expose name, outputPath, description from config', () => {
      expect(formatter.name).toBe('test-formatter');
      expect(formatter.outputPath).toBe('TEST.md');
      expect(formatter.description).toBe('Test formatter');
      expect(formatter.defaultConvention).toBe('markdown');
    });
  });

  describe('format', () => {
    it('should produce header in simple mode', () => {
      const ast = createMinimalProgram();
      const result = formatter.format(ast);
      expect(result.path).toBe('TEST.md');
      expect(result.content).toContain('# TEST.md');
    });

    it('should default to full mode', () => {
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

    it('should support multifile mode', () => {
      const ast = createMinimalProgram();
      const result = formatter.format(ast, { version: 'multifile' });
      expect(result.path).toBe('TEST.md');
    });

    it('should support full mode', () => {
      const ast = createMinimalProgram();
      const result = formatter.format(ast, { version: 'full' });
      expect(result.path).toBe('TEST.md');
    });
  });

  describe('frontmatter generation', () => {
    it.each(['simple', 'full'] as const)(
      'should include subclass frontmatter in %s mode',
      (version) => {
        const frontmatterFormatter = new FrontmatterTestFormatter();

        const result = frontmatterFormatter.format(createMinimalProgram(), { version });

        expect(result.content).toMatch(/^---\nscope: test\n---/);
      }
    );
  });

  describe('MCP config generation', () => {
    it('should generate JSON config with the configured path', () => {
      const mcpFormatter = new TestFormatter({ mcpConfigPath: '.test/mcp.json' });
      const ast: Program = {
        ...createMinimalProgram(),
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
        ],
      };

      const result = mcpFormatter.format(ast, { version: 'multifile' });
      const mcpFile = result.additionalFiles?.find((file) => file.path === '.test/mcp.json');
      const parsed = JSON.parse(mcpFile!.content) as {
        mcpServers: Record<string, Record<string, unknown>>;
      };

      expect(mcpFile).toBeDefined();
      expect(parsed.mcpServers['remote']!['url']).toBe('https://example.com/mcp');
    });

    it('should generate TOML config with the configured path', () => {
      const mcpFormatter = new TestFormatter({
        mcpConfigPath: '.test/mcp.toml',
        mcpConfigFormat: 'toml',
      });
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'mcpServers',
            content: {
              type: 'ObjectContent',
              properties: {
                local: { command: ['node', 'server.mjs'] },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = mcpFormatter.format(ast, { version: 'full' });
      const mcpFile = result.additionalFiles?.find((file) => file.path === '.test/mcp.toml');

      expect(mcpFile).toBeDefined();
      expect(mcpFile!.content).toContain('[mcp_servers.local]');
      expect(mcpFile!.content).toContain('command = ["node", "server.mjs"]');
    });
  });

  describe('section extraction', () => {
    it('should extract project from @identity', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'identity',
            content: { type: 'TextContent', value: 'A test project.', loc: createLoc() },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);
      expect(result.content).toContain('Project');
      expect(result.content).toContain('A test project.');
    });

    it('should extract tech stack from @context', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'context',
            content: {
              type: 'ObjectContent',
              properties: {
                languages: ['TypeScript', 'Python'],
                runtime: 'Node.js 20',
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);
      expect(result.content).toContain('Tech Stack');
      expect(result.content).toContain('TypeScript');
      expect(result.content).toContain('Node.js 20');
    });

    it('should render context section from @context text when @identity exists', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'identity',
            content: {
              type: 'TextContent',
              value: 'You are an expert developer.',
              loc: createLoc(),
            },
            loc: createLoc(),
          },
          {
            type: 'Block',
            name: 'context',
            content: {
              type: 'MixedContent',
              text: {
                type: 'TextContent',
                value:
                  '## Architecture\n\n```mermaid\nflowchart LR\n  A --> B\n```\n\n## Key Libraries\n\n- Parser: Chevrotain\n- Testing: Vitest',
                loc: createLoc(),
              },
              properties: { languages: ['TypeScript'] },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);
      // Context section should contain remaining text after Architecture extraction
      expect(result.content).toContain('## Context');
      expect(result.content).toContain('Key Libraries');
      expect(result.content).toContain('Chevrotain');
      // Architecture should still be rendered separately
      expect(result.content).toContain('flowchart');
      // ## headings in context text should be downgraded to ###
      expect(result.content).toContain('### Key Libraries');
    });

    it('should render @context text so list items stay flat', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'identity',
            content: {
              type: 'TextContent',
              value: 'You are an expert developer.',
              loc: createLoc(),
            },
            loc: createLoc(),
          },
          {
            type: 'Block',
            name: 'context',
            content: {
              type: 'MixedContent',
              text: {
                type: 'TextContent',
                // The parser strips the common block indent, so the text
                // arrives at the formatter without authoring indentation
                value: '## Key Libraries\n\n- Parser: Chevrotain\n- Testing: Vitest',
                loc: createLoc(),
              },
              properties: { languages: ['TypeScript'] },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);
      expect(result.content).toContain(
        '## Context\n\n### Key Libraries\n\n- Parser: Chevrotain\n- Testing: Vitest'
      );
      expect(result.content).not.toContain('  - Testing: Vitest');
    });

    it('should not render context section when @identity is absent', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'context',
            content: {
              type: 'MixedContent',
              text: {
                type: 'TextContent',
                value:
                  '## Architecture\n\n```mermaid\nflowchart LR\n  A --> B\n```\n\n## Notes\n\nExtra info.',
                loc: createLoc(),
              },
              properties: { languages: ['Go'] },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);
      // Architecture should still be extracted
      expect(result.content).toContain('flowchart');
      // Should not have a Context section heading (project fallback handles the text)
      expect(result.content).not.toMatch(/## Context/);
    });

    it('should not render context section when @context has no text', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'identity',
            content: {
              type: 'TextContent',
              value: 'You are an expert developer.',
              loc: createLoc(),
            },
            loc: createLoc(),
          },
          {
            type: 'Block',
            name: 'context',
            content: {
              type: 'ObjectContent',
              properties: { languages: ['TypeScript'], runtime: 'Node.js 20' },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);
      // Should have tech stack but not a Context section
      expect(result.content).toContain('Tech Stack');
      expect(result.content).not.toMatch(/## Context/);
    });

    it('should extract restrictions from ArrayContent', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'restrictions',
            content: {
              type: 'ArrayContent',
              elements: ['No any types', 'No default exports'],
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);
      expect(result.content).toContain('No any types');
      expect(result.content).toContain('No default exports');
    });

    it('should extract restrictions from TextContent', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'restrictions',
            content: {
              type: 'TextContent',
              value: '- No any types\n- No default exports',
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);
      expect(result.content).toContain('No any types');
    });

    it('should extract restrictions from ObjectContent with items', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'restrictions',
            content: {
              type: 'ObjectContent',
              properties: {
                items: ['No any types', 'No default exports'],
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);
      expect(result.content).toContain('No any types');
    });
  });

  describe('section name customization', () => {
    it('should use default section names', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'restrictions',
            content: {
              type: 'ArrayContent',
              elements: ['No foo'],
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);
      expect(result.content).toContain('## Restrictions');
    });

    it('should use custom section names from config', () => {
      const customFormatter = new TestFormatter({
        sectionNames: { restrictions: "Don'ts" },
      });

      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'restrictions',
            content: {
              type: 'ArrayContent',
              elements: ['No foo'],
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = customFormatter.format(ast);
      expect(result.content).toContain("## Don'ts");
      expect(result.content).not.toContain('## Restrictions');
    });

    it('should prefer source section titles without dropping block content', () => {
      const customFormatter = new TestFormatter({
        sectionNames: { restrictions: "Don'ts" },
      });
      const loc = createLoc();
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'restrictions',
            content: {
              type: 'ArrayContent',
              elements: ['No foo', 'No bar'],
              loc,
            },
            canonicalBody: createBlockBody(
              [
                {
                  type: 'PresentationEntry',
                  title: 'Forbidden Practices',
                  source: 'explicit',
                  loc,
                  titleLoc: loc,
                },
              ],
              loc
            ),
            loc,
          },
        ],
      };

      const result = customFormatter.format(ast);

      expect(result.content).toContain('## Forbidden Practices');
      expect(result.content).toContain('No foo');
      expect(result.content).toContain('No bar');
      expect(result.content).not.toContain("## Don'ts");
    });

    it('should keep XML section keys stable when source titles are overridden', () => {
      const loc = createLoc();
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'restrictions',
            content: {
              type: 'ArrayContent',
              elements: ['No foo'],
              loc,
            },
            canonicalBody: createBlockBody(
              [
                {
                  type: 'PresentationEntry',
                  title: 'Forbidden Practices',
                  source: 'explicit',
                  loc,
                  titleLoc: loc,
                },
              ],
              loc
            ),
            loc,
          },
        ],
      };

      const result = formatter.format(ast, { convention: 'xml' });

      expect(result.content).toContain('<restrictions>');
      expect(result.content).not.toContain('<forbidden-practices>');
      expect(result.content).toContain('No foo');
    });
  });

  describe('restrictions transform', () => {
    it('should not transform by default', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'restrictions',
            content: {
              type: 'ArrayContent',
              elements: ['Never use any'],
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);
      expect(result.content).toContain('Never use any');
    });

    it('should apply restrictionsTransform when configured', () => {
      const customFormatter = new TestFormatter({
        restrictionsTransform: (s: string) => s.replace(/^Never\s+/i, "Don't "),
      });

      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'restrictions',
            content: {
              type: 'ArrayContent',
              elements: ['Never use any'],
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = customFormatter.format(ast);
      expect(result.content).toContain("Don't use any");
      expect(result.content).not.toContain('Never use any');
    });
  });

  describe('yamlString helper', () => {
    it('should not quote simple strings', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'skills',
            content: {
              type: 'ObjectContent',
              properties: {
                test: {
                  description: 'simple description',
                  content: 'test content',
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'full' });
      const skillFile = result.additionalFiles?.find((f) => f.path.includes('SKILL.md'));
      expect(skillFile?.content).toContain('description: simple description');
    });

    it('should emit argument-hint in skill frontmatter when specified', () => {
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
                  argumentHint: '<environment>',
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
      const skillFile = result.additionalFiles?.find((f) => f.path.includes('SKILL.md'));
      expect(skillFile?.content).toContain('argument-hint: <environment>');
    });

    it('should not emit argument-hint when not specified', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'skills',
            content: {
              type: 'ObjectContent',
              properties: {
                test: {
                  description: 'simple description',
                  content: 'test content',
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'full' });
      const skillFile = result.additionalFiles?.find((f) => f.path.includes('SKILL.md'));
      expect(skillFile?.content).not.toContain('argument-hint');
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
                deploy: {
                  description: 'Deploy to production',
                  argumentHint: '<environment>',
                  content: 'Deploy instructions.',
                  __rawFrontmatter:
                    'name: deploy\ndescription: Deploy to production\nargument-hint: <environment>\ncustom-field: preserved',
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'full' });
      const skillFile = result.additionalFiles?.find((f) => f.path.includes('SKILL.md'));
      expect(skillFile).toBeDefined();
      // Should use raw frontmatter instead of reconstructing
      expect(skillFile?.content).toContain('custom-field: preserved');
      expect(skillFile?.content).toContain('description: Deploy to production');
      // Verify frontmatter delimiters wrap raw content
      expect(skillFile?.content).toMatch(/^---\n.*custom-field: preserved.*\n---/s);
    });

    it.each([
      ['codex', () => new CodexFormatter()],
      ['windsurf', () => new WindsurfFormatter()],
      ['crush', () => new CrushFormatter()],
    ])('should emit valid skill frontmatter for %s with flow mappings and ...', (_name, make) => {
      const targetFormatter = make();
      const cases: Array<[string, string, Record<string, string>]> = [
        [
          'single-line flow mapping',
          '{ name: s, description: d }',
          { name: 's', description: 'd' },
        ],
        ['flow mapping missing description', '{ name: s }', { name: 's', description: 'd' }],
        ['empty flow mapping', '{}', { name: 's', description: 'd' }],
        ['empty flow mapping with document end marker', '{}\n...', { name: 's', description: 'd' }],
        [
          'flow mapping missing name and description',
          '{ license: MIT }',
          { name: 's', description: 'd', license: 'MIT' },
        ],
        [
          'multiline flow mapping',
          '{\n  name: s,\n  description: d\n}',
          { name: 's', description: 'd' },
        ],
        [
          'flow mapping with document end marker',
          '{ name: s, description: d }\n...',
          { name: 's', description: 'd' },
        ],
        [
          'block mapping missing description with document end marker',
          'name: s\n...',
          { name: 's', description: 'd' },
        ],
      ];

      for (const [label, raw, expected] of cases) {
        const ast: Program = {
          ...createMinimalProgram(),
          blocks: [
            {
              type: 'Block',
              name: 'skills',
              content: {
                type: 'ObjectContent',
                properties: {
                  s: {
                    description: 'd',
                    content: 'Text.',
                    __rawFrontmatter: raw,
                  },
                },
                loc: createLoc(),
              },
              loc: createLoc(),
            },
          ],
        };

        const result = targetFormatter.format(ast, { version: 'full' });
        const skillFile = result.additionalFiles?.find((f) => f.path.endsWith('s/SKILL.md'));
        expect(skillFile, label).toBeDefined();
        const frontmatter = skillFile!.content.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '';
        const document = parseDocument(frontmatter, { uniqueKeys: true });
        expect(document.errors, `${label}: ${frontmatter}`).toEqual([]);
        expect(document.toJS(), label).toEqual(expected);
      }

      const preservedCases: Array<[string, string, string[]]> = [
        [
          'large integer in flow mapping',
          '{ name: s, custom-id: 9007199254740993 }',
          ['name: s', 'description: d', 'custom-id: 9007199254740993'],
        ],
        [
          'comments around empty flow mapping',
          '# before\n{} # after\n... # end',
          ['# before', 'name: s', 'description: d', '# after', '... # end'],
        ],
      ];

      for (const [label, raw, expectedLines] of preservedCases) {
        const ast: Program = {
          ...createMinimalProgram(),
          blocks: [
            {
              type: 'Block',
              name: 'skills',
              content: {
                type: 'ObjectContent',
                properties: {
                  s: {
                    description: 'd',
                    content: 'Text.',
                    __rawFrontmatter: raw,
                  },
                },
                loc: createLoc(),
              },
              loc: createLoc(),
            },
          ],
        };

        const result = targetFormatter.format(ast, { version: 'full' });
        const skillFile = result.additionalFiles?.find((f) => f.path.endsWith('s/SKILL.md'));
        expect(skillFile, label).toBeDefined();
        const frontmatter = skillFile!.content.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '';
        const document = parseDocument(frontmatter, { uniqueKeys: true, intAsBigInt: true });
        expect(document.errors, `${label}: ${frontmatter}`).toEqual([]);
        for (const expectedLine of expectedLines) {
          expect(frontmatter, label).toContain(expectedLine);
        }
      }
    });

    it('should quote strings with special characters', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'skills',
            content: {
              type: 'ObjectContent',
              properties: {
                test: {
                  description: "it's a test: value",
                  content: 'test content',
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'full' });
      const skillFile = result.additionalFiles?.find((f) => f.path.includes('SKILL.md'));
      expect(skillFile?.content).toContain('"it\'s a test: value"');
    });
  });

  describe('multifile mode', () => {
    it('should not include skills in multifile when skillsInMultifile is false', () => {
      const customFormatter = new TestFormatter({ skillsInMultifile: false });
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'skills',
            content: {
              type: 'ObjectContent',
              properties: {
                test: { description: 'desc', content: 'content' },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = customFormatter.format(ast, { version: 'multifile' });
      const skillFile = result.additionalFiles?.find((f) => f.path.includes('SKILL.md'));
      expect(skillFile).toBeUndefined();
    });

    it('should include skills in multifile when skillsInMultifile is true', () => {
      const customFormatter = new TestFormatter({ skillsInMultifile: true });
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'skills',
            content: {
              type: 'ObjectContent',
              properties: {
                test: { description: 'desc', content: 'content' },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = customFormatter.format(ast, { version: 'multifile' });
      const skillFile = result.additionalFiles?.find((f) => f.path.includes('SKILL.md'));
      expect(skillFile).toBeDefined();
    });
  });

  describe('full mode', () => {
    it('should include skills in full mode', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'skills',
            content: {
              type: 'ObjectContent',
              properties: {
                test: { description: 'desc', content: 'content' },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'full' });
      const skillFile = result.additionalFiles?.find((f) => f.path.includes('SKILL.md'));
      expect(skillFile).toBeDefined();
      expect(skillFile?.path).toBe('.test/skills/test/SKILL.md');
    });

    it('should include agents in full mode when hasAgents is true', () => {
      const agentFormatter = new TestFormatter({ hasAgents: true });
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'agents',
            content: {
              type: 'ObjectContent',
              properties: {
                helper: {
                  description: 'A helper agent',
                  content: 'Help with tasks',
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = agentFormatter.format(ast, { version: 'full' });
      const agentFile = result.additionalFiles?.find((f) => f.path.includes('agents'));
      expect(agentFile).toBeDefined();
      expect(agentFile?.path).toBe('.test/agents/helper.md');
    });

    it('should skip agents whose name is unsafe for a file path', () => {
      const agentFormatter = new TestFormatter({ hasAgents: true });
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
                helper: { description: 'A helper agent', content: 'Help with tasks' },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = agentFormatter.format(ast, { version: 'full' });

      const paths = result.additionalFiles?.map((f) => f.path) ?? [];
      expect(paths).toContain('.test/agents/helper.md');
      expect(paths.some((p) => p.includes('..'))).toBe(false);
    });

    it('should not include agents when hasAgents is false', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'agents',
            content: {
              type: 'ObjectContent',
              properties: {
                helper: {
                  description: 'A helper agent',
                  content: 'Help with tasks',
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'full' });
      const agentFile = result.additionalFiles?.find((f) => f.path.includes('agents'));
      expect(agentFile).toBeUndefined();
    });
  });

  describe('skill file generation', () => {
    it('should use configured skillFileName', () => {
      const lowercaseFormatter = new TestFormatter({ skillFileName: 'skill.md' });
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'skills',
            content: {
              type: 'ObjectContent',
              properties: {
                test: { description: 'desc', content: 'content' },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = lowercaseFormatter.format(ast, { version: 'full' });
      const skillFile = result.additionalFiles?.find((f) => f.path.includes('skill.md'));
      expect(skillFile).toBeDefined();
      expect(skillFile?.path).toBe('.test/skills/test/skill.md');
    });
  });

  describe('command file generation', () => {
    it('should generate command files in dotDir/commands/', () => {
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
                  description: 'Run build',
                  prompt: true,
                  content: 'Build the project.',
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'multifile' });
      const cmdFile = result.additionalFiles?.find((f) => f.path.includes('commands'));
      expect(cmdFile).toBeDefined();
      expect(cmdFile?.path).toBe('.test/commands/build.md');
      expect(cmdFile?.content).toContain('description: Run build');
    });
  });

  describe('getSkillBasePath', () => {
    it('should return dotDir/skills from config', () => {
      expect(formatter.getSkillBasePath()).toBe('.test/skills');
    });
  });

  describe('getSkillFileName', () => {
    it('should return skillFileName from config', () => {
      expect(formatter.getSkillFileName()).toBe('SKILL.md');
    });

    it('should return lowercase skill.md when configured', () => {
      const lowercaseFormatter = new TestFormatter({ skillFileName: 'skill.md' });
      expect(lowercaseFormatter.getSkillFileName()).toBe('skill.md');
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
                greeting: {
                  input: 'Say hello',
                  output: 'Hello, world!',
                  description: 'A simple greeting',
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
      expect(result.content).toContain('### Example: greeting');
      expect(result.content).toContain('A simple greeting');
      expect(result.content).toContain('**Input:**');
      expect(result.content).toContain('Say hello');
      expect(result.content).toContain('**Output:**');
      expect(result.content).toContain('Hello, world!');
    });

    it('should not render examples section when no @examples block', () => {
      const ast = createMinimalProgram();
      const result = formatter.format(ast);
      expect(result.content).not.toContain('## Examples');
    });

    it('should render multiple examples', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'examples',
            content: {
              type: 'ObjectContent',
              properties: {
                first: { input: 'in1', output: 'out1' },
                second: { input: 'in2', output: 'out2' },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);
      expect(result.content).toContain('### Example: first');
      expect(result.content).toContain('### Example: second');
    });

    it('should omit description line when not present', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'examples',
            content: {
              type: 'ObjectContent',
              properties: {
                basic: { input: 'in', output: 'out' },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);
      expect(result.content).toContain('### Example: basic');
      expect(result.content).toContain('**Input:**');
      // No description line between header and Input
      const lines = result.content.split('\n');
      const headerIdx = lines.findIndex((l: string) => l.includes('### Example: basic'));
      // Next non-empty line after header should be **Input:**
      const afterHeader = lines.slice(headerIdx + 1).filter((l: string) => l.trim() !== '');
      expect(afterHeader[0]).toContain('**Input:**');
    });
  });

  describe('skill-level examples in SKILL.md', () => {
    it('should render examples section in SKILL.md when skill has examples', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'skills',
            content: {
              type: 'ObjectContent',
              properties: {
                review: {
                  description: 'Review code',
                  content: 'Review instructions.',
                  examples: {
                    'simple-review': {
                      input: 'Review this function',
                      output: 'LGTM - the function looks good.',
                      description: 'A basic code review',
                    },
                  },
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'full' });
      const skillFile = result.additionalFiles?.find((f) => f.path.includes('SKILL.md'));
      expect(skillFile).toBeDefined();
      expect(skillFile?.content).toContain('## Examples');
      expect(skillFile?.content).toContain('### Example: simple-review');
      expect(skillFile?.content).toContain('A basic code review');
      expect(skillFile?.content).toContain('**Input:**');
      expect(skillFile?.content).toContain('Review this function');
      expect(skillFile?.content).toContain('**Output:**');
      expect(skillFile?.content).toContain('LGTM - the function looks good.');
    });

    it('should not render examples section in SKILL.md when skill has no examples', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'skills',
            content: {
              type: 'ObjectContent',
              properties: {
                test: {
                  description: 'A skill',
                  content: 'Do stuff.',
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'full' });
      const skillFile = result.additionalFiles?.find((f) => f.path.includes('SKILL.md'));
      expect(skillFile).toBeDefined();
      expect(skillFile?.content).not.toContain('## Examples');
    });

    it('should sanitize newlines in example description', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'skills',
            content: {
              type: 'ObjectContent',
              properties: {
                review: {
                  description: 'Review code',
                  content: 'Review instructions.',
                  examples: {
                    multiline: {
                      input: 'input text',
                      output: 'output text',
                      description: 'Line one\nLine two\r\nLine three',
                    },
                  },
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'full' });
      const skillFile = result.additionalFiles?.find((f) => f.path.includes('SKILL.md'));
      expect(skillFile).toBeDefined();
      // Newlines should be replaced with spaces
      expect(skillFile?.content).toContain('Line one Line two Line three');
      expect(skillFile?.content).not.toMatch(/Line one\n/);
    });

    it('should escalate code fences when content contains triple backticks', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'examples',
            content: {
              type: 'ObjectContent',
              properties: {
                'code-example': {
                  input: 'Show me a code block:\n```js\nconsole.log("hi")\n```',
                  output: 'Here is the code block.',
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);
      // The input contains ``` so the outer fence should be ````
      expect(result.content).toContain('````');
    });

    it('should omit description in SKILL.md example when not present', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'skills',
            content: {
              type: 'ObjectContent',
              properties: {
                review: {
                  description: 'Review code',
                  content: 'Review instructions.',
                  examples: {
                    basic: {
                      input: 'input text',
                      output: 'output text',
                    },
                  },
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'full' });
      const skillFile = result.additionalFiles?.find((f) => f.path.includes('SKILL.md'));
      expect(skillFile).toBeDefined();
      const content = skillFile!.content;
      const lines = content.split('\n');
      const headerIdx = lines.findIndex((l: string) => l.includes('### Example: basic'));
      // Next non-empty line after header should be **Input:** (no description)
      const afterHeader = lines.slice(headerIdx + 1).filter((l: string) => l.trim() !== '');
      expect(afterHeader[0]).toContain('**Input:**');
    });
  });

  describe('requiredContext section', () => {
    it('should not include required context in main output', () => {
      const ast = createMinimalProgram();
      const result = formatter.format(ast);
      // Required context is rendered per-guard in multifile mode, not in main output
      expect(result.content).not.toContain('Required Context');
    });
  });

  describe('dotDir configuration', () => {
    it('should use configured dotDir for file paths', () => {
      const customFormatter = new TestFormatter({ dotDir: '.custom' });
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
                  description: 'Test cmd',
                  prompt: true,
                  content: 'Run tests.',
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = customFormatter.format(ast, { version: 'multifile' });
      const cmdFile = result.additionalFiles?.find((f) => f.path.includes('commands'));
      expect(cmdFile?.path).toBe('.custom/commands/test.md');
    });
  });

  describe('command name path traversal', () => {
    it('should reject command names containing ../', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'shortcuts',
            content: {
              type: 'ObjectContent',
              properties: {
                '../evil': {
                  description: 'Evil cmd',
                  prompt: true,
                  content: 'Malicious content.',
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'multifile' });
      const cmdFiles = result.additionalFiles?.filter((f) => f.path.includes('commands')) ?? [];
      expect(cmdFiles).toHaveLength(0);
    });

    it('should reject command names containing forward slash', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'shortcuts',
            content: {
              type: 'ObjectContent',
              properties: {
                'sub/dir': {
                  description: 'Subdir cmd',
                  prompt: true,
                  content: 'Content.',
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'multifile' });
      const cmdFiles = result.additionalFiles?.filter((f) => f.path.includes('commands')) ?? [];
      expect(cmdFiles).toHaveLength(0);
    });

    it('should reject command names containing backslash', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'shortcuts',
            content: {
              type: 'ObjectContent',
              properties: {
                'sub\\dir': {
                  description: 'Backslash cmd',
                  prompt: true,
                  content: 'Content.',
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'multifile' });
      const cmdFiles = result.additionalFiles?.filter((f) => f.path.includes('commands')) ?? [];
      expect(cmdFiles).toHaveLength(0);
    });

    it('should accept safe command names', () => {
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
                  description: 'Build cmd',
                  prompt: true,
                  content: 'Build the project.',
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'multifile' });
      const cmdFile = result.additionalFiles?.find((f) => f.path === '.test/commands/build.md');
      expect(cmdFile).toBeDefined();
    });

    it('should reject unsafe command names in TextContent multiline path', () => {
      // Covers isSafeName check at line 307 for TextContent with multiline content
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'shortcuts',
            content: {
              type: 'ObjectContent',
              properties: {
                '../evil': {
                  type: 'TextContent',
                  value: 'Line one\nLine two',
                  loc: createLoc(),
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'multifile' });
      const cmdFiles = result.additionalFiles?.filter((f) => f.path.includes('commands')) ?? [];
      expect(cmdFiles).toHaveLength(0);
    });

    it('should accept safe command names in TextContent multiline path', () => {
      // Covers the positive branch of isSafeName at line 307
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
                  type: 'TextContent',
                  value: 'Step one\nStep two',
                  loc: createLoc(),
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'multifile' });
      const cmdFile = result.additionalFiles?.find((f) => f.path === '.test/commands/deploy.md');
      expect(cmdFile).toBeDefined();
      expect(cmdFile?.content).toContain('Step one');
    });
  });

  describe('custom standards keys', () => {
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

    it('should render custom @standards.documentation keys', () => {
      const ast = createStandardsProgram({
        documentation: {
          verifyBefore: true,
          styleGuide: 'Use Diataxis structure',
          reviewChecklist: { author: 'self-review', reviewer: 'docs-owner' },
          deprecated: false,
          draft: null,
        },
      });

      const result = formatter.format(ast);

      expect(result.content).toContain('## Documentation');
      expect(result.content).toContain('- Review docs before changes');
      expect(result.content).toContain('- Style Guide: Use Diataxis structure');
      expect(result.content).toContain(
        '- Review Checklist: author: self-review, reviewer: docs-owner'
      );
      expect(result.content).not.toContain('Deprecated');
      expect(result.content).not.toContain('Draft');
    });
  });
});

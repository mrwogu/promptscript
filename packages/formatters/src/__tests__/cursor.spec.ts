import { describe, expect, it, beforeEach } from 'vitest';
import type { Program, SourceLocation, Value } from '@promptscript/core';
import { CursorFormatter, CURSOR_VERSIONS } from '../formatters/cursor.js';
import { CodexFormatter } from '../formatters/codex.js';
import { createAstBuilders } from './ast-builders.js';

const { createAgentsProgram } = createAstBuilders('test.prs');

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

describe('CursorFormatter', () => {
  let formatter: CursorFormatter;

  beforeEach(() => {
    formatter = new CursorFormatter();
  });

  it('should have correct name, outputPath and description', () => {
    expect(formatter.name).toBe('cursor');
    expect(formatter.outputPath).toBe('.cursor/rules/project.mdc');
    expect(formatter.description).toBe('Cursor rules (MDC with frontmatter)');
  });

  describe('convention validation', () => {
    it('should throw error when using xml convention', () => {
      const ast = createMinimalProgram();
      expect(() => formatter.format(ast, { convention: 'xml' })).toThrow(
        "Cursor formatter does not support 'xml' convention. Only 'markdown' convention is supported for Cursor targets."
      );
    });

    it('should throw error when using custom convention', () => {
      const ast = createMinimalProgram();
      expect(() => formatter.format(ast, { convention: 'custom' })).toThrow(
        "Cursor formatter does not support 'custom' convention. Only 'markdown' convention is supported for Cursor targets."
      );
    });

    it('should work with markdown convention', () => {
      const ast = createMinimalProgram();
      const result = formatter.format(ast, { convention: 'markdown' });
      expect(result.path).toBe('.cursor/rules/project.mdc');
    });

    it('should work without convention (defaults to markdown)', () => {
      const ast = createMinimalProgram();
      const result = formatter.format(ast);
      expect(result.path).toBe('.cursor/rules/project.mdc');
    });
  });

  describe('the project of @context next to an @identity', () => {
    const withProject = (project: string, identity?: string): Program => {
      const loc = createLoc();
      const text = { type: 'TextContent' as const, value: identity ?? '', loc };
      const properties = { project, devServer: 'npm run dev' };
      return {
        ...createMinimalProgram(),
        blocks: [
          ...(identity ? [{ type: 'Block' as const, name: 'identity', content: text, loc }] : []),
          {
            type: 'Block',
            name: 'context',
            content: { type: 'ObjectContent', properties, loc },
            loc,
          },
        ],
      };
    };
    const versions = ['modern', 'legacy', 'multifile', 'agents-md', 'full'];

    it.each([
      ['Shop', 'You work on the Shopify theme.'],
      ['Shop', 'You work on the PhotoShop.'],
      ['Shop', 'You work on the eShop and on Shop2.'],
      ['my-app', 'You work on my-app-old.'],
      ['app', 'You work on my-app.'],
      ['my_app', 'You work on my_app_old.'],
      ['C', 'You write C++ and C#.'],
      ['.NET', 'You write ASP.NET pages.'],
      ['NET', 'You write .NET services.'],
      ['Shop', 'You work on shop.js and Shop.js.'],
      ['Łódź', 'You work on ŁódźBike.'],
      ['ódź', 'You work on Łódź.'],
      ['Zażół', 'You work on Zażółć.'],
      ['Cafe', 'You work on the Cafe\u0301.'],
    ])('should have the line of %s when it says "%s"', (project, identity) => {
      for (const version of versions) {
        const { content } = formatter.format(withProject(project, identity), { version });

        expect(content).toContain(`- Project: ${project}\n`);
        expect(content).toContain('- Dev Server: npm run dev');
      }
    });

    it.each([
      ['Shop', 'You work on the Shop.'],
      ['Shop', 'Shop'],
      ['Shop', 'You work on Shopify and on the Shop.'],
      ['Shop', "You know the Shop's code."],
      ['Shop', 'You work on **Shop** (Shop/API).'],
      ['Shop', 'You work on _Shop_, "Shop" and Shop: web.'],
      ['Shop', 'You help.\nShop is a store.'],
      ['my-app', 'You work on my-app.'],
      ['C++', 'You write C++.'],
      ['C++', 'You write C++, not C.'],
      ['.NET', 'You write .NET services.'],
      ['Łódź', 'You work on Łódź, a city.'],
      ['the Shop, a store', 'You work on the Shop, a store.'],
      ['Shop', undefined],
      ['.NET', undefined],
      ['An online store.\nIt sells books.', undefined],
    ])('should not repeat %j when the first sentence has it: %j', (project, identity) => {
      for (const version of versions) {
        const { content } = formatter.format(withProject(project, identity), { version });

        expect(content).toContain(project);
        expect(content).not.toContain('- Project:');
        expect(content).toContain('- Dev Server: npm run dev');
      }
    });

    it('should have no line for an empty project', () => {
      const { content } = formatter.format(withProject(' ', 'You help.'));

      expect(content).not.toContain('- Project:');
    });
  });

  describe('format', () => {
    it('should generate intro with default project', () => {
      const ast = createMinimalProgram();
      const result = formatter.format(ast);
      expect(result.path).toBe('.cursor/rules/project.mdc');
      expect(result.content).toContain('You are working on the project.');
    });

    it('should generate intro with project from context', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'context',
            content: {
              type: 'ObjectContent',
              properties: {
                project: 'Checkout Service',
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);
      expect(result.content).toContain('You are working on Checkout Service.');
    });

    it('should use authored identity text verbatim as the intro', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'identity',
            content: {
              type: 'TextContent',
              value: 'E-commerce platform backend',
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);
      expect(result.content).toContain('E-commerce platform backend');
      expect(result.content).not.toContain('You are working on');
    });

    it('should keep identity text when @context declares a project name', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'identity',
            content: {
              type: 'TextContent',
              value: 'Senior payments engineer. Prefer explicit error handling.',
              loc: createLoc(),
            },
            loc: createLoc(),
          },
          {
            type: 'Block',
            name: 'context',
            content: {
              type: 'ObjectContent',
              properties: {
                project: 'Checkout Service',
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);
      expect(result.content).toContain('Senior payments engineer. Prefer explicit error handling.');
    });

    it('should include organization in intro when available', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        meta: {
          type: 'MetaBlock',
          fields: { org: 'Acme Corp' },
          loc: createLoc(),
        },
        blocks: [
          {
            type: 'Block',
            name: 'context',
            content: {
              type: 'ObjectContent',
              properties: {
                project: 'Checkout Service',
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);
      expect(result.content).toContain('You are working on Checkout Service at Acme Corp.');
    });

    it('should generate tech stack as plain text', () => {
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
                  frameworks: ['React', 'Node.js'],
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
      expect(result.content).toContain('Tech stack: TypeScript, React, Node.js, Vitest');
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
                typescript: {
                  style: 'Functional React components',
                  hooks: 'Custom hooks for business logic',
                },
                naming: {
                  exports: 'Named exports only',
                  components: 'No class components',
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);
      expect(result.content).toContain('Code style:');
      expect(result.content).toContain('- style: Functional React components');
      expect(result.content).toContain('- hooks: Custom hooks for business logic');
      expect(result.content).toContain('- exports: Named exports only');
      expect(result.content).toContain('- components: No class components');
    });

    it('should generate code style section from array-based standards', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'standards',
            content: {
              type: 'ObjectContent',
              properties: {
                typescript: ['Use strict mode', 'Prefer const over let'],
                naming: ['Use camelCase for variables', 'Use PascalCase for types'],
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);
      expect(result.content).toContain('Code style:');
      expect(result.content).toContain('- Use strict mode');
      expect(result.content).toContain('- Prefer const over let');
      expect(result.content).toContain('- Use camelCase for variables');
      expect(result.content).toContain('- Use PascalCase for types');
    });

    it('should generate commands section', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'shortcuts',
            content: {
              type: 'ObjectContent',
              properties: {
                '/review': 'Review code for quality',
                '/test': 'Write comprehensive tests',
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);
      expect(result.content).toContain('Commands:');
      expect(result.content).toContain('/review - Review code for quality');
      expect(result.content).toContain('/test - Write comprehensive tests');
    });

    it('should generate never section from restrictions array', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'restrictions',
            content: {
              type: 'ArrayContent',
              elements: ['Expose API keys or secrets', 'Use any types', 'Skip input validation'],
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);
      expect(result.content).toContain('Never:');
      expect(result.content).toContain('- Expose API keys or secrets');
      expect(result.content).toContain('- Use any types');
      expect(result.content).toContain('- Skip input validation');
    });

    it('should handle text content for never section', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'restrictions',
            content: {
              type: 'TextContent',
              value: 'Expose secrets\nSkip validation\n- Already prefixed',
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);
      expect(result.content).toContain('Never:');
      expect(result.content).toContain('- Expose secrets');
      expect(result.content).toContain('- Skip validation');
      expect(result.content).toContain('- Already prefixed');
    });

    it('should separate sections with double newlines (no markdown)', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        meta: {
          type: 'MetaBlock',
          fields: { org: 'Test' },
          loc: createLoc(),
        },
        blocks: [
          {
            type: 'Block',
            name: 'standards',
            content: {
              type: 'ObjectContent',
              properties: {
                code: {
                  languages: ['TypeScript'],
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
          {
            type: 'Block',
            name: 'restrictions',
            content: {
              type: 'ArrayContent',
              elements: ['No secrets'],
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);
      expect(result.content).toContain('\n\n');
      expect(result.content).not.toContain('##');
      // Frontmatter uses --- but content shouldn't have additional horizontal rules
      expect(result.content).toMatch(/^---\ndescription:/);
    });

    it('should skip empty sections', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'standards',
            content: {
              type: 'ObjectContent',
              properties: {
                code: {},
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);
      expect(result.content).not.toContain('Tech stack:');
      expect(result.content).not.toContain('Code style:');
    });

    it('should handle single value tech items', () => {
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
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);
      expect(result.content).toContain('Tech stack: TypeScript');
    });

    it('should print the fields in the never section when content is ObjectContent', () => {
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
      expect(result.content).toContain('Never:\n- Key: value');
    });

    it('should extract never items from ObjectContent with items array', () => {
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
      expect(result.content).toContain('Never:');
      expect(result.content).toContain('- Never use any type');
      expect(result.content).toContain('- Never skip tests');
      expect(result.content).toContain('- Never commit secrets');
    });

    it('should handle configuration-files with object values (extractListItems object path)', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'context',
            content: {
              type: 'ObjectContent',
              properties: {
                'configuration-files': {
                  eslint: { extends: 'strict', rules: 'custom' },
                  prettier: { tabWidth: 2, semi: true },
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);
      expect(result.content).toContain('Config:');
      expect(result.content).toContain('eslint: extends: strict; rules: custom');
      expect(result.content).toContain('prettier: tabWidth: 2; semi: true');
    });

    it('should handle configuration-files with string values (extractListItems string path)', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'context',
            content: {
              type: 'ObjectContent',
              properties: {
                'configuration-files': {
                  readme: 'Project documentation\nSetup instructions\n- Important notes',
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);
      expect(result.content).toContain('Config:');
      expect(result.content).toContain(
        'readme: Project documentation; Setup instructions; Important notes'
      );
    });

    it('should handle configuration-files with numeric values (extractListItems fallback path)', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'context',
            content: {
              type: 'ObjectContent',
              properties: {
                'configuration-files': {
                  port: 3000,
                  timeout: 5000,
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);
      expect(result.content).toContain('Config:');
      expect(result.content).toContain('port: 3000');
      expect(result.content).toContain('timeout: 5000');
    });

    it('should handle configuration-files with array values (extractListItems array path)', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'context',
            content: {
              type: 'ObjectContent',
              properties: {
                'configuration-files': {
                  dependencies: ['typescript', 'vitest', 'eslint'],
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);
      expect(result.content).toContain('Config:');
      expect(result.content).toContain('dependencies: typescript; vitest; eslint');
    });
  });

  describe('version support', () => {
    it('should expose supported versions', () => {
      const versions = CursorFormatter.getSupportedVersions();
      expect(versions.modern).toBeDefined();
      expect(versions.legacy).toBeDefined();
      expect(versions.modern.outputPath).toBe('.cursor/rules/project.mdc');
      expect(versions.legacy.outputPath).toBe('.cursorrules');
    });

    it('should have version metadata', () => {
      expect(CURSOR_VERSIONS.modern.cursorVersion).toBe('0.45+');
      expect(CURSOR_VERSIONS.legacy.deprecated).toBe(true);
    });

    describe('modern format (default)', () => {
      it('should generate MDC with frontmatter', () => {
        const ast = createMinimalProgram();
        const result = formatter.format(ast);

        expect(result.path).toBe('.cursor/rules/project.mdc');
        expect(result.content).toMatch(/^---\n/);
        expect(result.content).toContain('alwaysApply: true');
        expect(result.content).toContain('---\n\n');
      });

      it('should use modern format when version is undefined', () => {
        const ast = createMinimalProgram();
        const result = formatter.format(ast, {});

        expect(result.path).toBe('.cursor/rules/project.mdc');
        expect(result.content).toMatch(/^---\n/);
      });

      it('should use modern format when version is "modern"', () => {
        const ast = createMinimalProgram();
        const result = formatter.format(ast, { version: 'modern' });

        expect(result.path).toBe('.cursor/rules/project.mdc');
        expect(result.content).toMatch(/^---\n/);
      });

      it('should default to modern format for unknown version', () => {
        const ast = createMinimalProgram();
        const result = formatter.format(ast, { version: 'unknown-version' });

        expect(result.path).toBe('.cursor/rules/project.mdc');
        expect(result.content).toMatch(/^---\n/);
        expect(result.content).toContain('alwaysApply: true');
      });
    });

    describe('legacy format', () => {
      it('should generate plain text without frontmatter', () => {
        const ast = createMinimalProgram();
        const result = formatter.format(ast, { version: 'legacy' });

        expect(result.path).toBe('.cursorrules');
        expect(result.content).not.toMatch(/^---\n/);
        expect(result.content).not.toContain('alwaysApply');
      });

      it('should start with intro text', () => {
        const ast = createMinimalProgram();
        const result = formatter.format(ast, { version: 'legacy' });

        expect(result.content).toMatch(/^You are working on/);
      });

      it('should allow custom output path in legacy mode', () => {
        const ast = createMinimalProgram();
        const result = formatter.format(ast, {
          version: 'legacy',
          outputPath: 'custom/.cursorrules',
        });

        expect(result.path).toBe('custom/.cursorrules');
      });
    });

    describe('multifile format', () => {
      it('should generate main file with alwaysApply', () => {
        const ast = createMinimalProgram();
        const result = formatter.format(ast, { version: 'multifile' });

        expect(result.path).toBe('.cursor/rules/project.mdc');
        expect(result.content).toContain('alwaysApply: true');
      });

      it('should extract TypeScript globs and generate separate file', () => {
        const ast: Program = {
          ...createMinimalProgram(),
          blocks: [
            {
              type: 'Block',
              name: 'guards',
              content: {
                type: 'ObjectContent',
                properties: {
                  globs: ['*.ts', '*.tsx'],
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
                  typescript: {
                    strict: 'Enable strict mode',
                  },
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

        const tsFile = result.additionalFiles?.find((f) => f.path.includes('typescript.mdc'));
        expect(tsFile).toBeDefined();
        expect(tsFile?.content).toContain('globs:');
        expect(tsFile?.content).toContain('*.ts');
        expect(tsFile?.content).toContain('*.tsx');
        expect(tsFile?.content).toContain('TypeScript-specific rules');
      });

      it('should extract testing globs and generate separate file', () => {
        const ast: Program = {
          ...createMinimalProgram(),
          blocks: [
            {
              type: 'Block',
              name: 'guards',
              content: {
                type: 'ObjectContent',
                properties: {
                  globs: ['**/*.spec.ts', '**/__tests__/**'],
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
                  testing: {
                    pattern: 'AAA',
                    coverage: '90%',
                  },
                },
                loc: createLoc(),
              },
              loc: createLoc(),
            },
          ],
        };

        const result = formatter.format(ast, { version: 'multifile' });

        expect(result.additionalFiles).toBeDefined();

        const testFile = result.additionalFiles?.find((f) => f.path.includes('testing.mdc'));
        expect(testFile).toBeDefined();
        expect(testFile?.content).toContain('globs:');
        expect(testFile?.content).toContain('Testing-specific rules');
        expect(testFile?.content).toContain('pattern: AAA');
      });

      it('should generate python.mdc from @standards.python + .py globs', () => {
        const ast: Program = {
          ...createMinimalProgram(),
          blocks: [
            {
              type: 'Block',
              name: 'guards',
              content: {
                type: 'ObjectContent',
                properties: {
                  globs: ['**/*.py'],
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
                  python: {
                    style: 'PEP 8',
                    typing: 'Use type hints',
                  },
                },
                loc: createLoc(),
              },
              loc: createLoc(),
            },
          ],
        };

        const result = formatter.format(ast, { version: 'multifile' });

        expect(result.additionalFiles).toBeDefined();

        const pyFile = result.additionalFiles?.find((f) => f.path.includes('python.mdc'));
        expect(pyFile).toBeDefined();
        expect(pyFile?.content).toContain('**/*.py');
        expect(pyFile?.content).toContain('Python-specific rules');
        expect(pyFile?.content).toContain('PEP 8');
      });

      it('should not generate glob files when no @standards block exists', () => {
        const ast: Program = {
          ...createMinimalProgram(),
          blocks: [
            {
              type: 'Block',
              name: 'guards',
              content: {
                type: 'ObjectContent',
                properties: {
                  globs: ['**/*.ts', '**/*.py'],
                },
                loc: createLoc(),
              },
              loc: createLoc(),
            },
          ],
        };

        const result = formatter.format(ast, { version: 'multifile' });

        // Filter out command files — only check for glob-based additional files
        const globFiles = result.additionalFiles?.filter((f) => !f.path.includes('commands/'));
        expect(globFiles ?? []).toHaveLength(0);
      });

      it('should not generate shortcuts.mdc in multifile mode (removed in favor of Commands section)', () => {
        const ast: Program = {
          ...createMinimalProgram(),
          blocks: [
            {
              type: 'Block',
              name: 'shortcuts',
              content: {
                type: 'ObjectContent',
                properties: {
                  '/test': 'Run tests',
                  '/deploy': {
                    description: 'Deploy workflow',
                    steps: ['Build', 'Test', 'Deploy'],
                  },
                },
                loc: createLoc(),
              },
              loc: createLoc(),
            },
          ],
        };

        const result = formatter.format(ast, { version: 'multifile' });

        // shortcuts.mdc is no longer generated — shortcuts appear in the main
        // file's Commands: section and multi-line ones become .cursor/commands/*.md
        const shortcutsFile = result.additionalFiles?.find((f) => f.path.includes('shortcuts.mdc'));
        expect(shortcutsFile).toBeUndefined();
      });

      it.each(['multifile', 'full'] as const)(
        'should preserve common block content in %s mode',
        (version) => {
          const ast: Program = {
            ...createMinimalProgram(),
            blocks: [
              {
                type: 'Block',
                name: 'context',
                content: {
                  type: 'ObjectContent',
                  properties: { architecture: 'Layered architecture marker' },
                  loc: createLoc(),
                },
                loc: createLoc(),
              },
              {
                type: 'Block',
                name: 'shortcuts',
                content: {
                  type: 'ObjectContent',
                  properties: { '/test': 'Shortcut marker' },
                  loc: createLoc(),
                },
                loc: createLoc(),
              },
              {
                type: 'Block',
                name: 'knowledge',
                content: {
                  type: 'TextContent',
                  value: 'Knowledge marker',
                  loc: createLoc(),
                },
                loc: createLoc(),
              },
            ],
          };

          const result = formatter.format(ast, { version });

          expect(result.content).toContain('Layered architecture marker');
          expect(result.content).toContain('Shortcut marker');
          expect(result.content).toContain('Knowledge marker');
        }
      );

      it('should not generate additional files when no guards or shortcuts', () => {
        const ast = createMinimalProgram();
        const result = formatter.format(ast, { version: 'multifile' });

        expect(result.additionalFiles).toBeUndefined();
      });

      it('should generate rule files from @guards named entries with applyTo', () => {
        const ast: Program = {
          ...createMinimalProgram(),
          blocks: [
            {
              type: 'Block',
              name: 'guards',
              content: {
                type: 'ObjectContent',
                properties: {
                  'angular-components': {
                    applyTo: ['apps/admin/**/*.ts', 'apps/webview/**/*.ts'],
                    description: 'Angular component standards',
                    content: 'Use OnPush change detection.',
                  },
                },
                loc: createLoc(),
              },
              loc: createLoc(),
            },
          ],
        };

        const result = formatter.format(ast, { version: 'multifile' });

        expect(result.additionalFiles).toBeDefined();
        const ruleFile = result.additionalFiles?.find((f) =>
          f.path.includes('angular-components.mdc')
        );
        expect(ruleFile).toBeDefined();
        expect(ruleFile?.content).toContain('globs:');
        expect(ruleFile?.content).toContain('apps/admin/**/*.ts');
        expect(ruleFile?.content).toContain('apps/webview/**/*.ts');
        expect(ruleFile?.content).toContain('Angular component standards');
        expect(ruleFile?.content).toContain('Use OnPush change detection.');
      });

      it('should not overwrite the main rules file with a guard of the same name', () => {
        const ast: Program = {
          ...createMinimalProgram(),
          blocks: [
            {
              type: 'Block',
              name: 'guards',
              content: {
                type: 'ObjectContent',
                properties: {
                  project: {
                    applyTo: ['src/**/*.ts'],
                    description: 'Project scoped rules',
                    content: 'Scoped guard body.',
                  },
                },
                loc: createLoc(),
              },
              loc: createLoc(),
            },
          ],
        };

        const result = formatter.format(ast, { version: 'multifile' });
        const ruleFile = result.additionalFiles?.find((f) => f.path !== result.path);

        expect(result.path).toBe('.cursor/rules/project.mdc');
        expect(ruleFile?.path).toBe('.cursor/rules/project-guards.mdc');
        expect(ruleFile?.content).toContain('Scoped guard body.');
      });

      it('should escape quotes in rule file frontmatter', () => {
        const ast: Program = {
          ...createMinimalProgram(),
          blocks: [
            {
              type: 'Block',
              name: 'guards',
              content: {
                type: 'ObjectContent',
                properties: {
                  quoted: {
                    applyTo: ['src/**/*.ts'],
                    description: 'Say "hello" loudly',
                    content: 'Body.',
                  },
                },
                loc: createLoc(),
              },
              loc: createLoc(),
            },
          ],
        };

        const result = formatter.format(ast, { version: 'multifile' });
        const ruleFile = result.additionalFiles?.find((f) => f.path.includes('quoted.mdc'));

        expect(ruleFile?.content).toContain('description: "Say \\"hello\\" loudly"');
      });

      it('should handle both globs auto-split and named entries together', () => {
        const ast: Program = {
          ...createMinimalProgram(),
          blocks: [
            {
              type: 'Block',
              name: 'guards',
              content: {
                type: 'ObjectContent',
                properties: {
                  globs: ['**/*.ts'],
                  'api-rules': {
                    applyTo: ['apps/api/**/*.ts'],
                    description: 'API rules',
                    content: 'Use DI.',
                  },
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
                  typescript: { strict: 'Enable strict' },
                },
                loc: createLoc(),
              },
              loc: createLoc(),
            },
          ],
        };

        const result = formatter.format(ast, { version: 'multifile' });

        expect(result.additionalFiles).toBeDefined();
        const tsFile = result.additionalFiles?.find((f) => f.path.includes('typescript.mdc'));
        const apiFile = result.additionalFiles?.find((f) => f.path.includes('api-rules.mdc'));
        expect(tsFile).toBeDefined();
        expect(apiFile).toBeDefined();
        expect(apiFile?.content).toContain('Use DI.');
      });

      it('should treat frontmatter version as modern', () => {
        const ast = createMinimalProgram();
        const result = formatter.format(ast, { version: 'frontmatter' });

        expect(result.path).toBe('.cursor/rules/project.mdc');
        expect(result.content).toContain('alwaysApply: true');
        expect(result.additionalFiles).toBeUndefined();
      });

      it('should have multifile and agents-md versions in CURSOR_VERSIONS', () => {
        expect(CURSOR_VERSIONS.multifile).toBeDefined();
        expect(CURSOR_VERSIONS.multifile.name).toBe('multifile');
        expect(CURSOR_VERSIONS['agents-md']).toBeDefined();
        expect(CURSOR_VERSIONS['agents-md'].outputPath).toBe('AGENTS.md');
        // frontmatter alias has been removed from CURSOR_VERSIONS
        expect('frontmatter' in CURSOR_VERSIONS).toBe(false);
      });
    });

    describe('agents-md format (Cursor 2.4+)', () => {
      it('should output AGENTS.md path', () => {
        const ast = createMinimalProgram();
        const result = formatter.format(ast, { version: 'agents-md' });

        expect(result.path).toBe('AGENTS.md');
      });

      it('should produce plain markdown with no YAML frontmatter', () => {
        const ast = createMinimalProgram();
        const result = formatter.format(ast, { version: 'agents-md' });

        expect(result.content).not.toContain('---');
        expect(result.content).not.toContain('alwaysApply');
        expect(result.content).not.toContain('description:');
      });

      it('should not generate additional files', () => {
        const ast = createMinimalProgram();
        const result = formatter.format(ast, { version: 'agents-md' });

        expect(result.additionalFiles).toBeUndefined();
      });

      it('should include common sections in plain markdown format', () => {
        const ast = createMinimalProgram();
        const result = formatter.format(ast, { version: 'agents-md' });

        expect(result.content).toContain('You are working on');
        expect(result.content.endsWith('\n')).toBe(true);
      });
    });
  });

  describe('slash commands (.cursor/commands/)', () => {
    it('should generate command files for multi-line shortcuts in modern format', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'shortcuts',
            content: {
              type: 'ObjectContent',
              properties: {
                '/test': 'Write unit tests using:\n- Vitest\n- AAA pattern',
                '/review': 'Review code quality',
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);

      expect(result.additionalFiles).toBeDefined();
      expect(result.additionalFiles?.length).toBe(1);

      const testCommand = result.additionalFiles?.find(
        (f) => f.path === '.cursor/commands/test.md'
      );
      expect(testCommand).toBeDefined();
      expect(testCommand?.content).toBe('Write unit tests using:\n- Vitest\n- AAA pattern');
    });

    it('should generate a command file for a single-line prompt shortcut', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'shortcuts',
            content: {
              type: 'ObjectContent',
              properties: {
                '/deep': {
                  prompt: true,
                  description: 'Deep probe',
                  content: 'Run the deep probe.',
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);

      const deepCommand = result.additionalFiles?.find(
        (f) => f.path === '.cursor/commands/deep.md'
      );
      expect(deepCommand?.content).toBe('Run the deep probe.');
    });

    it('should not generate command files for single-line shortcuts', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'shortcuts',
            content: {
              type: 'ObjectContent',
              properties: {
                '/review': 'Review code quality',
                '/build': 'Build the project',
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);

      expect(result.additionalFiles).toBeUndefined();
    });

    it('should generate multiple command files for multiple multi-line shortcuts', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'shortcuts',
            content: {
              type: 'ObjectContent',
              properties: {
                '/test': 'Write tests:\n- Unit tests\n- Integration tests',
                '/deploy': 'Deploy steps:\n1. Build\n2. Test\n3. Deploy',
                '/review': 'Single line review',
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);

      expect(result.additionalFiles).toBeDefined();
      expect(result.additionalFiles?.length).toBe(2);

      const testCommand = result.additionalFiles?.find(
        (f) => f.path === '.cursor/commands/test.md'
      );
      const deployCommand = result.additionalFiles?.find(
        (f) => f.path === '.cursor/commands/deploy.md'
      );

      expect(testCommand).toBeDefined();
      expect(deployCommand).toBeDefined();
      expect(testCommand?.content).toContain('Unit tests');
      expect(deployCommand?.content).toContain('Build');
    });

    it('should remove leading slash from command file names', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'shortcuts',
            content: {
              type: 'ObjectContent',
              properties: {
                '/my-command': 'Line 1\nLine 2',
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);

      expect(result.additionalFiles).toBeDefined();
      const command = result.additionalFiles?.[0];
      expect(command?.path).toBe('.cursor/commands/my-command.md');
      expect(command?.path).not.toContain('//');
    });

    it('should trim whitespace from command content', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'shortcuts',
            content: {
              type: 'ObjectContent',
              properties: {
                '/test': '  \n  Write tests:\n  - Test 1\n  ',
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);

      expect(result.additionalFiles).toBeDefined();
      const command = result.additionalFiles?.[0];
      expect(command?.content).not.toMatch(/^\s/);
      expect(command?.content).not.toMatch(/\s$/);
    });

    it('should generate command files in multifile format', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'shortcuts',
            content: {
              type: 'ObjectContent',
              properties: {
                '/test': 'Multi-line\ncommand',
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'multifile' });

      expect(result.additionalFiles).toBeDefined();
      const commandFile = result.additionalFiles?.find((f) =>
        f.path.startsWith('.cursor/commands/')
      );
      expect(commandFile).toBeDefined();
      expect(commandFile?.path).toBe('.cursor/commands/test.md');
    });

    it('should not generate command files in legacy format', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'shortcuts',
            content: {
              type: 'ObjectContent',
              properties: {
                '/test': 'Multi-line\ncommand',
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'legacy' });

      expect(result.additionalFiles).toBeUndefined();
    });

    it('should include single-line shortcuts in Commands section of rules', () => {
      const ast: Program = {
        ...createMinimalProgram(),
        blocks: [
          {
            type: 'Block',
            name: 'shortcuts',
            content: {
              type: 'ObjectContent',
              properties: {
                '/review': 'Review code quality',
                '/test': 'Multi-line\ntest command',
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);

      // Single-line should be in main content
      expect(result.content).toContain('Commands:');
      expect(result.content).toContain('/review - Review code quality');
      // Multi-line first line should also appear in Commands section
      expect(result.content).toContain('/test - Multi-line');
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
      expect(result.content).toContain('Examples:');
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
      expect(result.content).not.toContain('Examples:');
    });
  });

  describe('full version skills', () => {
    const skillsProgram = (properties: Record<string, Value>): Program => ({
      type: 'Program',
      uses: [],
      extends: [],
      loc: createLoc(),
      blocks: [
        {
          type: 'Block',
          name: 'skills',
          content: { type: 'ObjectContent', properties, loc: createLoc() },
          loc: createLoc(),
        },
      ],
    });

    it('should report the shared skill base path', () => {
      expect(formatter.getSkillBasePath()).toBe('.agents/skills');
      expect(formatter.getSkillFileName()).toBe('SKILL.md');
    });

    it('should skip skills excluded by the target skill filter', () => {
      const ast = skillsProgram({
        keep: { description: 'Kept skill', content: 'Body.' },
        drop: { description: 'Dropped skill', content: 'Body.' },
      });

      const result = formatter.format(ast, {
        version: 'full',
        targetConfig: { includeSkills: ['keep'] },
      });

      const paths = result.additionalFiles?.map((f) => f.path) ?? [];
      expect(paths).toContain('.agents/skills/keep/SKILL.md');
      expect(paths).not.toContain('.agents/skills/drop/SKILL.md');
    });

    it('should exclude inline references using the target skill filter', () => {
      const ast = skillsProgram({
        keep: {
          description: 'Kept skill',
          content: 'Body.',
          resources: [{ relativePath: 'references/keep.md', content: 'Kept reference.' }],
        },
        drop: {
          description: 'Dropped skill',
          content: 'Body.',
          resources: [{ relativePath: 'references/drop.md', content: 'Dropped reference.' }],
        },
      });

      const result = formatter.format(ast, {
        version: 'modern',
        targetConfig: { includeSkills: ['keep'] },
      });

      expect(result.content).toContain('Kept reference.');
      expect(result.content).not.toContain('Dropped reference.');
    });

    it('should skip skills whose name is unsafe for a file path', () => {
      const ast = skillsProgram({
        '../escape': { description: 'Traversal attempt', content: 'Body.' },
        safe: { description: 'Safe skill', content: 'Body.' },
      });

      const result = formatter.format(ast, { version: 'full' });

      const paths = result.additionalFiles?.map((f) => f.path) ?? [];
      expect(paths).toContain('.agents/skills/safe/SKILL.md');
      expect(paths.some((p) => p.includes('..'))).toBe(false);
    });

    it('should emit skill resource files', () => {
      const ast = skillsProgram({
        deploy: {
          description: 'Deploy skill',
          content: 'Body.',
          resources: [{ relativePath: 'scripts/run.sh', content: '#!/bin/sh\necho hi\n' }],
        },
      });

      const result = formatter.format(ast, { version: 'full' });

      const skillFile = result.additionalFiles?.find(
        (f) => f.path === '.agents/skills/deploy/SKILL.md'
      );
      expect(skillFile).toBeDefined();
      expect(skillFile?.additionalFiles?.map((f) => f.path)).toContain(
        '.agents/skills/deploy/scripts/run.sh'
      );
    });

    it('should emit resource files at canonical paths without duplicates', () => {
      const ast = skillsProgram({
        deploy: {
          description: 'Deploy skill',
          content: 'Body.',
          resources: [
            { relativePath: 'references/./guide.md', content: 'First guide.' },
            { relativePath: 'references/guide.md', content: 'Duplicate guide.' },
            { relativePath: 'references/../secret.md', content: 'Unsafe.' },
          ],
        },
      });

      const result = formatter.format(ast, { version: 'full' });
      const skillFile = result.additionalFiles?.find(
        (f) => f.path === '.agents/skills/deploy/SKILL.md'
      );
      const resourceFiles = skillFile?.additionalFiles ?? [];

      expect(resourceFiles).toEqual([
        expect.objectContaining({
          path: '.agents/skills/deploy/references/guide.md',
          content: 'First guide.',
        }),
      ]);
    });

    it('should not inline skill references into project.mdc in full mode', () => {
      const ast = skillsProgram({
        testing: {
          description: 'Testing skill',
          content: 'Run tests.',
          resources: [
            { relativePath: 'references/vitest.md', content: 'Vitest guidance.' },
            { relativePath: 'references/playwright.md', content: 'Playwright guidance.' },
          ],
        },
      });

      const result = formatter.format(ast, { version: 'full' });
      const skillFile = result.additionalFiles?.find(
        (f) => f.path === '.agents/skills/testing/SKILL.md'
      );
      const vitestRef = skillFile?.additionalFiles?.find(
        (f) => f.path === '.agents/skills/testing/references/vitest.md'
      );
      const playwrightRef = skillFile?.additionalFiles?.find(
        (f) => f.path === '.agents/skills/testing/references/playwright.md'
      );

      expect(vitestRef?.content).toBe('Vitest guidance.');
      expect(playwrightRef?.content).toBe('Playwright guidance.');
      expect(result.content).not.toContain('## References');
      expect(result.content).not.toContain('Vitest guidance.');
      expect(result.content).not.toContain('Playwright guidance.');
    });

    it('should add required fields missing from raw skill frontmatter', () => {
      const ast = skillsProgram({
        deploy: {
          description: 'Deploy skill',
          content: 'Body.',
          __rawFrontmatter: 'license: MIT',
        },
      });

      const result = formatter.format(ast, { version: 'full' });
      const skillFile = result.additionalFiles?.find(
        (f) => f.path === '.agents/skills/deploy/SKILL.md'
      );

      expect(skillFile?.content).toContain('name: deploy');
      expect(skillFile?.content).toContain('description: Deploy skill');
      expect(skillFile?.content).toContain('license: MIT');
    });

    it('should skip agents whose name is unsafe for a file path', () => {
      const ast: Program = {
        type: 'Program',
        uses: [],
        extends: [],
        loc: createLoc(),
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
      expect(paths).toContain('.cursor/agents/reviewer.md');
      expect(paths.some((p) => p.includes('..'))).toBe(false);
    });

    it('should emit the same skill file as other .agents/skills targets', () => {
      const ast = skillsProgram({
        review: { description: 'Code review skill', content: 'Review code.' },
      });

      const cursorSkill = formatter
        .format(ast, { version: 'full' })
        .additionalFiles?.find((f) => f.path === '.agents/skills/review/SKILL.md');
      const codexSkill = new CodexFormatter()
        .format(ast, { version: 'full' })
        .additionalFiles?.find((f) => f.path === '.agents/skills/review/SKILL.md');

      expect(cursorSkill?.content).toBeDefined();
      expect(cursorSkill?.content).toBe(codexSkill?.content);
    });
  });

  describe('full version', () => {
    it('should emit native skill files in full mode', () => {
      const ast: Program = {
        type: 'Program',
        uses: [],
        extends: [],
        loc: createLoc(),
        blocks: [
          {
            type: 'Block',
            name: 'skills',
            content: {
              type: 'ObjectContent',
              properties: {
                review: {
                  description: 'Code review skill',
                  content: 'Review code for bugs and security.',
                },
                test: {
                  description: 'Testing skill',
                  content: 'Write and run tests.',
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };
      const result = formatter.format(ast, { version: 'full' });
      const reviewSkill = result.additionalFiles?.find(
        (f) => f.path === '.agents/skills/review/SKILL.md'
      );
      const testSkill = result.additionalFiles?.find(
        (f) => f.path === '.agents/skills/test/SKILL.md'
      );
      expect(reviewSkill).toBeDefined();
      expect(reviewSkill?.content).toContain('Code review skill');
      expect(testSkill).toBeDefined();
      expect(testSkill?.content).toContain('Testing skill');
    });

    it('should emit subagent files in full mode', () => {
      const ast: Program = {
        type: 'Program',
        uses: [],
        extends: [],
        loc: createLoc(),
        blocks: [
          {
            type: 'Block',
            name: 'agents',
            content: {
              type: 'ObjectContent',
              properties: {
                reviewer: {
                  description: 'Code reviewer',
                  content: 'Review code changes.',
                  reasoningEffort: 'high',
                },
                tester: {
                  description: 'Test writer',
                  content: 'Write tests for code.',
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };
      const result = formatter.format(ast, { version: 'full' });
      const reviewerFile = result.additionalFiles?.find(
        (f) => f.path === '.cursor/agents/reviewer.md'
      );
      const testerFile = result.additionalFiles?.find((f) => f.path === '.cursor/agents/tester.md');
      expect(reviewerFile).toBeDefined();
      expect(reviewerFile?.content).toContain('Code reviewer');
      expect(testerFile).toBeDefined();
      expect(testerFile?.content).toContain('Test writer');
    });

    it('should map subagent models to Cursor model ids', () => {
      const ast: Program = {
        type: 'Program',
        uses: [],
        extends: [],
        loc: createLoc(),
        blocks: [
          {
            type: 'Block',
            name: 'agents',
            content: {
              type: 'ObjectContent',
              properties: {
                reviewer: {
                  description: 'Reviewer',
                  content: 'Review.',
                  model: 'Claude Sonnet 4.5',
                },
                tester: {
                  description: 'Tester',
                  content: 'Test.',
                  model: 'claude-opus-5[effort=high]',
                },
                helper: { description: 'Helper', content: 'Help.', model: 'inherit' },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };
      const result = formatter.format(ast, { version: 'full' });
      const agent = (name: string): string | undefined =>
        result.additionalFiles?.find((f) => f.path === `.cursor/agents/${name}.md`)?.content;

      // Cursor gets the dateless id, not the dated API snapshot
      expect(agent('reviewer')).toContain('model: claude-sonnet-4-5\n');
      expect(agent('tester')).toContain('model: claude-opus-5[effort=high]');
      expect(agent('helper')).toContain('model: inherit');
    });

    it('should quote agent model names YAML cannot write bare', () => {
      const ast = createAgentsProgram({
        gateway: {
          description: 'Gateway agent',
          content: 'Help.',
          model: 'custom:team-a',
        },
      });
      const result = formatter.format(ast, { version: 'full' });

      const agent = result.additionalFiles?.find((f) => f.path === '.cursor/agents/gateway.md');
      expect(agent?.content).toContain("model: 'custom:team-a'");
    });

    it('should emit both skills and subagents in full mode', () => {
      const ast: Program = {
        type: 'Program',
        uses: [],
        extends: [],
        loc: createLoc(),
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
          {
            type: 'Block',
            name: 'agents',
            content: {
              type: 'ObjectContent',
              properties: {
                deployer: {
                  description: 'Deploy agent',
                  content: 'Handle deployments.',
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };
      const result = formatter.format(ast, { version: 'full' });
      const skillFile = result.additionalFiles?.find(
        (f) => f.path === '.agents/skills/deploy/SKILL.md'
      );
      const agentFile = result.additionalFiles?.find(
        (f) => f.path === '.cursor/agents/deployer.md'
      );
      expect(skillFile).toBeDefined();
      expect(agentFile).toBeDefined();
    });

    it('should emit hooks.json when @hooks block present', () => {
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
      };
      const result = formatter.format(ast, { version: 'full' });
      const hooksFile = result.additionalFiles?.find((f) => f.path === '.cursor/hooks.json');
      expect(hooksFile).toBeDefined();
      const parsed = JSON.parse(hooksFile!.content) as Record<string, unknown>;
      expect(parsed).toHaveProperty('version', 1);
      expect(parsed).toHaveProperty('hooks.preToolUse');
      expect(parsed).toHaveProperty(
        'hooks.preToolUse.0.command',
        expect.stringContaining('requires a Git worktree project root')
      );
      expect(result.warnings).toBeUndefined();
    });

    it.each([undefined, 'modern', 'multifile', 'legacy', 'agents-md'])(
      'should report PS4002 and omit hooks when @hooks block present in %s mode',
      (version) => {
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
                  'my-hook': {
                    event: 'pre-tool-use',
                    command: ['echo', 'hello'],
                  },
                },
                loc: createLoc(),
              },
              loc: createLoc(),
            },
          ],
        };
        const result = formatter.format(ast, version ? { version } : undefined);
        const hooksFile = result.additionalFiles?.find((f) => f.path === '.cursor/hooks.json');
        expect(hooksFile).toBeUndefined();
        expect(result.warnings).toEqual([
          {
            code: 'PS4002',
            message: `Cursor ${version ?? 'modern'} mode cannot emit @hooks and will omit them.`,
            suggestion: "Use Cursor version 'full'.",
            location: createLoc(),
          },
        ]);
      }
    );

    it('should also report @agents loss on the hooks omission path', () => {
      const ast: Program = {
        type: 'Program',
        uses: [],
        extends: [],
        loc: createLoc(),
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
                } as Record<string, Value>,
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
          {
            type: 'Block',
            name: 'hooks',
            content: {
              type: 'ObjectContent',
              properties: {
                'my-hook': {
                  event: 'pre-tool-use',
                  command: ['echo', 'hello'],
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };
      const result = formatter.format(ast, { version: 'modern' });
      const codes = (result.warnings ?? []).map((warning) => warning.code);
      expect(codes).toContain('PS4003');
      expect(codes).toContain('PS4002');
    });

    it('should not warn when all hooks are disabled in non-full mode', () => {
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
                'my-hook': {
                  event: 'pre-tool-use',
                  command: ['echo', 'hello'],
                  enabled: false,
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };
      const result = formatter.format(ast);
      expect(result.warnings).toBeUndefined();
    });

    it('should honor a Cursor enabled override in non-full mode', () => {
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
                overridden: {
                  event: 'pre-tool-use',
                  command: ['echo', 'hello'],
                  enabled: false,
                  targets: {
                    cursor: { enabled: true },
                  },
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast);

      expect(result.warnings).toEqual([
        {
          code: 'PS4002',
          message: 'Cursor modern mode cannot emit @hooks and will omit them.',
          suggestion: "Use Cursor version 'full'.",
          location: createLoc(),
        },
      ]);
    });

    it('should omit hooks.json when every hook is disabled', () => {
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
                disabled: {
                  event: 'pre-tool-use',
                  command: ['echo', 'hello'],
                  enabled: false,
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };

      const result = formatter.format(ast, { version: 'full' });

      expect(
        result.additionalFiles?.find((file) => file.path === '.cursor/hooks.json')
      ).toBeUndefined();
      expect(result.managedOutputFiles).toContain('.cursor/hooks.json');
    });

    it('should emit mcp.json when @mcpServers block present', () => {
      const ast: Program = {
        type: 'Program',
        uses: [],
        extends: [],
        loc: createLoc(),
        blocks: [
          {
            type: 'Block',
            name: 'mcpServers',
            content: {
              type: 'ObjectContent',
              properties: {
                fs: {
                  transport: 'stdio',
                  command: ['node', 'fs.mjs'],
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };
      const result = formatter.format(ast, { version: 'full' });
      const mcpFile = result.additionalFiles?.find((f) => f.path === '.cursor/mcp.json');
      expect(mcpFile).toBeDefined();
      const parsed = JSON.parse(mcpFile!.content) as { mcpServers: Record<string, unknown> };
      expect(parsed.mcpServers).toHaveProperty('fs');
    });

    it('should emit plugins.json when @plugins block present', () => {
      const ast: Program = {
        type: 'Program',
        uses: [],
        extends: [],
        loc: createLoc(),
        blocks: [
          {
            type: 'Block',
            name: 'plugins',
            content: {
              type: 'ObjectContent',
              properties: {
                'my-plugin': {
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
      const result = formatter.format(ast, { version: 'full' });
      const pluginsFile = result.additionalFiles?.find((f) => f.path === '.cursor/plugins.json');
      expect(pluginsFile).toBeDefined();
      const parsed = JSON.parse(pluginsFile!.content) as { plugins: Record<string, unknown> };
      expect(parsed.plugins).toHaveProperty('my-plugin');
    });

    it('should add mcpServers to subagent frontmatter', () => {
      const ast: Program = {
        type: 'Program',
        uses: [],
        extends: [],
        loc: createLoc(),
        blocks: [
          {
            type: 'Block',
            name: 'agents',
            content: {
              type: 'ObjectContent',
              properties: {
                reviewer: {
                  description: 'Reviewer',
                  content: 'Review code.',
                  mcpServers: ['scanner', 'linear'],
                } as unknown as Record<string, import('@promptscript/core').Value>,
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
      };
      const result = formatter.format(ast, { version: 'full' });
      const agentFile = result.additionalFiles?.find(
        (f) => f.path === '.cursor/agents/reviewer.md'
      );
      expect(agentFile).toBeDefined();
      expect(agentFile!.content).toContain('mcpServers: ["scanner", "linear"]');
    });

    it('should add object-form mcpServers keys to subagent frontmatter', () => {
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
                  content: 'Review code.',
                  mcpServers: {
                    scanner: true,
                    linear: {
                      scope: 'project',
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
      const agentFile = result.additionalFiles?.find(
        (file) => file.path === '.cursor/agents/reviewer.md'
      );

      expect(agentFile).toBeDefined();
      expect(agentFile!.content).toContain('mcpServers: ["scanner", "linear"]');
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

    it('should render nested objects and booleans in @standards.git', () => {
      const ast = createStandardsProgram({
        git: {
          format: 'Conventional Commits',
          mergeRequest: {
            title: 'merge commit summary',
            description: 'purpose and Jira link',
          },
          requireReview: true,
          legacy: false,
          draft: null,
        },
      });

      const result = formatter.format(ast);

      expect(result.content).toContain('Git Commits:');
      expect(result.content).toContain('- format: Conventional Commits');
      expect(result.content).toContain(
        '- mergeRequest: title: merge commit summary, description: purpose and Jira link'
      );
      expect(result.content).toContain('- requireReview');
      expect(result.content).not.toContain('legacy');
      expect(result.content).not.toContain('draft');
    });

    it('should render non-string values in @standards.config', () => {
      const ast = createStandardsProgram({
        config: {
          eslint: 'inherit from eslint.base.config.cjs',
          tabWidth: 2,
          plugins: ['import', 'promise'],
          strict: true,
        },
      });

      const result = formatter.format(ast);

      expect(result.content).toContain('Config:');
      expect(result.content).toContain('- eslint: inherit from eslint.base.config.cjs');
      expect(result.content).toContain('- tabWidth: 2');
      expect(result.content).toContain('- plugins: import, promise');
      expect(result.content).toContain('- strict');
    });

    it('should render boolean values in @standards.documentation', () => {
      const ast = createStandardsProgram({
        documentation: {
          verifyBefore: true,
          styleGuide: 'Use Diataxis structure',
        },
      });

      const result = formatter.format(ast);

      expect(result.content).toContain('Documentation:');
      expect(result.content).toContain('- verifyBefore');
      expect(result.content).toContain('- Use Diataxis structure');
    });

    it('should render custom keys in @standards.diagrams', () => {
      const ast = createStandardsProgram({
        diagrams: {
          format: 'Mermaid',
          layout: 'flowchart TB',
          renderPng: true,
        },
      });

      const result = formatter.format(ast);

      expect(result.content).toContain('Diagrams:');
      expect(result.content).toContain('- Use Mermaid');
      expect(result.content).toContain('- layout: flowchart TB');
      expect(result.content).toContain('- renderPng');
    });
  });
});

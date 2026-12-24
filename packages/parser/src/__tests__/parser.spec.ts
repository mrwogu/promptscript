import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse, parseOrThrow } from '../parse.js';
import { ParseError, SYNTAX_FEATURES } from '@promptscript/core';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const fixturesDir = join(__dirname, '__fixtures__');

function loadFixture(name: string): string {
  return readFileSync(join(fixturesDir, name), 'utf-8');
}

describe('parse', () => {
  describe('minimal example', () => {
    it('should parse a minimal PromptScript file', () => {
      const source = loadFixture('minimal.prs');
      const result = parse(source, { filename: 'minimal.prs' });

      expect(result.errors).toHaveLength(0);
      expect(result.ast).not.toBeNull();
      expect(result.ast?.type).toBe('Program');
      expect(result.ast?.meta).toBeDefined();
      expect(result.ast?.meta?.fields['id']).toBe('test-project');
      expect(result.ast?.meta?.fields['syntax']).toBe('1.0.0');
    });
  });

  describe('complete example', () => {
    it('should parse a complete PromptScript file', () => {
      const source = loadFixture('complete.prs');
      const result = parse(source, { filename: 'complete.prs' });

      expect(result.errors).toHaveLength(0);
      expect(result.ast).not.toBeNull();
    });

    it('should parse meta block', () => {
      const source = loadFixture('complete.prs');
      const result = parse(source);

      expect(result.ast?.meta?.fields['id']).toBe('my-project');
      expect(result.ast?.meta?.fields['syntax']).toBe('1.0.0');
      expect(result.ast?.meta?.fields['tags']).toEqual(['frontend', 'typescript']);
    });

    it('should parse inherit declaration', () => {
      const source = loadFixture('complete.prs');
      const result = parse(source);

      expect(result.ast?.inherit).toBeDefined();
      expect(result.ast?.inherit?.path.namespace).toBe('company');
      expect(result.ast?.inherit?.path.segments).toEqual(['frontend-team']);
    });

    it('should parse use declarations', () => {
      const source = loadFixture('complete.prs');
      const result = parse(source);

      expect(result.ast?.uses).toHaveLength(2);
      expect(result.ast?.uses[0]?.path.namespace).toBe('core');
      expect(result.ast?.uses[0]?.alias).toBeUndefined();
      expect(result.ast?.uses[1]?.alias).toBe('sec');
    });

    it('should parse blocks', () => {
      const source = loadFixture('complete.prs');
      const result = parse(source);

      const blockNames = result.ast?.blocks.map((b) => b.name);
      expect(blockNames).toContain('identity');
      expect(blockNames).toContain('context');
      expect(blockNames).toContain('standards');
      expect(blockNames).toContain('restrictions');
      expect(blockNames).toContain('shortcuts');
      expect(blockNames).toContain('params');
    });

    it('should parse extend blocks', () => {
      const source = loadFixture('complete.prs');
      const result = parse(source);

      expect(result.ast?.extends).toHaveLength(1);
      expect(result.ast?.extends[0]?.targetPath).toBe('standards.code');
    });
  });

  describe('meta block', () => {
    it('should parse simple meta fields', () => {
      const source = `
        @meta {
          id: "test"
          syntax: "1.0.0"
        }
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      expect(result.ast?.meta?.fields['id']).toBe('test');
      expect(result.ast?.meta?.fields['syntax']).toBe('1.0.0');
    });

    it('should parse arrays in meta', () => {
      const source = `
        @meta {
          tags: [frontend, backend, api]
        }
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      expect(result.ast?.meta?.fields['tags']).toEqual(['frontend', 'backend', 'api']);
    });
  });

  describe('text content', () => {
    it('should parse text blocks', () => {
      const source = `
        @identity {
          """
          You are a helpful assistant.
          """
        }
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      const identity = result.ast?.blocks.find((b) => b.name === 'identity');
      expect(identity).toBeDefined();
      expect(identity?.content.type).toBe('TextContent');
    });
  });

  describe('restrictions', () => {
    it('should parse restriction items', () => {
      const source = `
        @restrictions {
          - "Never expose secrets"
          - "Always validate input"
        }
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      const restrictions = result.ast?.blocks.find((b) => b.name === 'restrictions');
      expect(restrictions).toBeDefined();
      expect(restrictions?.content.type).toBe('ObjectContent');
      if (restrictions?.content.type === 'ObjectContent') {
        expect(restrictions.content.properties['items']).toEqual([
          'Never expose secrets',
          'Always validate input',
        ]);
      }
    });
  });

  describe('type expressions', () => {
    it('should parse range types', () => {
      const source = `
        @params {
          level: range(1..10)
        }
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      const params = result.ast?.blocks.find((b) => b.name === 'params');
      expect(params?.content.type).toBe('ObjectContent');
      if (params?.content.type === 'ObjectContent') {
        const level = params.content.properties['level'];
        expect(level).toHaveProperty('type', 'TypeExpression');
        expect(level).toHaveProperty('kind', 'range');
      }
    });

    it('should parse enum types', () => {
      const source = `
        @params {
          format: enum("json", "xml", "text")
        }
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      const params = result.ast?.blocks.find((b) => b.name === 'params');
      if (params?.content.type === 'ObjectContent') {
        const format = params.content.properties['format'];
        expect(format).toHaveProperty('type', 'TypeExpression');
        expect(format).toHaveProperty('kind', 'enum');
      }
    });

    it.each([
      ['string', 'mode: string', 'mode'],
      ['number', 'retries: number', 'retries'],
      ['boolean', 'verbose: boolean', 'verbose'],
    ])('should parse %s types', (kind, declaration, name) => {
      const source = `
        @params {
          ${declaration}
        }
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      const params = result.ast?.blocks.find((b) => b.name === 'params');
      expect(params?.content.type).toBe('ObjectContent');
      if (params?.content.type === 'ObjectContent') {
        expect(params.content.properties[name]).toMatchObject({
          type: 'TypeExpression',
          kind,
        });
      }
    });

    it('should parse primitive types with defaults and optional markers', () => {
      const source = `
        @params {
          strictness: range(1..5) = 3
          format?: enum("json", "text", "markdown") = "text"
          verbose: boolean = false
          mode?: string = "fast"
          retries: number = 3
        }
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      const params = result.ast?.blocks.find((b) => b.name === 'params');
      const entries = params?.canonicalBody?.entries ?? [];
      expect(
        entries.map((entry) => (entry.type === 'FieldEntry' ? entry.name : entry.type))
      ).toEqual(['strictness', 'format', 'verbose', 'mode', 'retries']);

      const verbose = entries.find(
        (entry) => entry.type === 'FieldEntry' && entry.name === 'verbose'
      );
      expect(verbose).toMatchObject({
        value: { type: 'TypeExpressionValueNode', expression: { kind: 'boolean' } },
        defaultValue: { value: false },
      });
      expect(verbose && 'optional' in verbose ? verbose.optional : undefined).toBeFalsy();

      const mode = entries.find((entry) => entry.type === 'FieldEntry' && entry.name === 'mode');
      expect(mode).toMatchObject({
        optional: true,
        value: { type: 'TypeExpressionValueNode', expression: { kind: 'string' } },
        defaultValue: { value: 'fast' },
      });
    });
  });

  describe('path references', () => {
    it('should parse absolute paths', () => {
      const source = '@inherit @org/project/file';
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      expect(result.ast?.inherit?.path.namespace).toBe('org');
      expect(result.ast?.inherit?.path.segments).toEqual(['project', 'file']);
      expect(result.ast?.inherit?.path.isRelative).toBe(false);
    });

    it('should parse versioned paths', () => {
      const source = '@inherit @org/lib@2.0.0';
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      expect(result.ast?.inherit?.path.version).toBe('2.0.0');
    });

    it('should parse relative paths', () => {
      const source = '@inherit ./local/file';
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      expect(result.ast?.inherit?.path.isRelative).toBe(true);
      expect(result.ast?.inherit?.path.segments).toEqual(['local', 'file']);
    });
  });

  describe('error handling', () => {
    it('should return errors for invalid syntax', () => {
      const source = '@meta { id }'; // Missing colon and value
      const result = parse(source);

      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.ast).toBeNull();
    });

    it('should include file location in errors', () => {
      const source = '@meta { id }';
      const result = parse(source, { filename: 'test.prs' });

      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.errors[0]?.location?.file).toBe('test.prs');
    });

    it('should support tolerant mode', () => {
      const source = '@meta { id }';
      const result = parse(source, { tolerant: true });

      expect(result.errors.length).toBeGreaterThan(0);
      // In tolerant mode, we still try to produce an AST
    });
  });

  describe('nested objects', () => {
    it('should parse nested objects', () => {
      const source = `
        @standards {
          code: {
            style: "clean"
            testing: {
              required: true
              coverage: 80
            }
          }
        }
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      const standards = result.ast?.blocks.find((b) => b.name === 'standards');
      expect(standards?.content.type).toBe('ObjectContent');
      if (standards?.content.type === 'ObjectContent') {
        const code = standards.content.properties['code'] as Record<string, unknown>;
        expect(code['style']).toBe('clean');
        const testing = code['testing'] as Record<string, unknown>;
        expect(testing['required']).toBe(true);
        expect(testing['coverage']).toBe(80);
      }
    });
  });

  describe('regular block replacement modifier', () => {
    it('should represent replacement fields explicitly on @extend', () => {
      const source = `
        @meta { id: "test" syntax: "1.3.0" }
        @extend standards {
          testing!: ["Use Vitest"]
          linting: ["Use ESLint"]
        }
      `;

      const result = parse(source, { filename: 'replace.prs' });

      expect(result.errors).toHaveLength(0);
      const extension = result.ast?.extends[0];
      expect(extension?.content.type).toBe('ObjectContent');
      expect(extension?.replacements).toEqual([
        expect.objectContaining({
          type: 'ReplaceModifier',
          property: 'testing',
          loc: expect.objectContaining({ file: 'replace.prs' }),
        }),
      ]);
      if (extension?.content.type === 'ObjectContent') {
        expect(extension.content.properties).toEqual({
          testing: ['Use Vitest'],
          linting: ['Use ESLint'],
        });
        expect(extension.content.properties).not.toHaveProperty('testing!');
      }
    });

    it('should reject the replace modifier outside @extend', () => {
      const result = parse(`
        @meta { id: "test" syntax: "1.3.0" }
        @standards {
          testing!: ["Use Vitest"]
        }
      `);

      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.ast).toBeNull();
    });

    it('should reject the replace modifier combined with a default value', () => {
      const result = parse(`
        @meta { id: "test" syntax: "1.3.0" }
        @extend standards {
          testing!: ["Use Vitest"] = ["Use Jest"]
        }
      `);

      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.errors[0]?.message).toContain("'!' replace modifier cannot be combined");
      expect(result.ast).toBeNull();
    });
  });

  describe('section header overrides', () => {
    it('should parse primary and derived headers as ordered presentation entries', () => {
      const result = parse(
        `@meta { id: "test" syntax: "1.5.0" }
@standards {
  code: ["Use strict TypeScript"]
  @header "Coding Rules"
  @header git-commits "Commit Rules"
}`,
        { filename: 'headers.prs' }
      );

      expect(result.errors).toHaveLength(0);
      const standards = result.ast?.blocks[0];
      expect(standards?.content).toMatchObject({
        type: 'ObjectContent',
        properties: { code: ['Use strict TypeScript'] },
      });
      expect(standards?.canonicalBody?.entries).toMatchObject([
        { type: 'FieldEntry', name: 'code' },
        {
          type: 'PresentationEntry',
          title: 'Coding Rules',
          source: 'explicit',
          loc: { file: 'headers.prs', line: 4, column: 3 },
          titleLoc: { file: 'headers.prs', line: 4, column: 11 },
        },
        {
          type: 'PresentationEntry',
          sectionId: 'git-commits',
          title: 'Commit Rules',
          source: 'explicit',
          sectionLoc: { file: 'headers.prs', line: 5, column: 11 },
          titleLoc: { file: 'headers.prs', line: 5, column: 23 },
        },
      ]);
      expect(result.ast?.syntaxFeatures).toEqual([
        {
          feature: 'section-header-override',
          location: expect.objectContaining({ file: 'headers.prs', line: 4, column: 3 }),
        },
        {
          feature: 'section-header-override',
          location: expect.objectContaining({ file: 'headers.prs', line: 5, column: 3 }),
        },
      ]);
    });

    it('should preserve header fields as domain data', () => {
      const result = parse(`
        @standards {
          header: "domain header"
          headers: { authorization: "Bearer token" }
        }
      `);

      expect(result.errors).toHaveLength(0);
      expect(result.ast?.blocks[0]?.content).toMatchObject({
        type: 'ObjectContent',
        properties: {
          header: 'domain header',
          headers: { authorization: 'Bearer token' },
        },
      });
      expect(result.ast?.blocks[0]?.canonicalBody?.entries).not.toContainEqual(
        expect.objectContaining({ type: 'PresentationEntry' })
      );
    });

    it('should opt registered text blocks into initial heading fallback at syntax 1.5.0', () => {
      const current = parse(`
        @meta { id: "current" syntax: "1.5.0" }
        @identity {
          """## Localized Project
          Project details"""
        }
      `);
      const legacy = parse(`
        @meta { id: "legacy" syntax: "1.4.0" }
        @identity {
          """## Localized Project
          Project details"""
        }
      `);

      expect(current.errors).toHaveLength(0);
      expect(current.ast?.blocks[0]?.canonicalBody?.entries).toMatchObject([
        {
          type: 'PresentationEntry',
          title: 'Localized Project',
          source: 'legacy',
        },
        { type: 'TextEntry', text: 'Project details' },
      ]);
      expect(current.ast?.blocks[0]?.content).toMatchObject({
        type: 'TextContent',
        value: 'Project details',
      });
      expect(current.ast?.syntaxFeatures).toContainEqual(
        expect.objectContaining({
          feature: SYNTAX_FEATURES.SECTION_HEADER_OVERRIDE,
        })
      );
      expect(legacy.ast?.blocks[0]?.canonicalBody?.entries).toMatchObject([
        {
          type: 'TextEntry',
          text: '## Localized Project\nProject details',
        },
      ]);
    });

    it('should keep the initial heading as text when @header is explicit', () => {
      const result = parse(`
        @meta { id: "header" syntax: "1.5.0" }
        @context {
          @header "Background"
          """## A
          Text a."""
        }
      `);

      expect(result.errors).toHaveLength(0);
      expect(result.ast?.blocks[0]?.canonicalBody?.entries).toMatchObject([
        { type: 'PresentationEntry', title: 'Background', source: 'explicit' },
        { type: 'TextEntry', text: '## A\nText a.' },
      ]);
    });

    it('should preserve initial headings in unregistered custom blocks', () => {
      const result = parse(`
        @meta { id: "custom" syntax: "1.5.0" }
        @custom {
          """## Domain Heading
          Domain details"""
        }
      `);

      expect(result.errors).toHaveLength(0);
      expect(result.ast?.blocks[0]?.canonicalBody?.entries).toMatchObject([
        {
          type: 'TextEntry',
          text: '## Domain Heading\nDomain details',
        },
      ]);
    });
  });

  describe('literal values', () => {
    it('should parse boolean values', () => {
      const source = `
        @meta {
          enabled: true
          disabled: false
        }
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      expect(result.ast?.meta?.fields['enabled']).toBe(true);
      expect(result.ast?.meta?.fields['disabled']).toBe(false);
    });

    it('should parse null values', () => {
      const source = `
        @meta {
          optional: null
        }
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      expect(result.ast?.meta?.fields['optional']).toBeNull();
    });

    it('should parse numeric values', () => {
      const source = `
        @meta {
          count: 42
          ratio: 3.14
          negative: -10
        }
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      expect(result.ast?.meta?.fields['count']).toBe(42);
      expect(result.ast?.meta?.fields['ratio']).toBe(3.14);
      expect(result.ast?.meta?.fields['negative']).toBe(-10);
    });
  });

  describe('source locations', () => {
    it('should track source locations for meta block', () => {
      const source = '@meta {\n  id: "test"\n}';
      const result = parse(source, { filename: 'test.prs' });

      expect(result.ast?.meta?.loc.file).toBe('test.prs');
      expect(result.ast?.meta?.loc.line).toBe(1);
      expect(result.ast?.meta?.loc.column).toBe(1);
    });
  });

  describe('skills block', () => {
    it('should parse skills block with nested skill definitions', () => {
      const source = `
        @skills {
          commit: {
            description: "Create git commits"
            disableModelInvocation: true
            content: "Instructions for commit skill..."
          }
          review: {
            description: "Review code changes"
            userInvocable: true
          }
        }
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      const skills = result.ast?.blocks.find((b) => b.name === 'skills');
      expect(skills).toBeDefined();
      expect(skills?.content.type).toBe('ObjectContent');
      if (skills?.content.type === 'ObjectContent') {
        const commit = skills.content.properties['commit'] as Record<string, unknown>;
        expect(commit['description']).toBe('Create git commits');
        expect(commit['disableModelInvocation']).toBe(true);
        expect(commit['content']).toBe('Instructions for commit skill...');

        const review = skills.content.properties['review'] as Record<string, unknown>;
        expect(review['description']).toBe('Review code changes');
        expect(review['userInvocable']).toBe(true);
      }
    });

    it('should parse skills block with arrays', () => {
      const source = `
        @skills {
          deploy: {
            description: "Deploy the application"
            allowedTools: ["Bash", "Read", "Write"]
            context: "fork"
            agent: "general-purpose"
          }
        }
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      const skills = result.ast?.blocks.find((b) => b.name === 'skills');
      expect(skills?.content.type).toBe('ObjectContent');
      if (skills?.content.type === 'ObjectContent') {
        const deploy = skills.content.properties['deploy'] as Record<string, unknown>;
        expect(deploy['allowedTools']).toEqual(['Bash', 'Read', 'Write']);
        expect(deploy['context']).toBe('fork');
        expect(deploy['agent']).toBe('general-purpose');
      }
    });
  });

  describe('local block', () => {
    it('should parse local block with text content', () => {
      const source = `
        @local {
          """
          Private instructions for local development.
          This content is not committed to git.
          """
        }
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      const local = result.ast?.blocks.find((b) => b.name === 'local');
      expect(local).toBeDefined();
      expect(local?.content.type).toBe('TextContent');
      if (local?.content.type === 'TextContent') {
        expect(local.content.value).toContain('Private instructions');
        expect(local.content.value).toContain('not committed to git');
      }
    });

    it('should parse local block with object content', () => {
      const source = `
        @local {
          apiKey: "dev-secret-key"
          debugMode: true
          customPaths: ["/tmp/dev", "/var/local"]
        }
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      const local = result.ast?.blocks.find((b) => b.name === 'local');
      expect(local?.content.type).toBe('ObjectContent');
      if (local?.content.type === 'ObjectContent') {
        expect(local.content.properties['apiKey']).toBe('dev-secret-key');
        expect(local.content.properties['debugMode']).toBe(true);
        expect(local.content.properties['customPaths']).toEqual(['/tmp/dev', '/var/local']);
      }
    });

    it('should parse local block with mixed content', () => {
      const source = `
        @local {
          """
          Local development notes.
          """
          envFile: ".env.local"
        }
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      const local = result.ast?.blocks.find((b) => b.name === 'local');
      expect(local?.content.type).toBe('MixedContent');
      if (local?.content.type === 'MixedContent') {
        expect(local.content.text?.value).toContain('Local development notes');
        expect(local.content.properties['envFile']).toBe('.env.local');
      }
    });
  });
});

describe('parse URL imports', () => {
  it('should parse @use with a basic URL path', () => {
    const result = parse('@use github.com/acme/repo/standards/security');
    expect(result.errors).toHaveLength(0);
    expect(result.ast?.uses).toHaveLength(1);
    const use = result.ast!.uses[0]!;
    expect(use.path.isRelative).toBe(false);
    expect(use.path.raw).toBe('github.com/acme/repo/standards/security');
  });

  it('should parse @use URL path with exact semver version', () => {
    const result = parse('@use github.com/acme/repo/path@1.2.0');
    expect(result.errors).toHaveLength(0);
    expect(result.ast!.uses[0]!.path.version).toBe('1.2.0');
  });

  it('should parse @use URL path with semver range', () => {
    const result = parse('@use github.com/acme/repo/path@^1.0.0');
    expect(result.errors).toHaveLength(0);
    expect(result.ast!.uses[0]!.path.version).toBe('^1.0.0');
  });

  it('should parse @use URL path with branch name', () => {
    const result = parse('@use github.com/acme/repo/path@main');
    expect(result.errors).toHaveLength(0);
    expect(result.ast!.uses[0]!.path.version).toBe('main');
  });

  it('should parse @use URL path with alias', () => {
    const result = parse('@use github.com/acme/repo/path as mylib');
    expect(result.errors).toHaveLength(0);
    expect(result.ast!.uses[0]!.alias).toBe('mylib');
  });

  it('should parse URL segments correctly', () => {
    const result = parse('@use github.com/acme/repo/standards/security');
    expect(result.errors).toHaveLength(0);
    const path = result.ast!.uses[0]!.path;
    expect(path.segments).toEqual(['github.com', 'acme', 'repo', 'standards', 'security']);
  });

  it('should parse @inherit with a URL path', () => {
    const result = parse('@inherit github.com/company/base-config/standards');
    expect(result.errors).toHaveLength(0);
    expect(result.ast?.inherit).toBeDefined();
    expect(result.ast!.inherit!.path.isRelative).toBe(false);
    expect(result.ast!.inherit!.path.raw).toBe('github.com/company/base-config/standards');
  });
});

describe('parse scoped imports', () => {
  it('should keep the version separate from a scoped URL path', () => {
    const result = parse('@use github.com/acme/shared/@org/base@1.2.0');
    expect(result.errors).toHaveLength(0);
    const path = result.ast!.uses[0]!.path;
    expect(path.raw).toBe('github.com/acme/shared/@org/base@1.2.0');
    expect(path.version).toBe('1.2.0');
    expect(path.segments).toEqual(['github.com', 'acme', 'shared', '@org', 'base']);
  });

  it('should accept a semver range after a scoped URL path', () => {
    const result = parse('@use github.com/acme/shared/@org/base@^1.0.0');
    expect(result.errors).toHaveLength(0);
    expect(result.ast!.uses[0]!.path.version).toBe('^1.0.0');
  });

  it('should leave a scoped URL path without a version unversioned', () => {
    const result = parse('@use github.com/acme/shared/@org/base');
    expect(result.errors).toHaveLength(0);
    const path = result.ast!.uses[0]!.path;
    expect(path.version).toBeUndefined();
    expect(path.segments).toEqual(['github.com', 'acme', 'shared', '@org', 'base']);
  });

  it('should keep the version separate from a scoped registry path', () => {
    const result = parse('@use @company/@stacks/react@1.0.0');
    expect(result.errors).toHaveLength(0);
    const path = result.ast!.uses[0]!.path;
    expect(path.namespace).toBe('company');
    expect(path.version).toBe('1.0.0');
    expect(path.segments).toEqual(['@stacks', 'react']);
  });
});

describe('parse SSH imports', () => {
  it('should parse an SSH path', () => {
    const result = parse('@use git@github.com:acme/private-skills/security');
    expect(result.errors).toHaveLength(0);
    const path = result.ast!.uses[0]!.path;
    expect(path.raw).toBe('git@github.com:acme/private-skills/security');
    expect(path.isRelative).toBe(false);
    expect(path.version).toBeUndefined();
  });

  it('should parse an SSH path with a scope and a version', () => {
    const result = parse('@use git@github.com:acme/private-skills/@fragments/security@1.2.0');
    expect(result.errors).toHaveLength(0);
    const path = result.ast!.uses[0]!.path;
    expect(path.version).toBe('1.2.0');
    expect(path.segments).toEqual([
      'git@github.com',
      'acme',
      'private-skills',
      '@fragments',
      'security',
    ]);
  });

  it('should parse @inherit with an SSH path', () => {
    const result = parse('@inherit git@github.com:acme/base/standards@main');
    expect(result.errors).toHaveLength(0);
    expect(result.ast!.inherit!.path.version).toBe('main');
  });
});

describe('parse PathReference extended versions', () => {
  it('should parse @use with semver range version', () => {
    const result = parse('@use @acme/security@^1.0.0');
    expect(result.errors).toHaveLength(0);
    expect(result.ast!.uses[0]!.path.version).toBe('^1.0.0');
    expect(result.ast!.uses[0]!.path.namespace).toBe('acme');
  });

  it('should parse @use with branch name version', () => {
    const result = parse('@use @acme/security@main');
    expect(result.errors).toHaveLength(0);
    expect(result.ast!.uses[0]!.path.version).toBe('main');
    expect(result.ast!.uses[0]!.path.namespace).toBe('acme');
  });
});

describe('@examples block', () => {
  it('should parse top-level @examples block without errors', () => {
    const source = loadFixture('examples-block.prs');
    const result = parse(source, { filename: 'examples-block.prs' });

    expect(result.errors).toHaveLength(0);
    expect(result.ast).not.toBeNull();
  });

  it('should parse top-level @examples with nested input/output objects', () => {
    const source = loadFixture('examples-block.prs');
    const result = parse(source, { filename: 'examples-block.prs' });

    const examples = result.ast?.blocks.find((b) => b.name === 'examples');
    expect(examples).toBeDefined();
    expect(examples?.content.type).toBe('ObjectContent');
    if (examples?.content.type === 'ObjectContent') {
      const simpleExample = examples.content.properties['simple-example'] as Record<
        string,
        unknown
      >;
      expect(simpleExample['input']).toBe('before code');
      expect(simpleExample['output']).toBe('after code');

      const withDescription = examples.content.properties['with-description'] as Record<
        string,
        unknown
      >;
      expect(withDescription['description']).toBe('A described example');
      expect(withDescription['input']).toBeDefined();
      expect(withDescription['output']).toBeDefined();
    }
  });

  it('should parse examples nested inside @skills', () => {
    const source = loadFixture('examples-block.prs');
    const result = parse(source, { filename: 'examples-block.prs' });

    const skills = result.ast?.blocks.find((b) => b.name === 'skills');
    expect(skills).toBeDefined();
    expect(skills?.content.type).toBe('ObjectContent');
    if (skills?.content.type === 'ObjectContent') {
      const refactoring = skills.content.properties['refactoring'] as Record<string, unknown>;
      expect(refactoring['description']).toBe('Code refactoring');

      const skillExamples = refactoring['examples'] as Record<string, unknown>;
      expect(skillExamples).toBeDefined();
      const extractMethod = skillExamples['extract-method'] as Record<string, unknown>;
      expect(extractMethod['input']).toBe('inline code');
      expect(extractMethod['output']).toBe('extracted method');
    }
  });
});

describe('@guards with requires', () => {
  it('should parse @guards block with requires arrays without errors', () => {
    const source = loadFixture('guard-requires.prs');
    const result = parse(source, { filename: 'guard-requires.prs' });

    expect(result.errors).toHaveLength(0);
    expect(result.ast).not.toBeNull();
  });

  it('should parse requires array inside guard entries', () => {
    const source = loadFixture('guard-requires.prs');
    const result = parse(source, { filename: 'guard-requires.prs' });

    const guards = result.ast?.blocks.find((b) => b.name === 'guards');
    expect(guards).toBeDefined();
    expect(guards?.content.type).toBe('ObjectContent');
    if (guards?.content.type === 'ObjectContent') {
      const apiControllers = guards.content.properties['api-controllers'] as Record<
        string,
        unknown
      >;
      expect(apiControllers['applyTo']).toEqual(['**/*.controller.ts']);
      expect(apiControllers['requires']).toEqual(['api-validation', 'api-security']);

      const apiValidation = guards.content.properties['api-validation'] as Record<string, unknown>;
      expect(apiValidation['applyTo']).toEqual(['**/*.validator.ts']);
      expect(apiValidation['requires']).toBeUndefined();

      const apiSecurity = guards.content.properties['api-security'] as Record<string, unknown>;
      expect(apiSecurity['requires']).toEqual(['api-validation']);
    }
  });

  it('should parse guard entries with content text blocks', () => {
    const source = loadFixture('guard-requires.prs');
    const result = parse(source, { filename: 'guard-requires.prs' });

    const guards = result.ast?.blocks.find((b) => b.name === 'guards');
    expect(guards?.content.type).toBe('ObjectContent');
    if (guards?.content.type === 'ObjectContent') {
      const apiControllers = guards.content.properties['api-controllers'] as Record<
        string,
        unknown
      >;
      expect(apiControllers['content']).toBeDefined();
    }
  });
});

describe('parseOrThrow', () => {
  it('should return AST on success', () => {
    const source = '@meta { id: "test" }';
    const ast = parseOrThrow(source);

    expect(ast.type).toBe('Program');
    expect(ast.meta?.fields['id']).toBe('test');
  });

  it('should throw ParseError on failure', () => {
    const source = '@meta { invalid';

    expect(() => parseOrThrow(source)).toThrow(ParseError);
  });

  it('should include filename in thrown error', () => {
    const source = '@meta { invalid';

    try {
      parseOrThrow(source, { filename: 'test.prs' });
      expect.fail('Should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(ParseError);
      expect((error as ParseError).location?.file).toBe('test.prs');
    }
  });
});

describe('number literal overflow', () => {
  it('reports a located error instead of accepting Infinity', () => {
    const source = `@context { a: ${'9'.repeat(400)} }`;

    const result = parse(source, { filename: 'big.prs' });

    expect(result.ast).toBeNull();
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]!.message).toContain('is too large to represent. Use a smaller number.');
    expect(result.errors[0]!.location).toMatchObject({ file: 'big.prs', line: 1, column: 15 });
  });

  it('reports an overflowing range bound once, with its location', () => {
    const result = parse(`@params { a: range(1..${'9'.repeat(400)}) }`, { filename: 'big.prs' });

    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]!.location).toMatchObject({ file: 'big.prs', line: 1, column: 23 });
  });

  it('reports each overflowing bound of a range', () => {
    const big = '9'.repeat(400);

    const result = parse(`@params { a: range(${big}..${big}) }`);

    expect(result.errors).toHaveLength(2);
  });
});

describe('text block locations', () => {
  const textLoc = (block: string): unknown => {
    const ast = parseOrThrow(`@identity {\n${block}\n}\n`, { filename: 'text.prs' });
    const content = ast.blocks[0]!.content;
    return content.type === 'TextContent' ? content.loc : undefined;
  };

  it.each([
    ['on the line after the quotes', '  """\n  text\n  """', { line: 3, column: 3, offset: 20 }],
    ['on the line of the quotes', '  """text"""', { line: 2, column: 6, offset: 17 }],
    ['after blank lines', '  """\n\n\n  text\n  """', { line: 5, column: 3, offset: 22 }],
    ['of an empty block', '  """\n  """', { line: 2, column: 3, offset: 14 }],
  ])('should point at the text %s', (_name, block, expected) => {
    expect(textLoc(block)).toEqual({ file: 'text.prs', ...expected });
  });

  it('should point at the text of a field value', () => {
    const ast = parseOrThrow('@standards {\n  note: """\nHello\n  """\n}\n');
    const content = ast.blocks[0]!.content;
    const note = content.type === 'ObjectContent' ? content.properties['note'] : undefined;

    expect(note).toMatchObject({ type: 'TextContent', loc: { line: 3, column: 1 } });
    expect(ast.blocks[0]!.canonicalBody?.entries[0]).toMatchObject({
      value: { loc: { line: 3, column: 1 } },
    });
  });
});

describe('@meta field positions', () => {
  it('records where each field key starts, params included, keeping the first of a repeat', () => {
    const { ast } = parse('@meta {\n  id: "a"\n    params: { a: string }\n  id: "b"\n}');

    const positions = Object.entries(ast!.meta!.fieldLocs!).map(([name, loc]) => [
      name,
      loc.line,
      loc.column,
    ]);

    expect(positions).toEqual([
      ['id', 2, 3],
      ['params', 3, 5],
    ]);
  });
});

describe('parse: a scope in an import path is no version', () => {
  it.each([
    ['@company/@stacks', undefined],
    ['@company/@org/base', undefined],
    ['@company/@org/base@1.2.0', '1.2.0'],
    ['github.com/acme/standards/@stacks', undefined],
    ['@company/base@feature/x', 'feature/x'],
    ['@company/base@dep/@org/x', 'dep/@org/x'],
    ['github.com/acme/repo@feature/x', 'feature/x'],
    ['git@github.com:acme/repo/skills', undefined],
    ['@company/@org@1.2.0', '1.2.0'],
    ['github.com/o/r/@stacks@1.2.0', '1.2.0'],
    ['@company/@org/base@user/x@fix', 'user/x@fix'],
    ['@company/base@user@fix', 'user@fix'],
    ['@company/base@my_branch', 'my_branch'],
    ['git@github.com:acme/repo/@stacks@my_branch', 'my_branch'],
  ])('should read the version of %s', (path, version) => {
    const result = parse(`@use ${path}`);

    expect(result.errors).toEqual([]);
    expect(result.ast!.uses[0]!.path.version).toBe(version);
  });
});

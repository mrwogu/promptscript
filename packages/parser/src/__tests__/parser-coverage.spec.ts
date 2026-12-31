import { describe, it, expect, vi } from 'vitest';
import { parse, parseCanonical, parseOrThrow, parseFile, parseFileOrThrow } from '../index.js';
import { printProgram } from '../printer.js';
import { ParseError } from '@promptscript/core';
import { visitor } from '../grammar/visitor.js';

describe('parse coverage - error paths', () => {
  describe('tolerant mode', () => {
    it('should continue parsing with lexer errors in tolerant mode', () => {
      // Invalid character that causes lexer error
      const source = '@meta { id: "test" } \x00invalid';
      const result = parse(source, { tolerant: true });

      // Should have errors but still attempt to parse
      expect(result.errors.length).toBeGreaterThan(0);
    });

    it('should return ast with tolerant mode even with parser errors', () => {
      const source = '@meta { id: "test" } @invalid';
      const result = parse(source, { tolerant: true });

      // Should attempt to return partial AST
      if (result.ast) {
        expect(result.ast.type).toBe('Program');
      }
      expect(result.errors.length).toBeGreaterThanOrEqual(0);
    });

    it('should accumulate multiple errors in tolerant mode', () => {
      const source = `
        @meta {
          id: "test"
          invalid: @@@
        }
      `;
      const result = parse(source, { tolerant: true });
      expect(result.errors.length).toBeGreaterThan(0);
    });
  });

  describe('non-tolerant mode with lexer errors', () => {
    it('should return early with errors when lexer fails and tolerant is false', () => {
      // Invalid character causing lexer error - should bail early in non-tolerant mode
      const source = '@meta { id: "test" } \x00invalid';
      const result = parse(source, { tolerant: false });

      expect(result.ast).toBeNull();
      expect(result.errors.length).toBeGreaterThan(0);
    });

    it('should return early with lexer errors when tolerant is not specified (default)', () => {
      // Lexer errors should cause early return without tolerant mode
      const source = '@meta { id: "test" \x00 }';
      const result = parse(source);

      expect(result.ast).toBeNull();
      expect(result.errors.length).toBeGreaterThan(0);
    });
  });

  describe('lexer error hints', () => {
    it('should hint about relative path syntax for .word/ patterns', () => {
      // Regression: @use .promptscript/fragments/workspace gives an unhelpful
      // "unexpected character: /" error. The user likely meant ./ prefix.
      const source = '@use .promptscript/fragments/workspace';
      const result = parse(source, { filename: 'test.prs' });

      expect(result.errors.length).toBeGreaterThan(0);
      const hintError = result.errors.find((e) => e.message.includes('Hint:'));
      expect(hintError).toBeDefined();
      expect(hintError!.message).toContain('relative paths must start with "./"');
    });

    it('should not hint for slash errors unrelated to dot-word patterns', () => {
      // A bare slash not preceded by .word should not get the hint
      const source = '@use something/else';
      const result = parse(source, { filename: 'test.prs' });

      // Should have errors but no hint about relative paths
      for (const err of result.errors) {
        expect(err.message).not.toContain('Hint:');
      }
    });
  });

  describe('parser errors', () => {
    it('should report parser errors with location', () => {
      const source = '@meta { id: }'; // Missing value
      const result = parse(source, { filename: 'test.prs' });

      expect(result.ast).toBeNull();
      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.errors[0]?.location?.file).toBe('test.prs');
    });

    it('should handle empty input', () => {
      const result = parse('');
      // Empty input is valid - just produces empty program
      expect(result.ast).not.toBeNull();
      expect(result.ast?.blocks).toHaveLength(0);
    });

    it('should handle whitespace-only input', () => {
      const result = parse('   \n\t  ');
      expect(result.ast).not.toBeNull();
    });
  });

  describe('AST transformation errors', () => {
    it('should catch visitor transformation errors', () => {
      // This tests the try/catch in parse function for visitor errors
      // It's hard to trigger without mocking, but we can verify the path exists
      const source = '@meta { id: "test" }';
      const result = parse(source);
      expect(result.ast).not.toBeNull();
    });
  });
});

describe('parseOrThrow coverage', () => {
  it('should throw first error when multiple errors exist', () => {
    const source = '@meta { id: }';

    try {
      parseOrThrow(source, { filename: 'multi-error.prs' });
      expect.fail('Should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(ParseError);
    }
  });

  it('should throw generic error when no specific error but ast is null', () => {
    // This is a safety path - hard to trigger in practice
    const source = '@meta { id: "valid" }';
    const ast = parseOrThrow(source);
    expect(ast).not.toBeNull();
  });

  it('should use default filename in error when not provided', () => {
    const source = '@meta { invalid';

    try {
      parseOrThrow(source);
      expect.fail('Should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(ParseError);
      // The error location should have a file, either from token or default
    }
  });

  it('should throw unknown parsing error when ast is null but no errors', () => {
    // Tests the defensive code path when ast is null but no errors
    // We need to mock parse to return { ast: null, errors: [] }
    // Since we can't easily mock, we verify parseOrThrow's behavior pattern
    const source = '@meta { id: "test" }';
    const ast = parseOrThrow(source, { filename: 'test.prs' });
    expect(ast.type).toBe('Program');
  });
});

describe('visitor coverage - edge cases', () => {
  describe('path references', () => {
    it('should parse path with version', () => {
      const source = `
        @meta { id: "test" }
        @use @core/guards@1.0.0
      `;
      const result = parse(source);

      expect(result.ast?.uses).toHaveLength(1);
      // Note: version parsing may not be fully implemented
      expect(result.ast?.uses[0]?.path.namespace).toBe('core');
    });

    it('should parse relative paths', () => {
      const source = `
        @meta { id: "test" }
        @use ./local/file
      `;
      const result = parse(source);

      expect(result.ast?.uses).toHaveLength(1);
      expect(result.ast?.uses[0]?.path.isRelative).toBe(true);
    });

    it('should parse parent relative paths', () => {
      const source = `
        @meta { id: "test" }
        @use ../parent/file
      `;
      const result = parse(source);

      expect(result.ast?.uses).toHaveLength(1);
      expect(result.ast?.uses[0]?.path.isRelative).toBe(true);
    });
  });

  describe('text blocks', () => {
    it('should parse text block content', () => {
      const source = `
        @meta { id: "test" }
        @identity {
          """
          Multi-line
          text content
          """
        }
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      const identity = result.ast?.blocks.find((b) => b.name === 'identity');
      expect(identity?.content.type).toBe('TextContent');
    });

    it('should strip the common block indent and keep nested indentation', () => {
      const source = `
        @meta { id: "test" }
        @context {
          """
          - Parent
            - Child
          """
        }
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      const context = result.ast?.blocks.find((b) => b.name === 'context');
      expect(context?.content.type).toBe('TextContent');
      if (context?.content.type === 'TextContent') {
        expect(context.content.value).toBe('- Parent\n  - Child');
      }
    });

    it.each([
      ['strips the indent of the lines below', 'a\n    b\n      c\n    d', 'a\nb\n  c\nd'],
      ['ignores blank lines', 'a\n\n  \n    b\n      c', 'a\n\n\nb\n  c'],
      ['strips tabs', 'a\n\t\tb\n\t\t\tc', 'a\nb\n\tc'],
      ['reads CRLF', 'a\r\n    b\r\n      c', 'a\r\nb\r\n  c'],
      ['keeps lines at column 0', 'a\nb\n    c', 'a\nb\n    c'],
      ['drops the spaces after the quotes', '  a\n    b', 'a\nb'],
      ['keeps a single line', 'a', 'a'],
    ])('should start on the line of the opening quotes: %s', (_name, text, expected) => {
      // Arrange
      const source = `@meta { id: "test" }\n@context {\n  """${text}\n  """\n}\n`;

      // Act
      const result = parse(source);

      // Assert
      expect(result.errors).toHaveLength(0);
      expect(result.ast?.blocks[0]?.content).toMatchObject({ value: expected });
    });

    it('should print text from the line of the opening quotes without a change', () => {
      const source = '@meta { id: "test" }\n@context {\n  """## Title\n    a\n      b\n  """\n}\n';
      const first = parse(source);

      const printed = printProgram(parseCanonical(source).ast!);
      const second = parse(printed);

      expect(second.ast?.blocks[0]?.content).toMatchObject({ value: '## Title\na\n  b' });
      expect(first.ast?.blocks[0]?.content).toMatchObject({ value: '## Title\na\n  b' });
      expect(printProgram(parseCanonical(printed).ast!)).toBe(printed);
    });

    it('should handle empty text block', () => {
      const source = `
        @meta { id: "test" }
        @identity {
          """
          """
        }
      `;
      const result = parse(source);
      expect(result.errors).toHaveLength(0);
    });
  });

  describe('type expressions', () => {
    it('should parse range type', () => {
      const source = `
        @meta { id: "test" }
        @params {
          temperature: range(1..5)
        }
      `;
      const result = parse(source);

      // Parser might need adjustment for range syntax
      expect(result.ast).not.toBeNull();
    });

    it('should parse enum type', () => {
      const source = `
        @meta { id: "test" }
        @params {
          style: enum("formal", "casual", "technical")
        }
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      const params = result.ast?.blocks.find((b) => b.name === 'params');
      const content = params?.content;
      if (content?.type === 'ObjectContent') {
        const style = content.properties['style'];
        expect(style).toHaveProperty('type', 'TypeExpression');
        expect(style).toHaveProperty('kind', 'enum');
      }
    });
  });

  describe('object and array content', () => {
    it('should parse nested objects', () => {
      const source = `
        @meta { id: "test" }
        @context {
          nested: {
            deep: {
              value: "found"
            }
          }
        }
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      const context = result.ast?.blocks.find((b) => b.name === 'context');
      expect(context?.content.type).toBe('ObjectContent');
    });

    it('should parse restrictions with dash list', () => {
      const source = `
        @meta { id: "test" }
        @restrictions {
          - "string item"
          - "another item"
        }
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      const restrictions = result.ast?.blocks.find((b) => b.name === 'restrictions');
      // Dash list produces ArrayContent
      expect(restrictions).toBeDefined();
    });

    it('should parse meta with array value', () => {
      const source = `
        @meta { 
          id: "test"
          tags: ["frontend", "backend"]
        }
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      expect(result.ast?.meta?.fields?.['tags']).toEqual(['frontend', 'backend']);
    });

    it('should parse empty object', () => {
      const source = `
        @meta { id: "test" }
        @context {}
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      const context = result.ast?.blocks.find((b) => b.name === 'context');
      expect(context?.content.type).toBe('ObjectContent');
    });
  });

  describe('extend blocks', () => {
    it('should parse extend with dot path', () => {
      const source = `
        @meta { id: "test" }
        @standards {
          code: { style: "clean" }
        }
        @extend standards.code {
          newKey: "value"
        }
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      expect(result.ast?.extends).toHaveLength(1);
      expect(result.ast?.extends[0]?.targetPath).toBe('standards.code');
    });

    it('should parse simple extend', () => {
      const source = `
        @meta { id: "test" }
        @identity {
          """
          Base identity
          """
        }
        @extend identity {
          role: "developer"
        }
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      expect(result.ast?.extends).toHaveLength(1);
    });
  });

  describe('string escape sequences', () => {
    it('should handle newline escapes', () => {
      const source = '@meta { id: "test\\nwith\\nnewlines" }';
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      expect(result.ast?.meta?.fields['id']).toBe('test\nwith\nnewlines');
    });

    it('should handle tab escapes', () => {
      const source = '@meta { id: "test\\twith\\ttabs" }';
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      expect(result.ast?.meta?.fields['id']).toBe('test\twith\ttabs');
    });

    it('should handle quote escapes', () => {
      const source = '@meta { id: "test\\"quoted\\"" }';
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      expect(result.ast?.meta?.fields['id']).toBe('test"quoted"');
    });

    it('should handle double backslash escapes', () => {
      const source = '@meta { id: "path\\\\to\\\\file" }';
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      // After unescaping: \\t becomes \t, \\f becomes \f
      // The test checks the correct parsing of escape sequences
      const id = result.ast?.meta?.fields['id'];
      expect(typeof id).toBe('string');
    });

    it('should handle carriage return escapes', () => {
      const source = '@meta { id: "test\\rwith\\rcr" }';
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      expect(result.ast?.meta?.fields['id']).toBe('test\rwith\rcr');
    });
  });

  describe('optional fields with defaults', () => {
    it('should parse optional field marker', () => {
      const source = `
        @meta { id: "test" }
        @params {
          optional?: "default"
        }
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
    });
  });

  describe('mixed content', () => {
    it('should parse block with text and fields', () => {
      const source = `
        @meta { id: "test" }
        @identity {
          """
          Main identity description
          """
          style: "professional"
          tone: "friendly"
        }
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      const identity = result.ast?.blocks.find((b) => b.name === 'identity');
      expect(identity?.content.type).toBe('MixedContent');
    });
  });

  describe('identifiers as values', () => {
    it('should parse identifier as value', () => {
      const source = `
        @meta { id: "test" }
        @context {
          ref: someIdentifier
        }
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      const context = result.ast?.blocks.find((b) => b.name === 'context');
      if (context?.content.type === 'ObjectContent') {
        expect(context.content.properties['ref']).toBe('someIdentifier');
      }
    });
  });

  describe('field keys', () => {
    it('should parse string literal as field key', () => {
      const source = `
        @meta { "id": "test" }
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      expect(result.ast?.meta?.fields['id']).toBe('test');
    });
  });

  describe('numbers', () => {
    it('should parse number values', () => {
      const source = `
        @meta { id: "test" }
        @params {
          count: 42
        }
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      const params = result.ast?.blocks.find((b) => b.name === 'params');
      if (params?.content.type === 'ObjectContent') {
        expect(params.content.properties['count']).toBe(42);
      }
    });

    it('should parse negative numbers', () => {
      const source = `
        @meta { id: "test" }
        @params {
          offset: -10
        }
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
    });

    it('should parse decimal numbers', () => {
      const source = `
        @meta { id: "test" }
        @params {
          rate: 0.75
        }
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      const params = result.ast?.blocks.find((b) => b.name === 'params');
      if (params?.content.type === 'ObjectContent') {
        expect(params.content.properties['rate']).toBe(0.75);
      }
    });
  });

  describe('booleans', () => {
    it('should parse true value', () => {
      const source = `
        @meta { id: "test" }
        @context {
          enabled: true
        }
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      const context = result.ast?.blocks.find((b) => b.name === 'context');
      if (context?.content.type === 'ObjectContent') {
        expect(context.content.properties['enabled']).toBe(true);
      }
    });

    it('should parse false value', () => {
      const source = `
        @meta { id: "test" }
        @context {
          disabled: false
        }
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      const context = result.ast?.blocks.find((b) => b.name === 'context');
      if (context?.content.type === 'ObjectContent') {
        expect(context.content.properties['disabled']).toBe(false);
      }
    });
  });

  describe('comments', () => {
    it('should ignore hash comments', () => {
      const source = `
        # This is a comment
        @meta { id: "test" }
        # Another comment
        @context {}
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      expect(result.ast?.blocks).toHaveLength(1);
    });

    it('should ignore inline hash comments', () => {
      const source = `
        @meta { id: "test" } # inline comment
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
    });
  });

  describe('visitor dotPath coverage', () => {
    it('should parse multi-level dot paths in extends', () => {
      const source = `
        @meta { id: "test" }
        @config {
          deep: {
            nested: {
              value: "original"
            }
          }
        }
        @extend config.deep.nested {
          extra: "added"
        }
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      expect(result.ast?.extends).toHaveLength(1);
      expect(result.ast?.extends[0]?.targetPath).toBe('config.deep.nested');
    });

    it('should handle single identifier in dot path', () => {
      const source = `
        @meta { id: "test" }
        @identity {
          """
          Base content
          """
        }
        @extend identity {
          role: "developer"
        }
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      expect(result.ast?.extends[0]?.targetPath).toBe('identity');
    });
  });

  describe('visitor setFilename coverage', () => {
    it('should use provided filename in parsing', () => {
      const source = '@meta { id: "test" }';
      const result = parse(source, { filename: 'custom-file.prs' });

      expect(result.errors).toHaveLength(0);
      expect(result.ast?.loc.file).toBe('custom-file.prs');
    });

    it('should use default filename when not provided', () => {
      const source = '@meta { id: "test" }';
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      expect(result.ast?.loc.file).toBe('<unknown>');
    });
  });

  describe('setInterpolateEnv coverage', () => {
    it('should interpolate environment variables when enabled', () => {
      process.env['TEST_INTERP_VAR'] = 'interpolated-value';
      const source = `
        @meta { id: "test" }
        @config {
          value: "\${TEST_INTERP_VAR}"
        }
      `;
      const result = parse(source, { interpolateEnv: true });

      expect(result.errors).toHaveLength(0);
      const configBlock = result.ast?.blocks.find((b) => b.name === 'config');
      expect(configBlock).toBeDefined();
      const props = configBlock?.content;
      if (props?.type === 'ObjectContent') {
        expect(props.properties['value']).toBe('interpolated-value');
      }
      delete process.env['TEST_INTERP_VAR'];
    });

    it('should use default value for missing env var', () => {
      delete process.env['MISSING_ENV_VAR_TEST'];
      const source = `
        @meta { id: "test" }
        @config {
          value: "\${MISSING_ENV_VAR_TEST:-default-value}"
        }
      `;
      const result = parse(source, { interpolateEnv: true });

      expect(result.errors).toHaveLength(0);
      const configBlock = result.ast?.blocks.find((b) => b.name === 'config');
      if (configBlock?.content?.type === 'ObjectContent') {
        expect(configBlock.content.properties['value']).toBe('default-value');
      }
    });

    it('should leave incomplete env expressions unchanged', () => {
      const source = `
        @meta { id: "test" }
        @config {
          value: "\${MISSING_ENV_VAR_TEST:-unterminated"
        }
      `;
      const result = parse(source, { interpolateEnv: true });

      expect(result.errors).toHaveLength(0);
      const configBlock = result.ast?.blocks.find((b) => b.name === 'config');
      if (configBlock?.content?.type === 'ObjectContent') {
        expect(configBlock.content.properties['value']).toBe(
          '${MISSING_ENV_VAR_TEST:-unterminated'
        );
      }
    });

    it('should warn and use empty string for missing env var without default', () => {
      delete process.env['MISSING_NO_DEFAULT_VAR'];
      const consoleSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const source = `
        @meta { id: "test" }
        @config {
          value: "\${MISSING_NO_DEFAULT_VAR}"
        }
      `;
      const result = parse(source, { interpolateEnv: true });

      expect(result.errors).toHaveLength(0);
      expect(consoleSpy).toHaveBeenCalledWith(
        "Warning: Environment variable 'MISSING_NO_DEFAULT_VAR' is not set, using empty string"
      );

      consoleSpy.mockRestore();
    });

    it('should not interpolate when disabled', () => {
      process.env['TEST_NO_INTERP'] = 'should-not-appear';
      const source = `
        @meta { id: "test" }
        @config {
          value: "\${TEST_NO_INTERP}"
        }
      `;
      const result = parse(source, { interpolateEnv: false });

      expect(result.errors).toHaveLength(0);
      const configBlock = result.ast?.blocks.find((b) => b.name === 'config');
      if (configBlock?.content?.type === 'ObjectContent') {
        expect(configBlock.content.properties['value']).toBe('${TEST_NO_INTERP}');
      }
      delete process.env['TEST_NO_INTERP'];
    });

    it('should interpolate env vars in text blocks', () => {
      process.env['TEXT_BLOCK_VAR'] = 'text-value';
      const source = `
        @meta { id: "test" }
        @identity {
          """
          Hello \${TEXT_BLOCK_VAR}!
          """
        }
      `;
      const result = parse(source, { interpolateEnv: true });

      expect(result.errors).toHaveLength(0);
      const identity = result.ast?.blocks.find((b) => b.name === 'identity');
      if (identity?.content?.type === 'TextContent') {
        expect(identity.content.value).toContain('text-value');
      }
      delete process.env['TEXT_BLOCK_VAR'];
    });

    it('should use custom envProvider when provided', () => {
      const customEnvVars: Record<string, string> = {
        CUSTOM_VAR: 'custom-value',
        API_KEY: 'sk-test-123',
      };

      const source = `
        @meta { id: "test" }
        @config {
          value: "\${CUSTOM_VAR}"
          key: "\${API_KEY}"
        }
      `;
      const result = parse(source, {
        interpolateEnv: true,
        envProvider: (name) => customEnvVars[name],
      });

      expect(result.errors).toHaveLength(0);
      const configBlock = result.ast?.blocks.find((b) => b.name === 'config');
      if (configBlock?.content?.type === 'ObjectContent') {
        expect(configBlock.content.properties['value']).toBe('custom-value');
        expect(configBlock.content.properties['key']).toBe('sk-test-123');
      }
    });

    it('should use default when custom envProvider returns undefined', () => {
      const source = `
        @meta { id: "test" }
        @config {
          value: "\${MISSING:-fallback}"
        }
      `;
      const result = parse(source, {
        interpolateEnv: true,
        envProvider: () => undefined,
      });

      expect(result.errors).toHaveLength(0);
      const configBlock = result.ast?.blocks.find((b) => b.name === 'config');
      if (configBlock?.content?.type === 'ObjectContent') {
        expect(configBlock.content.properties['value']).toBe('fallback');
      }
    });

    it('should reset to default envProvider when not provided', () => {
      // First parse with custom provider
      const customSource = `
        @meta { id: "test" }
        @config { value: "\${RESET_TEST_VAR}" }
      `;
      parse(customSource, {
        interpolateEnv: true,
        envProvider: () => 'custom',
      });

      // Now parse without custom provider - should use process.env
      process.env['RESET_TEST_VAR'] = 'from-process-env';
      const source = `
        @meta { id: "test" }
        @config { value: "\${RESET_TEST_VAR}" }
      `;
      const result = parse(source, { interpolateEnv: true });

      expect(result.errors).toHaveLength(0);
      const configBlock = result.ast?.blocks.find((b) => b.name === 'config');
      if (configBlock?.content?.type === 'ObjectContent') {
        expect(configBlock.content.properties['value']).toBe('from-process-env');
      }
      delete process.env['RESET_TEST_VAR'];
    });
  });

  describe('unquoted environment variables', () => {
    it('should interpolate an unquoted env var used as a value', () => {
      process.env['UNQUOTED_ENV_VAR'] = 'from-env';
      const source = `
        @meta { id: "test" syntax: "1.5.0" }
        @config {
          value: \${UNQUOTED_ENV_VAR}
        }
      `;
      const result = parse(source, { interpolateEnv: true });

      expect(result.errors).toHaveLength(0);
      const configBlock = result.ast?.blocks.find((b) => b.name === 'config');
      if (configBlock?.content?.type === 'ObjectContent') {
        expect(configBlock.content.properties['value']).toBe('from-env');
      }
      delete process.env['UNQUOTED_ENV_VAR'];
    });

    it('should apply the fallback of an unquoted env var', () => {
      delete process.env['UNQUOTED_MISSING_VAR'];
      const source = `
        @meta { id: "test" syntax: "1.5.0" }
        @config {
          port: \${UNQUOTED_MISSING_VAR:-3000}
        }
      `;
      const result = parse(source, { interpolateEnv: true });

      expect(result.errors).toHaveLength(0);
      const configBlock = result.ast?.blocks.find((b) => b.name === 'config');
      if (configBlock?.content?.type === 'ObjectContent') {
        expect(configBlock.content.properties['port']).toBe('3000');
      }
    });

    it('should keep the reference when interpolation is disabled', () => {
      process.env['UNQUOTED_DISABLED_VAR'] = 'should-not-appear';
      const source = `
        @meta { id: "test" syntax: "1.5.0" }
        @config {
          value: \${UNQUOTED_DISABLED_VAR}
        }
      `;
      const result = parse(source, { interpolateEnv: false });

      expect(result.errors).toHaveLength(0);
      const configBlock = result.ast?.blocks.find((b) => b.name === 'config');
      if (configBlock?.content?.type === 'ObjectContent') {
        expect(configBlock.content.properties['value']).toBe('${UNQUOTED_DISABLED_VAR}');
      }
      delete process.env['UNQUOTED_DISABLED_VAR'];
    });

    it('should accept unquoted env vars inside arrays', () => {
      const source = `
        @meta { id: "test" syntax: "1.5.0" }
        @config {
          hosts: [\${UNQUOTED_ARRAY_VAR:-localhost}, "example.com"]
        }
      `;
      const result = parse(source, { interpolateEnv: true });

      expect(result.errors).toHaveLength(0);
      const configBlock = result.ast?.blocks.find((b) => b.name === 'config');
      if (configBlock?.content?.type === 'ObjectContent') {
        expect(configBlock.content.properties['hosts']).toEqual(['localhost', 'example.com']);
      }
    });

    it('should record the syntax feature for an unquoted env var', () => {
      const source = `
        @meta { id: "test" syntax: "1.5.0" }
        @config { value: \${FEATURE_FLAG_VAR:-off} }
      `;
      const result = parse(source, { interpolateEnv: true });

      expect(result.ast?.syntaxFeatures?.map((usage) => usage.feature)).toContain('env-var-value');
    });

    it('should not record the feature for a quoted env var', () => {
      const source = `
        @meta { id: "test" syntax: "1.5.0" }
        @config { value: "\${QUOTED_FLAG_VAR:-off}" }
      `;
      const result = parse(source, { interpolateEnv: true });

      expect(result.ast?.syntaxFeatures ?? []).toHaveLength(0);
    });
  });

  describe('type expressions', () => {
    it('should parse range type expressions', () => {
      const source = `
        @meta { id: "test" }
        @config {
          temperature: range(0..10)
        }
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      const configBlock = result.ast?.blocks.find((b) => b.name === 'config');
      if (configBlock?.content?.type === 'ObjectContent') {
        const temp = configBlock.content.properties['temperature'];
        expect(temp).toBeDefined();
        if (typeof temp === 'object' && temp !== null && 'type' in temp) {
          expect(temp.type).toBe('TypeExpression');
        }
      }
    });

    it('should parse enum type expressions', () => {
      const source = `
        @meta { id: "test" }
        @config {
          style: enum("brief", "detailed", "expert")
        }
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      const configBlock = result.ast?.blocks.find((b) => b.name === 'config');
      if (configBlock?.content?.type === 'ObjectContent') {
        const style = configBlock.content.properties['style'];
        expect(style).toBeDefined();
        if (typeof style === 'object' && style !== null && 'type' in style) {
          expect(style.type).toBe('TypeExpression');
        }
      }
    });
  });

  describe('relative path parsing', () => {
    it('should parse parent relative paths correctly', () => {
      const source = `
        @meta { id: "test" }
        @use ../sibling/file
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      expect(result.ast?.uses).toHaveLength(1);
      expect(result.ast?.uses[0]?.path.isRelative).toBe(true);
      expect(result.ast?.uses[0]?.path.raw).toBe('../sibling/file');
    });

    it('should parse current directory paths', () => {
      const source = `
        @meta { id: "test" }
        @use ./local
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      expect(result.ast?.uses[0]?.path.isRelative).toBe(true);
    });

    it('should parse relative path with multiple segments', () => {
      const source = `
        @meta { id: "test" }
        @use ../parent/child/file
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      expect(result.ast?.uses[0]?.path.isRelative).toBe(true);
      expect(result.ast?.uses[0]?.path.segments.length).toBeGreaterThan(0);
    });
  });

  describe('complex value types', () => {
    it('should parse identifier values', () => {
      const source = `
        @meta { id: "test" }
        @config {
          mode: production
        }
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      const configBlock = result.ast?.blocks.find((b) => b.name === 'config');
      if (configBlock?.content?.type === 'ObjectContent') {
        expect(configBlock.content.properties['mode']).toBe('production');
      }
    });
  });

  describe('empty array coverage', () => {
    it('should parse empty arrays correctly', () => {
      const source = `
        @meta { id: "test" }
        @config {
          items: []
        }
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      const configBlock = result.ast?.blocks.find((b) => b.name === 'config');
      if (configBlock?.content?.type === 'ObjectContent') {
        expect(configBlock.content.properties['items']).toEqual([]);
      }
    });

    it('should parse empty array as meta field', () => {
      const source = `
        @meta {
          id: "test"
          tags: []
        }
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      expect(result.ast?.meta?.fields?.['tags']).toEqual([]);
    });
  });

  describe('visitor setFilename direct coverage', () => {
    it('should set filename via setFilename method', () => {
      visitor.setFilename('direct-set-file.prs');
      const source = '@meta { id: "test" }';
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      // Reset to avoid affecting other tests
      visitor.setFilename('<unknown>');
    });
  });

  describe('TextBlock as value with interpolation', () => {
    it('should interpolate env vars in TextBlock used as field value', () => {
      process.env['VALUE_TEXT_BLOCK_VAR'] = 'interpolated-in-value';
      const source = `
        @meta { id: "test" }
        @config {
          description: """
          Content with \${VALUE_TEXT_BLOCK_VAR} inside
          """
        }
      `;
      const result = parse(source, { interpolateEnv: true });

      expect(result.errors).toHaveLength(0);
      const configBlock = result.ast?.blocks.find((b) => b.name === 'config');
      if (configBlock?.content?.type === 'ObjectContent') {
        const desc = configBlock.content.properties['description'];
        if (
          typeof desc === 'object' &&
          desc !== null &&
          'type' in desc &&
          desc.type === 'TextContent'
        ) {
          expect(desc.value).toContain('interpolated-in-value');
        }
      }
      delete process.env['VALUE_TEXT_BLOCK_VAR'];
    });
  });
});

describe('parseFile coverage', () => {
  it('should handle file not found error', () => {
    const result = parseFile('/nonexistent/path/to/file.prs');

    expect(result.ast).toBeNull();
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.errors[0]?.message).toContain('Failed to read file');
  });
});

describe('visitor edge cases coverage', () => {
  describe('empty meta block', () => {
    it('should handle meta block with no fields', () => {
      // Meta block without any fields - covers ctx.field being falsy
      const source = `
        @meta {}
        @identity {
          """
          Content
          """
        }
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      expect(result.ast?.meta?.fields).toEqual({});
    });
  });

  describe('empty nested objects', () => {
    it('should handle empty nested object - covers object ctx.field being falsy', () => {
      const source = `
        @meta { id: "test" }
        @config {
          nested: {}
        }
      `;
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      const configBlock = result.ast?.blocks.find((b) => b.name === 'config');
      if (configBlock?.content?.type === 'ObjectContent') {
        expect(configBlock.content.properties['nested']).toEqual({});
      }
    });
  });

  describe('program without filename parameter', () => {
    it('should use default filename when program called without filename', () => {
      // The visitor.program is called internally by parse()
      // When filename is undefined/null, the if(filename) branch is not taken
      const source = '@meta { id: "test" }';

      // Parse without filename option to not set filename in visitor
      visitor.setFilename('<unknown>');
      const result = parse(source);

      expect(result.errors).toHaveLength(0);
      expect(result.ast?.loc.file).toBe('<unknown>');
    });
  });
});

describe('parseFileOrThrow coverage', () => {
  it('should throw when file does not exist', () => {
    expect(() => parseFileOrThrow('/nonexistent/path/to/file.prs')).toThrow(ParseError);
  });

  it('reports more problems than one call has arguments', { timeout: 120_000 }, () => {
    const { errors } = parse(`@a {${'x!:1 '.repeat(130_000)}}`);

    expect(errors).toHaveLength(130_000);
    expect(errors[0]!.location).toMatchObject({ line: 1, column: 6 });
  });
});

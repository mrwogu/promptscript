import { describe, expect, it, beforeEach } from 'vitest';
import type {
  ArrayContent,
  Block,
  BlockContent,
  MixedContent,
  ObjectContent,
  Program,
  SourceLocation,
  TextContent,
  Value,
} from '@promptscript/core';
import { createBlockBody, createValueNode } from '@promptscript/core';
import { BaseFormatter } from '../base-formatter.js';
import type { FormatterOutput } from '../types.js';

const createLoc = (): SourceLocation => ({
  file: 'test.prs',
  line: 1,
  column: 1,
});

// Concrete implementation for testing
class TestFormatter extends BaseFormatter {
  readonly name = 'test';
  readonly outputPath = 'test.md';
  readonly description = 'Test formatter';
  readonly defaultConvention = 'markdown';

  format(): FormatterOutput {
    return { path: this.outputPath, content: '' };
  }

  // Expose protected methods for testing
  public testFindBlock(ast: Program, name: string): Block | undefined {
    return this.findBlock(ast, name);
  }

  public testExtractText(content: BlockContent): string {
    return this.extractText(content);
  }

  public testGetProp(content: BlockContent, key: string): Value | undefined {
    return this.getProp(content, key);
  }

  public testGetProps(content: BlockContent): Record<string, Value> {
    return this.getProps(content);
  }

  public testFormatArray(arr: unknown[]): string {
    return this.formatArray(arr);
  }

  public testTruncate(str: string, max: number): string {
    return this.truncate(str, max);
  }

  public testGetMetaField(ast: Program, key: string): string | undefined {
    return this.getMetaField(ast, key);
  }

  public testGetArrayElements(content: BlockContent): Value[] {
    return this.getArrayElements(content);
  }

  public testGetBlockArrayElements(block: Block): Value[] {
    return this.getBlockArrayElements(block);
  }

  public testValueToString(value: Value): string {
    return this.valueToString(value);
  }

  public testShortcutSummary(value: Value, fallback?: string): string {
    return this.shortcutSummary(value, fallback);
  }

  public testIsSafeName(name: string): boolean {
    return this.isSafeName(name);
  }

  public testExtractSectionWithCodeBlock(text: string, header: string): string | null {
    return this.extractSectionWithCodeBlock(text, header);
  }

  public testCreateRenderer(options?: { convention?: string; prettier?: object }) {
    return this.createRenderer(options);
  }

  public testGetPrettierOptions(options?: { prettier?: object }) {
    return this.getPrettierOptions(options);
  }

  public testGetOutputPath(options?: { outputPath?: string }) {
    return this.getOutputPath(options);
  }

  public testNormalizeMarkdownForPrettier(content: string): string {
    return this.normalizeMarkdownForPrettier(content);
  }

  /** Both kinds of normalization with `formatting.postFormat: false`. */
  public testVerbatim(content: string): string[] {
    this.startFormat({ verbatimMarkdown: true });
    const results = [this.normalizeMarkdownForPrettier(content), this.stripAllIndent(content)];
    this.startFormat();
    return results;
  }

  public testShiftContextHeadings(text: string): string {
    return this.shiftContextHeadings(text);
  }

  public testRemoveRawFrontmatterKeys(raw: string, keys: ReadonlySet<string>): string {
    return this.removeRawFrontmatterKeys(raw, keys);
  }

  public testStripAllIndent(content: string): string {
    return this.stripAllIndent(content);
  }

  public testExtractExamples(ast: Program) {
    return this.extractExamples(ast);
  }

  public testExtractSkillExamples(skillProps: Record<string, Value>) {
    return this.extractSkillExamples(skillProps);
  }

  public testContextPropertyItems(ast: Program, alsoRenderedKeys?: readonly string[]): string[] {
    return this.contextPropertyItems(ast, alsoRenderedKeys);
  }

  public testContextArchitectureProperty(ast: Program): string | null {
    return this.contextArchitectureProperty(ast);
  }

  public testDocumentationItem(value: Value | undefined, defaultText: string): string | null {
    return this.documentationItem(value, defaultText);
  }

  public testYamlQuoted(value: string): string {
    return this.yamlQuoted(value);
  }

  public testYamlString(value: string): string {
    return this.yamlString(value);
  }

  public testYamlPlain(value: string): string {
    return this.yamlPlain(value);
  }

  public testYamlPreferredQuoted(value: string): string {
    return this.yamlPreferredQuoted(value);
  }

  public testGetNativeAgentName(ast: Program, name: string): string {
    return this.getNativeAgentName(ast, name);
  }
}

describe('BaseFormatter', () => {
  let formatter: TestFormatter;

  beforeEach(() => {
    formatter = new TestFormatter();
  });

  describe('findBlock', () => {
    it('should find block by name', () => {
      const ast: Program = {
        type: 'Program',
        uses: [],
        blocks: [
          {
            type: 'Block',
            name: 'identity',
            content: { type: 'TextContent', value: 'test', loc: createLoc() },
            loc: createLoc(),
          },
        ],
        extends: [],
        loc: createLoc(),
      };

      const result = formatter.testFindBlock(ast, 'identity');
      expect(result).toBeDefined();
      expect(result?.name).toBe('identity');
    });

    it('should return undefined for missing block', () => {
      const ast: Program = {
        type: 'Program',
        uses: [],
        blocks: [],
        extends: [],
        loc: createLoc(),
      };

      const result = formatter.testFindBlock(ast, 'identity');
      expect(result).toBeUndefined();
    });

    it('should skip blocks starting with __', () => {
      const ast: Program = {
        type: 'Program',
        uses: [],
        blocks: [
          {
            type: 'Block',
            name: '__internal',
            content: { type: 'TextContent', value: 'test', loc: createLoc() },
            loc: createLoc(),
          },
        ],
        extends: [],
        loc: createLoc(),
      };

      const result = formatter.testFindBlock(ast, '__internal');
      expect(result).toBeUndefined();
    });
  });

  describe('native agent names', () => {
    it('suffixes fallback names that collide with mapped agents', () => {
      const ast: Program = {
        type: 'Program',
        uses: [],
        blocks: [
          {
            type: 'Block',
            name: 'agents',
            content: {
              type: 'ObjectContent',
              properties: { 'a-b': { description: 'Literal name' } },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
        extends: [],
        loc: createLoc(),
      };

      expect(formatter.testGetNativeAgentName(ast, 'a.b')).toBe('a-b-2');
    });
  });

  describe('extractText', () => {
    it('should extract from TextContent', () => {
      const content: TextContent = {
        type: 'TextContent',
        value: '  hello world  ',
        loc: createLoc(),
      };

      expect(formatter.testExtractText(content)).toBe('hello world');
    });

    it('should extract from MixedContent with text', () => {
      const content: MixedContent = {
        type: 'MixedContent',
        text: { type: 'TextContent', value: '  mixed text  ', loc: createLoc() },
        properties: {},
        loc: createLoc(),
      };

      expect(formatter.testExtractText(content)).toBe('mixed text');
    });

    it('should return empty for MixedContent without text', () => {
      const content: MixedContent = {
        type: 'MixedContent',
        properties: { key: 'value' },
        loc: createLoc(),
      };

      expect(formatter.testExtractText(content)).toBe('');
    });

    it('should return empty for ObjectContent', () => {
      const content: ObjectContent = {
        type: 'ObjectContent',
        properties: { key: 'value' },
        loc: createLoc(),
      };

      expect(formatter.testExtractText(content)).toBe('');
    });

    it('should return empty for ArrayContent', () => {
      const content: ArrayContent = {
        type: 'ArrayContent',
        elements: ['item1', 'item2'],
        loc: createLoc(),
      };

      expect(formatter.testExtractText(content)).toBe('');
    });
  });

  describe('getProp', () => {
    it('should get prop from ObjectContent', () => {
      const content: ObjectContent = {
        type: 'ObjectContent',
        properties: { key: 'value' },
        loc: createLoc(),
      };

      expect(formatter.testGetProp(content, 'key')).toBe('value');
    });

    it('should get prop from MixedContent', () => {
      const content: MixedContent = {
        type: 'MixedContent',
        properties: { key: 'value' },
        loc: createLoc(),
      };

      expect(formatter.testGetProp(content, 'key')).toBe('value');
    });

    it('should return undefined for TextContent', () => {
      const content: TextContent = {
        type: 'TextContent',
        value: 'text',
        loc: createLoc(),
      };

      expect(formatter.testGetProp(content, 'key')).toBeUndefined();
    });

    it('should return undefined for ArrayContent', () => {
      const content: ArrayContent = {
        type: 'ArrayContent',
        elements: ['item'],
        loc: createLoc(),
      };

      expect(formatter.testGetProp(content, 'key')).toBeUndefined();
    });
  });

  describe('getProps', () => {
    it('should get props from ObjectContent', () => {
      const content: ObjectContent = {
        type: 'ObjectContent',
        properties: { key1: 'value1', key2: 'value2' },
        loc: createLoc(),
      };

      expect(formatter.testGetProps(content)).toEqual({
        key1: 'value1',
        key2: 'value2',
      });
    });

    it('should get props from MixedContent', () => {
      const content: MixedContent = {
        type: 'MixedContent',
        properties: { key: 'value' },
        loc: createLoc(),
      };

      expect(formatter.testGetProps(content)).toEqual({ key: 'value' });
    });

    it('should return empty object for TextContent', () => {
      const content: TextContent = {
        type: 'TextContent',
        value: 'text',
        loc: createLoc(),
      };

      expect(formatter.testGetProps(content)).toEqual({});
    });

    it('should return empty object for ArrayContent', () => {
      const content: ArrayContent = {
        type: 'ArrayContent',
        elements: ['item'],
        loc: createLoc(),
      };

      expect(formatter.testGetProps(content)).toEqual({});
    });
  });

  describe('formatArray', () => {
    it('should format array as comma-separated string', () => {
      expect(formatter.testFormatArray(['a', 'b', 'c'])).toBe('a, b, c');
    });

    it('should handle mixed types', () => {
      expect(formatter.testFormatArray([1, 'two', true])).toBe('1, two, true');
    });

    it('should handle empty array', () => {
      expect(formatter.testFormatArray([])).toBe('');
    });
  });

  describe('truncate', () => {
    it('should not truncate short strings', () => {
      expect(formatter.testTruncate('short', 10)).toBe('short');
    });

    it('should truncate long strings with ellipsis', () => {
      expect(formatter.testTruncate('this is a long string', 10)).toBe('this is...');
    });

    it('should handle exact length', () => {
      expect(formatter.testTruncate('exact', 5)).toBe('exact');
    });
  });

  describe('getMetaField', () => {
    it('should get string field', () => {
      const ast: Program = {
        type: 'Program',
        meta: {
          type: 'MetaBlock',
          fields: { id: 'test-id' },
          loc: createLoc(),
        },
        uses: [],
        blocks: [],
        extends: [],
        loc: createLoc(),
      };

      expect(formatter.testGetMetaField(ast, 'id')).toBe('test-id');
    });

    it('should get number field as string', () => {
      const ast: Program = {
        type: 'Program',
        meta: {
          type: 'MetaBlock',
          fields: { syntax: 1 },
          loc: createLoc(),
        },
        uses: [],
        blocks: [],
        extends: [],
        loc: createLoc(),
      };

      expect(formatter.testGetMetaField(ast, 'syntax')).toBe('1');
    });

    it('should return undefined for missing field', () => {
      const ast: Program = {
        type: 'Program',
        meta: {
          type: 'MetaBlock',
          fields: {},
          loc: createLoc(),
        },
        uses: [],
        blocks: [],
        extends: [],
        loc: createLoc(),
      };

      expect(formatter.testGetMetaField(ast, 'missing')).toBeUndefined();
    });

    it('should return undefined for missing meta', () => {
      const ast: Program = {
        type: 'Program',
        uses: [],
        blocks: [],
        extends: [],
        loc: createLoc(),
      };

      expect(formatter.testGetMetaField(ast, 'id')).toBeUndefined();
    });
  });

  describe('getArrayElements', () => {
    it('should get elements from ArrayContent', () => {
      const content: ArrayContent = {
        type: 'ArrayContent',
        elements: ['a', 'b', 'c'],
        loc: createLoc(),
      };

      expect(formatter.testGetArrayElements(content)).toEqual(['a', 'b', 'c']);
    });

    it('combines items fields with dash-list entries', () => {
      const content: MixedContent = {
        type: 'MixedContent',
        text: {
          type: 'TextContent',
          value: 'text item',
          loc: createLoc(),
        },
        properties: { items: ['field item'] },
        listItems: ['dash item'],
        loc: createLoc(),
      };

      expect(formatter.testGetArrayElements(content)).toEqual([
        'text item',
        'field item',
        'dash item',
      ]);
    });

    it('reads canonical restriction entries in source order', () => {
      const block: Block = {
        type: 'Block',
        name: 'restrictions',
        content: {
          type: 'MixedContent',
          text: { type: 'TextContent', value: 'text item', loc: createLoc() },
          properties: { items: ['field item'] },
          listItems: ['dash item'],
          loc: createLoc(),
        },
        canonicalBody: createBlockBody(
          [
            {
              type: 'ListEntry',
              value: createValueNode('dash item', createLoc()),
              loc: createLoc(),
            },
            { type: 'TextEntry', text: 'text item', loc: createLoc() },
            {
              type: 'FieldEntry',
              name: 'items',
              value: createValueNode(['field item'], createLoc()),
              loc: createLoc(),
            },
          ],
          createLoc()
        ),
        loc: createLoc(),
      };

      expect(formatter.testGetBlockArrayElements(block)).toEqual([
        'dash item',
        'text item',
        'field item',
      ]);

      if (block.content.type !== 'MixedContent' || !block.content.text) {
        throw new Error('Expected mixed content');
      }
      block.content.text.value = 'changed text';
      block.content.properties['items'] = ['changed field'];
      block.content.listItems = ['changed dash'];

      expect(formatter.testGetBlockArrayElements(block)).toEqual([
        'changed dash',
        'changed text',
        'changed field',
      ]);
    });

    it('should return empty for non-ArrayContent', () => {
      const content: TextContent = {
        type: 'TextContent',
        value: 'text',
        loc: createLoc(),
      };

      expect(formatter.testGetArrayElements(content)).toEqual([]);
    });
  });

  describe('valueToString', () => {
    it('should convert null to empty string', () => {
      expect(formatter.testValueToString(null)).toBe('');
    });

    it('should convert string as-is', () => {
      expect(formatter.testValueToString('hello')).toBe('hello');
    });

    it('should convert number to string', () => {
      expect(formatter.testValueToString(42)).toBe('42');
    });

    it('should convert boolean to string', () => {
      expect(formatter.testValueToString(true)).toBe('true');
      expect(formatter.testValueToString(false)).toBe('false');
    });

    it('should convert array to comma-separated string', () => {
      expect(formatter.testValueToString(['a', 'b', 'c'])).toBe('a, b, c');
    });

    it('should extract text from TextContent', () => {
      const textContent: TextContent = {
        type: 'TextContent',
        value: '  trimmed  ',
        loc: createLoc(),
      };
      expect(formatter.testValueToString(textContent)).toBe('trimmed');
    });

    it('should return empty for non-TextContent objects', () => {
      const objectContent: ObjectContent = {
        type: 'ObjectContent',
        properties: {},
        loc: createLoc(),
      };
      expect(formatter.testValueToString(objectContent as unknown as Value)).toBe('');
    });

    it('should return empty for objects without type property', () => {
      const plainObject = { key: 'value' };
      expect(formatter.testValueToString(plainObject as unknown as Value)).toBe('');
    });
  });

  describe('shortcutSummary', () => {
    it('preserves scalar and multiline compatibility', () => {
      expect(formatter.testShortcutSummary('Review code')).toBe('Review code');
      expect(formatter.testShortcutSummary('Run tests\nReport failures')).toBe('Run tests');
      expect(
        formatter.testShortcutSummary({
          type: 'TextContent',
          value: 'Build project\nReport failures',
          loc: createLoc(),
        })
      ).toBe('Build project');
    });

    it('prefers object description and falls back to content', () => {
      expect(
        formatter.testShortcutSummary({
          description: 'Run complete tests',
          content: 'Run tests\nReport failures',
        })
      ).toBe('Run complete tests');
      expect(
        formatter.testShortcutSummary({
          content: {
            type: 'TextContent',
            value: 'Run tests\nReport failures',
            loc: createLoc(),
          },
        })
      ).toBe('Run tests');
      expect(
        formatter.testShortcutSummary({
          description: '   ',
          content: 'Run fallback tests',
        })
      ).toBe('Run fallback tests');
    });

    it('uses the provided fallback for metadata-only objects', () => {
      expect(formatter.testShortcutSummary({ prompt: true }, 'Command')).toBe('Command');
    });
  });

  describe('isSafeName', () => {
    it('accepts flat generated file names', () => {
      expect(formatter.testIsSafeName('test-command')).toBe(true);
    });

    it.each([
      '',
      '../escape',
      'nested/path',
      'nested\\path',
      'line\nbreak',
      'CON',
      'bad:name',
      'trailing.',
    ])('rejects unsafe generated file name %j', (name) => {
      expect(formatter.testIsSafeName(name)).toBe(false);
    });
  });

  describe('extractSectionWithCodeBlock', () => {
    it('should extract section with header and code block', () => {
      const text = '## Header\n\nSome content\n\n```js\ncode here\n```\n\nMore content';
      const result = formatter.testExtractSectionWithCodeBlock(text, '## Header');
      expect(result).toBe('## Header\n\nSome content\n\n```js\ncode here\n```');
    });

    it('should return null when header not found', () => {
      const text = '## Other\n\n```js\ncode\n```';
      const result = formatter.testExtractSectionWithCodeBlock(text, '## Header');
      expect(result).toBeNull();
    });

    it('should return null when no opening code block found', () => {
      const text = '## Header\n\nJust text without code block';
      const result = formatter.testExtractSectionWithCodeBlock(text, '## Header');
      expect(result).toBeNull();
    });

    it('should return null when no closing code block found', () => {
      const text = '## Header\n\n```js\nunclosed code block';
      const result = formatter.testExtractSectionWithCodeBlock(text, '## Header');
      expect(result).toBeNull();
    });
  });

  describe('formatStandardsList', () => {
    it('should convert array of strings to string array', () => {
      const input: Value[] = ['Strict mode enabled', 'Never use any type'];
      const result = (formatter as any).formatStandardsList(input);
      expect(result).toEqual(['Strict mode enabled', 'Never use any type']);
    });

    it('should return empty array for non-array input', () => {
      const result = (formatter as any).formatStandardsList({ key: 'value' });
      expect(result).toEqual([]);
    });

    it('should filter out empty strings', () => {
      const input: Value[] = ['Rule 1', '', 'Rule 2'];
      const result = (formatter as any).formatStandardsList(input);
      expect(result).toEqual(['Rule 1', 'Rule 2']);
    });

    it('should convert non-string values using valueToString', () => {
      const input: Value[] = ['Rule 1', 123, true];
      const result = (formatter as any).formatStandardsList(input);
      expect(result).toEqual(['Rule 1', '123', 'true']);
    });
  });

  describe('createRenderer', () => {
    it('should create renderer with default convention', () => {
      const renderer = formatter.testCreateRenderer();
      expect(renderer).toBeDefined();
    });

    it('should create renderer with xml convention', () => {
      const renderer = formatter.testCreateRenderer({ convention: 'xml' });
      expect(renderer).toBeDefined();
    });

    it('should pass prettier options to renderer', () => {
      const renderer = formatter.testCreateRenderer({
        prettier: { tabWidth: 4 },
      });
      expect(renderer).toBeDefined();
    });
  });

  describe('getPrettierOptions', () => {
    it('should return default options when none provided', () => {
      const options = formatter.testGetPrettierOptions();
      expect(options).toHaveProperty('tabWidth');
      expect(options).toHaveProperty('printWidth');
    });

    it('should merge provided options with defaults', () => {
      const options = formatter.testGetPrettierOptions({
        prettier: { tabWidth: 4 },
      });
      expect(options.tabWidth).toBe(4);
      expect(options).toHaveProperty('printWidth');
    });
  });

  describe('getOutputPath', () => {
    it('should return default output path', () => {
      const path = formatter.testGetOutputPath();
      expect(path).toBe('test.md');
    });

    it('should use custom output path when provided', () => {
      const path = formatter.testGetOutputPath({ outputPath: 'custom.md' });
      expect(path).toBe('custom.md');
    });
  });

  describe('normalizeMarkdownForPrettier', () => {
    it.each([
      ['text in its item', '  - a\n\n\tb', '- a\n\n  b'],
      [
        'the recipe of a fence in a list',
        '  - a\n\n\t```make\n\tall:\n\t\tgo\n\t```',
        '- a\n\n  ```make\n  all:\n  \tgo\n  ```',
      ],
    ])('should count the common indentation in columns and keep %s', (_name, content, expected) => {
      expect(formatter.testNormalizeMarkdownForPrettier(content)).toBe(expected);
      expect(formatter.testVerbatim(content)).toEqual([expected, expected]);
    });

    it.each([
      ['    # Header\n    Content\n    More content', '# Header\n\nContent\nMore content'],
      // A line below the common indentation loses no text.
      ['      ```sh\nabcdefghij klm\n      ```', '```sh\nabcdefghij klm\n```'],
    ])('should strip common leading indentation of %j', (content, expected) => {
      expect(formatter.testNormalizeMarkdownForPrettier(content)).toBe(expected);
    });

    it.each([
      ['preserve code block content', '# Header\n\n```js\n  const x = 1;\n```', 'const x = 1;'],
      ['add blank line before list', 'Text\n- Item 1\n- Item 2', '\n\n- Item 1'],
      ['add blank line before numbered list', 'Text\n1. First\n2. Second', '\n\n1. First'],
      ['escape __name__ pattern', 'Use __test__ in paths', '\\_\\_test\\_\\_'],
      ['escape glob asterisks outside backticks', 'packages/* glob pattern', 'packages/\\*'],
      ['not escape asterisks inside backticks', 'Use `packages/*` for glob', '`packages/*`'],
      ['add blank line before code block', 'Some text\n```js\ncode\n```', 'Some text\n\n```js'],
      [
        'handle text ending with colon before list',
        'Steps:\n- Step 1\n- Step 2',
        'Steps:\n\n- Step 1',
      ],
    ])('should %s', (_, content, expected) => {
      expect(formatter.testNormalizeMarkdownForPrettier(content)).toContain(expected);
    });

    it.each([
      ['add blank line after header', '# Header\nContent', '# Header\n\nContent'],
      [
        'not add extra blank line between list items',
        '- Item 1\n- Item 2\n- Item 3',
        '- Item 1\n- Item 2\n- Item 3',
      ],
      ['handle content with only code blocks', '```js\ncode\n```', '```js\ncode\n```'],
      [
        'keep an escaped pipe in a code span inside one cell',
        '| Pattern | Flag | Note |\n| --- | --- | --- |\n| `a\\|b` | -- | x |',
        '| Pattern | Flag | Note |\n| ------- | ---- | ---- |\n| `a\\|b`  | --   | x    |',
      ],
      [
        'only treat the second row as the delimiter row',
        '| A | B |\n| --- | :-: |\n| -- | - |',
        '| A   | B   |\n| --- | :-: |\n| --  | -   |',
      ],
      [
        'keep an indented table inside its list item',
        '1. Step one:\n   | Col | Val |\n   | --- | --- |\n   | a | b |\n2. Step two',
        '1. Step one:\n   | Col | Val |\n   | --- | --- |\n   | a   | b   |\n2. Step two',
      ],
    ])('should %s', (_, content, expected) => {
      expect(formatter.testNormalizeMarkdownForPrettier(content)).toBe(expected);
    });

    it('should format markdown tables', () => {
      const content = '| Col1 | Col2 |\n|------|------|\n| a | b |';
      const result = formatter.testNormalizeMarkdownForPrettier(content);
      expect(result).toContain('| Col1 |');
      expect(result).toContain('| ---- |');
    });

    it('should handle empty content', () => {
      const result = formatter.testNormalizeMarkdownForPrettier('');
      expect(result).toBe('');
    });

    it('should handle multiple tables', () => {
      const content = '| A | B |\n|---|---|\n| 1 | 2 |\n\nText\n\n| C | D |\n|---|---|\n| 3 | 4 |';
      const result = formatter.testNormalizeMarkdownForPrettier(content);
      // Tables are formatted with padding
      expect(result).toContain('| A');
      expect(result).toContain('| C');
    });

    it.each([
      ['pipe rows that are not a table', '| just | text |\n| more | text |'],
      [
        'a tight list with continuation lines',
        '- item one\n  continuation line\n- item two\n  - nested:\n  - nested two',
      ],
      ['an indented code block inside its list item', '- item\n  ```sh\n  ls\n  ```\n- next'],
    ])('should keep %s as written', (_name, content) => {
      expect(formatter.testNormalizeMarkdownForPrettier(content)).toBe(content);
    });

    it('should add a blank line before a list after a paragraph that ends a list', () => {
      const content = '- a\n\nText\n- b';
      expect(formatter.testNormalizeMarkdownForPrettier(content)).toBe('- a\n\nText\n\n- b');
    });

    it.each([
      ['items', '        - a\n    - b\n      - c\n    - d', '- a\n- b\n  - c\n- d'],
      ['items at the margin', '      - a\n        - b\n- c\n  - d', '- a\n  - b\n- c\n  - d'],
      [
        'code',
        '        - a\n    - b\n      ```\n      x\n      ```',
        '- a\n- b\n  ```\n  x\n  ```',
      ],
      ['items behind tabs', '        - a\n\t  - b\n      - c', '- a\n- b\n- c'],
      ['text behind a tab', '    - a\n\n\t- b\n      text', '- a\n\n- b\n  text'],
      ['items with tabs only', '\t- a\n\t\t- b\n\t- c', '- a\n\t- b\n- c'],
    ])('should keep nested %s below an item which is less indented', (_name, list, expected) => {
      expect(formatter.testNormalizeMarkdownForPrettier(`Text\n${list}`)).toBe(
        `Text\n\n${expected}`
      );
    });

    it('should not escape __name__ inside code spans', () => {
      const result = formatter.testNormalizeMarkdownForPrettier(
        'Keep `__init__.py` and ``a ` __b__`` but escape __c__'
      );
      expect(result).toBe('Keep `__init__.py` and ``a ` __b__`` but escape \\_\\_c\\_\\_');
    });

    it('should escape glob asterisks next to a double backtick code span', () => {
      const result = formatter.testNormalizeMarkdownForPrettier(
        '``a/*`` and services/*, gateways/*'
      );
      expect(result).toBe('``a/*`` and services/\\*, gateways/\\*');
    });
  });

  describe('shiftContextHeadings', () => {
    it('should shift all headings by the same amount', () => {
      expect(formatter.testShiftContextHeadings('## A\n### A.1\n## B')).toBe(
        '### A\n#### A.1\n### B'
      );
    });

    it('should keep text that already starts at h3', () => {
      const text = '### A\n#### A.1';
      expect(formatter.testShiftContextHeadings(text)).toBe(text);
    });

    it('should leave headings in code fences alone', () => {
      expect(formatter.testShiftContextHeadings('## A\n```\n## not a heading\n```')).toBe(
        '### A\n```\n## not a heading\n```'
      );
    });
  });

  describe('removeRawFrontmatterKeys', () => {
    it('should drop a key with its nested lines and keep the rest', () => {
      const raw =
        "name: x\nparams:\n  language:\n    type: string\n'description': y\nmetadata:\n  params: kept";
      expect(formatter.testRemoveRawFrontmatterKeys(raw, new Set(['params']))).toBe(
        "name: x\n'description': y\nmetadata:\n  params: kept"
      );
    });
  });

  describe('getSkillBasePath', () => {
    it('should return null by default', () => {
      expect(formatter.getSkillBasePath()).toBeNull();
    });
  });

  describe('getSkillFileName', () => {
    it('should return null by default', () => {
      expect(formatter.getSkillFileName()).toBeNull();
    });
  });

  describe('extractExamples', () => {
    it('should extract examples from @examples block', () => {
      const ast: Program = {
        type: 'Program',
        uses: [],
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
                  description: 'A simple greeting example',
                },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
        extends: [],
        loc: createLoc(),
      };

      const result = formatter.testExtractExamples(ast);
      expect(result).toHaveLength(1);
      expect(result[0]).toEqual({
        name: 'greeting',
        input: 'Say hello',
        output: 'Hello, world!',
        description: 'A simple greeting example',
      });
    });

    it('should return empty array when no @examples block', () => {
      const ast: Program = {
        type: 'Program',
        uses: [],
        blocks: [],
        extends: [],
        loc: createLoc(),
      };

      expect(formatter.testExtractExamples(ast)).toEqual([]);
    });

    it('should skip entries missing input or output', () => {
      const ast: Program = {
        type: 'Program',
        uses: [],
        blocks: [
          {
            type: 'Block',
            name: 'examples',
            content: {
              type: 'ObjectContent',
              properties: {
                noOutput: { input: 'hello' },
                noInput: { output: 'world' },
                valid: { input: 'in', output: 'out' },
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
        extends: [],
        loc: createLoc(),
      };

      const result = formatter.testExtractExamples(ast);
      expect(result).toHaveLength(1);
      expect(result[0]?.name).toBe('valid');
    });

    it('should skip array values', () => {
      const ast: Program = {
        type: 'Program',
        uses: [],
        blocks: [
          {
            type: 'Block',
            name: 'examples',
            content: {
              type: 'ObjectContent',
              properties: {
                listItem: ['not', 'an', 'object'],
              },
              loc: createLoc(),
            },
            loc: createLoc(),
          },
        ],
        extends: [],
        loc: createLoc(),
      };

      expect(formatter.testExtractExamples(ast)).toEqual([]);
    });

    it('should omit description when not present', () => {
      const ast: Program = {
        type: 'Program',
        uses: [],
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
        extends: [],
        loc: createLoc(),
      };

      const result = formatter.testExtractExamples(ast);
      expect(result).toHaveLength(1);
      expect(result[0]?.description).toBeUndefined();
    });
  });

  describe('extractSkillExamples', () => {
    it('should extract examples from skill properties', () => {
      const skillProps: Record<string, Value> = {
        description: 'A skill',
        examples: {
          basic: {
            input: 'skill input',
            output: 'skill output',
            description: 'skill example',
          },
        },
      };

      const result = formatter.testExtractSkillExamples(skillProps);
      expect(result).toHaveLength(1);
      expect(result[0]).toEqual({
        name: 'basic',
        input: 'skill input',
        output: 'skill output',
        description: 'skill example',
      });
    });

    it('should return empty array when examples is not an object', () => {
      expect(formatter.testExtractSkillExamples({ examples: 'not-object' })).toEqual([]);
      expect(formatter.testExtractSkillExamples({ examples: ['array'] })).toEqual([]);
      expect(formatter.testExtractSkillExamples({})).toEqual([]);
    });

    it('should skip entries missing input or output', () => {
      const skillProps: Record<string, Value> = {
        examples: {
          noOutput: { input: 'hello' },
          valid: { input: 'in', output: 'out' },
        },
      };

      const result = formatter.testExtractSkillExamples(skillProps);
      expect(result).toHaveLength(1);
      expect(result[0]?.name).toBe('valid');
    });
  });

  describe('stripAllIndent', () => {
    it('should strip all leading whitespace', () => {
      const content = '    Line 1\n        Line 2\n    Line 3';
      const result = formatter.testStripAllIndent(content);
      expect(result).toBe('Line 1\nLine 2\nLine 3');
    });

    it('should preserve code block content indentation', () => {
      const content = 'Text\n```\n  indented code\n```';
      const result = formatter.testStripAllIndent(content);
      expect(result).toContain('  indented code');
    });

    it('should add blank line before code block', () => {
      const content = 'Some text\n```\ncode\n```';
      const result = formatter.testStripAllIndent(content);
      expect(result).toContain('Some text\n\n```');
    });

    it('should escape __ in content', () => {
      const content = '__dirname is used';
      const result = formatter.testStripAllIndent(content);
      // stripAllIndent escapes __ to \_\_ so __dirname becomes \_\_dirname
      expect(result).toContain('\\_\\_dirname');
    });

    it('should escape glob patterns', () => {
      const content = 'Match packages/* files';
      const result = formatter.testStripAllIndent(content);
      expect(result).toContain('packages/\\*');
    });

    it('should add blank line before list after text', () => {
      const content = 'Text here\n- Item 1';
      const result = formatter.testStripAllIndent(content);
      expect(result).toContain('Text here\n\n- Item 1');
    });

    it('should add blank line before list after colon', () => {
      const content = 'Steps:\n- Step 1';
      const result = formatter.testStripAllIndent(content);
      expect(result).toContain('Steps:\n\n- Step 1');
    });

    it('should handle numbered lists', () => {
      const content = 'Steps\n1. First step';
      const result = formatter.testStripAllIndent(content);
      expect(result).toContain('\n\n1. First step');
    });

    it('should handle empty content', () => {
      const result = formatter.testStripAllIndent('');
      expect(result).toBe('');
    });

    it('should strip indent from code block markers', () => {
      const content = '    ```js\n    code\n    ```';
      const result = formatter.testStripAllIndent(content);
      expect(result).toContain('```js');
    });
  });
  describe('context helpers', () => {
    const contextProgram = (properties: Record<string, Value>): Program => ({
      type: 'Program',
      uses: [],
      extends: [],
      blocks: [
        {
          type: 'Block',
          name: 'context',
          content: { type: 'ObjectContent', properties, loc: createLoc() },
          loc: createLoc(),
        },
      ],
      loc: createLoc(),
    });

    it('should render generic properties and skip the ones with a dedicated section', () => {
      const items = formatter.testContextPropertyItems(
        contextProgram({
          techStack: ['TypeScript'],
          architecture: 'Layered',
          deployment: 'Fly.io',
          audited: true,
          retired: false,
          missing: null,
        })
      );

      expect(items).toEqual(['Deployment: Fly.io', 'Audited']);
    });

    it('should render a scalar monorepo but leave an object one to the tech stack', () => {
      expect(formatter.testContextPropertyItems(contextProgram({ monorepo: 'Nx' }))).toEqual([
        'Monorepo: Nx',
      ]);
      expect(
        formatter.testContextPropertyItems(contextProgram({ monorepo: { tool: 'Nx' } }))
      ).toEqual([]);
    });

    it('should honor explicitly rendered keys', () => {
      const items = formatter.testContextPropertyItems(
        contextProgram({ project: 'Checkout', team: 'Payments' }),
        ['project']
      );

      expect(items).toEqual(['Team: Payments']);
    });

    it('should return no items without a @context block', () => {
      const ast: Program = {
        type: 'Program',
        uses: [],
        extends: [],
        blocks: [],
        loc: createLoc(),
      };

      expect(formatter.testContextPropertyItems(ast)).toEqual([]);
      expect(formatter.testContextArchitectureProperty(ast)).toBeNull();
    });

    it('should read the architecture property', () => {
      expect(
        formatter.testContextArchitectureProperty(contextProgram({ architecture: 'Layered' }))
      ).toBe('Layered');
      expect(formatter.testContextArchitectureProperty(contextProgram({ team: 'x' }))).toBeNull();
      expect(
        formatter.testContextArchitectureProperty(contextProgram({ architecture: '' }))
      ).toBeNull();
    });
  });

  describe('documentationItem', () => {
    it('should prefer an authored string over the default text', () => {
      expect(formatter.testDocumentationItem('read the runbook', 'default')).toBe(
        'read the runbook'
      );
    });

    it('should fall back to the default for true and drop falsy values', () => {
      expect(formatter.testDocumentationItem(true, 'default')).toBe('default');
      expect(formatter.testDocumentationItem(false, 'default')).toBeNull();
      expect(formatter.testDocumentationItem(undefined, 'default')).toBeNull();
    });

    it('should use the default for a map, also with a field called type', () => {
      const loc = { file: 'x.prs', line: 1, column: 1 };
      const text = { type: 'TextContent', value: ' authored ', loc };

      expect(formatter.testDocumentationItem({ when: 'always' }, 'default')).toBe('default');
      expect(formatter.testDocumentationItem({ type: 'always' }, 'default')).toBe('default');
      expect(formatter.testDocumentationItem({ type: 'TextContent' }, 'default')).toBe('default');
      expect(formatter.testDocumentationItem(text, 'default')).toBe('authored');
    });
  });

  describe('yamlQuoted', () => {
    it('should escape backslashes and quotes', () => {
      expect(formatter.testYamlQuoted('say "hi"')).toBe('say \\"hi\\"');
      expect(formatter.testYamlQuoted('C:\\path')).toBe('C:\\\\path');
    });

    it('should escape line breaks and control characters, but not tabs', () => {
      expect(formatter.testYamlQuoted('a\r\n---\tb\x07')).toBe('a\\r\\n---\tb\\u0007');
    });
  });

  describe('yamlPlain and yamlPreferredQuoted', () => {
    it.each([
      ['Bash(git:*)', 'Bash(git:*)'],
      ['key: value', '"key: value"'],
      ['*', '"*"'],
      ['yes', '"yes"'],
      ['<<', '"<<"'],
      ['a\tb', String.raw`"a\tb"`],
    ])('should write %j unquoted only when it reads back', (value, expected) => {
      expect(formatter.testYamlPlain(value)).toBe(expected);
    });

    it.each([
      ['plain', "'plain'"],
      ["it's", `"it's"`],
      [`It's "x"`, String.raw`"It's \"x\""`],
    ])('should quote %j', (value, expected) => {
      expect(formatter.testYamlPreferredQuoted(value)).toBe(expected);
    });

    it('should not keep a quoted scalar which is not closed', () => {
      expect(formatter.testYamlPreferredQuoted("a.'")).toBe(`"a.'"`);
      expect(formatter.testYamlPlain("'a.''")).toBe(`"'a.''"`);
    });

    it.each(['=', '<<'])('should quote %j in yamlString for PyYAML', (value) => {
      expect(formatter.testYamlString(value)).toBe(`'${value}'`);
    });
  });

  describe('yamlString', () => {
    it.each([
      ['true', "'true'"],
      ['OFF', "'OFF'"],
      ['.inf', "'.inf'"],
      ['.NaN', "'.NaN'"],
      ['y', "'y'"],
      ['N', "'N'"],
      ['.', "'.'"],
      ['._', "'._'"],
      ['._1', "'._1'"],
      ['._5', "'._5'"],
      ['.e1', "'.e1'"],
      ['e1', "'e1'"],
      ['0x_', "'0x_'"],
      ['42', "'42'"],
      ['2026-08-06', "'2026-08-06'"],
      ['# heading', "'# heading'"],
      ['key: value', "'key: value'"],
      ['first\nsecond', '"first\\nsecond"'],
    ])('should preserve scalar-looking text %j as a string', (value, expected) => {
      expect(formatter.testYamlString(value)).toBe(expected);
    });

    it('should leave unambiguous text unquoted', () => {
      expect(formatter.testYamlString('simple description')).toBe('simple description');
    });
  });
});

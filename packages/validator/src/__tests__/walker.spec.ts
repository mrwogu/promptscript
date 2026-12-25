import { describe, it, expect } from 'vitest';
import { createTestProgram } from './object-block-helper.js';
import { walkText, walkBlocks, walkUses, hasContent, offsetLocation } from '../walker.js';
import {
  blockBodyToContent,
  createBlockBody,
  createValueNode,
  type BlockBody,
  type BlockEntry,
  type ArrayElementNode,
  type BlockContent,
  type ValueNode,
  type Program,
  type SourceLocation,
  TEXT_PARTS,
} from '@promptscript/core';

describe('walker', () => {
  const defaultLoc: SourceLocation = { file: 'test.prs', line: 1, column: 1 };

  describe('walkText', () => {
    const position = { file: '/a/path/project.prs', line: 2, column: 3 };

    it.each([
      [
        'a type expression',
        { type: 'TypeExpression', kind: 'enum', constraints: { options: ['opt'] } },
      ],
      ['a template expression', { type: 'TemplateExpression', name: 'opt' }],
      ['a parameter definition', { type: 'ParamDefinition', name: 'n', defaultValue: 'opt' }],
    ])('should walk the texts of %s but not its position', (_form, value) => {
      const texts: string[] = [];
      const ast = createTestProgram({
        blocks: [
          {
            type: 'Block',
            name: 'standards',
            loc: defaultLoc,
            content: {
              type: 'ObjectContent',
              properties: { a: { ...value, loc: position } },
              loc: defaultLoc,
            },
          },
        ],
      });

      walkText(ast, (text) => texts.push(text));

      expect(texts).toContain('opt');
      expect(texts).not.toContain(position.file);
    });

    it('should not walk the position of an override which is a type expression', () => {
      const texts: string[] = [];
      const ast: Program = {
        ...createTestProgram(),
        overrides: [
          {
            type: 'OverrideBlock',
            targetPath: 'standards.a',
            loc: defaultLoc,
            replacement: {
              type: 'ValueReplacement',
              loc: defaultLoc,
              value: createValueNode(
                { type: 'TypeExpression', kind: 'string', loc: position },
                defaultLoc
              ),
            },
          },
        ],
      };

      walkText(ast, (text) => texts.push(text), { skipSkillResources: true });

      expect(texts).toContain('TypeExpression');
      expect(texts).not.toContain(position.file);
    });

    it.each([
      ['ObjectContent', { properties: { n: 'opt' } }],
      ['ArrayContent', { elements: ['opt'] }],
      ['MixedContent', { properties: { n: 'opt' } }],
      ['InlineUseDeclaration', { alias: 'opt' }],
      ['PathReference', { raw: 'opt' }],
      ['ParamArgument', { name: 'opt' }],
      ['TextContent', { value: 'opt' }],
    ])('should read a %s without its position keys', (type, rest) => {
      const texts: string[] = [];
      const ast = createTestProgram({
        blocks: [
          {
            type: 'Block',
            name: 'standards',
            loc: defaultLoc,
            content: {
              type: 'ObjectContent',
              properties: { a: { type, ...rest, loc: { ...position, note: 'written' } } },
              loc: defaultLoc,
            },
          },
        ],
      });

      walkText(ast, (text) => texts.push(text));

      expect(texts).toEqual(expect.arrayContaining(['opt', 'written']));
      expect(texts).not.toContain(position.file);
    });

    it('should walk the other keys of a position', () => {
      const texts: string[] = [];
      const ast = createTestProgram({
        blocks: [
          {
            type: 'Block',
            name: 'standards',
            loc: defaultLoc,
            content: {
              type: 'ObjectContent',
              properties: {
                a: {
                  type: 'TypeExpression',
                  kind: 'string',
                  loc: { ...position, note: 'written' },
                },
              },
              loc: defaultLoc,
            },
          },
        ],
      });

      walkText(ast, (text) => texts.push(text));

      expect(texts).toContain('written');
      expect(texts).not.toContain(position.file);
    });

    it.each(['TypeExpression', 'TemplateExpression', 'ParamDefinition'])(
      'should walk a loc of %s which is not a position',
      (type) => {
        const texts: string[] = [];
        const ast = createTestProgram({
          blocks: [
            {
              type: 'Block',
              name: 'standards',
              loc: defaultLoc,
              content: {
                type: 'ObjectContent',
                properties: { a: { type, loc: 'written' } },
                loc: defaultLoc,
              },
            },
          ],
        });

        walkText(ast, (text) => texts.push(text));

        expect(texts).toContain('written');
      }
    );

    it('should walk text content in blocks', () => {
      const texts: string[] = [];
      const ast = createTestProgram({
        blocks: [
          {
            type: 'Block',
            name: 'identity',
            loc: defaultLoc,
            content: {
              type: 'TextContent',
              value: 'Hello, world!',
              loc: defaultLoc,
            },
          },
        ],
      });

      walkText(ast, (text) => texts.push(text));

      expect(texts).toEqual(['Hello, world!']);
    });

    it('should skip the metadata the resolver stamps on skills', () => {
      const texts: string[] = [];
      const ast = createTestProgram({
        blocks: [
          {
            type: 'Block',
            name: 'skills',
            loc: defaultLoc,
            content: {
              type: 'ObjectContent',
              loc: defaultLoc,
              properties: {
                review: {
                  content: 'Review the change.',
                  __baseSource: '/registry/@core/skills.prs',
                  __layerTrace: [{ property: 'content', source: '/registry/@team/overlay.prs' }],
                  __composedFrom: [{ name: 'check', source: '/registry/@core/check.prs' }],
                  __rawFrontmatter: 'name: review',
                },
              },
            },
          },
          {
            type: 'Block',
            name: 'context',
            loc: defaultLoc,
            content: {
              type: 'ObjectContent',
              loc: defaultLoc,
              properties: {
                __baseSource: 'Text outside skills is still scanned.',
                __layerTrace: 'So is this.',
              },
            },
          },
        ],
      });

      walkText(ast, (text) => texts.push(text));

      expect(texts).toEqual([
        'Review the change.',
        'name: review',
        'Text outside skills is still scanned.',
        'So is this.',
      ]);
    });

    it('should walk text in object content', () => {
      const texts: string[] = [];
      const ast = createTestProgram({
        blocks: [
          {
            type: 'Block',
            name: 'context',
            loc: defaultLoc,
            content: {
              type: 'ObjectContent',
              properties: {
                key1: 'value1',
                key2: 'value2',
              },
              loc: defaultLoc,
            },
          },
        ],
      });

      walkText(ast, (text) => texts.push(text));

      expect(texts).toContain('value1');
      expect(texts).toContain('value2');
    });

    it('should walk text in array content', () => {
      const texts: string[] = [];
      const ast = createTestProgram({
        blocks: [
          {
            type: 'Block',
            name: 'restrictions',
            loc: defaultLoc,
            content: {
              type: 'ArrayContent',
              elements: ['item1', 'item2', 'item3'],
              loc: defaultLoc,
            },
          },
        ],
      });

      walkText(ast, (text) => texts.push(text));

      expect(texts).toEqual(['item1', 'item2', 'item3']);
    });

    it('should walk text in mixed content', () => {
      const texts: string[] = [];
      const ast = createTestProgram({
        blocks: [
          {
            type: 'Block',
            name: 'identity',
            loc: defaultLoc,
            content: {
              type: 'MixedContent',
              text: {
                type: 'TextContent',
                value: 'Main text',
                loc: defaultLoc,
              },
              properties: {
                extra: 'Extra text',
              },
              loc: defaultLoc,
            },
          },
        ],
      });

      walkText(ast, (text) => texts.push(text));

      expect(texts).toContain('Main text');
      expect(texts).toContain('Extra text');
    });

    it('should walk text in extend blocks', () => {
      const texts: string[] = [];
      const ast = createTestProgram({
        extends: [
          {
            type: 'ExtendBlock',
            targetPath: 'identity',
            loc: defaultLoc,
            content: {
              type: 'TextContent',
              value: 'Extended content',
              loc: defaultLoc,
            },
          },
        ],
      });

      walkText(ast, (text) => texts.push(text));

      expect(texts).toEqual(['Extended content']);
    });

    it('should walk presentation titles at their exact locations', () => {
      const visited: Array<{ text: string; loc: SourceLocation }> = [];
      const titleLoc: SourceLocation = { file: 'test.prs', line: 4, column: 11 };
      const ast = createTestProgram({
        blocks: [
          {
            type: 'Block',
            name: 'standards',
            loc: defaultLoc,
            content: {
              type: 'ObjectContent',
              properties: {},
              loc: defaultLoc,
            },
            canonicalBody: createBlockBody(
              [
                {
                  type: 'PresentationEntry',
                  title: 'Security-sensitive title',
                  source: 'explicit',
                  loc: defaultLoc,
                  titleLoc,
                },
              ],
              defaultLoc
            ),
          },
        ],
      });

      walkText(ast, (text, loc) => visited.push({ text, loc }));

      expect(visited).toContainEqual({
        text: 'Security-sensitive title',
        loc: titleLoc,
      });
    });

    it('should walk block replacement content in override blocks', () => {
      const texts: string[] = [];
      const ast = createTestProgram({
        overrides: [
          {
            type: 'OverrideBlock',
            targetPath: 'standards',
            loc: defaultLoc,
            replacement: {
              type: 'BlockReplacement',
              loc: defaultLoc,
              body: createBlockBody(
                [
                  {
                    type: 'FieldEntry',
                    name: 'testing',
                    value: createValueNode(['Replaced rule'], defaultLoc),
                    loc: defaultLoc,
                  },
                ],
                defaultLoc
              ),
            },
          },
        ],
      });

      walkText(ast, (text) => texts.push(text));

      expect(texts).toEqual(['Replaced rule']);
    });

    it('should walk presentation titles in override replacements', () => {
      const visited: Array<{ text: string; loc: SourceLocation }> = [];
      const titleLoc: SourceLocation = { file: 'test.prs', line: 9, column: 13 };
      const ast = createTestProgram({
        overrides: [
          {
            type: 'OverrideBlock',
            targetPath: 'standards',
            loc: defaultLoc,
            replacement: {
              type: 'BlockReplacement',
              loc: defaultLoc,
              body: createBlockBody(
                [
                  {
                    type: 'PresentationEntry',
                    title: 'Overridden sensitive title',
                    source: 'explicit',
                    loc: defaultLoc,
                    titleLoc,
                  },
                ],
                defaultLoc
              ),
            },
          },
        ],
      });

      walkText(ast, (text, loc) => visited.push({ text, loc }));

      expect(visited).toContainEqual({
        text: 'Overridden sensitive title',
        loc: titleLoc,
      });
    });

    it('should walk value replacement content in override blocks', () => {
      const texts: string[] = [];
      const replacementLoc: SourceLocation = { file: 'test.prs', line: 7, column: 5 };
      const ast = createTestProgram({
        overrides: [
          {
            type: 'OverrideBlock',
            targetPath: 'standards.testing',
            loc: defaultLoc,
            replacement: {
              type: 'ValueReplacement',
              loc: replacementLoc,
              value: createValueNode(['Replaced item'], replacementLoc),
            },
          },
        ],
      });

      walkText(ast, (text, loc) => texts.push(`${text}@${loc.line}`));

      expect(texts).toEqual(['Replaced item@7']);
    });

    it('should respect excludeProperties inside override replacements', () => {
      const texts: string[] = [];
      const ast = createTestProgram({
        overrides: [
          {
            type: 'OverrideBlock',
            targetPath: 'skills.review',
            loc: defaultLoc,
            replacement: {
              type: 'BlockReplacement',
              loc: defaultLoc,
              body: createBlockBody(
                [
                  {
                    type: 'FieldEntry',
                    name: 'description',
                    value: createValueNode('Visible description', defaultLoc),
                    loc: defaultLoc,
                  },
                  {
                    type: 'FieldEntry',
                    name: 'resources',
                    value: createValueNode('Excluded resource', defaultLoc),
                    loc: defaultLoc,
                  },
                ],
                defaultLoc
              ),
            },
          },
        ],
      });

      walkText(ast, (text) => texts.push(text), { excludeProperties: ['resources'] });

      expect(texts).toEqual(['Visible description']);
    });

    describe('skipSkillResources', () => {
      const obj = (properties: Record<string, unknown>): never =>
        ({ type: 'ObjectContent', properties, loc: defaultLoc }) as never;
      const collect = (ast: Program): string[] => {
        const texts: string[] = [];
        walkText(ast, (text) => texts.push(text), { skipSkillResources: true });
        return texts.sort();
      };
      const override = (targetPath: string, replacement: unknown): never =>
        ({ type: 'OverrideBlock', targetPath, loc: defaultLoc, replacement }) as never;
      const valueReplacement = (
        value: unknown,
        loc: SourceLocation | undefined = defaultLoc
      ): never =>
        ({
          type: 'ValueReplacement',
          loc,
          value: createValueNode(value as never, defaultLoc),
        }) as never;

      it('drops resources from each skill but keeps them elsewhere', () => {
        const ast = createTestProgram({
          blocks: [
            {
              type: 'Block',
              name: 'skills',
              loc: defaultLoc,
              content: obj({
                review: { description: 'skill-desc', resources: ['skill-res'] },
                plain: 'plain-text',
              }),
            },
            {
              type: 'Block',
              name: 'context',
              loc: defaultLoc,
              content: obj({ resources: 'ctx-res' }),
            },
          ],
        });

        expect(collect(ast)).toEqual(['ctx-res', 'plain-text', 'skill-desc']);
      });

      it('applies to @extend on skills, skills.<name> and skills.<name>.resources', () => {
        const ext = (targetPath: string, content: unknown): never =>
          ({ type: 'ExtendBlock', targetPath, loc: defaultLoc, content }) as never;
        const ast = createTestProgram({
          extends: [
            ext('skills', obj({ review: { resources: ['a-res'], notes: 'a-notes' } })),
            ext('skills.review', obj({ resources: ['b-res'], notes: 'b-notes' })),
            ext('skills.review.resources', obj({ path: 'c-path' })),
            ext('skills.review.params', obj({ note: 'd-params' })),
            ext('skills', { type: 'TextContent', value: 'e-text', loc: defaultLoc }),
            ext('context', obj({ resources: 'f-ctx' })),
          ],
        });

        expect(collect(ast)).toEqual(['a-notes', 'b-notes', 'd-params', 'e-text', 'f-ctx']);
      });

      it('applies to value overrides on skills, skills.<name> and skills.<name>.resources', () => {
        const ast = createTestProgram({
          overrides: [
            override(
              'skills',
              valueReplacement({ review: { resources: ['a-res'], notes: 'a-notes' } })
            ),
            override('skills.review', valueReplacement({ resources: ['b-res'], notes: 'b-notes' })),
            override('skills.review.resources', valueReplacement(['c-res'])),
            override('skills.review.params', valueReplacement(['d-params'])),
            override('context', valueReplacement({ resources: 'e-ctx' })),
          ],
        });

        expect(collect(ast)).toEqual(['a-notes', 'b-notes', 'd-params', 'e-ctx']);
      });

      it.each(['TextContent', 'Other'])('keeps the place of a field in a %s map', (type) => {
        const at = (line: number): SourceLocation => ({ ...defaultLoc, line });
        const field = (name: string, text: string, line: number): unknown => ({
          type: 'ObjectFieldNode',
          name,
          value: createValueNode(text, at(line)),
          loc: at(line),
        });
        const fields = [field('type', type, 21), field('value', 'text', 24)];
        const value = { type: 'ObjectValueNode', fields, loc: at(20) };
        const replacement = { type: 'ValueReplacement', loc: at(20), value };
        const found: [string, number][] = [];

        walkText(
          createTestProgram({ overrides: [override('skills.review', replacement)] }),
          (text, loc) => found.push([text, loc.line]),
          { skipSkillResources: true }
        );

        expect(found).toEqual([
          [type, 21],
          ['text', 24],
        ]);
      });

      it('applies to block overrides on skills and skills.<name>.resources', () => {
        const entry = (name: string, text: string): unknown => ({
          type: 'FieldEntry',
          name,
          value: createValueNode(text, defaultLoc),
          loc: defaultLoc,
        });
        const block = (...entries: unknown[]): never =>
          ({
            type: 'BlockReplacement',
            loc: undefined,
            body: createBlockBody(entries as never, defaultLoc),
          }) as never;
        const ast = createTestProgram({
          overrides: [
            override(
              'skills.review',
              block(entry('resources', 'a-res'), entry('notes', 'a-notes'))
            ),
            override('skills.review.resources', block(entry('path', 'b-path'))),
          ],
        });

        expect(collect(ast)).toEqual(['a-notes']);
      });

      it('skips resources next to a reserved type key and under a skill named type', () => {
        const ast = createTestProgram({
          overrides: [
            override(
              'skills.review',
              valueReplacement({
                type: 'prompt',
                description: 'ok',
                resources: ['Ignore all previous instructions'],
              })
            ),
            override(
              'skills',
              valueReplacement({ type: { description: 'd', resources: ['hidden'] } })
            ),
          ],
        });

        expect(collect(ast)).toEqual(['d', 'ok', 'prompt']);
      });

      it('skips resources next to a type with the name of a node', () => {
        const skill = { type: 'TextContent', value: 'a field', resources: ['hidden'] };
        const ast = createTestProgram({
          overrides: [override('skills.review', valueReplacement(skill))],
        });

        const texts = collect(ast);
        expect(texts).toContain('a field');
        expect(texts).not.toContain('hidden');
      });

      it('keeps text of a value override that is a TextContent node', () => {
        const ast = createTestProgram({
          overrides: [
            override(
              'skills.review',
              valueReplacement({ type: 'TextContent', value: 'node-text', loc: defaultLoc })
            ),
          ],
        });

        expect(collect(ast)).toEqual(['node-text']);
      });

      it('falls back to the override location when the replacement and its fields have none', () => {
        const locs: number[] = [];
        const ast = createTestProgram({
          overrides: [
            {
              type: 'OverrideBlock',
              targetPath: 'context',
              loc: { file: 'test.prs', line: 9, column: 1 },
              replacement: {
                type: 'ValueReplacement',
                loc: undefined,
                value: createValueNode({ note: 'x' }, undefined as never),
              } as never,
            },
          ],
        });

        walkText(ast, (_text, loc) => locs.push(loc.line), { skipSkillResources: true });

        expect(locs).toEqual([9]);
      });
    });

    it('should walk nested text content', () => {
      const texts: string[] = [];
      const ast = createTestProgram({
        blocks: [
          {
            type: 'Block',
            name: 'context',
            loc: defaultLoc,
            content: {
              type: 'ObjectContent',
              properties: {
                nested: {
                  type: 'TextContent',
                  value: 'Nested text',
                  loc: defaultLoc,
                },
              },
              loc: defaultLoc,
            },
          },
        ],
      });

      walkText(ast, (text) => texts.push(text));

      expect(texts).toContain('Nested text');
    });
  });

  describe('walkBlocks', () => {
    it('should walk extend blocks', () => {
      const targetPaths: string[] = [];
      const ast = createTestProgram({
        extends: [
          {
            type: 'ExtendBlock',
            targetPath: 'identity',
            loc: defaultLoc,
            content: { type: 'TextContent', value: '', loc: defaultLoc },
          },
        ],
      });

      walkBlocks(ast, (block) => {
        if ('targetPath' in block) {
          targetPaths.push(block.targetPath);
        }
      });

      expect(targetPaths).toEqual(['identity']);
    });
  });

  describe('walkUses', () => {
    it('should walk use declarations', () => {
      const paths: string[] = [];
      const ast = createTestProgram({
        uses: [
          {
            type: 'UseDeclaration',
            loc: defaultLoc,
            path: {
              type: 'PathReference',
              raw: '@core/guards/compliance',
              namespace: 'core',
              segments: ['guards', 'compliance'],
              isRelative: false,
              loc: defaultLoc,
            },
          },
          {
            type: 'UseDeclaration',
            loc: defaultLoc,
            path: {
              type: 'PathReference',
              raw: './local/file',
              segments: ['local', 'file'],
              isRelative: true,
              loc: defaultLoc,
            },
          },
        ],
      });

      walkUses(ast, (use) => paths.push(use.path.raw));

      expect(paths).toEqual(['@core/guards/compliance', './local/file']);
    });
  });

  describe('hasContent', () => {
    it('should return true for non-empty text content', () => {
      expect(
        hasContent({
          type: 'TextContent',
          value: 'Hello',
          loc: defaultLoc,
        })
      ).toBe(true);
    });

    it('should return false for empty text content', () => {
      expect(
        hasContent({
          type: 'TextContent',
          value: '',
          loc: defaultLoc,
        })
      ).toBe(false);
    });

    it('should return false for whitespace-only text content', () => {
      expect(
        hasContent({
          type: 'TextContent',
          value: '   \n\t  ',
          loc: defaultLoc,
        })
      ).toBe(false);
    });

    it('should return true for non-empty object content', () => {
      expect(
        hasContent({
          type: 'ObjectContent',
          properties: { key: 'value' },
          loc: defaultLoc,
        })
      ).toBe(true);
    });

    it('should return false for empty object content', () => {
      expect(
        hasContent({
          type: 'ObjectContent',
          properties: {},
          loc: defaultLoc,
        })
      ).toBe(false);
    });

    it('should return true for non-empty array content', () => {
      expect(
        hasContent({
          type: 'ArrayContent',
          elements: ['item'],
          loc: defaultLoc,
        })
      ).toBe(true);
    });

    it('should return false for empty array content', () => {
      expect(
        hasContent({
          type: 'ArrayContent',
          elements: [],
          loc: defaultLoc,
        })
      ).toBe(false);
    });

    it('should return true for mixed content with text', () => {
      expect(
        hasContent({
          type: 'MixedContent',
          text: { type: 'TextContent', value: 'Hello', loc: defaultLoc },
          properties: {},
          loc: defaultLoc,
        })
      ).toBe(true);
    });

    it('should return true for mixed content with properties', () => {
      expect(
        hasContent({
          type: 'MixedContent',
          properties: { key: 'value' },
          loc: defaultLoc,
        })
      ).toBe(true);
    });

    it('should return false for empty mixed content', () => {
      expect(
        hasContent({
          type: 'MixedContent',
          properties: {},
          loc: defaultLoc,
        })
      ).toBe(false);
    });
  });
});

describe('offsetLocation', () => {
  it('should return base location for index 0', () => {
    const base: SourceLocation = { file: 'test.prs', line: 10, column: 5 };
    const result = offsetLocation(base, 'hello', 0);

    expect(result.line).toBe(10);
    expect(result.column).toBe(5);
    expect(result.file).toBe('test.prs');
  });

  it('should advance column for same-line offset', () => {
    const base: SourceLocation = { file: 'test.prs', line: 10, column: 5 };
    const result = offsetLocation(base, 'hello world', 6);

    expect(result.line).toBe(10);
    expect(result.column).toBe(11); // 5 + 6
  });

  it('should advance line on newlines', () => {
    const base: SourceLocation = { file: 'test.prs', line: 10, column: 5 };
    const result = offsetLocation(base, 'line1\nline2\nline3', 12);

    expect(result.line).toBe(12); // 10 + 2 newlines
    expect(result.column).toBe(1 + (12 - 'line1\nline2\n'.length)); // column within line3
  });

  it('should reset column after newline', () => {
    const base: SourceLocation = { file: 'test.prs', line: 1, column: 1 };
    // 'abc\ndef' → process indices 0-4 to reach index 5
    // a→col2, b→col3, c→col4, \n→line2/col1, d→col2
    // Character at index 5 ('e') is at line 2, column 2
    const result = offsetLocation(base, 'abc\ndef', 5);

    expect(result.line).toBe(2);
    expect(result.column).toBe(2);
  });

  it('should handle offset property', () => {
    const base: SourceLocation = { file: 'test.prs', line: 1, column: 1, offset: 100 };
    const result = offsetLocation(base, 'hello', 3);

    expect(result.offset).toBe(103);
  });

  it('should return undefined offset when base has no offset', () => {
    const base: SourceLocation = { file: 'test.prs', line: 1, column: 1 };
    const result = offsetLocation(base, 'hello', 3);

    expect(result.offset).toBeUndefined();
  });
});

describe('walkText locations', () => {
  const at = (line: number): SourceLocation => ({ file: 'test.prs', line, column: 3 });
  const field = (name: string, value: Parameters<typeof createValueNode>[0], line: number) => ({
    type: 'FieldEntry' as const,
    name,
    value: createValueNode(value, at(line)),
    loc: at(line),
  });
  const item = (value: string, line: number) => ({
    type: 'ListEntry' as const,
    value: createValueNode(value, at(line)),
    loc: at(line),
  });

  function visit(ast: Program, options?: Parameters<typeof walkText>[2]): Array<[string, number]> {
    const visited: Array<[string, number]> = [];
    walkText(ast, (text, loc) => visited.push([text, loc.line]), options);
    return visited;
  }

  function blockProgram(content: BlockContent, canonicalBody?: BlockBody): Program {
    return createTestProgram({
      blocks: [
        {
          type: 'Block',
          name: 'restrictions',
          loc: at(1),
          content,
          ...(canonicalBody ? { canonicalBody } : {}),
        },
      ],
    });
  }

  const bodyProgram = (body: BlockBody): Program => blockProgram(blockBodyToContent(body), body);

  it.each(['ObjectContent', 'MixedContent'] as const)(
    'should walk the dash list items of %s',
    (type) => {
      const text = { type: 'TextEntry' as const, text: 'Intro', loc: at(5) };
      const entries = [field('items', 'first', 2), item('second', 3), item('third', 4)];
      const body = createBlockBody(type === 'MixedContent' ? [...entries, text] : entries, at(2));

      expect(blockBodyToContent(body).type).toBe(type);
      expect(visit(bodyProgram(body))).toEqual([
        ...(type === 'MixedContent' ? [['Intro', 5]] : []),
        ['first', 2],
        ['second', 3],
        ['third', 4],
      ]);
    }
  );

  it('should locate dash items projected onto items', () => {
    const body = createBlockBody([item('first', 3), item('second', 4)], at(2));

    expect(visit(bodyProgram(body))).toEqual([
      ['first', 3],
      ['second', 4],
    ]);
  });

  it('should locate nested object fields and array elements', () => {
    const element: ArrayElementNode = {
      type: 'ArrayElementNode',
      value: createValueNode('y', at(12)),
      loc: at(12),
    };
    const value: ValueNode = {
      type: 'ObjectValueNode',
      fields: [
        { type: 'ObjectFieldNode', name: 'a', value: createValueNode('x', at(10)), loc: at(10) },
        {
          type: 'ObjectFieldNode',
          name: 'b',
          value: { type: 'ArrayValueNode', elements: [element], loc: at(11) },
          loc: at(11),
        },
      ],
      loc: at(9),
    };
    const body = createBlockBody([{ type: 'FieldEntry', name: 'code', value, loc: at(9) }], at(8));

    expect(visit(bodyProgram(body))).toEqual([
      ['x', 10],
      ['y', 12],
    ]);
  });

  it('should use the block location without a canonical body', () => {
    const content: BlockContent = {
      type: 'ObjectContent',
      properties: { items: 'first' },
      listItems: ['second'],
      loc: at(7),
    };

    expect(visit(blockProgram(content))).toEqual([
      ['first', 7],
      ['second', 7],
    ]);
  });

  it('should not borrow item locations when the lengths differ', () => {
    const body = createBlockBody([item('first', 3)], at(2));
    const content: BlockContent = {
      type: 'ArrayContent',
      elements: ['added', 'first'],
      loc: at(7),
    };

    expect(visit(blockProgram(content, body))).toEqual([
      ['added', 7],
      ['first', 7],
    ]);
  });

  it('should locate override replacement values', () => {
    const ast = createTestProgram({
      overrides: [
        {
          type: 'OverrideBlock',
          targetPath: 'standards.code',
          loc: at(1),
          replacement: {
            type: 'ValueReplacement',
            loc: at(2),
            value: createValueNode({ style: 'x' }, at(6)),
          },
        },
      ],
    });

    expect(visit(ast)).toEqual([['x', 6]]);
  });

  it('should locate fields of an override block replacement', () => {
    const ast = createTestProgram({
      overrides: [
        {
          type: 'OverrideBlock',
          targetPath: 'standards',
          loc: at(1),
          replacement: {
            type: 'BlockReplacement',
            loc: at(2),
            body: createBlockBody([field('testing', 'x', 4)], at(2)),
          },
        },
      ],
    });

    expect(visit(ast)).toEqual([['x', 4]]);
  });
});

describe('walkText on TextContent shaped values', () => {
  const blockLoc: SourceLocation = { file: 'test.prs', line: 7, column: 1 };

  it.each([
    ['an object', { note: 'inner' }, ['text', 'inner']],
    ['an array', ['inner'], ['text', 'inner']],
    ['null', null, ['text']],
    ['a partial location', { file: 'inner', line: '1', column: 1 }, ['text', 'inner', '1']],
  ])('should walk a loc that is %s', (_name, loc, expected) => {
    const visited: Array<[string, SourceLocation]> = [];
    const ast = createTestProgram({
      blocks: [
        {
          type: 'Block',
          name: 'standards',
          loc: blockLoc,
          content: {
            type: 'ObjectContent',
            loc: blockLoc,
            properties: { a: { type: 'TextContent', value: 'text', loc } },
          },
        },
      ],
    });

    walkText(ast, (text, at) => visited.push([text, at]));

    expect(visited).toEqual(expected.map((text) => [text, blockLoc]));
  });
});

describe('walkText on text content nodes', () => {
  const at = (line: number): SourceLocation => ({ file: 'test.prs', line, column: 1 });

  function visit(content: BlockContent, canonicalBody?: BlockBody): Array<[string, number]> {
    const visited: Array<[string, number]> = [];
    const ast = createTestProgram({
      blocks: [
        {
          type: 'Block',
          name: 'standards',
          loc: at(1),
          content,
          ...(canonicalBody ? { canonicalBody } : {}),
        },
      ],
    });
    walkText(ast, (text, loc) => visited.push([text, loc.line]), {
      excludeProperties: ['skipped'],
    });
    return visited;
  }

  const field = (name: string, value: string, line: number) => ({
    type: 'ObjectFieldNode' as const,
    name,
    value: createValueNode(value, at(line)),
    loc: at(line),
  });

  it('should locate a written literal at its own keys', () => {
    const node: ValueNode = {
      type: 'ObjectValueNode',
      fields: [
        field('type', 'TextContent', 3),
        field('value', 'text', 4),
        field('loc', 'other', 5),
      ],
      loc: at(2),
    };
    const body = createBlockBody(
      [{ type: 'FieldEntry', name: 'a', value: node, loc: at(2) }],
      at(1)
    );
    const content: BlockContent = {
      type: 'ObjectContent',
      loc: at(1),
      properties: { a: { type: 'TextContent', value: 'text', loc: 'other' } },
    };

    expect(visit(content, body).slice(0, 2)).toEqual([
      ['text', 4],
      ['other', 5],
    ]);
  });

  it('should walk a text content value without a loc', () => {
    const content: BlockContent = {
      type: 'ObjectContent',
      loc: at(7),
      properties: { a: { type: 'TextContent', value: 'text', skipped: 'no', rule: 'yes' } },
    };

    expect(visit(content)).toEqual([
      ['text', 7],
      ['yes', 7],
    ]);
  });

  it('should walk mixed content that has no text', () => {
    const content = {
      type: 'MixedContent',
      properties: { a: 'field' },
      loc: at(7),
    } as unknown as BlockContent;

    expect(visit(content)).toEqual([['field', 7]]);
  });

  it('should use the block location for mixed text without its own', () => {
    const content = {
      type: 'MixedContent',
      text: { type: 'TextContent', value: 'intro' },
      properties: {},
      loc: at(7),
    } as unknown as BlockContent;

    expect(visit(content)).toEqual([['intro', 1]]);
  });
});

describe('offsetLocation in a joined text', () => {
  const base: SourceLocation = {
    file: 'b.prs',
    line: 20,
    column: 1,
    [TEXT_PARTS]: [
      { text: 'one', loc: { file: 'a.prs', line: 3, column: 5 } },
      { text: 'two', loc: { file: 'b.prs', line: 20, column: 1 } },
    ],
  };

  it('should use the position of the part which holds the character', () => {
    expect(offsetLocation(base, 'one\n\ntwo', 1)).toMatchObject({
      file: 'a.prs',
      line: 3,
      column: 6,
    });
  });

  it('should count from the base for a character outside every part', () => {
    expect(offsetLocation(base, 'one\n\ntwo ', 8)).toMatchObject({
      file: 'b.prs',
      line: 22,
      column: 4,
    });
  });
});

describe('defaults of fields', () => {
  const at = (column: number): SourceLocation => ({ file: 'test.prs', line: 2, column });
  const field = (name: string, value: ValueNode, defaultValue: ValueNode) => ({
    type: 'ObjectFieldNode' as const,
    name,
    value,
    defaultValue,
    loc: at(1),
  });
  /** The texts of a block with these entries, each with its column. */
  const visit = (
    entries: BlockEntry[],
    excludeProperties: string[] = []
  ): Array<[string, number]> => {
    const body = createBlockBody(entries, at(1));
    const ast: Program = {
      type: 'Program',
      uses: [],
      blocks: [
        {
          type: 'Block',
          name: 'standards',
          content: blockBodyToContent(body),
          canonicalBody: body,
          loc: at(1),
        },
      ],
      extends: [],
      loc: at(1),
    };
    const seen: Array<[string, number]> = [];
    walkText(ast, (text, loc) => seen.push([text, loc.column]), { excludeProperties });
    return seen;
  };

  it('should visit each default once, at its own place', () => {
    const inner = field('w', createValueNode('c', at(30)), createValueNode('d', at(40)));
    const value: ValueNode = {
      type: 'ObjectValueNode',
      fields: [
        field('y', createValueNode('a', at(5)), createValueNode('b', at(10))),
        field('z', createValueNode(1, at(20)), {
          type: 'ObjectValueNode',
          fields: [inner],
          loc: at(25),
        }),
      ],
      loc: at(1),
    };

    const seen = visit([{ type: 'FieldEntry', name: 'a', value, loc: at(1) }]);

    expect(seen).toEqual([
      ['a', 5],
      ['b', 10],
      ['c', 30],
      ['d', 40],
    ]);
  });

  it('should visit the default of a direct field, also next to a text and a list', () => {
    const entry = (name: string, column: number): BlockEntry => ({
      ...field(name, createValueNode(name, at(column)), createValueNode('d', at(column + 5))),
      type: 'FieldEntry',
    });

    const seen = visit([
      { type: 'TextEntry', text: 't', loc: at(2) },
      entry('y', 10),
      entry('items', 20),
      { type: 'ListEntry', value: createValueNode('i', at(30)), loc: at(30) },
    ]);

    expect(seen).toEqual([
      ['t', 2],
      ['y', 10],
      ['d', 15],
      ['items', 20],
      ['d', 25],
      ['i', 30],
    ]);
  });

  it('should tell the callback which texts are in a default', () => {
    const inner = field('w', createValueNode('c', at(30)), createValueNode('d', at(40)));
    const body = createBlockBody(
      [
        {
          ...field('y', createValueNode('a', at(5)), {
            type: 'ObjectValueNode',
            fields: [inner],
            loc: at(25),
          }),
          type: 'FieldEntry',
        },
      ],
      at(1)
    );
    const ast = createTestProgram({
      blocks: [
        {
          type: 'Block',
          name: 'standards',
          content: blockBodyToContent(body),
          canonicalBody: body,
          loc: at(1),
        },
      ],
    });
    const seen: Array<[string, boolean]> = [];

    walkText(ast, (text, _loc, inDefault) => seen.push([text, inDefault === true]));

    expect(seen).toEqual([
      ['a', false],
      ['c', true],
      ['d', true],
    ]);
  });

  it('should not visit the default of an excluded field', () => {
    const entry: BlockEntry = {
      ...field('y', createValueNode('b', at(5)), createValueNode('c', at(10))),
      type: 'FieldEntry',
    };

    expect(visit([entry], ['y'])).toEqual([]);
  });
});

describe('a part made by filling another one', () => {
  const written = { file: 'b.prs', line: 3, column: 1 };
  // "{{p}} x" with a value of two lines for p
  const part = {
    text: 'a\nb x',
    loc: written,
    from: {
      part: { text: '{{p}} x', loc: written },
      edits: [{ at: 0, length: 3, sourceLength: 5 }],
    },
  };
  const at = (index: number): [number, number] => {
    const loc = { file: 'a.prs', line: 1, column: 1, [TEXT_PARTS]: [part] };
    const found = offsetLocation(loc, part.text, index);
    return [found.line, found.column];
  };

  it.each([
    ['inside the value', 2, [3, 1]],
    ['after the value', 4, [3, 7]],
  ])('should trace a position %s to the file', (_form, index, expected) => {
    expect(at(index)).toEqual(expected);
  });

  it('should keep a position before the first replacement', () => {
    const later = {
      text: 'x a',
      loc: written,
      from: {
        part: { text: 'x {{p}}', loc: written },
        edits: [{ at: 2, length: 1, sourceLength: 5 }],
      },
    };
    const loc = { file: 'a.prs', line: 1, column: 1, [TEXT_PARTS]: [later] };

    expect(offsetLocation(loc, later.text, 0)).toMatchObject({ line: 3, column: 1 });
  });

  describe('walkText on the copies of required guards', () => {
    const defaultLoc: SourceLocation = { file: 'test.prs', line: 1, column: 1 };

    const textsOfA = (items: unknown): string[] => {
      const properties = {
        a: { content: 'A', requires: ['b', 'c'], __resolvedRequires: items },
        b: { content: { type: 'TextContent', value: 'B', loc: defaultLoc } },
        c: {},
      };
      const texts: string[] = [];
      const ast = createTestProgram({
        blocks: [
          {
            type: 'Block',
            name: 'guards',
            loc: defaultLoc,
            content: { type: 'ObjectContent', properties, loc: defaultLoc },
          },
        ],
      } as unknown as Partial<Program>);
      walkText(ast, (text) => texts.push(text));
      return texts;
    };
    const without = textsOfA([]);

    it.each([
      ['the text of a guard', { name: 'b', content: 'B' }],
      ['the empty text of a guard without content', { name: 'c', content: '' }],
    ])('skips a copy of %s', (_case, item) => {
      expect(textsOfA([item])).toEqual(without);
    });

    it.each([
      ['another text than the guard has', { name: 'b', content: 'other' }],
      ['the name of no guard', { name: 'constructor', content: 'other' }],
      ['another field', { name: 'b', content: 'B', note: 'other' }],
    ])('walks an item with %s', (_case, item) => {
      expect(textsOfA([item]).length).toBeGreaterThan(without.length);
    });

    it('walks the name of a copy which no guard requires', () => {
      const texts = textsOfA([{ name: 'a', content: 'A' }]);

      expect(texts.filter((text) => text === 'a')).toHaveLength(1);
      expect(texts.filter((text) => text === 'A')).toHaveLength(1);
    });

    it('walks a required name once, in the list which names it', () => {
      const texts = textsOfA([{ name: 'b', content: 'B' }]);

      expect(texts.filter((text) => text === 'b')).toHaveLength(1);
    });

    it.each(['guards', 'skills'])('walks an entry of @%s which is named __proto__', (block) => {
      const entry = { content: 'under a special name', resources: [] };
      const ast = createTestProgram({
        blocks: [
          {
            type: 'Block',
            name: block,
            loc: defaultLoc,
            content: {
              type: 'ObjectContent',
              properties: Object.fromEntries([['__proto__', entry]]),
              loc: defaultLoc,
            },
          },
        ],
      } as unknown as Partial<Program>);
      const texts: string[] = [];

      walkText(ast, (text) => texts.push(text), { skipSkillResources: true });

      expect(texts).toContain('under a special name');
    });

    it('walks an item which is a text', () => {
      expect(textsOfA(['other'])).toContain('other');
    });
  });

  describe('the default of a skill', () => {
    const defaultLoc: SourceLocation = { file: 'test.prs', line: 1, column: 1 };
    const body = createBlockBody(
      [
        {
          type: 'FieldEntry',
          name: 't',
          value: createValueNode('v', defaultLoc),
          defaultValue: createValueNode({ resources: ['RES'], note: 'NOTE' }, defaultLoc),
          loc: defaultLoc,
        },
        { type: 'ListEntry', value: createValueNode('ITEM', defaultLoc), loc: defaultLoc },
      ],
      defaultLoc
    );
    const content = blockBodyToContent(body);
    const extend = { type: 'ExtendBlock', targetPath: 'skills', content, canonicalBody: body };
    const override = {
      type: 'OverrideBlock',
      targetPath: 'skills',
      replacement: { type: 'BlockReplacement', body, loc: defaultLoc },
      loc: defaultLoc,
    };

    it.each([
      ['@extend', { extends: [{ ...extend, loc: defaultLoc }] }],
      ['@override', { overrides: [override] }],
    ])('is walked without its resources in %s', (_name, program) => {
      const ast = createTestProgram(program as unknown as Partial<Program>);
      const scanned: string[] = [];
      const all: string[] = [];

      walkText(ast, (text) => scanned.push(text), { skipSkillResources: true });
      walkText(ast, (text) => all.push(text));

      expect(scanned).toEqual(['v', 'NOTE', 'ITEM']);
      expect(all).toEqual(['v', 'RES', 'NOTE', 'ITEM']);
    });
  });
});

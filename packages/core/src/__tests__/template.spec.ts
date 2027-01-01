/**
 * Tests for template interpolation engine.
 */
import { describe, it, expect } from 'vitest';
import type {
  FieldEntry,
  ParamDefinition,
  ParamArgument,
  Program,
  TextContent,
  ObjectContent,
  ObjectFieldNode,
  TemplateExpression,
  Value,
  ValueNode,
} from '../types/index.js';
import {
  MissingParamError,
  UnknownParamError,
  ParamTypeMismatchError,
  UndefinedVariableError,
} from '../errors/index.js';
import {
  bindParams,
  valueToText,
  interpolateText,
  interpolateContent,
  interpolateAST,
  REPLACED_TEXT_KEY,
  isTemplateExpression,
  type TemplateContext,
} from '../template.js';
import {
  blockBodyToContent,
  blockContentToBody,
  createBlockBody,
  createValueNode,
  valueNodeToValue,
} from '../canonical-ast.js';

// Helper to create a location
const loc = { file: 'test.prs', line: 1, column: 1 };

// Helper to create a param definition
function makeDef(
  name: string,
  kind: 'string' | 'number' | 'boolean' | 'enum',
  options?: { optional?: boolean; defaultValue?: string | number | boolean; enumOptions?: string[] }
): ParamDefinition {
  return {
    type: 'ParamDefinition',
    name,
    paramType: kind === 'enum' ? { kind: 'enum', options: options?.enumOptions ?? [] } : { kind },
    optional: options?.optional ?? false,
    defaultValue: options?.defaultValue,
    loc,
  };
}

// Helper to create a param argument
function makeArg(name: string, value: unknown): ParamArgument {
  return {
    type: 'ParamArgument',
    name,
    value: value as ParamArgument['value'],
    loc,
  };
}

import { TEXT_PARTS } from '../types/source.js';

describe('template', () => {
  describe('isTemplateExpression', () => {
    it('should return true for TemplateExpression', () => {
      const expr: TemplateExpression = { type: 'TemplateExpression', name: 'var', loc };
      expect(isTemplateExpression(expr)).toBe(true);
    });

    it('should return false for non-TemplateExpression', () => {
      expect(isTemplateExpression('string')).toBe(false);
      expect(isTemplateExpression(null)).toBe(false);
      expect(isTemplateExpression({ type: 'TextContent' })).toBe(false);
    });
  });

  describe('bindParams', () => {
    it('should return empty map when no definitions', () => {
      const result = bindParams(undefined, undefined, 'test.prs');
      expect(result.size).toBe(0);
    });

    it('should return empty map when definitions but no args and all optional', () => {
      const defs = [makeDef('name', 'string', { optional: true, defaultValue: 'default' })];
      const result = bindParams(undefined, defs, 'test.prs');
      expect(result.size).toBe(1);
      expect(result.get('name')).toBe('default');
    });

    it('should bind string param', () => {
      const defs = [makeDef('name', 'string')];
      const args = [makeArg('name', 'value')];
      const result = bindParams(args, defs, 'test.prs');
      expect(result.get('name')).toBe('value');
    });

    it('should bind number param', () => {
      const defs = [makeDef('count', 'number')];
      const args = [makeArg('count', 42)];
      const result = bindParams(args, defs, 'test.prs');
      expect(result.get('count')).toBe(42);
    });

    it('should bind boolean param', () => {
      const defs = [makeDef('enabled', 'boolean')];
      const args = [makeArg('enabled', true)];
      const result = bindParams(args, defs, 'test.prs');
      expect(result.get('enabled')).toBe(true);
    });

    it('should bind enum param', () => {
      const defs = [makeDef('mode', 'enum', { enumOptions: ['dev', 'prod'] })];
      const args = [makeArg('mode', 'dev')];
      const result = bindParams(args, defs, 'test.prs');
      expect(result.get('mode')).toBe('dev');
    });

    it('should throw MissingParamError for required params', () => {
      const defs = [makeDef('required', 'string')];
      expect(() => bindParams(undefined, defs, 'test.prs')).toThrow(MissingParamError);
    });

    it('should throw UnknownParamError for unknown params', () => {
      const defs = [makeDef('known', 'string')];
      const args = [makeArg('unknown', 'value')];
      expect(() => bindParams(args, defs, 'test.prs')).toThrow(UnknownParamError);
    });

    it('should throw UnknownParamError when args provided but no defs', () => {
      const args = [makeArg('name', 'value')];
      expect(() => bindParams(args, undefined, 'test.prs')).toThrow(UnknownParamError);
    });

    it('should throw ParamTypeMismatchError for wrong type', () => {
      const defs = [makeDef('num', 'number')];
      const args = [makeArg('num', 'not a number')];
      expect(() => bindParams(args, defs, 'test.prs')).toThrow(ParamTypeMismatchError);
    });

    it('should throw ParamTypeMismatchError for invalid enum value', () => {
      const defs = [makeDef('mode', 'enum', { enumOptions: ['dev', 'prod'] })];
      const args = [makeArg('mode', 'staging')];
      expect(() => bindParams(args, defs, 'test.prs')).toThrow(ParamTypeMismatchError);
    });

    it('should apply default values for optional params', () => {
      const defs = [
        makeDef('required', 'string'),
        makeDef('optional', 'string', { optional: true, defaultValue: 'default' }),
      ];
      const args = [makeArg('required', 'value')];
      const result = bindParams(args, defs, 'test.prs');
      expect(result.get('required')).toBe('value');
      expect(result.get('optional')).toBe('default');
    });
  });

  describe('interpolateText', () => {
    it('should interpolate simple variable', () => {
      const ctx: TemplateContext = {
        params: new Map([['name', 'World']]),
        sourceFile: 'test.prs',
      };
      expect(interpolateText('Hello, {{name}}!', ctx)).toBe('Hello, World!');
    });

    it('should interpolate multiple variables', () => {
      const ctx: TemplateContext = {
        params: new Map([
          ['first', 'John'],
          ['last', 'Doe'],
        ]),
        sourceFile: 'test.prs',
      };
      expect(interpolateText('{{first}} {{last}}', ctx)).toBe('John Doe');
    });

    it('should interpolate number as string', () => {
      const ctx: TemplateContext = {
        params: new Map([['count', 42]]),
        sourceFile: 'test.prs',
      };
      expect(interpolateText('Count: {{count}}', ctx)).toBe('Count: 42');
    });

    it('should interpolate boolean as string', () => {
      const ctx: TemplateContext = {
        params: new Map([['enabled', true]]),
        sourceFile: 'test.prs',
      };
      expect(interpolateText('Enabled: {{enabled}}', ctx)).toBe('Enabled: true');
    });

    it('should throw UndefinedVariableError for undefined variable', () => {
      const ctx: TemplateContext = {
        params: new Map(),
        sourceFile: 'test.prs',
      };
      expect(() => interpolateText('Hello, {{undefined}}!', ctx)).toThrow(UndefinedVariableError);
    });

    it('should keep dotted runtime slots and still bind plain variables', () => {
      const ctx: TemplateContext = {
        params: new Map([['p', 'bound']]),
        sourceFile: 'test.prs',
      };

      expect(interpolateText('{{input.x}} {{p}}', ctx)).toBe('{{input.x}} bound');
      expect(interpolateText('{{a.b.c}} {{p.q}}', ctx)).toBe('{{a.b.c}} {{p.q}}');
    });

    it('should still throw for an unbound plain name next to a slot', () => {
      const ctx: TemplateContext = { params: new Map(), sourceFile: 'test.prs' };

      expect(() => interpolateText('{{input.x}} {{missing}}', ctx)).toThrow(UndefinedVariableError);
    });

    it('should not interpolate malformed patterns', () => {
      const ctx: TemplateContext = {
        params: new Map([['name', 'World']]),
        sourceFile: 'test.prs',
      };
      expect(interpolateText('Hello, {name}!', ctx)).toBe('Hello, {name}!');
      expect(interpolateText('Hello, {{ name }}!', ctx)).toBe('Hello, {{ name }}!');
    });
  });

  describe('interpolateContent', () => {
    it('should interpolate TextContent', () => {
      const ctx: TemplateContext = {
        params: new Map([['name', 'World']]),
        sourceFile: 'test.prs',
      };
      const content: TextContent = {
        type: 'TextContent',
        value: 'Hello, {{name}}!',
        loc,
      };
      const result = interpolateContent(content, ctx) as TextContent;
      expect(result.value).toBe('Hello, World!');
    });

    it('should interpolate ObjectContent with TemplateExpression values', () => {
      const ctx: TemplateContext = {
        params: new Map([['projectName', 'my-app']]),
        sourceFile: 'test.prs',
      };
      const content: ObjectContent = {
        type: 'ObjectContent',
        properties: {
          name: { type: 'TemplateExpression', name: 'projectName', loc } as TemplateExpression,
          version: '1.0.0',
        },
        loc,
      };
      const result = interpolateContent(content, ctx) as ObjectContent;
      expect(result.properties['name']).toBe('my-app');
      expect(result.properties['version']).toBe('1.0.0');
    });

    it('should interpolate the reference paths which the resolver recorded', () => {
      const ctx: TemplateContext = { params: new Map([['p', 'a']]), sourceFile: 'test.prs' };
      const skill = { references: ['{{p}}.md'], __referenceSources: { '{{p}}.md': ['/r/b.prs'] } };
      const content: ObjectContent = { type: 'ObjectContent', properties: { s: skill }, loc };

      const result = interpolateContent(content, ctx) as ObjectContent;

      expect(result.properties['s']).toEqual({
        references: ['a.md'],
        __referenceSources: { 'a.md': ['/r/b.prs'] },
      });
    });

    it.each([
      [{ '{{p}}.md': ['/r/b.prs'], 'a.md': ['/p.prs', '/r/b.prs'] }, ['/r/b.prs', '/p.prs']],
      [{ 'a.md': ['/p.prs'], '{{p}}.md': '/r/b.prs' }, ['/p.prs', '/r/b.prs']],
    ])('should join the files of reference paths which become equal: %j', (sources, files) => {
      const ctx: TemplateContext = { params: new Map([['p', 'a']]), sourceFile: 'test.prs' };
      const skill = { __referenceSources: sources };
      const content: ObjectContent = { type: 'ObjectContent', properties: { s: skill }, loc };

      const result = interpolateContent(content, ctx) as ObjectContent;

      expect(result.properties['s']).toEqual({ __referenceSources: { 'a.md': files } });
    });

    it('should interpolate nested objects', () => {
      const ctx: TemplateContext = {
        params: new Map([['value', 'interpolated']]),
        sourceFile: 'test.prs',
      };
      const content: ObjectContent = {
        type: 'ObjectContent',
        properties: {
          nested: {
            inner: { type: 'TemplateExpression', name: 'value', loc } as TemplateExpression,
          },
        },
        loc,
      };
      const result = interpolateContent(content, ctx) as ObjectContent;
      expect((result.properties['nested'] as Record<string, unknown>)['inner']).toBe(
        'interpolated'
      );
    });

    it('interpolates dash-list items independently from items fields', () => {
      const ctx: TemplateContext = {
        params: new Map([['rule', 'Use strict types']]),
        sourceFile: 'test.prs',
      };
      const content: ObjectContent = {
        type: 'ObjectContent',
        properties: { items: ['field value'] },
        listItems: [{ type: 'TemplateExpression', name: 'rule', loc }],
        loc,
      };

      const result = interpolateContent(content, ctx) as ObjectContent;

      expect(result.properties['items']).toEqual(['field value']);
      expect(result.listItems).toEqual(['Use strict types']);
    });
  });

  describe('interpolateAST', () => {
    it('interpolates canonical entries without changing mixed body order', () => {
      const ctx: TemplateContext = {
        params: new Map([['name', 'World']]),
        sourceFile: 'test.prs',
      };
      const ast: Program = {
        type: 'Program',
        uses: [],
        blocks: [
          {
            type: 'Block',
            name: 'context',
            content: {
              type: 'MixedContent',
              text: {
                type: 'TextContent',
                value: 'Hello {{name}}\n\nBye {{name}}',
                loc,
              },
              properties: {
                middle: {
                  type: 'TemplateExpression',
                  name: 'name',
                  loc,
                },
              },
              loc,
            },
            canonicalBody: createBlockBody(
              [
                { type: 'TextEntry', text: 'Hello {{name}}', loc },
                {
                  type: 'FieldEntry',
                  name: 'middle',
                  value: createValueNode({ type: 'TemplateExpression', name: 'name', loc }, loc),
                  defaultValue: createValueNode(
                    { type: 'TemplateExpression', name: 'name', loc },
                    loc
                  ),
                  loc,
                },
                { type: 'TextEntry', text: 'Bye {{name}}', loc },
              ],
              loc
            ),
            loc,
          },
        ],
        extends: [],
        loc,
      };

      const result = interpolateAST(ast, ctx);
      const entries = result.blocks[0]!.canonicalBody!.entries;

      expect(entries.map((entry) => entry.type)).toEqual(['TextEntry', 'FieldEntry', 'TextEntry']);
      expect(entries[0]).toMatchObject({ text: 'Hello World' });
      expect(entries[1]).toMatchObject({
        defaultValue: { type: 'ScalarValueNode', value: 'World' },
      });
      expect(entries[2]).toMatchObject({ text: 'Bye World' });
    });

    it('keeps the place of the last argument which fills a bare parameter', () => {
      const place = { file: 'project.prs', line: 7, column: 3 };
      const ctx: TemplateContext = {
        params: new Map([
          ['name', 'World'],
          ['other', 'Default'],
        ]),
        sourceFile: 'test.prs',
        args: [
          { type: 'ParamArgument', name: 'name', value: 'First', loc: { ...place, line: 6 } },
          { type: 'ParamArgument', name: 'name', value: 'World', loc: place },
        ],
      };
      const field = (name: string): FieldEntry => ({
        type: 'FieldEntry',
        name,
        value: createValueNode({ type: 'TemplateExpression', name, loc }, loc),
        loc,
      });
      const ast: Program = {
        type: 'Program',
        uses: [],
        blocks: [
          {
            type: 'Block',
            name: 'context',
            content: { type: 'ObjectContent', properties: {}, loc },
            canonicalBody: createBlockBody([field('name'), field('other')], loc),
            loc,
          },
        ],
        extends: [],
        loc,
      };

      const entries = interpolateAST(ast, ctx).blocks[0]!.canonicalBody!.entries;

      const [filled, byDefault] = entries as FieldEntry[];
      expect(filled!.value).toMatchObject({ type: 'ScalarValueNode', value: 'World' });
      expect(filled!.value.loc[TEXT_PARTS]).toEqual([
        { text: 'World', loc: place, reshaped: true },
      ]);
      expect(byDefault!.value).toMatchObject({ type: 'ScalarValueNode', value: 'Default', loc });
      expect(byDefault!.value.loc[TEXT_PARTS]).toBeUndefined();
    });

    it('interpolates canonical list entries, inline uses, and extension bodies', () => {
      const ctx: TemplateContext = {
        params: new Map([['name', 'World']]),
        sourceFile: 'test.prs',
      };
      const declaration = {
        type: 'InlineUseDeclaration' as const,
        path: {
          type: 'PathReference' as const,
          raw: './shared',
          namespace: undefined,
          segments: ['shared'],
          version: undefined,
          isRelative: true,
          loc,
        },
        loc,
      };
      const expression = { type: 'TemplateExpression' as const, name: 'name', loc };
      const ast: Program = {
        type: 'Program',
        uses: [],
        blocks: [
          {
            type: 'Block',
            name: 'context',
            content: {
              type: 'ObjectContent',
              properties: { label: expression },
              listItems: [expression],
              inlineUses: [declaration],
              loc,
            },
            canonicalBody: createBlockBody(
              [
                {
                  type: 'FieldEntry',
                  name: 'label',
                  value: createValueNode(expression, loc),
                  loc,
                },
                {
                  type: 'ListEntry',
                  value: createValueNode(expression, loc),
                  loc,
                },
                { type: 'InlineUseEntry', declaration, loc },
              ],
              loc
            ),
            loc,
          },
          {
            type: 'Block',
            name: 'identity',
            content: { type: 'TextContent', value: 'Hello {{name}}', loc },
            canonicalBody: createBlockBody(
              [{ type: 'TextEntry', text: 'Hello {{name}}', loc }],
              loc
            ),
            loc,
          },
        ],
        extends: [
          {
            type: 'ExtendBlock',
            targetPath: 'context',
            content: { type: 'ArrayContent', elements: [expression], loc },
            canonicalBody: createBlockBody(
              [
                {
                  type: 'ListEntry',
                  value: createValueNode(expression, loc),
                  loc,
                },
              ],
              loc,
              { projection: 'ArrayContent' }
            ),
            loc,
          },
        ],
        loc,
      };

      const result = interpolateAST(ast, ctx);
      const contextEntries = result.blocks[0]!.canonicalBody!.entries;
      const extensionEntries = result.extends[0]!.canonicalBody!.entries;

      expect(contextEntries).toMatchObject([
        { type: 'FieldEntry', value: { type: 'ScalarValueNode', value: 'World' } },
        { type: 'ListEntry', value: { type: 'ScalarValueNode', value: 'World' } },
        { type: 'InlineUseEntry', declaration },
      ]);
      expect(result.blocks[0]!.content).toMatchObject({
        type: 'ObjectContent',
        properties: { label: 'World' },
        listItems: ['World'],
        inlineUses: [declaration],
      });
      expect(result.blocks[1]!.content).toMatchObject({
        type: 'TextContent',
        value: 'Hello World',
      });
      expect(result.blocks[1]!.canonicalBody!.entries[0]).toMatchObject({
        type: 'TextEntry',
        text: 'Hello World',
      });
      expect(result.extends[0]!.content).toMatchObject({
        type: 'ArrayContent',
        elements: ['World'],
      });
      expect(extensionEntries).toMatchObject([
        { type: 'ListEntry', value: { type: 'ScalarValueNode', value: 'World' } },
      ]);
    });

    it('should return same AST if no params', () => {
      const ctx: TemplateContext = {
        params: new Map(),
        sourceFile: 'test.prs',
      };
      const ast: Program = {
        type: 'Program',
        uses: [],
        blocks: [],
        extends: [],
        loc,
      };
      const result = interpolateAST(ast, ctx);
      expect(result).toBe(ast);
    });

    it('should interpolate meta fields', () => {
      const ctx: TemplateContext = {
        params: new Map([['projectName', 'my-app']]),
        sourceFile: 'test.prs',
      };
      const ast: Program = {
        type: 'Program',
        meta: {
          type: 'MetaBlock',
          fields: {
            id: { type: 'TemplateExpression', name: 'projectName', loc } as TemplateExpression,
          },
          loc,
        },
        uses: [],
        blocks: [],
        extends: [],
        loc,
      };
      const result = interpolateAST(ast, ctx);
      expect(result.meta?.fields['id']).toBe('my-app');
    });

    it('should interpolate block content', () => {
      const ctx: TemplateContext = {
        params: new Map([['name', 'World']]),
        sourceFile: 'test.prs',
      };
      const ast: Program = {
        type: 'Program',
        uses: [],
        blocks: [
          {
            type: 'Block',
            name: 'identity',
            content: {
              type: 'TextContent',
              value: 'Hello, {{name}}!',
              loc,
            },
            loc,
          },
        ],
        extends: [],
        loc,
      };
      const result = interpolateAST(ast, ctx);
      const block = result.blocks[0];
      expect(block).toBeDefined();
      expect((block!.content as TextContent).value).toBe('Hello, World!');
    });

    it('should interpolate extend block content', () => {
      const ctx: TemplateContext = {
        params: new Map([['extra', 'additional info']]),
        sourceFile: 'test.prs',
      };
      const ast: Program = {
        type: 'Program',
        uses: [],
        blocks: [],
        extends: [
          {
            type: 'ExtendBlock',
            targetPath: 'identity',
            content: {
              type: 'TextContent',
              value: 'Extra: {{extra}}',
              loc,
            },
            loc,
          },
        ],
        loc,
      };
      const result = interpolateAST(ast, ctx);
      const extendBlock = result.extends[0];
      expect(extendBlock).toBeDefined();
      expect((extendBlock!.content as TextContent).value).toBe('Extra: additional info');
    });

    it('should interpolate override block replacement bodies', () => {
      const ctx: TemplateContext = {
        params: new Map([['framework', 'Vitest']]),
        sourceFile: 'test.prs',
      };
      const ast: Program = {
        type: 'Program',
        uses: [],
        blocks: [],
        extends: [],
        overrides: [
          {
            type: 'OverrideBlock',
            targetPath: 'standards',
            replacement: {
              type: 'BlockReplacement',
              body: createBlockBody(
                [
                  {
                    type: 'FieldEntry',
                    name: 'testing',
                    value: createValueNode('Use {{framework}}', loc),
                    loc,
                  },
                ],
                loc
              ),
              loc,
            },
            loc,
          },
        ],
        loc,
      };

      const result = interpolateAST(ast, ctx);

      const replacement = result.overrides?.[0]?.replacement;
      expect(replacement?.type).toBe('BlockReplacement');
      if (replacement?.type === 'BlockReplacement') {
        const entry = replacement.body.entries[0];
        expect(entry?.type).toBe('FieldEntry');
        if (entry?.type === 'FieldEntry') {
          expect(entry.value).toMatchObject({ value: 'Use Vitest' });
        }
      }
    });

    it('should interpolate override value replacements', () => {
      const ctx: TemplateContext = {
        params: new Map([['level', 'strict']]),
        sourceFile: 'test.prs',
      };
      const ast: Program = {
        type: 'Program',
        uses: [],
        blocks: [],
        extends: [],
        overrides: [
          {
            type: 'OverrideBlock',
            targetPath: 'standards.linting',
            replacement: {
              type: 'ValueReplacement',
              value: createValueNode('Run eslint in {{level}} mode', loc),
              loc,
            },
            loc,
          },
        ],
        loc,
      };

      const result = interpolateAST(ast, ctx);

      const replacement = result.overrides?.[0]?.replacement;
      expect(replacement?.type).toBe('ValueReplacement');
      if (replacement?.type === 'ValueReplacement') {
        expect(replacement.value).toMatchObject({ value: 'Run eslint in strict mode' });
      }
    });

    describe('defaults of nested fields', () => {
      const field = (
        name: string,
        value: ValueNode,
        defaultValue?: ValueNode
      ): ObjectFieldNode => ({
        type: 'ObjectFieldNode',
        name,
        value,
        loc,
        ...(defaultValue ? { defaultValue } : {}),
      });
      const object = (...fields: ObjectFieldNode[]): ValueNode => ({
        type: 'ObjectValueNode',
        fields,
        loc,
      });
      const text = (value: string): ValueNode => createValueNode(value, loc);
      const bare = createValueNode({ type: 'TemplateExpression', name: 'name', loc }, loc);
      const ctx: TemplateContext = {
        params: new Map([['name', 'World']]),
        sourceFile: 'test.prs',
      };
      const programWith = (value: ValueNode, defaultValue?: ValueNode): Program => {
        const body = createBlockBody(
          [{ type: 'FieldEntry', name: 'a', value, loc, ...(defaultValue && { defaultValue }) }],
          loc
        );
        return {
          type: 'Program',
          uses: [],
          blocks: [
            {
              type: 'Block',
              name: 'standards',
              content: { type: 'ObjectContent', properties: { a: valueNodeToValue(value) }, loc },
              canonicalBody: body,
              loc,
            },
          ],
          extends: [],
          loc,
        };
      };

      it('should fill a string and a bare variable, and keep the value', () => {
        const ast = programWith(
          object(field('y', text('b'), text('Hi {{name}}')), field('z', text('{{name}}'), bare))
        );

        const [entry] = interpolateAST(ast, ctx).blocks[0]!.canonicalBody!.entries;

        expect(entry).toMatchObject({
          value: {
            fields: [
              { name: 'y', value: { value: 'b' }, defaultValue: { value: 'Hi World' } },
              { name: 'z', value: { value: 'World' }, defaultValue: { value: 'World' } },
            ],
          },
        });
      });

      it('should fill a default in a list and in another default', () => {
        const inner = object(field('w', text('c'), text('{{name}}')));
        const list: ValueNode = {
          type: 'ArrayValueNode',
          elements: [
            { type: 'ArrayElementNode', value: object(field('y', text('b'), inner)), loc },
          ],
          loc,
        };
        const filled = { fields: [{ name: 'w', defaultValue: { value: 'World' } }] };

        const [entry] = interpolateAST(programWith(list, inner), ctx).blocks[0]!.canonicalBody!
          .entries;

        expect(entry).toMatchObject({
          value: { elements: [{ value: { fields: [{ name: 'y', defaultValue: filled }] } }] },
          defaultValue: filled,
        });
      });

      it('should fill a default in the value of an override', () => {
        const ast: Program = {
          ...programWith(text('b')),
          overrides: [
            {
              type: 'OverrideBlock',
              targetPath: 'standards.a',
              replacement: {
                type: 'ValueReplacement',
                value: object(field('y', text('b'), text('{{name}}'))),
                loc,
              },
              loc,
            },
          ],
        };

        const result = interpolateAST(ast, ctx);

        expect(result.overrides?.[0]?.replacement).toMatchObject({
          value: { fields: [{ name: 'y', defaultValue: { value: 'World' } }] },
        });
      });

      it('should report an unknown variable', () => {
        const ast = programWith(object(field('y', text('b'), text('{{other}}'))));

        expect(() => interpolateAST(ast, ctx)).toThrow(UndefinedVariableError);
      });
    });

    it('should keep the unknown variables of the texts which a file replaced', () => {
      const ctx: TemplateContext = {
        params: new Map([['name', 'World']]),
        sourceFile: 'test.prs',
      };
      const record = {
        file: '{{name}}/SKILL.md',
        before: ['{{name}} {{other}}'],
        appended: '',
        replacedFile: null,
      };
      const content: ObjectContent = {
        type: 'ObjectContent',
        properties: { s: { content: '{{name}}', count: 1, [REPLACED_TEXT_KEY]: record } },
        loc,
      };
      const filled = {
        s: {
          content: 'World',
          count: 1,
          [REPLACED_TEXT_KEY]: { ...record, before: ['World {{other}}'] },
        },
      };
      const ast: Program = {
        type: 'Program',
        uses: [],
        blocks: [
          {
            type: 'Block',
            name: 'skills',
            content,
            canonicalBody: blockContentToBody(content),
            loc,
          },
        ],
        extends: [],
        loc,
      };

      const [block] = interpolateAST(ast, ctx).blocks;

      expect((block!.content as ObjectContent).properties).toEqual(filled);
      const body = blockBodyToContent(block!.canonicalBody!) as ObjectContent;
      expect(body.properties).toEqual(filled);
    });
  });

  describe('security edge cases', () => {
    it('should treat shell injection attempts as literal strings', () => {
      const ctx: TemplateContext = {
        params: new Map([['cmd', '"; rm -rf / #']]),
        sourceFile: 'test.prs',
      };
      expect(interpolateText('Running: {{cmd}}', ctx)).toBe('Running: "; rm -rf / #');
    });

    it('should treat SQL injection attempts as literal strings', () => {
      const ctx: TemplateContext = {
        params: new Map([['input', "'; DROP TABLE users; --"]]),
        sourceFile: 'test.prs',
      };
      expect(interpolateText('Query: {{input}}', ctx)).toBe("Query: '; DROP TABLE users; --");
    });

    it('should treat script tags as literal strings', () => {
      const ctx: TemplateContext = {
        params: new Map([['content', '<script>alert("xss")</script>']]),
        sourceFile: 'test.prs',
      };
      expect(interpolateText('Content: {{content}}', ctx)).toBe(
        'Content: <script>alert("xss")</script>'
      );
    });

    it('should treat template expressions in values as literal strings (no double interpolation)', () => {
      const ctx: TemplateContext = {
        params: new Map([['value', '{{nested}}']]),
        sourceFile: 'test.prs',
      };
      // The value {{nested}} should NOT be interpolated again
      expect(interpolateText('Value: {{value}}', ctx)).toBe('Value: {{nested}}');
    });

    it('should handle unicode and special characters safely', () => {
      const ctx: TemplateContext = {
        params: new Map([['emoji', '🚀 Hello 世界']]),
        sourceFile: 'test.prs',
      };
      expect(interpolateText('Message: {{emoji}}', ctx)).toBe('Message: 🚀 Hello 世界');
    });

    it('should handle newlines in values', () => {
      const ctx: TemplateContext = {
        params: new Map([['multiline', 'line1\nline2\nline3']]),
        sourceFile: 'test.prs',
      };
      expect(interpolateText('Content:\n{{multiline}}', ctx)).toBe('Content:\nline1\nline2\nline3');
    });

    it('should handle very long strings', () => {
      const longString = 'a'.repeat(10000);
      const ctx: TemplateContext = {
        params: new Map([['long', longString]]),
        sourceFile: 'test.prs',
      };
      expect(interpolateText('{{long}}', ctx)).toBe(longString);
    });

    it('should handle empty string values', () => {
      const ctx: TemplateContext = {
        params: new Map([['empty', '']]),
        sourceFile: 'test.prs',
      };
      expect(interpolateText('Value: {{empty}}', ctx)).toBe('Value: ');
    });

    it('should not interpret backslashes specially', () => {
      const ctx: TemplateContext = {
        params: new Map([['path', 'C:\\Users\\Admin']]),
        sourceFile: 'test.prs',
      };
      expect(interpolateText('Path: {{path}}', ctx)).toBe('Path: C:\\Users\\Admin');
    });
  });

  describe('edge cases for variable names', () => {
    it('should handle underscore-prefixed variable names', () => {
      const ctx: TemplateContext = {
        params: new Map([['_private', 'secret']]),
        sourceFile: 'test.prs',
      };
      expect(interpolateText('Value: {{_private}}', ctx)).toBe('Value: secret');
    });

    it('should handle variable names with numbers', () => {
      const ctx: TemplateContext = {
        params: new Map([['var123', 'numbered']]),
        sourceFile: 'test.prs',
      };
      expect(interpolateText('Value: {{var123}}', ctx)).toBe('Value: numbered');
    });

    it('should not interpolate invalid variable name patterns', () => {
      const ctx: TemplateContext = {
        params: new Map([['valid', 'test']]),
        sourceFile: 'test.prs',
      };
      // These should be left as-is because they don't match the pattern
      expect(interpolateText('{{123abc}}', ctx)).toBe('{{123abc}}');
      expect(interpolateText('{{a-b}}', ctx)).toBe('{{a-b}}');
      expect(interpolateText('{{a.b}}', ctx)).toBe('{{a.b}}');
    });

    it('should handle adjacent template expressions', () => {
      const ctx: TemplateContext = {
        params: new Map([
          ['a', 'first'],
          ['b', 'second'],
        ]),
        sourceFile: 'test.prs',
      };
      expect(interpolateText('{{a}}{{b}}', ctx)).toBe('firstsecond');
    });
  });

  describe('param binding edge cases', () => {
    it('should handle empty params list', () => {
      const defs = [makeDef('name', 'string', { optional: true, defaultValue: 'default' })];
      const args: ParamArgument[] = [];
      const result = bindParams(args, defs, 'test.prs');
      expect(result.get('name')).toBe('default');
    });

    it('should handle multiple required params all provided', () => {
      const defs = [makeDef('a', 'string'), makeDef('b', 'number'), makeDef('c', 'boolean')];
      const args = [makeArg('a', 'string'), makeArg('b', 42), makeArg('c', true)];
      const result = bindParams(args, defs, 'test.prs');
      expect(result.size).toBe(3);
      expect(result.get('a')).toBe('string');
      expect(result.get('b')).toBe(42);
      expect(result.get('c')).toBe(true);
    });

    it('should handle mix of required, optional with default, and optional without default', () => {
      const defs = [
        makeDef('required', 'string'),
        makeDef('withDefault', 'number', { optional: true, defaultValue: 10 }),
        makeDef('noDefault', 'boolean', { optional: true }),
      ];
      const args = [makeArg('required', 'value')];
      const result = bindParams(args, defs, 'test.prs');
      expect(result.get('required')).toBe('value');
      expect(result.get('withDefault')).toBe(10);
      expect(result.has('noDefault')).toBe(false);
    });

    it('should validate boolean false as valid value', () => {
      const defs = [makeDef('flag', 'boolean')];
      const args = [makeArg('flag', false)];
      const result = bindParams(args, defs, 'test.prs');
      expect(result.get('flag')).toBe(false);
    });

    it('should validate number zero as valid value', () => {
      const defs = [makeDef('count', 'number')];
      const args = [makeArg('count', 0)];
      const result = bindParams(args, defs, 'test.prs');
      expect(result.get('count')).toBe(0);
    });

    it('should validate negative numbers', () => {
      const defs = [makeDef('offset', 'number')];
      const args = [makeArg('offset', -42)];
      const result = bindParams(args, defs, 'test.prs');
      expect(result.get('offset')).toBe(-42);
    });

    it('should validate floating point numbers', () => {
      const defs = [makeDef('rate', 'number')];
      const args = [makeArg('rate', 3.14159)];
      const result = bindParams(args, defs, 'test.prs');
      expect(result.get('rate')).toBe(3.14159);
    });
  });

  describe('interpolateContent - ArrayContent', () => {
    it('should interpolate ArrayContent with template expressions', () => {
      const ctx: TemplateContext = {
        params: new Map([
          ['item1', 'first'],
          ['item2', 'second'],
        ]),
        sourceFile: 'test.prs',
      };
      const content = {
        type: 'ArrayContent' as const,
        elements: [
          { type: 'TemplateExpression', name: 'item1', loc } as TemplateExpression,
          'static',
          { type: 'TemplateExpression', name: 'item2', loc } as TemplateExpression,
        ],
        loc,
      };
      const result = interpolateContent(content, ctx);
      expect(result.type).toBe('ArrayContent');
      expect((result as { elements: unknown[] }).elements).toEqual(['first', 'static', 'second']);
    });

    it('should interpolate nested arrays in ArrayContent', () => {
      const ctx: TemplateContext = {
        params: new Map([['val', 'interpolated']]),
        sourceFile: 'test.prs',
      };
      const content = {
        type: 'ArrayContent' as const,
        elements: [[{ type: 'TemplateExpression', name: 'val', loc } as TemplateExpression]],
        loc,
      };
      const result = interpolateContent(content, ctx);
      expect((result as { elements: unknown[][] }).elements[0]).toEqual(['interpolated']);
    });
  });

  describe('interpolateContent - MixedContent', () => {
    it('should interpolate MixedContent with text and properties', () => {
      const ctx: TemplateContext = {
        params: new Map([
          ['textVar', 'Hello World'],
          ['propVar', 'property value'],
        ]),
        sourceFile: 'test.prs',
      };
      const content = {
        type: 'MixedContent' as const,
        text: { type: 'TextContent' as const, value: 'Text: {{textVar}}', loc },
        properties: {
          prop: { type: 'TemplateExpression', name: 'propVar', loc } as TemplateExpression,
        },
        listItems: [{ type: 'TemplateExpression', name: 'propVar', loc } as TemplateExpression],
        loc,
      };
      const result = interpolateContent(content, ctx);
      expect(result.type).toBe('MixedContent');
      const mixed = result as {
        text: TextContent;
        properties: Record<string, unknown>;
        listItems: unknown[];
      };
      expect(mixed.text.value).toBe('Text: Hello World');
      expect(mixed.properties['prop']).toBe('property value');
      expect(mixed.listItems).toEqual(['property value']);
    });

    it('should handle MixedContent without text', () => {
      const ctx: TemplateContext = {
        params: new Map([['propVar', 'value']]),
        sourceFile: 'test.prs',
      };
      const content = {
        type: 'MixedContent' as const,
        text: undefined,
        properties: {
          prop: { type: 'TemplateExpression', name: 'propVar', loc } as TemplateExpression,
        },
        loc,
      };
      const result = interpolateContent(content, ctx);
      expect(result.type).toBe('MixedContent');
      const mixed = result as { text: undefined; properties: Record<string, unknown> };
      expect(mixed.text).toBeUndefined();
      expect(mixed.properties['prop']).toBe('value');
    });
  });

  describe('valueToString edge cases', () => {
    it('should convert null to string', () => {
      const ctx: TemplateContext = {
        params: new Map([['nullVal', null]]),
        sourceFile: 'test.prs',
      };
      expect(interpolateText('Value: {{nullVal}}', ctx)).toBe('Value: null');
    });

    it('should convert array to JSON string', () => {
      const ctx: TemplateContext = {
        params: new Map([['arr', [1, 2, 3]]]),
        sourceFile: 'test.prs',
      };
      expect(interpolateText('Array: {{arr}}', ctx)).toBe('Array: [1,2,3]');
    });

    it('should convert object to JSON string', () => {
      const ctx: TemplateContext = {
        params: new Map([['obj', { key: 'value' }]]),
        sourceFile: 'test.prs',
      };
      expect(interpolateText('Object: {{obj}}', ctx)).toBe('Object: {"key":"value"}');
    });

    it('should convert TextContent to its value', () => {
      const textContent: TextContent = { type: 'TextContent', value: 'text value', loc };
      const ctx: TemplateContext = {
        params: new Map([['text', textContent]]),
        sourceFile: 'test.prs',
      };
      expect(interpolateText('Text: {{text}}', ctx)).toBe('Text: text value');
    });
  });

  describe('interpolateValue edge cases', () => {
    it('should preserve TypeExpression without interpolation', () => {
      const ctx: TemplateContext = {
        params: new Map([['unused', 'value']]),
        sourceFile: 'test.prs',
      };
      const content: ObjectContent = {
        type: 'ObjectContent',
        properties: {
          typeField: { type: 'TypeExpression', value: 'string', loc },
        },
        loc,
      };
      const result = interpolateContent(content, ctx) as ObjectContent;
      expect(result.properties['typeField']).toEqual({
        type: 'TypeExpression',
        value: 'string',
        loc,
      });
    });

    it('should throw UndefinedVariableError for undefined TemplateExpression in value', () => {
      const ctx: TemplateContext = {
        params: new Map(),
        sourceFile: 'test.prs',
      };
      const content: ObjectContent = {
        type: 'ObjectContent',
        properties: {
          field: { type: 'TemplateExpression', name: 'undefined', loc } as TemplateExpression,
        },
        loc,
      };
      expect(() => interpolateContent(content, ctx)).toThrow(UndefinedVariableError);
    });
  });

  describe('getValueType edge cases', () => {
    it('should detect array type in validation', () => {
      const defs = [makeDef('num', 'number')];
      const args = [makeArg('num', [1, 2, 3])];
      expect(() => bindParams(args, defs, 'test.prs')).toThrow(ParamTypeMismatchError);
      try {
        bindParams(args, defs, 'test.prs');
      } catch (err) {
        expect((err as ParamTypeMismatchError).message).toContain('array');
      }
    });

    it('should detect object type in validation', () => {
      const defs = [makeDef('str', 'string')];
      const args = [makeArg('str', { key: 'value' })];
      expect(() => bindParams(args, defs, 'test.prs')).toThrow(ParamTypeMismatchError);
      try {
        bindParams(args, defs, 'test.prs');
      } catch (err) {
        expect((err as ParamTypeMismatchError).message).toContain('object');
      }
    });

    it('should detect null type in validation', () => {
      const defs = [makeDef('str', 'string')];
      const args = [makeArg('str', null)];
      expect(() => bindParams(args, defs, 'test.prs')).toThrow(ParamTypeMismatchError);
      try {
        bindParams(args, defs, 'test.prs');
      } catch (err) {
        expect((err as ParamTypeMismatchError).message).toContain('null');
      }
    });

    it('should detect template type in validation', () => {
      const defs = [makeDef('str', 'string')];
      const args = [makeArg('str', { type: 'TemplateExpression', name: 'nested', loc })];
      expect(() => bindParams(args, defs, 'test.prs')).toThrow(ParamTypeMismatchError);
      try {
        bindParams(args, defs, 'test.prs');
      } catch (err) {
        expect((err as ParamTypeMismatchError).message).toContain('template');
      }
    });
  });

  describe('type validation edge cases', () => {
    it('should reject string for boolean type', () => {
      const defs = [makeDef('flag', 'boolean')];
      const args = [makeArg('flag', 'true')];
      expect(() => bindParams(args, defs, 'test.prs')).toThrow(ParamTypeMismatchError);
    });

    it('should reject number for string type', () => {
      const defs = [makeDef('name', 'string')];
      const args = [makeArg('name', 123)];
      expect(() => bindParams(args, defs, 'test.prs')).toThrow(ParamTypeMismatchError);
    });

    it('should reject boolean for number type', () => {
      const defs = [makeDef('count', 'number')];
      const args = [makeArg('count', true)];
      expect(() => bindParams(args, defs, 'test.prs')).toThrow(ParamTypeMismatchError);
    });

    it.each<[string, Value, string]>([
      ['a plain word', 'staging', '"staging"'],
      ['a text which is no plain word', 'made-up 4711/x9y8z7', 'string'],
      ['an empty text', '', 'string'],
      ['a number', 5, 'number'],
      ['a list', ['dev'], 'array'],
    ])('should name %s which is no option of an enum', (_name, value, actual) => {
      const defs = [makeDef('mode', 'enum', { enumOptions: ['dev', 'prod'] })];

      expect(() => bindParams([makeArg('mode', value)], defs, 'test.prs')).toThrow(
        `Type mismatch for parameter 'mode': expected enum("dev", "prod"), got ${actual}`
      );
    });

    it('should reject number for enum type', () => {
      const defs = [makeDef('mode', 'enum', { enumOptions: ['a', 'b'] })];
      const args = [makeArg('mode', 1)];
      expect(() => bindParams(args, defs, 'test.prs')).toThrow(ParamTypeMismatchError);
    });
  });

  describe('error messages', () => {
    it('should include parameter name in MissingParamError', () => {
      const defs = [makeDef('projectName', 'string')];
      try {
        bindParams(undefined, defs, 'template.prs');
        expect.fail('Should have thrown');
      } catch (err) {
        expect(err).toBeInstanceOf(MissingParamError);
        expect((err as MissingParamError).message).toContain('projectName');
        expect((err as MissingParamError).message).toContain('template.prs');
      }
    });

    it('should include available params in UnknownParamError', () => {
      const defs = [makeDef('name', 'string'), makeDef('age', 'number')];
      const args = [makeArg('typo', 'value')];
      try {
        bindParams(args, defs, 'template.prs');
        expect.fail('Should have thrown');
      } catch (err) {
        expect(err).toBeInstanceOf(UnknownParamError);
        expect((err as UnknownParamError).message).toContain('typo');
        expect((err as UnknownParamError).message).toContain('name');
        expect((err as UnknownParamError).message).toContain('age');
      }
    });

    it('should include expected and actual types in ParamTypeMismatchError', () => {
      const defs = [makeDef('count', 'number')];
      const args = [makeArg('count', 'not-a-number')];
      try {
        bindParams(args, defs, 'template.prs');
        expect.fail('Should have thrown');
      } catch (err) {
        expect(err).toBeInstanceOf(ParamTypeMismatchError);
        expect((err as ParamTypeMismatchError).message).toContain('count');
        expect((err as ParamTypeMismatchError).message).toContain('number');
        expect((err as ParamTypeMismatchError).message).toContain('string');
      }
    });

    it('should include variable name in UndefinedVariableError', () => {
      const ctx: TemplateContext = {
        params: new Map(),
        sourceFile: 'test.prs',
      };
      try {
        interpolateText('Hello {{missingVar}}', ctx);
        expect.fail('Should have thrown');
      } catch (err) {
        expect(err).toBeInstanceOf(UndefinedVariableError);
        expect((err as UndefinedVariableError).message).toContain('missingVar');
        expect((err as UndefinedVariableError).message).toContain('test.prs');
      }
    });

    it('should include expected type "string" in ParamTypeMismatchError', () => {
      const defs = [makeDef('name', 'string')];
      const args = [makeArg('name', 123)];
      try {
        bindParams(args, defs, 'template.prs');
        expect.fail('Should have thrown');
      } catch (err) {
        expect(err).toBeInstanceOf(ParamTypeMismatchError);
        expect((err as ParamTypeMismatchError).message).toContain('name');
        expect((err as ParamTypeMismatchError).message).toContain('string');
        expect((err as ParamTypeMismatchError).message).toContain('number');
      }
    });

    it('should include expected type "boolean" in ParamTypeMismatchError', () => {
      const defs = [makeDef('enabled', 'boolean')];
      const args = [makeArg('enabled', 'yes')];
      try {
        bindParams(args, defs, 'template.prs');
        expect.fail('Should have thrown');
      } catch (err) {
        expect(err).toBeInstanceOf(ParamTypeMismatchError);
        expect((err as ParamTypeMismatchError).message).toContain('enabled');
        expect((err as ParamTypeMismatchError).message).toContain('boolean');
        expect((err as ParamTypeMismatchError).message).toContain('string');
      }
    });
  });

  describe('interpolateContent edge cases', () => {
    it('should interpolate TextContent value directly', () => {
      const ctx: TemplateContext = {
        params: new Map([['name', 'World']]),
        sourceFile: 'test.prs',
      };
      const content: TextContent = {
        type: 'TextContent',
        value: 'Hello {{name}}!',
        loc,
      };
      const result = interpolateContent(content, ctx);
      expect(result).toEqual({
        type: 'TextContent',
        value: 'Hello World!',
        // The position remembers what was filled, for the column of a finding
        loc: {
          ...loc,
          [TEXT_PARTS]: [
            {
              text: 'Hello World!',
              loc,
              from: {
                part: { text: 'Hello {{name}}!', loc },
                edits: [{ at: 6, length: 5, sourceLength: 8 }],
              },
            },
          ],
        },
      });
    });

    it('should preserve primitive values in nested objects', () => {
      const ctx: TemplateContext = {
        params: new Map([['val', 'test']]),
        sourceFile: 'test.prs',
      };
      const content: ObjectContent = {
        type: 'ObjectContent',
        properties: {
          num: 42,
          bool: true,
          nil: null,
          text: 'plain string',
        },
        loc,
      };
      const result = interpolateContent(content, ctx);
      // Primitives pass through unchanged
      expect((result as ObjectContent).properties['num']).toBe(42);
      expect((result as ObjectContent).properties['bool']).toBe(true);
      expect((result as ObjectContent).properties['nil']).toBe(null);
      expect((result as ObjectContent).properties['text']).toBe('plain string');
    });

    it('should interpolate nested TextContent values in objects', () => {
      const ctx: TemplateContext = {
        params: new Map([['name', 'World']]),
        sourceFile: 'test.prs',
      };
      const nestedText: TextContent = {
        type: 'TextContent',
        value: 'Hello {{name}}!',
        loc,
      };
      const content: ObjectContent = {
        type: 'ObjectContent',
        properties: {
          greeting: nestedText,
        },
        loc,
      };
      const result = interpolateContent(content, ctx) as ObjectContent;
      const resultText = result.properties['greeting'] as TextContent;
      expect(resultText.type).toBe('TextContent');
      expect(resultText.value).toBe('Hello World!');
    });
  });
});

describe('valueToText', () => {
  const loc = { file: 'a.prs', line: 2, column: 3 };
  const template = { type: 'TemplateExpression', name: 'x', loc } as unknown as Value;
  const typeName = { type: 'TypeExpression', kind: 'string', loc } as unknown as Value;
  const text = { type: 'TextContent', value: 'go', loc } as unknown as Value;

  it('should write a template as its name and a text block as its text', () => {
    expect(valueToText(template)).toBe('{{x}}');
    expect(valueToText(text)).toBe('go');
    expect(valueToText({ n: [template, text, 1, null] })).toBe('{"n":["{{x}}","go",1,null]}');
  });

  it('should keep any other node as it is', () => {
    const other = { type: 'ParamDefinition', loc: 1 } as unknown as Value;

    expect(valueToText(other)).toBe('{"type":"ParamDefinition","loc":1}');
  });

  it('should refuse a type name with its position', () => {
    expect(() => valueToText({ n: typeName })).toThrow('A type name cannot be inserted');
  });
});

describe('interpolateContent of a skill read from a SKILL.md', () => {
  const loc = { file: '/project/skills/a/SKILL.md', line: 5, column: 1 };
  const ctx = {
    params: new Map<string, Value>([['lang', 'py']]),
    sourceFile: 'b.prs',
    trustFileValues: true,
  };
  const skillWith = (file: string): ObjectContent => ({
    type: 'ObjectContent',
    properties: {
      a: {
        content: { type: 'TextContent', value: '{{lang}} {{other}}', loc: { ...loc, file } },
        __rawFrontmatter: 'description: {{other}}',
        __fileValues: { __rawFrontmatter: 'description: {{other}}' },
        resources: [
          { relativePath: 'n.md', content: '{{other}}', origin: '/project/skills/a/n.md' },
        ],
      },
    },
    loc,
  });

  it('should leave its body and the copies of files alone', () => {
    expect(interpolateContent(skillWith(loc.file), ctx)).toMatchObject({
      properties: {
        a: {
          content: { value: '{{lang}} {{other}}' },
          __rawFrontmatter: 'description: {{other}}',
          resources: [{ content: '{{other}}' }],
        },
      },
    });
  });

  it('should fill only the arguments in its body, and what an @extend appended', () => {
    const content = skillWith(loc.file);
    const skill = content.properties['a'] as Record<string, unknown>;
    const source = { text: '{{lang}} {{own}}', loc };
    const own = { at: 9, length: 8, sourceLength: 7 };
    const body = '{{lang}} {{lang}}';
    const appended = { text: 'Add {{lang}}', loc: { file: 'b.prs', line: 3, column: 1 } };
    const parts = [{ text: body, loc, from: { part: source, edits: [own] } }, appended];
    skill['content'] = {
      type: 'TextContent',
      value: `${body}\n\nAdd {{lang}}`,
      loc: { ...loc, [TEXT_PARTS]: parts },
    };
    Object.assign(skill['__fileValues'] as object, { __file: loc.file, content: body });

    const filled = interpolateContent(content, ctx) as ObjectContent;

    const result = filled.properties['a'] as Record<string, unknown>;
    const text = result['content'] as TextContent;
    expect(text.value).toBe('{{lang}} py\n\nAdd py');
    expect(text.loc[TEXT_PARTS]?.map((part) => part.text)).toEqual(['{{lang}} py', 'Add py']);
    expect(result['__fileValues']).toMatchObject({ content: '{{lang}} py' });
  });

  it('should fill the parts of the canonical body in the same way', () => {
    const own = { at: 9, length: 8, sourceLength: 7 };
    const from = { part: { text: '{{lang}} {{own}}', loc }, edits: [own] };
    const bodies = {
      placed: { ...loc, [TEXT_PARTS]: [{ text: '{{lang}} {{lang}}', loc, from }] },
      plain: loc,
    };
    const properties = Object.fromEntries(
      Object.entries(bodies).map(([name, place]) => [
        name,
        { content: { type: 'TextContent', value: '{{lang}} {{lang}}', loc: place } },
      ])
    ) as unknown as Record<string, Value>;
    const content: ObjectContent = { type: 'ObjectContent', properties, loc };
    const block = {
      type: 'Block' as const,
      name: 'skills',
      content,
      canonicalBody: blockContentToBody(content),
      loc,
    };
    const ast: Program = { type: 'Program', blocks: [block], extends: [], uses: [], loc };

    const [filled] = interpolateAST(ast, ctx).blocks;

    const { placed, plain } = (blockBodyToContent(filled!.canonicalBody!) as ObjectContent)
      .properties as unknown as Record<string, { content: TextContent }>;
    expect(placed!.content.value).toBe('{{lang}} py');
    expect(placed!.content.loc[TEXT_PARTS]?.map((part) => part.text)).toEqual(['{{lang}} py']);
    expect(plain!.content).toMatchObject({ value: '{{lang}} {{lang}}', loc });
  });

  it('should fill the arguments of a body which was changed after it was read', () => {
    const content = skillWith(loc.file);
    const skill = content.properties['a'] as Record<string, unknown>;
    const parts = [{ text: 'Old {{lang}}', loc }];
    skill['content'] = {
      type: 'TextContent',
      value: 'New {{lang}} {{other}}',
      loc: { ...loc, [TEXT_PARTS]: parts },
    };

    expect(interpolateContent(content, ctx)).toMatchObject({
      properties: { a: { content: { value: 'New py {{other}}' } } },
    });
  });

  it('should refuse an unknown name in a body written in a .prs file', () => {
    const content = skillWith('/project/b.prs');
    delete (content.properties['a'] as Record<string, Value>)['__fileValues'];
    delete (content.properties['a'] as Record<string, Value>)['__rawFrontmatter'];

    expect(() => interpolateContent(content, ctx)).toThrow('{{other}}');
  });
});

describe('the values which a SKILL.md gave to a skill', () => {
  const fill = (review: Record<string, Value>, trustFileValues = true): unknown => {
    const filled = interpolateContent(
      {
        type: 'ObjectContent',
        properties: { review },
        loc: { file: 'a.prs', line: 1, column: 1 },
      },
      { params: new Map([['b', 'B']]), sourceFile: 'a.prs', trustFileValues }
    ) as ObjectContent;
    return filled.properties['review'];
  };

  it('should keep a name without a value, also in the next file', () => {
    const description = '{{a}} {{b}}';

    expect(fill({ description, __fileValues: { description } })).toEqual({
      description: '{{a}} B',
      __fileValues: { description: '{{a}} B' },
      __boundNames: [['b', 'B']],
    });
  });

  it('should keep an unknown name only in the body of the recorded file', () => {
    const body = (value: string, file: string): Value => ({
      type: 'TextContent',
      value,
      loc: { file, line: 1, column: 1 },
    });
    const __fileValues = { __file: '{{b}}/x.md', content: '{{a}} {{b}}' };

    expect(fill({ content: body('{{a}} {{b}}', '{{b}}/x.md'), __fileValues })).toMatchObject({
      content: { value: '{{a}} B' },
      __fileValues: { __file: '{{b}}/x.md', content: '{{a}} B' },
    });
    expect(() => fill({ content: body('{{a}} {{b}}', 'a.prs'), __fileValues })).toThrow('{{a}}');
    expect(() => fill({ content: body('{{a}}', '{{b}}/x.md'), __fileValues })).toThrow('{{a}}');
  });

  it('should leave the raw frontmatter to the resolver', () => {
    const __rawFrontmatter = 'description: {{b}}';

    expect(
      fill({
        __rawFrontmatter,
        __fileValues: { __rawFrontmatter },
        __boundNames: [['a', '{{b}}']],
      })
    ).toEqual({
      __rawFrontmatter,
      __fileValues: { __rawFrontmatter },
      __boundNames: [
        ['a', 'B'],
        ['b', 'B'],
      ],
    });
    expect(fill({ __rawFrontmatter, __fileValues: {} })).toMatchObject({
      __rawFrontmatter: 'description: B',
    });
  });

  it('should refuse an unknown name in a value which is not the one of the file', () => {
    const __fileValues = { description: '{{a}}' };

    expect(() => fill({ description: 'x {{a}}', __fileValues })).toThrow('{{a}}');
    expect(() => fill({ license: '{{a}}', __fileValues })).toThrow('{{a}}');
    expect(() => fill({ description: ['{{a}}'], __fileValues })).toThrow('{{a}}');
  });

  it('should tell apart the parts of a merged list and object', () => {
    const __fileValues = { allowedTools: ['{{a}}'], metadata: { x: '{{a}}', y: { z: '{{a}}' } } };

    expect(
      fill({
        allowedTools: ['{{a}}', '{{b}}'],
        metadata: { x: '{{a}}', y: { z: '{{a}}', w: '{{b}}' }, own: '{{b}}' },
        __fileValues,
      })
    ).toMatchObject({
      allowedTools: ['{{a}}', 'B'],
      metadata: { x: '{{a}}', y: { z: '{{a}}', w: 'B' }, own: 'B' },
    });
    expect(() => fill({ allowedTools: ['{{a}}', '{{c}}'], __fileValues })).toThrow('{{c}}');
    expect(() => fill({ metadata: { x: '{{a}}', own: '{{c}}' }, __fileValues })).toThrow('{{c}}');
  });

  it('should not trust the key unless the caller says so', () => {
    expect(() =>
      fill({ description: '{{a}}', __fileValues: { description: '{{a}}' } }, false)
    ).toThrow('{{a}}');
    expect(() => fill({ description: '{{a}}', __fileValues: '{{b}}' })).toThrow('{{a}}');
  });
});

describe('interpolateAST: who gives the value of a skill', () => {
  const loc = { file: 'team.prs', line: 1, column: 1 };
  const template = {
    type: 'Program',
    loc,
    uses: [],
    extends: [],
    blocks: [
      {
        type: 'Block',
        name: 'skills',
        loc,
        content: {
          type: 'ObjectContent',
          loc,
          properties: {
            a: {
              __baseSource: 'core.prs',
              content: 'Do {{x}}',
              allowedTools: [{ type: 'TemplateExpression', name: 'x', loc }],
              description: 'd',
            },
            text: 'no record',
          },
        },
      },
    ],
  } as unknown as Program;
  const fill = (args: ParamArgument[] | undefined): Record<string, Record<string, unknown>> => {
    const ctx = { params: new Map([['x', 'y']]), sourceFile: 'core.prs', args };
    const [block] = interpolateAST(template, ctx).blocks;
    return (block!.content as ObjectContent).properties as Record<string, Record<string, unknown>>;
  };

  it('records each property which an argument fills', () => {
    const skills = fill([{ type: 'ParamArgument', name: 'x', value: 'y', loc }]);

    const entry = {
      source: 'team.prs',
      strategy: 'replace',
      action: 'replaced',
      bases: ['core.prs'],
      argument: true,
    };
    expect(skills['a']!['__layerTrace']).toEqual([
      { property: 'content', ...entry },
      { property: 'allowedTools', ...entry },
    ]);
  });

  it('records nothing for a value which the template gives itself', () => {
    expect(fill(undefined)['a']).not.toHaveProperty('__layerTrace');
  });
});

describe('interpolateAST: a @skills block with a text next to its skills', () => {
  it('records the argument as in any @skills block', () => {
    const loc = { file: 'team.prs', line: 1, column: 1 };
    const program = {
      type: 'Program',
      loc,
      uses: [],
      extends: [],
      blocks: [
        {
          type: 'Block',
          name: 'skills',
          loc,
          content: {
            type: 'MixedContent',
            loc,
            text: { type: 'TextContent', value: 'Notes.', loc },
            properties: { a: { content: '{{x}}' } },
          },
        },
      ],
    } as unknown as Program;

    const [block] = interpolateAST(program, {
      params: new Map([['x', 'y']]),
      sourceFile: 'core.prs',
      args: [{ type: 'ParamArgument', name: 'x', value: 'y', loc }],
    }).blocks;

    const { a } = (block!.content as ObjectContent).properties as Record<string, object>;
    expect(a).toHaveProperty('__layerTrace', [
      {
        property: 'content',
        source: 'team.prs',
        strategy: 'replace',
        action: 'replaced',
        argument: true,
      },
    ]);
  });
});

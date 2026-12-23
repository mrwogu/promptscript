import { describe, expect, it } from 'vitest';
import {
  blockContentToBody,
  reconcileBlockBodyAtPath,
  valueNodeToValue,
} from '../canonical-ast.js';
import { bindParams, interpolateText } from '../template.js';
import {
  isContentNode,
  isNodeOfType,
  isParserNode,
  isTextContent,
  textField,
} from '../utils/index.js';
import type {
  ObjectContent,
  ObjectValueNode,
  SourceLocation,
  TextContent,
  Value,
} from '../types/index.js';

const loc = { file: 'x.prs', line: 1, column: 1 };

describe.each([
  ['TextContent', { value: 'text' }, true],
  ['ObjectContent', { properties: {} }, true],
  ['ArrayContent', { elements: [] }, true],
  ['MixedContent', { properties: {} }, true],
  ['TypeExpression', { kind: 'string' }, false],
  ['TemplateExpression', { name: 'team' }, false],
] as const)('a value with the type "%s"', (type, field, isContent) => {
  it('is a node with its position and its field', () => {
    const node = { type, ...field, loc };

    expect(isParserNode(node)).toBe(true);
    expect(isNodeOfType(node, type)).toBe(true);
    expect(isContentNode(node)).toBe(isContent);
    expect(isParserNode({ ...node, added: 'by @extend' })).toBe(true);
  });

  it.each([
    ['only the type', { type }],
    ['no position', { type, ...field }],
    ['a field called loc', { type, ...field, loc: 'here' }],
    ['a position, but no content', { type, loc }],
    [
      'content of another shape',
      { type, value: 1, properties: [], elements: {}, name: 1, kind: 1, loc },
    ],
  ])('is a map of the author with %s', (_, value) => {
    expect(isParserNode(value)).toBe(false);
    expect(isNodeOfType(value, type)).toBe(false);
    expect(isContentNode(value)).toBe(false);
  });
});

describe('a map which gets a text at its path', () => {
  it.each(['MixedContent', 'other'])('keeps the places of its fields: "%s"', (type) => {
    const at = (file: string): SourceLocation => ({ file, line: 1, column: 1 });
    const base: ObjectContent = {
      type: 'ObjectContent',
      properties: { map: { type, a: '1' } },
      loc: at('base.prs'),
    };
    const text: TextContent = { type: 'TextContent', value: 'Text', loc: at('project.prs') };
    const mixed = { type: 'MixedContent', text, properties: { type, a: '1' }, loc: text.loc };
    const merged: ObjectContent = { ...base, properties: { map: mixed as unknown as Value } };

    const body = reconcileBlockBodyAtPath(
      blockContentToBody(base),
      blockContentToBody(text),
      base,
      text,
      merged,
      ['map']
    );

    const entry = body.entries.find((candidate) => candidate.type === 'FieldEntry');
    expect(entry && valueNodeToValue(entry.value)).toEqual(mixed);
    const map = entry?.value as ObjectValueNode;
    const places = Object.fromEntries(
      map.fields.map((field) => [field.name, field.value.loc.file])
    );
    expect(places).toMatchObject({ properties: 'base.prs', text: 'project.prs' });
  });
});

describe('values which look like a node', () => {
  it.each([null, undefined, 'TextContent', ['TextContent'], { type: 'Other', value: 'x', loc }])(
    'is no node: %j',
    (value) => {
      expect(isParserNode(value)).toBe(false);
      expect(isTextContent(value)).toBe(false);
    }
  );

  it('has no text', () => {
    expect(textField({ type: 'TextContent', value: 'x' })).toBeUndefined();
    expect(textField({ type: 'TemplateExpression', name: 'x' })).toBeUndefined();
    expect(textField({ type: 'TemplateExpression', name: 'x', loc })).toBe('{{x}}');
  });

  it('is an object as a parameter', () => {
    const value = { type: 'TextContent' };
    const definition = {
      type: 'ParamDefinition' as const,
      name: 'team',
      paramType: { kind: 'string' as const },
      optional: false,
      loc,
    };
    const args = [{ type: 'ParamArgument' as const, name: 'team', value, loc }];

    expect(() => bindParams(args, [definition], 'x.prs')).toThrow('object');
    expect(
      interpolateText('{{team}}', { params: new Map([['team', value]]), sourceFile: 'x' })
    ).toBe('{"type":"TextContent"}');
  });
});

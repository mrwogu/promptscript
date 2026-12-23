import { describe, expect, it } from 'vitest';
import { applyOverride } from '../block-override.js';
import {
  blockBodyToContent,
  blockContentToBody,
  reconcileBlockBodyAtPath,
} from '../canonical-ast.js';
import { mergeSkillFields } from '../skill-extend.js';
import type { ObjectContent, Program, Value } from '../types/index.js';
import { deepMerge } from '../utils/merge.js';
import { assertEntryTexts, stepIntoValue } from '../value-fields.js';

const loc = { file: 'base.prs', line: 1, column: 1 };
const source = { file: 'project.prs', line: 9, column: 1 };
const text = (value: string) => ({ type: 'TextContent' as const, value, loc });
const mixed = (value: string | undefined, properties: Record<string, Value>) => ({
  type: 'MixedContent' as const,
  ...(value === undefined ? {} : { text: text(value) }),
  properties,
  loc,
});
const merge = (parent: unknown, child: unknown): unknown =>
  deepMerge<Record<string, unknown>>({ a: parent }, { a: child }, { childLoc: source })['a'];

describe('deepMerge with a text and fields', () => {
  it('should put fields next to a text, at the place of the extension', () => {
    expect(merge(text('T'), { b: '1' })).toEqual({ ...mixed('T', { b: '1' }), loc: source });
    const noPlace = deepMerge<Record<string, unknown>>({ a: text('T') }, { a: { b: '1' } });
    expect(noPlace['a']).toEqual(mixed('T', { b: '1' }));
  });

  it('should merge into and from a value with both', () => {
    expect(merge(mixed('T', { b: '1' }), { c: '2' })).toEqual(mixed('T', { b: '1', c: '2' }));
    expect(merge(mixed('T', {}), text('U'))).toMatchObject({ text: { value: 'T\n\nU' } });
    expect(merge(mixed('T', { b: '1' }), mixed('U', { c: '2' }))).toMatchObject({
      text: { value: 'T\n\nU' },
      properties: { b: '1', c: '2' },
    });
    expect(merge({ b: '1' }, mixed('U', { c: '2' }))).toEqual(mixed('U', { b: '1', c: '2' }));
    expect(merge(text('T'), mixed(undefined, { c: '2' }))).toEqual(mixed('T', { c: '2' }));
    expect(merge('old', mixed(undefined, { c: '2' }))).toEqual(mixed(undefined, { c: '2' }));
  });

  it('should replace a text with another node', () => {
    const template = { type: 'TemplateExpression', name: 'n', loc: source };
    expect(merge(text('T'), template)).toEqual(template);
    expect(merge(mixed('T', {}), template)).toEqual(template);
  });
});

describe('stepIntoValue', () => {
  const step = (target: unknown, key: string) => stepIntoValue(target as Value, key, source);

  it('should not reach the type and the place of a text', () => {
    expect(step(text('T'), 'loc')).toBeUndefined();
    expect(step(text('T'), 'type')).toBeUndefined();
  });

  it('should take text for a field when the value has no text', () => {
    const { existing, write } = step(mixed(undefined, {}), 'text')!;
    expect(existing).toBeUndefined();
    expect(write('x')).toEqual(mixed(undefined, { text: 'x' }));
  });

  it('should only find own fields of a map', () => {
    expect(step({ a: '1' }, 'constructor')!.existing).toBeUndefined();
    expect(step({ a: '1' }, 'a')!.write('2')).toEqual({ a: '2' });
  });
});

describe('the canonical body of a value with a text and fields', () => {
  const content = (value: Value): ObjectContent => ({
    type: 'ObjectContent',
    properties: { a: value },
    loc,
  });
  const base = content(mixed('T', { b: '1', c: '2' }) as unknown as Value);
  const canonicalBody = blockContentToBody(base);

  it('should have the new field at its place after an @override', () => {
    const block = { type: 'Block' as const, name: 'standards', content: base, canonicalBody, loc };
    const ast: Program = { type: 'Program', uses: [], extends: [], blocks: [block], loc };
    const value = { type: 'ScalarValueNode' as const, value: 'new', loc: source };
    const { blocks } = applyOverride(ast, {
      type: 'OverrideBlock',
      targetPath: 'standards.a.b',
      replacement: { type: 'ValueReplacement', value, loc: source },
      loc: source,
    });

    const expected = content(mixed('T', { b: 'new', c: '2' }) as unknown as Value);
    expect(blocks[0]!.content).toEqual(expected);
    expect(blockBodyToContent(blocks[0]!.canonicalBody!)).toEqual(expected);
    expect(JSON.stringify(blocks[0]!.canonicalBody)).toContain(JSON.stringify(value));
  });

  it('should have the new field at its place after an @extend', () => {
    const extension: ObjectContent = { type: 'ObjectContent', properties: { d: '3' }, loc: source };
    const merged = content(mixed('T', { b: { d: '3' }, c: '2' }) as unknown as Value);
    const path = ['a', 'b'];
    const body = reconcileBlockBodyAtPath(canonicalBody, undefined, base, extension, merged, path);

    expect(blockBodyToContent(body)).toEqual(merged);
    expect(JSON.stringify(body)).toContain(source.file);
  });
});

describe('mergeSkillFields', () => {
  it('should keep a text when the object has no fields', () => {
    const fields = { a: { b: text('T') as unknown as Value } };
    expect(mergeSkillFields(fields, { a: { b: {} } }, source)).toEqual(fields);
    expect(mergeSkillFields(fields, { a: { b: { c: '1' } } }, source)).toEqual({
      a: { b: { c: '1' } },
    });
  });
});

describe('assertEntryTexts', () => {
  const block = (entry: Value) => ({
    type: 'ObjectContent' as const,
    properties: { e: entry },
    loc,
  });
  const check = (name: string, before: Value, after: Value) => () =>
    assertEntryTexts(name, block(before), block(after), source);

  it('should refuse fields in a text of an entry only', () => {
    expect(check('guards', { content: 'x' }, { content: { a: '1' } })).toThrow('can only be text');
    expect(check('standards', { content: 'x' }, { content: { a: '1' } })).not.toThrow();
    expect(check('guards', { content: 'x' }, { content: ['1'] })).not.toThrow();
    expect(check('guards', { content: { a: '1' } }, { content: { b: '1' } })).not.toThrow();
    expect(check('shortcuts', 'x', { content: { b: '1' } })).not.toThrow();
  });

  it('should refuse fields next to an entry which is a text', () => {
    const [before, after] = [text('T'), mixed('T', { a: '1' })] as unknown as [Value, Value];
    expect(check('shortcuts', before, after)).toThrow('The entry "e" in @shortcuts');
    expect(check('context', before, after)).not.toThrow();
    expect(check('shortcuts', before, { content: 'x' })).not.toThrow();
  });

  it('should ignore a block which is no map', () => {
    const list = { type: 'ArrayContent' as const, elements: [], loc };
    expect(() => assertEntryTexts('guards', list, block('x'), source)).not.toThrow();
    expect(() => assertEntryTexts('guards', block({ content: 'x' }), list, source)).not.toThrow();
  });
});

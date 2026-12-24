import { describe, expect, it } from 'vitest';
import { applyOverride } from '../block-override.js';
import {
  blockBodyToContent,
  blockContentToBody,
  reconcileBlockBodyAtPath,
} from '../canonical-ast.js';
import { mergeMixedIntoSkillValue, mergeSkillFields } from '../skill-extend.js';
import type { ObjectContent, Program, Value } from '../types/index.js';
import { deepMerge } from '../utils/merge.js';
import { assertEntryTexts, mergeExtendFields, stepIntoValue } from '../value-fields.js';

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

  it('should take a text block written as the value as the text', () => {
    const written = { value: text('U'), b: '1' };
    expect(merge(text('T'), written)).toMatchObject({ text: text('U'), properties: { b: '1' } });
  });

  it('should keep the fields of an object, and none of another node', () => {
    const object = { type: 'ObjectContent', properties: { b: '1' }, loc };
    const placeholder = { type: 'TemplateExpression', name: 'who', loc };
    expect(merge(object, mixed('U', { c: '2' }))).toEqual(mixed('U', { b: '1', c: '2' }));
    expect(merge(placeholder, mixed('U', { c: '2' }))).toEqual(mixed('U', { c: '2' }));
    expect(merge(['x'], mixed('U', { c: '2' }))).toEqual(mixed('U', { c: '2' }));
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

  it.each([
    ['a text', text('T'), text('U')],
    ['a text with fields', mixed('T', { a: '1' }), { ...mixed('T', { a: '1' }), text: text('U') }],
  ])('should write only text into the text of %s', (_name, target, expected) => {
    const { existing, write } = step(target, 'text')!;
    const written = { ...text('U'), loc: source };

    expect(existing).toEqual(text('T'));
    expect(write(text('U') as unknown as Value)).toEqual(expected);
    expect(write('U')).toEqual('text' in expected ? { ...expected, text: written } : written);
    expect(() => write({ a: '1' })).toThrow('The step "text" is the text of the value');
  });

  it('should add a new field next to a text or in its place', () => {
    const { existing, write } = step(text('T'), 'a')!;
    expect(existing).toBeUndefined();
    expect(write('1')).toEqual({ ...mixed('T', { a: '1' }), loc: source });
    const replace = stepIntoValue(text('T') as unknown as Value, 'a', source, 'replace-text');
    expect(replace!.write('1')).toEqual({ a: '1' });
  });

  it('should put a new field in the place of a placeholder', () => {
    const { existing, write } = step({ type: 'TemplateExpression', name: 'who', loc }, 'a')!;
    expect(existing).toBeUndefined();
    expect(write('1')).toEqual({ a: '1' });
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

describe('mergeMixedIntoSkillValue', () => {
  it('should replace a text with an object, and keep the merged text', () => {
    const ext = mixed('D', { n: { type: 'x' } });
    const existing = { n: text('T') as unknown as Value, k: '1' };
    const merge = (without: unknown): Value => without as Value;

    expect(mergeMixedIntoSkillValue(existing, ext, merge)).toEqual(
      mixed('D', { n: { type: 'x' }, k: '1' })
    );
    expect(mergeMixedIntoSkillValue(undefined, ext, merge)).toEqual(ext);
  });
});

describe('mergeExtendFields', () => {
  const extend = (target: unknown, ext: Record<string, Value>, ...replaced: string[]): unknown =>
    mergeExtendFields(target as Record<string, Value>, ext, new Set(replaced), source);

  it('should merge a field, and replace a field with a mark', () => {
    const target = { a: { x: '1' }, b: { x: '1' } };
    const ext = { a: { y: '2' }, b: { y: '2' } };

    expect(extend(target, ext, 'b', 'c')).toEqual({ a: { x: '1', y: '2' }, b: { y: '2' } });
    expect(extend(target, { d: '3' }, 'd')).toEqual({ ...target, d: '3' });
  });

  it('should put fields in the place of a type name, and still write its own fields', () => {
    const type = { type: 'TypeExpression', kind: 'string', loc };

    expect(extend(type, { a: '1' }, 'a')).toEqual({ a: '1' });
    expect(merge(type, { a: '1' })).toEqual({ a: '1' });
    expect(extend(type, { kind: 'number' })).toEqual({ ...type, kind: 'number', loc: source });
    expect(merge(type, { type: 'TemplateExpression', name: 'who', loc })).toEqual({
      type: 'TemplateExpression',
      name: 'who',
      loc,
    });
  });

  it('should keep the text and its type when fields are written into it', () => {
    expect(extend(text('T'), { a: '1', type: 'x' }, 'a', 'type')).toEqual({
      ...mixed('T', { a: '1' }),
      loc: source,
    });
    expect(extend(text('T'), { value: 'U' }, 'value')).toEqual({ ...text('U'), loc: source });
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

  it('should refuse fields in the texts of the examples of a skill', () => {
    const examples = (one: Value): Value => ({ examples: { one } });
    const written = (input: unknown): Value => examples({ input: input as Value, output: 'o' });
    const message = 'The input of "one" in the examples of "e" can only be text';

    expect(check('skills', written('i'), written({ k: 'x' }))).toThrow(message);
    expect(check('skills', {}, written(mixed('T', { k: 'x' })))).toThrow(message);
    expect(check('skills', written('i'), written('new'))).not.toThrow();
    expect(check('skills', written({ a: '1' }), written({ a: '2' }))).not.toThrow();
    expect(check('agents', written('i'), written({ k: 'x' }))).not.toThrow();
  });

  it('should accept skills which are a text before or after', () => {
    const skills = { type: 'ObjectContent' as const, properties: { e: { prompt: 'p' } }, loc };
    expect(() => assertEntryTexts('skills', text('T'), skills, source)).not.toThrow();
    expect(() => assertEntryTexts('skills', skills, text('T'), source)).not.toThrow();
  });

  it('should refuse a new text with fields', () => {
    const block = { type: 'ObjectContent' as const, properties: {}, loc };
    const after = { ...block, properties: { e: { prompt: mixed('T', { k: 'x' }) as never } } };
    expect(() => assertEntryTexts('agents', block, after, source)).toThrow('The prompt of "e"');
  });

  it('should ignore a block which is no map', () => {
    const list = { type: 'ArrayContent' as const, elements: [], loc };
    expect(() => assertEntryTexts('guards', list, block('x'), source)).not.toThrow();
    expect(() => assertEntryTexts('guards', block({ content: 'x' }), list, source)).not.toThrow();
  });
});

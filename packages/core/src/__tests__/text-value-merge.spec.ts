import { describe, expect, it } from 'vitest';
import { createValueNode, isSourceLocation, reconcileValueNode } from '../canonical-ast.js';
import type { SourceLocation } from '../types/index.js';
import { deepMerge, repositionNode } from '../utils/merge.js';
import { findPositionKey, isPositionKey } from '../utils/source-location.js';

const at = (line: number): SourceLocation => ({ file: 'a.prs', line, column: 1 });

describe('a source location', () => {
  it('accepts only the fields of a source location', () => {
    expect(isSourceLocation(at(1))).toBe(true);
    expect(isSourceLocation({ file: 'a.prs', line: '1', column: 1 })).toBe(false);
  });
});

describe('a node of mixed content', () => {
  it('does not take its position from a property named loc', () => {
    const node = createValueNode(
      {
        type: 'MixedContent',
        properties: { loc: at(9) as never, a: 'x' },
        loc: at(2),
      } as never,
      at(1)
    );

    expect(node).toMatchObject({
      fields: expect.arrayContaining([expect.objectContaining({ name: 'properties', loc: at(2) })]),
    });
  });
});

describe('merging a loc key into a text value', () => {
  const text = { type: 'TextContent', value: 'text', loc: at(2) };

  it('keeps the position of the text', () => {
    expect(deepMerge({ a: text }, { a: { loc: at(9) } as never }).a.loc).toEqual(at(2));
  });

  it('merges the loc of any other object', () => {
    const merged = deepMerge({ a: { type: 'x', loc: at(2) } }, { a: { loc: at(9) } as never });

    expect(merged.a.loc).toEqual(at(9));
  });
});

describe('merging new text into a text value', () => {
  const text = { type: 'TextContent', value: 'old', loc: at(2) };
  const merge = (child: Record<string, unknown>) =>
    deepMerge({ a: text }, { a: child as never }, { childLoc: at(9) }).a;

  it('moves the node to where the new text was written', () => {
    expect(merge({ value: 'new' })).toEqual({ ...text, value: 'new', loc: at(9) });
  });

  it.each([[{ other: 'x' }], [['x']], [null], [1]])('refuses %j written as its value', (value) => {
    expect(() => merge({ value })).toThrow('The value of a text can only be replaced with text');
  });

  it.each([1, 2, 3])('takes a text block written as the value, %i maps deep', (depth) => {
    const block = { type: 'TextContent', value: 'new', loc: at(5) };
    let written: unknown = block;
    for (let level = 0; level < depth; level++) written = { value: written };

    expect(merge(written as Record<string, unknown>)).toEqual(block);
  });

  it('keeps the position of a text block when the node is positioned twice', () => {
    const before = { ...text, type: 'TextContent' };
    const moved = repositionNode(
      before,
      { ...before, value: { ...before, value: 'new', loc: at(5) } },
      at(9)
    );

    expect(repositionNode(before, moved, at(9))).toEqual({ ...text, value: 'new', loc: at(5) });
  });

  it('still refuses a value that is not text after a text block', () => {
    const outer = { ...text, value: { type: 'TextContent', value: 'new', loc: at(5) } };

    expect(() =>
      deepMerge({ a: outer }, { a: { value: null } as never }, { childLoc: at(9) })
    ).toThrow('The value of a text can only be replaced with text');
  });

  it('takes a written type for a field of the author', () => {
    expect(merge({ type: 'other' })).toMatchObject({ text, properties: { type: 'other' } });
  });
});

describe('merging a type into a value with a text and fields', () => {
  const mixed = { type: 'MixedContent', properties: { a: '1' }, loc: at(2) };
  const merge = (child: Record<string, unknown>) =>
    deepMerge({ a: mixed }, { a: child as never }, { childLoc: at(9) }).a;

  it('takes the type for a field of the author', () => {
    expect(merge({ type: 'other' })).toEqual({ ...mixed, properties: { a: '1', type: 'other' } });
  });

  it('takes a `loc` for a field of the author', () => {
    for (const loc of ['city', { note: 'x' }]) {
      expect(merge({ type: 'other', loc })).toEqual({
        ...mixed,
        properties: { a: '1', type: 'other', loc },
      });
    }
  });

  it('keeps the place of the value when the type stays', () => {
    expect(merge({ note: 'x' }).loc).toEqual(at(2));
  });
});

describe('merging into a parsed node that is not text', () => {
  const node = { type: 'TypeExpression', kind: 'range', loc: at(2) };
  const merge = (child: Record<string, unknown>) =>
    deepMerge({ a: node }, { a: child as never }, { childLoc: at(9) }).a;

  it('moves the node to where it was written into', () => {
    expect(merge({ kind: 'enum' })).toEqual({ ...node, kind: 'enum', loc: at(9) });
  });

  it('keeps the position when nothing changes', () => {
    expect(merge({ kind: 'range' })).toEqual(node);
  });

  it('puts a type and a loc of the author in its place', () => {
    const fields = { type: 'other', loc: 'here' };
    expect(merge(fields)).toEqual(fields);
  });

  it('gives the canonical node the position of the value', () => {
    const value = { ...node, loc: at(2) } as never;

    const result = reconcileValueNode(createValueNode(value, at(1)), {
      ...node,
      loc: at(9),
    } as never);

    expect(result.loc).toEqual(at(9));
  });
});

describe('keys reserved for source positions', () => {
  it('names the reserved keys', () => {
    expect(['file', 'line', 'column', 'offset', 'city'].filter(isPositionKey)).toEqual([
      'file',
      'line',
      'column',
      'offset',
    ]);
  });

  it('finds the first reserved key of an object', () => {
    expect(findPositionKey({ city: 'x', line: 1 })).toBe('line');
    expect([null, 'line', ['line'], {}].map(findPositionKey)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });
});

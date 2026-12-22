import { describe, expect, it } from 'vitest';
import { hasWrittenLocField, isSourceLocation, reconcileValueNode } from '../canonical-ast.js';
import type { SourceLocation, ValueNode } from '../types/index.js';
import { deepMerge } from '../utils/merge.js';

const at = (line: number): SourceLocation => ({ file: 'a.prs', line, column: 1 });

function shaped(fields: Record<string, number>): ValueNode {
  return {
    type: 'ObjectValueNode',
    fields: Object.entries(fields).map(([name, line]) => ({
      type: 'ObjectFieldNode' as const,
      name,
      value: {
        type: 'ScalarValueNode' as const,
        value: name === 'type' ? 'TextContent' : name,
        loc: at(line),
      },
      loc: at(line),
    })),
    loc: at(1),
  };
}

describe('a text shaped object', () => {
  const value = { type: 'TextContent', value: 'value', loc: { ...at(9) } };

  it('is written when its parts do not share one position', () => {
    expect(hasWrittenLocField(shaped({ type: 1, value: 1, loc: 2 }))).toBe(true);
    expect(hasWrittenLocField(shaped({ value: 2, type: 1, loc: 1 }))).toBe(true);
    expect(hasWrittenLocField(shaped({ type: 1 }))).toBe(true);
    expect(hasWrittenLocField(shaped({ type: 1, value: 1, loc: 1 }))).toBe(false);
    expect(hasWrittenLocField(shaped({}))).toBe(false);
    expect(hasWrittenLocField(undefined)).toBe(false);
  });

  it.each([['value'], ['type'], ['loc']])('stays an object when it holds its own %s', (name) => {
    expect(reconcileValueNode(shaped({ [name]: 2 }), value).type).toBe('ObjectValueNode');
  });

  it('becomes a text node when new text replaces an object', () => {
    expect(reconcileValueNode(shaped({ other: 2 }), value).type).toBe('TextValueNode');
  });

  it('accepts only the fields of a source location', () => {
    expect(isSourceLocation(at(1))).toBe(true);
    expect(isSourceLocation({ file: 'a.prs', line: '1', column: 1 })).toBe(false);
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

  it('keeps the text when something else is written as its value', () => {
    expect(merge({ value: { other: 'x' } })).toEqual(text);
  });

  it('keeps a text block written as the value, with its own position', () => {
    const block = { type: 'TextContent', value: 'new', loc: at(5) };

    expect(merge({ value: block })).toEqual({ ...text, value: block });
  });

  it('ignores a written type', () => {
    expect(merge({ type: 'other' })).toEqual(text);
  });
});
